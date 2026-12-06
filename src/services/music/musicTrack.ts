/**
 * Background music track model.
 *
 * Two sources share one playlist shape:
 * - `builtin`  — mp3 shipped inside the APK under `assets/music/`, played via
 *   `asset:///music/<file>` (works offline, no network needed);
 * - `imported` — a file the user picked, copied into the app sandbox (file uri).
 *
 * Imported tracks live in the app's own storage, so they survive an app update
 * without asking for storage permission again.
 */
export type MusicTrackSource = 'builtin' | 'imported';

export interface MusicTrack {
  id: string;
  title: string;
  /** Empty string when the file name carries no " - 歌手" suffix. */
  artist: string;
  source: MusicTrackSource;
  /** Legacy Metro asset id; built-in tracks now use `uri` instead. */
  assetId?: number;
  /** `asset:///music/…` for built-in tracks, `file://` for imported tracks. */
  uri?: string;
}

/** Shown when a file name has no usable title. */
export const FALLBACK_TRACK_TITLE = '未命名音乐';

export function isPlayableTrack(track: MusicTrack): boolean {
  return Boolean(track.uri) || typeof track.assetId === 'number';
}

/** "歌曲 - 歌手" → title/artist. The last " - " wins. */
export function parseTrackFileName(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[a-z0-9]+$/i, '').trim();
  const index = base.lastIndexOf(' - ');
  if (index === -1) {
    return { title: base || FALLBACK_TRACK_TITLE, artist: '' };
  }
  const title = base.slice(0, index).trim();
  const artist = base.slice(index + 3).trim();
  return { title: title || FALLBACK_TRACK_TITLE, artist };
}

export function trackDisplayName(track: MusicTrack): string {
  return track.artist ? `${track.title} · ${track.artist}` : track.title;
}
