import type { RoutineStep } from '../../../domain/routine/RoutineStep';
import type { ActiveSession } from '../../../domain/session/ActiveSession';
import { isActive, isPaused } from '../../../domain/session/RunnerState';
import type { AppSettings } from '../../settings/settingsModel';
import { normalizeTimeScale } from '../../settings/timeScale';
import type { MonotonicClock } from '../../../services/clock';
import type { BootInfoProvider } from '../../../services/runtime/BootInfo';
import type { ProcessTerminationProvider } from '../../../services/runtime/Termination';
import { TtsService, type Cue } from '../../../services/tts/ttsService';
import type { AmbientAudioService } from '../../../services/audio/ambientAudioService';
import type { MusicService } from '../../../services/music/musicService';
import {
  advanceRunner,
  applyRunnerControl,
  type RunnerControl,
  type RunnerEvent,
} from '../domain/runnerMachine';
import { buildCues } from './runnerCueCoordinator';
import { recoverSession } from './sessionRecovery';
import { rebaseSessionTimeScale } from '../domain/timeScaleRebase';
import {
  anomalyCodeFromRecoveryReason,
  type CompletionOutcome,
} from '../../../domain/statistics/history';
import type { SessionHistoryRepository } from '../../../data/repositories/sessionHistoryRepository';
import type { SessionPersistence, TerminalArchiveOutcome } from './sessionPersistence';

/**
 * Imperative runner controller (R019).
 *
 * The controller is **ActiveSession-driven**: everything it plays comes from the
 * session's immutable `snapshot`, never from the source Routine. A routine edit
 * or delete therefore cannot affect an in-flight run, and the Runner route no
 * longer needs a `routineId`.
 *
 * Keeping this outside React means the whole hands-free flow is testable
 * without rendering anything. The React hook (`useRunner`) is a thin
 * `useSyncExternalStore` wrapper.
 */

export type RunnerStatus = 'loading' | 'ready' | 'missing' | 'error';

export interface RunnerSnapshot {
  status: RunnerStatus;
  session: ActiveSession | null;
  /** Steps of the immutable snapshot; empty until the session loads. */
  steps: readonly RoutineStep[];
  routineName: string | null;
  /** Presentation time (monotonic). Only changes when the ticker fires. */
  nowElapsedMs: number;
  /** 「时光流速」 currently applied to the timeline (1× = normal). */
  timeScale: number;
  errorMessage: string | null;
  /**
   * TASK-021-B4: terminal-archive outcome for the completion screen. Null
   * while the session is live; 'pending' from the terminal transition until
   * the archive commit settles, so the completion UI can never report success
   * before the write (V1.3 DoD: 防完成页先报成功).
   */
  terminalOutcome: CompletionOutcome | { status: 'pending' } | null;
}

/** Map the archive result onto the serializable completion status. */
function toCompletionOutcome(
  outcome: TerminalArchiveOutcome,
): CompletionOutcome | { status: 'pending' } {
  switch (outcome.kind) {
    case 'archived':
      return { status: 'archived' };
    case 'excluded':
      return { status: 'excluded', reason: outcome.reason };
    case 'wall-date-untrusted':
      return { status: 'wall-date-untrusted' };
    case 'not-terminal':
      // Unreachable: the controller only archives terminal sessions. Leaving
      // the outcome pending is more honest than inventing a status.
      return { status: 'pending' };
  }
}

export interface RunnerControllerDeps {
  persistence: SessionPersistence;
  monotonic: MonotonicClock;
  bootInfo: BootInfoProvider;
  termination: ProcessTerminationProvider;
  tts: TtsService;
  /** Countdown background loop, reconciled from the runner state (TASK-011). */
  ambient: AmbientAudioService;
  /**
   * Background music playlist (2026-11-30), reconciled from the same state.
   * Optional so runner tests and non-device targets stay audio-free.
   */
  music?: Pick<MusicService, 'sync' | 'stop'>;
  settings: AppSettings;
  /**
   * Optional stats history (TASK-021-B1): discarding a stored session without
   * it is an anomalous loss, so the reason is persisted before the row goes.
   */
  history?: Pick<SessionHistoryRepository, 'recordAnomaly'>;
}

const INITIAL_SNAPSHOT: RunnerSnapshot = {
  status: 'loading',
  session: null,
  steps: [],
  routineName: null,
  nowElapsedMs: 0,
  timeScale: 1,
  errorMessage: null,
  terminalOutcome: null,
};

export class RunnerController {
  private readonly deps: RunnerControllerDeps;
  private readonly listeners = new Set<() => void>();
  private snapshot: RunnerSnapshot = INITIAL_SNAPSHOT;
  private loaded = false;
  private disposed = false;

  constructor(deps: RunnerControllerDeps) {
    this.deps = deps;
    this.snapshot = {
      ...INITIAL_SNAPSHOT,
      timeScale: normalizeTimeScale(deps.settings.timeScale),
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): RunnerSnapshot => this.snapshot;

  getSession(): ActiveSession | null {
    return this.snapshot.session;
  }

  setSettings(settings: AppSettings): void {
    const previousScale = normalizeTimeScale(this.deps.settings.timeScale);
    const nextScale = normalizeTimeScale(settings.timeScale);
    this.deps.settings = settings;

    if (previousScale !== nextScale) {
      const { session } = this.snapshot;
      if (session && isActive(session.state)) {
        // A live session keeps its current remaining time: the phase anchor is
        // rebased instead of restarting, and the change is persisted at once
        // so a background/restart resumes with the new scale too.
        const nowElapsedMs = this.deps.monotonic.nowElapsedMs();
        const rebased = rebaseSessionTimeScale(session, nowElapsedMs, previousScale, nextScale);
        this.patch({ session: rebased, timeScale: nextScale, nowElapsedMs });
        void this.persist(rebased);
      } else {
        this.patch({ timeScale: nextScale });
      }
    }

    // "Switch takes effect immediately": reconcile the loop right away, even
    // between ticks, so a settings change is audible at once.
    this.syncAudio();
  }

  /** Load the stored active session and resume it if it is safe to do so. */
  async load(): Promise<void> {
    if (this.loaded) {
      return;
    }
    this.loaded = true;

    try {
      const loaded = await this.deps.persistence.load();
      if (this.disposed) {
        return;
      }

      if (loaded.status === 'corrupt') {
        try {
          await this.recordAnomaly('recovery-corrupt');
        } catch {
          // Order note: the corrupt row has ALREADY been cleared by the
          // repository fail-safe (loadActive), so there is nothing left to
          // protect here; a failed notice write must not break the Runner.
          // Deliberate clears that follow a notice (the discarded branch
          // below, startRoutineService) keep the row when the notice fails.
        }
        this.patch({ status: 'missing', errorMessage: `会话数据损坏，已安全清除：${loaded.reason}` });
        return;
      }
      if (loaded.status === 'none') {
        this.patch({ status: 'missing', errorMessage: '没有进行中的流程' });
        return;
      }

      const nowElapsedMs = this.deps.monotonic.nowElapsedMs();
      const outcome = recoverSession({
        stored: loaded.session,
        nowElapsedMs,
        currentBootCount: this.deps.bootInfo.getBootCount(),
        termination: this.deps.termination.getTerminationSignal(),
        timeScale: normalizeTimeScale(this.deps.settings.timeScale),
      });

      if (outcome.kind === 'discarded') {
        // An untrusted session's remaining time is never counted and never
        // guessed: persist the anomalous loss before the row is cleared. The
        // write must succeed first — a failed notice keeps the row and the
        // error surfaces to the caller (V1.3 DoD: 写通知失败不能静默清行),
        // same contract as startRoutineService's boot-changed path.
        await this.recordAnomaly(
          anomalyCodeFromRecoveryReason(outcome.reason),
          loaded.session.sessionId,
        );
        await this.deps.persistence.clear();
        this.patch({ status: 'missing', errorMessage: `无法恢复上次流程（${outcome.reason}）` });
        return;
      }
      if (outcome.kind !== 'resumed') {
        this.patch({ status: 'missing', errorMessage: '没有进行中的流程' });
        return;
      }

      const { session, events, autoPlay } = outcome;
      this.patch({
        status: 'ready',
        session,
        steps: session.snapshot.steps,
        routineName: session.routineName,
        nowElapsedMs,
        timeScale: normalizeTimeScale(this.deps.settings.timeScale),
      });
      // Conservative termination / API < 30: rebuild the session silently.
      if (autoPlay) {
        this.announceEvents(events);
      }
      await this.persist(session);
    } catch (error) {
      this.patch({
        status: 'error',
        errorMessage: error instanceof Error ? error.message : '无法载入流程',
      });
    }
  }

  /** Presentation tick + authoritative boundary resolution. */
  tick(): void {
    const { session, steps } = this.snapshot;
    const nowElapsedMs = this.deps.monotonic.nowElapsedMs();
    const timeScale = this.currentTimeScale();

    if (!session || steps.length === 0) {
      this.patch({ nowElapsedMs });
      return;
    }

    const result = advanceRunner(session, steps, nowElapsedMs, timeScale);
    if (result.session !== session) {
      this.apply(result.session, result.events, nowElapsedMs);
      return;
    }

    this.patch({ nowElapsedMs });
    // The countdown warning is time-driven, not event-driven (T085).
    this.announceCues(
      buildCues({
        session,
        steps,
        events: [],
        settings: this.deps.settings,
        nowElapsedMs,
        timeScale,
      }),
    );
  }

  control(control: RunnerControl): void {
    const { session, steps } = this.snapshot;
    if (!session) {
      return;
    }
    const nowElapsedMs = this.deps.monotonic.nowElapsedMs();
    const result = applyRunnerControl(
      session,
      steps,
      control,
      nowElapsedMs,
      this.currentTimeScale(),
    );
    this.apply(result.session, result.events, nowElapsedMs);
  }

  /** Single 暂停/继续 control: the intent depends on the authoritative state. */
  togglePause(): void {
    const state = this.snapshot.session?.state;
    if (!state) {
      return;
    }
    this.control(isPaused(state) ? { type: 'RESUME' } : { type: 'PAUSE' });
  }

  dispose(): void {
    this.disposed = true;
    this.deps.ambient.dispose();
    // Leaving the runner screen must not leave music playing on its own.
    this.deps.music?.stop();
    this.listeners.clear();
  }

  private apply(session: ActiveSession, events: readonly RunnerEvent[], nowElapsedMs: number): void {
    this.patch({ session, nowElapsedMs });
    this.announceEvents(events);
    if (isActive(session.state)) {
      void this.persist(session);
      return;
    }
    // Terminal (TASK-021-B4): the completion screen waits for this outcome.
    // A failure keeps the stored row (transaction rollback), so the session
    // stays retryable from the completion screen.
    this.patch({ terminalOutcome: { status: 'pending' } });
    void this.archiveAndReport(session);
  }

  private async archiveAndReport(session: ActiveSession): Promise<void> {
    let outcome: CompletionOutcome | { status: 'pending' };
    try {
      outcome = toCompletionOutcome(await this.deps.persistence.archiveTerminal(session));
    } catch {
      outcome = { status: 'failed' };
    }
    if (this.disposed || this.snapshot.session?.sessionId !== session.sessionId) {
      return;
    }
    this.patch({ terminalOutcome: outcome });
  }

  private announceEvents(events: readonly RunnerEvent[]): void {
    const { session, steps } = this.snapshot;
    if (!session || events.length === 0) {
      return;
    }
    this.announceCues(
      buildCues({
        session,
        steps,
        events,
        settings: this.deps.settings,
        nowElapsedMs: this.deps.monotonic.nowElapsedMs(),
        timeScale: this.currentTimeScale(),
      }),
    );
  }

  /** 「时光流速」 in effect; the single place the timeline multiplier is read. */
  private currentTimeScale(): number {
    return normalizeTimeScale(this.deps.settings.timeScale);
  }

  private announceCues(cues: readonly Cue[]): void {
    if (cues.length > 0) {
      this.deps.tts.announceAll(cues);
    }
  }

  private async persist(session: ActiveSession): Promise<void> {
    await this.deps.persistence.save(session);
  }

  /**
   * Persist an anomalous-loss notice. Deliberately NO swallowing: callers
   * that clear the stored session afterwards must not clear it when the loss
   * went unrecorded — the error propagates and the row survives (V1.3 DoD).
   */
  private async recordAnomaly(
    reasonCode: Parameters<SessionHistoryRepository['recordAnomaly']>[0],
    sessionId?: string,
  ): Promise<void> {
    await this.deps.history?.recordAnomaly(reasonCode, { sessionId: sessionId ?? null });
  }

  private patch(partial: Partial<RunnerSnapshot>): void {
    const next = { ...this.snapshot, ...partial };
    this.snapshot = next;
    this.syncAudio();
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Drive background audio from the authoritative state. Idempotent, so it is
   * safe to call on every tick as well as on state/settings changes.
   *
   * While background music is enabled it takes the audio stage alone: the
   * synthesized countdown loop is muted so two loops never play at once.
   */
  private syncAudio(): void {
    const state = this.snapshot.session?.state ?? null;
    this.deps.ambient.sync(
      state,
      this.deps.settings.musicEnabled ? 'silent' : this.deps.settings.ambientSound,
    );
    this.deps.music?.sync(state);
  }
}
