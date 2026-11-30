/**
 * Playback port for one bundled cue sequence.
 *
 * Mirrors `AmbientPlayer`: the real implementation wraps `expo-audio`, tests
 * inject a fake, and the native module is never required at import time.
 */
export interface ClipPlaybackOptions {
  /** Playback rate multiplier (clamped by the adapter). */
  rate: number;
  /** Output volume 0..1 (default 1). */
  volume?: number;
  onDone: () => void;
  onError: (error: unknown) => void;
}

export interface ClipPlayer {
  /** Play one Metro asset id. `onDone` fires exactly once on natural end. */
  play(asset: number, options: ClipPlaybackOptions): void;
  /** Stop immediately; pending callbacks are discarded. */
  stop(): void;
  dispose?(): void;
}
