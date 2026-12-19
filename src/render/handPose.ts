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

// Rail bridge: index hooks OVER the shaft, the thumb forms the inside stop.
// The other three fingers bear the load on the wood, not in the pocket void.
// Interpolate these keys in millimetre height above the cap, not cue power.
const flush: HandKey = {
  wrist:[-0.107203, 0.028614, 0.118714],
  palm: [0.45224, 0.15036, 0.12597],
  fingers: [
    [0.90982, -0.05704, 0.48592, 1.03772],
    [-0.00058, 0.28098, 0.49683, 0.51289],
    [-0.30919, 0.26125, 0.62556, 0.35909],
    [-0.55485, 0.39784, 0.45215, 0.38685],
  ],
  thumb: [
    [0.68325, -0.0799, -0.98381],
    [0.72259, -0.30199, -0.90079],
    [0.28599, -0.13686, -1.09086],
  ],
};
const cushion: HandKey = {
  wrist:[-0.105906, 0.029841, 0.113129],
  palm: [0.48942, 0.15039, 0.04842],
  fingers: [
    [0.83405, -0.04842, 0.22772, 0.99318],
    [-0.04723, 0.40303, 0.426, 0.43254],
    [-0.40207, 0.3089, 0.63254, 0.43672],
    [-0.66023, 0.43846, 0.59307, 0.48838],
  ],
  thumb: [
    [0.76112, -0.1826, -0.79208],
    [0.57664, -0.12706, -0.9106],
    [0.15119, -0.23887, -1.06197],
  ],
};
const raised: HandKey = {
  wrist:[-0.102, 0.031, 0.082],
  palm: [0.336, 0.17, 0.16],
  fingers: [
    [1.27605, -0.35752, 0.58672, 1.48807],
    [-0.47, 0.52, 0.35, 0.40],
    [-0.78, 0.43, 0.45, 0.40],
    [-1.22, 0.50, 0.41, 0.39],
  ],
  thumb: [
    [1.03674, -0.12206, -0.58406],
    [0.52496, -0.16762, -1.04045],
    [0.16566, -0.19957, -1.0689],
  ],
};

const tower: HandKey = {
  wrist:[-0.098103, 0.075178, 0.102098],
  palm: [0.33497, 0.08902, 0.58456],
  fingers: [
    [1.42235, -0.06791, 0.63499, 1.43809],
    [-0.60277, 0.874, 1.02982, 1.83994],
    [-0.81806, 0.6182, 0.98783, 1.5858],
    [-1.22963, 1.04793, 1.07118, 0.96696],
  ],
  thumb: [
    [0.84486, -0.25504, -0.67222],
    [0.45802, -0.29984, -0.79522],
    [-0.00699, -0.24602, -1.20488],
  ],
};

const steep: HandKey = {
  wrist:[-0.105419, 0.081597, 0.110787],
  palm: [0.33964, 0.07286, 1.16341],
  fingers: [
    [1.18816, -0.4227, 0.32749, 0.84458],
    [-2.53151, 1.09348, 1.09899, 1.93709],
    [-2.1763, 0.6576, 1.01779, 2.00906],
    [-1.86, 0.9485, 0.91976, 0.77436],
  ],
  thumb: [
    [0.93844, -0.27115, -1.06297],
    [0.54584, -0.19464, -0.80084],
    [0.40775, -0.17908, -0.96566],
  ],
};

// A smaller circle for the 20 mm shaft, not the 28 mm playing grip.
const upright: HandKey = {
  wrist:[0.025703, 0.100556, 0.0],
  palm: [0.12646, 0.20186, -0.10796],
  fingers: [
    [0.6791, 0.71354, 0.79358, -0.60631],
    [0.72648, 1.00021, 0.93172, -0.03691],
    [0.7214, 0.54135, 1.19494, 0.11426],
    [0.3641, 0.28613, 1.09556, -0.50134],
  ],
  thumb: [
    [-0.87074, -0.41839, -0.20344],
    [-0.50226, -0.927, -0.50201],
    [0.02971, -0.60765, 0.42871],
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
const railKeys = [flush,cushion,raised,tower,steep];
export const railHeights = [.009,.016,.033,.063,.083];
export function railPhase(height:number){
  for(let i=1;i<railHeights.length;i++){
    if(height <= railHeights[i]) return i-1 + Math.max(0,(height-railHeights[i-1])/(railHeights[i]-railHeights[i-1]));
  }
  return railHeights.length-1;
}
export function bridgeWrist(phase: number, rail = false) {
  if(rail) return v(...railKeys[Math.floor(phase)].wrist).lerp(v(...railKeys[Math.ceil(phase)].wrist),phase%1);
  return v(...open.wrist).lerp(v(...(phase < 0 ? low : high).wrist), Math.abs(phase));
}
export const carryWrist = () => v(...upright.wrist);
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
            : v(Math.sin(yaw)*Math.cos(row[k+1]), -Math.sin(row[k+1]), -Math.cos(yaw)*Math.cos(row[k+1]));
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
  const rail = railKeys.map(key=>fit(key,'l',true)),
    carry = fit(upright, 'r');
  const grip = fit(cradle, 'r'),
    pull = fit(backswing, 'r');
  const loose = q();
  return (left: boolean, phase: number, plant: number, onRail = false, standing = false) => {
    const a = left ? (onRail ? rail[Math.floor(phase)] : rest) : standing ? carry : grip,
      b = left ? (onRail ? rail[Math.ceil(phase)] : phase < 0 ? down : up) : pull;
    const t = onRail ? phase%1 : Math.abs(phase);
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
