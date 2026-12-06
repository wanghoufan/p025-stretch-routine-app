import { screen } from '@testing-library/react-native';
import {
  applyRunnerControl,
  startRunner,
} from '../../features/runner/domain/runnerMachine';
import { createTestSpeaker, makeSteps } from '../support/fixtures';
import { press } from '../support/interaction';
import { renderApp } from '../support/renderApp';
import { createTestContext, loadActiveSession, type TestContext } from '../support/testContext';

/**
 * 2026-12-06: the one-line 「上次训练」 card at the very top of Home.
 *
 * It reads the newest archived session and starts a fresh session of that
 * routine with one tap. No history → no card; a deleted routine → no card.
 */
const STEPS = makeSteps([['动作A', 30, 5]]);
const WALL_MS = 1_790_000_000_000;
const OFFSET = -480; // UTC+8

async function archiveLastTraining(
  context: TestContext,
  routineId: string,
  routineName: string,
): Promise<void> {
  const started = startRunner({
    sessionId: 'ses-last-training',
    routineId,
    routineName,
    steps: STEPS,
    nowElapsedMs: 0,
    wallMs: WALL_MS - 60_000,
    bootCount: 1,
  });
  const terminal = applyRunnerControl(started.session, STEPS, { type: 'END' }, 10_000).session;
  await context.services.sessions.create(terminal);
  await context.services.history.archiveAndClear(terminal, {
    endWallMs: WALL_MS,
    endTimezoneOffsetMin: OFFSET,
  });
}

describe('Home 上次训练卡片', () => {
  it('shows the last trained routine at the top and quick-starts a fresh session', async () => {
    const context = await createTestContext();
    const created = await context.services.routines.create({
      name: '肩颈放松',
      defaultDurationSec: 30,
      defaultTransitionSec: 5,
      steps: [{ displayName: '动作A', durationSec: 30, transitionSec: 5 }],
    });

    await archiveLastTraining(context, created.routine.id, '肩颈放松');

    renderApp({ services: context.services, speaker: createTestSpeaker() });

    expect(await screen.findByTestId('home-last-training-name')).toHaveTextContent(
      '上次：肩颈放松',
    );
    expect(screen.getByTestId('home-quick-start')).toHaveTextContent('快速开始');

    await press('home-quick-start');

    expect(await screen.findByTestId('runner-current-step')).toHaveTextContent('动作A');
    const active = await loadActiveSession(context.services);
    expect(active?.routineId).toBe(created.routine.id);
    expect(active?.sessionId).not.toBe('ses-last-training');

    context.dispose();
  });

  it('restarts from the first step even when that routine is still unfinished', async () => {
    const context = await createTestContext();
    const created = await context.services.routines.create({
      name: '晨起拉伸',
      defaultDurationSec: 30,
      defaultTransitionSec: 5,
      steps: [
        { displayName: '动作A', durationSec: 30, transitionSec: 5 },
        { displayName: '动作B', durationSec: 30, transitionSec: 5 },
      ],
    });
    await archiveLastTraining(context, created.routine.id, '晨起拉伸');

    // An unfinished session of the *same* routine, already past step 1.
    const half = startRunner({
      sessionId: 'ses-half',
      routineId: created.routine.id,
      routineName: '晨起拉伸',
      steps: [
        { displayName: '动作A', durationSec: 30, transition: 5 },
        { displayName: '动作B', durationSec: 30, transition: 5 },
      ] as never,
      nowElapsedMs: 0,
      wallMs: WALL_MS,
      bootCount: 1,
    });
    void half;

    renderApp({ services: context.services, speaker: createTestSpeaker() });

    await screen.findByTestId('home-quick-start');
    await press('home-quick-start');

    expect(await screen.findByTestId('runner-current-step')).toHaveTextContent('动作A');
    const active = await loadActiveSession(context.services);
    expect(active?.sessionId).not.toBe('ses-last-training');

    context.dispose();
  });

  it('stays hidden on a fresh install with no training history', async () => {
    const context = await createTestContext();
    await context.services.routines.create({
      name: '晨间流程',
      defaultDurationSec: 30,
      defaultTransitionSec: 5,
      steps: [{ displayName: '动作A', durationSec: 30, transitionSec: 5 }],
    });

    renderApp({ services: context.services, speaker: createTestSpeaker() });

    await screen.findByText('共 1 个流程');
    expect(screen.queryByTestId('home-last-training-name')).toBeNull();
    expect(screen.queryByTestId('home-quick-start')).toBeNull();

    context.dispose();
  });

  it('hides the card when the last routine was deleted', async () => {
    const context = await createTestContext();
    const created = await context.services.routines.create({
      name: '睡前放松',
      defaultDurationSec: 30,
      defaultTransitionSec: 5,
      steps: [{ displayName: '动作A', durationSec: 30, transitionSec: 5 }],
    });
    await archiveLastTraining(context, created.routine.id, '睡前放松');
    await context.services.routines.remove(created.routine.id);

    renderApp({ services: context.services, speaker: createTestSpeaker() });

    await screen.findByText('还没有流程');
    expect(screen.queryByTestId('home-quick-start')).toBeNull();

    context.dispose();
  });
});
