import { carryWrist, shotHands } from './handPose.ts';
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
  arch?: number;
  rail?: boolean;
  pull?: number;
  recovery?: number;
  pursuit?: number;
};

export const stanceBack = (depth: number) => T.MathUtils.clamp(depth + 0.277, 1.27, 1.46);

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
  function limb(
    names: [string, string, string],
    target: T.Vector3,
    pole: T.Vector3,
    tip: T.Quaternion,
    roll = 0,
  ) {
    const [top, mid, last] = names;
    const a = bone(mid).position,
      b = bone(last).position,
      origin = locate(top);
    // A soft reach near extension avoids the sudden elbow lock as a
    // stretching hand approaches the bed. Never scale the bones.
    if (roll > 0) {
      const distance = target.distanceTo(origin);
      const soft = 0.014 - 0.009 * T.MathUtils.smoothstep(roll, 0.8, 1);
      const start = a.length() + b.length() - soft;
      if (distance > start) {
        const length = start + soft * (1 - Math.exp((start - distance) / soft));
        target.lerp(origin, 1 - length / distance);
      }
    }
    const { joint, end } = solveLimb(origin, target, pole, a.length(), b.length());
    orient(top, q().setFromUnitVectors(a.clone().normalize(), joint.clone().sub(origin).normalize()));
    const ray = end.clone().sub(joint).normalize();
    const fore = q().setFromUnitVectors(b.clone().normalize(), ray);
    if (roll > 0) {
      // Carry pronation back through the forearm instead of twisting the wrist seam.
      const rolled = q()
        .setFromUnitVectors(b.clone().applyQuaternion(tip).normalize(), ray)
        .multiply(tip);
      fore.slerp(rolled, 0.82 * roll);
    }
    orient(mid, fore);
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
  let playHand: ReturnType<typeof shotHands> | undefined;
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
    // Lead with the bridge. The shaft lowers into an already open V, and
    // lifts free before the thumb unfolds on the return trip.
    const approach = T.MathUtils.smoothstep(age, -0.055, 0.486);
    const departure = motion('release', recovery);
    const contact = shot ? approach * (1 - T.MathUtils.smoothstep(recovery, 0.19, 0.92)) : 0;
    const spread = T.MathUtils.smoothstep(contact, 0.045, 0.72);
    const reach = shot ? motion('shoulder', age / 0.61) * (1 - motion('recover', recovery)) : 0;
    const lift = shot ? T.MathUtils.clamp(shot.elevation * 0.79, 0.025, 0.38) : 0;
    const depth = shot ? stanceBack(shot.depth) : 0;
    const railReach = shot ? 1 - T.MathUtils.smoothstep(shot.depth, 0.6, 0.82) : 0;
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
        ? 0.36 - 0.25 * recovery + lean * (1.093 - lift * 1.95)
        : 0.055 + 0.052 * swing + 0.015 * weight + 0.081 * chalk);
    const settle = motion('settle', age / 0.73) * (1 - recovery);
    orient('Root', identity);
    pelvis.position.copy(home);
    pelvis.position.y += shot
      ? -0.029 - (player ? 0.032 : 0.054) * lean
      : 0.006 * breath - 0.029 * Math.abs(step) - 0.014 - 0.005 * weight;
    if (background) pelvis.position.y = background.hips + 0.005 * breath;
    if (shot) {
      pelvis.position.x = -0.247 + 0.024 * (1 - lean);
      pelvis.position.z += depth + 0.026 * (1 - lean) - railReach * lean * 0.044;
    } else pelvis.position.x += 0.017 * balance + 0.026 * weight;
    const base = angles(
      -pitch * (shot ? 0.65 : 0.54),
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
      ? frame(v(0.82, 0.49 * reach, 0.38 * reach), v(0.106 + 0.299 * lean, cos(pitch), -sin(pitch)))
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
        ? angles(-0.23 + (-1.32 + 0.23 * lift) * lean, -0.47 * lean)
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
              -0.239 - 0.053 * settle + lift * 0.31 + 0.121 * pursuit,
              -0.014 + 0.021 * pursuit + 0.76 * track,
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
    // Stand with the upper arm hanging, the forearm forward, and the thumb
    // towards the tip. Rotate palm AND wrist offset in the same cue frame.
    cueDirection
      .set(.06 + .033*step + .856*chalk, -1, .225 + .067*weight + .19*step - .24*chalk)
      .normalize();
    const carryFrame = frame(project(X, cueDirection), v().crossVectors(cueDirection, X));
    const hold = v(
      .294 + .023*weight - .045*chalk,
      position.get('spine_03')!.y - .069 + .017*balance + .047*chalk - .054*step,
      -.275 + .024*step + .008*weight - .015*chalk,
    );
    const carryOffset = carryWrist().negate().applyQuaternion(carryFrame);
    chalkPoint.copy(hold).add(carryOffset).addScaledVector(cueDirection, -.618);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 'l' : 'r',
        sign = i === 0 ? -1 : 1;
      const stride = sign * step,
        shoe = gaitState?.feet[i];
      const foot = background?.seated
        ? v(sign * 0.134, 0.102, -0.467 + 0.039 * sign)
        : shot
          ? v(-0.247 + sign * 0.221, 0.078, depth + 0.052 * sign + 0.162)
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
            angles(
              0,
              shot ? -0.04 * reach : 0.048 * stride,
              shot
                ? (i ? -0.11 : 0.1 - railReach * 0.124) * reach
                : sign * (0.022 * breath + 0.075 * chalk),
            ),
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
      if (bridge) {
        target.lerp(v(-0.415, joint.y - 0.31, depth - 0.405), 1 - contact);
        // Clear the rail, then settle. Return by a lower arc once the
        // moving shaft has left the bridge and the fingers begin to fold.
        target.y += (0.44 - 0.116 * departure) * contact * (1 - contact);
      }
      if (action && i === 0) target.lerp(v(-0.44, joint.y - 0.075, joint.z - 0.286), action.lift);
      if (!i && chalk > 0) target.lerp(chalkPoint.clone().add(v(-0.065, -0.056, 0.051)), chalk);
      const pole = shot
        ? grip
          ? v(1.31 - 1.404 * lean, -0.44 + 1.44 * lean, 0.82 + 0.18 * lean)
          : v(-0.81, 0.615 + railReach * 1.48, 0.09)
        : i && !background ? v(.255, -.6, 1) : v(sign * 0.36, -0.37, 1);
      const across = i ? cueDirection.clone().negate() : v(0, 0.65, -1);
      const forward = i ? v(0.12, -0.27, -1) : v(sign * 0.04, -1, -0.52);
      if (action && i === 0) forward.lerp(v(-0.4, 0.21, -0.94), action.lift);
      if (!i && chalk > 0) {
        forward.lerp(v(0.72, 0.4, -0.51), chalk);
        across.lerp(v(0.62, -0.74, 0.27), chalk).applyAxisAngle(forward.clone().normalize(), rub * 0.33);
      }
      const hand = frame(across, forward).multiply(hands[i].base);
      const carrying = i === 1 && !background && !shot;
      if (carrying || shot) {
        playHand ??= shotHands(bone, hands, frame);
        if (!shot) hand.copy(carryFrame).multiply(playHand(false, 0, 1, false, true));
        else if (bridge) hand.slerp(playHand(true, shot.arch ?? 0, spread, shot.rail), spread);
        else hand.copy(angles(-shot.elevation)).multiply(playHand(false, shot.pull ?? 0, 1));
      }
      const wrist = limb(
        ['upperarm_' + side, 'lowerarm_' + side, 'hand_' + side],
        target,
        pole,
        hand,
        bridge ? contact : carrying ? .85 : 0,
      );
      if (i === 1) {
        carry.copy(wrist).add(carryOffset);
        chalkPoint.copy(carry).addScaledVector(cueDirection, -0.618);
      }
      if (shot || carrying) continue;
      for (let finger = 0; finger < digits.length; finger++) {
        const curl = i
          ? 0.7 + finger * 0.032
          : 0.237 + 0.058 * finger + 0.09 * chalk - 0.079 * (action?.lift ?? 0);
        for (let k = 1; k <= 3; k++) {
          const b = bone(`${digits[finger]}_0${k}_${side}`);
          b.quaternion.setFromAxisAngle(hands[i].across, sign * (k === 1 ? curl : curl * 1.13));
        }
      }
      bone('thumb_01_' + side).rotation.set(0.11, sign * 0.05, sign * 0.26);
      bone('thumb_02_' + side).quaternion.identity();
      bone('thumb_03_' + side).quaternion.identity();
    }
    return carry;
  }
  return { pose, bone, position, performance };
}
