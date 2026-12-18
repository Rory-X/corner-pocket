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
  const grip = new T.Vector3(0.0264, 0.0961, stanceBack(depth) - 0.103 + draw).applyMatrix4(axis.matrix);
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
  mat.customProgramCacheKey = () => 'bridge-kid-skin-3';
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
            ? [-48, -20, -86]
            : name.startsWith('ring')
              ? [-76, -18, -79]
              : [-101, -15, -49];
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
  rig.pose(0, 0, false);
  return hand;
}
