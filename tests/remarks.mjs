import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { TableController } from '../src/game/controller.ts';
import { script, chooseLine, gesture } from '../src/game/remarks.ts';
import { HouseMix } from '../src/game/mix.ts';
initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup();
const before = {
  seed: 122,
  player: 'player',
  group: 'solid',
  hand: null,
  breaking: false,
  balls: setup.rack,
};
const after = { shots: 7, winner: null, hand: false, pending: false, assigned: false, turn: 'npc' };
const out = { events: [], final: setup.rack, crossedHead: false };
const score = {
  ...out,
  events: [
    { kind: 'hit', a: 0, b: 3 },
    { kind: 'down', ball: 3 },
  ],
};
function which(pre = {}, post = {}, record = out, run = -1, last = 1) {
  const answers = new Set();
  for (let seed = 0; seed < 512; seed++)
    answers.add(chooseLine({ ...before, ...pre, seed }, { ...after, ...post }, record, run, last));
  return answers;
}
test('context gates: no teasing across assignment, choices, black calls, breaks or the five-shot cooldown', () => {
  assert.deepEqual(which({ breaking: true }, { hand: true }), new Set([null]));
  assert.deepEqual(which({ called: 'FR' }, { hand: true }), new Set([null]));
  assert.deepEqual(which({}, { assigned: true, hand: true }), new Set([null]));
  assert.deepEqual(which({}, { pending: true, hand: true }), new Set([null]));
  assert.deepEqual(which({}, { hand: true }, out, -1, 3), new Set([null]));
  assert.deepEqual(which({}, { hand: true }), new Set([null, 'kind', 'gift']));
  assert.deepEqual(which({ player: 'npc' }, { hand: true }), new Set([null, 'miss']));
  assert.deepEqual(which({}, { turn: 'player' }, score, -3), new Set([null, 'sharp', 'clean']));
  assert.deepEqual(which({ player: 'npc' }, {}, score, 3), new Set([null, 'coffee', 'streak']));
  assert.deepEqual(which({}, { winner: 'player' }), new Set(['beat']));
});
test('complete local voice bank for every subtitle with head and hand motion that finishes at neutral', () => {
  const root = new URL('../src/voice/', import.meta.url);
  assert.deepEqual(
    readdirSync(root).sort(),
    Object.keys(script)
      .map((k) => `mark-${k}.mp3`)
      .sort(),
  );
  const unique = new Set();
  for (const [line, [text]] of Object.entries(script)) {
    assert.match(text, /\p{Script=Han}/u);
    const data = readFileSync(new URL(`mark-${line}.mp3`, root));
    assert.equal(data.subarray(0, 3).toString(), 'ID3');
    assert.ok(data.length > 4900 && data.length < 24500);
    unique.add(data.toString('base64'));
    for (const t of [0, 1.9, 2.6])
      assert.ok(Object.values(gesture({ line, time: t })).every((v) => v === 0));
    assert.ok(Object.values(gesture({ line, time: 0.6 })).some((v) => Math.abs(v) > 0.01));
  }
  assert.equal(unique.size, 16);
});
test('audio is independent of crowd and pool volumes, upgrades an old preference in place', () => {
  let settings = '{"room":9,"effects":94}';
  const storage = {
    getItem() {
      return settings;
    },
    setItem(k, v) {
      settings = v;
    },
  };
  const mix = new HouseMix(storage);
  assert.deepEqual(mix.levels, { voice: 67, room: 9, effects: 94 });
  mix.setVolume('voice', 0);
  assert.deepEqual(new HouseMix(storage).levels, { voice: 0, room: 9, effects: 94 });
});
test('a settled player foul may trigger once; not during rolling or scoring, never in the referee log or next rack', async () => {
  let seed = 0;
  while (!chooseLine({ ...before, seed }, { ...after, hand: true }, out, -1, -5)) seed++;
  const c = new TableController(setup, {
    rest() {},
    unlock() {},
    notice() {},
    begin() {},
    plan: async () => {
      throw Error('no plan during test');
    },
    play: async (b, s) => engine.play(b, s),
  });
  c.start('duel', 'player', seed);
  c.game.breaking = false;
  c.game.playerGroup = 'solid';
  c.stroke.toggleAim();
  c.stroke.press(0);
  c.release(15);
  await flush();
  for (let i = 0; i < 500 && c.screen === 'rolling'; i++) {
    assert.equal(c.reaction, null);
    c.tick(i * 16, 0.016);
    c.finish();
  }
  assert.equal(c.screen, 'thinking');
  assert.ok(['gift', 'kind'].includes(c.reaction.line));
  const reaction = c.reaction;
  c.finish();
  assert.equal(c.reaction, reaction);
  assert.ok(!c.history.join('').includes(script[reaction.line][0]));
  c.start('duel');
  assert.equal(c.reaction, null);
});
