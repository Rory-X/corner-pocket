import type { planSupport } from './stance.ts';
import * as T from 'three';
import { H } from '../game/constants.ts';
import { stanceBack, type Support, type createRig } from './rig.ts';

// Wrist offset from the V between index and thumb, in metres. Both the full
// skinned character and the cue-camera detail use this same contact point.
export const wristFromBridge = new T.Vector3(-0.073, 0.017, 0.106);

// Shared by the detailed character cutout and the procedural fallback.
export function plantBridge(hand: T.Object3D, plan: ReturnType<typeof planSupport>, lift = 0, back = 0) {
  hand.position.set(plan.tip.x + plan.side, plan.supportY + lift, plan.z + back);
  hand.scale.y = plan.scale;
  hand.rotation.x = -plan.tilt;
}

// The grip rides the draw. The bridge remains planted relative to the cloth.
export function cueSupport(
  axis: T.Object3D,
  point: T.Vector3,
  time: number,
  draw: number,
  depth: number,
): Support {
  axis.updateMatrix();
  const grip = new T.Vector3(0.012, 0.102, stanceBack(depth) - 0.103 + draw).applyMatrix4(axis.matrix);
  grip.y += H;
  const bridge = point.clone().add(wristFromBridge);
  bridge.y = H + Math.max(0.057, bridge.y);
  return { time, grip, bridge, depth, elevation: -axis.rotation.x };
}

function fitGlove(mesh: T.SkinnedMesh, mat: T.MeshStandardMaterial) {
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const covered = mesh.skeleton.bones.map((b) =>
    /^(hand|thumb_0[123]|index_0[123]|middle_01)_l$/.test(b.name),
  );
  const fabric = new T.BufferAttribute(new Float32Array(skinIndex.count), 1);
  for (let i = 0; i < skinIndex.count; i++) {
    let mask = 0;
    for (let j = 0; j < 4; j++)
      if (covered[skinIndex.getComponent(i, j)]) mask += skinWeight.getComponent(i, j);
    fabric.setX(i, mask);
  }
  mesh.geometry.setAttribute('bridgeCover', fabric);
  // A mask interpolated in bind space keeps the edge round at bent knuckles;
  // no duplicate skin surface, z-fighting or extra transparent draw pass.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float bridgeCover; varying float fabric;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfabric = bridgeCover;',
      );
    shader.fragmentShader =
      'varying float fabric;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
    float edge=smoothstep(.455,.49,fabric);
    vec3 weave=mix(vec3(.006,.011,.015),vec3(.016,.029,.035),smoothstep(.47,.57,fabric));
    diffuseColor.rgb=mix(diffuseColor.rgb,weave,edge);`,
      );
  };
  mat.customProgramCacheKey = () => 'bridge-glove-1';
}

/** Bake just the arm visible from the cue camera once. Retain skin, sleeve and
 * UVs from the actual character. The forearm exits toward the near edge of the
 * frame; turning it here doesn't alter the anatomical reach of the full rig. */
export function bakeBridge(model: T.Object3D, rig: ReturnType<typeof createRig>) {
  const hand = new T.Group();
  hand.name = 'Baked bridge hand';
  const support = new T.Vector3(0, H + 0.04, 0.24);
  const anchor = support.clone().add(wristFromBridge);
  rig.pose(0, 0, false, {
    time: 1,
    depth: 0.76,
    grip: new T.Vector3(0.012, 0.975, 1.07),
    bridge: anchor,
    elevation: 0.045,
  });
  model.updateMatrixWorld(true);
  const elbow = rig.bone('lowerarm_l').getWorldPosition(new T.Vector3()).sub(anchor).normalize();
  const back = new T.Vector3(-0.37, 0.09, 0.92).normalize();
  const rotate = new T.Quaternion().setFromUnitVectors(elbow, back);
  const vertex = new T.Vector3(),
    turned = new T.Vector3();
  model.traverse((mesh) => {
    if (!(mesh instanceof T.SkinnedMesh)) return;
    const mat = mesh.material as T.MeshStandardMaterial;
    if (mat.name !== 'skin' && mat.name !== 'uniform') return;
    const g = mesh.geometry;
    if (mat.name === 'skin') fitGlove(mesh, mat);
    const { skinIndex, skinWeight, uv, bridgeCover } = g.attributes;
    const forearm = mesh.skeleton.bones.indexOf(rig.bone('lowerarm_l'));
    const keep = mesh.skeleton.bones.map((b: T.Bone) =>
      /^(lowerarm|hand|thumb_0[123]|index_0[123]|middle_0[123]|ring_0[123]|pinky_0[123])_l$/.test(
        b.name,
      ),
    );
    const remap = new Int32Array(skinIndex.count).fill(-1);
    const positions: number[] = [],
      tex: number[] = [],
      coverage: number[] = [],
      triangles: number[] = [];
    for (let i = 0; i < skinIndex.count; i++) {
      if (!keep[skinIndex.getX(i)]) continue;
      mesh.getVertexPosition(i, vertex).sub(anchor);
      let weight = 0;
      for (let j = 0; j < 4; j++)
        if (skinIndex.getComponent(i, j) === forearm) weight += skinWeight.getComponent(i, j);
      if (weight > 0) {
        const length = vertex.dot(elbow);
        turned
          .copy(vertex)
          .applyQuaternion(rotate)
          .addScaledVector(back, Math.max(0, length - 0.06) * 1.8);
        vertex.lerp(turned, weight);
      }
      vertex.add(wristFromBridge);
      remap[i] = positions.length / 3;
      positions.push(vertex.x, vertex.y, vertex.z);
      tex.push(uv.getX(i), uv.getY(i));
      if (bridgeCover) coverage.push(bridgeCover.getX(i));
    }
    const idx = g.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const a = remap[idx.getX(i)],
        b = remap[idx.getX(i + 1)],
        c = remap[idx.getX(i + 2)];
      if (a >= 0 && b >= 0 && c >= 0) triangles.push(a, b, c);
    }
    if (!triangles.length) return;
    const detail = new T.BufferGeometry();
    detail.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    detail.setAttribute('uv', new T.Float32BufferAttribute(tex, 2));
    if (coverage.length) detail.setAttribute('bridgeCover', new T.Float32BufferAttribute(coverage, 1));
    detail.setIndex(triangles);
    detail.computeVertexNormals();
    hand.add(new T.Mesh(detail, mat));
  });
  if (!hand.children.length) throw new Error('角色缺少架杆手');
  rig.pose(0, 0, false);
  return hand;
}
