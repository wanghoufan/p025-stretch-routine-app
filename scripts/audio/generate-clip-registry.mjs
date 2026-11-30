#!/usr/bin/env node
/**
 * Generate `src/services/audio/clipRegistry.ts`.
 *
 * Metro cannot resolve a computed `require()` path, so the 8 voices × 160 clips
 * (1280 files) are emitted as a static table. The script reads the packaged
 * copies under `assets/audio/` — regenerate it after adding a voice or clip:
 *
 *   node scripts/audio/generate-clip-registry.mjs
 *
 * It also derives two lookup tables from the existing content:
 *  - action name -> clip key, parsed from the shipped seed catalogue;
 *  - core-routine name -> routine id, parsed from the PWA seed definitions.
 *
 * The script fails loudly instead of emitting a partial table: a voice whose
 * clip list differs from the others usually means a half-finished generation.
 */

import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const AUDIO_DIR = path.join(ROOT, 'assets/audio');
const OUTPUT = path.join(ROOT, 'src/services/audio/clipRegistry.ts');
const SEEDS_SOURCE = path.join(ROOT, 'src/data/seeds.ts');
const WEB_SEEDS_SOURCE = path.join(ROOT, 'web/js/seed.js');

const LANGUAGES = ['zh', 'en'];
const FIXED_CLIPS = [
  'begin',
  'done',
  'first',
  'next',
  'next-move',
  'paused',
  'resumed',
  'ten',
  'timeup',
];

function fail(message) {
  throw new Error(`[clip-registry] ${message}`);
}

async function listClips(language, voice) {
  const dir = path.join(AUDIO_DIR, language, voice);
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mp3'))
    .map((entry) => entry.name.slice(0, -'.mp3'.length))
    .sort();
}

async function loadManifest() {
  try {
    return JSON.parse(await readFile(path.join(AUDIO_DIR, 'manifest.json'), 'utf8'));
  } catch {
    return null;
  }
}

function parseActionNames(source) {
  const table = new Map();
  const pattern = /^\s*action\('([^']+)',\s*'([^']+)'/gm;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    const [, key, name] = match;
    if (table.has(name)) {
      fail(`duplicate seed action name: ${name}`);
    }
    table.set(name, key);
  }
  return table;
}

function parseCoreRoutines(source) {
  const table = new Map();
  const pattern = /id:\s*'([^']+)',\s*\n\s*nameZh:\s*'([^']+)'/g;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    const [, id, name] = match;
    if (id.startsWith('core-')) {
      table.set(name, id);
    }
  }
  return table;
}

const quote = (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

async function main() {
  const manifest = await loadManifest();
  const voices = manifest?.voices;
  if (!voices || !Array.isArray(voices.zh) || !Array.isArray(voices.en)) {
    fail('assets/audio/manifest.json is missing or has no voices list');
  }

  const filesByVoice = new Map();
  let baseline = null;
  for (const language of LANGUAGES) {
    for (const voice of voices[language]) {
      const clips = await listClips(language, voice);
      if (clips.length === 0) {
        fail(`${language}/${voice} has no mp3 files`);
      }
      if (baseline === null) {
        baseline = clips;
      } else if (clips.length !== baseline.length || clips.some((clip, i) => clip !== baseline[i])) {
        fail(`${language}/${voice} clip list differs from the first voice`);
      }
      filesByVoice.set(voice, clips);
    }
  }

  if (!baseline) {
    fail('no voices found');
  }
  for (const fixed of FIXED_CLIPS) {
    if (!baseline.includes(fixed)) {
      fail(`missing fixed clip: ${fixed}`);
    }
  }

  const totalMp3 = [...filesByVoice.values()].reduce((sum, clips) => sum + clips.length, 0);
  const expectedTotal = (voices.zh.length + voices.en.length) * baseline.length;
  if (totalMp3 !== expectedTotal) {
    fail(`expected ${expectedTotal} mp3 files, found ${totalMp3}`);
  }
  if (manifest.files && manifest.files.length !== totalMp3) {
    fail(`manifest lists ${manifest.files.length} files, disk has ${totalMp3}`);
  }

  const seedSource = await readFile(SEEDS_SOURCE, 'utf8');
  const actionNames = parseActionNames(seedSource);
  if (actionNames.size < 50) {
    fail(`parsed only ${actionNames.size} seed actions; check the seed file format`);
  }

  const webSeedSource = await readFile(WEB_SEEDS_SOURCE, 'utf8');
  const coreRoutines = parseCoreRoutines(webSeedSource);
  if (coreRoutines.size !== 3) {
    fail(`expected 3 core routines, parsed ${coreRoutines.size}`);
  }

  const voiceLines = [];
  for (const [voice, clips] of filesByVoice) {
    const language = voices.zh.includes(voice) ? 'zh' : 'en';
    const entries = clips.map(
      (clip) => `    ${quote(clip)}: require('../../../assets/audio/${language}/${voice}/${clip}.mp3'),`,
    );
    voiceLines.push(`  ${quote(voice)}: {`, ...entries, '  },');
  }

  const actionLines = [...actionNames.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'zh-Hans-CN'))
    .map(([name, key]) => `  ${quote(name)}: ${quote(`action-${key}`)},`);

  const coreLines = [...coreRoutines.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'zh-Hans-CN'))
    .map(([name, id]) => `  ${quote(name)}: ${quote(id)},`);

  const output = `/**
 * AUTO-GENERATED — do not edit by hand.
 *
 * Source: assets/audio/<language>/<voice>/<clip>.mp3
 * Generated by: node scripts/audio/generate-clip-registry.mjs
 *
 * ${filesByVoice.size} voices × ${baseline.length} clips = ${totalMp3} bundled mp3 files.
 * Metro needs static \`require()\` calls, which is why this table exists.
 */

export const CLIP_VOICES = ${JSON.stringify([...filesByVoice.keys()])} as const;

/** voice id -> clip key -> Metro asset id. */
export const CLIP_ASSETS: Record<string, Record<string, number>> = {
${voiceLines.join('\n')}
};

/** Shipped action (Chinese display name) -> clip key. */
export const ACTION_CLIP_KEY_BY_NAME: Record<string, string> = {
${actionLines.join('\n')}
};

/** Shipped core-routine display name -> PWA routine id used by its step clips. */
export const CORE_ROUTINE_ID_BY_NAME: Record<string, string> = {
${coreLines.join('\n')}
};

/** Every clip key that exists for every voice. */
export const CLIP_KEYS: readonly string[] = [
${baseline.map((clip) => `  ${quote(clip)},`).join('\n')}
];
`;

  await writeFile(OUTPUT, output, 'utf8');
  console.log(
    `[clip-registry] wrote ${path.relative(ROOT, OUTPUT)}: ${filesByVoice.size} voices, ` +
      `${baseline.length} clips/voice, ${totalMp3} files, ${actionNames.size} actions, ` +
      `${coreRoutines.size} core routines`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
