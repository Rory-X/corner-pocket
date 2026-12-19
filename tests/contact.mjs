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
test('continuous mouse input: camera, cue and halo have a single sampled bearing even when output arrives one frame behind', () => {
  const s = new Practice(setup);
  s.toggleAim();
  let hits = 0,
    misses = 0;
  for (let i = 0; i < 90; i++) {
    const time = i * 16.7;
    const previous = s.takePreview(time);
    const guide = engine.preview(previous.data.balls, previous.data.shot);
    s.move(2.5, 0, false, false);
    assert.equal(s.acceptPreview(previous.id, guide), false);
    assert.ok(!s.aligned);
    const sample = s.sight(time + 16);
    assert.equal(sample.aim.yaw, previous.data.shot.yaw);
    assert.equal(sample.guide, guide);
    if (guide.first.length) hits++;
    else misses++;
  }
  assert.ok(hits && misses);
  const raw = s.aim;
  s.press(1600);
  assert.equal(s.sight(1601), null);
  assert.equal(s.release(1910).data.shot.yaw, raw.yaw);
});
test('a late pose cannot rewind a large turn, follow a new tip, cross stances, or persist after a timeout', () => {
  for (const op of [
    'large',
    'tip',
    'nudge',
    'center',
    'cancel',
    'stand',
    'reset',
    'timeout',
    'overhead',
    'live',
  ]) {
    const s = new Practice(setup);
    s.toggleAim();
    const task = s.takePreview(10);
    const g = engine.preview(task.data.balls, task.data.shot);
    s.move(1, 0, false, false);
    if (op === 'large') s.move(40, 0, false, false);
    if (op === 'tip') s.move(1, 0, false, true);
    if (op === 'nudge') s.clearSight();
    if (op === 'center') s.center();
    if (op === 'cancel') {
      s.press(11);
      s.cancel();
    }
    if (op === 'stand') {
      s.toggleAim();
      s.toggleAim();
    }
    if (op === 'reset') {
      s.reset('break');
      s.toggleAim();
    }
    if (op === 'overhead') {
      s.peek(true);
      s.peek(false);
    }
    if (op === 'live') assert.equal(s.sight(13), null);
    s.acceptPreview(task.id, g);
    assert.equal(s.sight(op === 'timeout' ? 50 : 16), null, op);
  }
});

test('a failed shot clears the live-power guide before a new reference prediction', () => {
  const s = new Practice(setup);
  s.toggleAim();
  s.press(0);
  s.advance(890, 0.02);
  const p = s.takePreview(890);
  const marker = engine.preview(p.data.balls, p.data.shot);
  assert.ok(s.acceptPreview(p.id, marker));
  assert.deepEqual(s.sight(900).guide.first, [3]);
  const job = s.release(940);
  assert.ok(s.acceptShot(job.id, null));
  assert.equal(s.sight(950), null);
  assert.equal(s.phase, 'aim');
  assert.ok(s.needsPreview);
});
