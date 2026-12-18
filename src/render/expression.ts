import * as T from 'three';
import { motion } from '../game/motion.ts';
import { script, type Reaction } from '../game/remarks.ts';
import { takes } from './voiceKeys.ts';

/** Three compact channels per sample, in the same transport as ClubAudio.speak.
 * Missing/silent frames close the lips. Deliberately independent of volume. */
export function lips(reaction?: Reaction | null) {
  const keys = reaction ? takes[reaction.line] : '';
  const frame = ((reaction?.time ?? 0) - 0.045) * 0.983 * 25;
  const i = Math.floor(frame),
    f = frame - i;
  const read = (n: number) => (n >= 0 && n < keys.length ? parseInt(keys[n], 16) / 15 : 0);
  const channel = (j: number) => (1 - f) * read(3 * i + j) + f * read(3 * i + j + 3);
  return { open: channel(0), round: channel(1), spread: channel(2) };
}

// Load bindings once, not by traversing the scene every frame. Lid, lash and
// brow meshes share the same named shape controls, not the same target order.
export function expression(model: T.Object3D, bones: Map<string, T.Bone>) {
  const left = bones.get('eye_l'),
    right = bones.get('eye_r');
  if (!left || !right) return;
  const host = model.getObjectByName('mark') !== undefined;
  const targets = new Map<string, { array: number[]; index: number }[]>();
  model.traverse((mesh) => {
    if (!(mesh instanceof T.SkinnedMesh) || !mesh.morphTargetInfluences) return;
    for (const [key, index] of Object.entries(mesh.morphTargetDictionary ?? {})) {
      const channel = targets.get(key) ?? [];
      channel.push({ array: mesh.morphTargetInfluences, index });
      targets.set(key, channel);
    }
  });
  const set = (key: string, w: number) => {
    const channel = targets.get(key);
    if (!channel) return;
    for (const c of channel) c.array[c.index] = T.MathUtils.clamp(w, 0, 1);
  };
  const phase = host ? 0 : 2.973;
  const patterns = [0.0, 3.19, 7.62, 7.93, 11.66, 14.13, 19.06];
  return (
    time: number,
    focus: number,
    glance: number,
    shot: number | undefined,
    reaction?: Reaction | null,
    track = 0,
  ) => {
    const t = time + phase;
    const beat = (t + 1.42) % 22.77;
    let blink = 0;
    for (const onset of patterns)
      if (beat >= onset && beat < onset + 0.192) blink = motion('blink', (beat - onset) / 0.192);
    // Never close the eyes during final delivery. Look along the actual shot,
    // glancing back down to the cue once before shifting focus to the object ball.
    const age = shot ?? 0;
    if (age > 1.54 && age < 2.65) blink *= 1 - focus;
    const lookBack = T.MathUtils.smoothstep(age, 0.48, 0.6) - T.MathUtils.smoothstep(age, 1.19, 1.32);
    const glanceAway = motion('watch', (t * 0.29) % 1);
    const shift =
      (glance * 0.39 + 0.079 * glanceAway) * (1 - focus) +
      focus * (-0.007 + 0.028 * lookBack) +
      0.21 * track;
    const r = reaction?.time ?? 0,
      type = reaction ? script[reaction.line][1] : null;
    const talk = motion('grin', r / 1.82),
      smirk = type === 'tease' ? talk : type === 'nod' ? 0.52 * talk : 0;
    const look = T.MathUtils.lerp(
      -0.133 + glanceAway * 0.049 + 0.116 * talk,
      0.182 - 0.21 * lookBack,
      focus,
    );
    const convergence = 0.003 + focus * (0.012 + 0.026 * lookBack);
    left.rotation.set(look, shift - convergence, 0, 'YXZ');
    right.rotation.set(look, shift + convergence, 0, 'YXZ');
    const { open, round, spread } = lips(reaction);
    const doubt = type === 'shake' ? talk : 0;
    const squint = (0.21 + 0.097 * focus + 0.087 * smirk) * (1 - blink);
    const loud = motion('signal', r / 1.58);
    for (const side of ['left', 'right']) {
      const l = side === 'left';
      set(`eye-${side}-closure`, blink);
      set(`eye-${side}-slit`, squint);
      set(`eye-${side}-opened-up`, (1 - blink) * (0.11 * talk + 0.095 * open));
      set(`eyebrows-${side}-inner-up`, (host ? .035 : .102)*(1-focus) + 0.31 * doubt + 0.105 * open);
      set(`eyebrows-${side}-extern-up`, smirk * (l ? 0.51 : 0.081));
      set(`eyebrows-${side}-up`, 0.046 + 0.056 * glanceAway + 0.15 * loud + 0.08 * open);
      set(`eyebrows-${side}-down`, 0.18 * focus + (l ? 0.027 : 0.079));
      set(`smile-${side}`, (host ? 0.062 : 0.027) + smirk * (l ? 0.49 : 0.29));
      set(`nose-${side}-dilatation`, 0.035 + 0.037 * Math.sin(1.62 * t) + 0.15 * open);
      set(`nose-${side}-elevation`, smirk * (l ? 0.11 : 0.046));
    }
    set('mouth-open', open * 0.48 + 0.051 * spread);
    set('mouth-pursing', 0.24 * round);
    set('mouth-protusion', 0.13 * round);
    set('mouth-retraction', 0.29 * spread);
    set('mouth-upward-retraction', 0.17 * smirk);
    set('mouth-parling', 0.13 * open);
    set('mouth-eversion', 0.098 * round);
    set('mouth-depression', 0.19 * doubt + 0.08 * open);
    set('mouth-elevation', 0.1 * spread);
    set('mouth-compression', (0.077 + 0.17 * focus) * (1 - open));
  };
}
