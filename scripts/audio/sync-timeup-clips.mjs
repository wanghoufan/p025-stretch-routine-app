#!/usr/bin/env node
/**
 * Wait for the PWA-side `timeup.mp3` recordings and copy them into `assets/audio`.
 *
 * `web/audio/{zh,en}/<voice>/timeup.mp3` is produced by a separate task. This
 * script polls for the full 8-voice set (every 30 s, up to 10 min) and copies
 * whatever arrives into the packaged tree. It never writes to `web/` — that
 * directory is read-only for this project.
 *
 *   node scripts/audio/sync-timeup-clips.mjs [--timeout-min=10] [--interval-sec=30]
 *
 * Exit codes: 0 = all voices copied, 2 = still missing after the deadline
 * (the caller must then synthesise the clips itself).
 */

import { copyFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SOURCE = path.join(ROOT, 'web/audio');
const TARGET = path.join(ROOT, 'assets/audio');
const CLIP = 'timeup.mp3';

const VOICES = {
  zh: ['xiaoxiao', 'xiaoyi', 'yunxi', 'yunjian'],
  en: ['aria', 'jenny', 'guy', 'andrew'],
};

function readArg(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? Number(found.slice(prefix.length)) : fallback;
}

async function exists(file) {
  try {
    const info = await stat(file);
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

async function missingVoices() {
  const missing = [];
  for (const [language, voices] of Object.entries(VOICES)) {
    for (const voice of voices) {
      if (!(await exists(path.join(SOURCE, language, voice, CLIP)))) {
        missing.push(`${language}/${voice}`);
      }
    }
  }
  return missing;
}

async function copyAll() {
  let copied = 0;
  for (const [language, voices] of Object.entries(VOICES)) {
    for (const voice of voices) {
      const source = path.join(SOURCE, language, voice, CLIP);
      const targetDir = path.join(TARGET, language, voice);
      await mkdir(targetDir, { recursive: true });
      const target = path.join(targetDir, CLIP);
      if (!(await exists(target))) {
        await copyFile(source, target);
        copied += 1;
      }
    }
  }
  return copied;
}

const timeoutSec = readArg('timeout-min', 10) * 60;
const intervalSec = readArg('interval-sec', 30);
const startedAt = Date.now();

for (;;) {
  const missing = await missingVoices();
  if (missing.length === 0) {
    const copied = await copyAll();
    console.log(`[timeup-clips] source complete; copied ${copied} new file(s) into assets/audio`);
    process.exit(0);
  }
  const waitedSec = Math.round((Date.now() - startedAt) / 1000);
  if (waitedSec >= timeoutSec) {
    console.log(`[timeup-clips] still missing after ${waitedSec}s: ${missing.join(', ')}`);
    process.exit(2);
  }
  console.log(
    `[timeup-clips] waiting ${intervalSec}s (${waitedSec}s elapsed), missing: ${missing.join(', ')}`,
  );
  await new Promise((resolve) => setTimeout(resolve, intervalSec * 1000));
}
