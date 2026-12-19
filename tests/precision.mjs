import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { Practice } from '../src/game/practice.ts';
import { tipLabel, nudge, moveTip } from '../src/game/aim.ts';
import { R, layout } from '../src/game/constants.ts';
initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup();
const normal = { yaw: 0, tipRight: 0, tipUp: 0, power: 0.5 };
function close(x, y, tol = 1e-6) {
  assert.ok(Math.abs(x - y) < tol, `${x} vs ${y} : ${tol}`);
}

test('tip control: Shift+F gives quarter steps, respects circular boundary and never snaps to a shot', () => {
  const p = moveTip(normal, 42, -78, true),
    q = moveTip(normal, 42, -78, false);
  close(p.tipUp, q.tipUp / 4);
  close(p.tipRight, q.tipRight / 4);
  assert.equal(tipLabel(p), '高杆 · 右塞');
  assert.equal(tipLabel(moveTip(p, -230, 220, true)), '低杆 · 左塞');
  assert.equal(tipLabel(normal), '中杆');
  const edge = moveTip(normal, 1800, -1900, false);
  close(Math.hypot(edge.tipRight, edge.tipUp), 0.5);
  assert.equal(edge.yaw, normal.yaw);
  const s = new Practice(setup);
  s.toggleAim();
  const press = (name, tip, fine) => {
    const d = nudge(name, tip);
    if (d) s.move(d.dx, d.dy, !tip || fine, tip);
  };
  press('ArrowUp', false);
  press('ArrowRight', false);
  close(s.aim.yaw, 0.000145);
  press('ArrowLeft', false);
  close(s.aim.yaw, 0);
  press('ArrowDown', true);
  press('ArrowRight', true, true);
  close(s.aim.tipUp, -0.02);
  close(s.aim.tipRight, 0.005);
  const aim = { ...s.aim };
  s.peek(true);
  press('ArrowUp', true);
  s.peek(false);
  s.press(720);
  press('ArrowRight', false);
  press('ArrowDown', true);
  assert.deepEqual(s.aim, aim);
  s.cancel();
  assert.deepEqual(s.aim, aim);
  s.center();
  assert.equal(tipLabel(s.aim), '中杆');
});
test('a single fine nudge invalidates an almost tangent first hit, even under 0.01 degree', () => {
  const s = new Practice(setup);
  s.install([
    { id: 0, x: 0, y: -0.7 },
    { id: 5, x: 2 * R - 0.000045, y: 0.18 },
  ]);
  s.toggleAim();
  const show = () => {
    const q = s.takePreview();
    const g = engine.preview(q.data.balls, q.data.shot);
    s.acceptPreview(q.id, g);
    return g.first;
  };
  assert.deepEqual(show(), [5]);
  assert.ok(s.aligned);
  s.move(-1, 0, true, false);
  assert.ok(!s.aligned);
  assert.deepEqual(show(), []);
  s.move(1, 0, true, false);
  assert.ok(!s.aligned);
  assert.deepEqual(show(), [5]);
  s.move(1, 0, true, true);
  assert.ok(!s.aligned);
});
test('the short direction ribbon ends at the next ball or rail; no line through a frozen pack', () => {
  const strike = (gap) =>
    engine.preview(
      [
        { id: 0, x: 0, y: -0.68 },
        { id: 6, x: 0, y: 0 },
        { id: 11, x: 0, y: 2 * R + gap },
      ],
      normal,
    );
  const crowded = strike(0.012);
  assert.deepEqual(crowded.first, [6]);
  close(crowded.outgoing.stub, 0.012, 0.00015);
  assert.equal(strike(0.0002).outgoing, null);
  assert.ok(strike(0.6).outgoing.stub <= 2.19 * R);
  const edge = engine.preview(
    [
      { id: 0, x: 0.1, y: 0.411 },
      { id: 7, x: 0.1, y: 1.226 },
    ],
    normal,
  );
  assert.deepEqual(edge.first, [7]); // The raised nose contacts above the equator, not at the full horizontal radius.
  const rail = setup.geometry.linear.find((s) => s.p1.y === 1.27 && s.p2.y === 1.27);
  const offset = Math.sqrt(R * R - (rail.height - R) ** 2);
  close(edge.outgoing.stub, rail.p1.y - offset - 1.226, 0.00012);
  assert.equal(engine.preview(setup.rack, normal).outgoing, null);
});
function at(record, t, id = 0) {
  const stride = 7 * record.ids.length,
    n = record.frames.length / stride - 1;
  const i = Math.round(Math.min(1, t / record.duration) * n) * stride + record.ids.indexOf(id) * 7;
  return { x: record.frames[i], y: record.frames[i + 1] };
}
test('side spin: mirrored cuts and rebounds at three powers; no cushion prediction in the HUD', () => {
  for (const power of [0.42, 0.5, 0.62])
    for (const angle of [0, 0.14]) {
      const run = (a, s) => {
        const record = engine.play([{ id: 0, x: 0, y: -0.51 }], {
          ...normal,
          power,
          yaw: a,
          tipRight: s,
        });
        const first = record.events[0];
        assert.equal(first.kind, 'rail');
        assert.deepEqual(record.guide.first, []);
        assert.equal(record.guide.outgoing, null);
        const hit = record.guide.path.at(-1),
          after = at(record, first.t + 0.12);
        close(hit.y, 1.27 - R, 0.0003);
        assert.ok(after.y < hit.y);
        return { hit, dx: after.x - hit.x, dy: after.y - hit.y };
      };
      const right = run(angle, 0.4),
        left = run(-angle, -0.4),
        neutral = run(angle, 0);
      close(right.hit.x, -left.hit.x, 0.00001);
      close(right.dx, -left.dx, 0.00015);
      close(right.dy, left.dy, 0.00015);
      assert.ok(right.hit.x < neutral.hit.x && right.dx > neutral.dx);
    }
});
test('100 seeded strokes: preview/shot equivalence, ordered events, finite motion and separated final balls', (t) => {
  let seed = 0x72957031;
  function rng() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  let hits = 0,
    rails = 0,
    pots = 0;
  let maxFrameError = 0;
  for (let i = 0; i < 100; i++) {
    const balls = layout(i % 5 === 0 ? 'break' : i % 3 === 0 ? 'straight' : 'drill', setup.rack);
    const a = rng() * Math.PI * 2,
      r = rng() * 0.493;
    const shot = {
      yaw: (rng() - 0.5) * (i % 5 === 0 ? 0.059 : 1.67),
      power: 0.11 + rng() * 0.887,
      tipRight: r * Math.sin(a),
      tipUp: r * Math.cos(a),
    };
    const before = structuredClone(balls),
      preview = engine.preview(balls, shot),
      record = engine.play(balls, shot);
    assert.deepEqual(preview, record.guide);
    assert.deepEqual(balls, before);
    assert.ok(record.frames.every(Number.isFinite) && record.duration > 0 && record.duration < 120);
    assert.ok(
      record.events.every(
        (e, j, arr) => e.t >= 0 && e.t <= record.duration && (!j || e.t >= arr[j - 1].t - 1e-7),
      ),
    );
    const first = record.events[0];
    if (first?.kind === 'hit') {
      hits++;
      const firstIds = record.events
        .filter((e) => e.batch === first.batch && e.kind === 'hit' && (!e.a || !e.b))
        .map((e) => e.a || e.b);
      assert.deepEqual(new Set(firstIds), new Set(preview.first));
    } else assert.deepEqual(preview.first, []);
    if (preview.outgoing) assert.ok(preview.outgoing.stub <= 2.19 * R);
    for (const e of record.events)
      if (e.kind === 'rail') rails++;
      else if (e.kind === 'down') pots++;
    for (const [k, b] of record.final.entries()) {
      const last = at(record, record.duration, b.id);
      maxFrameError = Math.max(maxFrameError, Math.hypot(b.x - last.x, b.y - last.y));
      assert.ok(Math.abs(b.x) < 0.75 && Math.abs(b.y) < 1.36);
      for (let j = 0; j < k; j++)
        assert.ok(Math.hypot(b.x - record.final[j].x, b.y - record.final[j].y) > 2 * R - 0.0001);
    }
  }
  assert.ok(maxFrameError < 0.0001 && hits > 25 && rails > 80 && pots > 1);
  t.diagnostic(
    `${hits} ball-first shots, ${rails} rail/jaw events, ${pots} pots, worst last-frame error ${(maxFrameError * 1000).toFixed(6)} mm`,
  );
});
