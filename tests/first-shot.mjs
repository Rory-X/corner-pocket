import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as ob from '../vendor/openbilliards/pool_wasm.js';
import { powerAt } from '../docs/architecture/contract.mts';
import { decide } from '../docs/spec/rules.mts';
import { layout, R, respot } from '../src/game/constants.ts';
import { createEngine } from '../src/game/physicsClient.ts';
import { Practice } from '../src/game/practice.ts';

const file = (name) => readFileSync(new URL('../vendor/openbilliards/' + name, import.meta.url));
const binary = file('pool_wasm_bg.wasm');
ob.initSync({ module: binary });
const engine = createEngine();
const setup = engine.setup();
const drill = layout('drill', setup.rack);
const normal = { yaw: 0, tipRight: 0, tipUp: 0, power: 0.52 };
const ready = (name = 'drill') => {
  const s = new Practice(setup);
  s.reset(name);
  s.toggleAim();
  assert.equal(s.phase, 'aim');
  return s;
};
const close = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) < tolerance, `${a} ≠ ${b}`);

test('pinned kernel and glue match the trial; 18 faces, 12 jaws and six pockets', () => {
  assert.equal(
    createHash('sha256').update(binary).digest('hex'),
    'f4559ab99d55eb0a2fd3df8e5ee03ed43e1e3c82184c6e92bbfeff1b45c26b6c',
  );
  assert.equal(
    createHash('sha256').update(file('pool_wasm.js')).digest('hex'),
    '1462a10290440d186f4e21ba79736046b3a91a7b2e7782450e6f05768a307e8f',
  );
  const g = setup.geometry;
  assert.deepEqual(
    [g.width, g.length, g.linear.length, g.circular.length, g.pockets.length],
    [1.27, 2.54, 18, 12, 6],
  );
});
test('3 presets have no overlap, cue first, correct rack corners and eight', () => {
  for (const list of [drill, setup.rack, layout('straight', [])]) {
    assert.equal(list[0].id, 0);
    assert.equal(new Set(list.map((b) => b.id)).size, list.length);
    for (const [i, b] of list.entries())
      for (const a of list.slice(0, i)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 2 * R - 1e-9);
  }
  assert.equal(setup.rack[5].id, 8);
  assert.notEqual(setup.rack[11].id < 8, setup.rack[15].id < 8);
});
test('first shot actually cuts 3 into far right; pre-contact guide matches playback', () => {
  const preview = engine.preview(drill, normal);
  const result = engine.play(drill, normal);
  assert.deepEqual(result.guide, preview);
  assert.deepEqual(preview.first, [3]);
  const end = preview.path.at(-1);
  close(Math.hypot(end.x - drill[1].x, end.y - drill[1].y), 2 * R, 0.00001);
  assert.ok(preview.outgoing.dir.x > 0.39);
  assert.ok(preview.outgoing.dir.y > 0.82);
  assert.ok(result.events.some((e) => e.kind === 'down' && e.ball === 3 && e.pocket === 'FR'));
  assert.equal(
    result.final.some((b) => b.id === 3),
    false,
  );
  assert.deepEqual(drill, layout('drill', []));
  const events = result.events;
  const a = decide(
    { objects: drill.slice(1).map((b) => b.id), breaking: false, group: null },
    { events, settled: true },
  );
  assert.deepEqual(a, { action: 'continue', assign: 'solid' });
});
test('first obstacle takes precedence; wrong group not silently ignored', () => {
  const blocked = [...drill.filter((b) => b.id !== 12), { id: 12, x: 0, y: -0.39 }];
  const p = engine.play(blocked, normal);
  assert.deepEqual(p.guide.first, [12]);
  const v = decide(
    { objects: blocked.slice(1).map((b) => b.id), breaking: false, group: 'solid' },
    { events: p.events, settled: true },
  );
  assert.deepEqual(v, { action: 'hand', reason: 'wrong-first' });
});
test('symmetrical split reports two direct contacts; no invented outbound vector', () => {
  const split = [
    { id: 0, x: 0, y: -0.5 },
    { id: 3, x: -1.2 * R, y: 0 },
    { id: 12, x: 1.2 * R, y: 0 },
  ];
  const p = engine.play(split, { ...normal, power: 0.43 });
  assert.deepEqual(new Set(p.guide.first), new Set([3, 12]));
  assert.equal(p.guide.outgoing, null);
  assert.deepEqual(
    new Set(p.events.filter((e) => e.batch === 1 && e.kind === 'hit').map((e) => e.a || e.b)),
    new Set([3, 12]),
  );
});
test('a soft tap stops short, a rail-first preview has no ghost beyond it', () => {
  const tap = engine.play(drill, { ...normal, power: 0.04 });
  assert.equal(tap.events.length, 0);
  assert.ok(tap.guide.path.at(-1).y < -0.62);
  assert.equal(tap.guide.outgoing, null);
  const rail = engine.preview([drill[0]], { ...normal, yaw: Math.PI / 2 });
  assert.deepEqual(rail.first, []);
  close(rail.path.at(-1).x, 0.635 - R, 0.001);
});
for (const [pocket, x, y] of [
  ['HL', -1, -2],
  ['HR', 1, -2],
  ['ML', -1, 0],
  ['MR', 1, 0],
  ['FL', -1, 2],
  ['FR', 1, 2],
]) {
  test(`pocket ${pocket}: physics ID → house pocket → correct / incorrect eight call`, () => {
    const yaw = Math.atan2(x, y);
    const ball = (id, d) => ({ id, x: 0.635 * x - d * Math.sin(yaw), y: 0.635 * y - d * Math.cos(yaw) });
    const { events } = engine.play([ball(0, 0.4), ball(8, 0.17)], {
      ...normal,
      power: (1.5 / 8) ** (1 / 1.35),
      yaw,
      tipUp: -0.25,
    });
    const rule = (calledPocket) =>
      decide({ objects: [8], breaking: false, group: 'solid', calledPocket }, { events, settled: true });
    assert.deepEqual(rule(pocket), { action: 'win' });
    assert.deepEqual(rule(pocket === 'FR' ? 'FL' : 'FR'), { action: 'loss', reason: 'wrong-pocket' });
  });
}
test('draw and follow leave the cue ball on opposite sides of the contact', () => {
  const s = ready('straight');
  const shoot = (tipUp) => engine.play(s.balls, { ...s.aim, power: 0.34, tipUp });
  const draw = shoot(-0.5),
    follow = shoot(0.34),
    plain = shoot(0);
  for (const r of [draw, follow, plain])
    assert.ok(r.events.some((e) => e.kind === 'down' && e.ball === 3 && e.pocket === 'FR'));
  assert.ok(draw.final[0].y < -0.55 && follow.final[0].y > 0.55);
  assert.ok(plain.final[0].y > draw.final[0].y && plain.final[0].y < follow.final[0].y);
});
test('real elevation clears a near rail, and side English changes the path', () => {
  const near = engine.preview([{ id: 0, x: 0, y: -1.23 }], normal);
  assert.ok(near.elevation > 0.54 && near.elevation < 0.56);
  const side = (tipRight) => engine.preview([drill[0]], { ...normal, tipRight }).path.at(-1);
  assert.ok(side(-0.38).x > 0.004 && side(0.38).x < -0.004);
  assert.throws(() => engine.play(drill, { ...normal, tipRight: 0.5, tipUp: 0.1 }));
});
test('break is repeatable and includes sampled quaternions and exact final coordinates', () => {
  const take = () => engine.play(setup.rack, { ...normal, power: 1 });
  const a = take(),
    b = take();
  assert.deepEqual(a, b);
  assert.equal(a.ids.length, 16);
  assert.ok(a.duration > 2);
  assert.ok(a.events.length >= 15);
  assert.ok(a.frames.every(Number.isFinite));
  assert.ok(a.frames.length > 16 * 7 * 120);
  const last = a.frames.length - 7 * a.ids.length;
  for (const ball of a.final) {
    const i = last + 7 * a.ids.indexOf(ball.id);
    close(a.frames[i], ball.x);
    close(a.frames[i + 1], ball.y);
    close(Math.hypot(...a.frames.slice(i + 3, i + 7)), 1);
  }
});
test('walking changes aim rather than snapping to ball 3; cannot aim too far away', () => {
  const s = new Practice(setup);
  s.feet = { x: 0, y: -2.9 };
  assert.ok(s.toggleAim());
  assert.equal(s.phase, 'walk');
  s.feet = { x: 0.39, y: -1.76 };
  s.toggleAim();
  assert.ok(s.aim.yaw < -0.3);
  s.move(10, 0, true, false);
  close(s.aim.yaw, Math.atan2(-0.39, 1.08) + 0.00145);
});
test('V is read only; RMB, blur and focus loss clear a hold, including a chording release', () => {
  const s = ready();
  s.peek(true);
  const aim = s.aim;
  s.move(10, 20, false, true);
  s.press(0);
  s.peek(false);
  assert.equal(s.release(600), null);
  assert.deepEqual(s.aim, aim);
  s.press(0);
  s.peek(true);
  assert.equal(s.overhead, false);
  s.toggleAim();
  assert.equal(s.release(600), null);
  s.press(900);
  s.cancel();
  assert.equal(s.release(1090), null);
  assert.equal(s.phase, 'aim');
});
test('full-power oscillation drives the rod; frozen aim and tip, only one shot on release', () => {
  const s = ready();
  s.move(293, -528, false, true);
  assert.ok(Math.hypot(s.aim.tipRight, s.aim.tipUp) <= 0.5);
  const aim = s.aim;
  s.press(10);
  s.move(-231, 0, false, false);
  s.center();
  s.advance(1460, 0.016);
  const low = s.draw;
  close(s.power, 0.925);
  s.advance(1940, 0.016);
  close(s.power, 1);
  assert.ok(s.draw - low > 0.012 && s.draw > 0.18);
  const shot = s.release(2420);
  assert.deepEqual(shot.data.shot, { ...aim, power: powerAt(2410) });
  assert.equal(s.release(2420), null);
});
test('late preview, shot and impact are rejected after reset', () => {
  const s = ready(),
    p = s.takePreview();
  s.move(1, 0, false, false);
  assert.equal(s.acceptPreview(p.id, engine.preview(drill, normal)), false);
  s.press(0);
  const ticket = s.release(590);
  s.reset('break');
  assert.equal(s.acceptShot(ticket.id, engine.play(drill, normal)), false);
  assert.equal(s.advance(690, 1), 0);
  assert.equal(s.history.length, 0);
  assert.deepEqual(s.balls, setup.rack);
});
test('slow worker cannot trigger sound early; rest is committed once at 30/60/144 Hz', () => {
  for (const rate of [30, 60, 144]) {
    const s = ready();
    s.press(0);
    const t = s.release(750);
    assert.equal(s.advance(820, 0.21), 0);
    assert.equal(s.phase, 'stroke');
    assert.ok(s.draw > 0);
    const result = engine.play(t.data.balls, t.data.shot);
    s.acceptShot(t.id, result);
    let impacts = 0;
    for (let n = 0; n < rate * 15 && s.phase !== 'walk'; n++) {
      if (s.advance(820 + (n * 1000) / rate, 1 / rate)) impacts++;
      if (s.time < result.duration) assert.equal(s.history.length, 0);
      s.finish();
    }
    assert.equal(impacts, 1);
    assert.equal(s.history.length, 1);
    assert.deepEqual(s.balls, result.final);
    assert.match(s.history[0], /3 号球进远右底袋/);
    assert.equal(s.phase, 'walk');
  }
});
test('scratch respots the white without disturbing the object ball, allowing another shot', () => {
  const s = ready('straight');
  s.move(0, 125, false, true);
  s.press(0);
  const t = s.release(755);
  const r = engine.play(t.data.balls, t.data.shot);
  assert.ok(!r.final.some((b) => b.id === 0));
  s.acceptShot(t.id, r);
  s.advance(1030, 1);
  s.advance(21000, 20);
  s.finish();
  assert.equal(s.white.id, 0);
  assert.deepEqual(s.balls.slice(1), r.final);
  assert.ok(engine.play(s.balls, normal).duration > 0);
  const occupied = respot([{ id: 3, x: 0, y: -0.68 }], 0);
  assert.ok(Math.abs(occupied[0].y + 0.68) > 2 * R);
});
