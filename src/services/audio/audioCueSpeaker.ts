import type { TtsSpeaker } from '../tts/ttsService';
import { CLIP_ASSETS } from './clipRegistry';
import type { ClipPlayer } from './clipPlayer';
import { fixedClipCandidatesForCue } from './stepClipResolver';
import type { AudioLanguage } from './voices';

/**
 * Offline-first cue speaker (task C).
 *
 * Order of preference for every cue:
 *   1. the packaged mp3 sequence for the selected voice and interface language;
 *   2. `expo-speech` with the cue text when a recording is missing;
 *   3. `expo-speech` again when a recording fails at playback time.
 *
 * A fallback is logged exactly once per voice + clip, never on every tick. That
 * keeps a missing recording diagnosable without flooding the device log.
 */

export interface AudioCueContext {
  language: AudioLanguage;
  voice: string;
}

export interface AudioCueSpeakerOptions {
  player: ClipPlayer;
  fallback: TtsSpeaker;
  /** Read lazily: a settings change applies to the next sentence (T084). */
  getContext: () => AudioCueContext;
  /** Injectable for tests; defaults to the generated registry. */
  resolveAsset?: (voice: string, clipKey: string) => number | undefined;
  /** Injectable for tests; defaults to `console.warn`. */
  log?: (message: string) => void;
}

export interface AudioCueSpeaker extends TtsSpeaker {
  dispose(): void;
}

function defaultResolveAsset(voice: string, clipKey: string): number | undefined {
  return CLIP_ASSETS[voice]?.[clipKey];
}

export function createAudioCueSpeaker(options: AudioCueSpeakerOptions): AudioCueSpeaker {
  const resolveAsset = options.resolveAsset ?? defaultResolveAsset;
  const log = options.log ?? ((message: string) => console.warn(message));
  const logged = new Set<string>();
  let token = 0;

  function logOnce(key: string, message: string): void {
    if (logged.has(key)) {
      return;
    }
    logged.add(key);
    log(message);
  }

  function speakFallback(
    text: string,
    speechOptions: Parameters<TtsSpeaker['speak']>[1],
  ): void {
    if (!text.trim()) {
      speechOptions.onDone?.();
      return;
    }
    try {
      options.fallback.speak(text, speechOptions);
    } catch (error) {
      speechOptions.onError?.(error);
    }
  }

  return {
    speak(text, speechOptions) {
      const { voice } = options.getContext();

      // TtsService already serialises cues; this is the belt-and-braces guard
      // that neither channel can still be talking when the next cue starts.
      try {
        options.player.stop();
      } catch {
        // A stale player must not block the new cue.
      }
      try {
        options.fallback.stop();
      } catch {
        // Same contract as TtsSpeaker.stop.
      }

      const candidates = [
        ...(speechOptions.clipKeys ?? []),
        ...fixedClipCandidatesForCue(speechOptions.cueKey ?? ''),
      ];
      const uniqueCandidates = [...new Set(candidates)];
      const assets: { key: string; asset: number }[] = [];
      for (const key of uniqueCandidates) {
        const asset = resolveAsset(voice, key);
        if (typeof asset === 'number') {
          assets.push({ key, asset });
        }
      }

      if (assets.length === 0) {
        logOnce(
          `missing:${voice}:${uniqueCandidates.join('|') || text}`,
          `[audio-cue] no clip for voice=${voice} keys=${uniqueCandidates.join(',') || '(none)'}; falling back to expo-speech`,
        );
        speakFallback(text, speechOptions);
        return;
      }

      const activeToken = ++token;
      let index = 0;
      let failed = false;
      let completed = false;

      const failOnce = (key: string, error: unknown): void => {
        if (failed || completed || activeToken !== token) {
          return;
        }
        failed = true;
        try {
          options.player.stop();
        } catch {
          // Ignore: the fallback is the recovery path.
        }
        logOnce(
          `failed:${voice}:${key}`,
          `[audio-cue] clip playback failed for voice=${voice} key=${key}: ${
            error instanceof Error ? error.message : String(error)
          }; falling back to expo-speech`,
        );
        speakFallback(text, speechOptions);
      };

      const playNext = (): void => {
        if (failed || activeToken !== token) {
          return;
        }
        if (index >= assets.length) {
          if (!completed) {
            completed = true;
            speechOptions.onDone?.();
          }
          return;
        }
        const next = assets[index++];
        try {
          options.player.play(next.asset, {
            rate: speechOptions.rate,
            volume: speechOptions.volume ?? 1,
            onDone: playNext,
            onError: (error) => failOnce(next.key, error),
          });
        } catch (error) {
          failOnce(next.key, error);
        }
      };

      playNext();
    },

    stop() {
      token += 1;
      // Silence both channels: a fallback utterance must not keep talking over
      // the next clip when the user pauses, skips or switches voice.
      try {
        options.player.stop();
      } catch {
        // Best-effort, same contract as TtsSpeaker.stop.
      }
      options.fallback.stop();
    },

    dispose() {
      token += 1;
      try {
        options.player.dispose?.();
      } catch {
        // Already released.
      }
    },
  };
}
