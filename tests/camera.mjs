import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { H, R, layout } from '../src/game/constants.ts';
import { exitTime, makeDissolve } from '../src/render/cuts.ts';
import { CameraMode, createTrack, director, fullTable, viewSide } from '../src/render/camera.ts';
initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const e = createEngine(),
  { geometry, rack } = e.setup();
const aim = { yaw: 0, tipRight: 0, tipUp: 0, power: 0.47 };
const v = (...p) => new T.Vector3(...p);
const camera = new T.PerspectiveCamera();
function place(lens, aspect) {
  assert.ok(lens.eye[1] > H + 0.36 && lens.eye[1] < 3.53, `camera height ${lens.eye[1]}`);
  camera.fov = lens.fov;
  camera.aspect = aspect;
  camera.position.fromArray(lens.eye);
  camera.lookAt(...lens.target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}
const probe = v();
function visible(x, y, z, r = R, padding = 0.96) {
  for (let d = 0; d < 3; d++)
    for (const sign of [-1, 1]) {
      probe.set(x, y, z);
      probe.setComponent(d, probe.getComponent(d) + r * sign);
      probe.project(camera);
      if (Math.abs(probe.x) > padding || Math.abs(probe.y) > padding || Math.abs(probe.z) > 1)
        return false;
    }
  return true;
}
const drill = e.play(layout('drill', rack), aim);
const straightYaw = Math.atan2(0.955, 1.95);
const spin = e.play(layout('straight', rack), { ...aim, yaw: straightYaw, power: 0.34, tipUp: -0.5 });
const open = e.play(rack, { ...aim, power: 0.94 });
const carom = e.play([{ id: 0, x: 0, y: -0.51 }], { ...aim, tipRight: 0.36, power: 0.37 });
const scratch = e.play([{ id: 0, x: 0, y: -0.38 }], { ...aim, yaw: Math.atan2(0.635, 1.65) });
function seeded() {
  let seed = 23;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 120 }, (_, i) => {
    const a = rng() * 6.28,
      r = rng() * 0.49;
    const shot = {
      yaw: (rng() - 0.5) * (i % 6 === 0 ? 0.041 : 3.8),
      power: 0.135 + rng() * 0.861,
      tipRight: r * Math.sin(a),
      tipUp: r * Math.cos(a),
    };
    return [e.play(layout(i % 6 === 0 ? 'break' : 'drill', rack), shot), shot.yaw];
  });
}
const shots = [
  [drill, 0],
  [spin, straightYaw],
  [open, 0],
  [carom, 0],
  [scratch, 0.4],
];

test('the wide camera preserves all four rails, six pockets and both shot directions', () => {
  for (const aspect of [0.66, 1, 4 / 3, 16 / 9, 21 / 9])
    for (const side of [1, -1]) {
      const wide = fullTable(aspect, side);
      place(wide, aspect);
      for (const x of [-0.773, 0.773])
        for (const z of [-1.405, 1.405]) assert.ok(visible(x, H + 0.04, z, 0.001, 0.981));
      for (const { center, radius } of geometry.pockets)
        assert.ok(visible(center.x, H, -center.y, radius));
    }
});

test('projection at actual playback times retains the white, all moving balls and visible pocket falls', (t) => {
  let inspected = 0,
    drops = 0,
    closest = Infinity;
  for (const [p, yaw] of [...shots, ...seeded()])
    for (const aspect of [0.75, 4 / 3, 16 / 9, 21 / 9]) {
      const track = createTrack(p, geometry, yaw, aspect);
      const { frames: f, ids } = p,
        stride = ids.length * 7,
        n = f.length / stride - 1;
      const gone = new Map(
        p.events.filter((o) => o.kind === 'down' || o.kind === 'off').map((o) => [o.ball, o]),
      );
      let previous;
      for (let j = 0; j <= n; j++) {
        const time = (j / n) * p.duration;
        const lens = track.sample(time);
        place(lens, aspect);
        if (previous)
          assert.ok(
            v(...previous).distanceTo(v(...lens.eye)) < (4.25 * p.duration) / n,
            'unexpected camera jump',
          );
        previous = lens.eye;
        closest = Math.min(closest, lens.eye[1]);
        for (let k = 0; k < ids.length; k++) {
          const id = ids[k],
            drop = gone.get(id),
            i = j * stride + 7 * k;
          if (drop && drop.t <= time) {
            if (drop.kind === 'down' && time - drop.t <= 0.127) {
              const mouth =
                geometry.pockets[['HL', 'ML', 'FL', 'HR', 'MR', 'FR'].indexOf(drop.pocket)].center;
              assert.ok(visible(mouth.x, H - 0.04, -mouth.y, 0.067));
              drops++;
            }
            continue;
          }
          const moved =
            j &&
            Math.hypot(
              f[i] - f[i - stride],
              f[i + 1] - f[i + 1 - stride],
              f[i + 2] - f[i + 2 - stride],
            ) > 1e-6;
          if (!id || moved) {
            assert.ok(visible(f[i], H + f[i + 2], -f[i + 1]), `id ${id} at ${time} (${aspect})`);
            inspected++;
          }
        }
      }
    }
  assert.ok(drops > 15 && inspected > 700000 && closest < 1.75);
  t.diagnostic(`${inspected} tracked ball projections, ${drops} mouth projections`);
});

test('keys are repeatable across 30 / 60 / 144 Hz and reverse seeks, not tied to wall time', () => {
  for (const [p, yaw] of shots) {
    const reference = createTrack(p, geometry, yaw, 16 / 9);
    const ordered = Array.from({ length: 11 }, (_, i) => reference.sample((p.duration * i) / 10));
    for (const hz of [30, 60, 144]) {
      const track = createTrack(p, geometry, yaw, 16 / 9);
      let prev;
      for (let i = 0; i < hz * p.duration; i++) {
        const lens = track.sample(i / hz);
        if (prev) assert.ok(v(...lens.target).distanceTo(v(...prev.target)) < 1.221 / hz);
        prev = lens;
      }
      for (let j = 10; j >= 0; j--) assert.deepEqual(track.sample((p.duration * j) / 10), ordered[j]);
    }
  }
});
test('a pocket event in the future cannot choose the lens, cue side or framing ahead of time', () => {
  const t = drill.events.find((o) => o.kind === 'down').t - 0.21;
  const copy = structuredClone(drill);
  copy.final = [];
  copy.events = copy.events.filter((e) => e.t < t + 0.02);
  copy.guide = null;
  const stride = copy.ids.length * 7;
  copy.frames.fill(
    0,
    stride * Math.ceil(((t + 0.025) / copy.duration) * (copy.frames.length / stride - 1)),
  );
  assert.deepEqual(
    createTrack(copy, geometry, 0, 1.8).sample(t),
    createTrack(drill, geometry, 0, 1.8).sample(t),
  );
});
test('break stays broad; compact motion gets a real push-in; skip returns to full with no changed records', () => {
  const original = structuredClone(drill);
  const get = director(geometry),
    fixed = fullTable(16 / 9, 1);
  const breakFrame = get(open, 1.12, 0, 16 / 9, true);
  assert.ok(v(...breakFrame.eye).distanceTo(v(...fixed.eye)) < 0.02);
  const follow = get(drill, 2.62, 0, 16 / 9, true);
  assert.ok(follow.eye[1] < fixed.eye[1] - 0.62);
  assert.deepEqual(get(drill, 2.62, 0, 16 / 9, false), fixed);
  assert.deepEqual(
    get(drill, 2.62, 0, 4 / 3, true),
    createTrack(drill, geometry, 0, 4 / 3).sample(2.62),
  );
  assert.deepEqual(get(spin, 0.7, straightYaw, 16 / 9, false), fullTable(16 / 9, viewSide(straightYaw)));
  assert.deepEqual(drill, original);
});
test('Space affects only the current playback; reduced motion defaults to wide; stored preference wins', () => {
  const saved = new Map(),
    store = { getItem: (k) => saved.get(k), setItem: (k, v) => saved.set(k, v) };
  const opt = new CameraMode(true, store);
  assert.ok(!opt.follows(drill));
  opt.set(true);
  assert.ok(opt.follows(drill));
  opt.skip(drill);
  assert.ok(!opt.follows(drill) && opt.follows(open));
  assert.ok(new CameraMode(true, store).follows(drill));
  opt.reset();
  assert.ok(opt.follows(drill));
  const lag = e.lag({ ...aim, power: 0.36 }, { ...aim, power: 0.34 });
  assert.ok(!opt.follows(lag));
  const denied = new CameraMode(false, {
    getItem() {
      throw Error('denied');
    },
    setItem() {
      throw Error('denied');
    },
  });
  denied.set(false);
  assert.equal(denied.follows(drill), false);
});

test('camera velocity does not snap on rebounds, drops or when a tracked subject expires', (t) => {
  let peak = 0;
  const samples = [...shots, ...seeded()];
  for (const [record, yaw] of samples) {
    const track = createTrack(record, geometry, yaw, 16 / 9);
    let eye = v(...track.sample(0).eye),
      velocity = v();
    for (let i = 1; i / 120 < record.duration; i++) {
      const next = v(...track.sample(i / 120).eye);
      const speed = next.clone().sub(eye).multiplyScalar(120);
      peak = Math.max(peak, speed.distanceTo(velocity) * 120);
      eye = next;
      velocity = speed;
    }
  }
  assert.ok(peak < 75, `one-tick velocity reversal: ${peak}`);
  t.diagnostic(`${samples.length} shots at 120 Hz, peak camera acceleration ${peak.toFixed(2)} m/s²`);
});

test('cuts finish before cue contact and never reuse an interrupted walk or a stale framebuffer', () => {
  assert.equal(exitTime({ events: [{ kind: 'hit', a: 1, b: 0, t: 0.01 }] }, 0.01), 0);
  assert.ok(exitTime({ events: [{ kind: 'rail', ball: 0, t: 0.19 }] }, 0.1) < 0.09);
  const copies = [],
    weights = [];
  const renderer = {
    autoClear: true,
    getDrawingBufferSize: (size) => size.set(900, 600),
    copyFramebufferToTexture: (texture) => copies.push(texture),
    render(scene) {
      assert.equal(renderer.autoClear, false);
      weights.push(scene.children[0].material.uniforms.opacity.value);
    },
  };
  const edit = makeDissolve(renderer);
  assert.equal(edit.start('cue', 0.1), false);
  edit.capture('cue');
  assert.equal(edit.start('cue', 0.1), true);
  for (let i = 0; i < 12; i++) edit.draw(1 / 60);
  assert.ok(weights.length >= 5 && weights.every((w, i) => w >= 0 && w < (weights[i - 1] ?? 1)));
  assert.equal(renderer.autoClear, true);
  edit.capture('rest');
  edit.capture('rest');
  assert.equal(copies.length, 2);
  assert.equal(copies[0], copies[1]);
  assert.equal(edit.start('rest', 0.18), true);
  edit.reset(true);
  assert.equal(edit.start('rest', 0.18), false);
  edit.capture('walk');
  edit.draw(0.11);
  assert.equal(edit.start('walk', 0.14), false);
  assert.notEqual(copies[0], copies[2]);
});
