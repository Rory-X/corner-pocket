import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { clubRack } from '../src/game/rack.ts';
import { Duel } from '../src/game/duel.ts';
import { chooseForMark, planShot } from '../src/game/npc.ts';
import { TableController } from '../src/game/controller.ts';
import { blank, pack, unpack, restore, stamp, savedTable, playClip } from '../src/game/journal.ts';
initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup();
const api = { play: async (b, s) => engine.play(b, s), lag: async (a, b) => engine.lag(a, b) };
function controller(extra = {}) {
  const saves = [];
  const c = new TableController(setup, {
    ...api,
    save: (b) => saves.push(pack(b)),
    rest() {},
    notice() {},
    unlock() {},
    begin() {},
    plan: async (turn) => planShot(turn, engine),
    ...extra,
  });
  return { c, saves, last: () => saves.at(-1) };
}
async function shoot(c, ms) {
  c.stroke.toggleAim();
  c.stroke.press(0);
  c.release(ms);
  await flush();
  let k = 0;
  while (c.stroke.phase === 'stroke' && k++ < 10) c.tick(0, 0.05);
  assert.equal(c.stroke.phase, 'follow');
}
function settle(c) {
  c.tick(0, c.stroke.record.duration + 0.27);
  c.finish();
}
test('autosave starts at first contact; restores a complete lag and the same first rack even mid-roll', async () => {
  const a = controller();
  a.c.start('duel', undefined, 314);
  const s = a.c.stroke;
  s.toggleAim();
  s.press(0);
  s.cancel();
  s.toggleAim();
  assert.equal(a.saves.length, 0);
  await shoot(a.c, 596);
  assert.equal(a.c.lag.result, null);
  assert.equal(a.saves.length, 1);
  const b = controller();
  assert.ok(await b.c.resume(a.last()));
  assert.equal(b.c.screen, 'lag-result');
  assert.equal(b.saves.length, 0);
  settle(a.c);
  assert.deepEqual(b.c.lag, a.c.lag);
  assert.deepEqual(b.c.stroke.balls, a.c.stroke.balls);
  a.c.continueLag();
  b.c.continueLag();
  assert.deepEqual(b.c.game.snapshot, a.c.game.snapshot);
  assert.deepEqual(b.c.history, a.c.history);
  const r = controller();
  await r.c.resume(a.last());
  assert.equal(r.c.lag, null);
  assert.deepEqual(r.c.history, a.c.history);
  assert.equal(r.c.clips.length, 1);
  assert.equal(r.c.stroke.phase, 'walk');
  assert.equal(r.c.stroke.power, 0);
});
test('reloading a submitted NPC stroke never calls the planner a second time', async () => {
  const a = controller();
  a.c.start('duel', 'npc', 898);
  a.c.tick(0, 1);
  await flush();
  assert.equal(a.c.screen, 'lining');
  assert.equal(a.saves.length, 0);
  a.c.tick(0, 2.32);
  await flush();
  a.c.tick(0, 0.05);
  a.c.tick(0, 0.05);
  a.c.tick(0, 0.05);
  assert.equal(a.saves.length, 1);
  const b = controller({
    plan() {
      throw Error('must not re-plan');
    },
  });
  await b.c.resume(a.last());
  settle(a.c);
  assert.deepEqual(a.c.game.snapshot, b.c.game.snapshot);
  assert.equal(b.c.game.shots, 1);
  assert.deepEqual(a.c.game.history, b.c.game.history);
  assert.equal(b.c.clips.length, 1);
  const replay = await playClip(b.c.clips[0], api);
  assert.equal(stamp(replay), b.c.clips[0].stamp);
});
test('weak break decision, score, concession and the next opener survive, practice leaves the duel alone', async () => {
  const a = controller();
  a.c.start('duel', 'npc', 45);
  const book = blank(setup, 45, 'npc');
  const shot = { power: 0.045, tipRight: 0, tipUp: 0, yaw: 0 };
  book.entries.push({
    op: 'strike',
    shot,
    actor: 'npc',
    stamp: stamp(engine.play(clubRack(setup.rack, 45), shot)),
  });
  await a.c.resume(pack(book));
  assert.equal(a.c.screen, 'choose');
  a.c.choose('opponent-break');
  const b = controller();
  await b.c.resume(a.last());
  assert.equal(b.c.screen, 'player');
  assert.equal(b.c.game.opener, 'player');
  b.c.concede();
  const c = controller();
  await c.c.resume(b.last());
  assert.equal(c.c.screen, 'end');
  assert.equal(c.c.score.npc, 1);
  c.c.rematch();
  const d = controller();
  await d.c.resume(c.last());
  assert.equal(d.c.screen, 'thinking');
  assert.equal(d.c.game.turn, 'npc');
  assert.deepEqual(d.c.score, { player: 0, npc: 1, rack: 2 });
  assert.equal(d.c.clips.length, 0);
  d.c.start('drill');
  await shoot(d.c, 710);
  settle(d.c);
  assert.equal(d.saves.length, 0);
});
test('one full rack is reconstructed from choices, placements, calls and commands, not saved positions or a stored winner', async (t) => {
  const g = new Duel(clubRack(setup.rack, 902), 'player', 902),
    book = blank(setup, 902, 'player');
  for (let i = 0; i < 90 && !g.winner; i++) {
    if (g.pending) {
      const choice = chooseForMark(g);
      g.choose(choice);
      book.entries.push({ op: 'choose', choice });
      continue;
    }
    if (g.headSpotOptions.length) {
      const id = g.headSpotOptions[0];
      g.requestSpot(id);
      book.entries.push({ op: 'spot', id });
    }
    const actor = g.turn,
      p = planShot(g.snapshot, engine);
    if (p.place) {
      g.place(p.place);
      if (actor === 'player') book.entries.push({ op: 'place', point: p.place });
    }
    if (p.called) {
      g.call(p.called);
      if (actor === 'player')
        book.entries.push(
          { op: 'call', pocket: 'HL' },
          { op: 'undo', what: 'call' },
          { op: 'call', pocket: p.called },
        );
    }
    if (p.safety) {
      g.declareSafety(true);
      if (actor === 'player') book.entries.push({ op: 'defend', on: true });
    }
    const result = engine.play(g.balls, p.shot);
    book.entries.push({
      op: 'strike',
      actor,
      shot: p.shot,
      stamp: stamp(result),
      ...(actor === 'npc' ? { place: p.place, called: p.called, safety: p.safety } : {}),
    });
    g.settle(result);
  }
  assert.ok(g.winner);
  const blob = pack(book);
  assert.ok(blob.length < 48000 && !blob.includes('frames') && !blob.includes('winner'));
  const state = await restore(blob, setup, api);
  assert.deepEqual(state.game, g);
  assert.equal(state.clips.length, g.shots);
  t.diagnostic(`${g.shots} real shots verified from ${blob.length} characters`);
});
test('changing a placement after a real break scratch round trips', async () => {
  const s = controller();
  s.c.start('duel', 'npc', 25);
  const g = s.c.game;
  const shot = { power: 0.7, tipRight: 0, tipUp: 0, yaw: 0.17 };
  let r = engine.play(g.balls, shot);
  let actual = shot;
  for (const yaw of [0.17, 0.25, 0.3, 0.315, 0.32, 0.322, 0.324]) {
    actual = { ...shot, yaw };
    r = engine.play(g.balls, actual);
    if (r.events.some((e) => e.kind === 'down' && !e.ball)) break;
  }
  assert.ok(r.events.some((e) => e.kind === 'down' && !e.ball));
  const log = blank(setup, 25, 'npc');
  log.entries.push({ op: 'strike', actor: 'npc', shot: actual, stamp: stamp(r) });
  await s.c.resume(pack(log));
  assert.equal(s.c.screen, 'place');
  s.c.place({ x: 0.1, y: -0.9 });
  s.c.reconsider('place');
  s.c.place({ x: 0.14, y: -0.81 });
  const state = await restore(s.last(), setup, api);
  assert.deepEqual(state.game, s.c.game);
});
test('reject broken files, illegal actions, incompatible kernels, altered trajectory and stale asynchronous restoration', async () => {
  const a = controller();
  a.c.start('duel', 'player', 5);
  await shoot(a.c, 842);
  const saved = a.last(),
    log = unpack(saved, setup);
  assert.throws(() => unpack(saved.slice(0, -1), setup));
  assert.throws(() => unpack(saved, { ...setup, version: 'different' }));
  const b = controller();
  b.c.start('straight');
  const original = structuredClone(b.c.stroke.balls);
  for (const entry of [
    { op: 'place', point: { x: 0, y: 0 } },
    { op: 'erase' },
    { ...log.entries[0], actor: 'npc' },
    { ...log.entries[0], stamp: '00badbad' },
    { ...log.entries[0], shot: { ...log.entries[0].shot, power: 4 } },
  ]) {
    await assert.rejects(() => b.c.resume(pack({ ...log, entries: [entry] })));
    assert.equal(b.c.mode, 'straight');
    assert.deepEqual(b.c.stroke.balls, original);
  }
  const slow = Promise.withResolvers();
  const c = controller({ play: () => slow.promise });
  const job = c.c.resume(saved);
  c.c.start('straight');
  slow.resolve(a.c.stroke.record);
  assert.equal(await job, false);
  assert.equal(c.c.mode, 'straight');
});
test('a stale browser tab cannot overwrite another tab; storage errors do not stop gameplay', async () => {
  const store = new Map();
  const port = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const a = savedTable(port),
    b = savedTable(port);
  a.read();
  b.read();
  const log = blank(setup, 1, 'player');
  a.write(log);
  assert.throws(() => b.write(blank(setup, 2, 'npc')));
  assert.throws(() => b.clear());
  assert.deepEqual(unpack(a.read(), setup), log);
  a.clear();
  assert.equal(a.read(), null);
  const fault = controller({
    save() {
      throw Error('denied');
    },
  });
  fault.c.start('duel', 'player');
  await shoot(fault.c, 840);
  settle(fault.c);
  assert.equal(fault.c.game.shots, 1);
});

test('old pocket-through strokes keep their stamp; newly appended strokes use the raised cue', async () => {
  const book = blank(setup, 65, 'player');
  delete book.rimFrom;
  const shot = { power: 0.11, tipRight: 0, tipUp: 0, yaw: Math.atan2(0.6645, 0.6195) };
  const balls = clubRack(setup.rack, book.seed);
  const original = engine.play(balls, { ...shot, legacyRim: true });
  const raised = engine.play(balls, shot);
  assert.notEqual(stamp(original), stamp(raised));
  book.entries.push({ op: 'strike', actor: 'player', shot, stamp: stamp(original) });
  const old = await restore(pack(book), setup, api);
  assert.equal(old.book.rimFrom, 1);
  assert.equal(old.clips[0].shot.legacyRim, true);
  old.book.entries.push(
    { op: 'choose', choice: 'shooter-break' },
    { op: 'strike', actor: 'player', shot, stamp: stamp(raised) },
  );
  const mixed = await restore(pack(old.book), setup, api);
  assert.equal(mixed.clips[1].shot.legacyRim, undefined);
  assert.equal((await playClip(mixed.clips[0], api)).elevation, original.elevation);
  assert.equal((await playClip(mixed.clips[1], api)).elevation, raised.elevation);
  await assert.rejects(restore(pack({ ...old.book, rimFrom: 8 }), setup, api));
});
