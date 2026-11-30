import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPEED_CHOICES, normalizeSpeed, routineMs } from './js/speed.js';
import { translate } from './js/i18n.js';

const WEB = path.dirname(fileURLToPath(import.meta.url));
const APP = fs.readFileSync(path.join(WEB, 'js', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(WEB, 'styles.css'), 'utf8');

/* ---------- the conversion itself ---------- */

test('only 1/2/6/10 are offered and anything else falls back to 1×', () => {
  assert.deepEqual(SPEED_CHOICES, [1, 2, 6, 10]);
  for (const value of SPEED_CHOICES) assert.equal(normalizeSpeed(value), value);
  assert.equal(normalizeSpeed('6'), 6, 'a radio value is a string');
  for (const value of [0, 3, -2, 1.5, null, undefined, NaN, '', 'abc']) {
    assert.equal(normalizeSpeed(value), 1, 'bad value ' + String(value) + ' must not scale the clock');
  }
});

test('routineMs = real ms × speed: 60 s of routine time is 10 s real at 6×', () => {
  assert.equal(routineMs(10000, 6), 60000);
  assert.equal(routineMs(60000, 6), 360000);
  assert.equal(routineMs(200, 6), 1200, 'one 200 ms tick is 1200 ms of routine time');
  assert.equal(routineMs(200, 1), 200, '1× must be a no-op');
  assert.equal(routineMs(200, 2), 400);
  assert.equal(routineMs(200, 10), 2000);
});

test('negative and bogus elapsed time never rewinds the clock', () => {
  assert.equal(routineMs(-5000, 6), 0);
  assert.equal(routineMs(NaN, 6), 0);
  assert.equal(routineMs(1000, 0), 1000, 'speed 0 falls back to 1×');
});

test('a 60 s move at 6× takes exactly 50 ticks / 10 s, with no drift', () => {
  const tickMs = 200;
  let remaining = 60000;
  let ticks = 0;
  while (remaining > 0) {
    remaining -= routineMs(tickMs, 6);
    ticks += 1;
  }
  assert.equal(ticks, 50);
  assert.equal(ticks * tickMs, 10000);
  assert.equal(remaining, 0, 'no millisecond is lost or double-counted');
});

test('a 30 s move at 10× takes 15 ticks / 3 s', () => {
  let remaining = 30000;
  let ticks = 0;
  while (remaining > 0) {
    remaining -= routineMs(200, 10);
    ticks += 1;
  }
  assert.equal(ticks, 15);
  assert.equal(ticks * 200, 3000);
});

test('the 10 s cue fires on routine time, i.e. 8.4 s of real time at 6×', () => {
  let remaining = 60000;
  let ticks = 0;
  while (remaining > 10000) {
    remaining -= routineMs(200, 6);
    ticks += 1;
  }
  assert.equal(remaining, 9600, 'the cue lands at 10 s of routine time or just below');
  assert.equal(ticks, 42);
  assert.equal(ticks * 200, 8400);
});

test('a hidden-tab catch-up uses the same conversion', () => {
  // Eight real seconds away at 2× owes the routine 16 s.
  assert.equal(routineMs(8000, 2), 16000);
  // At 10× the same gap covers a whole 60 s move plus 20 s of the next phase.
  assert.equal(routineMs(8000, 10), 80000);
});

/* ---------- wiring in app.js ---------- */

test('app.js converts every real gap through routineMs before it touches the clock', () => {
  assert.match(APP, /from '\.\/speed\.js'/);
  assert.match(APP, /const scaled = routineMs\(delta, runner\.speed\)/);
  assert.match(APP, /catchUp\(runner, routineMs\(delta, runner\.speed\)\)/);
  assert.match(APP, /advanceBy\(runner, routineMs\(delta, runner\.speed\)\)/);
  assert.equal(APP.includes('runner.remainingMs -= delta;'), false, 'no unscaled subtraction may survive');
  assert.equal(APP.includes('runner.elapsedActionMs += delta;'), false);
});

test('a scaled tick that overshoots a phase boundary carries the rest forward', () => {
  // 1× keeps the historical behavior: the sub-tick overshoot is dropped.
  assert.match(APP, /advancePhase\(runner\.speed === 1 \? 0 : -runner\.remainingMs\)/);
  assert.match(APP, /let carry = Math\.max\(0, Number\(overshootMs\) \|\| 0\)/);
});

/* ---------- settings, persistence, history ---------- */

test('the runner snapshots the speed and keeps it across a resume', () => {
  assert.match(APP, /const speed = normalizeSpeed\(opts\.speed == null \? state\.speed : opts\.speed\)/);
  assert.match(APP, /state\.speed = normalizeSpeed\(settings\.speed\)/);
  assert.match(APP, /state\.speed = normalizeSpeed\(el\.value\)/);
  assert.match(APP, /speed: state\.speed,/, 'settings row must persist the choice');
  assert.match(APP, /speed: runner\.speed,/, 'the active session stores its own speed');
  assert.match(APP, /speed: state\.saved\.speed,/, 'resume restores the session speed');
});

test('a non-1× session is never written to history', () => {
  assert.match(APP, /const testMode = runner\.speed !== 1;/);
  assert.match(APP, /if \(!testMode && seconds >= 5\)/);
});

test('the runner shows the test-mode marker only above 1×', () => {
  assert.match(APP, /runner\.speed !== 1/);
  assert.match(APP, /class="test-mode"/);
  assert.match(APP, /t\('runner\.testMode', \{ value: runner\.speed \}\)/);
});

test('the speed picker is a radio group feeding the settings store', () => {
  assert.match(APP, /name="speed" value="\$\{value\}"/);
  assert.match(APP, /SPEED_CHOICES\.map/);
  assert.match(APP, /if \(el\.name === 'speed'\)/);
});

/* ---------- copy ---------- */

test('every new string exists in Chinese and English', () => {
  const keys = [
    'settings.speed', 'settings.speedDesc',
    'settings.speed.1', 'settings.speed.2', 'settings.speed.6', 'settings.speed.10',
    'runner.testMode', 'runner.testModeNote',
  ];
  for (const key of keys) {
    for (const lang of ['zh', 'en']) {
      const text = translate(lang, key);
      assert.notEqual(text, key, lang + ' is missing ' + key);
      assert.ok(text.length > 0);
    }
  }
  assert.equal(translate('zh', 'runner.testMode', { value: 6 }), '测试模式 · 6×');
  assert.equal(translate('en', 'runner.testMode', { value: 6 }), 'Test mode · 6×');
  assert.equal(translate('zh', 'settings.speed.1'), '1×（正常）');
});

/* ---------- layout constraints ---------- */

test('the marker respects the type floor and never forces nowrap', () => {
  const block = CSS.match(/\.test-mode\s*\{[^}]*\}/);
  assert.ok(block, '.test-mode style is missing');
  const size = Number((block[0].match(/font-size:\s*(\d+)px/) || [])[1]);
  assert.ok(size >= 15, 'marker text must stay at least 15px');
  assert.equal(block[0].includes('nowrap'), false);
  assert.equal(CSS.includes('nowrap'), false, 'the stylesheet must not use nowrap at all');
});
