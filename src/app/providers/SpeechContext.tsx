import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createAudioCueSpeaker } from '../../services/audio/audioCueSpeaker';
import { createExpoAudioClipPlayer } from '../../services/audio/expoAudioClipPlayer';
import { normalizeVoice } from '../../services/audio/voices';
import { createExpoSpeechSpeaker } from '../../services/tts/expoSpeechSpeaker';
import { TtsService, type TtsSpeaker } from '../../services/tts/ttsService';
import { useLanguage } from './LanguageContext';
import { useSettings } from './SettingsContext';

export interface SpeechContextValue {
  tts: TtsService;
  /** Non-fatal speech problem; the runner keeps working visually (FR-031). */
  ttsError: string | null;
  dismissTtsError: () => void;
}

const SpeechContext = createContext<SpeechContextValue | null>(null);

export function SpeechProvider({
  children,
  speaker,
}: {
  children: ReactNode;
  /** Injectable so tests and non-device targets can run without native speech. */
  speaker?: TtsSpeaker;
}) {
  const { settings } = useSettings();
  const { language } = useLanguage();
  const [ttsError, setTtsError] = useState<string | null>(null);

  // Settings are read lazily through refs so a change applies to the next cue
  // instead of rebuilding the service mid-routine (T084).
  const settingsRef = useMemo(() => ({ current: settings }), []);
  settingsRef.current = settings;
  const languageRef = useRef(language);
  languageRef.current = language;

  /**
   * Default channel: packaged mp3 for the selected voice, expo-speech when a
   * clip is missing or cannot play. Read lazily, so switching voice/language
   * affects the very next sentence.
   */
  const offlineSpeaker = useMemo(
    () =>
      createAudioCueSpeaker({
        player: createExpoAudioClipPlayer(),
        fallback: createExpoSpeechSpeaker({ getLanguage: () => languageRef.current }),
        getContext: () => {
          const current = languageRef.current;
          const selected =
            current === 'zh' ? settingsRef.current.zhVoice : settingsRef.current.enVoice;
          return { language: current, voice: normalizeVoice(current, selected) };
        },
      }),
    [],
  );

  const activeSpeaker = speaker ?? offlineSpeaker;

  const tts = useMemo(
    () =>
      new TtsService({
        speaker: activeSpeaker,
        isEnabled: () => settingsRef.current.ttsEnabled,
        getRate: () => settingsRef.current.speechRate,
        getVolume: () => settingsRef.current.speechVolume,
        onError: (error) => {
          setTtsError(error instanceof Error ? error.message : String(error));
        },
      }),
    [activeSpeaker, settingsRef],
  );

  // Switching voice or interface language must not leave the previous voice
  // talking over the new one: stop the current sentence first. Skip the initial
  // mount — nothing can be playing yet.
  const voiceSelectionReady = useRef(false);
  useEffect(() => {
    if (!voiceSelectionReady.current) {
      voiceSelectionReady.current = true;
      return;
    }
    tts.silence();
  }, [language, settings.zhVoice, settings.enVoice, tts]);

  useEffect(() => {
    return () => {
      tts.silence();
      tts.resetSession();
    };
  }, [tts]);

  // Only the speaker we created is ours to release; an injected double belongs
  // to the caller.
  useEffect(() => {
    if (speaker) {
      return;
    }
    return () => {
      offlineSpeaker.dispose();
    };
  }, [offlineSpeaker, speaker]);

  const value = useMemo<SpeechContextValue>(
    () => ({
      tts,
      ttsError,
      dismissTtsError: () => setTtsError(null),
    }),
    [tts, ttsError],
  );

  return <SpeechContext.Provider value={value}>{children}</SpeechContext.Provider>;
}

export function useSpeech(): SpeechContextValue {
  const value = useContext(SpeechContext);
  if (!value) {
    throw new Error('useSpeech 必须在 SpeechProvider 内使用');
  }
  return value;
}
