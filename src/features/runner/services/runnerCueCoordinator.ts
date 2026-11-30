import type { ActiveSession } from '../../../domain/session/ActiveSession';
import { isPaused, isRunning } from '../../../domain/session/RunnerState';
import type { RoutineStep } from '../../../domain/routine/RoutineStep';
import type { Cue } from '../../../services/tts/ttsService';
import {
  goClipCandidates,
  stepStartClipCandidates,
  timeUpClipCandidates,
  transitionClipCandidates,
} from '../../../services/audio/stepClipResolver';
import type { AudioLanguage } from '../../../services/audio/voices';
import type { AppSettings } from '../../settings/settingsModel';
import type { RunnerEvent } from '../domain/runnerMachine';
import { remainingSec } from '../domain/runnerTime';
import { stepDurationMs } from '../domain/runnerTransitions';

/**
 * Turns runner events + authoritative timing into speech cues (T044, T085).
 *
 * The coordinator is pure: it decides *what should be said* and which packaged
 * clips can say it. De-duplication and queueing belong to `TtsService`, so a
 * re-render cannot repeat a cue.
 *
 * Clip keys mirror the PWA recordings: `first` / `next` + the action clip for a
 * step start, `timeup` + `next-<clip>` during a transition, and the fixed `ten`
 * / `done` / `paused` / `resumed` clips for countdown and state changes. When no
 * recording matches, the cue text is the expo-speech fallback.
 *
 * A step that was already announced by its transition ("下一个，X") must not be
 * named a second time when its timer starts: that start cue is the fixed `go`
 * prompt instead.
 *
 * Transition order is fixed by the 2026-11-12 spec: the moment the step's time
 * runs out the user hears 「时间到」 / "Time's up" **first**, then 「下一个，X」 /
 * "Next, X". Both are delivered as one cue so the player cannot slip a
 * different prompt between them.
 */

export interface CuePlanInput {
  session: ActiveSession;
  steps: readonly RoutineStep[];
  events: readonly RunnerEvent[];
  settings: AppSettings;
  /** Monotonic elapsed ms (`MonotonicClock`). */
  nowElapsedMs: number;
  /**
   * 「时光流速」 used to derive routine time from `nowElapsedMs`. Cue *content*
   * is unaffected: clips always play at normal speed, only the moment they fire
   * follows the scaled countdown. Defaults to 1×.
   */
  timeScale?: number;
}

function cueLanguage(settings: AppSettings): AudioLanguage {
  return settings.app_language === 'en' ? 'en' : 'zh';
}

/**
 * e.g. `左肩拉伸，45秒` / `Left shoulder stretch, 45 seconds`.
 *
 * The spoken form uses `speakText` (what the user chose to hear) while the
 * screen shows `displayName`, so a step can read differently from how it sounds.
 */
export function describeStepStart(step: RoutineStep, language: AudioLanguage = 'zh'): string {
  const seconds = Math.round(stepDurationMs(step) / 1000);
  const spokenName = step.speakText.trim() || step.displayName;
  return language === 'en' ? `${spokenName}, ${seconds} seconds` : `${spokenName}，${seconds}秒`;
}

/** Attach clip keys only when recordings exist, so text-only cues stay small. */
function withClips(cue: Cue, clipKeys: readonly string[]): Cue {
  return clipKeys.length > 0 ? { ...cue, clipKeys } : cue;
}

/**
 * True when the step's predecessor left a rest period.
 *
 * The machine only starts a transition when the finished step has a non-zero
 * rest, and every step entered through one has already been named by
 * `下一个，X` / "Next, X".
 */
function enteredThroughTransition(steps: readonly RoutineStep[], stepIndex: number): boolean {
  if (stepIndex <= 0) {
    return false;
  }
  const previous = steps[stepIndex - 1];
  return previous !== undefined && previous.transitionSec > 0;
}

/** The fixed "start now" prompt: the action was already named by its transition. */
function buildGoCue(sessionId: string, stepIndex: number, language: AudioLanguage): Cue {
  return withClips(
    {
      key: `step:${sessionId}:${stepIndex}:go`,
      text: language === 'en' ? 'Go' : '开始',
      interrupt: true,
    },
    goClipCandidates(),
  );
}

export function buildCues(input: CuePlanInput): Cue[] {
  const { session, steps, events, settings } = input;
  const cues: Cue[] = [];
  const sessionId = session.sessionId;
  const language = cueLanguage(settings);
  /** Steps whose transition was spoken earlier in this same batch. */
  const namedByTransition = new Set<number>();

  // Pausing must stop the current sentence immediately: a paused runner has no
  // cue other than the fixed "paused" clip (or its text fallback).
  if (isPaused(session.state)) {
    return [
      {
        key: `paused:${sessionId}:${session.pausedAtElapsedMs ?? session.lastUpdatedElapsedMs}`,
        text: language === 'en' ? 'Paused' : '已暂停',
        interrupt: true,
      },
    ];
  }

  for (const event of events) {
    switch (event.type) {
      case 'STEP_STARTED': {
        if (event.suppressed) {
          // Recovery after a gap: never replay cues for steps already passed.
          continue;
        }
        const step = steps[event.stepIndex];
        if (!step) {
          continue;
        }
        // A transition already said "下一个，X": starting the timer must only
        // prompt "开始" / "Go" instead of naming the action again.
        if (
          namedByTransition.has(event.stepIndex) ||
          enteredThroughTransition(steps, event.stepIndex)
        ) {
          cues.push(buildGoCue(sessionId, event.stepIndex, language));
          break;
        }
        cues.push(
          withClips(
            {
              key: `step:${sessionId}:${event.stepIndex}:start`,
              text: describeStepStart(step, language),
              interrupt: true,
            },
            stepStartClipCandidates(step, session.routineName, event.stepIndex),
          ),
        );
        break;
      }
      case 'TRANSITION_STARTED': {
        if (event.suppressed) {
          continue;
        }
        const next = steps[event.toStepIndex];
        if (!next) {
          continue;
        }
        namedByTransition.add(event.toStepIndex);
        const nextClips = transitionClipCandidates(next, session.routineName, event.toStepIndex);
        const timeUpClips = timeUpClipCandidates();
        // 「时间到」 must always be heard: when either half has no recording the
        // whole sentence goes through expo-speech instead of playing one half.
        const transitionClips = timeUpClips.length > 0 && nextClips.length > 0
          ? [...timeUpClips, ...nextClips]
          : [];
        cues.push(
          withClips(
            {
              key: `transition:${sessionId}:${event.toStepIndex}:next`,
              text:
                language === 'en'
                  ? `Time’s up. Next, ${next.speakText.trim() || next.displayName}`
                  : `时间到。下一个，${next.speakText.trim() || next.displayName}`,
              // PWA stops the finished step's clip before announcing the rest.
              interrupt: true,
            },
            transitionClips,
          ),
        );
        break;
      }
      case 'COMPLETED':
        cues.push({
          key: `complete:${sessionId}`,
          text: language === 'en' ? 'Routine complete' : '流程完成',
          interrupt: true,
        });
        break;
      case 'STOPPED':
        cues.push({
          key: `stopped:${sessionId}`,
          text: language === 'en' ? 'Routine stopped' : '已结束当前流程',
          interrupt: true,
        });
        break;
      default:
        break;
    }
  }

  // Resume happened earlier in this session and nothing restarted the step:
  // announce it once, keyed by the accumulated pause so re-ticks stay silent.
  const sawPhaseEvent = events.some(
    (event) =>
      (event.type === 'STEP_STARTED' || event.type === 'TRANSITION_STARTED') && !event.suppressed,
  );
  if (!sawPhaseEvent && isRunning(session.state) && session.accumulatedPauseMs > 0) {
    cues.push({
      key: `resumed:${sessionId}:${session.accumulatedPauseMs}`,
      text: language === 'en' ? 'Resumed' : '继续',
      interrupt: true,
    });
  }

  const warning = buildCountdownWarningCue(input);
  if (warning) {
    cues.push(warning);
  }

  return cues;
}

/**
 * The only second the countdown may speak on (SPEC US7, T085).
 *
 * Recordings ship a single countdown clip (`ten`), so every other second has no
 * voice of its own. Speaking those seconds through system TTS read numbers
 * aloud one by one — the bug this fixed: only 10s gets a cue, all other seconds
 * stay silent.
 */
const COUNTDOWN_WARNING_SEC = 10;

/**
 * Optional countdown warning (SPEC US7, T085).
 *
 * Fires only when the step has exactly ten seconds left **and** the step is
 * longer than ten seconds (a 10s step is over before the warning is news). The
 * fixed `ten` recording says 「还剩十秒」 / "Ten seconds left"; no other second
 * produces a cue, so nothing ever falls back to system TTS to read a number.
 *
 * The key embeds the effective step duration so that a +10s extension arms the
 * warning again for the new, longer step instead of staying silent. Because the
 * cue exists only at 10s remaining, pausing, resuming, restoring or skipping a
 * step cannot replay an earlier warning: those states are not at 10s left.
 */
function buildCountdownWarningCue(input: CuePlanInput): Cue | null {
  const { session, steps, settings, events, nowElapsedMs, timeScale = 1 } = input;

  if (!settings.countdownWarningEnabled) {
    return null;
  }
  if (session.state !== 'RUNNING_STEP' || isPaused(session.state)) {
    return null;
  }
  // Never warn in the same breath as announcing a step: a jump that lands inside
  // the warning window would otherwise say "C，10秒" and "还剩十秒" together.
  if (events.some((event) => event.type === 'STEP_STARTED' && !event.suppressed)) {
    return null;
  }

  const step = steps[session.currentStepIndex];
  if (!step) {
    return null;
  }

  // A step that is ten seconds (or shorter) has no countdown worth announcing.
  if (session.effectiveStepDurationMs <= COUNTDOWN_WARNING_SEC * 1000) {
    return null;
  }

  const remaining = remainingSec(session, nowElapsedMs, timeScale);
  // 1× keeps the original exact-second rule untouched. On a scaled timeline the
  // tick is coarse (one 250ms tick is 1.5 routine seconds at 6×), so hitting
  // exactly ten is not guaranteed: fire on the first tick at or below ten
  // instead. The cue key is unchanged, so TtsService still delivers it once.
  if (timeScale === 1 ? remaining !== COUNTDOWN_WARNING_SEC : remaining > COUNTDOWN_WARNING_SEC) {
    return null;
  }

  const language = cueLanguage(settings);
  return withClips(
    {
      key: `warn:${session.sessionId}:${session.currentStepIndex}:${session.effectiveStepDurationMs}`,
      text: language === 'en' ? 'Ten seconds left' : '还剩十秒',
    },
    ['ten'],
  );
}
