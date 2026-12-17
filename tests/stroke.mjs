import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { R, layout } from '../src/game/constants.ts';
import { Practice, drawAt } from '../src/game/practice.ts';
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
