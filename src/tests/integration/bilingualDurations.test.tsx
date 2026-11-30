import { screen } from '@testing-library/react-native';
import { runSeeds } from '../../data/seeds';
import { advanceRunner, startRunner } from '../../features/runner/domain/runnerMachine';
import { createTestSpeaker, makeSteps } from '../support/fixtures';
import { press } from '../support/interaction';
import { renderApp } from '../support/renderApp';
import { createTestContext, type TestContext } from '../support/testContext';

/**
 * English UI units and the「语音」preview (device report):
 *
 * 1. The runner's Voice line showed the stored Chinese `speakText`
 *    (`语音：右侧颈部侧屈拉伸`) even though the screen was English.
 * 2. Durations still mixed Chinese units into English sentences
 *    (`about 6分3秒`).
 *
 * These tests drive the real screens, because the bug lives in what the user
 * reads, not in a helper's return value. User-created or renamed content must
 * survive untouched: the fix is a read-only display mapping, never a rewrite.
 */

const OFFSET = -480; // UTC+8
const T = 1_790_000_000_000;
const CJK_UNIT = /[分秒小时]/;

async function useEnglish(context: TestContext): Promise<void> {
  const current = await context.services.settings.load();
  await context.services.settings.save({ ...current, app_language: 'en' });
}

async function createRoutine(
  context: TestContext,
  name: string,
  steps: readonly (readonly [displayName: string, durationSec: number, transitionSec?: number])[],
): Promise<string> {
  const created = await context.services.routines.create({
    name,
    defaultDurationSec: 10,
    defaultTransitionSec: 0,
    steps: steps.map(([displayName, durationSec, transitionSec]) => ({
      displayName,
      durationSec,
      transitionSec: transitionSec ?? 0,
    })),
  });
  return created.routine.id;
}

async function seededRoutineId(context: TestContext, name: string): Promise<string> {
  const summaries = await context.services.routines.listSummaries();
  const match = summaries.find((summary) => summary.name === name);
  if (!match) {
    throw new Error(`Seeded routine not found: ${name}`);
  }
  return match.id;
}

/** Archive one 110s session through the trusted archive entry point. */
async function archiveSession(context: TestContext, sessionId: string): Promise<void> {
  const steps = makeSteps([['动作A', 110, 0]]);
  const started = startRunner({
    sessionId,
    routineId: `routine-${sessionId}`,
    routineName: '晨起全身拉伸',
    steps,
    nowElapsedMs: 0,
    wallMs: T - 3_600_000,
    bootCount: 1,
    trainingTypeId: 'STRETCH_RELAX',
  });
  const terminal = advanceRunner(started.session, steps, 110_500).session;
  await context.services.sessions.create(terminal);
  await context.services.history.archiveAndClear(terminal, {
    endWallMs: T,
    endTimezoneOffsetMin: OFFSET,
  });
}

describe('durations in the English UI', () => {
  it('formats the home routine card in English units only', async () => {
    const context = await createTestContext();
    await createRoutine(context, '时长测试', [
      ['颈部侧屈拉伸', 60, 0],
      ['猫牛式', 3, 0],
    ]);
    await useEnglish(context);

    renderApp({ services: context.services, speaker: createTestSpeaker() });

    const meta = await screen.findByText('2 actions · about 1m 3s');
    expect(meta).toBeTruthy();
    expect(meta).not.toHaveTextContent(CJK_UNIT);

    context.dispose();
  });

  it('keeps the home routine card in Chinese units on the Chinese UI', async () => {
    const context = await createTestContext();
    await createRoutine(context, '时长测试', [
      ['颈部侧屈拉伸', 60, 0],
      ['猫牛式', 3, 0],
    ]);

    renderApp({ services: context.services, speaker: createTestSpeaker() });

    expect(await screen.findByText('2 个动作 · 约 1分3秒')).toBeTruthy();
    expect(screen.queryByText('2 actions · about 1m 3s')).toBeNull();

    context.dispose();
  });

  it('formats the routine detail durations in English units only', async () => {
    const context = await createTestContext();
    const routineId = await createRoutine(context, '时长测试', [
      ['颈部侧屈拉伸', 90, 5],
      ['猫牛式', 45, 0],
    ]);
    await useEnglish(context);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'RoutineDetail', params: { routineId } },
    });

    // 90s + 5s transition + 45s = 2m20s of routine time.
    expect(await screen.findByText('2 actions · about 2m 20s')).toBeTruthy();
    expect(screen.getByText('1m 30s · transition 5s')).toBeTruthy();
    expect(screen.getByText('45s · transition 0s')).toBeTruthy();

    context.dispose();
  });

  it('formats the completion screen duration in English units only', async () => {
    const context = await createTestContext();
    await useEnglish(context);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: {
        name: 'Completion',
        params: {
          routineId: 'routine-x',
          routineName: '晨起全身拉伸',
          stepCount: 3,
          actionMs: 90_000,
          outcome: { status: 'archived' },
        },
      },
    });

    const summary = await screen.findByTestId('completion-summary');
    expect(summary).toHaveTextContent('3 actions · 1m 30s');
    expect(summary).not.toHaveTextContent(CJK_UNIT);

    context.dispose();
  });

  it('formats the history & stats durations in English units only', async () => {
    const context = await createTestContext();
    await useEnglish(context);
    await archiveSession(context, 'session-duration');

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'Stats', params: undefined },
    });

    const total = await screen.findByTestId('stats-total-value');
    expect(total).toHaveTextContent('1m 50s');
    expect(total).not.toHaveTextContent(CJK_UNIT);

    context.dispose();
  });
});

describe('runner voice preview in the English UI', () => {
  it('shows the built-in spoken name in English', async () => {
    const context = await createTestContext();
    await runSeeds({ db: context.db, clock: context.clock, generateId: context.services.generateId });
    const routineId = await seededRoutineId(context, '晨起全身拉伸');
    await useEnglish(context);

    renderApp({ services: context.services, speaker: createTestSpeaker() });
    await screen.findByText('Morning Full-Body Stretch');
    await press(`routine-start-${routineId}`);

    const voice = await screen.findByTestId('runner-voice');
    expect(voice).toHaveTextContent('Voice: Neck Side Bend (Left)');
    expect(voice).not.toHaveTextContent(/[\u3400-\u9fff]/);

    context.dispose();
  });

  it('keeps the stored spoken text on the Chinese UI', async () => {
    const context = await createTestContext();
    await runSeeds({ db: context.db, clock: context.clock, generateId: context.services.generateId });
    const routineId = await seededRoutineId(context, '晨起全身拉伸');

    renderApp({ services: context.services, speaker: createTestSpeaker() });
    await screen.findByText('晨起全身拉伸');
    await press(`routine-start-${routineId}`);

    expect(await screen.findByTestId('runner-voice')).toHaveTextContent('语音：左侧颈部侧屈拉伸');

    context.dispose();
  });

  it('never translates a user-created step name', async () => {
    const context = await createTestContext();
    const routineId = await createRoutine(context, '我的自定义流程', [['自创动作', 10, 0]]);
    await useEnglish(context);

    renderApp({ services: context.services, speaker: createTestSpeaker() });
    await screen.findByText('我的自定义流程');
    await press(`routine-start-${routineId}`);

    expect(await screen.findByTestId('runner-voice')).toHaveTextContent('Voice: 自创动作');

    context.dispose();
  });

  it('keeps a user-rewritten spoken cue as written', async () => {
    const context = await createTestContext();
    const created = await context.services.routines.create({
      name: '自定义口播',
      defaultDurationSec: 10,
      defaultTransitionSec: 0,
      steps: [{ displayName: '颈部侧屈拉伸', speakText: '慢慢侧头，保持呼吸', durationSec: 10, transitionSec: 0 }],
    });
    await useEnglish(context);

    renderApp({ services: context.services, speaker: createTestSpeaker() });
    await screen.findByText('自定义口播');
    await press(`routine-start-${created.routine.id}`);

    expect(await screen.findByTestId('runner-voice')).toHaveTextContent('Voice: 慢慢侧头，保持呼吸');

    context.dispose();
  });
});
