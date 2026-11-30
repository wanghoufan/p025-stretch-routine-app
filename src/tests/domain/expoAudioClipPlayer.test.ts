/**
 * Regression cover for the release-build failure logged on device:
 *
 *   [audio-cue] clip playback failed for voice=aria key=first: Cannot assign to
 *   property 'playbackRate' which has only a getter; falling back to expo-speech
 *
 * `expo-audio` registers `playbackRate` as a getter-only SharedObject property,
 * so any direct assignment throws and used to abort the whole clip — every
 * offline cue then fell through to the system TTS voice.
 *
 * The fake player below reproduces that shape exactly (getter, no setter), so
 * these tests fail if the adapter ever writes `player.playbackRate = …` again.
 */

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(),
  setAudioModeAsync: jest.fn(),
}));

interface FakeStatus {
  didJustFinish?: boolean;
  playing?: boolean;
  playbackState?: string;
}

interface FakePlayerOptions {
  /** Omit `setPlaybackRate` entirely (older/unknown player implementation). */
  withoutSetPlaybackRate?: boolean;
  throwOnSetPlaybackRate?: boolean;
  throwOnPitch?: boolean;
  throwOnVolume?: boolean;
  throwOnReplace?: boolean;
}

interface FakeAudioPlayer {
  player: Record<string, unknown>;
  calls: {
    replaced: unknown[];
    play: number;
    pause: number;
    rates: number[];
    pitch: boolean[];
    volume: number[];
  };
  emit(status: FakeStatus): void;
  hasListener(): boolean;
}

function createFakeAudioPlayer(options: FakePlayerOptions = {}): FakeAudioPlayer {
  const calls: FakeAudioPlayer['calls'] = {
    replaced: [],
    play: 0,
    pause: 0,
    rates: [],
    pitch: [],
    volume: [],
  };
  let listener: ((status: FakeStatus) => void) | null = null;

  const player: Record<string, unknown> = {
    replace(source: unknown) {
      if (options.throwOnReplace) {
        throw new Error('replace failed');
      }
      calls.replaced.push(source);
    },
    play() {
      calls.play += 1;
    },
    pause() {
      calls.pause += 1;
    },
    remove() {
      listener = null;
    },
    addListener(_event: string, callback: (status: FakeStatus) => void) {
      listener = callback;
      return {
        remove() {
          listener = null;
        },
      };
    },
  };

  // Mirrors `Property("playbackRate") { … }` with no `.set` block on Android:
  // any assignment raises the exact error seen in the device log.
  Object.defineProperty(player, 'playbackRate', {
    get: () => 1,
    set: () => {
      throw new TypeError("Cannot assign to property 'playbackRate' which has only a getter");
    },
    enumerable: true,
    configurable: true,
  });

  if (!options.withoutSetPlaybackRate) {
    player.setPlaybackRate = (rate: number) => {
      if (options.throwOnSetPlaybackRate) {
        throw new Error('setPlaybackRate not supported');
      }
      calls.rates.push(rate);
    };
  }

  Object.defineProperty(player, 'shouldCorrectPitch', {
    get: () => true,
    set: (value: boolean) => {
      if (options.throwOnPitch) {
        throw new Error('shouldCorrectPitch is read-only');
      }
      calls.pitch.push(value);
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(player, 'volume', {
    get: () => 1,
    set: (value: number) => {
      if (options.throwOnVolume) {
        throw new Error('volume is read-only');
      }
      calls.volume.push(value);
    },
    enumerable: true,
    configurable: true,
  });

  return {
    player,
    calls,
    emit(status: FakeStatus) {
      listener?.(status);
    },
    hasListener: () => listener !== null,
  };
}

interface PlayCallbacks {
  done: number;
  errors: unknown[];
}

describe('expo audio clip player speed handling', () => {
  let fake: FakeAudioPlayer;
  let lastClipPlayer: import('../../services/audio/clipPlayer').ClipPlayer;
  let createExpoAudioClipPlayer: typeof import('../../services/audio/expoAudioClipPlayer').createExpoAudioClipPlayer;

  function loadAdapter(playerOptions: FakePlayerOptions = {}): void {
    fake = createFakeAudioPlayer(playerOptions);
    const Audio = require('expo-audio') as {
      createAudioPlayer: jest.Mock;
      setAudioModeAsync: jest.Mock;
    };
    Audio.createAudioPlayer.mockImplementation(() => fake.player);
    Audio.setAudioModeAsync.mockResolvedValue(undefined);
    ({ createExpoAudioClipPlayer } =
      require('../../services/audio/expoAudioClipPlayer') as typeof import('../../services/audio/expoAudioClipPlayer'));
  }

  function playRate(rate: number): PlayCallbacks {
    const callbacks: PlayCallbacks = { done: 0, errors: [] };
    lastClipPlayer = createExpoAudioClipPlayer();
    lastClipPlayer.play(1, {
      rate,
      onDone: () => {
        callbacks.done += 1;
      },
      onError: (error) => {
        callbacks.errors.push(error);
      },
    });
    return callbacks;
  }

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();
    // Default fake: `setPlaybackRate` present, nothing throws.
    loadAdapter();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('plays the clip even though playbackRate is a getter-only property', () => {
    // Guard the fixture itself: assignment must throw like the native object.
    expect(() => {
      fake.player.playbackRate = 1.2;
    }).toThrow();

    const setRate = fake.player.setPlaybackRate;
    fake.player.setPlaybackRate = undefined;
    try {
      const callbacks = playRate(1.2);
      expect(fake.calls.play).toBe(1);
      expect(callbacks.errors).toEqual([]);
    } finally {
      fake.player.setPlaybackRate = setRate;
    }
  });

  it('routes the speed through setPlaybackRate with the clamped value', () => {
    const callbacks = playRate(2);

    expect(fake.calls.rates).toEqual([1.3]);
    expect(fake.calls.play).toBe(1);
    expect(callbacks.errors).toEqual([]);
  });

  it('clamps a slow rate and ignores a non-finite one', () => {
    playRate(0.2);
    playRate(Number.NaN);

    expect(fake.calls.rates).toEqual([0.7, 1]);
  });

  it('keeps the default rate when setPlaybackRate is missing', () => {
    loadAdapter({ withoutSetPlaybackRate: true });

    expect('setPlaybackRate' in fake.player).toBe(false);

    const callbacks = playRate(1.2);

    expect(fake.calls.play).toBe(1);
    expect(callbacks.errors).toEqual([]);
  });

  it('still plays when setPlaybackRate throws', () => {
    loadAdapter({ throwOnSetPlaybackRate: true });

    const callbacks = playRate(1.2);

    expect(fake.calls.play).toBe(1);
    expect(callbacks.errors).toEqual([]);
  });

  it('still plays when the pitch and volume setters throw', () => {
    loadAdapter({ throwOnPitch: true, throwOnVolume: true });

    const callbacks = playRate(1);

    expect(fake.calls.play).toBe(1);
    expect(callbacks.errors).toEqual([]);
  });

  it('applies pitch correction and full volume when the setters work', () => {
    playRate(1);

    expect(fake.calls.pitch).toEqual([true]);
    expect(fake.calls.volume).toEqual([1]);
  });

  it('reports a real playback failure so the caller can fall back to speech', () => {
    loadAdapter({ throwOnReplace: true });

    const callbacks = playRate(1);

    expect(fake.calls.play).toBe(0);
    expect(callbacks.errors).toHaveLength(1);
    expect((callbacks.errors[0] as Error).message).toBe('replace failed');
  });

  it('finishes once on natural end and clears the watchdog', () => {
    const callbacks = playRate(1);

    fake.emit({ playing: true });
    fake.emit({ didJustFinish: true });
    jest.advanceTimersByTime(10_000);

    expect(callbacks.done).toBe(1);
    expect(callbacks.errors).toEqual([]);
  });

  it('reports a load that never starts so the caller can fall back', () => {
    const callbacks = playRate(1);

    jest.advanceTimersByTime(8_000);

    expect(callbacks.errors).toHaveLength(1);
    expect((callbacks.errors[0] as Error).message).toBe('clip did not start playing');
  });

  it('surfaces a native playback error and releases the listener on dispose', () => {
    const callbacks = playRate(1);

    fake.emit({ playbackState: 'error' });
    expect(callbacks.errors).toHaveLength(1);
    expect(callbacks.done).toBe(0);

    expect(typeof lastClipPlayer.dispose).toBe('function');
    lastClipPlayer.dispose?.();
    expect(fake.hasListener()).toBe(false);
  });
});
