import { screen } from '@testing-library/react-native';
import { renderApp } from '../support/renderApp';
import { createTestContext, createTestStartService } from '../support/testContext';
import { createTestSpeaker } from '../support/fixtures';
import { press, type } from '../support/interaction';
import type { Route } from '../../app/navigation/routes';

/**
 * B1 回归：编辑页保存后，时长必须真的落到 `routine_steps.duration_sec`，
 * 详情页、首页与之后启动的 Runner 都读到新值。
 *
 * 背景（用户实测）：一条每步 30 秒的流程，想把所有步骤改成 60 秒。编辑页
 * 顶部只有一个「默认每个动作时长」步进器，它只写 `routines.default_duration_sec`，
 * 对已有步骤完全无效，也没有任何「一次改完所有步骤」的入口，于是保存后看起来
 * 什么都没变。
 */

const THREE_STEPS = [
  { displayName: 'A', durationSec: 30, transitionSec: 5 },
  { displayName: 'B', durationSec: 30, transitionSec: 5 },
  { displayName: 'C', durationSec: 30, transitionSec: 5 },
];

async function seedThreeStepRoutine(context: Awaited<ReturnType<typeof createTestContext>>) {
  return context.services.routines.create({
    name: '每步30秒',
    defaultDurationSec: 30,
    defaultTransitionSec: 5,
    steps: THREE_STEPS,
  });
}

function detailRoute(routineId: string): Route {
  return { name: 'RoutineDetail', params: { routineId } };
}

describe('编辑保存后新时长生效（B1）与批量改时长（B2）', () => {
  it('批量设为 60 秒后保存，仓储读回的每一步都是 60 秒', async () => {
    const context = await createTestContext();
    const created = await seedThreeStepRoutine(context);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'RoutineEditor', params: { routineId: created.routine.id } },
    });
    await screen.findByText('动作顺序（共 3 个）');

    await type('batch-duration-input', '60');
    await press('batch-duration-apply');
    expect(screen.getByTestId('batch-duration-feedback')).toHaveTextContent(
      /已把 3 个动作的时长全部设为 60 秒/,
    );
    // 列表即时反映草稿里的新值（1分 = 60 秒），过渡仍是 5 秒。
    expect(screen.getAllByText('1分 · 过渡 5秒')).toHaveLength(3);

    await press('routine-save');

    const reloaded = await context.services.routines.getWithSteps(created.routine.id);
    expect(reloaded?.steps.map((step) => step.durationSec)).toEqual([60, 60, 60]);
    // 只改时长，过渡与名称原样保留。
    expect(reloaded?.steps.map((step) => step.transitionSec)).toEqual([5, 5, 5]);
    expect(reloaded?.steps.map((step) => step.displayName)).toEqual(['A', 'B', 'C']);

    context.dispose();
  });

  it('保存后回到详情页与首页都显示新的总时长', async () => {
    const context = await createTestContext();
    const created = await seedThreeStepRoutine(context);

    const detail = renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: detailRoute(created.routine.id),
    });
    // 3 × 30 秒 + 2 × 5 秒过渡
    expect(await screen.findByText('3 个动作 · 约 1分40秒')).toBeTruthy();

    await press('detail-edit');
    await screen.findByText('动作顺序（共 3 个）');
    await type('batch-duration-input', '60');
    await press('batch-duration-apply');
    await press('routine-save');

    // 返回详情页时重新从数据库读取，不再是旧草稿。
    expect(await screen.findByText('3 个动作 · 约 3分10秒')).toBeTruthy();
    expect(screen.getAllByText('1分 · 过渡 5秒')).toHaveLength(3);
    detail.unmount();

    // 首页卡片读的是仓储里的汇总，同样是新值。
    renderApp({ services: context.services, speaker: createTestSpeaker() });
    expect(await screen.findByText('共 1 个流程')).toBeTruthy();
    expect(screen.getByText('3 个动作 · 约 3分10秒')).toBeTruthy();

    context.dispose();
  });

  it('保存后用新时长启动 Runner，而不是旧的 30 秒快照', async () => {
    const context = await createTestContext();
    const created = await seedThreeStepRoutine(context);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: detailRoute(created.routine.id),
    });
    expect(await screen.findByText('3 个动作 · 约 1分40秒')).toBeTruthy();
    await press('detail-edit');
    await screen.findByText('动作顺序（共 3 个）');
    await type('batch-duration-input', '60');
    await press('batch-duration-apply');
    await press('routine-save');
    await screen.findByText('3 个动作 · 约 3分10秒');

    await press('detail-start');

    expect(await screen.findByTestId('runner-current-step')).toHaveTextContent('A');
    // 60 秒的新时长，而不是 30 秒的旧值。
    expect(screen.getByTestId('runner-remaining')).toHaveTextContent('1:00');

    const session = await context.services.sessions.loadActive();
    expect(session.status).toBe('ok');
    if (session.status === 'ok') {
      expect(session.session.snapshot.steps.map((step) => step.durationSec)).toEqual([60, 60, 60]);
    }

    context.dispose();
  });

  it('正在跑的那一场仍用旧快照（编辑不改变历史），重新开一场才用新时长', async () => {
    const context = await createTestContext();
    const created = await seedThreeStepRoutine(context);
    const start = createTestStartService(context.services);

    const running = await start.start(created.routine.id);
    expect(running.kind).toBe('started');

    // 用户在运行中改了时长。
    await context.services.routines.update(created.routine.id, {
      name: created.routine.name,
      defaultDurationSec: 60,
      defaultTransitionSec: 5,
      category: [],
      steps: created.steps.map((step) => ({ ...step, durationSec: 60 })),
    });

    // 进行中的会话 / 已归档的历史都是快照，绝不回写。
    const stillRunning = await context.services.sessions.loadActive();
    expect(stillRunning.status).toBe('ok');
    if (stillRunning.status === 'ok') {
      expect(stillRunning.session.snapshot.steps.map((step) => step.durationSec)).toEqual([30, 30, 30]);
    }

    // 旧会话结束后重新开一场（用户确认「结束当前并开始新的」），读到新时长。
    const restarted = await start.replaceWith(created.routine.id);
    expect(restarted.kind).toBe('started');
    if (restarted.kind === 'started') {
      expect(restarted.session.snapshot.steps.map((step) => step.durationSec)).toEqual([60, 60, 60]);
    }

    context.dispose();
  });

  it('改「新增动作的默认时长」不会改写已有步骤（B1 根因回归）', async () => {
    const context = await createTestContext();
    const created = await seedThreeStepRoutine(context);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'RoutineEditor', params: { routineId: created.routine.id } },
    });
    await screen.findByText('动作顺序（共 3 个）');

    // 这就是用户当时的操作：把默认时长从 30 加到 60 再保存。
    for (let i = 0; i < 6; i += 1) {
      await press('routine-default-duration-plus');
    }
    await press('routine-save');

    const reloaded = await context.services.routines.getWithSteps(created.routine.id);
    // 默认值只服务「以后新增的动作」，已有步骤保持原样——所以页面必须把这点
    // 说清楚，并提供「批量设置时长」这一真正的入口。
    expect(reloaded?.routine.defaultDurationSec).toBe(60);
    expect(reloaded?.steps.map((step) => step.durationSec)).toEqual([30, 30, 30]);
    // 新增的说明文案可见，避免再次被误读成「每个动作的时长」。
    expect(
      await screen.findByText('下面两项只影响之后新增的动作；要一次改掉全部已有动作，请用「批量设置时长」。'),
    ).toBeTruthy();

    context.dispose();
  });

  it('改过「新增动作的默认时长」后，新加的动作按新默认值创建', async () => {
    const context = await createTestContext();
    const created = await seedThreeStepRoutine(context);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'RoutineEditor', params: { routineId: created.routine.id } },
    });
    await screen.findByText('动作顺序（共 3 个）');

    for (let i = 0; i < 6; i += 1) {
      await press('routine-default-duration-plus');
    }
    await type('batch-input', 'D');
    await press('batch-add');
    expect(screen.getByText('动作顺序（共 4 个）')).toBeTruthy();

    await press('routine-save');
    const reloaded = await context.services.routines.getWithSteps(created.routine.id);
    // 前三个步骤是历史快照，保持 30 秒；新加的 D 用新的 60 秒默认值。
    expect(reloaded?.steps.map((step) => step.durationSec)).toEqual([30, 30, 30, 60]);

    context.dispose();
  });

  it('批量输入非数字时报错且不改动任何步骤', async () => {
    const context = await createTestContext();
    const created = await seedThreeStepRoutine(context);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'RoutineEditor', params: { routineId: created.routine.id } },
    });
    await screen.findByText('动作顺序（共 3 个）');

    await type('batch-duration-input', '60秒');
    await press('batch-duration-apply');
    expect(screen.getByTestId('batch-duration-error')).toHaveTextContent(
      /请输入 1-3600 之间的整数秒数/,
    );

    await press('routine-save');
    const reloaded = await context.services.routines.getWithSteps(created.routine.id);
    expect(reloaded?.steps.map((step) => step.durationSec)).toEqual([30, 30, 30]);

    context.dispose();
  });

  it('超出范围按 clampDuration 约束收敛到 1-3600 秒', async () => {
    const context = await createTestContext();
    const created = await seedThreeStepRoutine(context);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'RoutineEditor', params: { routineId: created.routine.id } },
    });
    await screen.findByText('动作顺序（共 3 个）');

    await type('batch-duration-input', '9999');
    await press('batch-duration-apply');
    expect(screen.getByTestId('batch-duration-feedback')).toHaveTextContent(
      /已按上限\/下限调整为 3600 秒/,
    );
    await press('routine-save');

    const reloaded = await context.services.routines.getWithSteps(created.routine.id);
    expect(reloaded?.steps.map((step) => step.durationSec)).toEqual([3600, 3600, 3600]);

    context.dispose();
  });
});
