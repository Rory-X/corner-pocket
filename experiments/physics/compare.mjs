// Node 24. Benchmarks public APIs including input conversion and JSON overhead,
// not frame rendering. The only pass/fail assertions for numerical realism are
// directional sanity checks. Measured differences are reported, never tuned away.
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { engines, simulate, measure, breakFixture } from './adapters.mjs';
import { decide } from '../../docs/spec/rules.mts';
import { table } from '../../docs/architecture/contract.mts';

const D = 2 * table.radius;
const yAxis = Math.PI / 2;
const n = (x) => Number(x.toFixed(6));
const checkCall = (fixture, result, group, calledPocket, breaking = false) =>
  decide(
    {
      breaking,
      group,
      calledPocket,
      objects: fixture.p.slice(1).map(([id]) => id),
    },
    result.trace,
  );
const digest = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex');
const racks = Array.from({ length: 100 }, (_, i) => breakFixture(i + 1));
const ordinary = {
  p: [
    [0, -0.3, 0],
    [8, 0.4, 0],
  ],
  phi: 0,
  v: 2,
};
const summary = {
  node: process.version,
  cpu: cpus()[0]?.model.trim(),
  engines,
  distinctRackPositions: new Set(racks.map((s) => digest(s.p.map(([, x, y]) => [x, y])))).size,
  results: {},
};

function reportFor(id) {
  const gaps = [0.2, 0.39, 0.9];
  const drawMm = gaps.map((gap) => {
    // Aim along the diagonal into FR so the object cannot return off the end rail.
    const phi = Math.atan2(2, 1),
      dx = Math.cos(phi),
      dy = Math.sin(phi);
    const p = [
      [0, -0.2, -0.4],
      [3, -0.2 + dx * (gap + D), -0.4 + dy * (gap + D)],
    ];
    const res = measure(id, { p, phi, v: 2, top: -0.25 });
    assert.deepEqual(res.first, [3]);
    assert.ok(res.trace.events.some((e) => e.kind === 'down' && e.ball === 3 && e.pocket === 'FR'));
    assert.equal(res.trace.events.filter((e) => e.kind === 'hit').length, 1);
    assert.equal(res.trace.events.filter((e) => e.kind === 'down' && e.ball === 0).length, 0);
    const [, x, y] = res.final[0];
    return n(1000 * ((x + 0.2) * dx + (y + 0.4) * dy - gap));
  });
  assert.ok(drawMm[0] < 0 && Math.abs(drawMm[1]) < 2 && drawMm[2] > 0);
  const side = [-0.28, 0.28].map((offset) => {
    const r = measure(id, { p: [[0, 0, 0]], phi: yAxis, v: 1.4, side: offset });
    assert.equal(r.trace.events[0]?.kind, 'rail');
    return { initialDeflectionDeg: n(r.launchDeg), endXmm: n(1000 * r.final[0][1]) };
  });
  assert.ok(side[0].endXmm * side[1].endXmm < 0 && Math.abs(side[0].endXmm + side[1].endXmm) < 0.1);
  const calls = [];
  for (const [name, x, y] of [
    ['HL', -1, -2],
    ['HR', 1, -2],
    ['ML', -1, 0],
    ['MR', 1, 0],
    ['FL', -1, 2],
    ['FR', 1, 2],
  ]) {
    const phi = Math.atan2(y, x);
    const ball = (number, dist) => [
      number,
      x * 0.635 - dist * Math.cos(phi),
      y * 0.635 - dist * Math.sin(phi),
    ];
    const shot = { p: [ball(0, 0.4), ball(8, 0.17)], phi, v: 1.5, top: -0.25 };
    const res = measure(id, shot);
    assert.deepEqual(checkCall(shot, res, 'solid', name), { action: 'win' });
    assert.deepEqual(checkCall(shot, res, 'solid', name === 'FL' ? 'FR' : 'FL'), {
      action: 'loss',
      reason: 'wrong-pocket',
    });
    calls.push(name);
  }
  const fallen = (r) => r.trace.events.filter((e) => e.kind === 'down').map((e) => e.ball);
  const both = measure(id, ordinary);
  assert.deepEqual(fallen(both), [8, 0]);
  const scratch = checkCall(ordinary, both, 'solid', 'MR');
  assert.deepEqual(scratch, { action: 'loss', reason: 'scratch' });
  const finalPair = {
    p: [
      [0, -0.3, 0],
      [3, 0.15, 0],
      [8, 0.42, 0],
    ],
    phi: 0,
    v: 2,
    top: 0.34,
  };
  const lastTwo = measure(id, finalPair);
  assert.deepEqual(fallen(lastTwo), [8, 3]);
  const early = checkCall(finalPair, lastTwo, 'solid');
  assert.deepEqual(early, { action: 'loss', reason: 'early-eight' });
  const mixed = {
    ...finalPair,
    p: [
      [0, -0.3, 0],
      [3, 0.15, 0],
      [12, 0.42, 0],
      [8, 0.32, 0.76],
    ],
  };
  const mixedShot = measure(id, mixed);
  assert.deepEqual(fallen(mixedShot), [12, 3]);
  const mix = checkCall(mixed, mixedShot, null);
  assert.deepEqual(mix, { action: 'choose-group' });
  const block = {
    p: [
      [0, 0, -0.5],
      [3, 0, 0.4],
      [12, 0.051, 0.1],
      [8, 0.41, 0.74],
    ],
    phi: yAxis,
    v: 1.5,
  };
  const blocked = measure(id, block);
  assert.deepEqual(blocked.first, [12]);
  assert.deepEqual(checkCall(block, blocked, 'solid'), { action: 'hand', reason: 'wrong-first' });

  // An exact split with two identical object balls. Exchanging only their labels
  // should NOT steer the white ball. Include a resting 8 to feed our house referee.
  const split = [-1, 1].map((sign) => {
    const shot = {
      p: [
        [0, 0, -0.5],
        [3, sign * 0.6 * D, 0],
        [12, -sign * 0.6 * D, 0],
        [8, 0.52, 0.8],
      ],
      phi: yAxis,
      v: 2,
    };
    const res = measure(id, shot);
    assert.deepEqual(res.first, [3, 12]);
    // Stripe shooter: accepting only the 3 would cause a false wrong-first foul.
    const ruling = checkCall(shot, res, 'stripe');
    assert.deepEqual(ruling, { action: 'pass' });
    return {
      ball3: sign < 0 ? 'left' : 'right',
      endXmm: n(1000 * res.final[0][1]),
      rawFirst: res.rawFirst,
      directFirst: res.first,
      action: ruling.action,
    };
  });
  const nearSplit = [-1, 1].map((sign) => {
    // A small real offset breaks symmetry. Do not silently forgive an illegal hit.
    const shot = {
      p: [
        [0, sign * 0.0001, -0.5],
        [3, -0.6 * D, 0],
        [12, 0.6 * D, 0],
        [8, 0.52, 0.8],
      ],
      phi: yAxis,
      v: 2,
    };
    const res = measure(id, shot);
    assert.deepEqual(res.first, sign < 0 ? [3] : [12]);
    const ruling = checkCall(shot, res, 'stripe');
    assert.equal(ruling.action, sign < 0 ? 'hand' : 'pass');
    return { offsetMm: sign * 0.1, directFirst: res.first, action: ruling.action };
  });
  const chain = measure(id, {
    p: [
      [0, 0, -0.5],
      [3, 0, 0],
      [12, 0, D],
    ],
    v: 2,
    phi: yAxis,
  });
  assert.deepEqual(chain.first, [3]); // post-state participants are not all first hits
  // Selected side-break regression cases found separately. Not part of the 100
  // centre breaks below. These probe rulings, not an estimated probability.
  const sides = [
    { seed: 21, x: 0.46, phi: 1.8872448008826221, top: -0.12, side: 0.05, v: 7.48 },
    { seed: 95, x: 0.34, phi: 1.8319434049567962, top: -0.04, side: 0, v: 8 },
  ].map(({ seed, x, ...stroke }) => {
    const f = { ...breakFixture(seed), ...stroke };
    f.p[0][1] = x;
    const r = measure(id, f);
    return { seed, fallen: fallen(r), ruling: checkCall(f, r, null, undefined, true) };
  });
  const example = sides.find((s) => s.fallen.includes(8));
  assert.deepEqual(example?.ruling, {
    action: 'break-eight',
    choices: ['spot-continue', 'shooter-break'],
  });
  const repeated = [],
    problems = [],
    fallbackSeeds = [],
    eightOnBreak = [];
  let maxOverlap = 0;
  for (const f of racks) {
    try {
      const a = measure(id, f),
        b = measure(id, f);
      const first = f.p[1][0];
      assert.deepEqual(a.first, [first]);
      const verdict = checkCall(f, a, null, undefined, true);
      if (verdict.action.startsWith('break-eight')) eightOnBreak.push([f.seed, verdict.action]);
      if (a.fallbacks) fallbackSeeds.push([f.seed, a.fallbacks]);
      const gone = new Set(
        a.trace.events.filter((e) => e.kind === 'down' || e.kind === 'off').map((e) => e.ball),
      );
      const rest = a.final.filter(([i]) => !gone.has(i));
      for (let i = 0; i < rest.length; i++)
        for (let j = 0; j < i; j++) {
          maxOverlap = Math.max(
            maxOverlap,
            D - Math.hypot(rest[i][1] - rest[j][1], rest[i][2] - rest[j][2]),
          );
        }
      assert.equal(digest(a), digest(b));
      repeated.push(digest(a));
    } catch (error) {
      problems.push({ seed: f.seed, error: error.message });
    }
  }
  return {
    drawMm,
    side,
    calls,
    scratch,
    early,
    mix,
    sides,
    blockingFirst: blocked.first,
    split,
    nearSplit,
    splitDriftMm: n(Math.abs(split[0].endXmm - split[1].endXmm)),
    chain: { participants: chain.participants, directFirst: chain.first },
    breaks: {
      settledAndRepeated: repeated.length,
      aggregateHash: digest(repeated),
      maxOverlapMm: n(maxOverlap * 1000),
      fallbackSeeds,
      eightOnBreak,
      problems,
    },
  };
}

for (const id of Object.keys(engines)) summary.results[id] = reportFor(id);
// Public simulation API only. Interleave engines, never include builds, sampler or referee.
function benchmark(fixtures, rounds) {
  const samples = { ob: [], bp: [] };
  for (let i = 0; i < rounds; i++) {
    const shot = fixtures[i % fixtures.length];
    for (const id of i % 2 ? ['ob', 'bp'] : ['bp', 'ob']) {
      const t = performance.now();
      const { r } = simulate[id](shot);
      const elapsed = performance.now() - t;
      assert.ok(
        !r.error && r.events.length && (id === 'ob' ? r.events.at(-1).kind === 'Rest' : r.settled),
      );
      samples[id].push(elapsed);
    }
  }
  return Object.fromEntries(
    Object.entries(samples).map(([id, list]) => {
      list.sort((a, b) => a - b);
      const q = (p) => n(list[Math.ceil(list.length * p) - 1]);
      return [id, { runs: list.length, p50ms: q(0.5), p95ms: q(0.95) }];
    }),
  );
}
// Preserve the spread instead of choosing the fastest run.
summary.warmRounds = Array.from({ length: 3 }, () => ({
  twoBalls: benchmark([ordinary], 200),
  break16: benchmark(racks, 100),
}));
console.log(JSON.stringify(summary, null, 2));
if (Object.values(summary.results).some((r) => r.breaks.problems.length)) process.exitCode = 1;
