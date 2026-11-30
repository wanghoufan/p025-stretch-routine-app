import { formatDuration } from '../../shared/utils/format';
import { formatStatsDuration } from '../../features/stats/statsFormat';

/**
 * One bilingual duration formatter (device report: the English UI printed
 * `about 6分3秒`). Units must never mix: the English branch may only emit
 * `h` / `m` / `s`, the Chinese branch keeps the V1 output exactly.
 */
describe('formatDuration: one unit source for both languages', () => {
  it('keeps the Chinese output unchanged', () => {
    expect(formatDuration(363)).toBe('6分3秒');
    expect(formatDuration(345, 'zh')).toBe('5分45秒');
    expect(formatDuration(180, 'zh')).toBe('3分');
    expect(formatDuration(45, 'zh')).toBe('45秒');
    expect(formatDuration(0, 'zh')).toBe('0秒');
    expect(formatDuration(3_930, 'zh')).toBe('1小时5分');
  });

  it('renders English units on the English UI', () => {
    expect(formatDuration(363, 'en')).toBe('6m 3s');
    expect(formatDuration(345, 'en')).toBe('5m 45s');
    expect(formatDuration(180, 'en')).toBe('3m');
    expect(formatDuration(45, 'en')).toBe('45s');
    expect(formatDuration(0, 'en')).toBe('0s');
    expect(formatDuration(3_930, 'en')).toBe('1h 5m');
  });

  it('never lets a Chinese unit reach the English output', () => {
    for (let seconds = 0; seconds <= 7_200; seconds += 7) {
      expect(formatDuration(seconds, 'en')).not.toMatch(/[分秒小时]/);
    }
  });

  it('rounds to whole seconds and clamps negatives', () => {
    expect(formatDuration(-5, 'en')).toBe('0s');
    expect(formatDuration(-5, 'zh')).toBe('0秒');
    expect(formatDuration(59.6)).toBe('1分');
    expect(formatDuration(59.6, 'en')).toBe('1m');
  });

  it('keeps the stats wrapper on the same formatter', () => {
    expect(formatStatsDuration(110_000, 'zh')).toBe('1分50秒');
    expect(formatStatsDuration(110_000, 'en')).toBe('1m 50s');
    expect(formatStatsDuration(45_000, 'en')).toBe('45s');
  });
});
