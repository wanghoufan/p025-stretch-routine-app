#!/usr/bin/env node
/**
 * Rebuild `assets/audio/manifest.json` from what is actually packaged.
 *
 * The PWA-side generator writes the same shape under `web/`; the packaged copy
 * drifts as soon as a clip is added here (e.g. the 2026-11-12 `timeup.mp3`
 * set), and `generate-clip-registry.mjs` refuses to run against a stale list.
 *
 *   node scripts/audio/rebuild-audio-manifest.mjs
 *
 * Reads the voice list from the existing manifest so a new voice still has to
 * be declared deliberately; only the file list and timestamp are refreshed.
 */

import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const AUDIO_DIR = path.join(ROOT, 'assets/audio');
const MANIFEST = path.join(AUDIO_DIR, 'manifest.json');
const LANGUAGES = ['zh', 'en'];

function fail(message) {
  throw new Error(`[audio-manifest] ${message}`);
}

async function clipsOf(language, voice) {
  const entries = await readdir(path.join(AUDIO_DIR, language, voice), { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mp3'))
    .map((entry) => `audio/${language}/${voice}/${entry.name}`);
}

async function main() {
  const previous = JSON.parse(await readFile(MANIFEST, 'utf8'));
  const voices = previous?.voices;
  if (!voices || !Array.isArray(voices.zh) || !Array.isArray(voices.en)) {
    fail('manifest.json is missing or has no voices list');
  }

  const files = [];
  for (const language of LANGUAGES) {
    for (const voice of voices[language]) {
      const clips = await clipsOf(language, voice);
      if (clips.length === 0) {
        fail(`${language}/${voice} has no mp3 files`);
      }
      files.push(...clips);
    }
  }
  files.sort();

  const manifest = {
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    voices,
    files,
  };
  await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`[audio-manifest] wrote ${path.relative(ROOT, MANIFEST)}: ${files.length} files`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
