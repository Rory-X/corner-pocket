// Lab only. No renderer, UI, built-in game rules or asset pack from either project.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { table, cloth, pockets } from '../../docs/architecture/contract.mts';
import { loadFiles, revision } from './prepare.mjs';

const files = await loadFiles(); // offline, verifies both runtimes before the imports
const ob = await import('./.cache/open/pool_wasm.js');
const bp = await import('./node_modules/billiards-physics/dist/index.js');
ob.initSync({ module: files['pool_wasm_bg.wasm'] });
const base = JSON.parse(ob.new_rack_scenario('fifteen', 42n));
const cue = JSON.parse(ob.catalog_json()).cues.find((c) => c.id === 'standard').params;
const plain = bp.poolTable(9, {
  slide: cloth.slide,
  roll: cloth.roll,
  ballRestitution: cloth.restitution,
});
const R = table.radius;
const centerX = table.width / 2,
  centerY = table.length / 2;
const eps = 1e-7; // Timing grouping only for this experiment, not a frame interval.
for (const t of [base.system.table, plain]) {
  assert.equal(t.width, table.width);
  assert.equal(t.length, table.length);
}
assert.equal(plain.ballRadius, R);
assert.equal(base.system.balls[0].params.r, R);
function size(names) {
  const sum = (f) => names.reduce((a, k) => a + f(files[k]), 0);
  return { bytes: sum((b) => b.length), gzip9: sum((b) => gzipSync(b, { level: 9 }).length) };
}
export const engines = {
  ob: { revision, kernel: ob.kernel_version(), ...size(['pool_wasm.js', 'pool_wasm_bg.wasm']) },
  bp: {
    version: JSON.parse(
      readFileSync(new URL('./node_modules/billiards-physics/package.json', import.meta.url)),
    ).version,
    ...size(['index.js', 'physics.js', 'table.js']),
  },
};

// Force the SAME break positions into both runtimes (including micro-gaps). The two
// back corners must belong to different groups. Only swap ids, not ball centres.
export function breakFixture(seed) {
  const balls = JSON.parse(ob.new_rack_scenario('fifteen', BigInt(seed))).system.balls;
  const p = balls.map(
    ({
      id,
      state: {
        pos: { x, y },
      },
    }) => [id, x, id ? y : -0.68],
  );
  const back = p.slice(-5);
  assert.equal(p[5][1], 0);
  assert.equal(p[5][0], 8);
  const isSolid = ([id]) => id > 0 && id < 8;
  if (isSolid(back[0]) === isSolid(back[4])) {
    const other = p.find((b) => b[0] && b[0] !== 8 && isSolid(b) !== isSolid(back[0]));
    [other[0], back[4][0]] = [back[4][0], other[0]];
  }
  assert.notEqual(isSolid(back[0]), isSolid(back[4]));
  return { p, seed, v: 8, phi: Math.PI / 2 };
}

// Compare the same physical contact point (in radii) and resulting launch speed.
// OB takes cue-stick speed and tip centre, BP takes ball velocity and unit disk.
function scenario({ p, phi, v, side = 0, top = 0, seed = 42 }) {
  assert.ok(Math.hypot(side, top) <= 0.5 && v > 0 && p[0][0] === 0);
  const balls = p.map(([id, x, y]) => {
    const template = base.system.balls[0];
    const params = {
      ...template.params,
      m: table.mass,
      u_s: cloth.slide,
      u_r: cloth.roll,
      e_b: cloth.restitution,
    };
    return { id, params, state: { ...template.state, pos: { x, y, z: R } } };
  });
  const scale = 1 + cue.tip_radius / R;
  const v0 = (v * (1 + table.mass / cue.m + 2.5 * (side ** 2 + top ** 2))) / 2;
  return {
    system: { ...base.system, balls },
    shot: { theta: 0, phi, seed, v0, a: side * scale, b: top * scale },
    options: base.options,
  };
}
function openShot(s) {
  const raw = ob.simulate_json(JSON.stringify(scenario(s)));
  const r = JSON.parse(raw);
  if (r.error) throw new Error(r.error);
  return { raw, r };
}
function plainShot({ p, phi, v, side = 0, top = 0 }) {
  const sorted = p.slice().sort((a, b) => a[0] - b[0]);
  const balls = sorted.map(([, x, y], i) => bp.restingBall(i, x + centerX, y + centerY));
  const r = bp.simulate(plain, balls, v * Math.cos(phi), v * Math.sin(phi), {
    top: top / bp.TIP_REACH,
    side: side / bp.TIP_REACH,
  });
  return { sorted, r };
}
export const simulate = { ob: openShot, bp: plainShot };

// A contact cluster may contain a whole rack. A post-state is NOT proof of direct
// contact. For these stationary-start fixtures, inspect approach just before first hit.
function firstWitness(fixture, t, at) {
  const before = t > 0 ? at(Math.max(0, t - 1e-8)) : fixture.p;
  const [, x, y] = before[0];
  const prev = t > 0 ? at(Math.max(0, t - 2e-8))[0] : null;
  const dx = prev ? x - prev[1] : Math.cos(fixture.phi);
  const dy = prev ? y - prev[2] : Math.sin(fixture.phi);
  return before
    .slice(1)
    .filter(
      ([, bx, by]) =>
        Math.abs(Math.hypot(bx - x, by - y) - 2 * R) <= 2e-7 && (bx - x) * dx + (by - y) * dy > 0,
    )
    .map(([id]) => id)
    .sort((a, b) => a - b);
}
const obPockets = ['HL', 'ML', 'FL', 'HR', 'MR', 'FR'];
function openView({ r, raw }) {
  const events = [];
  for (const { t, kind: k, post } of r.events) {
    if (k.BallBall)
      events.push({
        kind: 'hit',
        t,
        a: k.BallBall.b1,
        b: k.BallBall.b2,
        participants: post.map((a) => a[0]),
      });
    else if (k.BallPocket)
      events.push({ kind: 'down', t, ball: k.BallPocket.ball, pocket: obPockets[k.BallPocket.pocket] });
    else if (k.BallOffTable) events.push({ kind: 'off', t, ball: k.BallOffTable.ball });
    else if (k.BallLinearCushion)
      events.push({
        kind: 'rail',
        t,
        ball: k.BallLinearCushion.ball,
        rail: `s${k.BallLinearCushion.seg}`,
      });
    else if (k.BallCircularCushion)
      events.push({
        kind: 'rail',
        t,
        ball: k.BallCircularCushion.ball,
        rail: `a${k.BallCircularCushion.arc}`,
      });
    else
      assert.ok(
        k === 'Rest' || k.BallTable || k.Transition || k.Strike,
        `unknown event ${JSON.stringify(k)}`,
      );
  }
  const state = r.events[0].post[0][1];
  const sampler = ob.WasmSampler.from_record_json(raw);
  const buf = new Float64Array(8 * r.initial.balls.length);
  return {
    events,
    settled: r.events.at(-1).kind === 'Rest',
    end: r.events.at(-1).t,
    vel: [state.vel.x, state.vel.y],
    spin: [state.avel.x, state.avel.y, state.avel.z],
    at(t) {
      sampler.sample_into(t, buf);
      return r.initial.balls.map((b, i) => [b.id, buf[8 * i], buf[8 * i + 1]]);
    },
    free() {
      sampler.free();
    },
    fallbacks: r.stats?.cluster_compliant_fallbacks ?? 0,
  };
}
function plainView({ sorted, r }) {
  const id = (i) => sorted[i][0];
  const events = r.events.map((e) => {
    const ball = id(e.ball),
      t = e.t;
    if (e.type === 'ball')
      return { kind: 'hit', t, a: ball, b: id(e.other), participants: [ball, id(e.other)] };
    if (e.type === 'pocket') return { kind: 'down', t, ball, pocket: pockets[e.pocket] };
    assert.equal(e.type, 'cushion');
    // Only the category is reported, not a segment. No frozen-rail ruling from this.
    return { kind: 'rail', t, ball, rail: e.jaw ? 'jaw-unknown' : 'line-unknown' };
  });
  const key = r.track.keys[0][0];
  return {
    events,
    settled: r.settled,
    end: r.track.duration,
    vel: [key[3], key[4]],
    spin: [key[5], key[6], key[8]],
    at: (t) => bp.sample(plain, r.track, t).map((b) => [id(b.id), b.x - centerX, b.y - centerY]),
    free() {},
    fallbacks: 0,
  };
}

export function measure(engine, fixture) {
  const result = simulate[engine](fixture);
  const view = engine === 'ob' ? openView(result) : plainView(result);
  try {
    const { at, events, vel, spin, end, settled, fallbacks } = view;
    assert.ok(settled && Number.isFinite(end));
    assert.ok(Math.abs(Math.hypot(...vel) - fixture.v) < 1e-8);
    const forward = (spin[1] * Math.cos(fixture.phi) - spin[0] * Math.sin(fixture.phi)) * R;
    assert.ok(Math.abs(forward - 2.5 * (fixture.top ?? 0) * fixture.v) < 1e-8);
    assert.ok(Math.abs(spin[2] * R - 2.5 * (fixture.side ?? 0) * fixture.v) < 1e-8);
    const launchDeg = ((Math.atan2(vel[1], vel[0]) - fixture.phi) * 180) / Math.PI;
    const final = at(end);
    assert.ok(final.flat().every(Number.isFinite));
    const hit = events.find((e) => e.kind === 'hit' && (!e.a || !e.b));
    const first = hit ? firstWitness(fixture, hit.t, at) : [];
    if (hit) assert.ok(first.includes(hit.a || hit.b), 'unresolved first contact');
    const rawFirst = hit
      ? events
          .filter((e) => e.kind === 'hit' && Math.abs(e.t - hit.t) < eps && (!e.a || !e.b))
          .map((e) => e.a || e.b)
      : [];
    // Distinguish a transitive contact chain from multiple *direct* contacts. The
    // trial is deliberately limited to non-frozen, stationary, level-start shots.
    if (hit)
      assert.ok(
        rawFirst.every((i) => first.includes(i)),
        'ambiguous contact batch',
      );
    const evidence = [];
    let batch = 0,
      anchor = -Infinity,
      previousTime = -Infinity;
    for (const e of events) {
      assert.ok(e.t >= 0 && e.t >= previousTime && Number.isFinite(e.t));
      previousTime = e.t;
      if (e.t - anchor > eps) {
        batch++;
        anchor = e.t;
      }
      const { t, participants, ...fact } = e;
      evidence.push({ batch, ...fact });
      if (e === hit)
        for (const id of first)
          if (!rawFirst.includes(id)) evidence.push({ batch, kind: 'hit', a: 0, b: id });
    }
    return {
      first,
      rawFirst,
      participants: hit?.participants ?? [],
      launchDeg,
      final,
      trace: { settled, events: evidence },
      fallbacks,
    };
  } finally {
    view.free();
  }
}
