import { act, screen } from '@testing-library/react-native';
import { renderApp } from '../support/renderApp';
import { createTestContext } from '../support/testContext';
import { createTestSpeaker } from '../support/fixtures';
import { advanceTime, press } from '../support/interaction';

/**
 * 「时光流速」 (test-only speed-up) at the screen level.
 *
 * The setting lives in the normal settings store, survives a restart, speeds up
 * the runner timeline only (voice clips stay at normal speed) and shows the
 * 测试模式 badge while excluding the run from the statistics.
 */
describe('时光流速（测试）', () => {
  async function flush() {
    await act(async () => {});
  }

  it('设置页提供 1×/2×/6×/10×，选择后持久化并在重启后仍然选中', async () => {
    const context = await createTestContext();
    const speaker = createTestSpeaker();

    const first = renderApp({
      services: context.services,
      speaker,
      initialRoute: { name: 'Settings', params: undefined },
    });

    await screen.findByText('时光流速（测试）');
    for (const scale of [1, 2, 6, 10]) {
      expect(screen.getByTestId(`settings-time-scale-${scale}`)).toBeTruthy();
    }
    expect((await context.services.settings.load()).timeScale).toBe(1);

    await press('settings-time-scale-6');
    await flush();
    expect((await context.services.settings.load()).timeScale).toBe(6);

    first.unmount();

    // "Restart the app": same database, fresh render.
    renderApp({
      services: context.services,
      speaker,
      initialRoute: { name: 'Settings', params: undefined },
    });

    await screen.findByText('时光流速（测试）');
    expect(screen.getByTestId('settings-time-scale-6').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('settings-time-scale-1').props.accessibilityState.selected).toBe(false);

    context.dispose();
  });

  it('6× 下 60 秒动作 10 秒走完，显示测试模式标记且不计入统计', async () => {
    const context = await createTestContext();
    const speaker = createTestSpeaker();
    await context.services.settings.save({
      ...(await context.services.settings.load()),
      timeScale: 6,
    });

    const seeded = await context.services.routines.create({
      name: '倍速流程',
      defaultDurationSec: 60,
      defaultTransitionSec: 0,
      steps: [{ displayName: 'A', durationSec: 60, transitionSec: 0 }],
    });

    renderApp({ services: context.services, speaker });
    await screen.findByText('共 1 个流程');
    await flush();
    await press(`routine-start-${seeded.routine.id}`);
    await screen.findByTestId('runner-current-step');

    // The countdown still shows routine seconds, the badge explains the mode.
    expect(screen.getByTestId('runner-remaining')).toHaveTextContent('1:00');
    expect(screen.getByTestId('runner-test-mode')).toHaveTextContent(
      '测试模式 · 6× · 本次训练不计入历史统计。',
    );

    // 9 real seconds is not enough; one more finishes the 60s action.
    advanceTime(context, 9_000);
    expect(screen.getByTestId('runner-current-step')).toHaveTextContent('A');
    expect(screen.queryByText('流程完成')).toBeNull();

    advanceTime(context, 1_000);
    expect(await screen.findByText('流程完成')).toBeTruthy();
    // Voice clips stay at normal speed; only the moments follow the scaled
    // countdown, so the ten-second warning lands ~8s in rather than at 50s.
    expect(speaker.spoken).toEqual(['A，60秒', '还剩十秒', '流程完成']);

    // Test runs never reach the statistics.
    expect(await context.services.history.getTotals()).toEqual({
      totalStepMs: 0,
      sessionCount: 0,
    });

    context.dispose();
  });

  it('会话恢复（后台/重启）后倍速设置仍生效', async () => {
    const context = await createTestContext();
    const speaker = createTestSpeaker();
    await context.services.settings.save({
      ...(await context.services.settings.load()),
      timeScale: 6,
    });

    const seeded = await context.services.routines.create({
      name: '恢复流程',
      defaultDurationSec: 60,
      defaultTransitionSec: 0,
      steps: [{ displayName: 'A', durationSec: 60, transitionSec: 0 }],
    });

    const first = renderApp({ services: context.services, speaker });
    await screen.findByText('共 1 个流程');
    await flush();
    await press(`routine-start-${seeded.routine.id}`);
    await screen.findByTestId('runner-current-step');

    // 4 real seconds at 6× = 24 routine seconds done.
    advanceTime(context, 4_000);
    expect(screen.getByTestId('runner-remaining')).toHaveTextContent('0:36');

    // Restart the app on the Runner route: the session is recovered at 6×.
    first.unmount();
    renderApp({
      services: context.services,
      speaker,
      initialRoute: { name: 'Runner', params: undefined },
    });

    expect(await screen.findByTestId('runner-test-mode')).toBeTruthy();
    expect(screen.getByTestId('runner-remaining')).toHaveTextContent('0:36');

    advanceTime(context, 6_000);
    expect(await screen.findByText('流程完成')).toBeTruthy();
    expect(await context.services.history.getTotals()).toEqual({
      totalStepMs: 0,
      sessionCount: 0,
    });

    context.dispose();
  });

  it('1× 时行为不变：没有测试模式标记，照常计时并计入统计', async () => {
    const context = await createTestContext();
    const speaker = createTestSpeaker();

    const seeded = await context.services.routines.create({
      name: '常速流程',
      defaultDurationSec: 60,
      defaultTransitionSec: 0,
      steps: [{ displayName: 'A', durationSec: 60, transitionSec: 0 }],
    });

    renderApp({ services: context.services, speaker });
    await screen.findByText('共 1 个流程');
    await flush();
    await press(`routine-start-${seeded.routine.id}`);
    await screen.findByTestId('runner-current-step');

    expect(screen.queryByTestId('runner-test-mode')).toBeNull();
    advanceTime(context, 10_000);
    expect(screen.getByTestId('runner-remaining')).toHaveTextContent('0:50');

    advanceTime(context, 50_000);
    expect(await screen.findByText('流程完成')).toBeTruthy();
    expect(screen.getByTestId('completion-counted')).toBeTruthy();
    expect(await context.services.history.getTotals()).toEqual({
      totalStepMs: 60_000,
      sessionCount: 1,
    });

    context.dispose();
  });

  it('英文界面使用英文文案', async () => {
    const context = await createTestContext();
    await context.services.settings.save({
      ...(await context.services.settings.load()),
      app_language: 'en',
      timeScale: 6,
    });

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'Settings', params: undefined },
    });

    expect(await screen.findByText('Time flow (test)')).toBeTruthy();
    expect(screen.getByText('6× speed; not counted in stats')).toBeTruthy();

    context.dispose();
  });
});
