import type { TtsSpeaker } from './ttsService';

/**
 * `expo-speech` adapter — the fallback channel.
 *
 * The module is required lazily so importing the TTS layer never pulls native
 * code into a non-device environment (tests, node validation). The language is
 * read per utterance so a UI language switch changes the fallback voice too.
 */
export function createExpoSpeechSpeaker(options: {
  getLanguage?: () => 'zh' | 'en';
} = {}): TtsSpeaker {
  const getLanguage = options.getLanguage;

  return {
    speak(text, speechOptions) {
      const Speech = require('expo-speech') as typeof import('expo-speech');
      Speech.speak(text, {
        language: getLanguage?.() === 'en' ? 'en-US' : 'zh-CN',
        rate: speechOptions.rate,
        volume: speechOptions.volume ?? 1,
        onDone: speechOptions.onDone,
        onStopped: speechOptions.onDone,
        onError: speechOptions.onError,
      });
    },
    stop() {
      const Speech = require('expo-speech') as typeof import('expo-speech');
      Speech.stop();
    },
  };
}
