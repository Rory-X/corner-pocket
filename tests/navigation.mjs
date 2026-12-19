import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { TableController } from '../src/game/controller.ts';
import {
  homeStation,
  makeWalker,
  nearestStation,
  perimeter,
  shootingStation,
  station,
  walkRoute,
} from '../src/render/navigation.ts';
initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup();
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clear = (p) => Math.hypot(Math.max(0, Math.abs(p.x) - 0.78), Math.max(0, Math.abs(p.y) - 1.41));

test('rounded walking track is continuous, invertible and stays outside the table and furniture', () => {
  for (let i = -96; i < 1024; i++) {
    const s = (perimeter * i) / 512;
    const point = station(s);
    assert.ok(clear(point) > 0.55 && Math.abs(point.x) < 1.6 && Math.abs(point.y) < 2.25);
    assert.ok(gap(point, station(s + perimeter)) < 1e-6);
    assert.ok(gap(point, station(nearestStation(point))) < 1e-6);
    assert.ok(Math.abs(gap(point, station(s + 0.004)) - 0.004) < 1e-6);
  }
});
test('shortest walk around all four sides, at most one edit and no visible sprint across a long trip', () => {
  for (const s of [0, -0.01, homeStation, perimeter / 2])
    for (let i = 0; i < 48; i++) {
      const end = (i * perimeter) / 48;
      const { duration, sample, length } = walkRoute(s, end);
      assert.ok(length <= perimeter / 2 + 1e-6 && duration < 2.15);
      assert.ok(gap(sample(-1).point, station(s)) < 1e-6);
      assert.ok(gap(sample(duration + 1).point, station(end)) < 1e-6);
      let prev = sample(0),
        cuts = 0;
      for (let step = 1; step <= 80; step++) {
        const t = (step / 80) * duration,
          p = sample(t);
        if (prev.arrival !== p.arrival) cuts++;
        else assert.ok(gap(prev.point, p.point) < (1.55 * duration) / 80);
        assert.ok(clear(p.point) > 0.55 && Number.isFinite(p.heading));
        prev = p;
      }
      assert.equal(cuts, length > 2.88 ? 1 : 0);
    }
});
test('arrival and skipping place Mark behind the shot; he gives way when approached', () => {
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24;
    const ball = { x: 0.54 * Math.sin(3 * a), y: 1.17 * Math.cos(2 * a) };
    const end = station(shootingStation(ball, a));
    assert.ok((ball.x - end.x) * Math.sin(a) + (ball.y - end.y) * Math.cos(a) > 0);
    const walker = makeWalker();
    const duration = walker.approach(ball, a);
    const p = walker.update(ball, 0.016, duration * 0.23);
    assert.ok(p.shot);
    assert.ok(gap(walker.update(ball, 0.016).point, end) < 1e-6);
    for (let j = 0; j < 53; j++) walker.update(ball, 1 / 60, undefined, end);
    assert.ok(gap(walker.point, end) > 0.78);
    walker.reset();
    assert.ok(gap(walker.point, station(homeStation)) < 1e-6);
  }
});
function duel(custom) {
  let planned = 0,
    shots = 0,
    walks = 0;
  const walker = makeWalker();
  const shot = Object.freeze({ power: 0.84, yaw: 0, tipRight: 0, tipUp: 0 });
  const c = new TableController(setup, {
    plan: async () => {
      planned++;
      return { shot, elevation: engine.preview(setup.rack, shot).elevation };
    },
    approach: (white, yaw) => {
      walks++;
      return walker.approach(white, yaw);
    },
    play: async (balls, intent) => {
      shots++;
      assert.equal(intent, shot);
      return engine.play(balls, intent);
    },
    notice() {},
    rest() {},
    begin() {},
    unlock() {},
    ...custom,
  });
  c.start('duel', 'npc');
  return { c, stats: () => [planned, walks, shots] };
}
for (const skip of [false, true])
  test(`approach ${skip ? 'skipped' : 'played'}: exactly one plan and one stroke, no player input until settled`, async () => {
    const { c, stats } = duel();
    c.tick(0, 0.2);
    await flush();
    assert.equal(c.screen, 'approach');
    assert.ok(!c.watching && !c.userInput);
    assert.deepEqual(stats(), [1, 1, 0]);
    c.release(900);
    if (skip) c.skipApproach();
    else for (let i = 0; i < 140 && c.screen === 'approach'; i++) c.tick(0, 1 / 60);
    assert.equal(c.screen, 'lining');
    assert.equal(c.elapsed, 0);
    c.tick(0, 0.69);
    c.skipApproach();
    assert.equal(c.elapsed, 0.69);
    c.tick(0, 1.5);
    await flush();
    assert.equal(c.screen, 'rolling');
    let hits = 0;
    for (let i = 0; i < 30; i++) if (c.tick(i * 16, 0.016)) hits++;
    assert.equal(hits, 1);
    assert.deepEqual(stats(), [1, 1, 1]);
  });
test('changing tables aborts both pending plans and in-progress walks', async () => {
  const request = Promise.withResolvers();
  const late = duel({ plan: () => request.promise });
  late.c.tick(0, 0.2);
  late.c.start('drill');
  request.resolve({ shot: { power: 0.6, yaw: 0, tipRight: 0, tipUp: 0 }, elevation: 0.05 });
  await flush();
  assert.deepEqual(late.stats(), [0, 0, 0]);
  const { c, stats } = duel();
  c.tick(0, 0.2);
  await flush();
  c.start('straight');
  c.skipApproach();
  c.tick(0, 5);
  await flush();
  assert.equal(c.screen, 'player');
  assert.equal(c.plan, null);
  assert.deepEqual(stats(), [1, 1, 0]);
});
