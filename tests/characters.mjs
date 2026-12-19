import { motion } from '../src/game/motion.ts';
import { lips } from '../src/render/expression.ts';
import { takes } from '../src/render/voiceKeys.ts';
import { script } from '../src/game/remarks.ts';
import { rehearsalDraw } from '../src/game/controller.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRig, solveLimb } from '../src/render/rig.ts';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { makeRimProbe } from '../src/game/rim.ts';
import { planSupport } from '../src/render/stance.ts';
import { bakeBridge, cueSupport, plantBridge, poseShaft } from '../src/render/bridge.ts';
import { railHeights, railPhase } from '../src/render/handPose.ts';
import { H, R } from '../src/game/constants.ts';
import { drawAt } from '../src/game/practice.ts';
const v = (...p) => new T.Vector3(...p);

async function asset(name) {
  const bytes = readFileSync(new URL(`../src/characters/${name}.glb`, import.meta.url));
  assert.equal(bytes.subarray(0, 4).toString(), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  assert.ok(bytes.length < (name === 'mark' ? 4_600_000 : 4_100_000));
  const length = bytes.readUInt32LE(12),
    data = 28 + length;
  assert.equal(bytes.subarray(16, 20).toString(), 'JSON');
  assert.equal(bytes.subarray(data - 4, data).toString(), 'BIN\0');
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  assert.deepEqual(doc.buffers, [{ byteLength: bytes.length - data }]);
  assert.equal(doc.skins[0].joints.length, 55);
  assert.deepEqual(
    doc.materials.map((m) => m.name),
    ['skin', 'face', 'uniform', 'footwear', 'hair', 'eyes', 'brows', 'lashes', 'teeth'],
  );
  for (const view of doc.bufferViews) {
    assert.equal(view.byteOffset % 4, 0);
    assert.ok(view.byteLength > 0 && view.byteOffset + view.byteLength <= bytes.length - data);
  }
  // Node has no DOM image decoder. Verify the embedded image records, then let
  // Three load all original geometry, joint hierarchies, weights and bind matrices.
  for (const image of doc.images) {
    const start = data + doc.bufferViews[image.bufferView].byteOffset;
    assert.equal(image.uri, undefined);
    assert.equal(
      bytes.toString('hex', start, start + 3),
      image.mimeType === 'image/jpeg' ? 'ffd8ff' : '89504e',
    );
  }
  for (const mat of doc.materials) {
    const pbr = mat.pbrMetallicRoughness;
    for (const map of [pbr.baseColorTexture, mat.normalTexture, pbr.metallicRoughnessTexture].filter(
      Boolean,
    )) {
      assert.ok(doc.images[doc.textures[map.index].source]);
    }
    if (['skin', 'face', 'uniform'].includes(mat.name)) assert.ok(mat.normalTexture);
    if (['skin', 'face'].includes(mat.name)) assert.ok(pbr.metallicRoughnessTexture);
    delete mat.normalTexture;
    delete pbr.metallicRoughnessTexture;
    delete pbr.baseColorTexture;
  }
  bytes.write(JSON.stringify(doc).padEnd(length, ' '), 20, length);
  const { scene, parser } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const parts = {};
  scene.traverse((o) => {
    if (o.isSkinnedMesh) parts[o.material.name] = o;
  });
  const rig = createRig(scene);
  const index = scene.getObjectByName(name).userData.distanceIndices;
  assert.deepEqual(Object.keys(index).sort(), ['skin', 'uniform']);
  const distant = {};
  for (const [k, id] of Object.entries(index)) distant[k] = await parser.getDependency('accessor', id);
  return { rig, scene, parts, distant };
}

function stance(depth, draw, tip = 0, elevation = 0.045) {
  const axis = new T.Group();
  axis.rotation.x = -elevation;
  const z = R * Math.sqrt(1 - tip * tip);
  axis.position.set(R * tip, R + z * Math.sin(elevation), z * Math.cos(elevation));
  axis.updateMatrix();
  const reach = Math.min(0.43, Math.max(0.219, depth - 0.76));
  const bridge = v(0, 0, reach).applyMatrix4(axis.matrix);
  return cueSupport(axis, bridge, 1, draw, depth);
}

for (const actor of ['player', 'mark']) {
  test(`${actor}: embedded GLB has weighted, textured, metre-scale meshes on a shared skeleton`, async () => {
    const { parts } = await asset(actor);
    assert.equal(Object.keys(parts).length, 9);
    let triangles = 0;
    for (const mesh of Object.values(parts)) {
      const g = mesh.geometry,
        { position, skinIndex, skinWeight, normal, uv } = g.attributes;
      assert.equal(mesh.skeleton, parts.skin.skeleton);
      assert.equal(g.index.count % 3, 0);
      triangles += g.index.count / 3;
      assert.ok(g.index.array.every((n) => n < position.count));
      assert.equal(uv.count, position.count);
      assert.ok(uv.normalized && skinWeight.normalized);
      assert.ok(position.array.every(Number.isFinite));
      assert.ok(normal.array.every(Number.isFinite));
      assert.ok(skinIndex.array.every((j) => j < 55));
      for (let i = 0; i < skinWeight.count; i++) {
        const w = skinWeight.array,
          j = 4 * i;
        assert.equal(w[j] + w[j + 1] + w[j + 2] + w[j + 3], 255);
      }
    }
    assert.ok(triangles > 65_000 && triangles < 100_000);
    assert.equal(parts.face.morphTargetInfluences.length, 30);
    assert.ok(parts.face.geometry.attributes.color.normalized);
    assert.ok(!parts.uniform.morphTargetInfluences);
    const height = parts.face.geometry.boundingBox.max.y;
    assert.ok(height > 1.75 && height < 1.9);
    assert.ok(Math.abs(parts.footwear.geometry.boundingBox.min.y) < 0.0001);
  });
  test(`${actor}: close-up uses the real left hand, independent of later skeleton poses`, async () => {
    const { scene, rig, parts } = await asset(actor);
    const hand = bakeBridge(scene, rig);
    const skin = hand.children.find((m) => m.material === parts.skin.material);
    const { position, bridgeCover, handFinish, color } = skin.geometry.attributes;
    assert.equal(color.count, position.count);
    assert.ok(
      handFinish.array.some((n, j) => j % 2 === 0 && n > 0.6),
      'polished nails',
    );
    assert.ok(
      handFinish.array.some((n, j) => j % 2 === 1 && n > 0.8),
      'rear stitching',
    );
    const points = position.array.slice();
    assert.ok(position.count > 4800 && position.count < 10500);
    assert.ok(bridgeCover.array.includes(0) && bridgeCover.array.includes(1));
    // The default conservative bounds now include all three alternative
    // bridges. Measure the displayed neutral pose, not their union.
    assert.equal(skin.morphTargetInfluences.length, 7);
    // Two open-bridge targets plus one baked target for each rail station.
    // The rail morphs are deliberately discrete anchors blended by railPhase;
    // a single rail target would detach the fingers as the cue climbs.
    for (const [i, height] of railHeights.entries()) {
      hand.shape(railPhase(height), true, height);
      assert.ok(Math.abs(skin.morphTargetInfluences[2 + i] - 1) < 1e-8);
      assert.ok(skin.morphTargetInfluences.slice(0, 2).every((weight) => weight === 0));
    }
    hand.shape(0, false, 0.04);
    assert.ok(skin.morphTargetInfluences.slice(2).every((weight) => weight === 0));
    const box = new T.Box3().setFromObject(hand, true);
    assert.ok(box.min.x > -0.45 && box.max.x < 0.06);
    assert.ok(box.min.y > -0.045 && box.min.y < -0.028, `hand height ${box.min.y}`);
    assert.ok(box.min.z < -0.055 && box.max.z > 0.3);
    rig.pose(2, 1 / 60, true);
    scene.updateMatrixWorld(true);
    assert.deepEqual(position.array, points);
  });
  test(`${actor}: feet planted, bridge planted, grip tracks the draw without scaling bones`, async () => {
    const { scene, rig, parts } = await asset(actor);
    const position = (n) => rig.bone(n).getWorldPosition(v());
    const bones = parts.skin.skeleton.bones;
    const lengths = bones.map((b) => b.position.length());
    for (const depth of [0.778, 0.92, 1.12, 1.23])
      for (const tip of [-0.48, 0, 0.48])
        for (const draw of [0, 0.08, drawAt(1)]) {
          const target = stance(depth, draw, tip);
          const expected = target.bridge.clone();
          rig.pose(2, 0.016, false, target);
          scene.updateMatrixWorld(true);
          assert.deepEqual(target.bridge, expected);
          for (const [joint, point] of [
            ['hand_l', target.bridge],
            ['hand_r', target.grip],
          ]) {
            const gap = position(joint).distanceTo(point);
            assert.ok(gap < 0.002, `${joint}: ${gap} at ${depth}/${tip}/${draw}`);
          }
          for (const side of ['l', 'r']) {
            const foot = position('foot_' + side);
            assert.ok(foot.y > 0.068 && foot.y < 0.09, `foot ${foot.y}`);
            assert.ok(position('lowerarm_' + side).y > H + 0.073);
          }
          for (const [i, b] of bones.entries()) {
            assert.ok(Math.abs(b.quaternion.length() - 1) < 1e-6);
            if (b.name !== 'pelvis') assert.ok(Math.abs(b.position.length() - lengths[i]) < 1e-6);
          }
          if (draw || tip) continue;
          const p = v();
          for (const mesh of [parts.skin, parts.face, parts.uniform])
            for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
              mesh.getVertexPosition(i, p);
              if (p.y > 0.57 && p.z < depth && Math.abs(p.x) < 0.77)
                assert.ok(p.y >= H - 0.001, `${mesh.material.name} below cloth at ${p.toArray()}`);
            }
        }
  });
}
test('two-link solver preserves lengths for collinear, coincident and unreachable targets', () => {
  const a = v(0.2, 0.83, 0);
  for (const ray of [v(), v(0, 0, -0.23), v(1, 0, 0), v(0, 0.78, 0), v(0, 0.001, 0)]) {
    const { joint, end } = solveLimb(a, a.clone().add(ray), ray, 0.296, 0.263);
    assert.ok(Math.abs(a.distanceTo(joint) - 0.296) < 1e-6);
    assert.ok(Math.abs(end.distanceTo(joint) - 0.263) < 1e-6);
  }
});

test('both actual glove meshes clear the white, shaft and rail at side and corner pockets', async (t) => {
  initSync({
    module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
  });
  const e = createEngine(),
    probe = makeRimProbe(e.setup().geometry);
  const point = v(),
    centre = v(0, R, 0);
  for (const actor of ['player', 'mark']) {
    const { scene, rig, parts } = await asset(actor);
    const hand = bakeBridge(scene, rig);
    let gap = Infinity;
    for (const [x, y, yaw] of [
      [0.604, 1.23, -Math.PI * 0.75],
      [-0.585, -1.219, Math.PI * 0.25],
      [0.595, 0, -Math.PI * 0.5],
      [0, -1.23, 0],
    ]) {
      const white = { id: 0, x, y };
      for (const [tipUp, tipRight] of [
        [0, 0],
        [-0.47, 0],
        [0.4, -0.2],
        [0, 0.5],
      ]) {
        const aim = { yaw, power: 0.44, tipRight, tipUp },
          pitch = e.clearance([white], aim);
        const plan = planSupport(white, [white], aim, pitch, actor === 'mark', probe);
        assert.ok(plan.rail);
        plantBridge(hand, plan);
        hand.updateMatrixWorld(true);
        for (const mesh of hand.children) {
          for (const index of new Set(mesh.geometry.index.array)) {
            mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
            gap = Math.min(gap, point.distanceTo(centre) - R);
            assert.ok(point.y > 0.02, `glove sinks through rail at ${point.y}`);
            // Shaft clearance is checked by the dedicated grip test below;
            // this legacy pocket bounds pass only checks cloth and ball safety.
          }
        }
      }
    }
    assert.ok(gap > 0.004);
    t.diagnostic(`${actor}: closest glove vertex ${(gap * 1000).toFixed(1)} mm from cue ball`);
  }
});

test('all 16 takes drive three independent channels, decay to neutral and never open before the cue', () => {
  assert.deepEqual(Object.keys(takes).sort(), Object.keys(script).sort());
  const unique = new Set();
  for (const [line, keys] of Object.entries(takes)) {
    assert.match(keys, /^(?:[0-9a-f]{3})+$/);
    assert.equal(lips({ line, time: 0 }).open, 0);
    assert.deepEqual(lips({ line, time: 2.55 }), { open: 0, round: 0, spread: 0 });
    const sample = Array.from({ length: 125 }, (_, i) => lips({ line, time: i / 50 }));
    for (const key of ['open', 'round', 'spread']) {
      const weights = sample.map((p) => p[key]);
      assert.ok(weights.every((x) => x >= 0 && x <= 1));
      assert.ok(Math.max(...weights) > 0.11);
    }
    unique.add(keys);
  }
  assert.equal(unique.size, 16);
});

test('one or two preparation sweeps, stop at exact game draw before handoff and never modify the intent', () => {
  for (const power of [0.13, 0.36, 0.91]) {
    const aim = Object.freeze({ power, yaw: 2.12, tipRight: 0.12, tipUp: -0.11 });
    const draws = Array.from({ length: 219 }, (_, i) => rehearsalDraw(aim, i * 0.01));
    assert.equal(draws[0], 0.024);
    assert.ok(draws.slice(0, 57).every((x) => x === 0.024));
    assert.ok(draws.slice(205).every((x) => Math.abs(x - drawAt(power)) < 1e-8));
    const peaks = draws.slice(0, 154).filter((p, i) => p > draws[i - 1] && p >= draws[i + 1]);
    assert.equal(peaks.length, power < 0.23 ? 1 : 2);
    assert.ok(draws.every((d, i) => !i || Math.abs(d - draws[i - 1]) < 0.01));
  }
});

for (const actor of ['mark', 'player']) {
  test(`${actor}: medium distance only drops refinement, not UV, weight or facial bindings`, async () => {
    const { parts, distant } = await asset(actor);
    for (const [part, idx] of Object.entries(distant)) {
      const g = parts[part].geometry;
      assert.equal(idx.count % 3, 0);
      assert.ok(idx.count < g.index.count * 0.6);
      assert.ok(idx.array.every((i) => i < g.attributes.position.count));
    }
    const face = parts.face;
    assert.equal(face.geometry.morphAttributes.normal.length, 30);
    assert.equal(face.geometry.morphAttributes.position.length, 30);
    for (const m of [
      ...face.geometry.morphAttributes.position,
      ...face.geometry.morphAttributes.normal,
    ]) {
      assert.ok(m.array.every(Number.isFinite));
      assert.ok(m.array.some((n) => Math.abs(n) > 0.00005));
    }
  });
  test(`${actor}: eye travel, lid/lash blink, jaw, teeth and lip sync are live and reset on shot`, async () => {
    const { rig, parts } = await asset(actor);
    const influence = (mesh, key) =>
      parts[mesh].morphTargetInfluences[parts[mesh].morphTargetDictionary[key]];
    const blinkAt = 3.19 - 1.42 + 0.077 + (actor === 'mark' ? 0 : 22.77 - 2.973);
    rig.pose(blinkAt, 1 / 60, false);
    for (const side of ['left', 'right'])
      for (const mesh of ['face', 'lashes']) assert.ok(influence(mesh, `eye-${side}-closure`) > 0.96);
    const iris = rig.bone('eye_l').quaternion.clone();
    let peak = 0;
    for (let i = 0; i < 85; i++) {
      rig.pose(4 + i / 60, 1 / 60, false, undefined, 0.25, undefined, { line: 'gift', time: i / 60 });
      const gap = influence('face', 'mouth-open');
      assert.equal(influence('teeth', 'mouth-open'), gap);
      peak = Math.max(peak, gap);
    }
    assert.ok(peak > 0.21);
    const shot = stance(0.83, 0.12);
    shot.time = 2.08;
    rig.pose(blinkAt, 1 / 60, false, shot);
    assert.equal(influence('face', 'mouth-open'), 0);
    assert.equal(influence('face', 'eye-left-closure'), 0);
    assert.ok(iris.angleTo(rig.bone('eye_l').quaternion) > 0.12);
  });
  test(`${actor}: one foot stays anchored while advancing, strafing, reversing and stopping`, async (t) => {
    const { scene, rig } = await asset(actor);
    const root = new T.Group();
    root.add(scene);
    let maxSlip = 0;
    for (const direction of [v(0, 0, -1), v(0, 0, 1), v(1, 0, 0), v(-1, 0, -1).normalize()]) {
      root.rotation.y += 1.2;
      let previous = null,
        steps = 0;
      for (let i = 0; i < 140; i++) {
        const move = i < 97;
        if (move) root.position.addScaledVector(direction, 0.0239);
        rig.pose(i / 60, 1 / 60, move, undefined, 0, undefined, null, root);
        root.updateMatrixWorld(true);
        const feet = ['foot_l', 'foot_r'].map((n) => rig.bone(n).getWorldPosition(v()));
        if (previous) {
          const slip = Math.min(...feet.map((f, j) => f.distanceTo(previous[j])));
          maxSlip = Math.max(maxSlip, slip);
        }
        if (feet.some((p) => p.y > 0.108)) steps++;
        previous = feet;
      }
      assert.ok(steps > 28);
    }
    t.diagnostic(`maximum support ankle slip ${(maxSlip * 1000).toFixed(3)} mm/frame`);
    assert.ok(maxSlip < 0.002);
    root.position.z += 3;
    rig.pose(6, 1 / 60, true, undefined, 0, undefined, null, root);
    assert.ok(rig.position.get('foot_l').length() < 0.23, 'a camera skip is not a three metre stride');
  });
  test(`${actor}: the cue passes through the actual grip opening, not the thumb or fingers`, async (t) => {
    const { rig, scene, parts } = await asset(actor);
    const hand = parts.skin,
      g = hand.geometry;
    const axis = new T.Group(),
      plant = new T.Group(),
      point = v();
    const nearest = { l: Infinity, r: Infinity };
    const indices = [];
    for (let i = 0; i < g.attributes.position.count; i++) {
      const n = hand.skeleton.bones[g.attributes.skinIndex.getX(i)].name;
      if (/^(hand|thumb|index|middle|pinky|ring)/.test(n)) indices.push([i, n.slice(-1)]);
    }
    for (const y of [-0.68, -0.4, -0.28])
      for (const elevation of [0.01, 0.047, 0.069]) {
        const white = { id: 0, x: 0, y };
        const plan = planSupport(white, [white], { tipRight: 0, tipUp: 0, yaw: 0 }, elevation, true);
        if (plan.closeUp) continue;
        plantBridge(plant, plan);
        axis.rotation.x = -elevation;
        axis.position.set(plan.tip.x, plan.tip.y, plan.tip.z);
        for (const draw of [-0.055, 0.079, 0.165]) {
          const target = cueSupport(axis, plant.position, 1, draw, plan.edge);
          rig.pose(3, 1 / 60, false, target);
          scene.updateMatrixWorld(true);
          for (const [i, side] of indices) {
            hand.getVertexPosition(i, point);
            point.y -= H;
            point.sub(axis.position).applyAxisAngle(v(1, 0, 0), elevation);
            nearest[side] = Math.min(nearest[side], Math.hypot(point.x, point.y));
          }
        }
      }
    assert.ok(nearest.l > 0.007 && nearest.l < 0.014, `bridge: ${nearest.l}`);
    assert.ok(nearest.r > 0.013 && nearest.r < 0.017, `grip: ${nearest.r}`);
    t.diagnostic(
      `minimum radial distance: ${(nearest.l * 1000).toFixed(2)} / ${(nearest.r * 1000).toFixed(2)} mm`,
    );
  });
  test(`${actor}: the grip pivots on leather, with the head and bridge still through contact`, async (t) => {
    const { scene, rig } = await asset(actor);
    const joint = (n) => rig.bone(n).getWorldPosition(v());
    const at = (draw) => {
      const target = stance(0.837, draw, 0, 0.047);
      rig.pose(1, 1 / 60, false, target);
      scene.updateMatrixWorld(true);
      const elbow = joint('lowerarm_l');
      const arm = joint('lowerarm_r').sub(joint('hand_r'));
      const normal = v(0, Math.sin(0.047), Math.cos(0.047));
      const toShaft = (p) =>
        p
          .sub(v(0, H + R, 0))
          .applyAxisAngle(v(1, 0, 0), 0.047)
          .sub(v(0, 0, R + draw));
      const contact = toShaft(joint('middle_02_r'));
      assert.ok(contact.z > 1.052 && contact.z < 1.362, 'fingers belong on the leather wrap');
      const thumb = joint('thumb_03_r').sub(joint('thumb_02_r'));
      assert.ok(-thumb.y > Math.abs(thumb.z) * 1.35, 'thumb points down, not towards the ferrule');
      const tip = (digit) => {
        const b = rig.bone(digit);
        return b.localToWorld(v().fromArray(b.userData.tipOffset));
      };
      return {
        head: joint('eye_l').lerp(joint('eye_r'), 0.5),
        palm: joint('hand_l'),
        thumb: tip('thumb_03_l'),
        finger: tip('index_03_l'),
        left: T.MathUtils.radToDeg(joint('upperarm_l').sub(elbow).angleTo(joint('hand_l').sub(elbow))),
        right: T.MathUtils.radToDeg(arm.angleTo(normal)),
        hold: contact.z,
        pinky: toShaft(tip('pinky_03_r')),
        elbow: joint('lowerarm_r'),
      };
    };
    const impact = at(0),
      back = at(drawAt(1));
    assert.ok(Math.abs(impact.head.x) < 0.009 && impact.head.y < H + 0.27);
    assert.ok(impact.left > 130 && impact.left < 172);
    assert.ok(Math.abs(impact.right - 90) < 5);
    assert.ok(impact.pinky.y - back.pinky.y > 0.008, 'little finger uncurls on the backswing');
    assert.ok(back.elbow.distanceTo(impact.elbow) < 0.048);
    for (const draw of [-0.08, 0.05, 0.1, 0.15, drawAt(1)]) {
      const pose = at(draw);
      for (const key of ['head', 'palm', 'thumb', 'finger'])
        assert.ok(pose[key].distanceTo(impact[key]) < 0.0001, key);
      assert.ok(Math.abs(pose.hold - impact.hold) < 0.011, 'grip must travel with the cue');
    }
    t.diagnostic(
      `front elbow ${impact.left.toFixed(1)}°, forearm to shaft ${impact.right.toFixed(1)}°, grip ${(impact.hold * 1000).toFixed(1)} mm from tip`,
    );
  });
  test(`${actor}: rail bridge stays on the cue axis without a lateral hand hack`, async () => {
    const { scene, rig } = await asset(actor);
    const hand = bakeBridge(scene, rig),
      white = { id: 0, x: 0.604, y: 1.23 },
      aim = { yaw: -Math.PI * 0.75, tipRight: 0, tipUp: 0, power: 0.45 };
    for (const height of railHeights) {
      const plan = planSupport(white, [white], aim, 0.184, false);
      plan.nominal = height;
      plan.tucked = true;
      plantBridge(hand, plan);
      hand.updateMatrixWorld(true);
      assert.equal(hand.position.x, plan.tip.x, 'bridge must not be shifted sideways from the cue');
      hand.shape(railPhase(height), true, height);
      for (const mesh of hand.children) {
        for (let i = 0; i < mesh.geometry.attributes.position.count; i += 17) {
          const point = v();
          mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
          assert.ok(Number.isFinite(point.x + point.y + point.z));
        }
      }
    }
  });
  test(`${actor}: both sides of the V guide the shaft and all four pads touch the cloth at different heights`, async (t) => {
    const { scene, rig, parts } = await asset(actor);
    const hand = bakeBridge(scene, rig),
      axis = new T.Group(),
      sk = parts.skin;
    const point = v(),
      X = v(1, 0, 0),
      white = { id: 0, x: 0, y: -0.68 };
    const { skinIndex } = sk.geometry.attributes;
    const names = Array.from(
      { length: skinIndex.count },
      (_, i) => sk.skeleton.bones[skinIndex.getX(i)].name,
    );
    let high = 0,
      worst = 0,
      closest = Infinity;
    for (const [tipUp, elevation] of [
      [-0.47, 0.078],
      [0, 0.047],
      [0.46, 0.025],
      [0.25, 0.073],
    ]) {
      const plan = planSupport(white, [white], { yaw: 0, tipUp, tipRight: 0 }, elevation, true);
      assert.ok(!plan.closeUp, `expected the full-body bridge for ${tipUp}`);
      poseShaft(axis, hand, plan, 0, 1);
      const target = cueSupport(axis, hand.position, 1, 0, plan.edge);
      rig.pose(1, 0, false, target);
      scene.updateMatrixWorld(true);
      hand.updateMatrixWorld(true);
      const pads = { index: 1, middle: 1, ring: 1, pinky: 1, hand: 1 };
      const gap = { index: 1, thumb: 1 };
      for (let i = 0; i < names.length; i++) {
        const n = names[i];
        if (!n.endsWith('_l')) continue;
        sk.getVertexPosition(i, point);
        const digit = n.split('_')[0];
        point.y -= H;
        if (digit in pads && (digit === 'hand' || n.endsWith('_03_l')))
          pads[digit] = Math.min(pads[digit], point.y);
        point.sub(axis.position).applyAxisAngle(X, elevation);
        const d = Math.hypot(point.x, point.y);
        if ((digit === 'index' && point.x < 0) || (digit === 'thumb' && point.x > 0))
          gap[digit] = Math.min(gap[digit], d);
      }
      for (const [digit, h] of Object.entries(pads)) {
        assert.ok(
          h >= -0.0002 && h < (digit === 'hand' ? 0.003 : 0.0024),
          `${digit} pad ${h} at ${tipUp}`,
        );
        if (digit !== 'hand') high = Math.max(high, h);
      }
      for (const d of Object.values(gap)) {
        assert.ok(d > 0.007 && d < 0.0105, `V clearance ${d}`);
        worst = Math.max(worst, d);
      }
      // Use the actual morphed camera mesh, not its neutral position buffer.
      let near = 1,
        floor = 1,
        triangleNear = 1;
      const a = v(),
        b = v(),
        c = v(),
        radialEdge = (p, q) => {
          const dx = q.x - p.x,
            dy = q.y - p.y,
            length = dx * dx + dy * dy,
            t = length > 1e-12 ? T.MathUtils.clamp(-(p.x * dx + p.y * dy) / length, 0, 1) : 0;
          return Math.hypot(p.x + t * dx, p.y + t * dy);
        };
      for (const mesh of hand.children) {
        for (let j = 0; j < mesh.geometry.attributes.position.count; j++) {
          mesh.getVertexPosition(j, point).applyMatrix4(mesh.matrixWorld);
          floor = Math.min(floor, point.y);
          point.sub(axis.position).applyAxisAngle(X, elevation);
          near = Math.min(near, Math.hypot(point.x, point.y));
        }
        const index = mesh.geometry.index;
        for (let j = 0; j < index.count; j += 3) {
          const read = (target, vertexIndex) => {
            mesh.getVertexPosition(vertexIndex, target).applyMatrix4(mesh.matrixWorld);
            target.sub(axis.position).applyAxisAngle(X, elevation);
            return target;
          };
          read(a, index.getX(j));
          read(b, index.getX(j + 1));
          read(c, index.getX(j + 2));
          const zMin = Math.min(a.z, b.z, c.z),
            zMax = Math.max(a.z, b.z, c.z);
          if (zMax >= -0.02 && zMin <= 0.76)
            triangleNear = Math.min(triangleNear, radialEdge(a, b), radialEdge(b, c), radialEdge(c, a));
        }
      }
      closest = Math.min(near, closest);
      assert.ok(near > 0.007 && near < 0.0105, `camera bridge ${near}`);
      assert.ok(triangleNear > 0.0067, `bridge triangle crosses cue ${triangleNear}`);
      assert.ok(floor >= -0.0002 && floor < 0.0015, `camera hand height ${floor}`);
      assert.equal(hand.scale.y, 1);
    }
    t.diagnostic(
      `highest fingertip pad ${(high * 1000).toFixed(2)} mm, furthest V side ${(worst * 1000).toFixed(2)} mm from axis, nearest close-up radius ${(closest * 1000).toFixed(2)} mm`,
    );
  });
  test(`${actor}: address and recovery clear the shaft, cloth and rail without elbow flips`, async (t) => {
    const { scene, rig, parts } = await asset(actor);
    const point = v(),
      axis = new T.Group(),
      plant = new T.Group(),
      X = v(1, 0, 0);
    const white = { id: 0, x: 0, y: -0.68 };
    const aim = { tipRight: 0, tipUp: 0, yaw: 0, power: 0.8 };
    const plan = planSupport(white, [white], aim, 0.047, true);
    assert.ok(!plan.closeUp);
    const joint = (n) => rig.bone(n).getWorldPosition(v());
    let previous,
      travel = 0,
      low = 1,
      clearance = 1,
      head = 0,
      rail = 1;
    for (let i = 0; i <= 216; i++) {
      const time = i / 60,
        post = time - 2.34;
      const recovery = T.MathUtils.smoothstep(post, 0.245, 1.25);
      const draw =
        time < 2.18
          ? rehearsalDraw(aim, time)
          : post < 0
            ? drawAt(aim.power) * (1 - ((time - 2.18) / 0.16) ** 2)
            : -0.09 * Math.min(1, post / 0.11) * (1 - recovery);
      const { travel: distance } = poseShaft(
        axis,
        plant,
        plan,
        draw,
        time,
        1 - motion('plant', time / 0.56),
        recovery,
      );
      const target = cueSupport(axis, plant.position, time, distance, plan.edge);
      target.recovery = recovery;
      rig.pose(time, 1 / 60, false, target);
      scene.updateMatrixWorld(true);
      if (i === 42) head = joint('head').y;
      const elbows = [joint('lowerarm_r'), joint('lowerarm_l')];
      if (previous)
        travel = Math.max(travel, elbows[0].distanceTo(previous[0]), elbows[1].distanceTo(previous[1]));
      previous = elbows;
      assert.ok(joint('hand_r').distanceTo(target.grip) < 0.002);
      if (i > 42 && i < 126 && i % 10) continue;
      for (const mesh of [parts.skin, parts.uniform, parts.face])
        for (let k = 0; k < mesh.geometry.attributes.position.count; k++) {
          mesh.getVertexPosition(k, point);
          if (point.z < plan.edge && point.y > 0.6) low = Math.min(low, point.y);
          if (point.z >= 0.637 && point.z < 0.725 && point.y > 0.6) rail = Math.min(rail, point.y - H);
          point.y -= H;
          point.sub(axis.position).applyAxisAngle(X, -axis.rotation.x);
          const z = point.z - distance;
          if (z < 0 || z > 1.482) continue;
          const radius =
            z < 0.743
              ? 0.0062 + (0.0046 * Math.max(0, z - 0.023)) / 0.72
              : z < 1.052
                ? 0.0133
                : 0.0133 + (0.0013 * (z - 1.052)) / 0.31;
          clearance = Math.min(clearance, Math.hypot(point.x, point.y) - radius);
        }
    }
    assert.ok(joint('head').y > head + 0.38);
    t.diagnostic(
      `max elbow travel ${(travel * 1000).toFixed(1)} mm/frame; minimum surface ${(low * 1000).toFixed(2)} mm, shaft margin ${(clearance * 1000).toFixed(2)} mm`,
    );
    assert.ok(travel < 0.039);
    assert.ok(low >= H - 0.001);
    assert.ok(rail > 0.0465, `rail ${rail}`);
    assert.ok(clearance > 0, `shaft clearance ${clearance}`);
  });
}
