/**
 * Maps runner steps to the pre-recorded PWA clip keys.
 *
 * The PWA names clips by the shipped action key (`action-<key>`,
 * `side-l-<key>`, `step-<routine>-<index>`). Native steps only carry a display
 * name snapshot, so the shipped catalogue is used as the lookup bridge. Any
 * step whose name is not in that catalogue (user-created / renamed) simply has
 * no clip and falls back to system speech — never to silence.
 */

import type { RoutineStep } from '../../domain/routine/RoutineStep';
import {
  ACTION_CLIP_KEY_BY_NAME,
  CLIP_KEYS,
  CORE_ROUTINE_ID_BY_NAME,
} from './clipRegistry';

const CLIP_KEY_SET = new Set<string>(CLIP_KEYS);

const SIDE_SUFFIX = /[（(](?:左|右|Left|Right)[）)]\s*$/u;

/** Strip the bilateral suffix so `颈部侧屈拉伸（左）` matches the action name. */
export function baseActionName(displayName: string): string {
  return displayName.replace(SIDE_SUFFIX, '').trim();
}

export function actionClipKeyForStep(step: Pick<RoutineStep, 'displayName'>): string | null {
  const baseName = baseActionName(step.displayName);
  return ACTION_CLIP_KEY_BY_NAME[baseName] ?? null;
}

function has(key: string): boolean {
  return CLIP_KEY_SET.has(key);
}

/**
 * Clip key(s) for the action itself.
 *
 * A bilateral step prefers its side-specific recording; when that side was
 * never recorded (not every action has one) the plain action clip is used.
 */
export function stepClipCandidates(
  step: Pick<RoutineStep, 'displayName' | 'side'>,
  routineName: string,
  stepIndex: number,
): string[] {
  const coreId = CORE_ROUTINE_ID_BY_NAME[routineName];
  if (coreId) {
    const coreKey = `step-${coreId}-${stepIndex + 1}`;
    if (has(coreKey)) {
      return [coreKey];
    }
  }

  const actionKey = actionClipKeyForStep(step);
  if (!actionKey) {
    return [];
  }

  if (step.side === 'left') {
    const sideKey = `side-l-${actionKey.slice('action-'.length)}`;
    if (has(sideKey)) {
      return [sideKey];
    }
  }
  if (step.side === 'right') {
    const sideKey = `side-r-${actionKey.slice('action-'.length)}`;
    if (has(sideKey)) {
      return [sideKey];
    }
  }
  return has(actionKey) ? [actionKey] : [];
}

/**
 * Start cue: PWA says `first` / `next` followed by the action clip, so a step
 * change also signals position in the routine.
 */
export function stepStartClipCandidates(
  step: Pick<RoutineStep, 'displayName' | 'side'>,
  routineName: string,
  stepIndex: number,
): string[] {
  const stepClips = stepClipCandidates(step, routineName, stepIndex);
  if (stepClips.length === 0) {
    return [];
  }
  const lead = stepIndex === 0 ? 'first' : 'next';
  return has(lead) ? [lead, ...stepClips] : stepClips;
}

/**
 * Transition cue: a dedicated `next-...` recording already contains
 * "下一个，X" / "Next, X". When it was never recorded the coordinator falls
 * back to synthesised text.
 *
 * This is only the *second* half of a transition: the coordinator puts the
 * fixed `timeup` clip in front of it.
 */
export function transitionClipCandidates(
  step: Pick<RoutineStep, 'displayName' | 'side'>,
  routineName: string,
  stepIndex: number,
): string[] {
  const coreId = CORE_ROUTINE_ID_BY_NAME[routineName];
  if (coreId) {
    const coreKey = `next-step-${coreId}-${stepIndex + 1}`;
    if (has(coreKey)) {
      return [coreKey];
    }
  }

  for (const stepClip of stepClipCandidates(step, routineName, stepIndex)) {
    const nextClip = `next-${stepClip}`;
    if (has(nextClip)) {
      return [nextClip];
    }
  }

  // No dedicated "next, X" recording: compose it from the generic `next`
  // prompt and the action clip, exactly like the PWA's playSequence([...]).
  // This keeps transitions offline for every known action.
  const stepClips = stepClipCandidates(step, routineName, stepIndex);
  if (stepClips.length === 0) {
    return [];
  }
  return has('next') ? ['next', ...stepClips] : stepClips;
}

/**
 * The fixed "start now" recording.
 *
 * A step that was already named by its transition ("下一个，X") only needs the
 * short `go` prompt when the timer actually starts, so the action is never
 * announced twice.
 */
export function goClipCandidates(): string[] {
  return has('go') ? ['go'] : [];
}

/**
 * The fixed "time is up" recording, spoken the instant a step's time runs out
 * and before 「下一个，X」 / "Next, X" is announced.
 */
export function timeUpClipCandidates(): string[] {
  return has('timeup') ? ['timeup'] : [];
}

/** Fixed clips identified by the cue-key namespace. */
export function fixedClipCandidatesForCue(cueKey: string): string[] {
  if (cueKey.startsWith('complete:')) {
    return has('done') ? ['done'] : [];
  }
  if (cueKey.startsWith('paused:')) {
    return has('paused') ? ['paused'] : [];
  }
  if (cueKey.startsWith('resumed:')) {
    return has('resumed') ? ['resumed'] : [];
  }
  if (cueKey.startsWith('timeup:')) {
    return timeUpClipCandidates();
  }
  return [];
}
