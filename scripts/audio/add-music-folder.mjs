#!/usr/bin/env node
/**
 * Add songs to the built-in (offline) music library.
 *
 * Usage:
 *   node scripts/audio/add-music-folder.mjs "<folder with mp3 files>" [--force]
 *
 * What it does:
 *   1. Copies every *.mp3 in the folder into
 *      android/app/src/main/res/raw/music_track_NNN.mp3 (Android resource names
 *      must be lowercase ASCII; the human title lives in catalog.json).
 *      Files exported by 网易云音乐 are named "歌手 - 歌名"; the app shows
 *      "歌名 · 歌手", so title/artist are parsed once and stored in catalog.json.
 *   2. Skips songs whose title+artist already exist (unless --force, which
 *      overwrites the audio and keeps the same entry).
 *   3. Regenerates src/services/music/builtinTracks.ts.
 *
 * The songs live inside the APK as raw resources and are played through
 * `android.resource://…`, so they work offline (airplane mode included).
 * Rebuild the release APK afterwards.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const resDir = resolve(root, 'android/app/src/main/res/raw');
const catalogDir = resolve(root, 'android/app/src/main/assets/music');
const catalogFile = join(catalogDir, 'catalog.json');
const generator = join(here, 'generate-music-registry.mjs');

const sourceArg = process.argv[2];
const force = process.argv.includes('--force');

if (!sourceArg) {
  console.error('用法: node scripts/audio/add-music-folder.mjs "<歌曲文件夹>" [--force]');
  process.exit(1);
}

const sourceDir = resolve(sourceArg);
if (!existsSync(sourceDir) || !statSync(sourceDir).isDirectory()) {
  console.error(`[music] 目录不存在: ${sourceDir}`);
  process.exit(1);
}

mkdirSync(resDir, { recursive: true });
mkdirSync(catalogDir, { recursive: true });

const catalog = existsSync(catalogFile)
  ? JSON.parse(readFileSync(catalogFile, 'utf8'))
  : { version: 1, tracks: [] };
const tracks = Array.isArray(catalog.tracks) ? catalog.tracks : [];

function stripExt(name) {
  return name.replace(/\.mp3$/i, '').trim();
}

/** 「歌手 - 歌名」→ title/artist（取第一个 " - " 切分）。 */
function parseOriginal(name) {
  const base = stripExt(basename(name));
  const index = base.indexOf(' - ');
  if (index <= 0) {
    return { title: base || '未命名歌曲', artist: '' };
  }
  return {
    title: base.slice(index + 3).trim() || base,
    artist: base.slice(0, index).trim(),
  };
}

function nextResName() {
  let index = tracks.length;
  while (existsSync(join(resDir, `music_track_${String(index).padStart(3, '0')}.mp3`))) {
    index += 1;
  }
  return `music_track_${String(index).padStart(3, '0')}`;
}

const files = readdirSync(sourceDir).filter((name) => /\.mp3$/i.test(name));
if (files.length === 0) {
  console.error(`[music] 目录里没有 mp3: ${sourceDir}`);
  process.exit(1);
}

let added = 0;
let skipped = 0;
for (const name of files) {
  const { title, artist } = parseOriginal(name);
  const existing = tracks.find((track) => track.title === title && track.artist === artist);
  if (existing && !force) {
    skipped += 1;
    continue;
  }
  if (existing) {
    copyFileSync(join(sourceDir, name), join(resDir, `${existing.resName}.mp3`));
  } else {
    const resName = nextResName();
    copyFileSync(join(sourceDir, name), join(resDir, `${resName}.mp3`));
    tracks.push({
      id: `builtin_${String(tracks.length).padStart(3, '0')}`,
      title,
      artist,
      resName,
    });
  }
  added += 1;
}

writeFileSync(catalogFile, JSON.stringify({ version: 1, tracks }, null, 2), 'utf8');

console.log(`[music] 新增 ${added} 首，跳过 ${skipped} 首（曲库里已有）`);

execFileSync(process.execPath, [generator], { stdio: 'inherit' });

const bytes = tracks
  .filter((track) => existsSync(join(resDir, `${track.resName}.mp3`)))
  .reduce((sum, track) => sum + statSync(join(resDir, `${track.resName}.mp3`)).size, 0);
console.log(`[music] 内置曲库共 ${tracks.length} 首，${(bytes / 1024 / 1024).toFixed(1)} MB`);
console.log('[music] 下一步: 重新打包 APK（android/ 下 ./gradlew assembleRelease）');
