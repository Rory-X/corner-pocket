import * as T from 'three';
import { cue } from './actors.ts';
import {
  batch,
  box,
  cyl,
  fade,
  flat,
  group,
  label,
  lathe,
  lettering,
  mesh,
  plane,
  rod,
  sphere,
  surface,
  torus,
  up,
  type Mat,
  type Parent,
  type XYZ,
} from './primitives.ts';
import type { Finishes } from './table.ts';

/** Horizontal elliptical sections. The tiny offsets describe the nose, jaw and nape
 * silhouette without a stack of intersecting balls. The local face looks down -Z. */
type Ring = [height: number, width: number, depth: number, z: number];
export function sculpt(parent: Parent, m: Mat, sections: Ring[], n = 32) {
  const verts: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (let i = 0; i < sections.length; i++) {
    const [y, w, d, z] = sections[i];
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * 2 * Math.PI;
      verts.push(w * Math.sin(a), y, z + Math.cos(a) * d);
      uv.push(j / n, i / (sections.length - 1));
      if (j < n && i < sections.length - 1) {
        const k = i * (n + 1) + j;
        idx.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return mesh(parent, g, m);
}
export function face(parent: Parent, skin: Mat, player: boolean) {
  const head = group(parent);
  const hair = surface(player ? 0x241a18 : 0x201c1b, 0.86),
    beard = surface(player ? 0x39261e : 0x47302a, 0.96),
    lip = surface(0x6d392d, 0.88);
  sculpt(
    head,
    skin,
    [
      [-0.111, 0.009, 0.015, -0.065],
      [-0.104, 0.037, 0.042, -0.052],
      [-0.087, 0.061, 0.067, -0.034],
      [-0.062, 0.076, 0.079, -0.021],
      [-0.028, 0.083, 0.094, -0.009],
      [0.003, 0.09, 0.102, 0],
      [0.021, 0.089, 0.097, 0.001],
      [0.04, 0.092, 0.106, 0],
      [0.085, 0.091, 0.105, 0.005],
      [0.129, 0.078, 0.081, 0.012],
      [0.156, 0.049, 0.063, 0.012],
      [0.17, 0, 0, 0.015],
    ],
    40,
  );
  const nose = sculpt(
    head,
    skin,
    [
      [-0.029, 0.001, 0.006, -0.103],
      [-0.022, 0.017, 0.016, -0.109],
      [-0.015, 0.014, 0.023, -0.108],
      [0.004, 0.011, 0.015, -0.103],
      [0.044, 0.009, 0.009, -0.099],
    ],
    18,
  );
  nose.rotation.x = -0.014;
  sculpt(
    head,
    hair,
    [
      [0.065, 0.087, 0.103, 0.007],
      [0.074, 0.096, 0.116, 0.01],
      [0.117, 0.099, 0.115, 0.012],
      [0.151, 0.088, 0.102, 0.01],
      [0.177, 0.06, 0.066, 0.003],
      [0.188, 0.009, 0.015, -0.009],
    ],
    36,
  );
  sphere(head, hair, 0, 0.056, 0.061, 0.085, 0.098, 0.065);
  if (!player) {
    for (let i = 0; i < 9; i++) {
      const lock = sphere(
        head,
        i % 3 ? hair : surface(0x2f2621, 0.89),
        (i - 4) * 0.017,
        0.132 - 0.0019 * (i - 3) ** 2,
        -0.06,
        0.024,
        0.048,
        0.065,
        13,
      );
      lock.rotation.set(-0.39, 0.46, -0.55);
    }
  }
  const eyes = surface(0xf2d9bc, 0.4),
    iris = surface(0x25170f, 0.18),
    dark = surface(0x171411, 0.22, 0.35),
    inner = surface(0x7e4335, 0.85);
  const lens = new T.MeshPhysicalMaterial({
    color: 0x6a7e79,
    transparent: true,
    opacity: 0.23,
    roughness: 0.13,
    depthWrite: false,
  });
  for (const s of [-1, 1]) {
    sphere(head, skin, s * 0.089, -0.001, 0.004, 0.016, 0.031, 0.02);
    sphere(head, inner, s * 0.098, 0.001, 0.001, 0.008, 0.019, 0.012);
    sphere(head, hair, s * 0.086, 0.051, 0.009, 0.014, 0.052, 0.052);
    rod(head, beard, [s * 0.087, 0.021, -0.022], [s * 0.075, -0.055, -0.027], 0.008, 0.012);
    sphere(head, beard, s * 0.051, -0.072, -0.061, 0.025, 0.038, 0.041).rotation.y = s * 0.62;
    sphere(head, eyes, s * 0.034, 0.013, -0.091, 0.0155, 0.0061, 0.006);
    sphere(head, iris, s * 0.033, 0.012, -0.096, 0.0063, 0.0051, 0.0036);
    rod(head, hair, [s * 0.013, 0.031, -0.105], [s * 0.053, 0.036, -0.088], 0.0055, 0.0035);
    rod(head, beard, [s * 0.001, -0.041, -0.105], [s * 0.033, -0.046, -0.096], 0.005, 0.006);
    sphere(head, lip, s * 0.007, -0.021, -0.121, 0.003, 0.0017, 0.003);
    if (!player) {
      const frame = group(head, s * 0.038, 0.012, -0.108);
      frame.rotation.y = -s * 0.32;
      const rim = torus(frame, dark, 0, 0, 0, 0.032, 0.0026);
      rim.rotation.x = 0;
      rim.scale.set(1.07, 0.76, 1);
      sphere(frame, lens, 0, 0, 0, 0.033, 0.024, 0.002);
      rod(head, dark, [s * 0.071, 0.02, -0.097], [s * 0.098, 0.025, 0.012], 0.0028);
      cyl(head, eyes, s * 0.1, -0.022, -0.006, 0.0038, 0.005).rotation.z = Math.PI / 2;
    }
  }
  if (!player) rod(head, dark, [-0.008, 0.018, -0.117], [0.008, 0.018, -0.117], 0.0028);
  sphere(head, beard, 0, -0.09, -0.06, 0.055, 0.028, 0.046);
  sphere(head, lip, 0, -0.056, -0.101, 0.024, 0.003, 0.003);
  batch(head);
  return head;
}
export function patch(parent: Parent, player: boolean) {
  const logo = label(512, 292, (c) => {
    c.textAlign = 'center';
    c.fillStyle = c.strokeStyle = player ? '#efd3a0' : '#eacc8b';
    c.font = '110px Yellowtail';
    c.fillText(player ? 'Corner' : 'Mark', 255, 119);
    c.font = '600 36px "Barlow Condensed"';
    c.fillText(player ? 'P O C K E T    C L U B' : 'B I L L I A R D S', 256, 185);
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(120, 212);
    c.lineTo(392, 212);
    c.stroke();
    c.font = '600 29px "Barlow Condensed"';
    c.fillText('•   1 9 8 7   •', 256, 255);
  });
  const m = lettering(logo);
  m.opacity = 0.86;
  const badge = plane(
    parent,
    m,
    player ? 0 : -0.104,
    player ? 0.354 : 0.357,
    player ? 0.144 : -0.128,
    player ? 0.237 : 0.103,
    player ? 0.135 : 0.059,
  );
  if (player) {
    // Wrap the print over the back of the shirt, following the elliptical torso.
    badge.geometry = new T.PlaneGeometry(0.239, 0.138, 20, 10);
    const pos = badge.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i) + 0.354;
      const width = y < 0.392 ? 0.195 + (y - 0.27) * 0.187 : 0.216 - (y - 0.392) * 0.045;
      const depth = width * 0.656 * Math.sqrt(Math.max(0, 1 - (x / width) ** 2));
      pos.setZ(i, depth - 0.144 + 0.0016);
    }
    pos.needsUpdate = true;
  }
  if (!player) badge.rotation.y = Math.PI + 0.46;
}
// Two tapered limb segments; the elbow bends away from the cue and the grip follows
// the butt. No transformations from the actor are allowed back into the shot.
function span(root: Parent, mat: Mat, a: number, b: number) {
  const node = cyl(root, mat, 0, 0, 0, b, 1, a, 22),
    d = new T.Vector3();
  return (p: T.Vector3, q: T.Vector3) => {
    d.subVectors(q, p);
    node.position.lerpVectors(p, q, 0.5);
    node.scale.y = d.length();
    node.quaternion.setFromUnitVectors(up, d.normalize());
  };
}
function shirtSleeve(root: Parent, shirt: Mat, skin: Mat, band: Mat) {
  const shoulder = sphere(root, shirt, 0, 0, 0, 0.087, 0.085, 0.093);
  const elbow = sphere(root, skin, 0, 0, 0, 0.046, 0.05, 0.047);
  const sleeve = span(root, shirt, 0.089, 0.074),
    cuff = span(root, band, 0.075, 0.075),
    upper = span(root, skin, 0.06, 0.046),
    fore = span(root, skin, 0.046, 0.032);
  const a = new T.Vector3(),
    b = new T.Vector3();
  return (from: T.Vector3, joint: T.Vector3, to: T.Vector3) => {
    shoulder.position.copy(from);
    elbow.position.copy(joint);
    a.lerpVectors(from, joint, 0.59);
    b.lerpVectors(from, joint, 0.64);
    sleeve(from, a);
    cuff(a, b);
    upper(b, joint);
    fore(joint, to);
  };
}
export function makeShooter(rig: T.Group, f: Finishes) {
  const root = group(rig),
    body = group(root),
    skin = surface(0xb36d4e, 0.71),
    shirt = surface(0x29353b, 0.86),
    collar = surface(0x162328, 0.74),
    pants = surface(0x242329, 0.9);
  const head = face(root, skin, false);
  sculpt(body, shirt, [
    [-0.057, 0.134, 0.106, 0.016],
    [0, 0.179, 0.114, 0.014],
    [0.16, 0.172, 0.117, 0.009],
    [0.28, 0.196, 0.128, 0],
    [0.39, 0.215, 0.138, -0.003],
    [0.454, 0.233, 0.121, 0],
    [0.51, 0.168, 0.104, 0],
    [0.55, 0.082, 0.079, -0.008],
    [0.551, 0.001, 0.001, 0],
  ]);
  patch(body, false);
  const neck = span(root, skin, 0.074, 0.072),
    left = shirtSleeve(root, shirt, skin, collar),
    right = shirtSleeve(root, shirt, skin, collar);
  const trim = torus(body, collar, 0, 0.525, -0.008, 0.099, 0.012);
  trim.scale.y = 0.81;
  for (const s of [-1, 1]) {
    box(body, collar, 0.05 * s, 0.485, -0.103, 0.056, 0.102, 0.012, 0.004).rotation.z = -s * 0.42;
  }
  for (let i = 0; i < 3; i++)
    cyl(body, f.ivory, 0, 0.388 - 0.04 * i, -0.144, 0.006, 0.004).rotation.x = Math.PI / 2;
  const waist = torus(body, f.leather, 0, 0.012, 0.005, 0.177, 0.014);
  waist.scale.y = 0.677;
  const legs = group(root);
  for (const s of [-1, 1]) {
    const z = s * 0.237;
    rod(legs, pants, [s * 0.085, 0.195, 0], [s * 0.139, -0.28, z * 0.61], 0.099, 0.079);
    sphere(legs, pants, s * 0.139, -0.28, z * 0.61, 0.077, 0.079, 0.078);
    rod(legs, pants, [s * 0.139, -0.28, z * 0.61], [s * 0.227, -0.72, z], 0.078, 0.054);
    box(legs, f.leather, s * 0.227, -0.731, z - 0.04, 0.132, 0.115, 0.252, 0.038);
  }
  sphere(legs, pants, 0, 0.142, 0, 0.162, 0.109, 0.119);
  batch(legs);
  batch(body);
  const wrist = group(root);
  sphere(wrist, skin, 0.014, 0, 0, 0.034, 0.046, 0.055);
  for (let j = 0; j < 4; j++) {
    const z = (j - 1.5) * 0.019;
    rod(wrist, skin, [0.021, -0.018, z], [-0.016, -0.024, z], 0.012, 0.009);
    sphere(wrist, skin, -0.014, -0.019, z, 0.01, 0.017, 0.009);
  }
  rod(wrist, skin, [0.017, 0.021, 0.018], [-0.021, 0.008, -0.023], 0.014, 0.011);
  batch(wrist);
  const a = new T.Vector3(),
    elbow = new T.Vector3(),
    anchor = new T.Vector3(),
    shoulder = new T.Vector3();
  const wristband = span(root, f.trim, 0.042, 0.042),
    watch = cyl(root, f.bronze, 0, 0, 0, 0.019, 0.01);
  const smooth = T.MathUtils.smoothstep,
    watchB = new T.Vector3();
  function pose(elapsed: number, axis: T.Group, bridge: T.Group, draw: number, back: number) {
    const lean = smooth(elapsed, 0, 0.51),
      lift = Math.min(0.22, axis.position.y - 0.022 + Math.sin(-axis.rotation.x) * 0.66);
    const distance = Math.max(1.1, Math.min(1.49, back + 0.233));
    body.position.set(-0.256, 0.174, distance);
    body.rotation.set(-0.51 - lean * (0.78 - lift * 0.73), -0.277, -0.097);
    legs.position.set(-0.282, 0, distance + 0.018);
    body.updateMatrix();
    const fromBody = (x: number, y: number, z: number) => a.set(x, y, z).applyMatrix4(body.matrix);
    shoulder.copy(fromBody(0, 0.505, 0));
    head.position.copy(shoulder).add(anchor.set(0.055, 0.152 - 0.047 * lean, -0.113 - 0.035 * lean));
    head.rotation.set(-0.27 - 0.19 * lean, -0.095, 0.018);
    neck(shoulder, anchor.copy(head.position).add(a.set(0, -0.024, 0.026)));
    shoulder.copy(fromBody(-0.181, 0.43, 0));
    anchor.set(bridge.position.x - 0.071, bridge.position.y - 0.016, bridge.position.z + 0.078);
    elbow.lerpVectors(shoulder, anchor, 0.53);
    elbow.x -= 0.14;
    elbow.y = Math.max(0.112, elbow.y - 0.104);
    left(shoulder, elbow, anchor);
    const watchA = a.lerpVectors(anchor, elbow, 0.13);
    watchB.lerpVectors(anchor, elbow, 0.21);
    wristband(watchA, watchB);
    watch.position.lerpVectors(watchA, watchB, 0.5);
    watch.position.y += 0.039;
    shoulder.copy(fromBody(0.188, 0.436, 0));
    axis.updateMatrix();
    wrist.position.set(0, 0, Math.min(1.32, distance - 0.028) + draw).applyMatrix4(axis.matrix);
    elbow.set(
      0.071,
      Math.max(shoulder.y + 0.064, wrist.position.y + 0.27),
      wrist.position.z + 0.032 - draw * 0.66,
    );
    right(shoulder, elbow, wrist.position);
  }
  return { root, pose };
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
