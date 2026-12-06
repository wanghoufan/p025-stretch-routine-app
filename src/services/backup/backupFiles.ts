import { ValidationError } from '../../shared/errors';

/**
 * Backup file storage (2026-12-03).
 *
 * Two destinations are written on every export:
 *  1. the app's private documents folder — always readable by the restore flow;
 *  2. the app's own external `Android/data/<pkg>/files/backups` folder — the
 *     only copy a desktop `adb pull` can reach on a release (non-debuggable)
 *     build, which is what makes phone-to-phone migration possible without
 *     cloud sync.
 *
 * Native modules are required lazily so importing this module stays harmless
 * in Jest / Node.
 */
const APP_ID = 'com.stretchroutine.v1';
const DIR_NAME = 'backups';
const EXTERNAL_FILES_ROOT = `file:///storage/emulated/0/Android/data/${APP_ID}/files`;

type FileSystemModule = typeof import('expo-file-system');

function fileSystem(): FileSystemModule {
  return require('expo-file-system') as FileSystemModule;
}

export interface BackupWriteResult {
  name: string;
  internalUri: string;
  externalUri?: string;
}

export interface LocalBackupFile {
  name: string;
  uri: string;
  size: number;
}

/** `stretch-backup-20261203-101530.json` — lexicographic order = chronological. */
export function backupFileName(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `stretch-backup-${stamp}.json`;
}

function ensureDirectory(directory: import('expo-file-system').Directory) {
  if (!directory.exists) {
    directory.create({ intermediates: true, idempotent: true });
  }
  return directory;
}

function internalDirectory(): import('expo-file-system').Directory {
  const { Directory, Paths } = fileSystem();
  return ensureDirectory(new Directory(Paths.document, DIR_NAME));
}

function externalDirectory(): import('expo-file-system').Directory | null {
  try {
    const { Directory } = fileSystem();
    return ensureDirectory(new Directory(EXTERNAL_FILES_ROOT, DIR_NAME));
  } catch {
    // External storage may be unavailable (no media, restricted profile);
    // the private copy still makes the backup restorable on this phone.
    return null;
  }
}

export async function writeBackupFile(content: string, name = backupFileName()): Promise<BackupWriteResult> {
  const { File } = fileSystem();
  const internalFile = new File(internalDirectory(), name);
  internalFile.create({ overwrite: true, intermediates: true });
  internalFile.write(content);

  let externalUri: string | undefined;
  const external = externalDirectory();
  if (external) {
    try {
      const externalFile = new File(external, name);
      externalFile.create({ overwrite: true, intermediates: true });
      externalFile.write(content);
      externalUri = externalFile.uri;
    } catch {
      externalUri = undefined;
    }
  }

  return { name, internalUri: internalFile.uri, externalUri };
}

export async function readBackupFile(uri: string): Promise<string> {
  const { File } = fileSystem();
  try {
    return await new File(uri).text();
  } catch {
    throw new ValidationError('无法读取这个备份文件');
  }
}

/** Newest first; both storage locations are scanned and de-duplicated by name. */
export async function listLocalBackups(limit = 5): Promise<LocalBackupFile[]> {
  const { File } = fileSystem();
  const directories: import('expo-file-system').Directory[] = [];
  try {
    directories.push(internalDirectory());
  } catch {
    // ignore
  }
  const external = externalDirectory();
  if (external) {
    directories.push(external);
  }

  const byName = new Map<string, LocalBackupFile>();
  for (const directory of directories) {
    let records: { isDirectory: boolean; uri: string }[] = [];
    try {
      records = directory.listAsRecords();
    } catch {
      continue;
    }
    for (const record of records) {
      if (record.isDirectory || !record.uri.endsWith('.json')) {
        continue;
      }
      const name = record.uri.split('/').pop() ?? record.uri;
      if (byName.has(name)) {
        continue;
      }
      try {
        byName.set(name, { name, uri: new File(record.uri).uri, size: new File(record.uri).size });
      } catch {
        // A file that vanished between listing and stat is simply skipped.
      }
    }
  }

  return [...byName.values()].sort((a, b) => b.name.localeCompare(a.name)).slice(0, limit);
}

/**
 * Hand the backup to another app (WeChat / mail / cloud drive) so it can leave
 * the phone. Returns false when no share target exists on this device.
 */
export async function shareBackupFile(uri: string, dialogTitle?: string): Promise<boolean> {
  const Sharing = require('expo-sharing') as typeof import('expo-sharing');
  if (!(await Sharing.isAvailableAsync())) {
    return false;
  }
  await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle });
  return true;
}
