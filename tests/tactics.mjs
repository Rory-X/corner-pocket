import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { analyseTurn, planShot, searchLimit } from '../src/game/npc.ts';
import { judge, onEight, canPlace, placeWhite } from '../src/game/duel.ts';
import { layout } from '../src/game/constants.ts';
initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  { rack } = engine.setup();
const base = { breaking: false, group: 'solid', player: 'npc', seed: 34, hand: null };
const ball = (id, x, y) => ({ id, x, y });
const screened = [ball(0, 0, -0.65), ball(1, 0, 0.33), ball(8, -0.27, 0.2), ball(11, 0, -0.31)];
const bank = [
  ball(0, 0.19, -0.235),
  ball(1, 0.163, -1.153),
  ball(8, -0.285, -0.389),
  ball(11, -0.149, 0.933),
  ball(13, -0.413, -0.085),
];
function plan(balls, overrides = {}) {
  const t = { ...base, balls, ...overrides },
    copy = structuredClone(t);
  const traces = [];
  let finalCheck;
  const analysed = analyseTurn(t, {
    trial(b, s) {
      assert.ok(!finalCheck);
      traces.push({ balls: b, shot: s });
      return engine.trial(b, s);
    },
    clearance(b, s) {
      assert.ok(!finalCheck);
      finalCheck = s;
      return engine.clearance(b, s);
    },
  });
  assert.deepEqual(t, copy);
  assert.equal(analysed.stats.trials, traces.length);
  assert.ok(traces.length <= searchLimit);
  assert.deepEqual(analysed.plan.shot, finalCheck);
  const { called, shot, place, elevation } = analysed.plan;
  const start = place ? placeWhite(t.balls, place, t.hand) : t.balls;
  const out = engine.play(start, shot);
  assert.equal(elevation, out.elevation);
  assert.equal(!!called, onEight(t.group, start));
  return {
    ...analysed,
    traces,
    out,
    verdict: judge({ ...t, balls: start, called, safety: analysed.plan.safety }, out),
  };
}

test('one-ply geometry is not a second shot: actual follow-up trials use a fresh table, no persisted hand', () => {
  const straight = layout('straight', rack);
  const p = plan(straight, { seed: 0 });
  assert.equal(p.verdict.action, 'continue');
  assert.equal(p.followup, 'win');
  assert.ok(p.stats.continuations > 0);
  const second = p.traces.filter((row) => row.balls.length === 2);
  assert.ok(second.length);
  assert.ok(second.every((row) => row.balls.every((b) => b.id === 0 || b.id === 8)));
  assert.ok(
    second.some((row) =>
      engine.trial(row.balls, row.shot).events.some((e) => e.kind === 'down' && e.ball === 8),
    ),
  );
  assert.deepEqual(planShot({ ...base, balls: straight, seed: 0 }, engine), p.plan);
  assert.deepEqual(Object.keys(p.plan).sort(), ['called', 'elevation', 'place', 'shot']);
});
test('do not reroll a miss or scratch after execution noise; a blocked pose is retried only as its clean plan', () => {
  const straight = layout('straight', rack),
    p = plan(straight, { seed: 1 });
  assert.equal(p.followup, 'win');
  assert.equal(p.verdict.action, 'hand');
  assert.ok(p.out.events.some((e) => e.kind === 'down' && e.ball === 0));
  const calls = [];
  let checks = 0;
  const clean = planShot(
    { ...base, balls: straight, seed: 1 },
    {
      trial(b, s) {
        calls.push(s);
        return engine.trial(b, s);
      },
      clearance() {
        checks++;
        throw Error('test clearance failure');
      },
    },
  );
  assert.equal(checks, 1);
  assert.equal(calls.length, p.stats.trials);
  assert.ok(calls.includes(clean.shot));
  assert.notDeepEqual(clean.shot, p.plan.shot);
});
test('blocked straight line: kick to first contact off a real cushion then reach a rail legally', () => {
  const p = plan(screened);
  assert.equal(p.play, 'escape');
  assert.ok(p.stats.escape > 0);
  assert.equal(p.out.events[0].kind, 'rail');
  assert.equal(p.out.events[0].ball, 0);
  const first = p.out.events.find((e) => e.kind === 'hit');
  assert.equal(first.a || first.b, 1);
  assert.equal(p.verdict.action, 'pass');
  assert.equal(p.out.guide.first.length, 0);
});
test('bank: object cushion contact precedes pocket, not a disguised direct pot', () => {
  const p = plan(bank, { seed: 0 });
  const rail = p.out.events.find((e) => e.kind === 'rail' && e.ball === 1),
    pot = p.out.events.find((e) => e.kind === 'down' && e.ball === 1);
  assert.equal(p.play, 'bank');
  assert.ok(p.stats.bank > 0);
  assert.ok(rail && pot && rail.t < pot.t);
  assert.equal(p.verdict.action, 'continue');
});
test('containment and opponent response are tested under the other group and the same kernel', () => {
  const balls = [
    ball(0, -0.237, 0.247),
    ball(1, 0.36, -0.536),
    ball(8, -0.149, -1.106),
    ball(11, 0.44, -0.817),
    ball(13, -0.251, -1.081),
  ];
  const p = plan(balls);
  assert.equal(p.play, 'contain');
  assert.equal(p.plan.safety, true);
  assert.equal(p.verdict.action, 'pass');
  assert.ok(p.stats.replies > 0);
  const replies = p.traces.filter((t) => t.balls !== balls);
  assert.ok(
    replies.some((r) =>
      engine.trial(r.balls, r.shot).events.some((e) => e.kind === 'down' && [11, 13].includes(e.ball)),
    ),
  );
});
test('planner respects head string, fresh black calls and untouched open table', () => {
  const balls = [ball(8, 0.38, 0.78), ball(9, -0.44, 0.22), ball(11, 0.22, 0.31)];
  for (const hand of ['head', 'full']) {
    const p = plan(balls, { hand });
    assert.ok(canPlace(balls, p.plan.place, hand));
    assert.ok(p.plan.called);
  }
  const start = plan(rack, { breaking: true, group: null });
  assert.equal(start.stats.trials, 0);
  assert.equal(start.play, 'break');
  assert.ok(start.out.events.length > 4);
});

// Reproducible snookers, not a target foul quota. All legal direct lines are
// screened. The early fixtures have one legal target, the last six have several.
test('actual kick attempts include legal escapes and genuine ball-in-hand penalties', (t) => {
  const cases = [
    [ball(0, 0, -0.65), ball(1, 0, 0.33), ball(8, -0.27, 0.2), ball(11, 0, -0.31)],
    [
      ball(0, -0.12, -0.84),
      ball(1, 0.15, 0.71),
      ball(8, -0.29, 0.6),
      ball(11, -0.09, -0.68),
      ball(12, -0.4, -0.4),
    ],
    [
      ball(0, 0.29, -0.42),
      ball(1, -0.27, 0.91),
      ball(8, 0.33, 0.74),
      ball(11, 0.23, -0.28),
      ball(13, 0.47, 0.14),
    ],
    [
      ball(0, 0.41, 0.66),
      ball(1, -0.36, -0.97),
      ball(8, 0.07, -0.06),
      ball(11, 0.36, 0.55),
      ball(10, 0.47, 0.41),
    ],
    [ball(0, 0.21, 0.64), ball(1, 0.31, 0.03), ball(8, -0.29, -0.2), ball(11, 0.24, 0.46)],
    [
      ball(0, 0.1, -0.975),
      ball(1, 0.07, 0.98),
      ball(8, -0.27, 0.2),
      ball(11, 0.1, -0.87),
      ball(13, 0.238, -0.77),
    ],
    [
      ball(0, 0.23, -0.62),
      ball(1, 0.23, 0.1),
      ball(3, 0.17, 0.42),
      ball(7, 0.31, 0.72),
      ball(9, 0.23, -0.49),
      ball(12, -0.17, 0.21),
      ball(8, -0.4, 0.44),
    ],
    [
      ball(0, -0.31, 0.51),
      ball(1, 0.2, -0.26),
      ball(3, 0.3, -0.14),
      ball(10, -0.21, 0.38),
      ball(8, -0.03, -0.49),
    ],
    [
      ball(0, 0.1, 0.13),
      ball(1, 0.4, 0.4),
      ball(2, -0.26, 0.46),
      ball(11, 0.2, 0.22),
      ball(15, -0.05, 0.26),
      ball(8, -0.12, -0.41),
    ],
    [
      ball(0, -0.22, -0.29),
      ball(2, 0.11, 0.54),
      ball(5, 0.24, 0.73),
      ball(7, 0.31, 0.36),
      ball(8, -0.15, -0.16),
      ball(12, -0.52, 0.01),
    ],
    [
      ball(0, 0.31, 0.74),
      ball(2, 0.42, 0.11),
      ball(6, 0.32, -0.5),
      ball(7, 0.33, -0.4),
      ball(8, 0.32, 0.67),
      ball(15, -0.26, 0.46),
    ],
    [
      ball(0, -0.24, 0.51),
      ball(1, 0.03, -0.24),
      ball(4, 0.06, -0.63),
      ball(7, 0.07, -0.56),
      ball(8, -0.18, 0.35),
      ball(15, -0.3, -0.28),
      ball(12, 0.38, 0.13),
    ],
  ];
  const reasons = new Map();
  let fouls = 0,
    attempts = 0;
  for (const balls of cases) {
    for (let i = 0; i < 32; i++) {
      const turn = { ...base, balls, seed: 34 + i * 7907 };
      const { plan, play } = analyseTurn(turn, engine);
      assert.equal(play, 'escape');
      const out = engine.play(balls, plan.shot);
      const verdict = judge({ ...turn, called: plan.called, safety: plan.safety }, out);
      attempts++;
      if (verdict.action === 'hand') {
        fouls++;
        reasons.set(verdict.reason, 1 + (reasons.get(verdict.reason) ?? 0));
      }
    }
  }
  assert.ok(fouls > 0 && fouls < attempts);
  assert.ok(reasons.has('miss') && reasons.has('wrong-first') && reasons.has('no-rail'));
  t.diagnostic(
    `${fouls}/${attempts} screened shots gave ball in hand: ${JSON.stringify(Object.fromEntries(reasons))}`,
  );
});
