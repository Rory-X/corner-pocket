import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { R, start, straightStart, layout } from '../src/game/constants.ts';
import { Duel, canPlace, spot, judge } from '../src/game/duel.ts';
import { TableController } from '../src/game/controller.ts';
import { planShot, chooseForMark } from '../src/game/npc.ts';
import { stanceDepth, bridgeReach } from '../src/render/stance.ts';

initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup(),
  rack = setup.rack;
const normal = { yaw: 0, tipRight: 0, tipUp: 0, power: 0.52 };
function openTable(group = null, ids = [0, 1, 2, 8, 9, 10]) {
  const d = new Duel(rack);
  d.breaking = false;
  d.playerGroup = group;
  d.balls = d.balls.filter((b) => ids.includes(b.id));
  return d;
}
// Supplied event cases test the referee, not the likelihood of that outcome. Full
// seeded games below instead use physical play() events and the actual sampler.
const hit = (b) => ({ kind: 'hit', a: 0, b });
const down = (ball, pocket = 'FL') => ({ kind: 'down', ball, pocket });
const rail = (ball) => ({ kind: 'rail', ball, rail: 's2' });
function record(game, ...facts) {
  const gone = new Set(facts.filter((f) => f.kind === 'down' || f.kind === 'off').map((f) => f.ball));
  return {
    events: facts.map((e, i) => ({ batch: i + 1, ...e })),
    final: game.balls.filter((b) => !gone.has(b.id)),
    crossedHead: false,
  };
}

test('break stays open; CP-08 mixed pot gives the shooter a choice exactly once', () => {
  const g = new Duel(rack, 'npc');
  g.settle(record(g, hit(1), down(1), down(9)));
  assert.equal(g.playerGroup, null);
  assert.equal(g.turn, 'npc');
  assert.ok(g.ready);
  g.settle(record(g, hit(10), down(2), down(10)));
  assert.deepEqual(g.pending.options, ['solid', 'stripe']);
  assert.throws(() => g.settle(record(g)));
  assert.throws(() => g.choose('accept'));
  assert.match(g.choose('solid'), /你打花色，马克打全色/);
  assert.equal(g.group, 'solid');
  assert.throws(() => g.choose('solid'));
  g.settle(record(g, hit(3), rail(3)));
  assert.equal(g.group, 'stripe');
  assert.equal(g.turn, 'player');
  assert.equal(g.history.filter((s) => s.includes('你打花色')).length, 1);
});
test('CP-09 legal eight on break: spot and continue or rerack the same player', () => {
  for (const choice of ['spot-continue', 'shooter-break']) {
    const g = new Duel(rack);
    g.settle(record(g, hit(1), down(8), down(1)));
    assert.equal(g.winner, null);
    assert.equal(g.ready, false);
    assert.equal(g.turn, 'player');
    g.choose(choice);
    assert.equal(g.playerGroup, null);
    assert.ok(g.ready);
    assert.equal(g.turn, 'player');
    assert.equal(g.balls.filter((b) => b.id === 8).length, 1);
    assert.equal(g.breaking, choice === 'shooter-break');
    assert.equal(g.balls.length, g.breaking ? 16 : 15);
  }
});
test('CP-09 scratched break with eight: the opponent decides who restarts or takes kitchen', () => {
  for (const choice of ['spot-head-hand', 'opponent-break']) {
    const g = new Duel(rack);
    g.settle(record(g, hit(1), down(8), down(0)));
    assert.equal(g.turn, 'npc');
    assert.equal(chooseForMark(g), 'spot-head-hand');
    g.choose(choice);
    assert.equal(g.turn, 'npc');
    if (choice === 'opponent-break') {
      assert.deepEqual(g.balls, rack);
      assert.ok(g.breaking);
      continue;
    }
    assert.equal(g.hand, 'head');
    assert.equal(g.ready, false);
    assert.ok(g.balls.some((b) => b.id === 8));
    assert.throws(() => g.place({ x: 0, y: -0.635 }));
    g.place({ x: 0, y: -0.75 });
    assert.equal(g.balls[0].id, 0);
    assert.ok(g.ready);
  }
});
test('weak break: three outcomes, four impacts by the same ball are insufficient', () => {
  for (const choice of ['accept', 'opponent-break', 'shooter-break']) {
    const g = new Duel(rack);
    g.settle(record(g, hit(1), rail(1), rail(1), rail(1), rail(1)));
    assert.equal(g.turn, 'npc');
    assert.ok(!g.ready);
    g.choose(choice);
    assert.equal(g.turn, choice === 'shooter-break' ? 'player' : 'npc');
    assert.equal(g.breaking, choice !== 'accept');
    assert.ok(g.ready);
  }
});
test('spot skips a chain of occupied intervals without moving any object or overlapping white', () => {
  const balls = Array.from({ length: 5 }, (_, i) => ({ id: i, x: 0, y: 0.635 + i * 2 * R }));
  const result = spot(balls, 8);
  assert.deepEqual(result.slice(0, -1), balls);
  assert.equal(result.at(-1).x, 0);
  assert.ok(result.at(-1).y > balls.at(-1).y + 2 * R);
  const jam = Array.from({ length: 11 }, (_, i) => ({
    id: i + 1 + (i >= 7 ? 1 : 0),
    x: 0,
    y: 0.635 + i * 2 * R,
  }));
  assert.ok(spot(jam, 8).at(-1).y < 0.635 - 2 * R);
});
test('wrong first is not blocked; only after rest does it grant full hand, including a reposition', () => {
  const g = openTable('solid');
  assert.match(g.settle(record(g, hit(9), down(1))), /首碰错误，犯规/);
  assert.equal(g.group, 'stripe');
  assert.equal(g.hand, 'full');
  assert.ok(!g.balls.some((b) => b.id === 0 || b.id === 1));
  assert.equal(canPlace(g.balls, g.balls[0], 'full'), false);
  assert.equal(canPlace(g.balls, { x: 0.62, y: 0.15 }, 'full'), false);
  assert.equal(canPlace(g.balls, { x: NaN, y: 0 }, 'full'), false);
  assert.ok(!g.ready);
  g.place({ x: 0, y: 0.3 });
  g.reposition();
  assert.ok(g.needsPlacement);
  g.place({ x: 0, y: -0.3 });
  assert.ok(g.ready);
  g.settle(record(g, hit(9), down(2)));
  assert.equal(g.turn, 'player');
  assert.equal(g.hand, null);
  assert.ok(g.needsCall);
});
test('head hand: direct behind-line contact fouls, crossing out and back is legal', () => {
  const g = openTable();
  g.hand = 'head';
  g.balls = g.balls.filter((b) => b.id).map((b) => (b.id === 1 ? { id: 1, x: 0.23, y: -0.72 } : b));
  g.place({ x: 0, y: -0.89 });
  const r = record(g, hit(1), rail(1));
  assert.deepEqual(judge(g.snapshot, r), { action: 'hand', reason: 'behind-line' });
  assert.deepEqual(judge(g.snapshot, { ...r, crossedHead: true }), { action: 'pass' });
  const behind = [
    { id: 0, x: 0, y: -0.89 },
    { id: 1, x: 0, y: -0.77 },
    { id: 8, x: 0.33, y: 0.52 },
  ];
  assert.equal(engine.trial(behind, normal).crossedHead, false);
  const bank = [
    { id: 0, x: 0, y: -0.89 },
    { id: 1, x: 0, y: -1.05 },
    { id: 8, x: 0.33, y: 0.52 },
  ];
  assert.equal(engine.trial(bank, normal).crossedHead, true);
});
test('all legal balls behind the string: only nearest tied balls are eligible for one optional spot', () => {
  const g = openTable();
  g.hand = 'head';
  g.balls = [
    { id: 8, x: 0.41, y: 0 },
    { id: 1, x: 0.27, y: -0.74 },
    { id: 9, x: -0.29, y: -0.74 },
    { id: 2, x: 0.17, y: -0.84 },
  ];
  assert.deepEqual(g.headSpotOptions, [1, 9]);
  assert.throws(() => g.requestSpot(2));
  g.requestSpot(9);
  assert.ok(g.balls.some((b) => b.id === 9 && b.y === 0.635));
  assert.deepEqual(g.headSpotOptions, []);
  assert.ok(g.needsPlacement);
});
test('empty group on open table after a foul: choose first, place, then call, retaining the hand', () => {
  const g = openTable(null, [0, 8, 9, 1]);
  g.settle(record(g, hit(1), down(1), down(0)));
  assert.equal(g.turn, 'npc');
  assert.ok(g.pending);
  g.choose('solid');
  assert.equal(g.group, 'solid');
  assert.throws(() => g.call('FL'));
  g.place({ x: 0, y: 0.1 });
  assert.ok(g.needsCall);
  g.call('FR');
  assert.ok(g.ready);
});
test('black starts each visit uncalled; correct call wins, wrong pocket and a late scratch lose', () => {
  for (const [pocket, scratch, winner] of [
    ['FL', false, 'player'],
    ['MR', false, 'npc'],
    ['FL', true, 'npc'],
  ]) {
    const g = openTable('solid', [0, 8, 9]);
    assert.ok(!g.ready);
    assert.throws(() => g.settle(record(g, hit(8), down(8))));
    g.call('FL');
    assert.ok(g.ready);
    g.settle(record(g, hit(8), down(8, pocket), ...(scratch ? [down(0)] : [])));
    assert.equal(g.winner, winner);
    assert.equal(g.ready, false);
    assert.equal(g.shots, 1);
    assert.throws(() => g.settle(record(g)));
  }
  const g = openTable('solid', [0, 8, 9]);
  g.call('FL');
  g.settle(record(g, hit(8), down(0)));
  assert.equal(g.winner, null);
  assert.equal(g.hand, 'full');
  assert.equal(g.called, undefined);
});
test('CP-10 last object and eight on the same shot lose even if the object falls first', () => {
  const g = openTable('solid', [0, 8, 9, 1]);
  assert.throws(() => g.call('FR'));
  g.settle(record(g, hit(1), down(1), down(8, 'FR')));
  assert.equal(g.winner, 'npc');
  assert.match(g.last, /提前/);
});
test('a repeated NPC plan is reproducible, and trial and player playback produce identical evidence', () => {
  const g = new Duel(rack, 'npc', 115);
  const before = structuredClone(g.snapshot);
  const move = planShot(g.snapshot, engine);
  assert.deepEqual(move, planShot(g.snapshot, engine));
  assert.deepEqual(g.snapshot, before);
  const trial = engine.trial(g.balls, move.shot),
    live = engine.play(g.balls, move.shot);
  for (const key of Object.keys(trial)) assert.deepEqual(trial[key], live[key]);
  assert.ok(live.events.some((e) => e.kind === 'hit' && e.strength > 0));
});
test('a head-hand planner finds an unoccupied start even when the preferred spots are blocked', () => {
  const g = openTable();
  g.hand = 'head';
  g.balls = [];
  for (const y of [-0.76, -1.04, -0.93])
    for (const x of [0, -0.38, 0.38, -0.18, 0.18]) g.balls.push({ id: g.balls.length + 1, x, y });
  const p = planShot(g.snapshot, engine);
  assert.ok(canPlace(g.balls, p.place, g.hand));
});

function controller(overrides = {}) {
  const log = [],
    shots = [],
    begun = [];
  const c = new TableController(setup, {
    notice: (text) => log.push(text),
    rest: () => {},
    unlock: () => {},
    begin: (r) => begun.push(r),
    lag: async (shot, mark) => engine.lag(shot, mark),
    plan: async (t) => planShot(t, engine),
    play: async (balls, shot) => {
      shots.push(shot);
      return engine.play(balls, shot);
    },
    ...overrides,
  });
  return { c, log, shots, begun };
}

test('switching to practice discards late opponent decisions and old committed strokes', async () => {
  const thinking = Promise.withResolvers();
  const { c, shots } = controller({ plan: () => thinking.promise });
  c.start('duel', 'npc');
  c.tick(0, 1);
  c.start('drill');
  thinking.resolve({ shot: normal, elevation: 0 });
  await nextTurn();
  assert.equal(c.screen, 'player');
  assert.equal(c.game, null);
  assert.equal(c.plan, null);
  assert.equal(shots.length, 0);
  const playing = Promise.withResolvers(),
    test = controller({ play: () => playing.promise });
  test.c.start('duel', 'player');
  const s = test.c.stroke;
  s.toggleAim();
  s.press(0);
  test.c.release(1100);
  assert.equal(test.c.screen, 'rolling');
  test.c.start('straight');
  playing.resolve(engine.play(rack, normal));
  await nextTurn();
  assert.equal(test.begun.length, 0);
  assert.equal(s.phase, 'walk');
  assert.equal(s.balls.length, 3);
});
test('opponent feathers twice, triggers one strike, then yields the weak break decision to the player', async () => {
  const { c, shots, log, begun } = controller({
    plan: async () => ({ shot: { ...normal, power: 0.045 }, elevation: 0 }),
  });
  c.start('duel', 'npc');
  assert.equal(c.userInput, false);
  c.tick(0, 1);
  await nextTurn();
  assert.equal(c.screen, 'lining');
  assert.ok(c.watching);
  const base = c.npcDraw;
  c.tick(0, 0.69);
  assert.ok(c.npcDraw > base + 0.06);
  c.tick(0, 0.54);
  assert.ok(c.npcDraw > base + 0.06);
  c.tick(0, 1);
  await nextTurn();
  assert.equal(shots.length, 1);
  assert.equal(begun.length, 1);
  assert.equal(log.length, 0);
  let impulses = 0;
  for (let i = 0; i < 1500 && c.screen === 'rolling'; i++) {
    if (c.tick((i * 1000) / 60, 1 / 60)) impulses++;
    if (c.stroke.time < c.stroke.record.duration) assert.equal(c.game.shots, 0);
    c.finish();
  }
  assert.equal(impulses, 1);
  assert.equal(log.length, 1);
  assert.equal(c.screen, 'choose');
  assert.equal(c.game.shots, 1);
  c.stroke.feet = { x: 0.92, y: -1.2 };
  c.choose('opponent-break');
  assert.ok(c.userInput);
  assert.deepEqual(c.stroke.feet, start);
  assert.equal(c.game.turn, 'player');
  assert.ok(c.game.breaking);
  // Re-racking a weak break does not conclude the rack or unlock winner-breaks.
  const sameRack = c.game;
  c.rematch();
  assert.equal(c.game, sameRack);
  assert.equal(c.game.turn, 'player');
  assert.equal(c.game.shots, 1);
  assert.equal(c.game.winner, null);
});
test('human handoff: an NPC miss, placement, changed call and a real called eight finish at rest', async () => {
  const { c, shots } = controller({
    plan: async () => ({ shot: { ...normal, power: 0.045 }, elevation: 0 }),
  });
  c.start('duel', 'npc', 625);
  const [cue, object] = layout('straight', []);
  c.game.breaking = false;
  c.game.playerGroup = 'solid';
  c.game.balls = [cue, { ...object, id: 8 }, { id: 9, x: -0.32, y: 0.53 }];
  const finishStroke = () => {
    assert.equal(c.screen, 'rolling');
    for (let i = 0; i < 1500 && c.screen === 'rolling'; i++) {
      c.tick((i * 1000) / 60, 1 / 60);
      c.finish();
    }
    assert.notEqual(c.screen, 'rolling');
  };
  c.tick(0, 1);
  await nextTurn();
  c.tick(0, 2.3);
  await nextTurn();
  finishStroke();
  assert.equal(c.screen, 'place');
  assert.equal(c.game.hand, 'full');
  assert.ok(!c.userInput);
  c.call('FR');
  assert.equal(c.game.called, undefined);
  c.place({ x: 0.2, y: -0.6 });
  assert.equal(c.screen, 'call');
  c.call('MR');
  c.reconsider('place');
  assert.equal(c.screen, 'place');
  c.place(cue);
  c.reconsider('call');
  assert.equal(c.screen, 'call');
  c.call('FR');
  assert.ok(c.userInput);
  c.stroke.feet = straightStart;
  c.stroke.toggleAim();
  c.stroke.press(0);
  c.release(755);
  await nextTurn();
  assert.equal(c.game.winner, null);
  finishStroke();
  assert.equal(c.screen, 'end');
  assert.equal(c.game.winner, 'player');
  assert.equal(shots.length, 2);
  assert.equal(c.game.shots, 2);
  assert.match(c.game.last, /指定远右底袋 · 黑八进远右底袋/);
  c.rematch();
  assert.equal(c.screen, 'player');
  assert.equal(c.history.length, 0);
});
test('failed NPC simulation does not count a foul and retries the exact shot without replanning', async () => {
  let plans = 0;
  const attempts = [];
  const { c } = controller({
    plan: async () => {
      plans++;
      return { shot: normal, elevation: 0 };
    },
    play: async (balls, shot) => {
      attempts.push(shot);
      if (attempts.length === 1) throw new Error('temporary');
      return engine.play(balls, shot);
    },
  });
  c.start('duel', 'npc');
  c.tick(0, 1);
  await nextTurn();
  c.tick(0, 2.25);
  await nextTurn();
  assert.equal(c.screen, 'error');
  assert.equal(c.game.shots, 0);
  c.retry();
  await nextTurn();
  assert.equal(c.screen, 'rolling');
  assert.equal(plans, 1);
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0], attempts[1]);
});
test('long reach switches support without changing the shot; regular break stays in the side view', () => {
  assert.ok(stanceDepth(rack[0], 0) < 1.25);
  assert.ok(stanceDepth({ x: 0, y: 0.65 }, 0) > 1.25);
  for (let i = 0; i < 24; i++)
    assert.ok(Number.isFinite(stanceDepth({ x: 0.25, y: -0.77 }, (Math.PI * i) / 12)));
});
test('hand and rest slide clear of a ball on the support line for mirrored and rotated stances', () => {
  for (const yaw of [0, Math.PI / 2, -Math.PI, 0.83]) {
    const cue = { id: 0, x: 0, y: 0 };
    const block = { id: 5, x: -Math.sin(yaw) * 0.261, y: -Math.cos(yaw) * 0.261 };
    for (const rest of [true, false]) {
      const pick = (balls) => bridgeReach(cue, balls, yaw, 0, 0.026, 1, 0.235, rest);
      assert.equal(pick([cue]), 0.235);
      assert.ok(pick([cue, block]) > 0.235 + (rest ? 0.04 : 0.1));
    }
  }
});
test('all 12 recordings are distinct mono PCM with headroom; author and license ship with the game', () => {
  const folder = new URL('../src/sounds/', import.meta.url);
  const samples = [
    'cue-low',
    'cue-mid',
    'cue-high',
    'rail',
    'rack',
    'pocket',
    ...['soft', 'mid', 'hard'].flatMap((s) => ['click-' + s, 'click-' + s + '2']),
  ];
  const files = readdirSync(folder).filter((f) => f.endsWith('.wav'));
  assert.deepEqual(files.sort(), samples.map((s) => s + '.wav').sort());
  const waves = new Set();
  for (const file of files) {
    const data = readFileSync(new URL(file, folder));
    assert.equal(data.toString('ascii', 0, 4), 'RIFF');
    assert.equal(data.toString('ascii', 8, 12), 'WAVE');
    assert.equal(data.readUInt16LE(20), 1);
    assert.equal(data.readUInt16LE(22), 1);
    assert.equal(data.readUInt32LE(24), 44100);
    assert.equal(data.readUInt16LE(34), 16);
    assert.equal(data.readUInt32LE(40), data.length - 44);
    let peak = 0;
    for (let i = 44; i < data.length; i += 2) peak = Math.max(peak, Math.abs(data.readInt16LE(i)));
    assert.ok(peak > 20000 && peak < 32200, file);
    waves.add(data.toString('base64'));
  }
  assert.equal(waves.size, 12);
  for (const path of ['../index.html', '../public/licenses/CREDITS.md']) {
    const text = readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.match(text, /jtroan\/sounds\/241373/);
    assert.match(text, /creativecommons.org\/licenses\/by\/3\.0\//);
  }
});

test('10 seeded self-play racks: both sides use the same referee and kernel, through a final result', (t) => {
  let shots = 0,
    fouls = 0;
  const streaks = [];
  for (const seed of [1, 123, 235123, 6578, 200342, 555, 902, 42358, 567567, 857997]) {
    const g = new Duel(rack, 'player', seed);
    let prev = null,
      run = 0,
      longest = 0;
    for (let step = 0; step < 80 && !g.winner; step++) {
      if (g.pending) {
        const choice = chooseForMark(g);
        assert.ok(g.pending.options.includes(choice));
        g.choose(choice);
        continue;
      }
      if (g.headSpotOptions.length) g.requestSpot(g.headSpotOptions[0]);
      const copy = structuredClone(g.snapshot),
        p = planShot(g.snapshot, engine);
      assert.deepEqual(g.snapshot, copy);
      assert.equal(!!p.called, g.needsCall);
      assert.equal(!!p.place, g.needsPlacement);
      if (p.place) g.place(p.place);
      if (p.called) g.call(p.called);
      if (p.safety) g.declareSafety(true);
      assert.ok(g.ready);
      assert.equal(g.balls[0].id, 0);
      assert.ok(Number.isFinite(p.shot.yaw) && p.shot.power > 0 && p.shot.power <= 1);
      const who = g.turn;
      const played = engine.play(g.balls, p.shot);
      assert.equal(played.elevation, p.elevation);
      assert.ok(played.duration > 0);
      const line = g.settle(played);
      assert.ok(line.length > 0);
      assert.equal(g.called, undefined);
      if (line.includes('犯规')) fouls++;
      shots++;
      run = prev === who ? run + 1 : 1;
      prev = who;
      longest = Math.max(longest, run);
      assert.equal(g.balls.length, new Set(g.balls.map((b) => b.id)).size);
      if (!g.winner && !g.pending) assert.ok(g.balls.some((b) => b.id === 8));
    }
    assert.ok(g.winner === 'player' || g.winner === 'npc', `seed ${seed} did not finish`);
    assert.equal(g.ready, false);
    assert.ok(g.shots > 0);
    streaks.push(longest);
  }
  t.diagnostic(`${shots} shots, ${fouls} foul notices, longest turn by rack ${streaks.join(', ')}`);
});
