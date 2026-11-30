import {
  MIGRATIONS,
  SEED_REST_SEC_FROM_V6,
  SEED_REST_SEC_NAMES_V6,
  SEED_REST_SEC_TO_V6,
  getSchemaVersion,
  latestSchemaVersion,
  runMigrations,
} from '../../data/migrations';
import { SEED_ROUTINES, SEED_DEFAULT_TRANSITION_SEC, runSeeds } from '../../data/seeds';
import { FakeClock } from '../../services/clock';
import { createSequentialIdGenerator } from '../../shared/utils/id';
import { createNodeSqlDatabase, type NodeSqlDatabase } from '../support/nodeSqlDatabase';

/**
 * 2026-11-12: shipped routines rest 7s between steps instead of 5s.
 *
 * Two acceptance points live here: the seed catalogue now writes 7s, and the V6
 * migration moves pre-existing shipped rows from exactly 5 to 7 while leaving
 * user-created routines (and values the user changed) untouched. Re-running the
 * migration must be a no-op.
 */

async function createDatabaseAtVersion(target: number): Promise<NodeSqlDatabase> {
  const db = createNodeSqlDatabase();
  await db.exec('PRAGMA foreign_keys = ON');
  for (const migration of MIGRATIONS.filter((candidate) => candidate.version <= target)) {
    for (const statement of migration.statements) {
      await db.exec(statement);
    }
    await db.exec(`PRAGMA user_version = ${migration.version}`);
  }
  return db;
}

async function insertRoutine(
  db: NodeSqlDatabase,
  id: string,
  name: string,
  restSec: number,
  stepCount = 2,
): Promise<void> {
  await db.run(
    `INSERT INTO routines (id, name, default_duration_sec, default_transition_sec, created_at, updated_at)
     VALUES (?, ?, 30, ?, 'now', 'now')`,
    [id, name, restSec],
  );
  for (let index = 0; index < stepCount; index += 1) {
    await db.run(
      `INSERT INTO routine_steps
         (id, routine_id, source_action_id, order_index, display_name, speak_text,
          duration_sec, transition_sec, pair_group_id, side)
       VALUES (?, ?, NULL, ?, ?, ?, 30, ?, NULL, 'none')`,
      [`${id}-step-${index}`, id, index, `动作${index}`, `动作${index}`, restSec],
    );
  }
}

async function restByRoutine(db: NodeSqlDatabase): Promise<Map<string, number>> {
  const rows = await db.all<{ name: string; default_transition_sec: number }>(
    'SELECT name, default_transition_sec FROM routines',
  );
  return new Map(rows.map((row) => [row.name, row.default_transition_sec]));
}

async function stepRests(db: NodeSqlDatabase, routineId: string): Promise<number[]> {
  const rows = await db.all<{ transition_sec: number }>(
    'SELECT transition_sec FROM routine_steps WHERE routine_id = ? ORDER BY order_index',
    [routineId],
  );
  return rows.map((row) => row.transition_sec);
}

describe('seed rest 7s (2026-11-12)', () => {
  it('matches the nine frozen seed names (drift guard)', () => {
    expect([...SEED_REST_SEC_NAMES_V6].sort()).toEqual(
      SEED_ROUTINES.map((definition) => definition.name).sort(),
    );
    expect(SEED_REST_SEC_FROM_V6).toBe(5);
    expect(SEED_REST_SEC_TO_V6).toBe(7);
    expect(SEED_DEFAULT_TRANSITION_SEC).toBe(7);
  });

  it('seeds every shipped routine with a 7s rest and keeps each core rest', async () => {
    const db = await createDatabaseAtVersion(latestSchemaVersion());
    const clock = new FakeClock(Date.parse('2026-11-12T00:00:00.000Z'));
    await runSeeds({ db, clock, generateId: createSequentialIdGenerator() });

    const rests = await restByRoutine(db);
    expect(rests.get('晨起全身拉伸')).toBe(7);
    expect(rests.get('久坐办公族拉伸')).toBe(7);
    expect(rests.get('跑后下肢放松')).toBe(7);
    expect(rests.get('办公室久坐放松')).toBe(7);
    expect(rests.get('睡前全身放松')).toBe(7);
    expect(rests.get('5分钟快速热身')).toBe(7);
    expect(rests.get('初级核心')).toBe(45);
    expect(rests.get('中级核心')).toBe(30);
    expect(rests.get('高级核心')).toBe(20);

    const rows = await db.all<{ id: string; name: string }>('SELECT id, name FROM routines');
    for (const row of rows) {
      const expected = rests.get(row.name) ?? 7;
      const values = await stepRests(db, row.id);
      expect(values.every((value) => value === expected)).toBe(true);
    }
  });
});

describe('seed rest migration V6', () => {
  it('moves pre-existing shipped rows from exactly 5s to 7s and nothing else', async () => {
    const db = await createDatabaseAtVersion(5);
    await insertRoutine(db, 'shipped-morning', '晨起全身拉伸', 5);
    await insertRoutine(db, 'shipped-bedtime', '睡前全身放松', 5);
    await insertRoutine(db, 'core-beginner', '初级核心', 45);
    // A shipped name the user already re-timed: 10 must survive.
    await insertRoutine(db, 'shipped-warmup', '5分钟快速热身', 10);
    // A routine the user built: same 5s value, different name.
    await insertRoutine(db, 'custom', '我的流程', 5);

    await runMigrations(db);

    expect(await getSchemaVersion(db)).toBe(6);
    const rests = await restByRoutine(db);
    expect(rests.get('晨起全身拉伸')).toBe(7);
    expect(rests.get('睡前全身放松')).toBe(7);
    expect(rests.get('初级核心')).toBe(45);
    expect(rests.get('5分钟快速热身')).toBe(10);
    expect(rests.get('我的流程')).toBe(5);

    // The step snapshots drive the runner, so they move with the routine.
    expect(await stepRests(db, 'shipped-morning')).toEqual([7, 7]);
    expect(await stepRests(db, 'shipped-bedtime')).toEqual([7, 7]);
    expect(await stepRests(db, 'shipped-warmup')).toEqual([10, 10]);
    expect(await stepRests(db, 'custom')).toEqual([5, 5]);
    db.close();
  });

  it('is idempotent: re-running the V6 statements changes nothing', async () => {
    const db = await createDatabaseAtVersion(5);
    await insertRoutine(db, 'shipped-morning', '晨起全身拉伸', 5);
    await insertRoutine(db, 'custom', '我的流程', 5);

    const v6 = MIGRATIONS.find((migration) => migration.version === 6);
    expect(v6).toBeDefined();

    await runMigrations(db);
    const afterFirst = {
      rests: await restByRoutine(db),
      steps: await stepRests(db, 'shipped-morning'),
      version: await getSchemaVersion(db),
    };

    // Replay the raw statements: an idempotent migration must be a no-op even
    // when the version pragma cannot save it.
    for (let round = 0; round < 2; round += 1) {
      for (const statement of v6!.statements) {
        await db.exec(statement);
      }
    }

    expect(await restByRoutine(db)).toEqual(afterFirst.rests);
    expect(await stepRests(db, 'shipped-morning')).toEqual(afterFirst.steps);
    expect(await getSchemaVersion(db)).toBe(afterFirst.version);
    expect(afterFirst.rests.get('晨起全身拉伸')).toBe(7);
    expect(afterFirst.steps).toEqual([7, 7]);
    // No row was dragged back down to 5 or pushed past 7.
    const rows = await db.all<{ total: number }>(
      'SELECT COUNT(*) AS total FROM routine_steps WHERE transition_sec NOT IN (5, 7)',
    );
    expect(rows[0]?.total).toBe(0);
    db.close();
  });
});
