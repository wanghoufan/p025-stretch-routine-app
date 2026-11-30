import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stepStartPlan, restPlan } from './js/cues.js';
import { translate } from './js/i18n.js';
import { SEED_ROUTINES, SEED_VERSION } from './js/seed.js';

const WEB = path.dirname(fileURLToPath(import.meta.url));

/* ---------- the cue plan itself ---------- */

test('step after a rest only gets "go" — no name, no seconds', () => {
  const plan = stepStartPlan({ afterRest: true, isFirst: false, hasClip: true, clip: 'step-core-beginner-2' });
  assert.deepEqual(plan, { kind: 'clip', keys: ['go'] });
});

test('step after a rest does not repeat the name even for a custom move', () => {
  const plan = stepStartPlan({ afterRest: true, isFirst: false, hasClip: false, clip: undefined });
  assert.deepEqual(plan, { kind: 'clip', keys: ['go'] });
});

test('first step with no rest announces "第一个动作，X" via the first clip', () => {
  const plan = stepStartPlan({ afterRest: false, isFirst: true, hasClip: true, clip: 'step-a' });
  assert.deepEqual(plan, { kind: 'clip', keys: ['first', 'step-a'] });
});

test('later step with no rest announces "下一个，X" via the next clip', () => {
  const plan = stepStartPlan({ afterRest: false, isFirst: false, hasClip: true, clip: 'step-b' });
  assert.deepEqual(plan, { kind: 'clip', keys: ['next', 'step-b'] });
});

test('custom move with no rest is spoken, not played from a clip', () => {
  assert.deepEqual(
    stepStartPlan({ afterRest: false, isFirst: false, hasClip: false }),
    { kind: 'speak', textKey: 'voice.next' },
  );
  assert.deepEqual(
    stepStartPlan({ afterRest: false, isFirst: true, hasClip: false }),
    { kind: 'speak', textKey: 'voice.firstUp' },
  );
});

test('rest says "时间到" first, then names the upcoming recorded move', () => {
  assert.deepEqual(restPlan({ clip: 'step-b' }), { kind: 'clip', keys: ['timeup', 'next-step-b'] });
});

test('rest plays "timeup" before speaking a custom move name', () => {
  assert.deepEqual(restPlan({ clip: '' }), { kind: 'speak', textKey: 'voice.next', leadKeys: ['timeup'] });
});

/* ---------- a whole routine, phase by phase ---------- */

function runRoutine({ steps, restSec, hasClip }) {
  const spoken = [];
  const push = (plan, step) => {
    if (plan.kind === 'speak') spoken.push({ type: 'speak', key: plan.textKey, name: step.name, leadKeys: plan.leadKeys });
    else spoken.push({ type: 'clip', keys: plan.keys });
  };
  steps.forEach((step, index) => {
    push(stepStartPlan({
      afterRest: index > 0 && restSec > 0,
      isFirst: index === 0,
      hasClip,
      clip: hasClip ? step.clip : undefined,
    }), step);
    if (restSec > 0 && index < steps.length - 1) {
      const next = steps[index + 1];
      push(restPlan({ clip: hasClip ? next.clip : '' }), next);
    }
  });
  return spoken;
}

test('a routine with rests: go → timeup + next name → go', () => {
  const spoken = runRoutine({
    steps: [{ name: 'A', clip: 'step-a' }, { name: 'B', clip: 'step-b' }, { name: 'C', clip: 'step-c' }],
    restSec: 7,
    hasClip: true,
  });
  const clips = spoken.map((item) => item.keys);
  assert.deepEqual(clips, [
    ['first', 'step-a'],        // step 1 starts
    ['timeup', 'next-step-b'],  // time is up → rest names step 2
    ['go'],                     // step 2 starts — no second name
    ['timeup', 'next-step-c'],  // time is up → rest names step 3
    ['go'],                     // step 3 starts — no second name
  ]);
  assert.equal(clips.filter((keys) => keys[0] === 'go').length, 2);
  assert.equal(clips.filter((keys) => keys[0] === 'timeup').length, 2);
});

test('a routine without rest announces the name at every start', () => {
  const spoken = runRoutine({
    steps: [{ name: 'A', clip: 'step-a' }, { name: 'B', clip: 'step-b' }, { name: 'C', clip: 'step-c' }],
    restSec: 0,
    hasClip: true,
  });
  assert.deepEqual(spoken.map((item) => item.keys), [
    ['first', 'step-a'],
    ['next', 'step-b'],
    ['next', 'step-c'],
  ]);
});

test('a custom routine with rests: timeup clip, then the spoken name', () => {
  const spoken = runRoutine({
    steps: [{ name: '深蹲', clip: '' }, { name: '开合跳', clip: '' }],
    restSec: 7,
    hasClip: false,
  });
  assert.deepEqual(spoken, [
    { type: 'speak', key: 'voice.firstUp', name: '深蹲', leadKeys: undefined },
    { type: 'speak', key: 'voice.next', name: '开合跳', leadKeys: ['timeup'] },
    { type: 'clip', keys: ['go'] },
  ]);
});

test('the whole lifecycle of one move: go → ten → timeup + next → go', () => {
  // Ten seconds left is a separate cue fired mid-step; this pins the order the
  // runner produces around a step boundary.
  const spoken = runRoutine({
    steps: [{ name: 'A', clip: 'step-a' }, { name: 'B', clip: 'step-b' }],
    restSec: 7,
    hasClip: true,
  });
  assert.deepEqual(spoken.map((item) => item.keys || item.key), [
    ['first', 'step-a'],
    ['timeup', 'next-step-b'],
    ['go'],
  ]);
});

/* ---------- spoken wording ---------- */

test('spoken wording keeps the agreed Chinese and English sentences', () => {
  assert.equal(translate('zh', 'voice.firstUp', { name: '深蹲' }), '第一个动作，深蹲。');
  assert.equal(translate('zh', 'voice.next', { name: '开合跳' }), '下一个，开合跳。');
  assert.equal(translate('en', 'voice.firstUp', { name: 'Squat' }), 'First up, Squat.');
  assert.equal(translate('en', 'voice.next', { name: 'Jumping jacks' }), 'Next, Jumping jacks.');
});

/* ---------- shipped audio ---------- */

test('every voice ships go.mp3 and timeup.mp3 and the manifest lists both', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(WEB, 'audio', 'manifest.json'), 'utf8'));
  const listed = new Set(manifest.files);
  for (const lang of ['zh', 'en']) {
    for (const voice of manifest.voices[lang]) {
      for (const key of ['go', 'timeup']) {
        const rel = 'audio/' + lang + '/' + voice + '/' + key + '.mp3';
        assert.ok(listed.has(rel), 'manifest is missing ' + rel);
        const file = path.join(WEB, rel);
        assert.ok(fs.existsSync(file), 'missing file ' + rel);
        assert.ok(fs.statSync(file).size > 1024, rel + ' is smaller than 1 KB');
      }
    }
  }
});

/* ---------- built-in routines ---------- */

test('built-in routines rest 7 s so timeup + next name fit', () => {
  assert.equal(SEED_VERSION, 4, 'seed version must bump so existing installs upgrade');
  assert.equal(SEED_ROUTINES.filter((routine) => routine.restSec === 5).length, 0, 'no built-in routine may keep the old 5 s rest');
  const stretch = SEED_ROUTINES.filter((routine) => !routine.id.startsWith('core-'));
  for (const routine of stretch) {
    assert.equal(routine.restSec, 7, routine.id + ' should rest 7 s');
  }
  // The core routines deliberately keep their long set rest.
  assert.deepEqual(
    SEED_ROUTINES.filter((routine) => routine.id.startsWith('core-')).map((routine) => routine.restSec),
    [45, 30, 20],
  );
});

/* ---------- wiring in app.js ---------- */

test('app.js routes every step start through the shared plan', () => {
  const source = fs.readFileSync(path.join(WEB, 'js', 'app.js'), 'utf8');
  assert.match(source, /from '\.\/cues\.js'/);
  assert.match(source, /plan\.keys/, 'clips must come from the plan');
  assert.equal(source.includes('voice.playStep'), false, 'the old name-repeat helper must be gone');
  // The duplicate the users reported: playing the step clip again right after
  // the rest had already named it.
  assert.equal(source.includes('if (wasRest && step && step.clip)'), false);
  assert.equal((source.match(/announceStepStart\(/g) || []).length >= 3, true, 'start, skip and transition must share the plan');
  assert.match(source, /plan\.leadKeys/, 'the rest cue must hand the timeup clip to speak()');
});

test('the seed upgrade only rewrites shipped presets, never user routines', () => {
  const source = fs.readFileSync(path.join(WEB, 'js', 'app.js'), 'utf8');
  assert.match(source, /seededVersion < SEED_VERSION/);
  assert.match(source, /db\.bulkPut\('routines', SEED_ROUTINES\.filter/);
  assert.match(source, /!editedIds\.has\(routine\.id\)/, 'presets the user edited are left alone');
});

/* ---------- service worker ---------- */

test('sw.js precaches timeup for every voice and bumped the cache version', () => {
  const sw = fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8');
  const version = Number((sw.match(/stretch-pwa-v(\d+)/) || [])[1]);
  assert.ok(version >= 10, 'cache version must be bumped past v9');
  const manifest = JSON.parse(fs.readFileSync(path.join(WEB, 'audio', 'manifest.json'), 'utf8'));
  for (const lang of ['zh', 'en']) {
    for (const voice of manifest.voices[lang]) {
      const rel = './audio/' + lang + '/' + voice + '/timeup.mp3';
      assert.ok(sw.includes("'" + rel + "'"), 'sw.js does not precache ' + rel);
    }
  }
});
