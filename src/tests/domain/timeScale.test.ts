import { advanceRunner, applyRunnerControl, startRunner } from '../../features/runner/domain/runnerMachine';
import { rebaseSessionTimeScale } from '../../features/runner/domain/timeScaleRebase';
import { phaseElapsedMs, remainingMs, remainingSec } from '../../features/runner/domain/runnerTime';
import { classifyTerminalSession } from '../../domain/statistics/history';
import { buildCues } from '../../features/runner/services/runnerCueCoordinator';
import { DEFAULT_SETTINGS } from '../../features/settings/settingsModel';
import {
  TIME_SCALE_OPTIONS,
  normalizeTimeScale,
  testModeBadge,
  testModeNote,
  timeScaleHint,
  timeScaleOptionDescription,
  timeScaleSectionTitle,
} from '../../features/settings/timeScale';
import { makeSteps } from '../support/fixtures';
import type { RoutineStep } from '../../domain/routine/RoutineStep';
import type { ActiveSession } from '../../domain/session/ActiveSession';

/**
 * 「时光流速」 test-only speed-up (2026-11-12).
 *
 * A 60s action at 6× is really over after 10s. Only the authoritative timeline
 * is scaled: durations, the ten-second warning, transitions and stage changes
 * all still follow routine seconds, and any run above 1× is excluded from the
 * statistics.
 */

function start(steps: RoutineStep[], timeScale = 1): ActiveSession {
  return startRunner({
    sessionId: 'ses-speed',
    routineId: 'r1',
    routineName: '倍速流程',
    steps,
    nowElapsedMs: 0,
    wallMs: 0,
    bootCount: 1,
    timeScale,
  }).session;
}

const ONE_STEP = makeSteps([['A', 60, 0]]);

describe('时光流速 — 计时换算', () => {
  it('6× 下 60 秒动作 10 秒结束', () => {
    const session = start(ONE_STEP, 6);

    const almost = advanceRunner(session, ONE_STEP, 9_999, 6);
    expect(almost.session.state).toBe('RUNNING_STEP');
    expect(almost.events).toEqual([]);

    // Halfway through the real elapsed time, the countdown shows routine time.
    expect(remainingMs(session, 5_000, 6)).toBe(30_000);
    expect(remainingSec(session, 5_000, 6)).toBe(30);

    const done = advanceRunner(session, ONE_STEP, 10_000, 6);
    expect(done.session.state).toBe('COMPLETED');
    expect(done.events).toEqual([{ type: 'COMPLETED' }]);
  });

  it('过渡与阶段切换同样按缩放后的时间走', () => {
    const steps = makeSteps([
      ['A', 60, 10],
      ['B', 30, 0],
    ]);
    const session = start(steps, 6);

    // 60s step -> 10s real; the 10s transition then only needs 1.667s real.
    const atTransition = advanceRunner(session, steps, 10_000, 6);
    expect(atTransition.session.state).toBe('RUNNING_TRANSITION');
    expect(remainingMs(atTransition.session, 10_000, 6)).toBe(10_000);

    const justBefore = advanceRunner(atTransition.session, steps, 11_666, 6);
    expect(justBefore.session.state).toBe('RUNNING_TRANSITION');

    const atStep = advanceRunner(atTransition.session, steps, 11_667, 6);
    expect(atStep.session.state).toBe('RUNNING_STEP');
    expect(atStep.session.currentStepIndex).toBe(1);
    expect(remainingSec(atStep.session, 11_667, 6)).toBe(30);
  });

  it('1× 不受影响：60 秒动作仍要 60 秒', () => {
    const session = start(ONE_STEP, 1);

    expect(session.statsEligible).toBe(true);
    expect(advanceRunner(session, ONE_STEP, 10_000, 1).session.state).toBe('RUNNING_STEP');
    expect(advanceRunner(session, ONE_STEP, 59_999, 1).session.state).toBe('RUNNING_STEP');

    const done = advanceRunner(session, ONE_STEP, 60_000, 1);
    expect(done.session.state).toBe('COMPLETED');
    expect(done.events).toEqual([{ type: 'COMPLETED' }]);
  });

  it('暂停在 6× 下仍然冻结时间', () => {
    const session = start(ONE_STEP, 6);

    const paused = applyRunnerControl(session, ONE_STEP, { type: 'PAUSE' }, 5_000, 6).session;
    expect(paused.state).toBe('PAUSED_STEP');
    // 100 real seconds pass while paused: routine time stays frozen.
    expect(phaseElapsedMs(paused, 105_000, 6)).toBe(30_000);
    expect(remainingMs(paused, 105_000, 6)).toBe(30_000);

    const resumed = applyRunnerControl(paused, ONE_STEP, { type: 'RESUME' }, 105_000, 6).session;
    expect(remainingMs(resumed, 105_000, 6)).toBe(30_000);
    expect(advanceRunner(resumed, ONE_STEP, 109_999, 6).session.state).toBe('RUNNING_STEP');

    const done = advanceRunner(resumed, ONE_STEP, 110_000, 6);
    expect(done.session.state).toBe('COMPLETED');
    expect(done.events).toEqual([{ type: 'COMPLETED' }]);
  });
});

describe('时光流速 — 统计口径', () => {
  it('非 1× 的会话不计入统计（整场排除）', () => {
    const session = start(ONE_STEP, 6);
    expect(session.statsEligible).toBe(false);

    const done = advanceRunner(session, ONE_STEP, 10_000, 6).session;
    expect(done.state).toBe('COMPLETED');
    // Nothing is settled into the ledger, so nothing can be archived.
    expect(done.statsTotalStepMs).toBe(0);
    expect(done.statsStepLedger).toEqual({});
    expect(classifyTerminalSession(done)).toEqual({
      kind: 'excluded',
      reason: 'session-not-eligible',
    });
  });

  it('1× 的会话照常计入统计', () => {
    const session = start(ONE_STEP, 1);
    const done = advanceRunner(session, ONE_STEP, 60_000, 1).session;

    expect(done.statsEligible).toBe(true);
    expect(done.statsTotalStepMs).toBe(60_000);
    expect(classifyTerminalSession(done)).toEqual({
      kind: 'archive',
      endState: 'COMPLETED',
      endedEarly: false,
    });
  });

  it('中途切到 6× 后本场不再计入，即使再切回 1×', () => {
    const session = start(ONE_STEP, 1);

    const spedUp = rebaseSessionTimeScale(session, 20_000, 1, 6);
    expect(spedUp.statsEligible).toBe(false);

    const backToNormal = rebaseSessionTimeScale(spedUp, 21_000, 6, 1);
    expect(backToNormal.statsEligible).toBe(false);
  });
});

describe('时光流速 — 会话中途切换', () => {
  it('1× 切 6× 时按当前剩余时间继续，不重置', () => {
    const session = start(ONE_STEP, 1);

    // 20s of a 60s step already ran at 1×; switching must keep 40s left.
    const switched = rebaseSessionTimeScale(session, 20_000, 1, 6);
    expect(remainingSec(switched, 20_000, 6)).toBe(40);

    // Those 40 routine seconds now take ~6.667 real seconds.
    expect(advanceRunner(switched, ONE_STEP, 26_600, 6).session.state).toBe('RUNNING_STEP');

    const done = advanceRunner(switched, ONE_STEP, 26_700, 6);
    expect(done.session.state).toBe('COMPLETED');
    expect(done.events).toEqual([{ type: 'COMPLETED' }]);
  });

  it('6× 切回 1× 时同样保留剩余时间', () => {
    const session = start(ONE_STEP, 6);

    // 5 real seconds at 6× = 30 routine seconds; 30s are left.
    const switched = rebaseSessionTimeScale(session, 5_000, 6, 1);
    expect(remainingSec(switched, 5_000, 1)).toBe(30);
    expect(advanceRunner(switched, ONE_STEP, 34_999, 1).session.state).toBe('RUNNING_STEP');

    const done = advanceRunner(switched, ONE_STEP, 35_000, 1);
    expect(done.session.state).toBe('COMPLETED');
    expect(done.events).toEqual([{ type: 'COMPLETED' }]);
  });
});

describe('时光流速 — 设置与文案', () => {
  it('只接受 1/2/6/10 四档，其余回落到 1×', () => {
    expect(TIME_SCALE_OPTIONS).toEqual([1, 2, 6, 10]);
    expect(normalizeTimeScale(6)).toBe(6);
    expect(normalizeTimeScale(3)).toBe(1);
    expect(normalizeTimeScale('6')).toBe(1);
    expect(normalizeTimeScale(undefined)).toBe(1);
    expect(DEFAULT_SETTINGS.timeScale).toBe(1);
  });

  it('中英文文案齐全', () => {
    expect(timeScaleSectionTitle('zh')).toBe('时光流速（测试）');
    expect(timeScaleSectionTitle('en')).toBe('Time flow (test)');
    expect(testModeBadge('zh', 6)).toBe('测试模式 · 6×');
    expect(testModeBadge('en', 6)).toBe('Test mode · 6×');
    expect(testModeNote('zh')).toBe('本次训练不计入历史统计。');
    expect(testModeNote('en')).toBe('This session will not be counted in your statistics.');
    expect(timeScaleHint('zh')).toContain('语音仍原速播放');
    expect(timeScaleHint('en')).toContain('voice clips stay at normal speed');
    expect(timeScaleOptionDescription('zh', 1)).toContain('计入统计');
    expect(timeScaleOptionDescription('en', 6)).toContain('not counted');
  });
});

describe('时光流速 — 语音提示', () => {
  it('6× 下「还剩十秒」按缩放后的时间触发且只触发一次', () => {
    const session = start(ONE_STEP, 6);
    const cuesAt = (nowElapsedMs: number) =>
      buildCues({
        session,
        steps: ONE_STEP,
        events: [],
        settings: DEFAULT_SETTINGS,
        nowElapsedMs,
        timeScale: 6,
      }).map((cue) => cue.key);

    // 30 routine seconds left at 5s real: no warning yet.
    expect(cuesAt(5_000)).toEqual([]);
    // 9 routine seconds left: the warning fires (a coarse tick may skip exactly 10).
    expect(cuesAt(8_500)).toEqual(['warn:ses-speed:0:60000']);
    // Same step and duration keep one stable key, so TtsService de-dupes it.
    expect(cuesAt(9_500)).toEqual(['warn:ses-speed:0:60000']);
  });

  it('1× 下仍只在第 10 秒提示一次', () => {
    const session = start(ONE_STEP, 1);
    const cuesAt = (nowElapsedMs: number) =>
      buildCues({
        session,
        steps: ONE_STEP,
        events: [],
        settings: DEFAULT_SETTINGS,
        nowElapsedMs,
        timeScale: 1,
      }).map((cue) => cue.key);

    expect(cuesAt(49_750)).toEqual([]);
    expect(cuesAt(50_000)).toEqual(['warn:ses-speed:0:60000']);
    // 9s left: the 1× rule is unchanged and stays silent.
    expect(cuesAt(51_001)).toEqual([]);
  });
});
