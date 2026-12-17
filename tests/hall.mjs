import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { activity, positions, inView } from '../src/render/activity.ts';
import { bakeFloorMap, floorLight, houseLights } from '../src/render/lighting.ts';
import { createRig } from '../src/render/rig.ts';

test('warm bar and neon, cool shop window and table shadows are in room coordinates', () => {
  const shade = floorLight(0, 0),
    aisle = floorLight(1.2, 0.13),
    bar = floorLight(-2.63, -1.25),
    sign = floorLight(-2.6, -5.4),
    window = floorLight(0.26, 4.2);
  assert.ok(shade[0] < 0.24 * aisle[0]);
  assert.ok(sign[0] > sign[2] * 1.55 && bar[0] > bar[1] && bar[1] > bar[2]);
  assert.ok(window[2] > window[0] && window[3] > 0.15);
  const a = bakeFloorMap(),
    b = bakeFloorMap();
  assert.deepEqual(a.image.data, b.image.data);
  assert.ok(a.image.data.byteLength < 360000);
  const lights = new T.Group();
  houseLights(lights);
  assert.equal(lights.children.length, 2);
});
test('background culling avoids actors behind and directly on top of the walking lens', () => {
  const eye = new T.PerspectiveCamera(52, 16 / 9, 0.012, 36);
  eye.position.set(0, 1.77, 1.86);
  eye.lookAt(0, 0.98, -3.4);
  eye.updateMatrixWorld();
  const frustum = new T.Frustum().setFromProjectionMatrix(
    new T.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse),
  );
  assert.ok(inView(new T.Vector3(1, 0.94, -4.2), eye, frustum));
  assert.ok(!inView(new T.Vector3(0.1, 0.91, 1.6), eye, frustum));
  assert.ok(!inView(new T.Vector3(1.93, 0.91, 3.6), eye, frustum));
});
for (const [role, position] of Object.entries(positions))
  test(`${role}: budgeted self-contained background actor and independent pose loop`, async () => {
    const bytes = readFileSync(new URL(`../src/characters/${role}.glb`, import.meta.url));
    assert.ok(bytes.length < 360000);
    const len = bytes.readUInt32LE(12),
      doc = JSON.parse(bytes.toString('utf8', 20, 20 + len));
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    assert.ok(doc.images.every((i) => !i.uri && Number.isInteger(i.bufferView)));
    assert.equal(doc.buffers.length, 1);
    assert.ok(!doc.buffers[0].uri);
    const triangles = doc.meshes[0].primitives.reduce(
      (n, p) => n + doc.accessors[p.indices].count / 3,
      0,
    );
    assert.ok(triangles > 4000 && triangles < 8500);
    const outfit = doc.meshes[0].primitives.find((p) => doc.materials[p.material].name === 'uniform');
    assert.ok(doc.accessors[outfit.attributes.POSITION].min[1] < 0.19, 'wardrobe reaches the footwear');
    for (const m of doc.materials) delete m.pbrMetallicRoughness.baseColorTexture;
    bytes.write(JSON.stringify(doc).padEnd(len, ' '), 20, len);
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
    const rig = createRig(scene),
      start = activity(role, 0);
    assert.ok(
      Math.hypot(Math.max(0, Math.abs(position.x) - 0.78), Math.max(0, Math.abs(position.z) - 1.41)) > 2,
    );
    for (let i = 0; i < 108; i++) {
      const t = i * 0.2,
        pose = activity(role, t);
      assert.ok(pose.seated === (role === 'regular'));
      rig.pose(t, 0.2, false, undefined, 0, pose);
      scene.updateMatrixWorld(true);
      for (const key of ['foot_l', 'foot_r', 'head', 'hand_l', 'hand_r']) {
        const p = rig.bone(key).getWorldPosition(new T.Vector3());
        assert.ok(p.toArray().every(Number.isFinite));
        assert.ok(Math.abs(p.x) < 0.6 && Math.abs(p.z) < 0.7);
        if (key === 'head') assert.ok(p.y > (pose.seated ? 1.1 : 1.43) && p.y < 1.83);
      }
    }
    assert.notDeepEqual(start, activity(role, 4));
    assert.deepEqual(start, activity(role, 0));
  });
