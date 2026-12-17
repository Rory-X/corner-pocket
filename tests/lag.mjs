import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { powerAt } from '../src/game/contract.ts';
import { TableController } from '../src/game/controller.ts';
import { clubRack } from '../src/game/rack.ts';
import { lagLayout, judgeLag, startLag } from '../src/game/lag.ts';

initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup();
const shot = (ms, yaw = 0) => ({ power: powerAt(ms), yaw, tipRight: 0, tipUp: 0 });
function controller(extra = {}) {
  return new TableController(setup, {
    lag: async (a, b) => engine.lag(a, b),
    play: async (b, s) => engine.play(b, s),
    plan: async () => {
      throw Error('unexpected NPC plan');
    },
    rest: () => {},
    begin: () => {},
    notice: () => {},
    unlock: () => {},
    ...extra,
  });
}
async function shootLag(c, ms) {
  const s = c.stroke;
  s.toggleAim();
  s.press(0);
  c.release(ms);
  await flush();
  assert.equal(c.screen, 'rolling');
  let strikes = 0;
  for (let i = 0; i < 1200 && c.screen === 'rolling'; i++) {
    if (c.tick((i * 1000) / 60, 1 / 60)) strikes++;
    if (s.time < s.record.duration) assert.equal(c.lag.result, null);
    c.finish();
  }
  assert.equal(strikes, 1);
  assert.equal(c.screen, 'lag-result');
  assert.ok(!c.userInput);
  assert.equal(c.game, null);
}
test('lag: two cue balls move from the same tick and match solo physics on unobstructed lanes', () => {
  const a = shot(596),
    b = shot(573),
    r = engine.lag(a, b);
  assert.deepEqual(r.ids, [0, 1]);
  for (const [i, ball] of lagLayout().entries()) {
    assert.ok(r.frames[14 + i * 7 + 1] > r.frames[i * 7 + 1]);
    const solo = engine.trial([{ ...ball, id: 0 }], i ? b : a);
    assert.ok(Math.abs(solo.final[0].y - r.final[i].y) < 1e-9);
  }
  assert.equal(r.lag.winner, 'player');
  assert.equal(r.lag.player.mm, 4);
  assert.equal(r.lag.npc.mm, 437);
  assert.equal(engine.lag(b, a).lag.winner, 'npc');
  assert.equal(engine.lag(a, a).lag.winner, null);
});
test('lag: short, overhit, side cushion, pocket and interference cannot win; two faults replay', () => {
  const good = shot(600);
  assert.equal(engine.lag(shot(95), good).lag.player.fault, '未碰远端底库');
  assert.equal(engine.lag(shot(1700), good).lag.player.fault, '多次碰远端底库');
  assert.equal(engine.lag(shot(150), shot(100)).lag.winner, null);
  const side = judgeLag(
    setup.geometry,
    {
      events: [
        { kind: 'rail', ball: 0, rail: 's2' },
        { kind: 'rail', ball: 1, rail: 's8' },
      ],
      final: lagLayout(),
    },
    [false, false],
  );
  assert.equal(side.player.fault, '碰侧库或袋角');
  assert.equal(side.winner, 'npc');
  const pocket = judgeLag(
    setup.geometry,
    {
      events: [
        { kind: 'down', ball: 0 },
        { kind: 'rail', ball: 1, rail: 's8' },
      ],
      final: [lagLayout()[1]],
    },
    [false, false],
  );
  assert.equal(pocket.player.fault, '落袋');
  assert.equal(pocket.winner, 'npc');
  const collision = engine.lag(shot(596, 0.319), shot(596));
  assert.ok(collision.events.some((e) => e.kind === 'hit'));
  assert.equal(collision.lag.player.fault, '越过纵向中线');
  assert.equal(collision.lag.winner, 'npc');
});
test('first contest chooses an opponent shot up front, waits for rest and racks only after the result', async () => {
  for (const [ms, winner] of [
    [596, 'player'],
    [150, 'npc'],
  ]) {
    const c = controller();
    c.start('duel', undefined, 22);
    assert.deepEqual(c.stroke.balls, lagLayout());
    const mark = structuredClone(c.lag.mark);
    assert.deepEqual(mark, startLag(22).mark);
    c.stroke.toggleAim();
    c.stroke.press(0);
    c.stroke.cancel();
    c.release(905);
    c.stroke.toggleAim();
    assert.equal(c.screen, 'player');
    assert.deepEqual(mark, c.lag.mark);
    await shootLag(c, ms);
    assert.equal(c.lag.result.winner, winner);
    c.continueLag();
    c.continueLag();
    assert.equal(c.lag, null);
    assert.deepEqual(c.game.balls, clubRack(setup.rack, 22));
    assert.equal(c.game.shots, 0);
    assert.ok(c.game.breaking);
    assert.equal(c.game.turn, winner);
    assert.equal(c.userInput, winner === 'player');
    assert.match(c.history[0], /比球 1/);
  }
});
test('a tie re-lags instead of handing either player the break; stale async results are ignored', async () => {
  const c = controller({ lag: async (a) => engine.lag(a, a) });
  c.start('duel', undefined, 17);
  await shootLag(c, 596);
  c.continueLag();
  assert.equal(c.game, null);
  assert.equal(c.lag.attempt, 2);
  assert.deepEqual(c.stroke.balls, lagLayout());
  const task = Promise.withResolvers();
  const d = controller({ lag: () => task.promise });
  d.start('duel');
  d.stroke.toggleAim();
  d.stroke.press(0);
  d.release(100);
  d.start('drill');
  task.resolve(engine.lag(shot(100), shot(600)));
  await flush();
  assert.equal(d.mode, 'drill');
  assert.equal(d.lag, null);
  assert.equal(d.stroke.record, null);
});
test('winner breaks the next rack, regardless of who opened the last one; no second lag', () => {
  for (const first of ['player', 'npc'])
    for (const winner of ['npc', 'player']) {
      const c = controller();
      c.start('duel', first);
      const original = c.game;
      c.rematch();
      assert.equal(c.game, original);
      c.game.winner = winner;
      c.screen = 'end';
      c.rematch();
      assert.equal(c.game.turn, winner);
      assert.equal(c.lag, null);
      assert.ok(c.game.breaking);
      assert.equal(c.game.shots, 0);
      assert.equal(c.screen, winner === 'player' ? 'player' : 'thinking');
    }
  for (const mode of ['break', 'straight', 'drill']) {
    const c = controller();
    c.start(mode);
    assert.equal(c.lag, null);
    assert.ok(c.userInput);
  }
});
