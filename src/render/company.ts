import * as T from 'three';
import host from '../characters/host.glb?url';
import visitor from '../characters/visitor.glb?url';
import regular from '../characters/regular.glb?url';
import { loadActor } from './cast.ts';
import { activity, positions, inView, type Patron } from './activity.ts';
import { batch, group, box, cyl, rod, surface, flat, fade, unlit, type Parent } from './primitives.ts';
import type { Finishes } from './table.ts';

const files = { host, visitor, regular };
async function patron(who: Patron, room: Parent, f: Finishes) {
  const { model, rig } = await loadActor(files[who]);
  const { x, z, yaw } = positions[who];
  const root = group(room, x, 0, z);
  root.rotation.y = yaw;
  root.name = 'House · ' + who;
  root.visible = false;
  root.add(model);
  model.traverse((o) => {
    if (!(o instanceof T.SkinnedMesh)) return;
    o.frustumCulled = false;
    const mat = o.material as T.MeshStandardMaterial;
    if (mat.name === 'uniform') mat.color.multiplyScalar(0.8);
    if (mat.name === 'hair') {
      mat.alphaToCoverage = false;
      mat.alphaTest = 0.49;
      mat.color.setHex(0x986547);
      mat.roughness = 1;
    }
    if (mat.name === 'skin') mat.color.multiplyScalar(who === 'regular' ? 1 : 1.43);
  });
  const prop = group(root);
  if (who === 'host') {
    const linen = surface(0xb5ae8e);
    box(prop, linen, 0, 0.012, 0, 0.174, 0.023, 0.136, 0.011);
    for (let i = 0; i < 3; i++)
      box(prop, linen, i * 0.028 - 0.026, 0.024, 0, 0.026, 0.012, 0.126, 0.005).rotation.y = i * 0.074;
    box(prop, f.trim, 0, 0.026, -0.043, 0.162, 0.002, 0.005);
  } else if (who === 'visitor') {
    rod(prop, f.walnut, [0, -0.932, 0], [0, -0.287, 0], 0.016, 0.012);
    rod(prop, surface(0xe7c593), [0, -0.287, 0], [0, 0.534, 0], 0.012, 0.006);
    for (const y of [-0.29, -0.306, -0.91]) cyl(prop, f.bronze, 0, y, 0, 0.016, 0.008);
    prop.rotation.z = 0.18;
    flat(root, fade(0x070302, 0.83), 0, 0.007, 0, 0.94, 0.738);
  } else {
    box(prop, f.trim, 0, 0, 0, 0.078, 0.013, 0.151, 0.005);
    box(prop, unlit(0x7897ad), 0, 0.007, 0, 0.066, 0.003, 0.134, 0.001);
    const typing = unlit(0xcecda7);
    for (const z of [-0.029, -0.017, -0.005, 0.014]) box(prop, typing, 0, 0.009, z, 0.046, 0.001, 0.003);
    prop.rotation.x = 0.46;
  }
  batch(prop);
  const center = new T.Vector3(x, 0.91, z);
  let tick = -1;
  return (t: number, camera: T.Camera, frustum: T.Frustum) => {
    root.visible = inView(center, camera, frustum);
    if (!root.visible || tick === Math.floor(t * 20)) return;
    tick = Math.floor(t * 20);
    const p = activity(who, t);
    const grip = rig.pose(t, 0.05, false, undefined, 0, p);
    if (who === 'host') prop.position.set(p.right.x - 0.017, 1.071, p.right.z - 0.096);
    else if (who === 'visitor') prop.position.copy(grip);
    else prop.position.set(-0.022, 0.886, -0.436);
  };
}

/** Stream the secondary cast after first paint. Missing extras are optional,
 * not a reason to make a second attempt to initialise the game. */
export function company(scene: Parent, f: Finishes) {
  const room = group(scene);
  const actors: Array<Awaited<ReturnType<typeof patron>>> = [];
  const frustum = new T.Frustum(),
    matrix = new T.Matrix4();
  let started = false;
  return function update(t: number, camera: T.Camera, hidden: boolean) {
    if (!started) {
      started = true;
      requestAnimationFrame(() => {
        for (const role of Object.keys(files) as Patron[]) {
          void patron(role, room, f)
            .then((item) => actors.push(item))
            .catch(() => console.warn('略过背景角色', role));
        }
      });
    }
    room.visible = !hidden;
    if (hidden || !actors.length) return;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const update of actors) update(t, camera, frustum);
  };
}
