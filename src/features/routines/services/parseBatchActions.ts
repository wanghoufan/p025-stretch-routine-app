import type { RoutineStepDraft } from '../../../domain/routine/RoutineStep';
import { buildBilateralNames } from '../../../domain/routine/bilateral';
import {
  clampDuration,
  clampTransition,
  SPEAK_TEXT_MAX_LENGTH,
  STEP_NAME_MAX_LENGTH,
} from '../../../domain/routine/constants';
import { generateId, type IdGenerator } from '../../../shared/utils/id';

/**
 * Batch ("快速输入") parser — SPEC FR-004, US2 scenario 1.
 *
 * Rules:
 * - one non-empty line becomes one step;
 * - blank-only lines are ignored;
 * - user order is preserved;
 * - duplicate names are allowed (SPEC edge cases).
 */

/** Guard against a single paste turning into an unbounded routine. */
export const BATCH_MAX_LINES = 100;

export interface BatchParseResult {
  /** Trimmed, non-empty names in the order the user typed them. */
  names: string[];
  /** How many blank-only lines were dropped. */
  ignoredBlankLines: number;
  /** True when input exceeded {@link BATCH_MAX_LINES} and was truncated. */
  truncated: boolean;
}

export function parseBatchActionsDetailed(input: string): BatchParseResult {
  const rawLines = input.split(/\r\n|\r|\n/);
  const names: string[] = [];
  let ignoredBlankLines = 0;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      ignoredBlankLines += 1;
      continue;
    }
    names.push(trimmed);
  }

  const truncated = names.length > BATCH_MAX_LINES;
  return {
    names: truncated ? names.slice(0, BATCH_MAX_LINES) : names,
    ignoredBlankLines,
    truncated,
  };
}

/** Convenience wrapper returning just the ordered names. */
export function parseBatchActions(input: string): string[] {
  return parseBatchActionsDetailed(input).names;
}

export interface DraftDefaults {
  defaultDurationSec: number;
  defaultTransitionSec: number;
  generateId?: IdGenerator;
  /** Optional reusable-Action id when the names came from the library. */
  sourceActionId?: string;
}

/**
 * Turn parsed names into ordered draft steps. A new step snapshots the routine's
 * current default duration/transition and can be overridden individually later
 * (SPEC US2 scenarios 2 and 3).
 */
export function buildDraftsFromBatch(
  names: readonly string[],
  defaults: DraftDefaults,
): RoutineStepDraft[] {
  const nextId = defaults.generateId ?? generateId;
  const durationSec = clampDuration(defaults.defaultDurationSec);
  const transitionSec = clampTransition(defaults.defaultTransitionSec);

  return names.map((name) => ({
    id: nextId('step'),
    sourceActionId: defaults.sourceActionId,
    displayName: name.slice(0, STEP_NAME_MAX_LENGTH),
    speakText: name.slice(0, STEP_NAME_MAX_LENGTH),
    durationSec,
    transitionSec,
    side: 'none' as const,
  }));
}

/**
 * 这次添加按什么方式分侧（2026-11-30）。
 *
 * - `whole` 全身 / 不分左右：一个名字 = 一步（原行为）；
 * - `side`  单侧：一个名字自动展开成（左）（右）两步，共用 pairGroupId。
 */
export type AddSideMode = 'whole' | 'side';

/** 末尾显式的左右标记：`（左）` `(右)` `左侧` `右侧`。 */
const SIDE_SUFFIX_PATTERN = /(?:[（(]\s*(?:左|右)\s*[)）]|左侧|右侧)\s*$/;

/**
 * 去掉用户已经手打过的左右后缀，避免「肩部拉伸（左）（左）」。
 * 只识别**末尾**标记，所以「左腿拉伸」「右侧卧拉伸」这类名字不会被误改。
 */
export function stripSideSuffix(name: string): string {
  const trimmed = name.trim();
  const stripped = trimmed.replace(SIDE_SUFFIX_PATTERN, '').trim();
  return stripped.length > 0 ? stripped : trimmed;
}

export interface BatchSideOptions extends DraftDefaults {
  sideMode?: AddSideMode;
}

/**
 * 按分侧方式生成草稿步骤。
 *
 * 单侧复用 `buildBilateralNames`，因此命名/朗读/配对口径与「动作库里设为
 * 左右配对」完全一致；用户不必再手打左边、右边。
 */
export function buildDraftsForAdd(
  names: readonly string[],
  options: BatchSideOptions,
): RoutineStepDraft[] {
  if (options.sideMode !== 'side') {
    return buildDraftsFromBatch(names, options);
  }

  const nextId = options.generateId ?? generateId;
  const durationSec = clampDuration(options.defaultDurationSec);
  const transitionSec = clampTransition(options.defaultTransitionSec);

  return names.flatMap((rawName) => {
    const base = stripSideSuffix(rawName).slice(0, STEP_NAME_MAX_LENGTH - 3);
    const bilateral = buildBilateralNames(base);
    const pairGroupId = nextId('pair');

    const make = (
      side: 'left' | 'right',
      displayName: string,
      speakText: string,
    ): RoutineStepDraft => ({
      id: nextId('step'),
      sourceActionId: options.sourceActionId,
      displayName: displayName.slice(0, STEP_NAME_MAX_LENGTH),
      speakText: speakText.slice(0, SPEAK_TEXT_MAX_LENGTH),
      durationSec,
      transitionSec,
      pairGroupId,
      side,
    });

    return [
      make('left', bilateral.leftDisplayName, bilateral.leftSpeakText),
      make('right', bilateral.rightDisplayName, bilateral.rightSpeakText),
    ];
  });
}
