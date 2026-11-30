import { MusicService } from '../../services/music/musicService';
import type { MusicTrack } from '../../services/music/musicTrack';
import { parseTrackFileName, trackDisplayName } from '../../services/music/musicTrack';
import { createTestMusicPlayer } from '../support/fixtures';

function track(id: string): MusicTrack {
  return { id, title: id.toUpperCase(), artist: '某某', source: 'builtin', assetId: 1 };
}

const PLAYLIST = [track('a'), track('b'), track('c')];

function createService(overrides: {
  playlist?: readonly MusicTrack[];
  volume?: number;
  enabled?: boolean;
} = {}) {
  const player = createTestMusicPlayer();
  const service = new MusicService({
    player,
    getPlaylist: () => overrides.playlist ?? PLAYLIST,
    getVolume: () => overrides.volume ?? 0.6,
    isEnabled: () => overrides.enabled ?? true,
  });
  return { player, service };
}

describe('MusicService 背景音乐', () => {
  it('starts the first song when the runner starts and does not restart it', () => {
    const { player, service } = createService();

    service.sync('RUNNING_STEP');
    service.sync('RUNNING_STEP');
    service.sync('RUNNING_TRANSITION');

    expect(player.plays).toEqual([{ trackId: 'a', volume: 0.6 }]);
    expect(service.getCurrentTrack()?.id).toBe('a');
  });

  it('loops through the playlist in list order', () => {
    const { player, service } = createService();

    service.sync('RUNNING_STEP');
    player.finishCurrent();
    player.finishCurrent();
    player.finishCurrent();

    expect(player.plays.map((entry) => entry.trackId)).toEqual(['a', 'b', 'c', 'a']);
  });

  it('pauses on pause and resumes the same song without restarting it', () => {
    const { player, service } = createService();

    service.sync('RUNNING_STEP');
    service.sync('PAUSED_STEP');
    expect(player.pauses).toBe(1);
    expect(player.plays).toHaveLength(1);

    service.sync('PAUSED_TRANSITION');
    expect(player.pauses).toBe(1);

    service.sync('RUNNING_STEP');
    expect(player.resumes).toBe(1);
    expect(player.plays).toHaveLength(1);
  });

  it('stops on completion / stop and starts over with the first song next time', () => {
    const { player, service } = createService();

    service.sync('RUNNING_STEP');
    player.finishCurrent();
    expect(player.plays.map((entry) => entry.trackId)).toEqual(['a', 'b']);

    service.sync('COMPLETED');
    expect(player.pauses).toBe(1);

    service.sync('RUNNING_STEP');
    expect(player.plays.map((entry) => entry.trackId)).toEqual(['a', 'b', 'a']);
  });

  it('plays nothing while the switch is off', () => {
    const { player, service } = createService({ enabled: false });

    service.sync('RUNNING_STEP');

    expect(player.plays).toEqual([]);
    expect(service.getCurrentTrack()).toBeNull();
  });

  it('ducks while a voice cue speaks and restores the user volume after', () => {
    const { player, service } = createService({ volume: 0.8 });

    service.sync('RUNNING_STEP');
    expect(player.volumes).toEqual([0.8]);

    service.setDucked(true);
    expect(player.volumes.at(-1)).toBeCloseTo(0.2);

    service.setDucked(false);
    expect(player.volumes.at(-1)).toBeCloseTo(0.8);
  });

  it('skips a broken song so one file cannot silence the playlist', () => {
    const { player, service } = createService();

    service.sync('RUNNING_STEP');
    player.failCurrent();

    expect(player.plays.map((entry) => entry.trackId)).toEqual(['a', 'b']);
    expect(service.getLastError()).toContain('test music failure');
  });

  it('stops after every song fails instead of looping forever', () => {
    const { player, service } = createService();

    service.sync('RUNNING_STEP');
    player.failCurrent();
    player.failCurrent();
    player.failCurrent();

    expect(player.plays).toHaveLength(3);
    expect(service.isPlaying()).toBe(false);
  });

  it('restarts when the playing song is removed from the playlist', () => {
    let playlist: readonly MusicTrack[] = PLAYLIST;
    const player = createTestMusicPlayer();
    const service = new MusicService({
      player,
      getPlaylist: () => playlist,
      getVolume: () => 0.5,
      isEnabled: () => true,
    });

    service.sync('RUNNING_STEP');
    playlist = [track('b'), track('c')];
    service.sync('RUNNING_STEP');

    expect(player.plays.map((entry) => entry.trackId)).toEqual(['a', 'b']);
  });
});

describe('musicTrack', () => {
  it('splits "歌曲 - 歌手" on the last dash', () => {
    expect(parseTrackFileName('BBoom BBoom -Japanese ver. - MOMOLAND.mp3')).toEqual({
      title: 'BBoom BBoom -Japanese ver.',
      artist: 'MOMOLAND',
    });
    expect(parseTrackFileName('Time x After Hour - 比利林恩刘.mp3')).toEqual({
      title: 'Time x After Hour',
      artist: '比利林恩刘',
    });
  });

  it('keeps the whole name when there is no artist suffix', () => {
    expect(parseTrackFileName('纯音乐.mp3')).toEqual({ title: '纯音乐', artist: '' });
  });

  it('renders a readable display name', () => {
    expect(trackDisplayName({ id: 'x', title: 'Toxic', artist: 'CALLmeKAT', source: 'builtin' })).toBe(
      'Toxic · CALLmeKAT',
    );
    expect(trackDisplayName({ id: 'x', title: 'Toxic', artist: '', source: 'builtin' })).toBe('Toxic');
  });
});
