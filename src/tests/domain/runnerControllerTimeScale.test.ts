import { RunnerController } from '../../features/runner/services/runnerController';
import { createSessionPersistence } from '../../features/runner/services/sessionPersistence';
import { AmbientAudioService } from '../../services/audio/ambientAudioService';
import { TtsService } from '../../services/tts/ttsService';
import { DEFAULT_SETTINGS, type AppSettings } from '../../features/settings/settingsModel';
import { startRunner } from '../../features/runner/domain/runnerMachine';
import { remainingSec } from '../../features/runner/domain/runnerTime';
import { createTestContext, type TestContext } from '../support/testContext';
import { createTestAmbientPlayer, createTestSpeaker, makeSteps } from '../support/fixtures';

/**
 * 「时光流速」 at the controller level: the multiplier comes from settings, a
 * running session is rebased (never restarted) when the setting changes, and a
 * recovered session keeps advancing with the configured scale.
 */

const STEPS = makeSteps([['A', 60, 0]]);

function buildController(context: TestContext, settings: Partial<AppSettings>): RunnerController {
  return new RunnerController({
    persistence: createSessionPersistence({
      repository: context.services.sessions,
      wallClock: context.services.wallClock,
      history: context.services.history,
    }),
    monotonic: context.services.monotonic,
    bootInfo: context.services.bootInfo,
    termination: context.services.termination,
    tts: new TtsService({
      speaker: createTestSpeaker(),
      isEnabled: () => true,
      getRate: () => 1,
    }),
    ambient: new AmbientAudioService({ player: createTestAmbientPlayer() }),
    settings: { ...DEFAULT_SETTINGS, ...settings },
    history: context.services.history,
  });
}

async function seedRunningSession(context: TestContext, timeScale = 1) {
  const started = startRunner({
    sessionId: 'ses-scale',
    routineId: 'routine-1',
    routineName: '倍速流程',
    steps: STEPS,
    nowElapsedMs: 0,
    wallMs: context.clock.nowMs(),
    bootCount: context.services.bootInfo.getBootCount(),
    timeScale,
  });
  await context.services.sessions.create(started.session);
  return started.session;
}

describe('RunnerController 时光流速', () => {
  it('6× 会话在 10 秒真实时间后完成，且不进入历史统计', async () => {
    const context = await createTestContext();
    await seedRunningSession(context, 6);

    const controller = buildController(context, { timeScale: 6 });
    await controller.load();
    expect(controller.getSnapshot().timeScale).toBe(6);
    expect(controller.getSnapshot().status).toBe('ready');

    context.monotonic.advance(9_000);
    controller.tick();
    expect(controller.getSnapshot().session?.state).toBe('RUNNING_STEP');

    context.monotonic.advance(1_000);
    controller.tick();
    expect(controller.getSnapshot().session?.state).toBe('COMPLETED');

    // Terminal archive runs on the next microtask; a test session is excluded.
    await Promise.resolve();
    expect(await context.services.history.getTotals()).toEqual({
      totalStepMs: 0,
      sessionCount: 0,
    });

    controller.dispose();
    context.dispose();
  });

  it('会话进行中切换倍速：按当前剩余时间继续，并立即持久化', async () => {
    const context = await createTestContext();
    await seedRunningSession(context, 1);

    const controller = buildController(context, { timeScale: 1 });
    await controller.load();

    context.monotonic.advance(20_000);
    controller.tick();

    const before = controller.getSnapshot().session;
    expect(before).not.toBeNull();
    expect(remainingSec(before!, context.monotonic.nowElapsedMs(), 1)).toBe(40);

    controller.setSettings({ ...DEFAULT_SETTINGS, timeScale: 6 });

    const switched = controller.getSnapshot().session!;
    expect(controller.getSnapshot().timeScale).toBe(6);
    // Same remaining routine time, now counting 6× faster.
    expect(remainingSec(switched, context.monotonic.nowElapsedMs(), 6)).toBe(40);
    expect(switched.statsEligible).toBe(false);

    // The rebased session was persisted, not just held in memory.
    const stored = await context.services.sessions.loadActive();
    expect(stored.status).toBe('ok');
    if (stored.status === 'ok') {
      expect(stored.session.phaseStartedElapsedMs).toBe(switched.phaseStartedElapsedMs);
      expect(stored.session.statsEligible).toBe(false);
    }

    // 40 routine seconds at 6× = ~6.67 real seconds.
    context.monotonic.advance(6_600);
    controller.tick();
    expect(controller.getSnapshot().session?.state).toBe('RUNNING_STEP');
    context.monotonic.advance(100);
    controller.tick();
    expect(controller.getSnapshot().session?.state).toBe('COMPLETED');

    controller.dispose();
    context.dispose();
  });

  it('会话恢复后倍速设置仍生效', async () => {
    const context = await createTestContext();
    await seedRunningSession(context, 6);

    // 4 real seconds pass while the app is away (background / restart).
    context.monotonic.advance(4_000);

    const controller = buildController(context, { timeScale: 6 });
    await controller.load();

    // 4s × 6 = 24 routine seconds done, 36 left — not the 56 a 1× run would show.
    const session = controller.getSnapshot().session!;
    expect(session.state).toBe('RUNNING_STEP');
    expect(remainingSec(session, context.monotonic.nowElapsedMs(), 6)).toBe(36);

    context.monotonic.advance(6_000);
    controller.tick();
    expect(controller.getSnapshot().session?.state).toBe('COMPLETED');

    controller.dispose();
    context.dispose();
  });
});
