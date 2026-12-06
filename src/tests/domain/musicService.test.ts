import { MusicService } from '../../services/music/musicService';
import type { MusicTrack } from '../../services/music/musicTrack';
import { parseTrackFileName, trackDisplayName } from '../../services/music/musicTrack';
import { createTestMusicPlayer } from '../support/fixtures';

function track(id: string): MusicTrack {
  return { id, title: id.toUpperCase(), artist: '某某', source: 'builtin', assetId: 1 };
}

const PLAYLIST = [track('a'), track('b'), track('c')];

function createService(
  overrides: {
    playlist?: readonly MusicTrack[];
    volume?: number;
    enabled?: boolean;
    onTrackChanged?: (song: MusicTrack) => void;
  } = {},
) {
  const player = createTestMusicPlayer();
  const service = new MusicService({
    player,
    getPlaylist: () => overrides.playlist ?? PLAYLIST,
    getVolume: () => overrides.volume ?? 0.6,
    isEnabled: () => overrides.enabled ?? true,
    onTrackChanged: overrides.onTrackChanged,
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

  it('loops through the playlist in list order (native queue advances)', () => {
    const { player, service } = createService();
    const seen: string[] = [];

    service.sync('RUNNING_STEP');
    service.subscribe(() => {
      seen.push(service.getCurrentTrack()?.id ?? '');
    });
    player.finishCurrent();
    player.finishCurrent();
    player.finishCurrent();

    expect(seen).toEqual(['b', 'c', 'a']);
    expect(service.getCurrentTrack()?.id).toBe('a');
    expect(service.getCurrentIndex()).toBe(0);
    // Auto-advance is native: no extra load/restart calls.
    expect(player.plays).toHaveLength(1);
  });

  it('skips to next / previous song on demand and wraps around', () => {
    const { player, service } = createService();

    service.sync('RUNNING_STEP');
    service.next();
    expect(service.getCurrentTrack()?.id).toBe('b');
    service.next();
    expect(service.getCurrentTrack()?.id).toBe('c');
    service.next();
    expect(service.getCurrentTrack()?.id).toBe('a');
    service.previous();
    expect(service.getCurrentTrack()?.id).toBe('c');
    expect(player.nexts).toBe(3);
    expect(player.previouses).toBe(1);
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

  it('loads the queue silently when the runner is already paused', () => {
    const { player, service } = createService();

    service.sync('PAUSED_STEP');

    expect(player.plays).toEqual([{ trackId: 'a', volume: 0.6 }]);
    expect(service.getCurrentTrack()?.id).toBe('a');
    expect(service.isPlaying()).toBe(false);
    // A paused screen can still switch songs.
    service.next();
    expect(service.getCurrentTrack()?.id).toBe('b');
  });

  it('remembers the song across a finished session and restarts it next time', () => {    const { player, service } = createService();

    service.sync('RUNNING_STEP');
    player.finishCurrent(); // now on 'b'
    service.sync('COMPLETED');
    expect(player.pauses).toBe(1);
    // Stop must not reset the position.
    expect(service.getCurrentTrack()?.id).toBe('b');

    service.sync('RUNNING_STEP');
    expect(player.plays.map((entry) => entry.trackId)).toEqual(['a', 'b']);
    expect(service.getCurrentTrack()?.id).toBe('b');
  });

  it('restores the remembered song by id after an app restart', () => {
    const { player, service } = createService();

    service.restore('c');
    expect(service.getCurrentTrack()?.id).toBe('c');

    service.sync('RUNNING_STEP');
    expect(player.plays.map((entry) => entry.trackId)).toEqual(['c']);
  });

  it('reports real position changes so the app can persist them', () => {
    const reported: string[] = [];
    const { player, service } = createService({
      onTrackChanged: (song) => reported.push(song.id),
    });

    // The first start only positions the queue (恢复到记住的那首): it must not
    // be reported, or a launch would overwrite the remembered song with "第 1 首".
    service.sync('RUNNING_STEP');
    expect(reported).toEqual([]);

    player.finishCurrent();
    service.next();

    expect(reported).toEqual(['b', 'c']);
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

    expect(player.nexts).toBe(1);
    expect(service.getCurrentTrack()?.id).toBe('b');
    expect(service.getLastError()).toContain('test music failure');
  });

  it('stops after every song fails instead of looping forever', () => {
    const { player, service } = createService();

    service.sync('RUNNING_STEP');
    player.failCurrent();
    player.failCurrent();
    player.failCurrent();

    expect(service.isPlaying()).toBe(false);
  });

  it('keeps the position when the playing song is removed from the playlist', () => {
    let playlist: readonly MusicTrack[] = PLAYLIST;
    const player = createTestMusicPlayer();
    const service = new MusicService({
      player,
      getPlaylist: () => playlist,
      getVolume: () => 0.5,
      isEnabled: () => true,
    });

    service.sync('RUNNING_STEP');
    player.finishCurrent(); // 'b'
    playlist = [track('b'), track('c')];
    service.sync('RUNNING_STEP');

    expect(service.getCurrentTrack()?.id).toBe('b');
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
