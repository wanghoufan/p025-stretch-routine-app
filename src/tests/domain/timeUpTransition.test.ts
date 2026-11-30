import type { ClipPlaybackOptions, ClipPlayer } from '../../services/audio/clipPlayer';
import { createAudioCueSpeaker } from '../../services/audio/audioCueSpeaker';
import { CLIP_ASSETS, CLIP_KEYS, CLIP_VOICES } from '../../services/audio/clipRegistry';
import {
  fixedClipCandidatesForCue,
  timeUpClipCandidates,
} from '../../services/audio/stepClipResolver';
import type { RoutineStep } from '../../domain/routine/RoutineStep';
import { buildCues } from '../../features/runner/services/runnerCueCoordinator';
import { startRunner } from '../../features/runner/domain/runnerMachine';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../features/settings/settingsModel';
import { createTestSpeaker } from '../support/fixtures';

/**
 * 2026-11-12 cue order: the instant a step's time runs out the user hears
 * 「时间到」 / "Time's up" first, then 「下一个，X」 / "Next, X", and the action
 * itself still starts with 「开始」 / "Go".
 */

function makeStep(
  displayName: string,
  options: {
    speakText?: string;
    side?: RoutineStep['side'];
    durationSec?: number;
    transitionSec?: number;
    index?: number;
  } = {},
): RoutineStep {
  return {
    id: `step-${options.index ?? 0}`,
    routineId: 'routine-1',
    orderIndex: options.index ?? 0,
    displayName,
    speakText: options.speakText ?? displayName,
    durationSec: options.durationSec ?? 30,
    transitionSec: options.transitionSec ?? 0,
    side: options.side ?? 'none',
  };
}

function sessionFor(steps: readonly RoutineStep[]) {
  return startRunner({
    sessionId: 'timeup1',
    routineId: 'r1',
    routineName: '流程',
    steps,
    nowElapsedMs: 0,
    wallMs: 0,
    bootCount: 1,
  }).session;
}

function orderRecordingPlayer(assetsByKey: Record<string, number>): {
  player: ClipPlayer;
  playedKeys: string[];
} {
  const playedKeys: string[] = [];
  const player: ClipPlayer = {
    play(asset: number, playback: ClipPlaybackOptions) {
      const key = Object.keys(assetsByKey).find((candidate) => assetsByKey[candidate] === asset);
      playedKeys.push(key ?? `asset:${asset}`);
      playback.onDone();
    },
    stop() {
      // Nothing to stop in this fake.
    },
  };
  return { player, playedKeys };
}

describe('time-up cue order (2026-11-12 spec)', () => {
  const steps = [
    makeStep('猫牛式', { durationSec: 10, transitionSec: 7 }),
    makeStep('眼镜蛇式', { durationSec: 20, index: 1 }),
  ];

  it('says 时间到 before 下一个，X and keeps the fixed clip order', () => {
    const cues = buildCues({
      session: sessionFor(steps),
      steps,
      events: [{ type: 'TRANSITION_STARTED', fromStepIndex: 0, toStepIndex: 1, suppressed: false }],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 10_000,
    });

    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({
      key: 'transition:timeup1:1:next',
      text: '时间到。下一个，眼镜蛇式',
      interrupt: true,
      clipKeys: ['timeup', 'next-action-cobra'],
    });
  });

  it('plays the timeup recording before the next-action recording', () => {
    const cues = buildCues({
      session: sessionFor(steps),
      steps,
      events: [{ type: 'TRANSITION_STARTED', fromStepIndex: 0, toStepIndex: 1, suppressed: false }],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 10_000,
    });
    const assetsByKey = { timeup: 1, 'next-action-cobra': 2 };
    const { player, playedKeys } = orderRecordingPlayer(assetsByKey);
    const fallback = createTestSpeaker();
    const speaker = createAudioCueSpeaker({
      player,
      fallback,
      getContext: () => ({ language: 'zh', voice: 'xiaoxiao' }),
      resolveAsset: (_voice, key) => assetsByKey[key as keyof typeof assetsByKey],
      log: jest.fn(),
    });

    speaker.speak(cues[0]!.text, {
      rate: 1,
      cueKey: cues[0]!.key,
      clipKeys: cues[0]!.clipKeys,
    });

    expect(playedKeys).toEqual(['timeup', 'next-action-cobra']);
    expect(fallback.spoken).toEqual([]);
  });

  it('says Time’s up before Next, X in English', () => {
    const englishSteps = [
      makeStep('猫牛式', { speakText: 'Cat-Cow', durationSec: 10, transitionSec: 7 }),
      makeStep('眼镜蛇式', { speakText: 'Cobra', durationSec: 20, index: 1 }),
    ];
    const cues = buildCues({
      session: sessionFor(englishSteps),
      steps: englishSteps,
      events: [{ type: 'TRANSITION_STARTED', fromStepIndex: 0, toStepIndex: 1, suppressed: false }],
      settings: normalizeSettings({ app_language: 'en' }),
      nowElapsedMs: 10_000,
    });

    expect(cues[0]).toMatchObject({
      text: 'Time’s up. Next, Cobra',
      clipKeys: ['timeup', 'next-action-cobra'],
    });
  });

  it('speaks 时间到 and the next name as one fallback sentence for a custom action', () => {
    const customSteps = [
      makeStep('猫牛式', { durationSec: 10, transitionSec: 7 }),
      makeStep('我自己的动作', { durationSec: 20, index: 1 }),
    ];
    const cues = buildCues({
      session: sessionFor(customSteps),
      steps: customSteps,
      events: [{ type: 'TRANSITION_STARTED', fromStepIndex: 0, toStepIndex: 1, suppressed: false }],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 10_000,
    });

    // One text cue, no half-recorded sequence: the whole sentence goes to TTS.
    expect(cues[0]).toMatchObject({
      text: '时间到。下一个，我自己的动作',
      interrupt: true,
    });
    expect(cues[0]?.clipKeys).toBeUndefined();

    const fallback = createTestSpeaker();
    const speaker = createAudioCueSpeaker({
      player: orderRecordingPlayer({ timeup: 1 }).player,
      fallback,
      getContext: () => ({ language: 'zh', voice: 'xiaoxiao' }),
      resolveAsset: () => undefined,
      log: jest.fn(),
    });
    speaker.speak(cues[0]!.text, { rate: 1, cueKey: cues[0]!.key });

    expect(fallback.spoken).toEqual(['时间到。下一个，我自己的动作']);
  });

  it('starts the action with 开始 after the time-up transition', () => {
    const cues = buildCues({
      session: sessionFor(steps),
      steps,
      events: [
        { type: 'TRANSITION_STARTED', fromStepIndex: 0, toStepIndex: 1, suppressed: false },
        { type: 'STEP_STARTED', stepIndex: 1, suppressed: false },
      ],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 17_000,
    });

    expect(cues.map((cue) => cue.text)).toEqual(['时间到。下一个，眼镜蛇式', '开始']);
    expect(cues[1]).toMatchObject({ key: 'step:timeup1:1:go', clipKeys: ['go'] });
  });

  it('resolves the fixed timeup clip by key and ships it for all 8 voices', () => {
    expect(timeUpClipCandidates()).toEqual(['timeup']);
    expect(fixedClipCandidatesForCue('timeup:s1')).toEqual(['timeup']);
    expect(CLIP_KEYS).toContain('timeup');
    expect(CLIP_VOICES).toHaveLength(8);
    for (const voice of CLIP_VOICES) {
      expect(CLIP_ASSETS[voice]?.timeup).toEqual(expect.any(Number));
    }
  });
});
