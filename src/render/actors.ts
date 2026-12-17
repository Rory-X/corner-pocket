import { stanceDepth, bridgeReach } from './stance.ts';
import { makeShooter, face, patch } from './tailor.ts';
import * as T from 'three';
import { H, R } from '../game/constants.ts';
import type { Aim, Ball } from '../game/types.ts';
import {
  batch,
  box,
  cyl,
  fade,
  flat,
  group,
  lathe,
  rod,
  sphere,
  surface,
  torus,
  type Mat,
  type Parent,
  type XYZ,
} from './primitives.ts';
import type { Finishes } from './table.ts';

function cue(parent: Parent, f: Finishes) {
  const g = group(parent),
    maple = surface(0xf0c68d, 0.37),
    bone = surface(0xfff4d8, 0.32),
    chalk = surface(0x456d88, 0.95);
  const section = (z0: number, z1: number, r0: number, r1: number, m: Mat) =>
    rod(g, m, [0, 0, z0], [0, 0, z1], r0, r1, 32);
  section(0, 0.004, 0.0053, 0.0061, chalk);
  section(0.004, 0.023, 0.0061, 0.0062, bone);
  section(0.023, 0.743, 0.0062, 0.0108, maple);
  section(0.743, 0.761, 0.0108, 0.0114, f.trim);
  section(0.761, 1.052, 0.0114, 0.0133, f.walnut);
  section(1.052, 1.362, 0.0133, 0.0146, f.leather);
  section(1.362, 1.464, 0.0146, 0.0154, f.espresso);
  section(1.464, 1.482, 0.0154, 0.015, f.trim);
  for (const p of [0.748, 0.758, 1.035, 1.049, 1.362, 1.371, 1.447])
    section(p, p + 0.003, 0.011 + (p - 0.74) * 0.006, 0.011 + (p - 0.74) * 0.006, f.bronze);
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * i) / 3;
    rod(
      g,
      f.ivory,
      [0.012 * Math.cos(a), 0.012 * Math.sin(a), 0.798],
      [0.0125 * Math.cos(a), 0.0125 * Math.sin(a), 0.945],
      0.00145,
      0.00012,
      8,
    );
  }
  section(0.028, 0.029, 0.00638, 0.00638, f.espresso);
  batch(g);
  return g;
}

function bridgeHand(parent: Parent, withArm = true) {
  // Open bridge. The gloved index knuckle and thumb form a V under the shaft.
  const hand = group(parent);
  const skin = surface(0xba7251, 0.69),
    glove = surface(0x1c2527, 0.85),
    cuff = surface(0x101619, 0.73),
    seam = surface(0xbd8957, 0.54);
  const palm = sphere(hand, glove, -0.034, -0.021, 0.033, 0.044, 0.022, 0.063);
  palm.rotation.y = -0.39;
  if (withArm) rod(hand, skin, [-0.063, -0.022, 0.062], [-0.252, 0.035, 0.446], 0.032, 0.054, 24);
  rod(hand, cuff, [-0.058, -0.023, 0.057], [-0.073, -0.018, 0.091], 0.034, 0.035, 24);
  rod(hand, seam, [-0.073, -0.018, 0.09], [-0.074, -0.018, 0.093], 0.0354, 0.0354, 24);
  const finger = (a: XYZ, b: XYZ, c: XYZ, r: number, base: Mat, tip: Mat) => {
    rod(hand, base, a, b, r, r * 0.91);
    sphere(hand, base, ...a, r);
    sphere(hand, base, ...b, r * 0.92);
    rod(hand, tip, b, c, r * 0.93, r * 0.83);
    sphere(hand, tip, ...c, r * 0.83);
  };
  finger(
    [-0.019, -0.012, 0.002],
    [-0.019, -0.019, -0.038],
    [-0.025, -0.033, -0.079],
    0.0117,
    glove,
    glove,
  );
  finger(
    [-0.041, -0.016, 0.002],
    [-0.054, -0.029, -0.044],
    [-0.059, -0.035, -0.084],
    0.0102,
    glove,
    skin,
  );
  finger([-0.059, -0.019, 0.014], [-0.081, -0.03, -0.018], [-0.093, -0.035, -0.052], 0.0099, skin, skin);
  finger([-0.069, -0.024, 0.037], [-0.094, -0.033, 0.014], [-0.115, -0.036, -0.006], 0.0084, skin, skin);
  finger([-0.011, -0.021, 0.05], [0.008, -0.014, 0.022], [0.016, -0.005, -0.006], 0.012, glove, glove);
  for (const [x, z] of [
    [-0.059, -0.084],
    [-0.093, -0.052],
    [-0.115, -0.006],
  ])
    sphere(hand, skin, x, -0.03, z, 0.0055, 0.003, 0.006);
  for (const sign of [-1, 1]) {
    rod(
      hand,
      seam,
      [-0.026 + sign * 0.012, -0.003, 0.012],
      [-0.061 + sign * 0.008, -0.004, 0.058],
      0.00068,
    );
  }
  for (let i = 0; i < 4; i++)
    rod(
      hand,
      cuff,
      [-0.043 - i * 0.004, 0.0002, 0.018 + i * 0.006],
      [-0.031 - i * 0.004, 0.0002, 0.023 + i * 0.006],
      0.0009,
    );
  batch(hand);
  return hand;
}
function makeRest(rig: T.Group, axis: T.Group, f: Finishes) {
  const rest = group(rig),
    metal = f.bronze,
    foot = f.trim;
  // Felt-friendly rubber feet, brass spider and a shallow V below the moving shaft.
  for (const sign of [-1, 1]) {
    rod(rest, metal, [0, 0.014, 0], [sign * 0.042, 0.005, 0], 0.005, 0.0036);
    cyl(rest, foot, sign * 0.042, 0.0033, 0, 0.0057, 0.0066, 0.0061);
    rod(rest, metal, [0, 0.014, 0], [sign * 0.014, 0.033, 0], 0.004, 0.0038);
    sphere(rest, foot, sign * 0.014, 0.033, 0, 0.0041);
  }
  sphere(rest, metal, 0, 0.0145, 0, 0.008);
  rod(rest, metal, [0, 0.0145, 0], [-0.019, 0.015, 0.062], 0.007, 0.0078);
  rod(rest, f.walnut, [-0.019, 0.015, 0.062], [-0.43, 0.08, 1.64], 0.0078, 0.014);
  rod(rest, f.trim, [-0.026, 0.016, 0.09], [-0.027, 0.016, 0.094], 0.0081);
  const shadow = flat(rest, fade(0x070b02, 0.75), 0, 0.0008, 0, 0.165, 0.045);
  shadow.renderOrder = 1;
  const extension = rod(axis, f.trim, [0, 0, 0], [0, 0, 1], 0.015, 0.012);
  return { rest, extension };
}
export function makeCue(parent: Parent, f: Finishes, handOnly = false) {
  const rig = group(parent),
    axis = group(rig),
    stick = cue(axis, f),
    hand = bridgeHand(rig);
  const otherHand = bridgeHand(rig, false),
    mark = handOnly ? null : makeShooter(rig, f);
  const { rest, extension } = makeRest(rig, axis, f);
  const shadow = flat(rig, fade(0x01180d, 0.57), 0, 0.0009, 0, 0.29, 0.224);
  const streak = flat(rig, fade(0x00140b, 0.51), 0, 0.0008, 0.42, 0.03, 0.95);
  rig.visible = false;
  function pose(
    white: Ball,
    balls: readonly Ball[],
    aim: Aim,
    elevation: number,
    draw: number,
    npcTime?: number,
  ) {
    const npc = npcTime !== undefined;
    const edge = stanceDepth(white, aim.yaw),
      extended = npc && edge > 1.25;
    otherHand.visible = npc && !extended;
    if (mark) mark.root.visible = otherHand.visible;
    hand.visible = !npc;
    rest.visible = extension.visible = extended;
    rig.position.set(white.x, H, -white.y);
    rig.rotation.y = -aim.yaw;
    const { tipRight: a, tipUp: b } = aim;
    const depth = R * Math.sqrt(1 - a * a - b * b),
      s = Math.sin(elevation),
      c = Math.cos(elevation);
    axis.position.set(a * R, R + b * R * c + depth * s, depth * c - b * R * s);
    axis.rotation.x = -elevation;
    stick.position.z = draw;
    const preferred = extended ? 0.242 : npc ? Math.min(0.43, Math.max(0.219, edge - 0.76)) : 0.206;
    const reach = bridgeReach(
        white,
        balls,
        aim.yaw,
        axis.position.x,
        axis.position.z,
        c,
        preferred,
        extended,
      ),
      z = axis.position.z + reach * c;
    const wx = white.x - Math.sin(aim.yaw) * z,
      wy = white.y - Math.cos(aim.yaw) * z;
    const onRail = Math.abs(wx) > 0.623 || Math.abs(wy) > 1.259;
    hand.position.set(a * R, axis.position.y + reach * s, z);
    hand.scale.y = T.MathUtils.clamp((hand.position.y - (onRail ? 0.044 : 0)) / 0.043, 0.56, 1.6);
    if (extended) {
      rest.position.set(hand.position.x, 0.0002, z);
      rest.scale.y = Math.max(0.6, hand.position.y / 0.03);
      extension.position.z = 1.481 + draw;
      extension.scale.y = Math.max(0.24, edge - 0.98);
    } else if (npcTime !== undefined) {
      otherHand.position.copy(hand.position);
      otherHand.scale.copy(hand.scale);
      mark?.pose(npcTime, axis, otherHand, draw, edge);
    }
    shadow.visible = !onRail && !extended;
    streak.visible = !onRail;
    shadow.position.set(a * R - 0.043, 0.0009, z + 0.016);
    streak.position.x = a * R;
    return extended;
  }
  return { rig, pose };
}

/** Standing and walking rig. +Z is behind the player. */
export function character(scene: Parent, f: Finishes, isPlayer: boolean) {
  const root = group(scene),
    body = group(root, 0, 0.921, 0);
  const shirt = surface(isPlayer ? 0xad4628 : 0x30383b, 0.9),
    hem = surface(isPlayer ? 0x80311b : 0x202529, 0.93);
  const denim = surface(isPlayer ? 0x243040 : 0x252327, 0.96),
    skin = surface(isPlayer ? 0xb3704e : 0x93593b, 0.73);
  const boot = surface(0x2f211c, 0.66),
    sole = surface(0x19181b, 0.72);
  flat(root, fade(0x100806, 0.76), 0, 0.006, 0, 0.99, 0.81);
  const torso = lathe(
    body,
    shirt,
    [
      [0.167, -0.041],
      [0.179, -0.019],
      [0.173, 0.048],
      [0.171, 0.137],
      [0.195, 0.27],
      [0.216, 0.392],
      [0.213, 0.456],
      [0.173, 0.515],
      [0.091, 0.551],
      [0.051, 0.558],
    ],
    0,
    0,
    0,
    36,
  );
  torso.scale.z = 0.656;
  // Fold the cotton around the waist and carry a double seam over the shoulder.
  const seam = surface(isPlayer ? 0x9f3c23 : 0x282d30, 0.88);
  for (const [y, r, angle] of [
    [0.015, 0.174, -0.025],
    [0.043, 0.17, 0.061],
    [0.082, 0.168, -0.056],
  ]) {
    const fold = torus(body, shirt, 0, y, 0, r, 0.0055);
    fold.scale.y = 0.66;
    fold.rotation.y = angle;
  }
  for (const side of [-1, 1]) {
    rod(body, seam, [side * 0.081, 0.526, 0.042], [side * 0.163, 0.458, 0.101], 0.0026);
    rod(body, seam, [side * 0.163, 0.458, 0.101], [side * 0.203, 0.337, 0.039], 0.0023);
  }
  const belt = cyl(body, hem, 0, -0.023, 0, 0.178, 0.024, 0.179);
  belt.scale.z = 0.662;
  cyl(body, skin, 0, 0.566, 0, 0.074, 0.149, 0.084);
  const collar = torus(body, hem, 0, 0.548, 0, 0.091, 0.012);
  collar.scale.y = 0.81;
  patch(body, isPlayer);
  const head = face(body, skin, isPlayer);
  head.position.set(0, 0.681, -0.017);
  if (isPlayer) {
    const cap = surface(0x2b302e, 0.94),
      stitch = surface(0x4c4c43, 0.92);
    sphere(head, cap, 0, 0.125, 0.004, 0.113, 0.083, 0.128);
    cyl(head, cap, 0, 0.102, 0.005, 0.113, 0.056, 0.114).scale.z = 1.14;
    const brim = sphere(head, cap, 0, 0.081, -0.116, 0.106, 0.01, 0.104);
    brim.rotation.x = -0.11;
    torus(head, stitch, 0, 0.081, 0.005, 0.113, 0.002).scale.y = 1.14;
    box(head, stitch, 0, 0.1, 0.133, 0.069, 0.021, 0.005, 0.002);
    for (const s of [-1, 1])
      rod(head, stitch, [s * 0.028, 0.201, 0.012], [s * 0.076, 0.109, 0.1], 0.0014);
  }
  batch(head);
  const legs: T.Group[] = [],
    arms: T.Group[] = [];
  for (const s of [-1, 1]) {
    const leg = group(root, 0.103 * s, 0.917, 0),
      arm = group(body, s * 0.196, 0.43, 0);
    legs.push(leg);
    arms.push(arm);
    rod(leg, denim, [0, 0, 0], [s * 0.028, -0.407, -0.025], 0.096, 0.076, 22);
    sphere(leg, denim, s * 0.028, -0.407, -0.025, 0.076, 0.084, 0.076);
    rod(leg, denim, [s * 0.028, -0.406, -0.025], [s * 0.04, -0.842, 0.007], 0.076, 0.056, 22);
    box(leg, boot, s * 0.043, -0.839, -0.045, 0.118, 0.116, 0.254, 0.043);
    box(leg, sole, s * 0.043, -0.899, -0.045, 0.127, 0.032, 0.269, 0.015);
    for (const z of [-0.111, -0.095, -0.079])
      rod(leg, sole, [s * 0.043 - 0.04, -0.784, z], [s * 0.043 + 0.04, -0.784, z], 0.003);
    sphere(arm, shirt, 0, 0.002, 0, 0.083, 0.081, 0.105);
    rod(arm, shirt, [0, 0.01, 0], [s * 0.056, -0.182, 0.008], 0.087, 0.079, 22);
    rod(arm, hem, [s * 0.056, -0.172, 0.008], [s * 0.058, -0.194, 0.008], 0.08, 0.079, 22);
    const elbow: XYZ = [s * 0.062, -0.318, 0.004];
    const wrist: XYZ = s === 1 ? [0.072, -0.496, -0.211] : [-0.005, -0.59, -0.102];
    rod(arm, skin, [0, 0, 0], elbow, 0.068, 0.047, 22);
    sphere(arm, skin, ...elbow, 0.048);
    rod(arm, skin, elbow, wrist, 0.05, 0.032, 22);
    sphere(arm, skin, ...wrist, 0.036, 0.061, 0.046);
    for (let n = 0; n < 4; n++) {
      const dx = wrist[0] + s * (0.006 + n * 0.006),
        dy = wrist[1] - 0.033 + 0.016 * n;
      rod(
        arm,
        skin,
        [dx, dy, wrist[2] - 0.026],
        [dx - 0.031 * s, dy - 0.004, wrist[2] - 0.039],
        0.009,
        0.008,
        10,
      );
    }
    if (s === -1) {
      const band = rod(arm, boot, [0.006, -0.539, -0.082], [0.001, -0.565, -0.093], 0.039, 0.039);
      band.position.x -= 0.013;
      cyl(arm, f.bronze, -0.05, -0.556, -0.09, 0.017, 0.008).rotation.z = Math.PI / 2;
    }
    if (s === 1) {
      const stick = cue(arm, f);
      stick.position.set(0.045, 0.157, -0.272);
      stick.rotation.x = 1.493;
      stick.rotation.y = 0.042;
    }
    batch(arm);
    batch(leg);
  }
  let phase = 0,
    swing = 0;
  function animate(time: number, dt: number, walking: boolean) {
    swing = T.MathUtils.damp(swing, walking ? 1 : 0, 14, dt);
    phase += dt * 8.9 * swing;
    const step = Math.sin(phase) * swing;
    legs[0].rotation.x = 0.365 * step;
    legs[1].rotation.x = -0.365 * step;
    arms[0].rotation.x = -0.251 * step;
    arms[1].rotation.x = 0.149 * step;
    body.position.y = 0.921 + 0.005 * Math.sin(time * 1.81) + 0.019 * Math.abs(step);
    body.rotation.z = 0.019 * step + 0.013;
    body.rotation.x = -0.066 - 0.047 * swing;
    head.rotation.x = -0.103 + 0.03 * Math.sin(time * 0.93);
    if (!isPlayer) head.rotation.y = 0.101 * Math.sin(time * 0.7);
  }
  return { root, animate };
}
