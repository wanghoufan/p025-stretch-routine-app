/** Human-readable duration formatting shared by every screen. */

import type { Language } from '../i18n';

/**
 * The one bilingual duration formatter (TASK: English UI leaked 分/秒).
 *
 * `95` -> `1分35秒` / `1m 35s`; `45` -> `45秒` / `45s`; `120` -> `2分` / `2m`;
 * `3_930_000` ms worth of seconds -> `1小时5分` / `1h 5m`.
 *
 * Units never mix: the English branch emits only `h` / `m` / `s`, so no screen
 * can accidentally concatenate a Chinese unit onto an English sentence. The
 * Chinese branch keeps the V1 output byte-for-byte.
 */
export function formatDuration(seconds: number, language: Language = 'zh'): string {
  const safe = Math.max(0, Math.round(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const rest = safe % 60;

  if (language === 'en') {
    if (hours > 0) {
      return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    }
    if (minutes === 0) {
      return `${rest}s`;
    }
    return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
  }

  if (hours > 0) {
    return minutes > 0 ? `${hours}小时${minutes}分` : `${hours}小时`;
  }
  if (minutes === 0) {
    return `${rest}秒`;
  }
  if (rest === 0) {
    return `${minutes}分`;
  }
  return `${minutes}分${rest}秒`;
}

/** Milliseconds -> `m:ss` countdown label (digits only, never a unit). */
export function formatClock(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/** Seconds -> whole minutes, rounded up, never below 1 for a non-empty routine. */
export function estimateMinutes(seconds: number): number {
  return Math.max(1, Math.round(seconds / 60));
}
