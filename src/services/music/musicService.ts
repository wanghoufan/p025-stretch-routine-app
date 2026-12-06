import { isPaused, isRunning, type RunnerState } from '../../domain/session/RunnerState';
import type { MusicPlayerPort } from './musicPlayer';
import { isPlayableTrack, type MusicTrack } from './musicTrack';

/**
 * Background-music controller (2026-11-30, playlist model 2026-12-06).
 *
 * The runner is state-driven, so playback is reconciled from the authoritative
 * `RunnerState` — exactly like the countdown ambient loop:
 * - running  → keep the current song playing (or start the playlist);
 * - paused   → pause the song and keep its position;
 * - anything else (idle / completed / stopped / error) → stop.
 *
 * List looping is delegated to the native playlist (`loop: 'all'`): when a
 * song ends the next one starts, and after the last one the first plays again.
 * Manual `next()` / `previous()` go through the same native queue, so auto and
 * manual advances share one source of truth.
 *
 * Global memory: `stop()` no longer resets the position. The service keeps the
 * index and reports every change through `onTrackChanged`, which the app
 * persists; `restore()` puts the remembered song back after a restart. A new
 * training therefore resumes the song the user was last on, from its beginning.
 *
 * Ducking is separate from the runner state: while a voice cue is being spoken
 * the effective volume is multiplied by `duckFactor`, and the user's own volume
 * is restored the moment speech finishes. `getVolume` / `isEnabled` are read
 * lazily so a settings change applies without rebuilding the service.
 *
 * React reads the position through `subscribe` / `getVersion`
 * (`useSyncExternalStore`), so the track name and the 2/6 counter update on an
 * automatic advance without waiting for an unrelated re-render.
 */
export const MUSIC_DUCK_FACTOR = 0.25;

type PlaybackStatus = 'idle' | 'playing' | 'paused';

export interface MusicServiceOptions {
  player: MusicPlayerPort;
  /** Built-in + imported tracks, in play order. */
  getPlaylist: () => readonly MusicTrack[];
  /** User volume 0..1. */
  getVolume: () => number;
  /** Background music switch. */
  isEnabled: () => boolean;
  /** Multiplier applied while a voice cue is speaking (default 0.25). */
  duckFactor?: number;
  onError?: (error: unknown) => void;
  /** Told which song is current so the app can remember it globally. */
  onTrackChanged?: (track: MusicTrack) => void;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.min(1, Math.max(0, value));
}

function playlistKey(playlist: readonly MusicTrack[]): string {
  return playlist.map((track) => track.id).join('|');
}

export class MusicService {
  private readonly options: MusicServiceOptions;
  private readonly duckFactor: number;

  private playlist: readonly MusicTrack[] = [];
  private playlistKey = '';
  private index = 0;
  private currentTrackId: string | null = null;
  private status: PlaybackStatus = 'idle';
  /** A native playlist is loaded and positioned at `index`. */
  private loaded = false;
  private ducked = false;
  private token = 0;
  private consecutiveFailures = 0;
  /**
   * False until the queue itself moved (auto-advance or a manual skip). The
   * very first `start()` after launch is only *positioning* the playlist, so
   * it must never overwrite the remembered song with "第 1 首".
   */
  private persistReady = false;
  /** True briefly after an error-driven advance, so it does not reset the count. */
  private pendingErrorAdvance = false;
  private lastError: string | null = null;

  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(options: MusicServiceOptions) {
    this.options = options;
    this.duckFactor = options.duckFactor ?? MUSIC_DUCK_FACTOR;
  }

  /** React subscription: fires whenever the song / playback status changes. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Monotonic snapshot for `useSyncExternalStore`. */
  getVersion = (): number => this.version;

  getCurrentTrack(): MusicTrack | null {
    return this.playlist[this.index] ?? null;
  }

  getCurrentIndex(): number {
    return this.index;
  }

  getTrackCount(): number {
    return this.playlist.length;
  }

  isPlaying(): boolean {
    return this.status === 'playing';
  }

  isDucked(): boolean {
    return this.ducked;
  }

  getLastError(): string | null {
    return this.lastError;
  }

  /**
   * Put the remembered song back while nothing is playing. Matched by id, so a
   * rebuilt playlist (imported songs loaded later) still resolves correctly.
   * Ignored mid-playback: restoring must never yank a running song.
   */
  restore(trackId: string | null | undefined): void {
    if (!trackId) {
      return;
    }
    const playlist = this.options.getPlaylist();
    const found = playlist.findIndex((track) => track.id === trackId);
    if (found < 0) {
      return;
    }
    this.mirrorPlaylist(playlist);
    if (this.index === found) {
      return;
    }
    // Normal case: nothing is playing yet, so just move the cursor.
    if (this.status === 'idle') {
      this.index = found;
      this.emit();
      return;
    }
    // Edge case: the runner restored an in-progress session and already
    // positioned the queue at index 0 before the settings finished loading.
    // That start was not a track change, so the remembered song still wins.
    if (!this.persistReady) {
      const autoplay = this.status === 'playing';
      this.start(found, autoplay);
    }
  }

  /**
   * Reconcile playback with the runner state. Cheap and idempotent: safe to
   * call on every tick and on every settings change.
   */
  sync(state: RunnerState | null): void {
    const playlist = this.options.getPlaylist();
    if (state === null || !this.options.isEnabled() || playlist.length === 0) {
      this.stop();
      return;
    }
    this.mirrorPlaylist(playlist);

    if (isRunning(state)) {
      if (!this.loaded) {
        this.start(this.index % playlist.length);
        return;
      }
      if (this.status === 'playing') {
        this.applyVolume();
        return;
      }
      if (this.status === 'paused') {
        this.resume();
        return;
      }
      this.start(this.index % playlist.length);
      return;
    }

    if (isPaused(state)) {
      if (!this.loaded) {
        // Load and position the queue silently: the paused screen still shows
        // the remembered song and the skip buttons start from a real queue.
        this.start(this.index % playlist.length, false);
        return;
      }
      if (this.status === 'playing') {
        this.pause();
      }
      return;
    }

    this.stop();
  }

  /** Manual skip: previous song (wraps from the first to the last). */
  previous(): void {
    this.skip(-1);
  }

  /** Manual skip: next song (wraps from the last to the first). */
  next(): void {
    this.skip(1);
  }

  /** Called by the speech channel: lower the music while a cue is spoken. */
  setDucked(ducked: boolean): void {
    if (this.ducked === ducked) {
      return;
    }
    this.ducked = ducked;
    this.applyVolume();
  }

  /** Effective volume for the current state (base × duck factor). */
  getEffectiveVolume(): number {
    const base = clampVolume(this.options.getVolume());
    return clampVolume(this.ducked ? base * this.duckFactor : base);
  }

  stop(): void {
    this.token += 1;
    const wasBusy = this.status !== 'idle';
    this.status = 'idle';
    // The position is deliberately kept: the next training resumes this song.
    this.loaded = false;
    this.currentTrackId = null;
    this.consecutiveFailures = 0;
    try {
      this.options.player.pause();
    } catch (error) {
      this.reportError(error);
    }
    if (wasBusy) {
      this.emit();
    }
  }

  dispose(): void {
    this.stop();
    try {
      this.options.player.dispose?.();
    } catch (error) {
      this.reportError(error);
    }
  }

  private mirrorPlaylist(next: readonly MusicTrack[]): void {
    const key = playlistKey(next);
    if (key === this.playlistKey) {
      this.playlist = next;
      return;
    }
    // A changed library invalidates the native queue; it is rebuilt on the
    // next start. Keep the logical position when the song still exists.
    const current = this.playlist[this.index]?.id ?? null;
    this.playlist = next;
    this.playlistKey = key;
    this.loaded = false;
    if (current) {
      const found = next.findIndex((track) => track.id === current);
      if (found >= 0) {
        this.index = found;
        return;
      }
    }
    if (this.index >= next.length) {
      this.index = 0;
    }
  }

  private skip(delta: -1 | 1): void {
    // A manual skip is a real track change: from here on the position is
    // user-owned and must be remembered.

    const playlist = this.options.getPlaylist();
    if (
      playlist.length === 0 ||
      !this.options.isEnabled() ||
      this.status === 'idle' ||
      !this.loaded
    ) {
      return;
    }
    this.mirrorPlaylist(playlist);
    const length = this.playlist.length;
    if (length === 0) {
      return;
    }
    // Move the cursor right away: the native queue is the source of truth for
    // playback, but its `trackChanged` event can arrive late (or not at all on
    // some Android builds), which left the on-screen song stuck on the old one.
    const nextIndex = (((this.index + delta) % length) + length) % length;
    const nextTrack = this.playlist[nextIndex];
    try {
      if (delta > 0) {
        this.options.player.next();
      } else {
        this.options.player.previous();
      }
    } catch (error) {
      this.reportError(error);
    }
    if (nextTrack && nextTrack.id !== this.currentTrackId) {
      this.persistReady = true;
      this.index = nextIndex;
      this.currentTrackId = nextTrack.id;
      this.notifyTrack(nextTrack);
      this.emit();
    }
  }

  private start(index: number, autoplay = true): void {
    const track = this.playlist[index];
    if (!track || !isPlayableTrack(track)) {
      this.reportError(new Error(`music track ${index} is not playable`));
      this.advanceAfterFailure();
      return;
    }

    const previousId = this.currentTrackId;
    this.index = index;
    this.currentTrackId = track.id;
    this.status = autoplay ? 'playing' : 'paused';
    this.loaded = true;
    const activeToken = ++this.token;
    try {
      this.options.player.load(this.playlist, index, {
        volume: this.getEffectiveVolume(),
        autoplay,
        onTrackChanged: (nextIndex) => this.handleTrackChanged(activeToken, nextIndex),
        onError: (error) => this.handleFailure(activeToken, error),
      });
    } catch (error) {
      this.handleFailure(activeToken, error);
    }
    if (previousId !== track.id && this.persistReady) {
      this.notifyTrack(track);
    }
    this.emit();
  }

  private resume(): void {
    this.status = 'playing';
    this.token += 1;
    try {
      this.options.player.resume();
    } catch (error) {
      this.reportError(error);
    }
    this.applyVolume();
    this.emit();
  }

  private pause(): void {
    this.status = 'paused';
    this.token += 1;
    try {
      this.options.player.pause();
    } catch (error) {
      this.reportError(error);
    }
    this.emit();
  }

  private applyVolume(): void {
    try {
      this.options.player.setVolume(this.getEffectiveVolume());
    } catch (error) {
      this.reportError(error);
    }
  }

  private handleTrackChanged(token: number, index: number): void {
    if (token !== this.token) {
      return;
    }
    // The queue really moved (auto-advance or manual skip): remember it.
    this.persistReady = true;
    const track = this.playlist[index];
    if (!track || index === this.index) {
      return;
    }
    this.index = index;
    this.currentTrackId = track.id;
    // An advance caused by a broken file must not reset the strike count.
    const fromError = this.pendingErrorAdvance;
    this.pendingErrorAdvance = false;
    if (!fromError) {
      this.consecutiveFailures = 0;
    }
    this.notifyTrack(track);
    this.emit();
  }

  private handleFailure(token: number, error: unknown): void {
    if (token !== this.token) {
      return;
    }
    this.reportError(error);
    this.advanceAfterFailure();
  }

  /** Skip a broken song so one unreadable file cannot silence the playlist. */
  private advanceAfterFailure(): void {
    if (this.playlist.length === 0) {
      return;
    }
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.playlist.length) {
      // Every track failed: stop instead of looping forever.
      this.status = 'idle';
      this.loaded = false;
      this.currentTrackId = null;
      this.consecutiveFailures = 0;
      try {
        this.options.player.pause();
      } catch {
        // Already reported.
      }
      this.emit();
      return;
    }
    try {
      // The native queue advances (and keeps playing) past the broken file.
      this.pendingErrorAdvance = true;
      this.options.player.next();
    } catch (error) {
      this.pendingErrorAdvance = false;
      this.reportError(error);
    }
  }

  private notifyTrack(track: MusicTrack): void {
    this.options.onTrackChanged?.(track);
  }

  private reportError(error: unknown): void {
    this.lastError = error instanceof Error ? error.message : String(error);
    this.options.onError?.(error);
  }

  private emit(): void {
    this.version += 1;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
