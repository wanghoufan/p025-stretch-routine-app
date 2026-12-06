import {
  applySnapshot,
  collectSnapshot,
  parseSnapshot,
  BACKUP_VERSION,
} from '../../services/backup/backupSnapshot';
import { createAppServices, initializeAppDatabase, type AppServices } from '../../app/providers/createAppServices';
import { FakeClock } from '../../services/clock';

import { createNodeSqlDatabase, type NodeSqlDatabase } from '../support/nodeSqlDatabase';

async function setup(prefix = 'id'): Promise<{ db: NodeSqlDatabase; services: AppServices; dispose: () => void }> {
  const db = createNodeSqlDatabase();
  // Prefix keeps ids unique across the two simulated devices (the shipped
  // sequential generator ignores its prefix argument).
  let seq = 0;
  const services = createAppServices({
    db,
    wallClock: new FakeClock(Date.parse('2026-12-03T00:00:00.000Z')),
    generateId: (requested) => `${prefix}-${requested ?? 'id'}-${++seq}`,
  });
  await initializeAppDatabase(services);
  return { db, services, dispose: () => db.close() };
}

async function seedRoutine(services: AppServices, name: string) {
  return services.routines.create({
    name,
    defaultDurationSec: 30,
    defaultTransitionSec: 7,
    trainingTypeId: 'STRETCH_RELAX',
    steps: [
      { displayName: `${name}（左）`, durationSec: 30, transitionSec: 7, side: 'left', pairGroupId: 'pair-1' },
      { displayName: `${name}（右）`, durationSec: 30, transitionSec: 7, side: 'right', pairGroupId: 'pair-1' },
    ],
  });
}

describe('backup snapshot (device-to-device transfer)', () => {
  it('round-trips routines, steps, actions and settings into another database', async () => {
    const source = await setup();
    const target = await setup();

    const created = await seedRoutine(source.services, '肩颈放松');
    await source.services.actions.create({ name: '猫牛式', defaultDurationSec: 40, sideMode: 'single' });
    await source.services.settings.save({
      ...(await source.services.settings.load()),
      musicVolume: 0.3,
      defaultDurationSec: 45,
    });

    const snapshot = await collectSnapshot(source.services);
    expect(snapshot.format).toBe('stretch-routine-backup');
    expect(snapshot.version).toBe(BACKUP_VERSION);
    expect(snapshot.routines).toHaveLength(1);
    expect(snapshot.routines[0].steps).toHaveLength(2);

    const parsed = parseSnapshot(JSON.stringify(snapshot));
    const result = await applySnapshot(target.services, parsed);

    expect(result).toEqual({ routinesAdded: 1, stepsAdded: 2, actionsAdded: 1 });

    const imported = await target.services.routines.getWithSteps(created.routine.id);
    expect(imported?.routine.name).toBe('肩颈放松');
    expect(imported?.steps.map((step) => step.side)).toEqual(['left', 'right']);
    expect(imported?.steps[0].pairGroupId).toBe(imported?.steps[1].pairGroupId);

    const actions = await target.services.actions.list();
    expect(actions.map((action) => action.name)).toContain('猫牛式');

    const settings = await target.services.settings.load();
    expect(settings.musicVolume).toBe(0.3);
    expect(settings.defaultDurationSec).toBe(45);

    source.dispose();
    target.dispose();
  });

  it('is additive and idempotent: importing twice adds nothing the second time', async () => {
    const source = await setup();
    const target = await setup();
    await seedRoutine(source.services, '跑后拉伸');

    const parsed = parseSnapshot(JSON.stringify(await collectSnapshot(source.services)));

    const first = await applySnapshot(target.services, parsed);
    const second = await applySnapshot(target.services, parsed);

    expect(first.routinesAdded).toBe(1);
    expect(second).toEqual({ routinesAdded: 0, stepsAdded: 0, actionsAdded: 0 });

    const listed = await target.services.routines.list();
    expect(listed).toHaveLength(1);

    source.dispose();
    target.dispose();
  });

  it('keeps routines that already exist on the target device', async () => {
    const source = await setup('src');
    const target = await setup('dst');
    await seedRoutine(source.services, '源手机流程');
    await seedRoutine(target.services, '目标手机流程');

    await applySnapshot(target.services, parseSnapshot(JSON.stringify(await collectSnapshot(source.services))));

    const names = (await target.services.routines.list()).map((routine) => routine.name).sort();
    expect(names).toEqual(['目标手机流程', '源手机流程'].sort());

    source.dispose();
    target.dispose();
  });

  it('skips same-named entries created independently on both phones', async () => {
    const source = await setup('src');
    const target = await setup('dst');
    // Same logical routine, different per-device ids (exactly what the shipped
    // example routines look like after seeding on two installs).
    await seedRoutine(source.services, '晨起全身拉伸');
    await seedRoutine(target.services, '晨起全身拉伸');

    const result = await applySnapshot(
      target.services,
      parseSnapshot(JSON.stringify(await collectSnapshot(source.services))),
    );

    expect(result.routinesAdded).toBe(0);
    expect(await target.services.routines.list()).toHaveLength(1);

    source.dispose();
    target.dispose();
  });

  it('rejects files that are not a backup or are a newer version', async () => {
    expect(() => parseSnapshot('not json')).toThrow('备份文件不是有效的 JSON');
    expect(() => parseSnapshot('{"format":"other"}')).toThrow('不是本应用的备份文件');
    expect(() =>
      parseSnapshot(JSON.stringify({ format: 'stretch-routine-backup', version: 99, routines: [] })),
    ).toThrow('备份文件版本不受支持');
    expect(() =>
      parseSnapshot(JSON.stringify({ format: 'stretch-routine-backup', version: 1, routines: [], actions: [] })),
    ).toThrow('备份文件里没有可导入的流程或动作');
  });
});
