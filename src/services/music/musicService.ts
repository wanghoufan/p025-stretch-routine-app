import { isPaused, isRunning, type RunnerState } from '../../domain/session/RunnerState';
import type { MusicPlayerPort } from './musicPlayer';
import { isPlayableTrack, type MusicTrack } from './musicTrack';

/**
 * Background-music controller (2026-11-30).
 *
 * The runner is state-driven, so playback is reconciled from the authoritative
 * `RunnerState` — exactly like the countdown ambient loop:
 * - running  → keep the current song playing (or start the playlist);
 * - paused   → pause the song and keep its position;
 * - anything else (idle / completed / stopped / error) → stop.
 *
 * The playlist loops in list order: when a song ends the next one starts and
 * after the last song the first one plays again.
 *
 * Ducking is separate from the runner state: while a voice cue is being spoken
 * the effective volume is multiplied by `duckFactor`, and the user's own volume
 * is restored the moment speech finishes. `getVolume` / `isEnabled` are read
 * lazily so a settings change applies without rebuilding the service.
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
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.min(1, Math.max(0, value));
}

export class MusicService {
  private readonly options: MusicServiceOptions;
  private readonly duckFactor: number;

  private playlist: readonly MusicTrack[] = [];
  private index = 0;
  private currentTrackId: string | null = null;
  private status: PlaybackStatus = 'idle';
  private ducked = false;
  private token = 0;
  private consecutiveFailures = 0;
  private lastError: string | null = null;

  constructor(options: MusicServiceOptions) {
    this.options = options;
    this.duckFactor = options.duckFactor ?? MUSIC_DUCK_FACTOR;
  }

  getCurrentTrack(): MusicTrack | null {
    return this.playlist[this.index] ?? null;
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
   * Reconcile playback with the runner state. Cheap and idempotent: safe to
   * call on every tick and on every settings change.
   */
  sync(state: RunnerState | null): void {
    const playlist = this.options.getPlaylist();
    if (state === null || !this.options.isEnabled() || playlist.length === 0) {
      this.stop();
      return;
    }
    this.playlist = playlist;

    if (isRunning(state)) {
      if (this.status === 'playing') {
        // A deleted / replaced track must not keep playing stale audio.
        const current = playlist[this.index];
        if (!current || current.id !== this.currentTrackId) {
          this.start(Math.min(this.index, playlist.length - 1));
        } else {
          this.applyVolume();
        }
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
      if (this.status === 'playing') {
        this.pause();
      }
      return;
    }

    this.stop();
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
    this.status = 'idle';
    this.currentTrackId = null;
    this.consecutiveFailures = 0;
    this.index = 0;
    try {
      this.options.player.pause();
    } catch (error) {
      this.reportError(error);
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

  private start(index: number): void {
    const track = this.playlist[index];
    if (!track || !isPlayableTrack(track)) {
      this.reportError(new Error(`music track ${index} is not playable`));
      this.advanceAfterFailure();
      return;
    }

    this.index = index;
    this.currentTrackId = track.id;
    this.status = 'playing';
    const activeToken = ++this.token;
    try {
      this.options.player.play(track, {
        volume: this.getEffectiveVolume(),
        onEnded: () => this.handleEnded(activeToken),
        onError: (error) => this.handleFailure(activeToken, error),
      });
    } catch (error) {
      this.handleFailure(activeToken, error);
    }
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
  }

  private pause(): void {
    this.status = 'paused';
    this.token += 1;
    try {
      this.options.player.pause();
    } catch (error) {
      this.reportError(error);
    }
  }

  private applyVolume(): void {
    try {
      this.options.player.setVolume(this.getEffectiveVolume());
    } catch (error) {
      this.reportError(error);
    }
  }

  private handleEnded(token: number): void {
    if (token !== this.token || this.status !== 'playing' || this.playlist.length === 0) {
      return;
    }
    this.start((this.index + 1) % this.playlist.length);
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
      this.currentTrackId = null;
      this.consecutiveFailures = 0;
      try {
        this.options.player.pause();
      } catch {
        // Already reported.
      }
      return;
    }
    this.start((this.index + 1) % this.playlist.length);
  }

  private reportError(error: unknown): void {
    this.lastError = error instanceof Error ? error.message : String(error);
    this.options.onError?.(error);
  }
}
