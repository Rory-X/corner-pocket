import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { Duel } from '../src/game/duel.ts';
import { color } from '../src/game/constants.ts';
import { TableController } from '../src/game/controller.ts';
import { pack, restore } from '../src/game/journal.ts';
import { ReplayDeck } from '../src/game/replay.ts';
import { ballIconMarkup } from '../src/ui/ball-icons.ts';
import { practiceBroadcast, shotFacts } from '../src/game/broadcast.ts';

initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup();
const api = {
  play: async (balls, shot) => engine.play(balls, shot),
  lag: async (a, b) => engine.lag(a, b),
};
const hit = (b) => ({ kind: 'hit', a: 0, b });
const down = (ball, pocket = 'FR') => ({ kind: 'down', ball, pocket });
const off = (ball) => ({ kind: 'off', ball });
const rail = (ball) => ({ kind: 'rail', ball, rail: 's8' });
function table(actor = 'player', group = 'solid') {
  const g = new Duel(setup.rack, actor);
  g.breaking = false;
  g.playerGroup = group;
  return g;
}
function settle(g, ...events) {
  const gone = new Set(events.filter((e) => e.kind === 'down' || e.kind === 'off').map((e) => e.ball));
  g.settle({
    events: events.map((e, i) => ({ batch: i, ...e })),
    final: g.balls.filter((b) => !gone.has(b.id)),
    crossedHead: false,
  });
  return g.lastBroadcast;
}

test('flat glyphs share the table colors and one numeral; both lag cues are unnumbered', () => {
  for (let n = 1; n <= 15; n++) {
    const icon = ballIconMarkup(n);
    assert.ok(icon.includes(`fill="${color[n > 8 ? n - 8 : n]}"`));
    assert.ok(icon.includes(`aria-label="${n === 8 ? '黑八' : `${n}号球`}"`));
    assert.equal(icon.includes('ballIcon--stripe'), n > 8);
    assert.equal(icon.includes('ballIcon--solid'), n < 8);
    assert.deepEqual(
      [...icon.matchAll(/<text [^>]+>(\d+)<\/text>/g)].map((m) => Number(m[1])),
      [n],
    );
    assert.equal(icon.includes('M16 27.2h8'), n === 6 || n === 9);
  }
  for (const n of [0, 16]) assert.doesNotMatch(ballIconMarkup(n), /<text/);
  assert.match(ballIconMarkup(16), /比球黄球/);
  for (const invalid of [-1, 17, 1.5, NaN, '<b>'])
    assert.throws(() => ballIconMarkup(invalid), RangeError);
});

test('a pot can continue or pass; detailed first contact, pocket and cushions stay in the log', () => {
  const g = table();
  assert.deepEqual(settle(g, hit(3), rail(3), down(3)), {
    tone: 'good',
    balls: [3],
    event: '入袋',
    next: '您继续击球',
  });
  assert.match(g.history[0], /首碰 3 号球 · 3 号球进远右底袋 · 碰库 1 次/);
  assert.deepEqual(settle(g, hit(4), down(12)), {
    tone: 'turn',
    balls: [12],
    event: '入袋',
    next: '轮到马克击球',
  });
  assert.deepEqual(settle(g, hit(9), down(14), down(9)), {
    tone: 'good',
    balls: [14, 9],
    event: '2 球入袋',
    next: '马克继续击球',
  });
  assert.deepEqual(settle(g, hit(11), rail(0)), {
    tone: 'turn',
    balls: [],
    event: '未进球',
    next: '轮到您击球',
  });
  assert.deepEqual(g.reports[0].icons, [11]);
  g.declareSafety(true);
  assert.deepEqual(settle(g, hit(4), down(4)), {
    tone: 'turn',
    balls: [4],
    event: '入袋',
    next: '轮到马克击球',
  });
  g.declareSafety(true);
  assert.equal(settle(g, hit(11), rail(0)).event, '防守完成');
});

test('break does not assign groups; the assigning shot alone names both sides from the player perspective', () => {
  for (const who of ['player', 'npc']) {
    const g = new Duel(setup.rack, who);
    assert.equal(settle(g, hit(1), down(1)).groups, undefined);
    const r = settle(g, hit(2), down(2));
    assert.equal(r.groups, who === 'player' ? '您打全色，马克打花色' : '您打花色，马克打全色');
    assert.equal(settle(g, hit(3), down(3)).groups, undefined);
    assert.equal(g.reports.filter((row) => row.result.groups).length, 1);
  }
});

test('mixed pots wait for the right chooser; a choice or concession cannot inherit old ball icons', () => {
  for (const actor of ['player', 'npc']) {
    const g = table(actor, null);
    const r = settle(g, hit(3), down(10), down(3));
    assert.deepEqual(r.balls, [10, 3]);
    assert.equal(r.next, actor === 'player' ? '请选择球组' : '马克选组');
    g.choose('stripe');
    assert.equal(
      g.lastBroadcast.event,
      actor === 'player' ? '您打花色，马克打全色' : '您打全色，马克打花色',
    );
    assert.deepEqual(g.lastBroadcast.balls, []);
    assert.equal(settle(g, hit(11), down(11)).groups, undefined);
    g.concede('player');
    assert.deepEqual(g.lastBroadcast.balls, []);
    assert.match(g.lastBroadcast.event, /认输/);
  }
});

test('fouls take precedence over pocketed balls, and preserve the full ruling in Tab', () => {
  const wrong = table();
  assert.deepEqual(settle(wrong, hit(11), down(3)), {
    tone: 'foul',
    balls: [11],
    event: '首碰犯规',
    next: '马克获自由球',
  });
  assert.match(wrong.history[0], /3 号球进远右底袋\n首碰错误，犯规/);
  assert.deepEqual(wrong.reports[0].icons, [11, 3]);
  for (const [e, why] of [
    [down(0), '母球落袋'],
    [off(0), '母球离台'],
  ]) {
    assert.deepEqual(settle(table('npc'), hit(9), down(9), e), {
      tone: 'foul',
      balls: [0],
      event: why,
      next: '您获自由球',
    });
    assert.equal(settle(new Duel(setup.rack), e).next, '马克获开球区自由球');
  }
  assert.equal(settle(table()).event, '未碰到目标球');
  assert.match(settle(table(), hit(3)).event, /未碰库/);
  assert.deepEqual(settle(table(), hit(3), off(4)).balls, [4]);
});

test('weak break and black on the break ask for a decision, not a rack winner', () => {
  for (const [facts, text, next] of [
    [[hit(1), rail(1)], /不足四颗/, '由马克选择'],
    [[hit(1), down(8)], /开球进黑八/, '请选择处理方式'],
    [[hit(1), down(8), down(0)], /开球进黑八，母球落袋/, '由马克选择'],
  ]) {
    const g = new Duel(setup.rack);
    const r = settle(g, ...facts);
    assert.match(r.event, text);
    assert.equal(r.next, next);
    assert.ok(g.pending && !g.winner);
  }
});

test('finish reports the actual winner and distinguishes the different black-eight losses', () => {
  for (const [outcome, why, who] of [
    [[down(8)], '黑八入袋', '您'],
    [[off(8)], '黑八离台', '马克'],
    [[down(8, 'ML')], '黑八进错球袋', '马克'],
    [[down(8), down(0)], '黑八入袋，母球落袋', '马克'],
  ]) {
    const g = table();
    g.balls = g.balls.filter((b) => !b.id || b.id >= 8);
    g.call('FR');
    const r = settle(g, hit(8), ...outcome);
    assert.equal(r.event, why);
    assert.equal(r.next, `${who}赢得本局`);
    assert.deepEqual(r.balls, outcome.length === 2 ? [8, 0] : [8]);
  }
  assert.equal(settle(table(), hit(3), down(3), down(8)).event, '提前打进黑八');
});

test('practice describes resets, misses and the last ball without inventing an opponent', () => {
  assert.equal(practiceBroadcast(shotFacts([down(0)]), false).event, '母球落袋，已复位');
  assert.equal(practiceBroadcast(shotFacts([off(0)]), false).event, '母球离台，已复位');
  assert.deepEqual(practiceBroadcast(shotFacts([]), false), {
    tone: 'info',
    balls: [],
    event: '未进球',
    next: '您继续击球',
  });
  assert.deepEqual(practiceBroadcast(shotFacts([down(8)]), true), {
    tone: 'good',
    balls: [8],
    event: '已清台',
    next: '按 R 重新摆球',
  });
});

test('one notice at rest; replay only shows verified results at the end and clears on scrub, restart and switch', async () => {
  const sent = [];
  const c = new TableController(setup, {
    ...api,
    begin() {},
    rest() {},
    unlock() {},
    notice: assert.fail,
    broadcast: (r) => sent.push(r),
  });
  c.start('drill');
  c.stroke.toggleAim();
  c.stroke.press(0);
  c.release(760);
  await flush();
  for (let i = 0; i < 4; i++) c.tick(0, 0.05);
  assert.equal(c.stroke.phase, 'follow');
  c.tick(0, c.stroke.record.duration);
  c.finish();
  assert.equal(sent.length, 0);
  assert.equal(c.clips[0].result, undefined);
  c.tick(0, 0.25);
  c.finish();
  c.finish();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].balls, [3]);
  const clip = c.clips[0];
  assert.equal(clip.result, sent[0]);
  const deck = new ReplayDeck(api);
  await deck.open([{ ...clip, stamp: 'invalid' }, clip], true);
  assert.equal(deck.result, undefined);
  deck.seek(deck.record.duration);
  assert.equal(deck.result, clip.result);
  deck.seek(deck.time - 0.01);
  assert.equal(deck.result, undefined);
  deck.seek(Math.floor(deck.length * 1000) / 1000);
  assert.equal(deck.time, deck.length);
  deck.toggle();
  assert.equal(deck.result, undefined);
  deck.advance(90);
  assert.equal(deck.result, clip.result);
  const loading = deck.select(0);
  assert.equal(deck.result, undefined);
  await loading;
  assert.ok(deck.error);
  assert.equal(deck.result, undefined);
  deck.close();
  assert.equal(deck.result, undefined);
  assert.equal(sent.length, 1);
  assert.equal(c.reports.length, 1);
  c.start('straight');
  assert.equal(c.reports.length, 0);
});

test('restoring a stroke derives the same broadcast but saves no UI strings', async () => {
  let save;
  const c = new TableController(setup, {
    ...api,
    begin() {},
    rest() {},
    unlock() {},
    notice() {},
    save: (b) => (save = pack(b)),
  });
  c.start('duel', 'player', 232);
  c.stroke.toggleAim();
  c.stroke.press(0);
  c.release(905);
  await flush();
  for (let i = 0; i < 4; i++) c.tick(0, 0.05);
  c.tick(0, c.stroke.record.duration + 0.3);
  c.finish();
  assert.doesNotMatch(save, /result|入袋|球|broadcast/);
  const replay = await restore(save, setup, api);
  assert.deepEqual(replay.clips[0].result, c.clips[0].result);
  assert.deepEqual(replay.game.reports, c.reports);
});
