import type { Action } from '../../domain/action/Action';
import type { Routine } from '../../domain/routine/Routine';
import type { RoutineStep, StepSide } from '../../domain/routine/RoutineStep';
import {
  DEFAULT_STEP_DURATION_SEC,
  DEFAULT_TRANSITION_SEC,
  DURATION_MAX_SEC,
  DURATION_MIN_SEC,
  ROUTINE_NAME_MAX_LENGTH,
  SPEAK_TEXT_MAX_LENGTH,
  STEP_NAME_MAX_LENGTH,
  TRANSITION_MAX_SEC,
  TRANSITION_MIN_SEC,
  clampDuration,
  clampTransition,
} from '../../domain/routine/constants';
import { joinTagList, normalizeDifficulty } from '../../domain/tags';
import type { SqlDatabase } from '../../data/db/Database';
import type { ActionRepository } from '../../data/repositories/actionRepository';
import type { RoutineRepository } from '../../data/repositories/routineRepository';
import type { SettingsRepository } from '../../features/settings/settingsRepository';
import { normalizeSettings, type AppSettings } from '../../features/settings/settingsModel';
import { ValidationError } from '../../shared/errors';

/**
 * Device-to-device data transfer (2026-12-03).
 *
 * The app stores everything locally, so moving to a new phone needs a portable
 * snapshot. The format is deliberately plain JSON over the *domain* values
 * (not a raw SQLite file): it can be validated, merged idempotently by id, and
 * later reused as the payload for a cloud sync.
 *
 * Restore is additive only: existing rows are never overwritten or deleted, so
 * importing the same file twice adds nothing the second time.
 */
export const BACKUP_FORMAT = 'stretch-routine-backup';
export const BACKUP_VERSION = 1;

export type BackupRoutine = Routine & { steps: RoutineStep[] };

export interface BackupTrainingType {
  typeId: string;
  nameZh: string;
  nameEn: string;
  sortOrder: number;
  isBuiltin: boolean;
  isActive: boolean;
}

export interface BackupSnapshot {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  settings?: AppSettings;
  actions: Action[];
  routines: BackupRoutine[];
  trainingTypes: BackupTrainingType[];
}

export interface BackupApplyResult {
  routinesAdded: number;
  stepsAdded: number;
  actionsAdded: number;
}

interface TrainingTypeRow {
  type_id: string;
  name_zh: string;
  name_en: string;
  sort_order: number;
  is_builtin: number;
  is_active: number;
}

export interface BackupSnapshotSource {
  db: SqlDatabase;
  routines: Pick<RoutineRepository, 'listSummaries' | 'getWithSteps'>;
  actions: Pick<ActionRepository, 'list'>;
  settings: Pick<SettingsRepository, 'load' | 'save'>;
}

/** Read everything worth carrying to another install. */
export async function collectSnapshot(source: BackupSnapshotSource): Promise<BackupSnapshot> {
  const summaries = await source.routines.listSummaries();
  const routines: BackupRoutine[] = [];
  for (const summary of summaries) {
    const loaded = await source.routines.getWithSteps(summary.id);
    if (!loaded) {
      continue;
    }
    routines.push({ ...loaded.routine, steps: loaded.steps });
  }

  const actions = await source.actions.list();
  const typeRows = await source.db.all<TrainingTypeRow>(
    'SELECT * FROM training_types ORDER BY sort_order ASC, type_id ASC',
  );

  let settings: AppSettings | undefined;
  try {
    settings = await source.settings.load();
  } catch {
    // A corrupt settings row must not block exporting the content itself.
    settings = undefined;
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings,
    actions,
    routines,
    trainingTypes: typeRows.map((row) => ({
      typeId: row.type_id,
      nameZh: row.name_zh,
      nameEn: row.name_en,
      sortOrder: row.sort_order,
      isBuiltin: row.is_builtin === 1,
      isActive: row.is_active === 1,
    })),
  };
}

/** Write the snapshot into the local tables, skipping anything already there. */
export async function applySnapshot(
  source: BackupSnapshotSource,
  snapshot: BackupSnapshot,
): Promise<BackupApplyResult> {
  const before = await tableCounts(source.db);
  // Ids are per-device random values, so the same logical entry (in practice:
  // a shipped example routine, or a routine the user recreated on both
  // phones) arrives with a different id. Names are the stable identity here —
  // matching on them keeps the merge free of duplicates.
  const existingRoutineNames = await existingNames(source.db, 'routines');
  const existingActionNames = await existingNames(source.db, 'actions');

  await source.db.transaction(async () => {
    for (const type of snapshot.trainingTypes) {
      await source.db.run(
        `INSERT OR IGNORE INTO training_types
           (type_id, name_zh, name_en, sort_order, is_builtin, is_active)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [type.typeId, type.nameZh, type.nameEn, type.sortOrder, type.isBuiltin ? 1 : 0, type.isActive ? 1 : 0],
      );
    }

    for (const action of snapshot.actions) {
      if (existingActionNames.has(action.name)) {
        continue;
      }
      existingActionNames.add(action.name);
      await source.db.run(
        `INSERT OR IGNORE INTO actions
           (id, name, default_duration_sec, side_mode, default_speak_text, category, difficulty, bodypart, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          action.id,
          action.name,
          clampDuration(action.defaultDurationSec),
          action.sideMode === 'bilateral' ? 'bilateral' : 'single',
          action.defaultSpeakText ?? null,
          joinTagList(action.category),
          normalizeDifficulty(action.difficulty) ?? null,
          joinTagList(action.bodypart),
          action.createdAt,
          action.updatedAt,
        ],
      );
    }

    for (const routine of snapshot.routines) {
      if (existingRoutineNames.has(routine.name)) {
        continue;
      }
      existingRoutineNames.add(routine.name);
      await source.db.run(
        `INSERT OR IGNORE INTO routines
           (id, name, default_duration_sec, default_transition_sec, category, difficulty, bodypart,
            training_type_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          routine.id,
          routine.name,
          clampDuration(routine.defaultDurationSec),
          clampTransition(routine.defaultTransitionSec),
          joinTagList(routine.category),
          normalizeDifficulty(routine.difficulty) ?? null,
          joinTagList(routine.bodypart),
          routine.trainingTypeId ?? null,
          routine.createdAt,
          routine.updatedAt,
        ],
      );

      for (const step of routine.steps) {
        await source.db.run(
          `INSERT OR IGNORE INTO routine_steps
             (id, routine_id, source_action_id, order_index, display_name, speak_text,
              duration_sec, transition_sec, pair_group_id, side)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            step.id,
            routine.id,
            step.sourceActionId ?? null,
            step.orderIndex,
            step.displayName,
            step.speakText,
            clampDuration(step.durationSec),
            clampTransition(step.transitionSec),
            step.pairGroupId ?? null,
            step.side,
          ],
        );
      }
    }
  });

  if (snapshot.settings) {
    await source.settings.save(normalizeSettings(snapshot.settings));
  }

  const after = await tableCounts(source.db);
  return {
    routinesAdded: after.routines - before.routines,
    stepsAdded: after.steps - before.steps,
    actionsAdded: after.actions - before.actions,
  };
}

async function existingNames(db: SqlDatabase, table: 'routines' | 'actions'): Promise<Set<string>> {
  const rows = await db.all<{ name: string }>(`SELECT name FROM ${table}`);
  return new Set(rows.map((row) => row.name.trim()));
}

async function tableCounts(db: SqlDatabase): Promise<{ routines: number; steps: number; actions: number }> {
  const routineRow = await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM routines');
  const stepRow = await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM routine_steps');
  const actionRow = await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM actions');
  return {
    routines: routineRow?.count ?? 0,
    steps: stepRow?.count ?? 0,
    actions: actionRow?.count ?? 0,
  };
}

/** Parse + validate a backup file; throws `ValidationError` with a readable reason. */
export function parseSnapshot(raw: string): BackupSnapshot {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ValidationError('备份文件不是有效的 JSON');
  }

  if (!isRecord(data) || data.format !== BACKUP_FORMAT) {
    throw new ValidationError('不是本应用的备份文件');
  }
  if (typeof data.version !== 'number' || !Number.isFinite(data.version) || data.version > BACKUP_VERSION) {
    throw new ValidationError('备份文件版本不受支持，请先升级应用');
  }

  const routines = (Array.isArray(data.routines) ? data.routines : [])
    .map(parseRoutine)
    .filter((routine): routine is BackupRoutine => routine !== null);
  const actions = (Array.isArray(data.actions) ? data.actions : [])
    .map(parseAction)
    .filter((action): action is Action => action !== null);
  const trainingTypes = (Array.isArray(data.trainingTypes) ? data.trainingTypes : [])
    .map(parseTrainingType)
    .filter((type): type is BackupTrainingType => type !== null);

  if (routines.length === 0 && actions.length === 0) {
    throw new ValidationError('备份文件里没有可导入的流程或动作');
  }

  return {
    format: BACKUP_FORMAT,
    version: data.version,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : new Date().toISOString(),
    settings: isRecord(data.settings) ? normalizeSettings(data.settings as Partial<AppSettings>) : undefined,
    actions,
    routines,
    trainingTypes,
  };
}

function parseRoutine(value: unknown): BackupRoutine | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = text(value.id, 80);
  const name = text(value.name, ROUTINE_NAME_MAX_LENGTH);
  if (!id || !name) {
    return null;
  }
  const steps = (Array.isArray(value.steps) ? value.steps : [])
    .map((step) => parseStep(step, id))
    .filter((step): step is RoutineStep => step !== null)
    .sort((a, b) => a.orderIndex - b.orderIndex);
  if (steps.length === 0) {
    return null;
  }

  return {
    id,
    name,
    defaultDurationSec: clampDuration(number(value.defaultDurationSec, DEFAULT_STEP_DURATION_SEC, DURATION_MIN_SEC, DURATION_MAX_SEC)),
    defaultTransitionSec: clampTransition(
      number(value.defaultTransitionSec, DEFAULT_TRANSITION_SEC, TRANSITION_MIN_SEC, TRANSITION_MAX_SEC),
    ),
    category: tagList(value.category),
    difficulty: normalizeDifficulty(text(value.difficulty, 8)),
    bodypart: tagList(value.bodypart),
    trainingTypeId: text(value.trainingTypeId, 64) || null,
    createdAt: timestamp(value.createdAt),
    updatedAt: timestamp(value.updatedAt),
    steps,
  };
}

function parseStep(value: unknown, routineId: string): RoutineStep | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = text(value.id, 80);
  const displayName = text(value.displayName, STEP_NAME_MAX_LENGTH);
  if (!id || !displayName) {
    return null;
  }
  const side = text(value.side, 8);
  return {
    id,
    routineId,
    sourceActionId: text(value.sourceActionId, 80) || undefined,
    orderIndex: Math.max(0, Math.round(number(value.orderIndex, 0, 0, 10_000))),
    displayName,
    speakText: text(value.speakText, SPEAK_TEXT_MAX_LENGTH) || displayName,
    durationSec: clampDuration(number(value.durationSec, DEFAULT_STEP_DURATION_SEC, DURATION_MIN_SEC, DURATION_MAX_SEC)),
    transitionSec: clampTransition(
      number(value.transitionSec, DEFAULT_TRANSITION_SEC, TRANSITION_MIN_SEC, TRANSITION_MAX_SEC),
    ),
    pairGroupId: text(value.pairGroupId, 80) || undefined,
    side: (side === 'left' || side === 'right' ? side : 'none') as StepSide,
  };
}

function parseAction(value: unknown): Action | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = text(value.id, 80);
  const name = text(value.name, ROUTINE_NAME_MAX_LENGTH);
  if (!id || !name) {
    return null;
  }
  return {
    id,
    name,
    defaultDurationSec: clampDuration(number(value.defaultDurationSec, DEFAULT_STEP_DURATION_SEC, DURATION_MIN_SEC, DURATION_MAX_SEC)),
    sideMode: value.sideMode === 'bilateral' ? 'bilateral' : 'single',
    defaultSpeakText: text(value.defaultSpeakText, SPEAK_TEXT_MAX_LENGTH) || undefined,
    category: tagList(value.category),
    difficulty: normalizeDifficulty(text(value.difficulty, 8)),
    bodypart: tagList(value.bodypart),
    createdAt: timestamp(value.createdAt),
    updatedAt: timestamp(value.updatedAt),
  };
}

function parseTrainingType(value: unknown): BackupTrainingType | null {
  if (!isRecord(value)) {
    return null;
  }
  const typeId = text(value.typeId, 64);
  const nameZh = text(value.nameZh, 40);
  const nameEn = text(value.nameEn, 40);
  if (!typeId || !nameZh) {
    return null;
  }
  return {
    typeId,
    nameZh,
    nameEn: nameEn || nameZh,
    sortOrder: Math.round(number(value.sortOrder, 99, 0, 9999)),
    isBuiltin: value.isBuiltin !== false,
    isActive: value.isActive !== false,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tagList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const items = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return items.length > 0 ? items : undefined;
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function number(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function timestamp(value: unknown): string {
  const parsed = text(value, 40);
  return parsed.length > 0 ? parsed : new Date().toISOString();
}
