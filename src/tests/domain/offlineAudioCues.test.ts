import type { ClipPlaybackOptions, ClipPlayer } from '../../services/audio/clipPlayer';
import { createAudioCueSpeaker } from '../../services/audio/audioCueSpeaker';
import { CLIP_ASSETS, CLIP_KEYS, CLIP_VOICES } from '../../services/audio/clipRegistry';
import {
  goClipCandidates,
  stepClipCandidates,
  stepStartClipCandidates,
  transitionClipCandidates,
} from '../../services/audio/stepClipResolver';
import {
  DEFAULT_VOICE_BY_LANGUAGE,
  VOICE_OPTIONS,
  normalizeVoice,
} from '../../services/audio/voices';
import type { RoutineStep } from '../../domain/routine/RoutineStep';
import { buildCues, describeStepStart } from '../../features/runner/services/runnerCueCoordinator';
import { advanceRunner, startRunner } from '../../features/runner/domain/runnerMachine';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../features/settings/settingsModel';
import { createTestSpeaker } from '../support/fixtures';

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

interface FakeClipPlayer extends ClipPlayer {
  played: number[];
  stops: number;
  fireDone(): void;
}

function createFakeClipPlayer(options: {
  autoFinish?: boolean;
  failWith?: Error;
} = {}): FakeClipPlayer {
  const player: FakeClipPlayer = {
    played: [],
    stops: 0,
    play(asset: number, playback: ClipPlaybackOptions) {
      player.played.push(asset);
      if (options.failWith) {
        playback.onError(options.failWith);
        return;
      }
      if (options.autoFinish ?? true) {
        playback.onDone();
      }
    },
    stop() {
      player.stops += 1;
    },
    fireDone() {
      // Assigned by the manual-mode test through the closure below.
    },
  };
  return player;
}

/** Fake player that records the callback so a test can finish it by hand. */
function createManualClipPlayer(): FakeClipPlayer & { finish(): void } {
  let pending: ClipPlaybackOptions | null = null;
  const player = {
    played: [] as number[],
    stops: 0,
    doneCount: 0,
    play(asset: number, playback: ClipPlaybackOptions) {
      player.played.push(asset);
      pending = playback;
    },
    stop() {
      player.stops += 1;
    },
    fireDone() {
      pending?.onDone();
    },
    finish() {
      player.doneCount += 1;
      pending?.onDone();
    },
  };
  return player;
}

describe('offline voice catalogue (task C)', () => {
  it('offers four Chinese and four English voices with language defaults', () => {
    expect(VOICE_OPTIONS.zh.map((voice) => voice.id)).toEqual([
      'xiaoxiao',
      'xiaoyi',
      'yunxi',
      'yunjian',
    ]);
    expect(VOICE_OPTIONS.en.map((voice) => voice.id)).toEqual([
      'aria',
      'jenny',
      'guy',
      'andrew',
    ]);
    expect(DEFAULT_VOICE_BY_LANGUAGE).toEqual({ zh: 'xiaoxiao', en: 'aria' });
  });

  it('rejects a voice from the other language and keeps a valid choice', () => {
    expect(normalizeVoice('zh', 'guy')).toBe('xiaoxiao');
    expect(normalizeVoice('en', 'xiaoxiao')).toBe('aria');
    expect(normalizeVoice('zh', 'yunxi')).toBe('yunxi');
    expect(normalizeVoice('en', 'jenny')).toBe('jenny');
  });

  it('has bundled clips for every catalogue voice', () => {
    for (const language of ['zh', 'en'] as const) {
      for (const voice of VOICE_OPTIONS[language]) {
        expect(Object.keys(CLIP_ASSETS[voice.id] ?? {})).toHaveLength(CLIP_KEYS.length);
      }
    }
    expect(CLIP_KEYS).toEqual(
      expect.arrayContaining(['first', 'next', 'ten', 'done', 'paused', 'resumed']),
    );
  });

  it('persists both voice slots and falls back on unknown stored values', () => {
    const settings = normalizeSettings({ zhVoice: 'yunxi', enVoice: 'andrew' });
    expect(settings.zhVoice).toBe('yunxi');
    expect(settings.enVoice).toBe('andrew');

    const broken = normalizeSettings({
      zhVoice: 'aria' as never,
      enVoice: 'xiaoxiao' as never,
    });
    expect(broken.zhVoice).toBe('xiaoxiao');
    expect(broken.enVoice).toBe('aria');
  });
});

describe('clip resolution (task C)', () => {
  it('maps a plain action and a bilateral side to its own recordings', () => {
    expect(stepClipCandidates(makeStep('猫牛式'), '任意流程', 0)).toEqual(['action-cat-cow']);
    expect(
      stepClipCandidates(makeStep('颈部侧屈拉伸（左）', { side: 'left' }), '任意流程', 0),
    ).toEqual(['side-l-neck-side-bend']);
    expect(
      stepClipCandidates(makeStep('上斜方肌拉伸（右）', { side: 'right' }), '任意流程', 1),
    ).toEqual(['side-r-upper-trap']);
  });

  it('uses the PWA core-step recordings for the three shipped core routines', () => {
    const step = makeStep('死虫屈膝版，每侧8次');
    expect(stepClipCandidates(step, '初级核心', 0)).toEqual(['step-core-beginner-1']);
    expect(stepStartClipCandidates(step, '初级核心', 0)).toEqual([
      'first',
      'step-core-beginner-1',
    ]);
    expect(transitionClipCandidates(step, '初级核心', 1)).toEqual([
      'next-step-core-beginner-2',
    ]);
  });

  it('uses a dedicated next clip when recorded and composes one otherwise', () => {
    expect(transitionClipCandidates(makeStep('猫牛式'), '任意流程', 2)).toEqual([
      'next-action-cat-cow',
    ]);
    // No next-* recording: `next` + the action clip keeps it offline.
    expect(transitionClipCandidates(makeStep('颈部旋转'), '任意流程', 1)).toEqual([
      'next',
      'action-neck-rotation',
    ]);
    expect(transitionClipCandidates(makeStep('我自己的动作'), '任意流程', 2)).toEqual([]);
  });

  it('returns no clip for user-created names so the caller can fall back', () => {
    expect(stepClipCandidates(makeStep('我自己的动作'), '任意流程', 0)).toEqual([]);
    expect(stepStartClipCandidates(makeStep('我自己的动作'), '任意流程', 0)).toEqual([]);
  });
});

describe('cue coordinator clip and language output (task C)', () => {
  it('attaches step-start clips and the Chinese text fallback', () => {
    const step = makeStep('猫牛式', { durationSec: 30 });
    const started = startRunner({
      sessionId: 's1',
      routineId: 'r1',
      routineName: '流程',
      steps: [step],
      nowElapsedMs: 0,
      wallMs: 0,
      bootCount: 1,
    });

    const cues = buildCues({
      session: started.session,
      steps: [step],
      events: started.events,
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 0,
    });

    expect(cues[0]).toMatchObject({
      key: 'step:s1:0:start',
      text: '猫牛式，30秒',
      clipKeys: ['first', 'action-cat-cow'],
    });
  });

  it('uses English text and the recorded next clip when the UI language is English', () => {
    const steps = [
      makeStep('猫牛式', { speakText: 'Cat-Cow', durationSec: 20 }),
      makeStep('眼镜蛇式', { speakText: 'Cobra', index: 1 }),
    ];
    const started = startRunner({
      sessionId: 's2',
      routineId: 'r1',
      routineName: 'Flow',
      steps,
      nowElapsedMs: 0,
      wallMs: 0,
      bootCount: 1,
    });
    const settings = normalizeSettings({ app_language: 'en' });

    const cues = buildCues({
      session: started.session,
      steps,
      events: [{ type: 'TRANSITION_STARTED', fromStepIndex: 0, toStepIndex: 1, suppressed: false }],
      settings,
      nowElapsedMs: 10_000,
    });

    expect(cues[0]).toMatchObject({
      text: 'Time’s up. Next, Cobra',
      clipKeys: ['timeup', 'next-action-cobra'],
    });
    expect(describeStepStart(steps[0]!, 'en')).toBe('Cat-Cow, 20 seconds');
  });
});

describe('audio cue speaker fallback (task C)', () => {
  it('plays the whole clip sequence for the selected voice', () => {
    const player = createFakeClipPlayer();
    const fallback = createTestSpeaker();
    const done = jest.fn();
    const speaker = createAudioCueSpeaker({
      player,
      fallback,
      getContext: () => ({ language: 'zh', voice: 'xiaoxiao' }),
      resolveAsset: (_voice, key) => ({ a: 1, b: 2 } as Record<string, number>)[key],
      log: jest.fn(),
    });

    speaker.speak('备用文本', { rate: 1, clipKeys: ['a', 'b'], onDone: done });

    expect(player.played).toEqual([1, 2]);
    expect(fallback.spoken).toEqual([]);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('switches voice on the next sentence without rebuilding the service', () => {
    const player = createFakeClipPlayer();
    const watched: string[] = [];
    let voice = 'xiaoxiao';
    const speaker = createAudioCueSpeaker({
      player,
      fallback: createTestSpeaker(),
      getContext: () => ({ language: 'zh', voice }),
      resolveAsset: (current) => {
        watched.push(current);
        return 1;
      },
      log: jest.fn(),
    });

    speaker.speak('A', { rate: 1, clipKeys: ['x'] });
    voice = 'yunxi';
    speaker.speak('B', { rate: 1, clipKeys: ['x'] });

    expect(watched).toEqual(['xiaoxiao', 'yunxi']);
  });

  it('falls back to expo-speech exactly once in the log when a clip is missing', () => {
    const player = createFakeClipPlayer();
    const fallback = createTestSpeaker();
    const logs: string[] = [];
    const speaker = createAudioCueSpeaker({
      player,
      fallback,
      getContext: () => ({ language: 'zh', voice: 'xiaoxiao' }),
      resolveAsset: () => undefined,
      log: (message) => logs.push(message),
    });

    speaker.speak('没有录音', { rate: 1, clipKeys: ['missing'] });
    speaker.speak('没有录音', { rate: 1, clipKeys: ['missing'] });

    expect(player.played).toEqual([]);
    expect(fallback.spoken).toEqual(['没有录音', '没有录音']);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('missing');
  });

  it('falls back to expo-speech when the recorded clip fails to play', () => {
    const player = createFakeClipPlayer({ failWith: new Error('codec error') });
    const fallback = createTestSpeaker();
    const logs: string[] = [];
    const speaker = createAudioCueSpeaker({
      player,
      fallback,
      getContext: () => ({ language: 'en', voice: 'aria' }),
      resolveAsset: () => 9,
      log: (message) => logs.push(message),
    });

    speaker.speak('Clip failed', { rate: 1, clipKeys: ['action-cat-cow'] });

    expect(fallback.spoken).toEqual(['Clip failed']);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('codec error');
  });

  it('resolves the fixed done clip from the cue-key namespace', () => {
    const player = createFakeClipPlayer();
    const speaker = createAudioCueSpeaker({
      player,
      fallback: createTestSpeaker(),
      getContext: () => ({ language: 'zh', voice: 'xiaoxiao' }),
      resolveAsset: (_voice, key) => (key === 'done' ? 42 : undefined),
      log: jest.fn(),
    });

    speaker.speak('流程完成', { rate: 1, cueKey: 'complete:s1' });

    expect(player.played).toEqual([42]);
  });

  it('stops the player and discards the pending completion callback on stop', () => {
    const player = createManualClipPlayer();
    const done = jest.fn();
    let voice = 'xiaoxiao';
    const speaker = createAudioCueSpeaker({
      player,
      fallback: createTestSpeaker(),
      getContext: () => ({ language: 'zh', voice }),
      resolveAsset: () => 1,
      log: jest.fn(),
    });

    speaker.speak('A', { rate: 1, clipKeys: ['x'], onDone: done });
    expect(player.played).toEqual([1]);

    speaker.stop();
    voice = 'xiaoyi';
    player.fireDone();

    expect(player.stops).toBeGreaterThanOrEqual(1);
    expect(done).not.toHaveBeenCalled();
  });
});

/**
 * A step named by its transition ("下一个，X") must not be named again when the
 * timer starts: the start cue is the fixed `go` prompt only (task B).
 */
describe('cue coordinator: transition announces once, start says go (task B)', () => {
  const transitionSteps = [
    makeStep('猫牛式', { durationSec: 10, transitionSec: 5 }),
    makeStep('眼镜蛇式', { durationSec: 20, index: 1 }),
  ];

  function startSession(sessionId: string, steps: readonly RoutineStep[]) {
    return startRunner({
      sessionId,
      routineId: 'r1',
      routineName: '流程',
      steps,
      nowElapsedMs: 0,
      wallMs: 0,
      bootCount: 1,
    });
  }

  it('says the action name once during the transition and only 开始 when it starts', () => {
    const started = startSession('go1', transitionSteps);
    const during = advanceRunner(started.session, transitionSteps, 10_000);
    const atStep = advanceRunner(during.session, transitionSteps, 15_000);

    const transitionCues = buildCues({
      session: during.session,
      steps: transitionSteps,
      events: during.events,
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 10_000,
    });
    const startCues = buildCues({
      session: atStep.session,
      steps: transitionSteps,
      events: atStep.events,
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 15_000,
    });

    expect(transitionCues.map((cue) => cue.text)).toEqual(['时间到。下一个，眼镜蛇式']);
    expect(transitionCues[0]?.clipKeys).toEqual(['timeup', 'next-action-cobra']);
    expect(startCues).toEqual([
      { key: 'step:go1:1:go', text: '开始', interrupt: true, clipKeys: ['go'] },
    ]);
    // The action name and its seconds are not repeated.
    expect(startCues[0]?.text).not.toContain('眼镜蛇式');
    expect(startCues[0]?.text).not.toContain('20秒');
  });

  it('drops the action name when both events arrive in the same batch', () => {
    const started = startSession('go2', transitionSteps);
    const atStep = advanceRunner(
      advanceRunner(started.session, transitionSteps, 10_000).session,
      transitionSteps,
      15_000,
    );

    const cues = buildCues({
      session: atStep.session,
      steps: transitionSteps,
      events: [
        { type: 'TRANSITION_STARTED', fromStepIndex: 0, toStepIndex: 1, suppressed: false },
        { type: 'STEP_STARTED', stepIndex: 1, suppressed: false },
      ],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 15_000,
    });

    expect(cues.map((cue) => cue.text)).toEqual(['时间到。下一个，眼镜蛇式', '开始']);
    expect(cues[1]).toMatchObject({ key: 'step:go2:1:go', clipKeys: ['go'] });
  });

  it('still announces the action when the previous step had no rest', () => {
    const steps = [
      makeStep('猫牛式', { durationSec: 10, transitionSec: 0 }),
      makeStep('眼镜蛇式', { durationSec: 20, index: 1 }),
    ];
    const started = startSession('go3', steps);
    const atStep = advanceRunner(started.session, steps, 10_000);

    const cues = buildCues({
      session: atStep.session,
      steps,
      events: atStep.events,
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 10_000,
    });

    expect(cues).toEqual([
      {
        key: 'step:go3:1:start',
        text: '眼镜蛇式，20秒',
        interrupt: true,
        clipKeys: ['next', 'action-cobra'],
      },
    ]);
  });

  it('keeps the first step announcement as first + action', () => {
    const started = startSession('go4', transitionSteps);
    const cues = buildCues({
      session: started.session,
      steps: transitionSteps,
      events: started.events,
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 0,
    });

    expect(cues).toEqual([
      {
        key: 'step:go4:0:start',
        text: '猫牛式，10秒',
        interrupt: true,
        clipKeys: ['first', 'action-cat-cow'],
      },
    ]);
  });

  it('speaks a custom action name as text during the transition, then only go', () => {
    const steps = [
      makeStep('猫牛式', { durationSec: 10, transitionSec: 5 }),
      makeStep('我自己的动作', { durationSec: 20, index: 1 }),
    ];
    const started = startSession('go5', steps);
    const during = advanceRunner(started.session, steps, 10_000);
    const atStep = advanceRunner(during.session, steps, 15_000);

    const transitionCues = buildCues({
      session: during.session,
      steps,
      events: during.events,
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 10_000,
    });
    const startCues = buildCues({
      session: atStep.session,
      steps,
      events: atStep.events,
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 15_000,
    });

    expect(transitionCues).toEqual([
      {
        key: 'transition:go5:1:next',
        text: '时间到。下一个，我自己的动作',
        interrupt: true,
      },
    ]);
    expect(startCues).toEqual([
      { key: 'step:go5:1:go', text: '开始', interrupt: true, clipKeys: ['go'] },
    ]);

    // The transition cue really reaches expo-speech: no recording exists.
    const player = createFakeClipPlayer();
    const fallback = createTestSpeaker();
    const speaker = createAudioCueSpeaker({
      player,
      fallback,
      getContext: () => ({ language: 'zh', voice: 'xiaoxiao' }),
      log: jest.fn(),
    });
    speaker.speak(transitionCues[0]!.text, {
      rate: 1,
      cueKey: transitionCues[0]!.key,
      clipKeys: transitionCues[0]!.clipKeys,
    });

    expect(player.played).toEqual([]);
    expect(fallback.spoken).toEqual(['时间到。下一个，我自己的动作']);
  });

  it('says Go in English after an English transition', () => {
    const steps = [
      makeStep('猫牛式', { speakText: 'Cat-Cow', durationSec: 10, transitionSec: 5 }),
      makeStep('眼镜蛇式', { speakText: 'Cobra', durationSec: 20, index: 1 }),
    ];
    const started = startSession('go6', steps);
    const during = advanceRunner(started.session, steps, 10_000);
    const atStep = advanceRunner(during.session, steps, 15_000);
    const settings = normalizeSettings({ app_language: 'en' });

    const transitionCues = buildCues({
      session: during.session,
      steps,
      events: during.events,
      settings,
      nowElapsedMs: 10_000,
    });
    const startCues = buildCues({
      session: atStep.session,
      steps,
      events: atStep.events,
      settings,
      nowElapsedMs: 15_000,
    });

    expect(transitionCues.map((cue) => cue.text)).toEqual(['Time’s up. Next, Cobra']);
    expect(startCues).toEqual([
      { key: 'step:go6:1:go', text: 'Go', interrupt: true, clipKeys: ['go'] },
    ]);
  });

  it('stays silent for suppressed recovery events instead of replaying cues', () => {
    const started = startSession('go7', transitionSteps);
    const cues = buildCues({
      session: started.session,
      steps: transitionSteps,
      events: [
        { type: 'TRANSITION_STARTED', fromStepIndex: 0, toStepIndex: 1, suppressed: true },
        { type: 'STEP_STARTED', stepIndex: 1, suppressed: true },
      ],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 60_000,
    });

    expect(cues).toEqual([]);
  });

  it('resolves the go clip for every bundled voice', () => {
    expect(goClipCandidates()).toEqual(['go']);
    expect(CLIP_KEYS).toContain('go');
    for (const voice of CLIP_VOICES) {
      expect(CLIP_ASSETS[voice]?.go).toEqual(expect.any(Number));
    }
  });
});
