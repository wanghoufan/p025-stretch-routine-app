import { generateId } from '../../shared/utils/id';
import { parseTrackFileName, type MusicTrack } from './musicTrack';

/**
 * Imported-music storage.
 *
 * Built-in songs ship inside the APK; anything the user imports is copied out
 * of the system picker's cache into the app sandbox (`<documents>/music/`), so
 * playback never depends on the original file staying where it was, and no
 * storage permission is needed. A small JSON index remembers the library.
 *
 * Native modules are required lazily: importing this file must stay harmless in
 * Jest / Node where no native file system exists.
 */
const MUSIC_DIR_NAME = 'music';
const LIBRARY_FILE_NAME = 'library.json';
const LIBRARY_VERSION = 1;

type FileSystemModule = typeof import('expo-file-system');

function fileSystem(): FileSystemModule {
  return require('expo-file-system') as FileSystemModule;
}

interface StoredTrack {
  id: string;
  title: string;
  artist: string;
  fileName: string;
  addedAt: string;
}

interface StoredLibrary {
  version: number;
  tracks: StoredTrack[];
}

export interface ImportCandidate {
  uri: string;
  name: string;
}

export interface ImportOutcome {
  added: MusicTrack[];
  failed: { name: string; reason: string }[];
}

export interface MusicLibraryRepository {
  loadImported(): Promise<MusicTrack[]>;
  importFiles(candidates: readonly ImportCandidate[]): Promise<ImportOutcome>;
  remove(track: MusicTrack): Promise<void>;
}

/** Keep the original name readable but strip path separators. */
export function sanitizeMusicFileName(name: string, fallback = 'music.mp3'): string {
  const base = name.split(/[\\/]/).pop()?.trim() ?? '';
  const cleaned = base.replace(/[\u0000-\u001f<>:"|?*]/g, '_');
  return cleaned.length > 0 ? cleaned : fallback;
}

function musicDirectory(): import('expo-file-system').Directory {
  const { Directory, Paths } = fileSystem();
  const directory = new Directory(Paths.document, MUSIC_DIR_NAME);
  if (!directory.exists) {
    directory.create({ idempotent: true, intermediates: true });
  }
  return directory;
}

function libraryFile(): import('expo-file-system').File {
  const { File } = fileSystem();
  return new File(musicDirectory(), LIBRARY_FILE_NAME);
}

function toTrack(directoryUri: string, stored: StoredTrack): MusicTrack {
  return {
    id: stored.id,
    title: stored.title,
    artist: stored.artist,
    source: 'imported',
    uri: `${directoryUri}/${stored.fileName}`,
  };
}

function toStored(track: MusicTrack, fileName: string): StoredTrack {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    fileName,
    addedAt: new Date().toISOString(),
  };
}

async function readLibrary(): Promise<StoredLibrary> {
  const file = libraryFile();
  if (!file.exists) {
    return { version: LIBRARY_VERSION, tracks: [] };
  }
  try {
    const parsed = JSON.parse(await file.text()) as Partial<StoredLibrary>;
    const tracks = Array.isArray(parsed.tracks) ? parsed.tracks : [];
    return { version: LIBRARY_VERSION, tracks: tracks.filter((track) => Boolean(track?.fileName)) };
  } catch {
    // A corrupt index must not take the library (or the app) down.
    return { version: LIBRARY_VERSION, tracks: [] };
  }
}

async function writeLibrary(library: StoredLibrary): Promise<void> {
  const file = libraryFile();
  if (!file.exists) {
    file.create({ intermediates: true });
  }
  file.write(JSON.stringify(library, null, 2));
}

export function createMusicLibraryRepository(): MusicLibraryRepository {
  return {
    async loadImported(): Promise<MusicTrack[]> {
      const { File, Paths } = fileSystem();
      const directory = musicDirectory();
      const library = await readLibrary();
      const tracks: MusicTrack[] = [];
      for (const stored of library.tracks) {
        const track = toTrack(directory.uri.replace(/\/$/, ''), stored);
        // Drop entries whose file was removed outside the app.
        if (new File(Paths.document, MUSIC_DIR_NAME, stored.fileName).exists) {
          tracks.push(track);
        }
      }
      return tracks;
    },

    async importFiles(candidates): Promise<ImportOutcome> {
      const { File } = fileSystem();
      const directory = musicDirectory();
      const library = await readLibrary();
      const added: MusicTrack[] = [];
      const failed: { name: string; reason: string }[] = [];

      for (const candidate of candidates) {
        const safeName = sanitizeMusicFileName(candidate.name);
        try {
          // Timestamp prefix keeps two identically named picks apart without
          // losing the original name that the title/artist parser reads.
          const storedName = `${Date.now()}-${added.length}-${safeName}`;
          const destination = new File(directory, storedName);
          await new File(candidate.uri).copy(destination);

          const { title, artist } = parseTrackFileName(safeName);
          const track: MusicTrack = {
            id: generateId('music'),
            title,
            artist,
            source: 'imported',
            uri: destination.uri,
          };
          library.tracks.push(toStored(track, storedName));
          added.push(track);
        } catch (error) {
          failed.push({
            name: candidate.name,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      }

      if (added.length > 0) {
        await writeLibrary(library);
      }
      return { added, failed };
    },

    async remove(track: MusicTrack): Promise<void> {
      const { File } = fileSystem();
      const library = await readLibrary();
      const remaining = library.tracks.filter((stored) => stored.id !== track.id);
      const removed = library.tracks.find((stored) => stored.id === track.id);
      await writeLibrary({ version: LIBRARY_VERSION, tracks: remaining });
      if (removed) {
        try {
          const file = new File(musicDirectory(), removed.fileName);
          if (file.exists) {
            file.delete();
          }
        } catch {
          // The index is already updated; an orphan file is harmless.
        }
      }
    },
  };
}
