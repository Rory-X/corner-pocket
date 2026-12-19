import * as T from 'three';
import type { ExtraPose } from './rig.ts';

// Isolated, time-sampled character loops. None consumes the match RNG or
// responds to unplayed shots. Coordinates are in each actor's local frame.
export const positions = {
  host: { x: -3.898, z: -1.075, yaw: -Math.PI / 2 },
  visitor: { x: 1.863, z: -4.45, yaw: 1.46 },
  regular: { x: 3.81, z: -0.82, yaw: 1.81 },
};
export type Patron = keyof typeof positions;
const v = (...values: [number, number, number]) => new T.Vector3(...values);
function pulse(t: number, start: number, hold: number, span: number) {
  const smooth = T.MathUtils.smoothstep;
  return smooth(t, start, start + span) * (1 - smooth(t, start + span + hold, start + 2 * span + hold));
}
export function activity(role: Patron, t: number): ExtraPose {
  const { sin, cos } = Math;
  if (role === 'host') {
    const wipe = pulse(t % 14, 0.65, 5.74, 0.72),
      phase = 4.19 * t;
    return {
      seated: false,
      hips: 0.973,
      pitch: 0.098 + 0.114 * wipe,
      face: -0.128 - 0.279 * wipe,
      glance: -0.512 * sin(t * 0.59) * (1 - wipe) + 0.07 * wipe * sin(phase),
      left: v(-0.19, 1.162 + 0.046 * sin(t * 0.64), -0.305),
      right: v(
        0.11 + wipe * 0.184 * cos(phase),
        1.164 - 0.019 * wipe,
        -0.355 - 0.064 * wipe * sin(phase),
      ),
    };
  }
  if (role === 'regular') {
    const up = pulse(t % 19, 5.3, 2.7, 0.86);
    return {
      seated: true,
      hips: 0.67,
      pitch: 0.104 + 0.024 * sin(t * 1.5),
      face: -0.386 + 0.273 * up + 0.014 * sin(t * 3.1),
      glance: 0.093 + 0.43 * up,
      left: v(-0.083, 0.923, -0.39),
      right: v(0.059 + 0.008 * sin(0.58 * t), 0.918 + 0.014 * sin(0.94 * t), -0.347),
    };
  }
  const check = pulse(t % 21, 1.2, 2.32, 0.63) + pulse(t % 21, 10.4, 4.3, 0.92);
  return {
    seated: false,
    hips: 0.939,
    pitch: 0.057 + 0.122 * check,
    face: -0.115 - 0.293 * check,
    glance: 0.56 * (1 - check) * sin(t * 0.481) + 0.094 * check,
    left: v(-0.265 + 0.145 * check, 0.951 + 0.229 * check, -0.119 - 0.21 * check),
    right: v(0.239 - 0.117 * check, 1.042 + 0.128 * check, -0.287 - 0.017 * sin(t * 0.932)),
  };
}

/** Cull the entire guest before updating the skeleton. Critical on the low
 * cue view, and avoids the shoulder lens clipping through a nearby bystander. */
export function inView(position: T.Vector3, camera: T.Camera, frustum: T.Frustum) {
  const dx = position.x - camera.position.x,
    dz = position.z - camera.position.z;
  return dx * dx + dz * dz > 1.28 && frustum.intersectsSphere(bounds.set(position, 1.129));
}
const bounds = new T.Sphere();
