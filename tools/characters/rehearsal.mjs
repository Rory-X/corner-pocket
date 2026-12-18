/** Bake the same IK and facial controls used in play into editable glTF tracks.
 * No browser, network, GPU, user save or running game is needed. The output is
 * an editor interchange in .scratch, never the web GLB. Run from repo root. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRig, stanceBack } from '../../src/render/rig.ts';
import { cueSupport, bakeBridge, plantBridge } from '../../src/render/bridge.ts';
import { planSupport } from '../../src/render/stance.ts';
import { visualDraw } from '../../src/render/stroke.ts';
import { motion } from '../../src/game/motion.ts';
import { H } from '../../src/game/constants.ts';
import { script } from '../../src/game/remarks.ts';
import { drawAt } from '../../src/game/practice.ts';
import { rehearsalDraw } from '../../src/game/controller.ts';

const dir = '.scratch/rehearsal';
mkdirSync(dir, { recursive: true });
await build({
  configFile: false,
  logLevel: 'error',
  publicDir: false,
  build: {
    outDir: dir,
    emptyOutDir: false,
    lib: { entry: 'tools/characters/props.ts', formats: ['es'], fileName: () => 'props.mjs' },
    rolldownOptions: { external: (id) => id === 'three' || id.startsWith('three/') },
  },
});
const props = await import(pathToFileURL(`${dir}/props.mjs`).href);
const finishes = Object.fromEntries(
  Object.entries({
    ivory: 0xffecc3,
    bronze: 0xd49b54,
    trim: 0x2c2421,
    walnut: 0x8b542d,
    leather: 0x2a1c17,
    espresso: 0x432316,
  }).map(([k, color]) => [k, new T.MeshStandardMaterial({ color })]),
);
const v = (...args) => new T.Vector3(...args);
const block = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const pad = (bytes, char = 0) =>
  Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4, char)]);
for (const actor of ['mark', 'player']) {
  const input = readFileSync(`src/characters/${actor}.glb`);
  const hash = createHash('sha256').update(input).digest('hex');
  const size = input.readUInt32LE(12);
  const gltf = JSON.parse(input.toString('utf8', 20, 20 + size));
  const reduced = structuredClone(gltf);
  for (const mat of reduced.materials) {
    delete mat.normalTexture;
    delete mat.pbrMetallicRoughness.baseColorTexture;
    delete mat.pbrMetallicRoughness.metallicRoughnessTexture;
  }
  input.write(JSON.stringify(reduced).padEnd(size, ' '), 20, size);
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(input).buffer, '');
  const rig = createRig(scene);
  bakeBridge(scene, rig);
  const data = [input.subarray(28 + size)];
  let bytes = data[0].length;
  const access = (raw, type, vectorSize, bounds = false) => {
    const bufferView = gltf.bufferViews.length;
    const blob = pad(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength));
    gltf.bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: raw.byteLength });
    bytes += blob.length;
    data.push(blob);
    const item = {
      bufferView,
      type,
      componentType: raw instanceof Float32Array ? 5126 : 5125,
      count: raw.length / vectorSize,
    };
    if (bounds) {
      item.min = Array(vectorSize).fill(Infinity);
      item.max = Array(vectorSize).fill(-Infinity);
      for (let i = 0; i < raw.length; i++) {
        const j = i % vectorSize;
        item.max[j] = Math.max(item.max[j], raw[i]);
        item.min[j] = Math.min(item.min[j], raw[i]);
      }
    }
    gltf.accessors.push(item);
    return gltf.accessors.length - 1;
  };
  const propsGroup = (nodeName, group, parent) => {
    const mesh = gltf.meshes.length,
      primitives = [];
    group.updateMatrixWorld(true);
    group.traverse((part) => {
      if (!part.isMesh) return;
      const g = part.geometry.clone().applyMatrix4(part.matrixWorld);
      const material = gltf.materials.length,
        m = part.material;
      gltf.materials.push({
        name: `${nodeName} ${primitives.length}`,
        pbrMetallicRoughness: {
          baseColorFactor: [...m.color.toArray(), m.opacity],
          metallicFactor: m.metalness,
          roughnessFactor: m.roughness,
        },
        ...(m.transparent ? { alphaMode: 'BLEND', doubleSided: true } : {}),
      });
      const prim = {
        material,
        attributes: {
          POSITION: access(g.attributes.position.array, 'VEC3', 3, true),
          NORMAL: access(g.attributes.normal.array, 'VEC3', 3),
        },
      };
      if (g.index) prim.indices = access(new Uint32Array(g.index.array), 'SCALAR', 1);
      primitives.push(prim);
    });
    const id = gltf.nodes.length;
    gltf.meshes.push({ primitives, name: nodeName });
    gltf.nodes.push({ name: nodeName, mesh });
    if (parent) {
      const bone = gltf.nodes.find((n) => n.name === parent);
      (bone.children ??= []).push(id);
    } else gltf.scenes[0].nodes.push(id);
    return id;
  };
  const crown = new T.Group(),
    wrist = new T.Group(),
    stick = new T.Group();
  if (actor === 'player') props.cap(crown);
  else props.glasses(crown);
  propsGroup(actor === 'player' ? 'Club Cap' : 'Readers', crown, 'head');
  const watch = props.wristwatch(wrist, finishes, false);
  const back = rig.bone('middle_01_l').position.clone().normalize().negate();
  const across = rig.bone('index_01_l').position.clone().sub(rig.bone('pinky_01_l').position);
  const normal = back.clone().cross(across).normalize();
  watch.quaternion.setFromRotationMatrix(
    new T.Matrix4().makeBasis(normal.clone().cross(back), normal, back),
  );
  propsGroup('Wristwatch', wrist, 'hand_l');
  props.cue(stick, finishes);
  const cueId = propsGroup('Playing Cue', stick);
  // Material masks that are procedural in the game become editable vertex paint.
  const body = scene.getObjectByName(actor).children.find((m) => m.material?.name === 'skin');
  const colours = body.geometry.attributes.color,
    mask = body.geometry.attributes.bridgeCover;
  const painted = new Float32Array(colours.count * 4);
  for (let i = 0; i < colours.count; i++) {
    const mix = T.MathUtils.smoothstep(mask.getX(i), 0.446, 0.51);
    for (let j = 0; j < 3; j++)
      painted[i * 4 + j] = T.MathUtils.lerp(colours.getComponent(i, j), [0.026, 0.079, 0.129][j], mix);
    painted[i * 4 + 3] = 1;
  }
  gltf.meshes[0].primitives.find((p) => p.material === 0).attributes.COLOR_0 = access(
    painted,
    'VEC4',
    4,
  );
  const bones = gltf.skins[0].joints;
  const faces = gltf.nodes.flatMap((n, i) => (gltf.meshes[n.mesh]?.weights ? [i] : []));
  const root = new T.Group();
  root.add(scene);
  const head = v(),
    tip = v(),
    q = new T.Quaternion(),
    z = v(0, 0, 1);
  const tracks = [];
  const channel = (node, path, size, read) => tracks.push({ node, path, size, read, values: [] });
  for (const id of bones) {
    const n = gltf.nodes[id].name;
    channel(id, 'rotation', 4, () => rig.bone(n).quaternion.toArray());
  }
  channel(
    bones.find((i) => gltf.nodes[i].name === 'pelvis'),
    'translation',
    3,
    () =>
      rig
        .bone('pelvis')
        .position.clone()
        .sub(v(0, 0, offset))
        .toArray(),
  );
  for (const id of faces)
    channel(id, 'weights', 1, () => scene.getObjectByName(gltf.nodes[id].name).morphTargetInfluences);
  channel(cueId, 'translation', 3, () => tip.toArray());
  channel(cueId, 'rotation', 4, () => q.toArray());
  let offset = 0;
  const times = [],
    markers = {},
    probes = [];
  const white = { id: 0, x: 0, y: -0.68 },
    axis = new T.Group(),
    plant = new T.Group();
  const clip = (name, seconds, sample) => {
    markers[name] = times.length * 2 + 1;
    for (let i = 0; i < Math.round(seconds * 30); i++) {
      const frame = times.length;
      sample(i / 30, frame / 30);
      if (!offset) {
        q.setFromUnitVectors(z, rig.performance.cueDirection);
        tip.copy(rig.performance.carry).addScaledVector(rig.performance.cueDirection, -0.608);
      }
      times.push((frame * 2 + 1) / 60);
      for (const t of tracks) {
        let sample = t.read();
        if (
          t.path === 'rotation' &&
          t.values.length &&
          sample.reduce((dot, x, j) => dot + x * t.values.at(j - 4), 0) < 0
        )
          sample = sample.map((x) => -x);
        t.values.push(...sample);
      }
      if (i === 0 || i % 18 === 7) {
        scene.updateMatrixWorld(true);
        const landmarks = {};
        for (const n of ['hand_l', 'hand_r', 'head', 'foot_l', 'eye_l']) {
          rig.bone(n).getWorldPosition(head).sub(root.position);
          head.z -= offset;
          landmarks[n] = head.toArray();
        }
        const face = scene.getObjectByName('face');
        const keys = Object.fromEntries(
          Object.entries(face.morphTargetDictionary).map(([key, index]) => [
            key,
            face.morphTargetInfluences[index],
          ]),
        );
        probes.push({ frame: frame * 2 + 1, landmarks, keys, tip: tip.toArray() });
      }
    }
  };
  clip('Observe / chalk', actor === 'mark' ? 9 : 13.6, (t, now) =>
    rig.pose(now, 1 / 30, false, undefined, 0.1, undefined, null, root),
  );
  clip('Walk / stop', 2.3, (t, now) => {
    root.position.z = -Math.min(t, 1.48) * 1.43;
    rig.pose(now, 1 / 30, t < 1.48, undefined, 0.17, undefined, null, root);
  });
  root.position.set(0, 0, 0);
  for (const power of [0.17, 0.68]) {
    const aim = { yaw: 0, tipUp: 0, tipRight: 0, power };
    const plan = planSupport(white, [white], aim, 0.047, true);
    offset = stanceBack(plan.edge);
    clip(power < 0.25 ? 'Feather / soft' : 'Feather / firm', 3.72, (t, now) => {
      const settling = 1 - motion('plant', t / 0.56),
        rise = T.MathUtils.smoothstep(t - 2.34, 0.245, 1.25);
      const back =
        t < 2.18
          ? rehearsalDraw(aim, t)
          : t < 2.34
            ? drawAt(power) * (1 - ((t - 2.18) / 0.16) ** 2)
            : -(0.018 + 0.094 * power) * Math.min(1, (t - 2.34) / 0.112) * (1 - rise);
      const draw = visualDraw(back, plan.reach) + 0.078 * motion('recover', rise);
      const lift = motion('release', rise);
      const y = settling * 0.077,
        z = settling * 0.088 * Math.cos(plan.elevation);
      axis.position.set(plan.tip.x + 0.016 * lift, plan.tip.y + y + 0.292 * lift, plan.tip.z + z);
      axis.rotation.x = -plan.elevation - 0.173 * (1 - motion('address', t / 0.58)) + 0.165 * lift;
      plantBridge(plant, plan, y, z);
      const support = cueSupport(axis, plant.position, t, draw, plan.edge);
      support.recovery = rise;
      rig.pose(now, 1 / 30, false, support);
      tip
        .set(0, 0, draw)
        .applyMatrix4(axis.matrix)
        .add(v(0, H, -offset));
      q.copy(axis.quaternion);
    });
  }
  offset = 0;
  if (actor === 'mark')
    for (const line of Object.keys(script))
      clip('Line / ' + line, 2.45, (t, now) =>
        rig.pose(now, 1 / 30, false, undefined, 0, undefined, { line, time: t }, root),
      );
  const clock = access(Float32Array.from(times), 'SCALAR', 1, true);
  const action = { name: 'Pool | ' + actor, channels: [], samplers: [] };
  for (const { node, path, values, size } of tracks) {
    const output = access(Float32Array.from(values), size === 1 ? 'SCALAR' : `VEC${size}`, size);
    action.channels.push({ sampler: action.samplers.length, target: { node, path } });
    action.samplers.push({ input: clock, output, interpolation: 'LINEAR' });
  }
  gltf.animations = [action];
  gltf.buffers[0].byteLength = bytes;
  const doc = pad(Buffer.from(JSON.stringify(gltf)), 32);
  const out = Buffer.concat([
    Buffer.from('glTF'),
    block(2),
    block(28 + doc.length + bytes),
    block(doc.length),
    Buffer.from('JSON'),
    doc,
    block(bytes),
    Buffer.from('BIN\0'),
    ...data,
  ]);
  writeFileSync(`${dir}/${actor}.glb`, out);
  writeFileSync(
    `${dir}/${actor}.json`,
    JSON.stringify({ hash, markers, probes, end: times.length * 2 - 1 }),
  );
  console.log(actor, out.length, 'bytes', times.length, 'sampled poses', probes.length, 'probes');
}
