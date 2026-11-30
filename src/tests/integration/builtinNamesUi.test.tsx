import { screen } from '@testing-library/react-native';
import { runSeeds } from '../../data/seeds';
import { advanceRunner, startRunner } from '../../features/runner/domain/runnerMachine';
import { localizedBuiltinName } from '../../shared/builtinNames';
import { createTestSpeaker, makeSteps } from '../support/fixtures';
import { press } from '../support/interaction';
import { renderApp } from '../support/renderApp';
import { createTestContext, type TestContext } from '../support/testContext';

/**
 * Built-in names on an English UI (device report: 首页流程名与训练页步骤名仍显示中文).
 *
 * The data layer keeps its Chinese `displayName` snapshot; only the screen
 * text is mapped. These tests drive the real screens so the mapping is proven
 * at the point the user actually reads it — and prove that user-created or
 * renamed content keeps its original text instead of disappearing.
 */

const ARCHIVE_STEPS = makeSteps([['颈部侧屈拉伸（左）', 30, 0]]);
const OFFSET = -480;
const T = 1_790_000_000_000;

async function useEnglish(context: TestContext): Promise<void> {
  const current = await context.services.settings.load();
  await context.services.settings.save({ ...current, app_language: 'en' });
}

async function seedCatalog(context: TestContext): Promise<void> {
  await runSeeds({ db: context.db, clock: context.clock, generateId: context.services.generateId });
}

async function createCustomRoutine(context: TestContext): Promise<string> {
  const created = await context.services.routines.create({
    name: '我的自定义流程',
    defaultDurationSec: 10,
    defaultTransitionSec: 0,
    steps: [
      { displayName: '自创动作', durationSec: 10, transitionSec: 0 },
      { displayName: '自创动作（左）', durationSec: 10, transitionSec: 0 },
    ],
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

async function archiveSession(
  context: TestContext,
  sessionId: string,
  routineName: string,
  endedAtWallMs: number,
): Promise<void> {
  const started = startRunner({
    sessionId,
    routineId: `routine-${sessionId}`,
    routineName,
    steps: ARCHIVE_STEPS,
    nowElapsedMs: 0,
    wallMs: endedAtWallMs - 3_600_000,
    bootCount: 1,
    trainingTypeId: 'STRETCH_RELAX',
  });
  const terminal = advanceRunner(started.session, ARCHIVE_STEPS, 30_500).session;
  await context.services.sessions.create(terminal);
  await context.services.history.archiveAndClear(terminal, {
    endWallMs: endedAtWallMs,
    endTimezoneOffsetMin: OFFSET,
  });
}

describe('built-in names in the English UI', () => {
  it('resolves every stored step name of every seeded routine', async () => {
    const context = await createTestContext();
    await seedCatalog(context);

    const summaries = await context.services.routines.listSummaries();
    expect(summaries).toHaveLength(9);

    const unresolved: string[] = [];
    let checked = 0;
    for (const summary of summaries) {
      const loaded = await context.services.routines.getWithSteps(summary.id);
      for (const step of loaded?.steps ?? []) {
        checked += 1;
        const english = localizedBuiltinName(step.displayName, 'en');
        if (english === step.displayName || /[\u3400-\u9fff]/.test(english)) {
          unresolved.push(`${summary.name} / ${step.displayName}`);
        }
      }
    }
    // A hand-typed map would drift; this is the guard against that. The count
    // also keeps the loop from passing by iterating over nothing.
    expect(checked).toBeGreaterThan(summaries.length);
    expect(unresolved).toEqual([]);

    context.dispose();
  });

  it('shows seeded routine names in English on Home and keeps custom names as-is', async () => {
    const context = await createTestContext();
    await seedCatalog(context);
    await createCustomRoutine(context);
    await useEnglish(context);

    renderApp({ services: context.services, speaker: createTestSpeaker() });

    expect(await screen.findByText('Morning Full-Body Stretch')).toBeTruthy();
    expect(screen.getByText('Post-Run Lower Body')).toBeTruthy();
    expect(screen.getByText('Beginner Core')).toBeTruthy();
    // Nothing is hidden: the stored Chinese name is simply not the one shown.
    expect(screen.queryByText('晨起全身拉伸')).toBeNull();
    // User-created content keeps its own text in English mode.
    expect(screen.getByText('我的自定义流程')).toBeTruthy();

    context.dispose();
  });

  it('keeps the Chinese names on the Chinese UI', async () => {
    const context = await createTestContext();
    await seedCatalog(context);

    renderApp({ services: context.services, speaker: createTestSpeaker() });

    expect(await screen.findByText('晨起全身拉伸')).toBeTruthy();
    expect(screen.getByText('跑后下肢放松')).toBeTruthy();
    expect(screen.queryByText('Morning Full-Body Stretch')).toBeNull();

    context.dispose();
  });

  it('shows the routine name and its built-in steps in English on the detail screen', async () => {
    const context = await createTestContext();
    await seedCatalog(context);
    const routineId = await seededRoutineId(context, '晨起全身拉伸');
    await useEnglish(context);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'RoutineDetail', params: { routineId } },
    });

    expect(await screen.findByText('Morning Full-Body Stretch')).toBeTruthy();
    expect(screen.getByText('1. Neck Side Bend (Left)')).toBeTruthy();
    expect(screen.getByText('2. Neck Side Bend (Right)')).toBeTruthy();
    expect(screen.getByText('3. Cross-Body Shoulder Stretch (Left)')).toBeTruthy();
    expect(screen.queryByText('1. 颈部侧屈拉伸（左）')).toBeNull();

    context.dispose();
  });

  it('shows the current and next built-in step in English while running', async () => {
    const context = await createTestContext();
    await seedCatalog(context);
    const routineId = await seededRoutineId(context, '晨起全身拉伸');
    await useEnglish(context);

    renderApp({ services: context.services, speaker: createTestSpeaker() });
    await screen.findByText('Morning Full-Body Stretch');
    await press(`routine-start-${routineId}`);

    expect(await screen.findByTestId('runner-current-step')).toHaveTextContent(
      'Neck Side Bend (Left)',
    );
    expect(screen.getByTestId('runner-next-step')).toHaveTextContent(
      'Next: Neck Side Bend (Right)',
    );

    context.dispose();
  });

  it('shows a built-in routine name in English on the completion screen', async () => {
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

    expect(await screen.findByTestId('completion-routine-name')).toHaveTextContent(
      'Morning Full-Body Stretch',
    );

    context.dispose();
  });

  it('shows built-in names in English in recent history and keeps custom names as-is', async () => {
    const context = await createTestContext();
    await useEnglish(context);
    await archiveSession(context, 'session-builtin', '晨起全身拉伸', T);
    await archiveSession(context, 'session-custom', '我的自定义流程', T + 60_000);

    renderApp({
      services: context.services,
      speaker: createTestSpeaker(),
      initialRoute: { name: 'Stats', params: undefined },
    });

    expect(await screen.findByText('Morning Full-Body Stretch')).toBeTruthy();
    expect(screen.getByText('我的自定义流程')).toBeTruthy();
    expect(screen.queryByText('晨起全身拉伸')).toBeNull();

    context.dispose();
  });
});
