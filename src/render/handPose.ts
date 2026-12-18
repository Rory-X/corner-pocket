import * as T from 'three';

type Vector = [number, number, number];
type Digit = [number, number, number, number];
type HandKey = {
  wrist: Vector;
  palm: Vector;
  rake?: number;
  fingers: [Digit, Digit, Digit, Digit];
  thumb: [Vector, Vector, Vector];
};

// Authored in the shaft frame (+Z = butt). Bridge keys describe absolute
// height above the bed. Each row is fan angle followed by three downward
// inclinations. Pads and the palm heel stay down as the knuckles rise.
const low: HandKey = {
  wrist: [-0.08279, 0.03122, 0.09372],
  palm: [0.30625, 0.11457, -0.01434],
  fingers: [
    [0.527, 0.626, 0.206, 0.28],
    [0.34673, 0.40951, 0.42212, 0.28584],
    [-0.04144, 0.41596, 0.37933, 0.51201],
    [-0.65268, 0.65115, 0.45447, 0.29752],
  ],
  thumb: [
    [0.59609, -0.35474, -0.50622],
    [0.838, -0.201, -0.706],
    [0.526, 0.80083, -0.41549],
  ],
};
const open: HandKey = {
  wrist: [-0.08088, 0.02723, 0.09328],
  palm: [0.3304, 0.14531, 0.02802],
  fingers: [
    [0.578, 0.695, 0.156, 0.31],
    [0.30558, 0.47676, 0.34691, 0.29601],
    [-0.0598, 0.44883, 0.4723, 0.23455],
    [-0.70848, 0.5559, 0.51742, 0.25915],
  ],
  thumb: [
    [0.72835, -0.18287, -0.72597],
    [0.724, -0.161, -0.69261],
    [0.445, 0.85323, -0.46757],
  ],
};
const high: HandKey = {
  wrist: [-0.07765, 0.02237, 0.08835],
  palm: [0.33454, 0.28795, 0.11417],
  fingers: [
    [0.54789, 0.766, 0.454, 0.468],
    [0.29706, 0.65164, 0.40743, 0.38312],
    [-0.09826, 0.53084, 0.51642, 0.44969],
    [-0.86233, 0.60397, 0.62469, 0.29951],
  ],
  thumb: [
    [0.76536, -0.11042, -0.52911],
    [0.691, 0.16657, -0.83387],
    [0.20281, 0.67085, -0.3222],
  ],
};

// On the cushion the cue slides along the side of the tucked thumb, not
// through the high cloth V. Keep the fingertips clear of the moving white.
const cushion: HandKey = {
  wrist: [-0.1025, 0.0329, 0.098],
  palm: [0.325, 0.063, -0.012],
  fingers: [
    [0.18, 0.45, 0.217, 0.213],
    [0.1, 0.41, 0.323, 0.265],
    [-0.17, 0.41, 0.349, 0.364],
    [-0.66, 0.514, 0.413, 0.344],
  ],
  thumb: [
    [0.846, -0.319, -0.36],
    [0.472, -0.067, -0.884],
    [-0.04, -0.2, -0.94],
  ],
};

// Grip rows are three local flexions followed by MCP spread. The front
// fingers carry the cue while the ring and little fingers release on the draw.
const cradle: HandKey = {
  wrist: [0.02519, 0.1002, 0.0],
  palm: [0.16238, 0.32137, -0.05638],
  fingers: [
    [0.74975, 0.66538, 0.74476, 0.06802],
    [0.78435, 0.88352, 0.58605, -0.0093],
    [0.66167, 0.60769, 0.90862, 0.05148],
    [0.37801, 0.28696, 0.72931, -0.44316],
  ],
  thumb: [
    [-0.96455, -0.47791, -0.19486],
    [-0.53163, -0.67374, -0.3278],
    [-0.25, -0.98, -0.26],
  ],
};
const backswing: HandKey = {
  wrist: [0.02429, 0.09696, -0.032],
  rake: 0.32,
  palm: [0.192, 0.0674, -0.0354],
  fingers: [
    [0.719, 0.74, 0.728, -0.356],
    [0.559, 0.982, 0.92, -0.137],
    [0.461, 0.531, 0.921, -0.103],
    [0.089, 0.109, 0.342, -0.451],
  ],
  thumb: [
    [-0.78, -0.078, 0.048],
    [-0.464, -0.844, -0.131],
    [-0.256, -1.05, 0.072],
  ],
};

const v = (...p: number[]) => new T.Vector3(...p);
const q = () => new T.Quaternion();
export const bridgePhase = (height: number) =>
  T.MathUtils.clamp((height - 0.04) / (height < 0.04 ? 0.008 : 0.016), -1, 1);
export const gripPhase = (draw: number) => T.MathUtils.smoothstep(draw, 0, 0.184);
export function bridgeWrist(phase: number, rail = false) {
  if (rail) return v(...cushion.wrist);
  return v(...open.wrist).lerp(v(...(phase < 0 ? low : high).wrist), Math.abs(phase));
}
export function gripWrist(phase: number) {
  return v(...cradle.wrist).lerp(v(...backswing.wrist), phase);
}

/** Retarget once per skeleton. Convert world-space pad directions into local
 * joint rotations, so the fingers can open while the arm is still arriving. */
export function shotHands(
  bone: (name: string) => T.Bone,
  hands: { across: T.Vector3; base: T.Quaternion }[],
  frame: (right: T.Vector3, along: T.Vector3) => T.Quaternion,
) {
  const fingers = ['index', 'middle', 'ring', 'pinky', 'thumb'];
  function fit(key: HandKey, side: 'l' | 'r', onCushion = false) {
    const left = side === 'l';
    const { across, base } = hands[left ? 0 : 1];
    const [skew, arch, roll] = key.palm;
    // The player's longer fingers encroach further into the V than Mark's.
    // Widen the first knuckle a fraction, keeping the pad down.
    const fan = left && !onCushion && bone('middle_01_l').position.length() > 0.116 ? -0.074 : 0;
    const palm = (
      left
        ? frame(v(1, roll, skew), v(skew, arch, -1))
        : frame(v(roll, arch, -1), v(skew, -1, key.rake ?? 0))
    ).multiply(base);
    const spreadAxis = v(-1, 0, 0).applyQuaternion(palm.clone().invert());
    const joints = fingers.flatMap((digit, i) => {
      let parent = palm;
      return [0, 1, 2].map((k) => {
        const name = `${digit}_0${k + 1}_${side}`,
          b = bone(name);
        const row = key.fingers[i];
        if (!left && digit !== 'thumb') {
          const angle = q().setFromAxisAngle(across, row[k]);
          if (!k) angle.premultiply(q().setFromAxisAngle(spreadAxis, row[3]));
          return { b, angle };
        }
        const next =
          k < 2 ? bone(`${digit}_0${k + 2}_${side}`).position : v().fromArray(b.userData.tipOffset);
        const yaw = digit === 'thumb' ? 0 : row[0] + (i === 0 && k === 0 ? fan : 0);
        const direction =
          digit === 'thumb'
            ? v(...key.thumb[k]).normalize()
            : v(Math.sin(yaw), -Math.tan(row[k + 1]), -Math.cos(yaw)).normalize();
        const world = q()
          .setFromUnitVectors(next.clone().applyQuaternion(palm).normalize(), direction)
          .multiply(palm);
        const angle = parent.clone().invert().multiply(world);
        parent = world;
        return { b, angle };
      });
    });
    return { palm, joints };
  }
  const rest = fit(open, 'l'),
    down = fit(low, 'l'),
    up = fit(high, 'l');
  const rail = fit(cushion, 'l', true);
  const grip = fit(cradle, 'r'),
    pull = fit(backswing, 'r');
  const loose = q();
  return (left: boolean, phase: number, plant: number, onRail = false) => {
    const a = left ? rest : grip,
      b = left ? (onRail ? rail : phase < 0 ? down : up) : pull;
    const t = onRail ? 1 : Math.abs(phase);
    for (let i = 0; i < a.joints.length; i++) {
      const { b: joint, angle } = a.joints[i];
      joint.quaternion.slerpQuaternions(angle, b.joints[i].angle, t);
      if (left && plant < 1) {
        loose.setFromAxisAngle(hands[0].across, i < 12 ? -0.15 - 0.04 * Math.floor(i / 3) : 0);
        joint.quaternion.slerp(loose, 1 - plant);
      }
    }
    return q().slerpQuaternions(a.palm, b.palm, t);
  };
}
