import { trackDisplayName, type MusicTrack } from './musicTrack';

/**
 * Playback port for the background-music player.
 *
 * 2026-12-06: the port models a *playlist* instead of a single song. The native
 * adapter wraps `expo-audio`'s `AudioPlaylist` with `loop: 'all'`, so
 * "song ended → next song → after the last one back to the first" is handled
 * by the platform player itself (ExoPlayer REPEAT_MODE_ALL on Android). A
 * single missed `didJustFinish` event can no longer silence the playlist after
 * one song, which was the reported 1.4.1 bug.
 *
 * The service still owns the logical position (for the UI and for the global
 * "where was I" memory); the player reports every index change back through
 * `onTrackChanged`, so manual skips and automatic advances both land there.
 */
export interface MusicPlaylistLoadOptions {
  /** Effective volume 0..1 (already ducked by the service). */
  volume: number;
  /**
   * Start playing immediately. False loads and positions the queue without
   * sound, so a paused session can still show and skip its song.
   */
  autoplay: boolean;
  /** Fires whenever the playlist moves to another index (auto or explicit). */
  onTrackChanged: (index: number) => void;
  /** Fires when a source cannot be loaded or playback breaks. */
  onError: (error: unknown) => void;
}

export interface MusicPlayerPort {
  /** Replace the playlist and start playing from `startIndex`. */
  load(
    playlist: readonly MusicTrack[],
    startIndex: number,
    options: MusicPlaylistLoadOptions,
  ): void;
  /** Continue the current song from where it was paused. */
  resume(): void;
  pause(): void;
  /** Skip forward one song (wraps to the first song at the end). */
  next(): void;
  /** Skip back one song (wraps to the last song at the beginning). */
  previous(): void;
  /** Applied to the current song; safe before anything is loaded. */
  setVolume(volume: number): void;
  dispose?(): void;
}

/** Resolve a track to something `expo-audio` can load. */
export function toMusicSource(track: MusicTrack): number | { uri: string } {
  if (track.uri) {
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
