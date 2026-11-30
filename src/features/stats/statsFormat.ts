import type { Language } from '../../shared/i18n';
import { formatDuration } from '../../shared/utils/format';

/**
 * Duration formatting for the history stats screen (TASK-021-B2).
 *
 * Counts are actual action time (milliseconds, monotonic-derived). The units
 * now come from the one bilingual `formatDuration`, so the stats screen, the
 * home cards, the routine detail, the runner and the completion screen can
 * never disagree on a unit or leak 分/秒 into the English UI. This wrapper
 * only keeps the millisecond input (and its call sites) stable.
 */

/** `110_000` -> `1分50秒` / `1m 50s`; `45_000` -> `45秒` / `45s`. */
export function formatStatsDuration(milliseconds: number, language: Language): string {
  return formatDuration(Math.max(0, milliseconds) / 1000, language);
}
