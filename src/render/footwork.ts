import * as T from 'three';
import { motion } from '../game/motion.ts';

const up = new T.Vector3(0, 1, 0);
const wrap = (value: number) => Math.atan2(Math.sin(value), Math.cos(value));
const vec = () => new T.Vector3();

/** Two world-space ankle anchors. A planted shoe stays where it landed as
 * the root turns, strafes or walks backwards. Only the free foot is retargeted.
 * A skip or change of lens is not a two-metre step. */
export function footwork() {
  const feet = [-1, 1].map((sign) => ({
    sign,
    world: vec(),
    home: vec(),
    local: vec(),
    angle: 0,
    roll: 0,
    turn: 0,
  }));
  const previous = vec(),
    delta = vec(),
    start = vec(),
    goal = vec();
  let swing = -1,
    next = 1,
    phase = 0,
    fromAngle = 0,
    heading = 0,
    running = false,
    period = 0.36;
  return (root: T.Object3D | undefined, dt: number, walk: boolean) => {
    if (!root) {
      running = false;
      return;
    }
    const yaw = root.rotation.y;
    delta.subVectors(root.position, previous);
    const distance = delta.length();
    const turn = wrap(yaw - heading);
    const reset = !running || dt > 0.14 || distance > 0.27 || Math.abs(turn) > 0.68;
    const speed = reset ? 0 : Math.min(1.9, distance / Math.max(0.001, dt));
    if (reset) {
      swing = -1;
      phase = 0;
      next = 1;
    }
    let largest = 0,
      choice = -1;
    for (const [i, f] of feet.entries()) {
      f.home
        .set(f.sign * (walk ? 0.116 : 0.136), 0.078, f.sign * 0.022 - 0.026)
        .applyAxisAngle(up, yaw)
        .add(root.position);
      if (reset) {
        f.world.copy(f.home);
        f.angle = yaw;
      }
      const error = f.world.distanceTo(f.home) + 0.095 * Math.abs(wrap(f.angle - yaw));
      if (error > largest) {
        largest = error;
        choice = i;
      }
      f.roll = 0;
    }
    if (swing === -1 && ((walk && speed > 0.12 && largest > 0.038) || largest > 0.125)) {
      swing = largest > 0.18 || !walk ? choice : next;
      const f = feet[swing];
      fromAngle = f.angle;
      start.copy(f.world);
      phase = 0;
      period = T.MathUtils.clamp(0.398 - 0.091 * speed, 0.237, 0.398);
      // Short pickup on the first step; the other shoe starts directly below the hip.
      if (largest < 0.112 && speed > 0.29) period *= 0.58;
      next = 1 - swing;
    }
    if (swing !== -1) {
      phase = Math.min(1, phase + dt / period);
      const f = feet[swing];
      const lead = walk ? Math.min(0.204, speed * period * 0.525) : 0;
      goal.copy(f.home).addScaledVector(delta.normalize(), lead);
      const w = motion('swing', phase);
      f.world.lerpVectors(start, goal, w);
      f.world.y += (0.033 + 0.023 * speed) * motion('clearance', phase);
      f.angle = fromAngle + wrap(yaw - fromAngle) * w;
      f.roll = motion('roll', phase) * (0.3 + 0.4 * speed);
      if (phase === 1) swing = -1;
    }
    for (const f of feet) {
      f.local.subVectors(f.world, root.position).applyAxisAngle(up, -yaw);
      f.turn = wrap(f.angle - yaw);
    }
    previous.copy(root.position);
    heading = yaw;
    running = true;
    const cycle = ((swing === -1 ? next : swing) + (phase % 1)) * 0.5;
    return { feet, cycle, speed };
  };
}
