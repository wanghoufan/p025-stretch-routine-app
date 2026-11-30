import { TtsService } from '../../services/tts/ttsService';
import { buildCues, describeStepStart } from '../../features/runner/services/runnerCueCoordinator';
import { startRunner } from '../../features/runner/domain/runnerMachine';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../features/settings/settingsModel';
import { createTestSpeaker, makeSteps } from '../support/fixtures';

function createService(options: { enabled?: boolean; speaker?: ReturnType<typeof createTestSpeaker> } = {}) {
  const speaker = options.speaker ?? createTestSpeaker();
  const errors: unknown[] = [];
  const enabled = options.enabled ?? true;
  const service = new TtsService({
    speaker,
    isEnabled: () => enabled,
    getRate: () => 1,
    onError: (error) => errors.push(error),
  });
  return { service, speaker, errors };
}

describe('TTS cue service (T043, T054, T060)', () => {
  it('speaks a cue once and de-duplicates repeats of the same key', () => {
    const { service, speaker } = createService();

    expect(service.announce({ key: 'step:s1:0:start', text: '肩部拉伸，30秒' })).toBe(true);
    expect(service.announce({ key: 'step:s1:0:start', text: '肩部拉伸，30秒' })).toBe(false);

    expect(speaker.spoken).toEqual(['肩部拉伸，30秒']);
  });

  it('says nothing when speech is disabled in settings', () => {
    const { service, speaker } = createService({ enabled: false });
    expect(service.announce({ key: 'k', text: '不应播报' })).toBe(false);
    expect(speaker.spoken).toEqual([]);
  });

  it('replaces the queued cue instead of flooding the device queue', () => {
    const speaker = createTestSpeaker({ autoFinish: false });
    const { service } = createService({ speaker });

    service.announce({ key: 'a', text: 'A' });
    service.announce({ key: 'b', text: 'B' });
    service.announce({ key: 'c', text: 'C' });

    // Only the first cue is speaking; the newest pending one replaced B.
    expect(speaker.spoken).toEqual(['A']);
  });

  it('interrupts the current utterance for a step change', () => {
    const speaker = createTestSpeaker({ autoFinish: false });
    const { service } = createService({ speaker });

    service.announce({ key: 'warn', text: '5秒后结束' });
    service.announce({ key: 'step', text: '下一个动作', interrupt: true });

    expect(speaker.stopCount).toBe(1);
    expect(speaker.spoken).toEqual(['5秒后结束', '下一个动作']);
  });

  it('ignores a stale completion callback from an interrupted utterance', () => {
    const speaker = createTestSpeaker({ autoFinish: false });
    const { service } = createService({ speaker });

    service.announce({ key: 'warn', text: '5秒后结束' });
    service.announce({ key: 'step', text: '下一个动作', interrupt: true });
    // A pending cue is still queued behind the interruption.
    service.announce({ key: 'next', text: '准备' });

    expect(speaker.spoken).toEqual(['5秒后结束', '下一个动作']);
  });

  it('treats a throwing speaker as non-fatal and keeps later cues working', () => {
    const errors: unknown[] = [];
    let calls = 0;
    const service = new TtsService({
      speaker: {
        speak: () => {
          calls += 1;
          throw new Error('speech engine unavailable');
        },
        stop: () => undefined,
      },
      isEnabled: () => true,
      getRate: () => 1,
      onError: (error) => errors.push(error),
    });

    expect(() => service.announce({ key: 'a', text: 'A' })).not.toThrow();
    expect(errors).toHaveLength(1);
    expect(service.getLastError()).toBe('speech engine unavailable');

    service.announce({ key: 'b', text: 'B' });
    expect(calls).toBe(2);
  });

  it('clears delivered keys when a new session starts', () => {
    const { service, speaker } = createService();

    service.announce({ key: 'step:s1:0:start', text: 'A' });
    service.resetSession();
    service.announce({ key: 'step:s1:0:start', text: 'A' });

    expect(speaker.spoken).toEqual(['A', 'A']);
  });

  it('silences queued speech without forgetting de-duplication', () => {
    const speaker = createTestSpeaker({ autoFinish: false });
    const { service } = createService({ speaker });

    service.announce({ key: 'a', text: 'A' });
    service.silence();
    service.announce({ key: 'a', text: 'A' });

    expect(speaker.spoken).toEqual(['A']);
  });
});

describe('runner cue coordinator (T044, T085)', () => {
  const steps = makeSteps([
    ['A', 10, 5],
    ['B', 20, 0],
  ]);

  it('announces the step name and duration', () => {
    expect(describeStepStart(steps[0]!)).toBe('A，10秒');
  });

  it('announces a step start, the next action and completion', () => {
    const started = startRunner({ sessionId: 's1', routineId: 'r1', routineName: '流程', steps, nowElapsedMs: 0, wallMs: 0, bootCount: 1 });
    const cues = buildCues({
      session: started.session,
      steps,
      events: started.events,
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 0,
    });

    expect(cues[0]).toMatchObject({ key: 'step:s1:0:start', text: 'A，10秒', interrupt: true });
  });

  it('never speaks a suppressed step start', () => {
    const started = startRunner({ sessionId: 's1', routineId: 'r1', routineName: '流程', steps, nowElapsedMs: 0, wallMs: 0, bootCount: 1 });
    const cues = buildCues({
      session: started.session,
      steps,
      events: [{ type: 'STEP_STARTED', stepIndex: 1, suppressed: true }],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 0,
    });

    expect(cues).toEqual([]);
  });

  it('announces the upcoming action during a transition', () => {
    const started = startRunner({ sessionId: 's1', routineId: 'r1', routineName: '流程', steps, nowElapsedMs: 0, wallMs: 0, bootCount: 1 });
    const cues = buildCues({
      session: started.session,
      steps,
      events: [{ type: 'TRANSITION_STARTED', fromStepIndex: 0, toStepIndex: 1, suppressed: false }],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 10_000,
    });

    // Task C: a transition stops the finished step clip before announcing the
    // rest, matching the PWA's voice.stop() + playFixed('next-…').
    // 2026-11-12: 「时间到」 comes first, then 「下一个，X」.
    expect(cues).toEqual([
      { key: 'transition:s1:1:next', text: '时间到。下一个，B', interrupt: true },
    ]);
  });

  /** Two 30s steps: long enough for the ten-second warning to be meaningful. */
  const longSteps = makeSteps([
    ['长', 30, 0],
    ['第二', 30, 0],
  ]);

  function startLong() {
    return startRunner({
      sessionId: 's1',
      routineId: 'r1',
      routineName: '流程',
      steps: longSteps,
      nowElapsedMs: 0,
      wallMs: 0,
      bootCount: 1,
    });
  }

  function warnAt(elapsedMs: number, session = startLong().session, settings = DEFAULT_SETTINGS) {
    return buildCues({ session, steps: longSteps, events: [], settings, nowElapsedMs: elapsedMs });
  }

  it('warns once at ten seconds left with the recorded clip', () => {
    const cues = warnAt(20_000);

    expect(cues).toEqual([{ key: 'warn:s1:0:30000', text: '还剩十秒', clipKeys: ['ten'] }]);
  });

  it('says nothing at nine or eight seconds left instead of reading numbers aloud', () => {
    expect(warnAt(21_000)).toEqual([]);
    expect(warnAt(22_000)).toEqual([]);
  });

  it('does not repeat the warning on every tick inside the tenth second', () => {
    const started = startLong();
    const { service, speaker } = createService();

    service.announceAll(warnAt(20_100, started.session));
    service.announceAll(warnAt(20_600, started.session));

    expect(speaker.spoken).toEqual(['还剩十秒']);
  });

  it('respects the countdown warning setting', () => {
    const settings = normalizeSettings({ countdownWarningEnabled: false });
    expect(warnAt(20_000, startLong().session, settings)).toEqual([]);
  });

  it('re-arms the ten-second warning after a +10 extension', () => {
    const started = startLong();
    const extended = { ...started.session, effectiveStepDurationMs: 40_000, runtimeExtensionMs: 10_000 };
    const { service, speaker } = createService();

    // The 30s warning is delivered before the extension.
    service.announceAll(warnAt(20_000, started.session));
    // Extended mid-step: the old key is spent, and 19.5s are left, so silence.
    service.announceAll(warnAt(20_500, extended));
    expect(speaker.spoken).toEqual(['还剩十秒']);

    // Ten seconds left on the extended step: a new duration key fires again.
    service.announceAll(warnAt(30_000, extended));
    expect(speaker.spoken).toEqual(['还剩十秒', '还剩十秒']);
  });

  it('never warns on a step that is ten seconds or shorter', () => {
    const shortSteps = makeSteps([['短', 10, 0]]);
    const started = startRunner({
      sessionId: 's1',
      routineId: 'r1',
      routineName: '流程',
      steps: shortSteps,
      nowElapsedMs: 0,
      wallMs: 0,
      bootCount: 1,
    });

    expect(
      buildCues({ session: started.session, steps: shortSteps, events: [], settings: DEFAULT_SETTINGS, nowElapsedMs: 0 }),
    ).toEqual([]);
  });

  it('does not replay a warning after a pause, a restore or a step jump', () => {
    const started = startLong();

    const paused = { ...started.session, state: 'PAUSED_STEP' as const, pausedAtElapsedMs: 20_000 };
    const pausedCues = buildCues({
      session: paused,
      steps: longSteps,
      events: [],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 21_000,
    });
    expect(pausedCues.map((cue) => cue.key)).toEqual(['paused:s1:20000']);

    // Recovered at eight seconds left: the warning belonged to a past second.
    expect(
      buildCues({
        session: started.session,
        steps: longSteps,
        events: [{ type: 'STEP_STARTED', stepIndex: 0, suppressed: true }],
        settings: DEFAULT_SETTINGS,
        nowElapsedMs: 22_000,
      }),
    ).toEqual([]);

    // Jumping to the next step restarts its full duration, so no catch-up warn.
    const jumped = { ...started.session, currentStepIndex: 1, phaseStartedElapsedMs: 25_000 };
    const jumpCues = buildCues({
      session: jumped,
      steps: longSteps,
      events: [{ type: 'STEP_STARTED', stepIndex: 1, suppressed: false }],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 25_000,
    });
    expect(jumpCues.some((cue) => cue.key.startsWith('warn:'))).toBe(false);
  });

  it('speaks the English ten-second warning with the same clip', () => {
    const settings = normalizeSettings({ app_language: 'en' });
    expect(warnAt(20_000, startLong().session, settings)[0]).toMatchObject({
      text: 'Ten seconds left',
      clipKeys: ['ten'],
    });
  });

  it('announces completion', () => {
    const started = startRunner({ sessionId: 's1', routineId: 'r1', routineName: '流程', steps, nowElapsedMs: 0, wallMs: 0, bootCount: 1 });
    const cues = buildCues({
      session: started.session,
      steps,
      events: [{ type: 'COMPLETED' }],
      settings: DEFAULT_SETTINGS,
      nowElapsedMs: 0,
    });
    expect(cues).toEqual([{ key: 'complete:s1', text: '流程完成', interrupt: true }]);
  });

  it('stays silent in the final seconds even with a countdown window setting', () => {
    // The numeric window setting no longer adds spoken numbers; only 10s speaks.
    const settings = normalizeSettings({ countdownWarningSec: 5 });
    expect(warnAt(29_000, startLong().session, settings)).toEqual([]);
  });
});
