import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { layout } from '../src/game/constants.ts';
import { stamp, lastTurns } from '../src/game/journal.ts';
import { ReplayDeck, breakCluster, clock } from '../src/game/replay.ts';
import { rotations, startingRotation } from '../src/render/rotations.ts';
import { Quaternion } from 'three';
initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup();
const api = { play: async (b, s) => engine.play(b, s), lag: async (a, b) => engine.lag(a, b) };
const shot = { yaw: 0, power: 0.479, tipRight: 0, tipUp: 0 };
function clip(balls, shot, breaking = false) {
  const out = engine.play(balls, shot);
  return {
    actor: 'player',
    title: 'practice',
    balls,
    shot,
    stamp: stamp(out),
    turns: lastTurns(out),
    breaking,
  };
}
const drill = clip(layout('drill', []), shot);
const opening = clip(setup.rack, { ...shot, power: 0.98 }, true);
const lagShot = { ...shot, power: 0.359 },
  other = { ...shot, power: 0.312 };
const lag = {
  actor: 'player',
  title: 'lag',
  balls: [],
  shot: lagShot,
  mark: other,
  stamp: stamp(engine.lag(lagShot, other)),
};
test('replay is independent of the live table: one strike, every event once at each playback rate', async () => {
  const deck = new ReplayDeck(api);
  const clips = [lag, drill, opening],
    input = structuredClone(clips);
  await deck.open(clips, true);
  assert.equal(deck.index, 2);
  assert.equal(deck.count, 3);
  const p = deck.record;
  assert.ok(p);
  assert.ok(!p.lag);
  assert.equal(p.events.filter((_, i) => breakCluster(p, i, true)).length, 1);
  assert.equal(p.events.filter((_, i) => breakCluster(p, i, false)).length, 0);
  for (const speed of [1, 2, 0.25, 0.5]) {
    assert.equal(deck.speed, speed);
    let strikes = 0,
      cursor = 0,
      n = 0;
    while (deck.playing && n++ < 10000) {
      const tick = deck.advance(0.019);
      assert.equal(tick.start, cursor);
      cursor = tick.end;
      strikes += Number(tick.strike);
    }
    assert.equal(cursor, p.events.length);
    assert.equal(strikes, 1);
    assert.ok(deck.time === deck.length && deck.advance(1) === null);
    deck.changeSpeed();
    deck.toggle();
    assert.equal(deck.time, 0);
  }
  await deck.select(0);
  assert.ok(deck.record.lag);
  assert.deepEqual(clips, input);
  deck.close();
  assert.equal(deck.record, null);
  assert.equal(deck.count, 0);
});
test('scrub in both directions silently, skip events before cursor, rewind to replay strike', async () => {
  const d = new ReplayDeck(api);
  await d.open([drill], false);
  assert.equal(d.angle, 1);
  d.changeAngle();
  assert.equal(d.angle, 2);
  d.changeAngle();
  assert.equal(d.angle, 0);
  const event = d.record.events[1];
  d.seek(event.t);
  assert.equal(d.playing, false);
  assert.equal(d.advance(3), null);
  d.toggle();
  const tick = d.advance(0.001);
  assert.ok(tick.start >= 2 && !tick.strike);
  d.seek(d.length + 20);
  assert.equal(d.time, d.length);
  d.seek(-0.8);
  d.toggle();
  assert.ok(d.advance(0).strike);
  assert.equal(clock(61.55), '1:01.5');
});
test('a late worker response cannot replace the selected clip or reopen a dismissed replay', async () => {
  const late = Promise.withResolvers();
  const deck = new ReplayDeck({ ...api, play: () => late.promise });
  const old = deck.open([lag, opening], true);
  assert.ok(deck.loading);
  await deck.select(0);
  assert.ok(deck.record.lag);
  late.resolve(engine.play(opening.balls, opening.shot));
  await old;
  assert.ok(deck.record.lag);
  assert.equal(deck.index, 0);
  const switched = deck.select(1);
  deck.close();
  await switched;
  assert.equal(deck.record, null);
  assert.equal(deck.active, false);
});
test('mismatched command fails closed without exposing frames; navigation remains available', async () => {
  const d = new ReplayDeck(api);
  await d.open([opening, { ...drill, stamp: '00000000' }], true);
  assert.ok(d.error && !d.playing && !d.record);
  d.toggle();
  assert.equal(d.advance(0.1), null);
  await d.select(0);
  assert.equal(d.error, '');
  assert.ok(d.record);
});
test('orientation chain preserves painted numbers across racks, reracks and rewinds', () => {
  const p = engine.play(drill.balls, drill.shot);
  const next = clip(p.final, { ...shot, yaw: 0.43, power: 0.31 });
  const clips = [lag, drill, next, opening];
  const start = rotations(clips, 1),
    second = rotations(clips, 2),
    fresh = rotations(clips, 3);
  assert.deepEqual(start, fresh);
  for (const { id } of p.final) {
    const k = p.frames.length - 7 * p.ids.length + p.ids.indexOf(id) * 7;
    const q = new Quaternion(p.frames[k + 4], p.frames[k + 6], -p.frames[k + 5], p.frames[k + 3])
      .multiply(startingRotation(id))
      .normalize();
    assert.ok(1 - Math.abs(q.dot(second[id])) < 1e-7);
  }
  assert.deepEqual(rotations(clips, 2), second);
  assert.ok(!('frames' in clips[1]));
});
