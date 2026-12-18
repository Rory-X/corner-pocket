import { bridgePhase, bridgeWrist, gripPhase, gripWrist } from './handPose.ts';
import type { planSupport } from './stance.ts';
import * as T from 'three';
import { motion } from '../game/motion.ts';
import { visualDraw } from './stroke.ts';
import { H } from '../game/constants.ts';
import { stanceBack, type Support, type createRig } from './rig.ts';

// Bake the same arch keys once for the cue camera, independently of the
// character's live skeleton. Mix on the GPU; never scale the entire palm
// or the watch just to change the height of the V.
export class BridgeDetail extends T.Group {
  watch?: T.Object3D;
  shape(phase: number, rail: boolean, height: number) {
    for (const part of this.children) {
      if (!(part instanceof T.Mesh) || !part.morphTargetInfluences) continue;
      const weights = part.morphTargetInfluences;
      weights[0] = rail ? 0 : Math.max(0, -phase);
      weights[1] = rail ? 0 : Math.max(0, phase);
      weights[2] = rail ? 1 : 0;
    }
    if (this.watch) {
      const wrist = bridgeWrist(phase, rail);
      this.watch.position.copy(wrist);
      this.watch.position.y -= height;
      this.watch.rotation.set(
        rail ? -0.075 : -0.15 - phase * 0.09,
        -0.33,
        rail ? 0 : 0.058 + 0.065 * phase,
        'YXZ',
      );
    }
  }
}

export function plantBridge(hand: T.Object3D, plan: ReturnType<typeof planSupport>, lift = 0, back = 0) {
  hand.position.set(plan.tip.x, plan.supportY + lift, plan.z + back);
  hand.rotation.x = -plan.tilt;
  if (hand instanceof BridgeDetail) {
    const phase = bridgePhase(plan.height - plan.base);
    hand.shape(phase, plan.tucked, plan.nominal);
  } else hand.scale.y = plan.scale;
}

/** The game, the Blender sampler and the contact checks all use the same
 * shaft. The bridge lands first and releases last. Don't carry the moving
 * cue's initial offset through to the planted wrist of a full-body actor. */
export function poseShaft(
  axis: T.Object3D,
  hand: T.Object3D,
  plan: ReturnType<typeof planSupport>,
  draw: number,
  time?: number,
  settling = 0,
  recovery = 0,
) {
  const { tip, elevation, reach } = plan;
  const full = time !== undefined && !plan.closeUp;
  const placeY = settling * Math.max(0.077, 0.088 * Math.sin(elevation) + 0.01);
  const placeZ = settling * 0.088 * Math.cos(elevation);
  const descent = full ? 0.077 * (1 - T.MathUtils.smoothstep(time, 0.28, 0.565)) : placeY;
  const raised = full ? 0.173 * (1 - motion('address', time / 0.58)) : 0;
  const lift = motion('release', recovery * 1.36);
  axis.position.set(tip.x + 0.016 * lift, tip.y + descent + 0.292 * lift, tip.z + placeZ);
  axis.rotation.x = -elevation - raised + 0.165 * lift;
  plantBridge(hand, plan, full ? 0 : placeY, full ? 0 : placeZ);
  return { placeY, placeZ, travel: visualDraw(draw, reach) + 0.078 * motion('recover', recovery) };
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
  const pull = gripPhase(draw);
  const grip = gripWrist(pull);
  grip.z += Math.min(1.309, stanceBack(depth) - 0.096) + draw;
  grip.applyMatrix4(axis.matrix);
  grip.y += H;
  const arch = bridgePhase(point.y);
  const bridge = bridgeWrist(arch);
  bridge.x += point.x;
  bridge.y += H + Math.max(0, point.y - 0.056);
  bridge.z += point.z;
  return { time, grip, bridge, depth, elevation: -axis.rotation.x, pull, arch };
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
  // Both LODs use the same seam. The cutaway also carries millimetre-space
  // markings and nail beds; the full arm is viewed from across the table.
  const trims = new T.BufferAttribute(new Float32Array(skinIndex.count * 2), 2);
  mesh.geometry.setAttribute('handFinish', trims);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float bridgeCover; attribute vec2 handFinish; varying vec3 textile; varying vec3 details;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntextile=position*1000.;details=vec3(bridgeCover,handFinish);',
      );
    shader.fragmentShader =
      'varying vec3 textile; varying vec3 details;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
    float edge=smoothstep(.446,.51,details.x);
    vec2 st=vec2(textile.x+.32*textile.z,textile.z-.35*textile.x);
    float lod=1.-smoothstep(.28,1.14,max(fwidth(st.x),fwidth(st.y)));
    float grain=lod*sin((st.x+st.y)*4.6)*sin((st.x-st.y)*3.8);
    vec3 weave=mix(vec3(.005,.008,.011),vec3(.017,.031,.041),smoothstep(.49,.68,details.x));
    float ridge=1.-smoothstep(.66,1.8,abs(abs(st.x+41.)-13.-.027*st.y));
    float stitch=1.-smoothstep(.18,.32,abs(fract(st.y*.268)-.5));
    float top=details.z*smoothstep(12.,29.,st.y)*(1.-smoothstep(87.,107.,st.y));
    weave*=1.+.21*grain+.12*sin(st.x*.43)*top;
    weave=mix(weave,vec3(.12,.157,.144),ridge*top*(.34+.66*stitch));
    weave+=vec3(.046,.061,.07)*(1.-smoothstep(.0,.054,abs(details.x-.525)));
    // A pair of russet bar tacks on the back of the glove.
    weave=mix(weave,vec3(.49,.18,.046),top*(1.-smoothstep(.84,1.55,abs(abs(st.y-.39*st.x-69.)-2.65)))*(1.-smoothstep(5.,8.,abs(st.x+41.))));
    float nail=smoothstep(.2,.84,details.y);
    diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.13,1.18,1.25)+vec3(.07,.025,.024),nail);
    diffuseColor.rgb=mix(diffuseColor.rgb,weave,edge);`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.38,nail);
        roughnessFactor=mix(roughnessFactor,.787+.046*grain,edge);`,
        );
  };
  mat.customProgramCacheKey = () => 'bridge-kid-skin-4';
}

/** Sample a pose in the local frame of the guide. The camera-only forearm
 * extends past the near edge of the frame; the live arm keeps its rest length. */
function bakeKey(
  model: T.Object3D,
  rig: ReturnType<typeof createRig>,
  arch: number,
  height: number,
  rail = false,
) {
  const hand = new BridgeDetail();
  const support = new T.Vector3(0, H + height, 0.28);
  const wristFromBridge = bridgeWrist(arch, rail);
  wristFromBridge.y -= height;
  const anchor = support.clone().add(wristFromBridge);
  rig.pose(0, 0, false, {
    time: 1,
    depth: 0.76,
    arch,
    rail,
    grip: new T.Vector3(0.025, 0.973, 1.197),
    bridge: anchor,
    elevation: 0.045,
  });
  model.updateMatrixWorld(true);
  const elbow = rig.bone('lowerarm_l').getWorldPosition(new T.Vector3()).sub(anchor).normalize();
  const back = new T.Vector3(-0.45, 0.32, 0.92).normalize();
  const rotate = new T.Quaternion().setFromUnitVectors(elbow, back);
  const vertex = new T.Vector3(),
    turned = new T.Vector3();
  model.traverse((mesh) => {
    if (!(mesh instanceof T.SkinnedMesh)) return;
    const mat = mesh.material as T.MeshStandardMaterial;
    if (mat.name !== 'skin' && mat.name !== 'uniform') return;
    const g = mesh.geometry;
    if (mat.name === 'skin' && !arch) fitGlove(mesh, mat);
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
      colours: number[] = [],
      trim: number[] = [],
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
      if (bridgeCover) {
        const name = mesh.skeleton.bones[skinIndex.getX(i)].name;
        // Nail beds and raised extensor ridges in the posed hand, not screen
        // decals. The watch and the guide share this same rest frame.
        let nail = 0;
        if (/^(middle|ring|pinky)_03_l$/.test(name)) {
          const [x, y, z] = name.startsWith('middle')
            ? [-19, -28, -95]
            : name.startsWith('ring')
              ? [-71, -28, -90]
              : [-121, -28, -51];
          nail =
            Math.exp(-((vertex.x * 1000 - x) ** 2 / 37 + (vertex.z * 1000 - z) ** 2 / 82)) *
            T.MathUtils.smoothstep(vertex.y * 1000, y - 6, y);
        }
        const top = T.MathUtils.smoothstep(vertex.y, -0.003, 0.013);
        const zone =
          top *
          T.MathUtils.smoothstep(vertex.z, 0, 0.025) *
          (1 - T.MathUtils.smoothstep(vertex.z, 0.069, 0.113));
        for (let r = 0; r < 3; r++) {
          const span = vertex.x + 0.017 + r * 0.024 + vertex.z * (0.49 - 0.19 * r);
          vertex.y += 0.00127 * zone * Math.exp(-((span / 0.005) ** 2));
        }
        trim.push(nail, top);
      }
      if (g.attributes.color)
        for (let c = 0; c < 4; c++) colours.push(g.attributes.color.getComponent(i, c));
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
    if (colours.length) detail.setAttribute('color', new T.Float32BufferAttribute(colours, 4));
    if (trim.length) detail.setAttribute('handFinish', new T.Float32BufferAttribute(trim, 2));
    detail.setIndex(triangles);
    detail.computeVertexNormals();
    hand.add(new T.Mesh(detail, mat));
  });
  if (!hand.children.length) throw new Error('角色缺少架杆手');
  return hand;
}

export function bakeBridge(model: T.Object3D, rig: ReturnType<typeof createRig>) {
  const hand = bakeKey(model, rig, 0, 0.04);
  hand.name = 'Baked bridge hand';
  const poses = [
    bakeKey(model, rig, -1, 0.032),
    bakeKey(model, rig, 1, 0.056),
    bakeKey(model, rig, 1, 0.016, true),
  ];
  for (const [i, part] of hand.children.entries()) {
    if (!(part instanceof T.Mesh)) continue;
    const targets = poses.map((key) => (key.children[i] as T.Mesh).geometry);
    part.geometry.morphAttributes.position = targets.map((g) => g.attributes.position);
    part.geometry.morphAttributes.normal = targets.map((g) => g.attributes.normal);
    part.updateMorphTargets();
  }
  rig.pose(0, 0, false);
  return hand;
}
