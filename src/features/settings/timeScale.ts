import type { Language } from '../../shared/i18n';

/**
 * 「时光流速」— test-only time scale (2026-11-12).
 *
 * The runner timeline runs `scale` times faster than real time: a 60s action
 * at 6× is really finished after 10s. Speech clips are NOT speeded up; only
 * the authoritative clock is, so every cue (step start, the ten-second
 * warning, transitions, completion) still fires on the *routine* second it
 * belongs to.
 *
 * A session that ever ran at a scale other than 1× is a test run and is never
 * counted in the training statistics.
 */

/** The only accepted values; anything else normalises back to 1×. */
export const TIME_SCALE_OPTIONS = [1, 2, 6, 10] as const;

export type TimeScaleOption = (typeof TIME_SCALE_OPTIONS)[number];

export const DEFAULT_TIME_SCALE: TimeScaleOption = 1;

/** Coerce any stored/partial value into one of `TIME_SCALE_OPTIONS`. */
export function normalizeTimeScale(value: unknown): TimeScaleOption {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const match = TIME_SCALE_OPTIONS.find((option) => option === value);
    if (match !== undefined) {
      return match;
    }
  }
  return DEFAULT_TIME_SCALE;
}

/** True for every scale that makes the session a test run (not counted). */
export function isTestTimeScale(scale: number): boolean {
  return normalizeTimeScale(scale) !== 1;
}

/** `1×` / `2×` / `6×` / `10×` — language-neutral. */
export function timeScaleLabel(scale: number): string {
  return `${normalizeTimeScale(scale)}×`;
}

/**
 * Bilingual copy for the setting and the runner badge.
 *
 * The strings live here instead of `shared/i18n` because this feature owns
 * both surfaces (settings + runner) and the shared catalogue is out of scope
 * for the change; every string is still provided in both languages.
 */
export function timeScaleSectionTitle(language: Language): string {
  return language === 'en' ? 'Time flow (test)' : '时光流速（测试）';
}

/** Label of the radio group itself, under the section title. */
export function timeScaleGroupLabel(language: Language): string {
  return language === 'en' ? 'Speed' : '倍速';
}

export function timeScaleHint(language: Language): string {
  return language === 'en'
    ? 'Speeds up the countdown only (voice clips stay at normal speed). 6× makes a 60-second action take 10 seconds. Any session run above 1× is a test run and is NOT counted in your statistics.'
    : '只加快计时，语音仍原速播放：6× 时 60 秒动作实际只走 10 秒。不是 1× 的这次训练属于测试，不计入历史统计。';
}

export function timeScaleOptionDescription(language: Language, scale: number): string {
  if (normalizeTimeScale(scale) === 1) {
    return language === 'en' ? 'Normal speed; counted in stats' : '正常速度，计入统计';
  }
  return language === 'en'
    ? `${normalizeTimeScale(scale)}× speed; not counted in stats`
    : `${normalizeTimeScale(scale)} 倍速，不计入统计`;
}

/** Runner badge, e.g. 「测试模式 · 6×」 / "Test mode · 6×". */
export function testModeBadge(language: Language, scale: number): string {
  const value = normalizeTimeScale(scale);
  return language === 'en' ? `Test mode · ${value}×` : `测试模式 · ${value}×`;
}

/** Second line under the badge: why the run will not be archived. */
export function testModeNote(language: Language): string {
  return language === 'en'
    ? 'This session will not be counted in your statistics.'
    : '本次训练不计入历史统计。';
}
