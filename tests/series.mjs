import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { Duel, judge } from '../src/game/duel.ts';
import { TableController } from '../src/game/controller.ts';
import { openAttacks } from '../src/game/stalemate.ts';
import { layout } from '../src/game/constants.ts';
initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup();
function controller(extra = {}) {
  return new TableController(setup, {
    rest() {},
    begin() {},
    unlock() {},
    notice() {},
    plan() {
      throw Error('unexpected plan');
    },
    play: async (b, s) => engine.play(b, s),
    ...extra,
  });
}
const b = (id, x, y) => ({ id, x, y });
function game(first = 'player') {
  const g = new Duel(setup.rack, first, 108);
  g.playerGroup = 'solid';
  g.breaking = false;
  g.balls = [b(0, 0, -0.8), b(3, 0, -0.18), b(8, 0.26, 0.78), b(11, 0.31, 0.27)];
  return g;
}
const fact = { strength: 1, x: 0 };
const hit = (n) => ({ ...fact, kind: 'hit', a: 0, b: n, t: 0.3, batch: 1 });
const rail = { ...fact, kind: 'rail', ball: 0, rail: 's8', t: 0.81, batch: 2 };
const down = (ball) => ({ ...fact, kind: 'down', ball, pocket: 'FL', batch: 2, t: 0.93 });
function outcome(g, ...events) {
  return {
    events,
    crossedHead: false,
    final: g.balls
      .filter((b) => !events.some((e) => e.kind === 'down' && e.ball === b.id))
      .map((b) => ({ ...b })),
  };
}
const defend = (g) => g.settle(outcome(g, hit(g.group === 'solid' ? 3 : 11), rail));

test('defense declaration changes a legal pot to a pass, leaves the ball down, and expires after exactly one stroke', () => {
  const g = game();
  g.declareSafety(true);
  const result = outcome(g, hit(3), down(3));
  assert.equal(judge(g.snapshot, result).action, 'pass');
  assert.equal(judge({ ...g.snapshot, safety: false }, result).action, 'continue');
  assert.match(g.settle(result), /声明防守/);
  assert.equal(g.turn, 'npc');
  assert.ok(!g.balls.some((b) => b.id === 3));
  assert.equal(g.safety, false);
  assert.equal(g.hand, null);
  defend(g);
  assert.ok(g.needsCall);
  assert.throws(() => g.declareSafety(true));
});
test('real WASM: defense cannot excuse a scratch, wrong first or early eight', () => {
  const g = game();
  g.balls = layout('drill', []);
  g.declareSafety(true);
  const r = engine.play(g.balls, { yaw: 0, power: 0.5, tipUp: 0, tipRight: 0 });
  assert.equal(judge(g.snapshot, r).action, 'pass');
  assert.ok(r.events.some((e) => e.kind === 'down' && e.ball === 3));
  for (const [list, action] of [
    [[hit(11), rail], 'hand'],
    [[hit(3), down(0)], 'hand'],
    [[hit(3), down(8)], 'loss'],
  ])
    assert.equal(judge(g.snapshot, outcome(g, ...list)).action, action);
});
test('defense key rejected at break / open / overview / after press, cancellation retains shot declaration', () => {
  const c = controller();
  c.start('duel', 'player');
  c.defend();
  assert.ok(!c.game.safety);
  c.game.breaking = false;
  c.defend();
  assert.ok(!c.game.safety);
  c.game.playerGroup = 'solid';
  const s = c.stroke;
  s.peek(true);
  c.defend();
  assert.ok(!c.game.safety);
  s.peek(false);
  s.toggleAim();
  c.defend();
  assert.ok(c.game.safety);
  s.press(0);
  c.defend();
  assert.ok(c.game.safety);
  s.cancel();
  assert.ok(c.game.safety);
  c.defend();
  assert.ok(!c.game.safety);
});
test('deadlock is a repeated-layout decision, not elapsed time; accepted proposal restores original opener', () => {
  for (const first of ['player', 'npc']) {
    const g = game(first);
    for (let i = 0; i < 6; i++) {
      assert.ok(g.ready && !g.stall.offer);
      defend(g);
    }
    assert.ok(!g.ready && g.stall.offer);
    assert.throws(() => defend(g));
    g.resolveStall(true);
    assert.equal(g.turn, first);
    assert.equal(g.winner, null);
    assert.ok(g.breaking && g.ready);
    assert.deepEqual(g.balls, setup.rack);
    assert.equal(g.playerGroup, null);
    assert.equal(g.shots, 6);
    assert.throws(() => g.resolveStall(false));
  }
});
test('declined deadlock grants three visits each, then a scoreless rerack; progress clears the watch', () => {
  for (const mode of ['continue', 'pot', 'changed']) {
    const g = game('npc');
    for (let i = 0; i < 6; i++) defend(g);
    g.resolveStall(false);
    assert.equal(g.stall.extra, 6);
    if (mode === 'continue') {
      for (let i = 0; i < 6; i++) {
        assert.equal(g.turn, i % 2 ? 'player' : 'npc');
        assert.ok(!g.breaking);
        defend(g);
      }
      assert.equal(g.turn, 'npc');
      assert.ok(g.breaking);
      assert.equal(g.shots, 12);
      assert.equal(g.winner, null);
    } else if (mode === 'pot') g.settle(outcome(g, hit(11), down(11)));
    else {
      const r = outcome(g, hit(11), rail);
      r.final[1].x += 0.013;
      g.settle(r);
    }
    assert.equal(g.stall.extra, null);
    assert.ok(!g.stall.offer);
  }
});
test('new attack lines or a nonrepeating object layout prevent a false stalemate', () => {
  const g = game();
  for (let i = 0; i < 16; i++) {
    g.balls[1].x += 0.007;
    defend(g);
    assert.ok(!g.stall.offer);
  }
  const t = game().snapshot;
  const behind = [b(0, 0, -0.8), b(3, 0, 0.3), b(8, 0.26, 0.78), b(11, 0, -0.17)];
  assert.equal(openAttacks({ ...t, balls: behind }), 0);
  assert.ok(openAttacks({ ...t, balls: [b(0, 0.25, -0.22), ...behind.slice(1)] }) > 0);
});
test('conceding ends only the rack, unclaimed shots do not score and stale replies cannot resume play', async () => {
  const task = Promise.withResolvers();
  const c = controller({ plan: () => task.promise });
  c.start('duel');
  c.concede();
  assert.ok(!c.game);
  c.start('duel', 'npc', 42);
  c.tick(0, 1);
  assert.deepEqual(c.score, { player: 0, npc: 0, rack: 1 });
  c.concede();
  c.concede();
  assert.equal(c.screen, 'end');
  assert.equal(c.game.winner, 'npc');
  assert.equal(c.game.shots, 0);
  assert.deepEqual(c.score, { player: 0, npc: 1, rack: 1 });
  assert.match(c.game.last, /认输/);
  task.resolve({ shot: { yaw: 0, tipRight: 0, tipUp: 0, power: 0.85 }, elevation: 0.05 });
  await flush();
  assert.equal(c.screen, 'end');
  assert.equal(c.plan, null);
  c.rematch();
  assert.deepEqual(c.score, { player: 0, npc: 1, rack: 2 });
  assert.equal(c.game.turn, 'npc');
  c.game.concede('npc');
  c.screen = 'end';
  assert.deepEqual(c.score, { player: 1, npc: 1, rack: 2 });
  c.rematch();
  assert.equal(c.game.turn, 'player');
  assert.deepEqual(c.score, { player: 1, npc: 1, rack: 3 });
  c.stroke.toggleAim();
  c.stroke.press(0);
  c.release(711);
  c.concede();
  assert.equal(c.screen, 'rolling');
  c.start('duel');
  assert.deepEqual(c.score, { player: 0, npc: 0, rack: 1 });
  assert.ok(c.lag);
  await flush();
});
