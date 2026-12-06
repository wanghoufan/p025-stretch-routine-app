import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createExpoAudioMusicPlayer } from '../../services/music/expoAudioMusicPlayer';
import {
  createMusicLibraryRepository,
  type MusicLibraryRepository,
} from '../../services/music/musicLibraryRepository';
import type { MusicPlayerPort } from '../../services/music/musicPlayer';
import { MusicService } from '../../services/music/musicService';
import { BUILTIN_MUSIC_TRACKS } from '../../services/music/builtinTracks';
import type { MusicTrack } from '../../services/music/musicTrack';
import { useSettings } from './SettingsContext';
import { useSpeech } from './SpeechContext';

/**
 * App-wide background music (2026-11-30).
 *
 * One player + one service instance live for the whole app, so a running
 * routine keeps its song while screens change. The playlist is built-in songs
 * first, then anything the user imported; the runner drives `service.sync`.
 */
export interface MusicImportSummary {
  added: number;
  failed: number;
  canceled: boolean;
}

export interface MusicContextValue {
  builtinTracks: readonly MusicTrack[];
  importedTracks: readonly MusicTrack[];
  playlist: readonly MusicTrack[];
  /** Runner-facing controller (state-driven playback + ducking). */
  service: MusicService;
  loading: boolean;
  busy: boolean;
  error: string | null;
  dismissError: () => void;
  /** Opens the system picker and copies the chosen files into the app. */
  importTracks: () => Promise<MusicImportSummary>;
  removeTrack: (track: MusicTrack) => Promise<void>;
}

const MusicContext = createContext<MusicContextValue | null>(null);

export function MusicProvider({
  children,
  player,
  repository,
}: {
  children: ReactNode;
  /** Injectable so tests never touch native audio. */
  player?: MusicPlayerPort;
  repository?: MusicLibraryRepository;
}) {
  const { settings, loading: settingsLoading, update } = useSettings();
  const { tts } = useSpeech();
  const [imported, setImported] = useState<readonly MusicTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Persisting from inside the service must not capture a stale `update`.
  const updateRef = useRef(update);
  updateRef.current = update;

  const playlistRef = useRef<readonly MusicTrack[]>(BUILTIN_MUSIC_TRACKS);
  const playlist = useMemo<readonly MusicTrack[]>(
    () => [...BUILTIN_MUSIC_TRACKS, ...imported],
    [imported],
  );
  playlistRef.current = playlist;

  const repositoryRef = useRef<MusicLibraryRepository | null>(repository ?? null);
  if (!repositoryRef.current) {
    repositoryRef.current = createMusicLibraryRepository();
  }

  const service = useMemo(
    () =>
      new MusicService({
        player: player ?? createExpoAudioMusicPlayer(),
        getPlaylist: () => playlistRef.current,
        getVolume: () => settingsRef.current.musicVolume,
        isEnabled: () => settingsRef.current.musicEnabled,
        onError: (failure) => {
          setError(failure instanceof Error ? failure.message : String(failure));
        },
        // Global music memory: remember the song the user is on, so the next
        // training (or the next app launch) resumes it from its beginning.
        onTrackChanged: (track) => {
          if (settingsRef.current.musicLastTrackId === track.id) {
            return;
          }
          void updateRef.current({ musicLastTrackId: track.id });
        },
      }),
    [player],
  );

  // Put the remembered song back once both the library and the settings are
  // loaded. The service ignores this while something is already playing.
  useEffect(() => {
    if (loading || settingsLoading) {
      return;
    }
    service.restore(settings.musicLastTrackId);
  }, [loading, settingsLoading, settings.musicLastTrackId, service]);

  // Duck the music while the voice channel is talking, restore right after.
  useEffect(() => tts.subscribeSpeaking((speaking) => service.setDucked(speaking)), [tts, service]);

  useEffect(() => {
    let cancelled = false;
    (repositoryRef.current?.loadImported() ?? Promise.resolve([]))
      .then((tracks) => {
        if (!cancelled) {
          setImported(tracks);
        }
      })
      .catch(() => {
        // An unreadable library must not block the app; it simply starts empty.
        if (!cancelled) {
          setImported([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => service.dispose();
  }, [service]);

  const importTracks = useCallback(async (): Promise<MusicImportSummary> => {
    setBusy(true);
    setError(null);
    try {
      const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
      const picked = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (picked.canceled) {
        return { added: 0, failed: 0, canceled: true };
      }
      const outcome = await repositoryRef.current!.importFiles(
        picked.assets.map((asset) => ({ uri: asset.uri, name: asset.name })),
      );
      setImported((current) => [...current, ...outcome.added]);
      if (outcome.failed.length > 0) {
        setError(outcome.failed.map((failure) => failure.name).join('、'));
      }
      return { added: outcome.added.length, failed: outcome.failed.length, canceled: false };
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return { added: 0, failed: 0, canceled: false };
    } finally {
      setBusy(false);
    }
  }, []);

  const removeTrack = useCallback(async (track: MusicTrack) => {
    setBusy(true);
    setError(null);
    try {
      await repositoryRef.current!.remove(track);
      setImported((current) => current.filter((item) => item.id !== track.id));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }, []);

  const value = useMemo<MusicContextValue>(
    () => ({
      builtinTracks: BUILTIN_MUSIC_TRACKS,
      importedTracks: imported,
      playlist,
      service,
      loading,
      busy,
      error,
      dismissError: () => setError(null),
      importTracks,
      removeTrack,
    }),
    [imported, playlist, service, loading, busy, error, importTracks, removeTrack],
  );

  return <MusicContext.Provider value={value}>{children}</MusicContext.Provider>;
}

export function useMusic(): MusicContextValue {
  const value = useContext(MusicContext);
  if (!value) {
    throw new Error('useMusic 必须在 MusicProvider 内使用');
  }
  return value;
}
