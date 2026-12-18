import { motion } from '../game/motion.ts';
import { expression } from './expression.ts';
import { footwork } from './footwork.ts';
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
  recovery?: number;
  pursuit?: number;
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
  // Fit the relaxed wrap to a 28 mm butt. Pinky and index are shallower
  // than the middle two fingers. Aim and wrist share the elevation frame.
  const wrap = [0.5698, 0.6942, 0.7638, 0.5441],
    bend = [1.0971, 1.207, 0.9425, 0.9748];
  const shootingHand = angles(0.2171, -0.0239, 0.0441)
    .multiply(frame(v(0, 0, -1), v(0.099, -1, 0)))
    .multiply(hands[1].base);
  const carry = v(),
    chalkPoint = v(),
    cueDirection = v();
  const face = expression(model, bones),
    gait = footwork();
  const player = !!model.getObjectByName('player');
  const performance = { chalk: 0, rub: 0, carry, chalkPoint, cueDirection };
  let cycle = 0,
    swing = 0,
    wait = 0;
  function pose(
    time: number,
    dt: number,
    walk: boolean,
    shot?: Support,
    glance = 0,
    background?: ExtraPose,
    reaction?: Reaction | null,
    root?: T.Object3D,
  ) {
    const action = reaction && !background && !shot ? gesture(reaction) : null;
    const age = shot?.time ?? 0,
      recovery = shot?.recovery ?? 0;
    const lean = shot ? motion('address', age / 0.61) * (1 - motion('recover', recovery)) : 0;
    const contact = shot ? motion('plant', age / 0.53) * (1 - motion('release', recovery)) : 0;
    const reach = shot ? motion('shoulder', age / 0.61) * (1 - motion('recover', recovery)) : 0;
    const lift = shot ? Math.min(0.38, shot.elevation * 0.79) : 0;
    const depth = shot ? stanceBack(shot.depth) : 0;
    const gaitState = gait(!background && !shot ? root : undefined, dt, walk);
    const effort = walk ? (gaitState ? Math.min(1, gaitState.speed / 1.3) : 1) : 0;
    swing = shot ? 0 : T.MathUtils.damp(swing, effort, 13, dt);
    if (gaitState && effort > 0.09) cycle = gaitState.cycle;
    else if (!gaitState) cycle = (cycle + dt * 1.19 * swing) % 1;
    const step = motion('stride', cycle) * swing,
      balance = motion('balance', cycle) * swing;
    const t = time + (player ? 3.81 : 0);
    const idle = 1 - swing;
    const breath = motion('breathe', (t / 3.89) % 1) - 0.43;
    const weight = motion('shift', (t / 9.31) % 1) * idle;
    const check = motion('watch', (t / 6.67) % 1) * idle;
    wait = shot || walk || reaction || background ? 0 : wait + dt;
    const chalkAge = ((wait % (player ? 23.6 : 19.7)) - (player ? 10.55 : 6.1)) / 2.57;
    const chalk = (performance.chalk = shot
      ? 0
      : T.MathUtils.damp(performance.chalk, motion('chalk', chalkAge), 18, dt));
    const rub = (performance.rub = motion('rub', chalkAge) * chalk);
    const pitch =
      background?.pitch ??
      (shot
        ? 0.36 - 0.25 * recovery + lean * (1 - lift)
        : 0.055 + 0.052 * swing + 0.015 * weight + 0.081 * chalk);
    const settle = motion('settle', age / 0.73) * (1 - recovery);
    orient('Root', identity);
    pelvis.position.copy(home);
    pelvis.position.y += shot
      ? -0.029 - 0.049 * lean
      : 0.006 * breath - 0.029 * Math.abs(step) - 0.014 - 0.005 * weight;
    if (background) pelvis.position.y = background.hips + 0.005 * breath;
    if (shot) {
      pelvis.position.x = -0.247 + 0.024 * (1 - lean);
      pelvis.position.z += depth + 0.026 * (1 - lean);
    } else pelvis.position.x += 0.017 * balance + 0.026 * weight;
    const base = angles(
      -pitch * 0.54,
      shot ? -0.105 - 0.045 * lean : 0.065 * step + 0.034 * weight,
      shot ? -0.03 * lean : 0.028 * balance - 0.023 * weight,
    );
    if (gaitState) {
      // If a planted foot is at full extension, lower the hips instead of
      // sliding that shoe along the floor or changing the length of the leg.
      for (const [i, s] of ['l', 'r'].entries()) {
        const leg = bone('calf_' + s).position.length() + bone('foot_' + s).position.length() - 0.001;
        const hip = bone('thigh_' + s)
          .position.clone()
          .applyQuaternion(base)
          .add(pelvis.position)
          .add(position.get('Root')!); // The sole raises the rig origin by a few mm.
        const ankle = gaitState.feet[i].local;
        const dy = Math.sqrt(Math.max(0, leg * leg - (hip.x - ankle.x) ** 2 - (hip.z - ankle.z) ** 2));
        pelvis.position.y -= T.MathUtils.clamp(hip.y - ankle.y - dy, 0, 0.064);
      }
    }
    orient('pelvis', base);
    const chest = shot
      ? frame(v(0.82, 0.42 * reach, 0.36 * reach), v(0.106 + 0.199 * lean, cos(pitch), -sin(pitch)))
      : angles(
          -pitch - 0.012 * breath,
          -0.093 * step + 0.042 * check + 0.08 * chalk,
          0.019 * balance + 0.028 * weight,
        );
    for (let i = 0; i < 3; i++) orient(spine[i], base.clone().slerp(chest, [0.57, 0.88, 1][i]));
    const look = glance + 0.14 * check + (action?.turn ?? 0);
    orient(
      'neck_01',
      shot
        ? angles(-0.23 + (-0.65 + 0.23 * lift) * lean, -0.067 * lean)
        : angles(-0.126 - 0.12 * chalk, 0.33 * look - 0.034 * step),
    );
    const pursuit = shot ? motion('release', (age - 2.34) / 0.58) : 0;
    const track = pursuit * (shot?.pursuit ?? 0);
    orient(
      'head',
      background
        ? angles(background.face, background.glance, 0.019 * sin(time * 0.81))
        : shot
          ? angles(
              -0.239 - 0.184 * settle + lift * 0.31 + 0.121 * pursuit,
              -0.085 + 0.042 * pursuit + 0.76 * track,
              0.039 * lean,
            )
          : angles(
              -0.166 + breath * 0.036 - 0.037 * check - 0.168 * chalk + (action?.tilt ?? 0),
              look + 0.022 * sin(t * 1.1),
              0.023 * weight + 0.016 * check + 0.083 * chalk,
            ),
    );
    face?.(time, lean, glance, shot?.time, reaction, track);
    // Chalk and right hand share the very same shaft anchor; the left hand
    // never chases a chalk cube interpolated independently in world space.
    cueDirection
      .set(0.049 + 0.031 * step + 0.73 * chalk, -1, 0.084 + 0.041 * weight - 0.18 * chalk)
      .normalize();
    const hold = v(
      0.291 - 0.038 * chalk,
      position.get('spine_03')!.y - 0.254 + 0.032 * balance + 0.044 * chalk,
      -0.239 + 0.105 * step - 0.073 * chalk,
    );
    const carryOffset = v(-0.016, -0.025, -0.106);
    if (!shot && !background) hold.y = Math.max(0.922, hold.y);
    chalkPoint.copy(hold).add(carryOffset).addScaledVector(cueDirection, -0.618);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 'l' : 'r',
        sign = i === 0 ? -1 : 1;
      const stride = sign * step,
        shoe = gaitState?.feet[i];
      const foot = background?.seated
        ? v(sign * 0.134, 0.102, -0.467 + 0.039 * sign)
        : shot
          ? v(-0.247 + sign * 0.221, 0.078, depth + 0.088 * sign + 0.136)
          : (shoe?.local ??
            v(
              sign * 0.136,
              0.078 + 0.069 * Math.max(0, cos(cycle * 2 * Math.PI) * sign) * swing,
              -0.202 * stride - 0.029,
            ));
      limb(
        ['thigh_' + side, 'calf_' + side, 'foot_' + side],
        foot,
        v(0.155 * sign, 0, -1),
        angles(shoe?.roll ?? 0, (shoe?.turn ?? 0) - sign * (shot ? 0.37 : 0.135)),
      );
      orient(
        'clavicle_' + side,
        chest
          .clone()
          .multiply(
            angles(0, shot ? 0 : 0.048 * stride, shot ? 0 : sign * (0.022 * breath + 0.075 * chalk)),
          ),
      );
      const joint = locate('upperarm_' + side);
      const grip = !!shot && i === 1,
        bridge = !!shot && i === 0;
      const target = background
        ? i
          ? background.right
          : background.left
        : shot
          ? (grip ? shot.grip : shot.bridge).clone()
          : i
            ? hold.clone()
            : v(
                -0.299 - 0.018 * weight,
                joint.y - 0.493 + 0.012 * breath,
                joint.z - 0.087 + 0.16 * stride,
              );
      if (shot) {
        if (bridge) {
          target.lerp(v(-0.46, joint.y - 0.34, depth - 0.36), 1 - contact);
          // Travel over the cushion before the fingers spread and land.
          target.y += 0.205 * contact * (1 - contact);
        }
      }
      if (action && i === 0) target.lerp(v(-0.44, joint.y - 0.075, joint.z - 0.286), action.lift);
      if (!i && chalk > 0) target.lerp(chalkPoint.clone().add(v(-0.065, -0.056, 0.051)), chalk);
      const pole = shot
        ? grip
          ? v(1.31 - 1.1 * lean, -0.44 + 1.44 * lean, 0.82 - 0.07 * lean)
          : v(-1, 0.3, 0.195)
        : v(sign * 0.36, -0.37, 1);
      const across = bridge ? v(1, 0, 0.31) : i ? cueDirection.clone().negate() : v(0, 0.65, -1);
      const forward = bridge ? v(0.31, -0.162, -1) : i ? v(0.12, -0.27, -1) : v(sign * 0.04, -1, -0.52);
      if (action && i === 0) forward.lerp(v(-0.4, 0.21, -0.94), action.lift);
      if (!i && chalk > 0) {
        forward.lerp(v(0.72, 0.4, -0.51), chalk);
        across.lerp(v(0.62, -0.74, 0.27), chalk).applyAxisAngle(forward.clone().normalize(), rub * 0.33);
      }
      const hand = grip
        ? angles(-shot!.elevation).multiply(shootingHand)
        : frame(across, forward).multiply(hands[i].base);
      if (bridge && contact < 1)
        hand.slerp(frame(v(0, 0.65, -1), v(-0.04, -1, -0.52)).multiply(hands[i].base), 1 - contact);
      const wrist = limb(['upperarm_' + side, 'lowerarm_' + side, 'hand_' + side], target, pole, hand);
      if (i === 1) {
        carry.copy(wrist).add(carryOffset);
        chalkPoint.copy(carry).addScaledVector(cueDirection, -0.618);
      }
      for (let finger = 0; finger < digits.length; finger++) {
        const curl = grip
          ? wrap[finger]
          : i
            ? 0.7 + finger * 0.032
            : 0.12 + 0.042 * finger + 0.19 * chalk - 0.079 * (action?.lift ?? 0);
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
            const relaxed = rotation
              .get(b.parent!.name)!
              .clone()
              .multiply(q().setFromAxisAngle(axis, -curl));
            orient(name, relaxed.slerp(align.multiply(hand), contact));
          } else
            b.quaternion.setFromAxisAngle(
              axis,
              sign * (k === 1 ? curl : curl * (grip ? bend[finger] : 1.13)),
            );
        }
      }
      if (bridge) {
        for (let k = 1; k <= 3; k++) {
          const name = `thumb_0${k}_l`;
          const next =
            k < 3 ? bone(`thumb_0${k + 1}_l`).position : v().fromArray(bone(name).userData.tipOffset);
          const direction =
            k === 1 ? v(0.79, -0.96, -0.48) : k === 2 ? v(0.68, 0.012, -1) : v(0.157, 0.068, -1);
          const bent = q()
            .setFromUnitVectors(next.clone().applyQuaternion(hand).normalize(), direction.normalize())
            .multiply(hand);
          orient(name, hand.clone().slerp(bent, contact));
        }
      } else if (grip) {
        bone('thumb_01_r').rotation.set(0.1865, 0.0692, 0.1896);
        bone('thumb_02_r').rotation.set(0.0539, 0.1414, -0.1585);
        bone('thumb_03_r').quaternion.identity();
      } else {
        bone('thumb_01_' + side).rotation.set(0.11, sign * 0.05, sign * 0.26);
        bone('thumb_02_' + side).quaternion.identity();
        bone('thumb_03_' + side).quaternion.identity();
      }
    }
    return carry;
  }
  return { pose, bone, position, performance };
}
