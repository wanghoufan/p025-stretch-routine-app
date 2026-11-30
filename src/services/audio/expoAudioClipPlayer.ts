import type { ClipPlayer, ClipPlaybackOptions } from './clipPlayer';

/**
 * `expo-audio` adapter for pre-recorded cue clips.
 *
 * One player instance is reused for every clip: cues are short and strictly
 * sequential, so replacing the source is cheaper than creating a player per
 * sentence. A watchdog converts a silent load failure into an error so the
 * caller can fall back to system speech instead of going quiet.
 */

const LOAD_TIMEOUT_MS = 8000;

function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) {
    return 1;
  }
  return Math.min(1.3, Math.max(0.7, rate));
}

/**
 * Apply the optional per-clip settings without ever being able to abort the
 * playback.
 *
 * `playbackRate` is a **getter-only** property on the native SharedObject: the
 * Android module registers `Property("playbackRate") { … }` with no `.set`
 * block, so `player.playbackRate = x` throws
 * `Cannot assign to property 'playbackRate' which has only a getter` in a
 * release build. `setPlaybackRate()` is the supported entry point (it exists on
 * both native and web players); when it is missing we simply keep the default
 * 1.0 rather than failing the whole clip.
 */
function applyPlaybackSettings(
  player: import('expo-audio').AudioPlayer,
  rate: number,
  volume: number,
): void {
  const setter = (player as { setPlaybackRate?: unknown }).setPlaybackRate;
  if (typeof setter === 'function') {
    try {
      (setter as (value: number) => void).call(player, clampRate(rate));
    } catch {
      // Speed is a nicety; playback continues at the player's default rate.
    }
  }

  // Pitch correction and volume do have native setters, but each is guarded on
  // its own so one platform quirk cannot take the clip down with it.
  try {
    player.shouldCorrectPitch = true;
  } catch {
    // Ignored: pitch correction is not required for cues to be intelligible.
  }

  try {
    player.volume = Math.min(1, Math.max(0, volume));
  } catch {
    // Ignored: the player keeps its own volume.
  }
}

/**
 * Prefer the packaged file URI when `expo-asset` has already resolved it;
 * otherwise hand the Metro asset id to expo-audio, which resolves it itself.
 * Never triggers a download — cue audio is local by construction.
 */
function toAudioSource(asset: number): number | { uri: string } {
  try {
    const { Asset } = require('expo-asset') as typeof import('expo-asset');
    const resolved = Asset.fromModule(asset);
    // In development Metro can expose an http:// URI. Only take a local path;
    // otherwise let expo-audio resolve the bundled asset id itself.
    if (resolved.localUri && !/^https?:/i.test(resolved.localUri)) {
      return { uri: resolved.localUri };
    }
  } catch {
    // expo-asset is optional here; the asset id path works without it.
  }
  return asset;
}

export function createExpoAudioClipPlayer(): ClipPlayer {
  let player: import('expo-audio').AudioPlayer | null = null;
  let subscription: { remove(): void } | null = null;
  let current: (ClipPlaybackOptions & { token: number }) | null = null;
  let token = 0;
  let started = false;
  let watchdog: ReturnType<typeof setTimeout> | null = null;

  function clearWatchdog(): void {
    if (watchdog !== null) {
      clearTimeout(watchdog);
      watchdog = null;
    }
  }

  function fail(error: unknown): void {
    const active = current;
    if (!active) {
      return;
    }
    current = null;
    clearWatchdog();
    try {
      player?.pause();
    } catch {
      // The original error is the useful one.
    }
    active.onError(error);
  }

  function finish(): void {
    const active = current;
    if (!active) {
      return;
    }
    current = null;
    clearWatchdog();
    active.onDone();
  }

  function ensurePlayer(): import('expo-audio').AudioPlayer {
    if (player) {
      return player;
    }
    const Audio = require('expo-audio') as typeof import('expo-audio');
    player = Audio.createAudioPlayer(null, { keepAudioSessionActive: true });
    // Mix with the ambient loop instead of stealing its focus; both are part of
    // one foreground experience. Speech must also play with the silent switch on.
    void Audio.setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'mixWithOthers',
    }).catch(() => undefined);

    subscription = player.addListener('playbackStatusUpdate', (status) => {
      if (!current) {
        return;
      }
      if (status.didJustFinish) {
        finish();
        return;
      }
      if (status.playing) {
        started = true;
        clearWatchdog();
        return;
      }
      if (typeof status.playbackState === 'string' && status.playbackState.includes('error')) {
        fail(new Error(`clip playback failed: ${status.playbackState}`));
      }
    });
    return player;
  }

  return {
    play(asset, options) {
      const activePlayer = ensurePlayer();
      token += 1;
      const activeToken = token;
      current = { ...options, token: activeToken };
      started = false;
      clearWatchdog();

      try {
        activePlayer.replace(toAudioSource(asset));
      } catch (error) {
        fail(error);
        return;
      }

      // Settings are best-effort and must never prevent `play()` below.
      applyPlaybackSettings(activePlayer, options.rate, options.volume ?? 1);

      try {
        activePlayer.play();
      } catch (error) {
        fail(error);
        return;
      }

      watchdog = setTimeout(() => {
        if (current?.token === activeToken && !started) {
          fail(new Error('clip did not start playing'));
        }
      }, LOAD_TIMEOUT_MS);
    },

    stop() {
      token += 1;
      current = null;
      started = false;
      clearWatchdog();
      if (!player) {
        return;
      }
      try {
        player.pause();
      } catch {
        // Stopping is best-effort; a released player must not throw at the caller.
      }
    },

    dispose() {
      token += 1;
      current = null;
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
