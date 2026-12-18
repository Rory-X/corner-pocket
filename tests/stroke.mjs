import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { R, layout } from '../src/game/constants.ts';
import { Practice, drawAt } from '../src/game/practice.ts';
import { makeRimProbe, collarArc } from '../src/game/rim.ts';
import { planSupport } from '../src/render/stance.ts';
import { visualDraw, followThrough } from '../src/render/stroke.ts';
initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const e = createEngine(),
  setup = e.setup();
const normal = { yaw: 0, tipRight: 0, tipUp: 0, power: 0.52 };
const drill = layout('drill', setup.rack);
function plan(balls, shot = normal, npc = false) {
  const guide = e.preview(balls, shot);
  const p = planSupport(balls[0], balls, shot, guide.elevation, npc);
  const { x, y, z } = p.tip;
  assert.ok(Math.abs(Math.hypot(x, y - R, z) - R) < 1e-8);
  assert.ok(Math.abs(p.height - y - p.reach * Math.sin(guide.elevation)) < 1e-8);
  assert.ok(Math.abs(p.z - z - p.reach * Math.cos(guide.elevation)) < 1e-8);
  assert.ok(visualDraw(drawAt(1), p.reach) < p.reach);
  return p;
}
test('ordinary drill and break retain original full travel, planted bridge and exact first-contact result', () => {
  for (const balls of [drill, setup.rack])
    for (const npc of [false, true]) {
      const before = e.preview(balls, normal);
      const p = plan(balls, normal, npc);
      assert.ok(!p.rest && !p.rail && !p.closeUp);
      assert.equal(visualDraw(drawAt(1), p.reach), drawAt(1));
      assert.deepEqual(e.preview(balls, normal), before);
    }
});
test('close bridges sit on the cushion on four sides; shortened pullback stays monotonic', () => {
  for (const [x, y, yaw] of [
    [0.21, -1.23, 0],
    [-0.21, 1.23, Math.PI],
    [-0.595, 0.36, Math.PI / 2],
    [0.595, -0.36, -Math.PI / 2],
  ]) {
    const p = plan([{ id: 0, x, y }], { ...normal, yaw });
    assert.ok(p.rail && p.closeUp && !p.rest);
    assert.ok(p.z > 0.077 && p.z < 0.173);
    assert.ok(p.base > 0.045 && p.base < 0.048);
    assert.ok(visualDraw(drawAt(1), p.reach) < drawAt(1));
    assert.ok(visualDraw(drawAt(0.7), p.reach) < visualDraw(drawAt(1), p.reach));
    assert.equal(visualDraw(0, p.reach), 0);
  }
});
test('long reaches and obstructed support use the brass rest with no change to the commanded shot', () => {
  const a = Object.freeze({ ...normal, tipRight: 0.2 });
  for (const npc of [false, true]) assert.ok(plan([{ id: 0, x: 0, y: 0.64 }], a, npc).rest);
  const balls = [
    { id: 0, x: 0, y: -0.65 },
    { id: 8, x: -0.078, y: -0.87 },
    { id: 12, x: -0.082, y: -1.1 },
  ];
  assert.ok(plan(balls, normal).rest);
  assert.deepEqual(a, { ...normal, tipRight: 0.2 });
});
test('a cancelled power preview clears the contact marker, not the rail elevation', () => {
  const s = new Practice(setup);
  s.install([
    { id: 0, x: 0, y: -1.23 },
    { id: 5, x: 0, y: 0.1 },
  ]);
  s.toggleAim();
  const p = s.takePreview();
  const preview = e.preview(p.data.balls, p.data.shot);
  assert.ok(s.acceptPreview(p.id, preview) && s.aligned && s.elevation > 0.5);
  s.press(0);
  assert.ok(!s.aligned && s.elevation === preview.elevation);
  s.cancel();
  assert.ok(!s.aligned && s.elevation === preview.elevation);
  s.move(2, 0, true, false);
  const changed = s.takePreview();
  assert.equal(s.elevation, preview.elevation);
  s.acceptPreview(changed.id, null, true);
  assert.equal(s.elevation, preview.elevation);
  assert.equal(s.sight(15), null);
  s.toggleAim();
  s.install(drill);
  s.toggleAim();
  assert.notEqual(s.elevation, preview.elevation);
});
test('follow-through is bounded by the recorded white, contact time and cloth, with no second strike', () => {
  for (const power of [0.04, 0.31, 0.65, 0.95])
    for (const tipUp of [-0.47, 0, 0.45]) {
      const shot = { ...normal, power, tipUp };
      const record = e.play(drill, shot);
      const frames = record.frames.slice();
      const tip = plan(drill, shot).tip;
      assert.equal(followThrough(record, shot, power, 0), 0);
      const stride = 7 * record.ids.length;
      for (let i = 1; i < record.frames.length / stride; i++) {
        const t = (i * record.duration) / (record.frames.length / stride - 1);
        const draw = followThrough(record, shot, power, t);
        if (draw === null) break;
        assert.ok(draw <= 0 && draw >= -0.112);
        assert.ok(t + 0.085 < (record.events[0]?.t ?? Infinity));
        assert.ok(-draw <= record.frames[i * stride + 1] - record.frames[1] + 1e-7);
        assert.ok(tip.y + draw * Math.sin(record.elevation) >= 0.007 - 1e-7);
      }
      assert.equal(followThrough(record, shot, power, 0.18), null);
      assert.deepEqual(record.frames, frames);
    }
  const tight = e.play(
    [
      { id: 0, x: 0, y: -0.68 },
      { id: 3, x: 0, y: -0.619 },
    ],
    normal,
  );
  assert.equal(followThrough(tight, normal, normal.power, 0), null);
  const lag = e.lag({ ...normal, power: 0.31 }, { ...normal, power: 0.34 });
  assert.equal(followThrough(lag, normal, 0.31, 0), null);
});

test('all six pocket collars clear the tapered shaft, from preview through real follow-through', (t) => {
  const probe = makeRimProbe(setup.geometry);
  let tested = 0,
    nearest = Infinity;
  for (const { center, radius } of setup.geometry.pockets) {
    const white = { id: 0, x: Math.sign(center.x) * 0.604, y: Math.sign(center.y) * 1.23 };
    const inward = Math.atan2(white.x - center.x, white.y - center.y);
    const { phi, span } = collarArc(center);
    for (const yaw of [inward, inward - 0.15, inward + 0.15]) {
      for (const [tipUp, tipRight] of [
        [0, 0],
        [-0.46, 0],
        [0.42, 0.15],
        [0, -0.45],
      ]) {
        const shot = { ...normal, yaw, tipUp, tipRight };
        const pitch = e.clearance([white], shot);
        const plan = planSupport(white, [white], shot, pitch, false, probe);
        assert.ok(plan.rail && plan.pocket && !plan.rest && plan.closeUp);
        assert.equal(plan.elevation, pitch);
        if (yaw === inward && !tipUp && !tipRight) {
          assert.ok(pitch > 0.13 && pitch < 0.3);
          const preview = e.preview([white], shot);
          const record = e.play([white], shot);
          assert.equal(preview.elevation, pitch);
          assert.equal(record.elevation, pitch);
          assert.equal(e.trial([white], shot).elevation, pitch);
          assert.deepEqual(preview, record.guide);
        }
        const sx = Math.sin(yaw),
          sy = Math.cos(yaw);
        for (let k = 0; k <= 320; k++) {
          const a = phi + span * (k / 160 - 1);
          for (const r of [radius + 0.001, radius + 0.008, radius + 0.018]) {
            const dx = center.x + r * Math.cos(a) - white.x,
              dy = center.y + r * Math.sin(a) - white.y;
            const z = -sx * dx - sy * dy - plan.tip.z;
            if (z <= 0 || Math.abs(dx * sy - dy * sx - plan.tip.x) > 0.008) continue;
            const margin = (plan.tip.y - 0.045) * Math.cos(pitch) + z * Math.sin(pitch) - 0.008;
            nearest = Math.min(nearest, margin);
            assert.ok(margin > 0, `shaft crosses collar at ${yaw}`);
            tested++;
          }
        }
      }
    }
  }
  assert.ok(tested > 500);
  t.diagnostic(`${tested} shaft/collar probes, minimum normal gap ${(nearest * 1000).toFixed(2)} mm`);
});
