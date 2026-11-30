import { trackDisplayName, type MusicTrack } from './musicTrack';

/**
 * Playback port for the background-music player.
 *
 * Mirrors `MusicService`: the real adapter wraps `expo-audio`, tests inject a
 * fake, and the native module is never required at import time.
 */
export interface MusicPlayOptions {
  /** Effective volume 0..1 (already ducked by the service). */
  volume: number;
  /** Fires exactly once when the track reaches its natural end. */
  onEnded: () => void;
  /** Fires when the source cannot be loaded or playback breaks. */
  onError: (error: unknown) => void;
}

export interface MusicPlayerPort {
  play(track: MusicTrack, options: MusicPlayOptions): void;
  /** Continue the current track from where it was paused. */
  resume(): void;
  pause(): void;
  /** Applied to the current track; safe before anything is loaded. */
  setVolume(volume: number): void;
  dispose?(): void;
}

/** Resolve a track to something `expo-audio` can load. */
export function toMusicSource(track: MusicTrack): number | { uri: string } {
  if (track.source === 'imported' && track.uri) {
    return { uri: track.uri };
  }
  if (typeof track.assetId === 'number') {
    // Prefer a local file when expo-asset already resolved it; otherwise let
    // expo-audio resolve the Metro asset id itself (same rule as cue clips).
    try {
      const { Asset } = require('expo-asset') as typeof import('expo-asset');
      const resolved = Asset.fromModule(track.assetId);
      if (resolved.localUri && !/^https?:/i.test(resolved.localUri)) {
        return { uri: resolved.localUri };
      }
    } catch {
      // expo-asset is optional here.
    }
    return track.assetId;
  }
  throw new Error(`track ${track.id} (${trackDisplayName(track)}) has no playable source`);
}
