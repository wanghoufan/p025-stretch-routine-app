/**
 * Offline voice catalogue (task C).
 *
 * Eight pre-recorded edge-tts voices ship with the app: four Chinese and four
 * English. The settings screen shows the four voices of the current interface
 * language, and each language keeps its own selection so switching languages
 * falls back to that language's default voice instead of an incompatible one.
 */

export type AudioLanguage = 'zh' | 'en';

export type VoiceId =
  | 'xiaoxiao'
  | 'xiaoyi'
  | 'yunxi'
  | 'yunjian'
  | 'aria'
  | 'jenny'
  | 'guy'
  | 'andrew';

export interface VoiceOption {
  id: VoiceId;
  language: AudioLanguage;
  /** Chinese UI label. */
  labelZh: string;
  /** English UI label. */
  labelEn: string;
  descriptionZh: string;
  descriptionEn: string;
}

const ZH_VOICES: readonly VoiceOption[] = [
  {
    id: 'xiaoxiao',
    language: 'zh',
    labelZh: '晓晓 · 女声',
    labelEn: 'Xiaoxiao · Female',
    descriptionZh: '温和清晰，默认中文音色',
    descriptionEn: 'Warm and clear; default Chinese voice',
  },
  {
    id: 'xiaoyi',
    language: 'zh',
    labelZh: '晓伊 · 女声',
    labelEn: 'Xiaoyi · Female',
    descriptionZh: '轻快明亮',
    descriptionEn: 'Light and bright',
  },
  {
    id: 'yunxi',
    language: 'zh',
    labelZh: '云希 · 男声',
    labelEn: 'Yunxi · Male',
    descriptionZh: '沉稳偏低',
    descriptionEn: 'Calm and lower pitched',
  },
  {
    id: 'yunjian',
    language: 'zh',
    labelZh: '云健 · 男声',
    labelEn: 'Yunjian · Male',
    descriptionZh: '有力，适合力量训练',
    descriptionEn: 'Energetic, suited to strength work',
  },
];

const EN_VOICES: readonly VoiceOption[] = [
  {
    id: 'aria',
    language: 'en',
    labelZh: 'Aria · 女声',
    labelEn: 'Aria · Female',
    descriptionZh: '自然美式发音，默认英文音色',
    descriptionEn: 'Natural US accent; default English voice',
  },
  {
    id: 'jenny',
    language: 'en',
    labelZh: 'Jenny · 女声',
    labelEn: 'Jenny · Female',
    descriptionZh: '清晰友好',
    descriptionEn: 'Clear and friendly',
  },
  {
    id: 'guy',
    language: 'en',
    labelZh: 'Guy · 男声',
    labelEn: 'Guy · Male',
    descriptionZh: '平稳男声',
    descriptionEn: 'Steady male voice',
  },
  {
    id: 'andrew',
    language: 'en',
    labelZh: 'Andrew · 男声',
    labelEn: 'Andrew · Male',
    descriptionZh: '低沉有力',
    descriptionEn: 'Deep and confident',
  },
];

export const VOICE_OPTIONS: Record<AudioLanguage, readonly VoiceOption[]> = {
  zh: ZH_VOICES,
  en: EN_VOICES,
};

export const DEFAULT_VOICE_BY_LANGUAGE: Record<AudioLanguage, VoiceId> = {
  zh: 'xiaoxiao',
  en: 'aria',
};

const VOICE_IDS_BY_LANGUAGE: Record<AudioLanguage, readonly string[]> = {
  zh: ZH_VOICES.map((option) => option.id),
  en: EN_VOICES.map((option) => option.id),
};

export function isVoiceIdForLanguage(language: AudioLanguage, value: unknown): value is VoiceId {
  return typeof value === 'string' && VOICE_IDS_BY_LANGUAGE[language].includes(value);
}

/** Coerce a stored / partial value to a voice that exists for `language`. */
export function normalizeVoice(language: AudioLanguage, value: unknown): VoiceId {
  return isVoiceIdForLanguage(language, value) ? value : DEFAULT_VOICE_BY_LANGUAGE[language];
}

export function voiceLabel(option: VoiceOption, language: AudioLanguage): string {
  return language === 'en' ? option.labelEn : option.labelZh;
}

export function voiceDescription(option: VoiceOption, language: AudioLanguage): string {
  return language === 'en' ? option.descriptionEn : option.descriptionZh;
}

/** Stable testID for one voice row in the settings radio group. */
export function voiceTestId(voice: VoiceId): string {
  return `settings-voice-${voice}`;
}
