import {
  clampDuration,
  clampTransition,
  DEFAULT_STEP_DURATION_SEC,
  DEFAULT_TRANSITION_SEC,
} from '../../domain/routine/constants';
import {
  DEFAULT_AMBIENT_SOUND,
  normalizeAmbientSound,
  type AmbientSoundOption,
} from './ambientSound';
import {
  DEFAULT_VOICE_BY_LANGUAGE,
  normalizeVoice,
  type VoiceId,
} from '../../services/audio/voices';
import { DEFAULT_TIME_SCALE, normalizeTimeScale } from './timeScale';
import type { Language } from '../../shared/i18n';

export const APP_LANGUAGE_STORAGE_KEY = 'app_language';
const LANGUAGE_VALUES: Language[] = ['zh', 'en'];

function normalizeLanguage(value: unknown): Language | undefined {
  return typeof value === 'string' && (LANGUAGE_VALUES as string[]).includes(value)
    ? (value as Language)
    : undefined;
}

/**
 * Minimal V1 settings (SPEC US7).
 *
 * Cosmetic personalisation is explicitly out of scope; only values that change
 * speech or timing defaults are configurable.
 */
export interface AppSettings {
  /** Speak cues at all. When off, the runner stays purely visual (FR-031). */
  ttsEnabled: boolean;
  /** Device speech rate multiplier. */
  speechRate: number;
  /** Speech output volume 0..1 (applies to offline clips and system speech). */
  speechVolume: number;
  /** Background music switch; on by default, the user can always turn it off. */
  musicEnabled: boolean;
  /** Background music volume 0..1, before ducking. */
  musicVolume: number;
  /**
   * Global music memory (2026-12-06): the id of the song the user was last on.
   * The next training starts from that song (from its beginning). Null until a
   * song has played once.
   */
  musicLastTrackId: string | null;
  /** Optional "5 秒后开始下一个" warning cue. */
  countdownWarningEnabled: boolean;
  countdownWarningSec: number;
  /** Default duration applied to newly added steps. */
  defaultDurationSec: number;
  /** Default transition applied to new routines/steps. */
  defaultTransitionSec: number;
  /** Global countdown background loop (TASK-011); `silent` plays nothing. */
  ambientSound: AmbientSoundOption;
  /** Offline cue voice for Chinese playback (task C). */
  zhVoice: VoiceId;
  /** Offline cue voice for English playback (task C). */
  enVoice: VoiceId;
  /**
   * Test-only time scale (2026-11-12): 1× / 2× / 6× / 10×.
   *
   * Multiplies the runner's authoritative clock (not the speech). Any value
   * above 1× makes the session a test run: it is shown as 「测试模式」 and is
   * never counted in the training statistics.
   */
  timeScale: number;
  /** Interface language; undefined falls back to the default (zh). */
  app_language?: Language;
}

export const SPEECH_RATE_MIN = 0.5;
export const SPEECH_RATE_MAX = 2;
export const SPEECH_RATE_STEP = 0.1;
export const SPEECH_VOLUME_MIN = 0;
export const SPEECH_VOLUME_MAX = 1;
export const SPEECH_VOLUME_STEP = 0.1;
export const MUSIC_VOLUME_MIN = 0;
export const MUSIC_VOLUME_MAX = 1;
export const MUSIC_VOLUME_STEP = 0.1;
export const COUNTDOWN_WARNING_MIN_SEC = 3;
export const COUNTDOWN_WARNING_MAX_SEC = 15;

export const DEFAULT_SETTINGS: AppSettings = {
  ttsEnabled: true,
  speechRate: 1,
  speechVolume: 1,
  musicEnabled: true,
  musicVolume: 0.5,
  musicLastTrackId: null,
  countdownWarningEnabled: true,
  countdownWarningSec: 5,
  defaultDurationSec: DEFAULT_STEP_DURATION_SEC,
  defaultTransitionSec: DEFAULT_TRANSITION_SEC,
  ambientSound: DEFAULT_AMBIENT_SOUND,
  zhVoice: DEFAULT_VOICE_BY_LANGUAGE.zh,
  enVoice: DEFAULT_VOICE_BY_LANGUAGE.en,
  timeScale: DEFAULT_TIME_SCALE,
};

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

/** Coerce any stored/partial value into a fully valid settings object. */
export function normalizeSettings(input: Partial<AppSettings> = {}): AppSettings {
  return {
    ttsEnabled: input.ttsEnabled ?? DEFAULT_SETTINGS.ttsEnabled,
    speechRate:
      Math.round(clampNumber(input.speechRate ?? NaN, SPEECH_RATE_MIN, SPEECH_RATE_MAX, DEFAULT_SETTINGS.speechRate) * 10) / 10,
    speechVolume:
      Math.round(
        clampNumber(input.speechVolume ?? NaN, SPEECH_VOLUME_MIN, SPEECH_VOLUME_MAX, DEFAULT_SETTINGS.speechVolume) * 10,
      ) / 10,
    musicEnabled: input.musicEnabled ?? DEFAULT_SETTINGS.musicEnabled,
    musicVolume:
      Math.round(
        clampNumber(input.musicVolume ?? NaN, MUSIC_VOLUME_MIN, MUSIC_VOLUME_MAX, DEFAULT_SETTINGS.musicVolume) * 10,
      ) / 10,
    musicLastTrackId:
      typeof input.musicLastTrackId === 'string' && input.musicLastTrackId.length > 0
        ? input.musicLastTrackId
        : DEFAULT_SETTINGS.musicLastTrackId,
    countdownWarningEnabled: input.countdownWarningEnabled ?? DEFAULT_SETTINGS.countdownWarningEnabled,
    countdownWarningSec: Math.round(
      clampNumber(
        input.countdownWarningSec ?? NaN,
        COUNTDOWN_WARNING_MIN_SEC,
        COUNTDOWN_WARNING_MAX_SEC,
        DEFAULT_SETTINGS.countdownWarningSec,
      ),
    ),
    defaultDurationSec: clampDuration(input.defaultDurationSec ?? DEFAULT_SETTINGS.defaultDurationSec),
    defaultTransitionSec: clampTransition(input.defaultTransitionSec ?? DEFAULT_SETTINGS.defaultTransitionSec),
    ambientSound: normalizeAmbientSound(input.ambientSound),
    zhVoice: normalizeVoice('zh', input.zhVoice),
    enVoice: normalizeVoice('en', input.enVoice),
    timeScale: normalizeTimeScale(input.timeScale),
    app_language: normalizeLanguage(input.app_language),
  };
}

/** Flat string record, matching the `app_settings` key/value table. */
export function settingsToRecord(settings: AppSettings): Record<string, string> {
  return {
    ttsEnabled: String(settings.ttsEnabled),
    speechRate: String(settings.speechRate),
    speechVolume: String(settings.speechVolume),
    musicEnabled: String(settings.musicEnabled),
    musicVolume: String(settings.musicVolume),
    musicLastTrackId: settings.musicLastTrackId ?? '',
    countdownWarningEnabled: String(settings.countdownWarningEnabled),
    countdownWarningSec: String(settings.countdownWarningSec),
    defaultDurationSec: String(settings.defaultDurationSec),
    defaultTransitionSec: String(settings.defaultTransitionSec),
    ambientSound: settings.ambientSound,
    zhVoice: settings.zhVoice,
    enVoice: settings.enVoice,
    timeScale: String(settings.timeScale),
    ...(settings.app_language ? { [APP_LANGUAGE_STORAGE_KEY]: settings.app_language } : {}),
  };
}

function parseBoolean(value: string | undefined): boolean | undefined {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  // Anything else is treated as missing so the default applies.
  return undefined;
}

function parseNumber(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function settingsFromRecord(record: Record<string, string>): AppSettings {
  const partial: Partial<AppSettings> = {};
  const ttsEnabled = parseBoolean(record.ttsEnabled);
  if (ttsEnabled !== undefined) {
    partial.ttsEnabled = ttsEnabled;
  }
  const countdownWarningEnabled = parseBoolean(record.countdownWarningEnabled);
  if (countdownWarningEnabled !== undefined) {
    partial.countdownWarningEnabled = countdownWarningEnabled;
  }
  const speechRate = parseNumber(record.speechRate);
  if (speechRate !== undefined) {
    partial.speechRate = speechRate;
  }
  const speechVolume = parseNumber(record.speechVolume);
  if (speechVolume !== undefined) {
    partial.speechVolume = speechVolume;
  }
  const musicEnabled = parseBoolean(record.musicEnabled);
  if (musicEnabled !== undefined) {
    partial.musicEnabled = musicEnabled;
  }
  const musicVolume = parseNumber(record.musicVolume);
  if (musicVolume !== undefined) {
    partial.musicVolume = musicVolume;
  }
  if (record.musicLastTrackId) {
    partial.musicLastTrackId = record.musicLastTrackId;
  }
  const countdownWarningSec = parseNumber(record.countdownWarningSec);
  if (countdownWarningSec !== undefined) {
    partial.countdownWarningSec = countdownWarningSec;
  }
  const defaultDurationSec = parseNumber(record.defaultDurationSec);
  if (defaultDurationSec !== undefined) {
    partial.defaultDurationSec = defaultDurationSec;
  }
  const defaultTransitionSec = parseNumber(record.defaultTransitionSec);
  if (defaultTransitionSec !== undefined) {
    partial.defaultTransitionSec = defaultTransitionSec;
  }
  // `normalizeAmbientSound` already falls back for unknown / missing values.
  partial.ambientSound = normalizeAmbientSound(record.ambientSound);
  partial.zhVoice = normalizeVoice('zh', record.zhVoice);
  partial.enVoice = normalizeVoice('en', record.enVoice);
  // `normalizeTimeScale` falls back to 1× for a missing/unknown value, so an
  // install that predates the setting simply keeps normal speed.
  partial.timeScale = normalizeTimeScale(parseNumber(record.timeScale));
  partial.app_language = normalizeLanguage(record[APP_LANGUAGE_STORAGE_KEY]);
  return normalizeSettings(partial);
}
