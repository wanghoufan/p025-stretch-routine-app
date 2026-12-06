import type { RoutineStep } from '../../domain/routine/RoutineStep';
import type { RoutineStepDraft } from '../../domain/routine/RoutineStep';
import { createSequentialIdGenerator } from '../../shared/utils/id';
import type { TtsSpeaker } from '../../services/tts/ttsService';
import type { AmbientPlayer } from '../../services/audio/ambientAudioService';
import type { AmbientSoundOption } from '../../features/settings/ambientSound';
import type { MusicPlayerPort } from '../../services/music/musicPlayer';
import type { MusicLibraryRepository } from '../../services/music/musicLibraryRepository';
import type { MusicTrack } from '../../services/music/musicTrack';

/** Build ordered routine steps from a compact table. */
export function makeSteps(
  table: readonly (readonly [name: string, durationSec: number, transitionSec?: number])[],
): RoutineStep[] {
  return table.map((row, index) => ({
    id: `step-${index + 1}`,
    routineId: 'routine-1',
    orderIndex: index,
    displayName: row[0],
    speakText: row[0],
    durationSec: row[1],
    transitionSec: row[2] ?? 0,
    side: 'none' as const,
  }));
}

export function makeStepDrafts(
  table: readonly (readonly [name: string, durationSec: number, transitionSec?: number])[],
): RoutineStepDraft[] {
  const nextId = createSequentialIdGenerator('step');
  return table.map((row) => ({
    id: nextId('step'),
    displayName: row[0],
    speakText: row[0],
    durationSec: row[1],
    transitionSec: row[2] ?? 0,
    side: 'none' as const,
  }));
}

export interface RecordingSpeaker extends TtsSpeaker {
  spoken: string[];
  stopCount: number;
}

/**
 * Speech double. `autoFinish` (default) resolves each utterance immediately,
 * which keeps tests deterministic; set it false to inspect queueing behaviour.
 */
export function createTestSpeaker(options: { autoFinish?: boolean } = {}): RecordingSpeaker {
  const autoFinish = options.autoFinish ?? true;
  const speaker: RecordingSpeaker = {
    spoken: [],
    stopCount: 0,
    speak(text, speechOptions) {
      speaker.spoken.push(text);
      if (autoFinish) {
        speechOptions.onDone?.();
      }
    },
    stop() {
      speaker.stopCount += 1;
    },
  };
  return speaker;
}

export interface RecordingAmbientPlayer extends AmbientPlayer {
  /** Every `play` call, in order, with the volume it was given. */
  played: { option: AmbientSoundOption; volume: number }[];
  stopCount: number;
  disposed: boolean;
}

/** Ambient loop double: records calls, creates no player, touches no native audio. */
export function createTestAmbientPlayer(): RecordingAmbientPlayer {
  const player: RecordingAmbientPlayer = {
    played: [],
    stopCount: 0,
    disposed: false,
    play(option, options) {
      player.played.push({ option, volume: options.volume });
    },
    stop() {
      player.stopCount += 1;
    },
    dispose() {
      player.disposed = true;
    },
  };
  return player;
}

export interface RecordingMusicPlayer extends MusicPlayerPort {
  /** Every playlist load, in order, with the volume handed to the player. */
  plays: { trackId: string; volume: number }[];
  volumes: number[];
  resumes: number;
  pauses: number;
  nexts: number;
  previouses: number;
  disposed: boolean;
  /** Index the native queue currently sits on. */
  currentIndex(): number;
  /** Simulate the current song reaching its natural end (native advance). */
  finishCurrent(): void;
  /** Simulate a load/playback failure for the current song. */
  failCurrent(error?: unknown): void;
}

/** Music double: records calls, creates no player, touches no native audio. */
export function createTestMusicPlayer(): RecordingMusicPlayer {
  let handlers: { onTrackChanged: (index: number) => void; onError: (error: unknown) => void } | null =
    null;
  let tracks: readonly MusicTrack[] = [];
  let index = 0;

  function move(delta: number): void {
    if (tracks.length === 0) {
      return;
    }
    index = (index + delta + tracks.length) % tracks.length;
    handlers?.onTrackChanged(index);
  }

  const player: RecordingMusicPlayer = {
    plays: [],
    volumes: [],
    resumes: 0,
    pauses: 0,
    nexts: 0,
    previouses: 0,
    disposed: false,
    currentIndex() {
      return index;
    },
    load(playlist, startIndex, options) {
      tracks = playlist;
      index = startIndex;
      player.plays.push({ trackId: playlist[startIndex].id, volume: options.volume });
      player.volumes.push(options.volume);
      handlers = { onTrackChanged: options.onTrackChanged, onError: options.onError };
    },
    resume() {
      player.resumes += 1;
    },
    pause() {
      player.pauses += 1;
    },
    next() {
      player.nexts += 1;
      move(1);
    },
    previous() {
      player.previouses += 1;
      move(-1);
    },
    setVolume(volume) {
      player.volumes.push(volume);
    },
    dispose() {
      player.disposed = true;
    },
    finishCurrent() {
      move(1);
    },
    failCurrent(error = new Error('test music failure')) {
      handlers?.onError(error);
    },
  };
  return player;
}

export interface TestMusicRepository extends MusicLibraryRepository {
  imported: MusicTrack[];
}

/** In-memory music library double: no file system, no DocumentPicker. */
export function createTestMusicRepository(initial: MusicTrack[] = []): TestMusicRepository {
  let tracks = [...initial];
  return {
    get imported() {
      return tracks;
    },
    async loadImported() {
      return [...tracks];
    },
    async importFiles(candidates) {
      const base = tracks.length;
      const added = candidates.map((candidate, index) => {
        const track: MusicTrack = {
          id: `imported-${base + index + 1}`,
          title: candidate.name.replace(/\.mp3$/i, ''),
          artist: '',
          source: 'imported',
          uri: `file:///test/${candidate.name}`,
        };
        return track;
      });
      tracks = [...tracks, ...added];
      return { added, failed: [] };
    },
    async remove(track) {
      tracks = tracks.filter((item) => item.id !== track.id);
    },
  };
}
