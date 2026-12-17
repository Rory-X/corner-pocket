import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { clubRack } from '../src/game/rack.ts';
import { Duel } from '../src/game/duel.ts';
import { TableController } from '../src/game/controller.ts';
import { startLag } from '../src/game/lag.ts';
import { blank, pack, restore, stamp, unpack } from '../src/game/journal.ts';

initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup(),
  rack = setup.rack;
const ids = (row) => row.map((b) => b.id);
const opening = { yaw: 0.01, power: 0.95, tipUp: 0, tipRight: 0 };

test('1,000 reproducible deals: fixed eight and cue, mixed corners, unchanged geometry and no duplicate numbers', () => {
  const original = structuredClone(rack),
    seen = new Set(),
    corners = new Set();
  assert.deepEqual(ids(clubRack(rack, 22)), [0, 11, 14, 13, 2, 8, 12, 1, 7, 4, 15, 3, 9, 6, 5, 10]);
  for (let seed = 0; seed < 1000; seed++) {
    const row = clubRack(rack, seed);
    assert.deepEqual(row, clubRack(rack, seed));
    assert.deepEqual(row[0], rack[0]);
    assert.deepEqual(row[5], rack[5]);
    assert.notEqual(row[11].id < 8, row[15].id < 8);
    assert.deepEqual(
      ids(row).sort((a, b) => a - b),
      Array.from({ length: 16 }, (_, i) => i),
    );
    for (let i = 0; i < row.length; i++) {
      assert.equal(row[i].x, rack[i].x);
      assert.equal(row[i].y, rack[i].y);
    }
    seen.add(ids(row).join());
    corners.add(row[11].id);
  }
  assert.equal(seen.size, 1000);
  assert.equal(corners.size, 14);
  assert.deepEqual(rack, original);
});

test('100 seeded real breaks: moving the numbers never moves the balls; the halo selects the dealt apex', () => {
  const control = engine.play(rack, opening);
  for (let seed = 0; seed < 100; seed++) {
    const row = clubRack(rack, seed),
      r = engine.play(row, opening);
    assert.deepEqual(r.frames, control.frames);
    assert.equal(r.duration, control.duration);
    assert.deepEqual(r.guide.first, [row[1].id]);
    const g = new Duel(row, 'player', seed);
    g.settle(r);
    assert.ok(!g.breaking && g.ready && !g.group && g.turn === 'npc');
  }
});

test('v1 fixed saves and v2 dealt saves survive a lag, a real break, a resume and a rematch', async () => {
  const seed = 22,
    lagShot = { ...opening, yaw: 0, power: 0.04 };
  const trial = engine.lag(lagShot, startLag(seed).mark);
  assert.equal(trial.lag.winner, 'npc');
  for (const version of [1, 2]) {
    let saved;
    const c = new TableController(setup, {
      play: async (...a) => engine.play(...a),
      lag: async (...a) => engine.lag(...a),
      rest() {},
      begin() {},
      notice() {},
      unlock() {},
      plan() {
        throw Error('unexpected planning');
      },
      save: (b) => (saved = pack(b)),
    });
    const book = blank(setup, seed);
    book.version = version;
    book.entries.push({ op: 'lag', shot: lagShot, stamp: stamp(trial) });
    await c.resume(pack(book));
    c.continueLag();
    const expected = version === 1 ? rack : clubRack(rack, seed);
    assert.deepEqual(c.game.balls, expected);
    const resumed = unpack(saved, setup);
    assert.equal(resumed.version, version);
    const r = engine.play(expected, opening);
    resumed.entries.push({ op: 'strike', actor: 'npc', stamp: stamp(r), shot: opening });
    await c.resume(pack(resumed));
    assert.equal(c.clips.length, 2);
    assert.deepEqual(c.game.balls, r.final);
    assert.equal(c.game.shots, 1);
    await assert.rejects(restore(pack({ ...resumed, version: version === 1 ? 2 : 1 }), setup, engine));
    c.concede();
    c.rematch();
    const next = unpack(saved, setup);
    assert.equal(next.version, 2);
    assert.equal(next.past.npc, 1);
    assert.equal(next.first, 'npc');
    assert.deepEqual(c.game.balls, clubRack(rack, next.seed));
    c.start('break');
    assert.deepEqual(c.stroke.balls, rack);
  }
});
