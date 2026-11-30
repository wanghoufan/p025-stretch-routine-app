import { toMusicSource, type MusicPlayerPort } from './musicPlayer';
import type { MusicTrack } from './musicTrack';

/**
 * `expo-audio` adapter for background music.
 *
 * One player instance is reused for every song: switching tracks replaces the
 * source. The native module, and therefore the player, is only created on the
 * first `play()` call, so importing this file is harmless in Jest / Node.
 *
 * End-of-track detection is deliberately belt-and-braces (2026-11-30): the
 * native `didJustFinish` status is used when it arrives, and a 1s watchdog
 * also compares `currentTime` with `duration`. A single missed status event
 * must never leave the playlist stopped after one song.
 *
 * The next song is started from a `setTimeout(0)` instead of directly inside
 * the native status callback: replacing the source re-entrantly from the
 * player's own event dispatch is fragile on Android.
 */
const END_WATCHDOG_MS = 1000;
/** Treat "this close to the end" as finished even if no event arrived. */
const END_TOLERANCE_SEC = 0.4;

export function createExpoAudioMusicPlayer(): MusicPlayerPort {
  let player: import('expo-audio').AudioPlayer | null = null;
  let subscription: { remove(): void } | null = null;
  let handlers: { onEnded: () => void; onError: (error: unknown) => void } | null = null;
  let token = 0;
  let paused = false;
  let startedAt = 0;
  let watchdog: ReturnType<typeof setInterval> | null = null;

  function clearWatchdog(): void {
    if (watchdog !== null) {
      clearInterval(watchdog);
      watchdog = null;
    }
  }

  function finish(activeToken: number): void {
    const active = handlers;
    if (!active || activeToken !== token) {
      return;
    }
    handlers = null;
    clearWatchdog();
    // Leave the native event callback before swapping the source.
    setTimeout(() => {
      if (activeToken === token) {
        active.onEnded();
      }
    }, 0);
  }

  function startWatchdog(activeToken: number, activePlayer: import('expo-audio').AudioPlayer): void {
    clearWatchdog();
    watchdog = setInterval(() => {
      if (activeToken !== token || handlers === null || paused) {
        return;
      }
      try {
        const duration = activePlayer.duration;
        const position = activePlayer.currentTime;
        if (duration > 0 && position >= duration - END_TOLERANCE_SEC) {
          finish(activeToken);
        }
      } catch {
        // A released player is handled by dispose(); nothing to advance.
      }
    }, END_WATCHDOG_MS);
  }

  function ensurePlayer(): import('expo-audio').AudioPlayer {
    if (player) {
      return player;
    }
    const Audio = require('expo-audio') as typeof import('expo-audio');
    player = Audio.createAudioPlayer(null, { keepAudioSessionActive: true });
    player.loop = false;
    void Audio.setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'mixWithOthers',
    }).catch(() => undefined);

    subscription = player.addListener('playbackStatusUpdate', (status) => {
      if (!handlers || paused) {
        return;
      }
      const activeToken = token;

      // A late end-status from the previous source must not end the new song.
      const justStarted = Date.now() - startedAt < 600;
      if (status.didJustFinish && !justStarted) {
        finish(activeToken);
        return;
      }
      if (typeof status.playbackState === 'string' && status.playbackState.includes('error')) {
        const active = handlers;
        handlers = null;
        clearWatchdog();
        active?.onError(new Error(`music playback failed: ${status.playbackState}`));
        return;
      }
      // Fallback: some Android builds deliver the final status without the
      // `didJustFinish` flag. Treat "stopped at the very end" as finished.
      if (
        status.isLoaded &&
        !status.playing &&
        status.duration > 0 &&
        status.currentTime >= status.duration - END_TOLERANCE_SEC &&
        Date.now() - startedAt > 600
      ) {
        finish(activeToken);
      }
    });
    return player;
  }

  return {
    play(track: MusicTrack, options) {
      const activePlayer = ensurePlayer();
      token += 1;
      paused = false;
      startedAt = Date.now();
      const activeToken = token;
      handlers = {
        onEnded: () => {
          if (activeToken === token) {
            options.onEnded();
          }
        },
        onError: (error) => {
          if (activeToken === token) {
            options.onError(error);
          }
        },
      };

      try {
        activePlayer.replace(toMusicSource(track));
      } catch (error) {
        handlers = null;
        clearWatchdog();
        options.onError(error);
        return;
      }

      activePlayer.loop = false;
      try {
        activePlayer.volume = options.volume;
      } catch {
        // Volume is best-effort; the song still plays.
      }
      try {
        activePlayer.play();
      } catch (error) {
        handlers = null;
        clearWatchdog();
        options.onError(error);
        return;
      }
      startWatchdog(activeToken, activePlayer);
    },

    resume() {
      paused = false;
      if (!player) {
        return;
      }
      try {
        player.play();
      } catch (error) {
        handlers?.onError(error);
      }
    },

    pause() {
      paused = true;
      if (!player) {
        return;
      }
      try {
        player.pause();
      } catch {
        // Releasing the player must not throw at the service.
      }
    },

    setVolume(volume) {
      if (!player) {
        return;
      }
      try {
        player.volume = Math.min(1, Math.max(0, volume));
      } catch {
        // Ignored: the player keeps its previous volume.
      }
    },

    dispose() {
      token += 1;
      handlers = null;
      paused = false;
      clearWatchdog();
      subscription?.remove();
      subscription = null;
      if (!player) {
        return;
      }
      try {
        player.remove();
      } catch {
        // Already released.
      }
      player = null;
    },
  };
}
