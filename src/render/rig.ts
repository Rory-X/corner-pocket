import { gesture, type Reaction } from '../game/remarks.ts';
import * as T from 'three';

const { sin, cos } = Math;
const X = new T.Vector3(1, 0, 0),
  Z = new T.Vector3(0, 0, 1);
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const q = () => new T.Quaternion();
const angles = (x: number, y = 0, z = 0) => q().setFromEuler(new T.Euler(x, y, z, 'YXZ'));
const project = (a: T.Vector3, normal: T.Vector3) => a.clone().addScaledVector(normal, -a.dot(normal));
const frame = (right: T.Vector3, along: T.Vector3) => {
  const y = along.clone().normalize(),
    x = project(right, y).normalize();
  return q().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, v().crossVectors(x, y)));
};
export type ExtraPose = {
  hips: number;
  pitch: number;
  face: number;
  glance: number;
  left: T.Vector3;
  right: T.Vector3;
  seated: boolean;
};
export type Support = {
  time: number;
  grip: T.Vector3;
  bridge: T.Vector3;
  depth: number;
  elevation: number;
};

export const stanceBack = (depth: number) => T.MathUtils.clamp(depth + 0.223, 1.083, 1.48);

/** Analytic joint target in actor space, not the table simulation. Saturate at
 * full extension rather than scaling a limb or moving the shaft to meet a hand. */
export function solveLimb(
  start: T.Vector3,
  target: T.Vector3,
  pole: T.Vector3,
  upper: number,
  lower: number,
) {
  const ray = target.clone().sub(start);
  const distance = ray.length();
  if (distance < 1e-8) ray.set(0, -1, 0);
  else ray.divideScalar(distance);
  const d = T.MathUtils.clamp(distance, Math.abs(upper - lower) + 1e-5, upper + lower - 1e-5);
  const bend = project(pole, ray);
  if (bend.lengthSq() < 1e-10) bend.copy(project(Math.abs(ray.x) < 0.95 ? X : Z, ray));
  const a = (upper * upper - lower * lower + d * d) / (2 * d);
  const joint = start
    .clone()
    .addScaledVector(ray, a)
    .addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, upper * upper - a * a)));
  return { joint, end: start.clone().addScaledVector(ray, d) };
}

/** The exported rest skeleton has identity rotations. All targets are in metres
 * in a common +Y-up, -Z-forward frame. No camera/world transform enters IK. */
export function createRig(model: T.Object3D) {
  const bones = new Map<string, T.Bone>();
  model.traverse((o) => {
    if (o instanceof T.Bone) bones.set(o.name, o);
  });
  const bone = (name: string) => {
    const node = bones.get(name);
    if (!node) throw new Error(`角色缺少骨骼 ${name}`);
    return node;
  };
  const pelvis = bone('pelvis');
  const home = pelvis.position.clone();
  const rotation = new Map<string, T.Quaternion>(),
    position = new Map<string, T.Vector3>();
  for (const name of bones.keys()) {
    position.set(name, v());
    rotation.set(name, q());
  }
  const identity = q();
  function locate(name: string) {
    const b = bone(name),
      parent = b.parent!.name;
    const p = position.get(name)!.copy(b.position);
    if (position.has(parent)) p.applyQuaternion(rotation.get(parent)!).add(position.get(parent)!);
    return p;
  }
  function orient(name: string, global: T.Quaternion) {
    const b = bone(name),
      parent = b.parent!.name;
    b.quaternion
      .copy(rotation.get(parent) ?? identity)
      .invert()
      .multiply(global);
    rotation.get(name)!.copy(global);
    return locate(name);
  }
  function limb(names: [string, string, string], target: T.Vector3, pole: T.Vector3, tip: T.Quaternion) {
    const [top, mid, last] = names;
    const a = bone(mid).position,
      b = bone(last).position,
      origin = locate(top);
    const { joint, end } = solveLimb(origin, target, pole, a.length(), b.length());
    orient(top, q().setFromUnitVectors(a.clone().normalize(), joint.clone().sub(origin).normalize()));
    orient(mid, q().setFromUnitVectors(b.clone().normalize(), end.clone().sub(joint).normalize()));
    return orient(last, tip);
  }
  const knuckles = (s: string) =>
    bone('index_01_' + s)
      .position.clone()
      .sub(bone('pinky_01_' + s).position)
      .normalize();
  const hands = ['l', 'r'].map((s) => {
    const across = knuckles(s);
    return { across, base: frame(across, bone('middle_01_' + s).position).invert() };
  });
  const spine = ['spine_01', 'spine_02', 'spine_03'];
  const digits = ['index', 'middle', 'ring', 'pinky'];
  const carry = v();
  let cycle = 0,
    swing = 0;
  function pose(
    time: number,
    dt: number,
    walk: boolean,
    shot?: Support,
    glance = 0,
    background?: ExtraPose,
    reaction?: Reaction | null,
  ) {
    const action = reaction && !background && !shot ? gesture(reaction) : null;
    const lean = shot ? T.MathUtils.smoothstep(shot.time, 0, 0.54) : 0;
    const lift = shot ? Math.min(0.38, shot.elevation * 0.79) : 0;
    const depth = shot ? stanceBack(shot.depth) : 0;
    swing = shot ? 0 : T.MathUtils.damp(swing, walk ? 1 : 0, 14, dt);
    const pitch = background?.pitch ?? (shot ? 0.94 + lean * (0.42 - lift) : 0.056 + 0.052 * swing);
    cycle += dt * 8.35 * swing;
    const step = sin(cycle) * swing;
    const breath = sin(1.61 * time) * 0.003;
    orient('Root', identity);
    pelvis.position.copy(home);
    pelvis.position.y += shot ? -0.049 - 0.029 * lean : breath - 0.014 * Math.abs(step) - 0.01;
    if (background) pelvis.position.y = background.hips + breath;
    if (shot) {
      pelvis.position.x = -0.247;
      pelvis.position.z += depth;
    } else pelvis.position.x += 0.018 * step;
    const base = angles(-pitch * 0.54, shot ? -0.15 : 0.041 * step, shot ? -0.03 : 0.016 * step);
    const hips = orient('pelvis', base);
    const chest = shot
      ? frame(v(0.82, 0.42, 0.36), v(0.305, cos(pitch), -sin(pitch)))
      : angles(-pitch, -0.075 * step, 0.015 * step);
    for (let i = 0; i < 3; i++) orient(spine[i], base.clone().slerp(chest, [0.6, 0.9, 1][i]));
    orient('neck_01', shot ? angles(-0.88 + 0.23 * lift, -0.067) : angles(-0.142, -0.034 * step));
    orient(
      'head',
      background
        ? angles(background.face, background.glance, 0.019 * sin(time * 0.81))
        : shot
          ? angles(-0.253 - lean * 0.206 + lift * 0.31, -0.093, 0.038)
          : angles(
              -0.22 + sin(time * 0.98) * 0.025 + (action?.tilt ?? 0),
              glance + 0.094 * sin(0.61 * time) + (action?.turn ?? 0),
              0.012,
            ),
    );
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 'l' : 'r',
        sign = i === 0 ? -1 : 1;
      const stride = sign * step;
      const foot = background?.seated
        ? v(sign * 0.134, 0.102, -0.467 + 0.039 * sign)
        : shot
          ? v(hips.x + sign * 0.221, 0.078, depth + 0.088 * sign + 0.136)
          : v(
              sign * 0.136,
              0.078 + 0.092 * Math.max(0, cos(cycle) * sign) * swing,
              -0.202 * stride - 0.029,
            );
      limb(
        ['thigh_' + side, 'calf_' + side, 'foot_' + side],
        foot,
        v(0.155 * sign, 0, -1),
        angles(0, -sign * (shot ? 0.37 : 0.135)),
      );
      orient('clavicle_' + side, chest);
      const joint = locate('upperarm_' + side);
      const grip = !!shot && i === 1,
        bridge = !!shot && i === 0;
      const target = background
        ? i
          ? background.right
          : background.left
        : shot
          ? grip
            ? shot.grip
            : shot.bridge
          : v(
              sign * (i ? 0.291 : 0.299),
              joint.y - (i ? 0.425 : 0.492),
              joint.z - (i ? 0.226 : 0.064) + 0.161 * stride,
            );
      if (action && i === 0) target.lerp(v(-0.451, joint.y - 0.047, joint.z - 0.312), action.lift);
      const pole = shot ? (grip ? v(0.21, 1, 0.75) : v(-1, 0.3, 0.195)) : v(sign * 0.36, -0.37, 1);
      const across = bridge ? v(1, 0, 0.31) : grip ? v(0, 0, -1) : i ? v(0, 1, -0.06) : v(0, 0.65, -1);
      const forward = bridge
        ? v(0.31, -0.162, -1)
        : grip
          ? v(0.084, -1, 0)
          : i
            ? v(0.12, -0.27, -1)
            : v(sign * 0.04, -1, -0.52);
      if (action && i === 0) forward.lerp(v(-0.4, 0.21, -0.94), action.lift);
      const hand = frame(across, forward).multiply(hands[i].base);
      const wrist = limb(['upperarm_' + side, 'lowerarm_' + side, 'hand_' + side], target, pole, hand);
      if (i === 1) carry.copy(wrist).add(v(-0.016, -0.025, -0.106));
      for (let finger = 0; finger < digits.length; finger++) {
        const curl = i ? 0.74 : 0.14;
        const axis = hands[i].across;
        for (let k = 1; k <= 3; k++) {
          const b = bone(`${digits[finger]}_0${k}_${side}`);
          if (bridge) {
            const name = b.name;
            const direction = v(0.06 - 0.132 * finger, k === 1 ? -0.411 : k === 2 ? -0.318 : -0.132, -1);
            const next =
              k < 3
                ? bone(`${digits[finger]}_0${k + 1}_${side}`).position
                : v().fromArray(b.userData.tipOffset);
            const align = q().setFromUnitVectors(
              next.clone().applyQuaternion(hand).normalize(),
              direction.normalize(),
            );
            orient(name, align.multiply(hand));
          } else b.quaternion.setFromAxisAngle(axis, sign * (k === 1 ? curl : curl * 1.13));
        }
      }
      if (bridge) {
        for (let k = 1; k <= 3; k++) {
          const name = `thumb_0${k}_l`;
          const next =
            k < 3 ? bone(`thumb_0${k + 1}_l`).position : v().fromArray(bone(name).userData.tipOffset);
          const direction =
            k === 1 ? v(0.99, -0.49, -0.43) : k === 2 ? v(0.49, -0.07, -1) : v(-0.025, 0.01, -1);
          orient(
            name,
            q()
              .setFromUnitVectors(next.clone().applyQuaternion(hand).normalize(), direction.normalize())
              .multiply(hand),
          );
        }
      } else {
        bone('thumb_01_' + side).rotation.set(0.11, sign * 0.05, sign * 0.26);
        bone('thumb_02_' + side).quaternion.identity();
        bone('thumb_03_' + side).quaternion.identity();
      }
    }
    return carry;
  }
  return { pose, bone, position };
}
