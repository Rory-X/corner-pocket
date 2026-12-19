import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { HouseMix, rollingMix } from '../src/game/mix.ts';

function bind(mix) {
  const context = {
    currentTime: 21,
    createGain() {
      return {
        context,
        connect() {},
        gain: {
          value: 0,
          setTargetAtTime(value, t, ease) {
            assert.ok(ease > 0);
            assert.equal(t, context.currentTime);
            this.value = value;
          },
        },
      };
    },
  };
  const bus = mix.bind(context, {});
  assert.equal(mix.bind(context, {}), bus);
  return bus;
}
test('mixer: effects independent of environment; volume restored and softened behind shots', () => {
  const state = new Map(),
    storage = { getItem: (k) => state.get(k), setItem: (k, v) => state.set(k, v) };
  const mix = new HouseMix(storage);
  const { room, effects } = bind(mix);
  assert.equal(room.gain.value, 0.28);
  assert.equal(effects.gain.value, 1);
  mix.setVolume('room', 100);
  mix.setScene('sighting');
  assert.equal(room.gain.value, 0.49);
  mix.setScene('impact');
  assert.equal(room.gain.value, 0.16);
  assert.equal(effects.gain.value, 1);
  mix.setVolume('effects', 0);
  mix.setScene('room');
  assert.equal(room.gain.value, 1);
  assert.equal(effects.gain.value, 0);
  assert.deepEqual(new HouseMix(storage).levels, { effects: 0, room: 100, voice: 67 });
  mix.setVolume('room', 0);
  assert.equal(room.gain.value, 0);
});
test('mixer: malformed storage, private mode, NaN and out of range levels are safe', () => {
  const m = new HouseMix({
    getItem() {
      return '{"room":190,"effects":-1}';
    },
    setItem() {
      throw new Error('denied');
    },
  });
  assert.deepEqual(m.levels, { effects: 90, room: 28, voice: 67 });
  m.setVolume('room', 124);
  m.setVolume('effects', NaN);
  assert.deepEqual(m.levels, { effects: 90, room: 100, voice: 67 });
  assert.deepEqual(
    new HouseMix({
      getItem() {
        throw Error('denied');
      },
    }).levels,
    { effects: 90, room: 28, voice: 67 },
  );
});
test('wood footsteps use the moving actor and stride phase rather than refresh rate; no backlog', () => {
  for (const hz of [30, 60, 144]) {
    const m = new HouseMix(),
      list = [];
    const play = (name, g, pan, rate) => list.push({ name, g, pan, rate });
    for (let i = 0; i < 4 * hz; i++) m.tick(1 / hz, true, false, play);
    assert.equal(list.length, 11);
    assert.equal(new Set(list.map((o) => o.name)).size, 4);
    assert.ok(list.every((o) => o.pan < 0));
    m.stop();
    m.tick(2, false, true, play);
    assert.equal(list.length, 12);
    assert.ok(list.at(-1).pan > 0 && list.at(-1).g < list[0].g);
    m.setVolume('room', 0);
    for (let i = 0; i < 200; i++) m.tick(0.2, true, true, play);
    assert.equal(list.length, 12);
  }
});
test('no secondary transient during aim, roll or impact; occasional bar glasses only while idle', () => {
  const mix = new HouseMix(),
    played = [];
  for (const mode of ['sighting', 'impact', 'rolling']) {
    mix.setScene(mode);
    for (let i = 0; i < 500; i++) mix.tick(0.1, true, true, (name) => played.push(name));
  }
  assert.equal(played.length, 0);
  mix.setScene('room');
  for (let i = 0; i < 350; i++) mix.tick(0.1, false, false, (name) => played.push(name));
  assert.deepEqual(played, ['glass1', 'glass2']);
});
test('recorded roll: speed controls pitch and loudness, quiet at rest, capped on a full break', () => {
  assert.equal(rollingMix(0).level, 0);
  let last = 0;
  for (const v of [0.01, 0.25, 0.62, 1, 2, 3.1, 4.3, 6.4, 38]) {
    const m = rollingMix(v, 1.55);
    assert.ok(m.rate >= last && m.rate < 1.25 && m.level > 0 && m.level < 0.09);
    assert.equal(m.pan, 0.78);
    last = m.rate;
  }
  assert.equal(rollingMix(1, -0.42).pan, -0.42);
});
test('foley files: distinct mono PCM with clean boundaries and documented recording edits', () => {
  const root = new URL('../src/foley/', import.meta.url);
  const names = readdirSync(root).sort();
  assert.deepEqual(names, [
    'felt.wav',
    'glass1.wav',
    'glass2.wav',
    'murmur.mp3',
    'step1.wav',
    'step2.wav',
    'step3.wav',
    'step4.wav',
  ]);
  const distinct = new Set();
  for (const name of names) {
    const bytes = readFileSync(new URL(name, root));
    if (name.endsWith('.mp3')) {
      assert.ok(bytes.length > 110000 && bytes.length < 200000);
      continue;
    }
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.readUInt16LE(22), 1);
    assert.equal(bytes.readUInt32LE(24), 24000);
    assert.equal(bytes.readUInt16LE(34), 16);
    assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
    assert.ok(Math.abs(bytes.readInt16LE(44) - bytes.readInt16LE(bytes.length - 2)) < 140);
    distinct.add(bytes.toString('base64'));
  }
  assert.equal(distinct.size, 7);
  for (const file of ['../index.html', '../public/licenses/CREDITS.md']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const credit of [
      'wjb_88',
      'Svyato',
      'Nightflame',
      'Bunyi/sounds/45804/',
      'creativecommons.org/licenses/by/4.0/',
    ])
      assert.ok(text.includes(credit));
  }
});
