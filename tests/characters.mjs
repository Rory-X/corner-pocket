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
import { bakeBridge, cueSupport, plantBridge } from '../src/render/bridge.ts';
import { H, R } from '../src/game/constants.ts';
import { drawAt } from '../src/game/practice.ts';
const v = (...p) => new T.Vector3(...p);

async function asset(name) {
  const bytes = readFileSync(new URL(`../src/characters/${name}.glb`, import.meta.url));
  assert.equal(bytes.subarray(0, 4).toString(), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  assert.ok(bytes.length < 1_700_000);
  const length = bytes.readUInt32LE(12),
    data = 28 + length;
  assert.equal(bytes.subarray(16, 20).toString(), 'JSON');
  assert.equal(bytes.subarray(data - 4, data).toString(), 'BIN\0');
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  assert.deepEqual(doc.buffers, [{ byteLength: bytes.length - data }]);
  assert.equal(doc.skins[0].joints.length, 53);
  assert.deepEqual(
    doc.materials.map((m) => m.name),
    ['skin', 'uniform', 'footwear', 'hair', 'eyes', 'brows', 'lashes'],
  );
  for (const view of doc.bufferViews) {
    assert.equal(view.byteOffset % 4, 0);
    assert.ok(view.byteLength > 0 && view.byteOffset + view.byteLength <= bytes.length - data);
  }
  // Node has no DOM image decoder. Verify the embedded image records, then let
  // Three load all original geometry, joint hierarchies, weights and bind matrices.
  for (const mat of doc.materials) {
    const pbr = mat.pbrMetallicRoughness;
    const image = doc.images[doc.textures[pbr.baseColorTexture.index].source];
    assert.equal(image.uri, undefined);
    const start = data + doc.bufferViews[image.bufferView].byteOffset;
    assert.equal(
      bytes.toString('hex', start, start + 3),
      image.mimeType === 'image/jpeg' ? 'ffd8ff' : '89504e',
    );
    delete pbr.baseColorTexture;
  }
  bytes.write(JSON.stringify(doc).padEnd(length, ' '), 20, length);
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const parts = {};
  scene.traverse((o) => {
    if (o.isSkinnedMesh) parts[o.material.name] = o;
  });
  const rig = createRig(scene);
  return { rig, scene, parts };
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
    assert.equal(Object.keys(parts).length, 7);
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
      assert.ok(skinIndex.array.every((j) => j < 53));
      for (let i = 0; i < skinWeight.count; i++) {
        const w = skinWeight.array,
          j = 4 * i;
        assert.equal(w[j] + w[j + 1] + w[j + 2] + w[j + 3], 255);
      }
    }
    assert.ok(triangles > 20_000 && triangles < 45_000);
    const height = parts.skin.geometry.boundingBox.max.y;
    assert.ok(height > 1.75 && height < 1.9);
    assert.ok(Math.abs(parts.footwear.geometry.boundingBox.min.y) < 0.0001);
  });
  test(`${actor}: close-up uses the real left hand, independent of later skeleton poses`, async () => {
    const { scene, rig, parts } = await asset(actor);
    const hand = bakeBridge(scene, rig);
    const skin = hand.children.find((m) => m.material === parts.skin.material);
    const { position, bridgeCover } = skin.geometry.attributes;
    const points = position.array.slice();
    assert.ok(position.count > 1200 && position.count < 3200);
    assert.ok(bridgeCover.array.includes(0) && bridgeCover.array.includes(1));
    const box = new T.Box3().setFromObject(hand);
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
          for (const mesh of [parts.skin, parts.uniform])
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
    const { scene, rig } = await asset(actor);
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
          const pos = mesh.geometry.attributes.position;
          for (const index of new Set(mesh.geometry.index.array)) {
            point.fromBufferAttribute(pos, index).applyMatrix4(mesh.matrixWorld);
            gap = Math.min(gap, point.distanceTo(centre) - R);
            assert.ok(point.y > 0.046, `glove touches rail at ${point.y}`);
            assert.ok(Math.abs(point.x - plan.tip.x) > 0.007, 'glove passes through shaft');
          }
        }
      }
    }
    assert.ok(gap > 0.004);
    t.diagnostic(`${actor}: closest glove vertex ${(gap * 1000).toFixed(1)} mm from cue ball`);
  }
});
