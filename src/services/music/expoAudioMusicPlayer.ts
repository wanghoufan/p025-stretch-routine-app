import type { AudioPlaylist, AudioPlaylistStatus } from 'expo-audio';
import { toMusicSource, type MusicPlayerPort } from './musicPlayer';
import type { MusicTrack } from './musicTrack';

/**
 * `expo-audio` adapter for background music (rewritten 2026-12-06).
 *
 * Why a native playlist instead of one `AudioPlayer` per song:
 * the 1.4.1 player swapped the source itself and detected "song finished" with
 * `didJustFinish` plus a currentTime/duration watchdog. On Android that
 * combination is fragile — after `STATE_ENDED` the merged status keeps
 * `playing: true` (the transient pause is suppressed by expo-audio), so the
 * watchdog never fires, and one lost end event leaves the playlist silent.
 *
 * `AudioPlaylist` hands the whole queue to ExoPlayer with REPEAT_MODE_ALL, so
 * the platform advances (and wraps) the songs on its own. `next()` / `previous()`
 * are also native, which keeps manual skips and automatic advances consistent.
 * Both surfaces report the index, so a missed `trackChanged` still gets caught
 * by the 500 ms `playlistStatusUpdate` stream (belt and braces).
 *
 * The native module is required lazily: importing this file stays harmless in
 * Jest / Node.
 */
export function createExpoAudioMusicPlayer(): MusicPlayerPort {
  let playlist: AudioPlaylist | null = null;
  let subscriptions: { remove(): void }[] = [];
  let handlers: { onTrackChanged: (index: number) => void; onError: (error: unknown) => void } | null =
    null;
  let sourcesKey = '';
  let lastIndex = -1;

  function clampVolume(value: number): number {
    if (!Number.isFinite(value)) {
      return 1;
    }
    return Math.min(1, Math.max(0, value));
  }

  function reportIndex(index: number): void {
    if (!handlers || index < 0 || index === lastIndex) {
      return;
    }
    lastIndex = index;
    handlers.onTrackChanged(index);
  }

  function reportError(error: unknown): void {
    const active = handlers;
    if (!active) {
      return;
    }
    // eslint-disable-next-line no-console
    console.warn('[music] error', error instanceof Error ? error.message : String(error));
    active.onError(error);
  }

  function teardown(): void {
    for (const subscription of subscriptions) {
      try {
        subscription.remove();
      } catch {
        // The native object may already be released.
      }
    }
    subscriptions = [];
    if (playlist) {
      try {
        playlist.destroy();
      } catch {
        // Already released.
      }
    }
    playlist = null;
    sourcesKey = '';
    lastIndex = -1;
  }

  function buildPlaylist(tracks: readonly MusicTrack[], key: string): AudioPlaylist {
    if (playlist && sourcesKey === key) {
      return playlist;
    }
    teardown();

    const Audio = require('expo-audio') as typeof import('expo-audio');
    const created = Audio.createAudioPlaylist({
      sources: tracks.map(toMusicSource),
      // ExoPlayer REPEAT_MODE_ALL: a finished song advances; the last wraps.
      loop: 'all',
      updateInterval: 500,
    });

    subscriptions.push(
      created.addListener('trackChanged', (event) => {
        reportIndex(event.currentIndex);
      }),
    );
    subscriptions.push(
      created.addListener('playlistStatusUpdate', (status: AudioPlaylistStatus) => {
        // Some Android builds only deliver status updates; never rely on a
        // single event channel for the index.
        reportIndex(status.currentIndex);
        const error = (status as AudioPlaylistStatus & { error?: { message?: string } }).error;
        if (error?.message) {
          reportError(new Error(`music playback failed: ${error.message}`));
        }
      }),
    );

    void Audio.setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'mixWithOthers',
    }).catch(() => undefined);

    playlist = created;
    sourcesKey = key;
    return created;
  }

  return {
    load(tracks, startIndex, options) {
      const key = tracks.map((track) => track.id).join('|');
      const active = buildPlaylist(tracks, key);

      handlers = { onTrackChanged: options.onTrackChanged, onError: options.onError };
      lastIndex = startIndex;
      try {
        active.volume = clampVolume(options.volume);
        active.loop = 'all';
        // A fresh load always starts the remembered song from its beginning,
        // which is exactly the requested "next session resumes that song".
        if (startIndex > 0) {
          active.skipTo(startIndex);
        }
        // Always restart the remembered song from its beginning, even when the
        // playlist object is reused and skipTo() lands on the index already
        // selected (where it would otherwise keep the old playback position).
        void active.seekTo(0).catch(() => undefined);
        if (options.autoplay) {
          active.play();
        }
      } catch (error) {
        reportError(error);
      }
    },

    resume() {
      try {
        playlist?.play();
      } catch (error) {
        reportError(error);
      }
    },

    pause() {
      try {
        playlist?.pause();
      } catch {
        // A released playlist must not throw at the service.
      }
    },

    next() {
      try {
        playlist?.next();
      } catch (error) {
        reportError(error);
      }
    },

    previous() {
      try {
        playlist?.previous();
      } catch (error) {
        reportError(error);
      }
    },

    setVolume(volume) {
      if (!playlist) {
        return;
      }
      try {
        playlist.volume = clampVolume(volume);
      } catch {
        // Ignored: the player keeps its previous volume.
      }
    },

    dispose() {
      handlers = null;
      teardown();
    },
  };
}
