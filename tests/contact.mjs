import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group, Matrix4, Vector3 } from 'three';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { Practice } from '../src/game/practice.ts';
import { H, R, layout } from '../src/game/constants.ts';
import { makeContactRings } from '../src/render/contact.ts';

initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup(),
  drill = layout('drill', setup.rack);
const shot = { yaw: 0, power: 0.52, tipRight: 0, tipUp: 0 };
function harness() {
  const parent = new Group(),
    update = makeContactRings(parent),
    rings = parent.children[0];
  function check(balls, expected, aim = shot) {
    const preview = engine.preview(balls, aim);
    update(preview.first, balls);
    assert.equal(rings.count, expected.length);
    assert.equal(rings.visible, !!expected.length);
    const points = expected.map((id) => balls.find((b) => b.id === id));
    for (let i = 0; i < expected.length; i++) {
      const m = new Matrix4();
      rings.getMatrixAt(i, m);
      const p = new Vector3().setFromMatrixPosition(m);
      assert.ok(points.some((b) => p.distanceTo(new Vector3(b.x, H + R, -b.y)) < 1e-6));
    }
    return preview;
  }
  return { parent, rings, check };
}
test('contact marker: tracks first real obstruction and rack apex, without selecting by suit or ball index', () => {
  const { rings, check, parent } = harness();
  check(drill, [3]);
  check([...drill.filter((b) => b.id !== 12), { id: 12, x: 0, y: -0.39 }], [12]);
  check(
    [
      { id: 0, x: 0, y: -0.7 },
      { id: 8, x: 0, y: 0.3 },
    ],
    [8],
  );
  check(setup.rack, [setup.rack[1].id]);
  assert.equal(parent.children.length, 1);
  assert.equal(rings.material.depthTest, true);
  assert.equal(rings.material.depthWrite, false);
});
test('contact marker: a simultaneous split marks both; soft, cushion-first and lag shots clear the instances', () => {
  const { check } = harness();
  const balls = [
    { id: 0, x: 0, y: -0.5 },
    { id: 12, x: 1.2 * R, y: 0 },
    { id: 3, x: -1.2 * R, y: 0 },
  ];
  assert.equal(check(balls, [3, 12]).outgoing, null);
  check(balls, [], { ...shot, power: 0.04 });
  check(drill, [], { ...shot, yaw: Math.PI / 2 });
  check([drill[0]], []);
});
test('contact marker: switching to live power, cancelling and releasing never expose a stale reference', () => {
  const s = new Practice(setup);
  s.toggleAim();
  const apply = () => {
    const task = s.takePreview();
    assert.ok(task);
    const p = engine.preview(task.data.balls, task.data.shot);
    assert.ok(s.acceptPreview(task.id, p));
    return p.first;
  };
  assert.deepEqual(apply(), [3]);
  s.press(0);
  assert.ok(!s.aligned);
  assert.deepEqual(apply(), []);
  s.advance(790, 0.03);
  assert.deepEqual(apply(), [3]);
  s.cancel();
  assert.ok(!s.aligned);
  assert.deepEqual(apply(), [3]);
  s.move(120, 0, false, false);
  assert.ok(!s.aligned);
  const stale = s.takePreview();
  s.press(840);
  s.release(1430);
  assert.ok(!s.aiming);
  assert.equal(s.acceptPreview(stale.id, engine.preview(drill, shot)), false);
});
