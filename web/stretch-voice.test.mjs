import test from 'node:test';
import assert from 'node:assert/strict';

/* VoiceEngine reads `window` in its constructor, so the fake platform has to
 * exist before the module is imported. The MIUI browser case is the one that
 * matters here: no speechSynthesis at all. */

const played = [];
const spoken = [];

/** Fires onended on the next tick so clip → speech hand-over can be tested. */
class FakeAudio {
  constructor(src) {
    this.src = src;
    played.push(src);
  }

  play() {
    setTimeout(() => {
      if (typeof this.onended === 'function') this.onended();
    }, 0);
    return Promise.resolve();
  }

  pause() {}
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

globalThis.Audio = FakeAudio;

globalThis.window = {
  Audio: FakeAudio,
  speechSynthesis: {
    speak(utterance) { spoken.push({ text: utterance.text, lang: utterance.lang }); },
    cancel() {},
  },
};

globalThis.SpeechSynthesisUtterance = class {
  constructor(text) {
    this.text = text;
  }
};

const { VoiceEngine } = await import('./js/voice.js');

function engine(lang, voices) {
  played.length = 0;
  spoken.length = 0;
  const voice = new VoiceEngine();
  voice.setLanguage(lang);
  voice.setVoices(voices.zh, voices.en);
  return voice;
}

test('custom move is read by the system voice when speechSynthesis exists', () => {
  const voice = engine('zh', { zh: 'xiaoxiao', en: 'aria' });
  voice.speak('下一个，深蹲。');
  assert.deepEqual(spoken, [{ text: '下一个，深蹲。', lang: 'zh-CN' }]);
  assert.equal(played.length, 0, 'no clip should play when the voice is available');
});

test('without speechSynthesis the generic next-move clip plays instead', () => {
  const save = window.speechSynthesis;
  delete window.speechSynthesis;
  const voice = engine('zh', { zh: 'xiaoxiao', en: 'aria' });
  assert.equal(voice.hasSpeech, false);
  voice.speak('下一个，深蹲。');
  assert.deepEqual(played, ['./audio/zh/xiaoxiao/next-move.mp3']);
  assert.equal(spoken.length, 0);
  window.speechSynthesis = save;
});

test('the go cue resolves to the selected voice of the active language', () => {
  const voice = engine('en', { zh: 'xiaoxiao', en: 'jenny' });
  voice.playFixed('go');
  assert.deepEqual(played, ['./audio/en/jenny/go.mp3']);
});

test('speaking is skipped when cues are switched off', () => {
  const voice = engine('zh', { zh: 'xiaoxiao', en: 'aria' });
  voice.setEnabled(false);
  voice.speak('下一个，深蹲。');
  voice.playFixed('go');
  assert.equal(spoken.length, 0);
  assert.equal(played.length, 0);
});

test('the rest cue plays timeup first, then speaks the custom move name', async () => {
  const voice = engine('zh', { zh: 'xiaoxiao', en: 'aria' });
  voice.speak('下一个，深蹲。', ['timeup']);
  assert.deepEqual(played, ['./audio/zh/xiaoxiao/timeup.mp3'], 'timeup must start immediately');
  assert.equal(spoken.length, 0, 'the name waits for the clip to finish');
  await settle();
  assert.deepEqual(spoken, [{ text: '下一个，深蹲。', lang: 'zh-CN' }]);
});

test('without speechSynthesis the rest cue is timeup + the generic next-move clip', async () => {
  const save = window.speechSynthesis;
  delete window.speechSynthesis;
  const voice = engine('en', { zh: 'xiaoxiao', en: 'guy' });
  voice.speak('Next, Butterfly.', ['timeup']);
  await settle();
  assert.deepEqual(played, [
    './audio/en/guy/timeup.mp3',
    './audio/en/guy/next-move.mp3',
  ]);
  assert.equal(spoken.length, 0);
  window.speechSynthesis = save;
});

test('a recorded transition plays timeup then the next-move clip in order', () => {
  const voice = engine('zh', { zh: 'yunxi', en: 'aria' });
  voice.playSequence(['timeup', 'next-step-a']);
  assert.deepEqual(played, ['./audio/zh/yunxi/timeup.mp3']);
  return settle().then(() => {
    assert.deepEqual(played, [
      './audio/zh/yunxi/timeup.mp3',
      './audio/zh/yunxi/next-step-a.mp3',
    ]);
  });
});
