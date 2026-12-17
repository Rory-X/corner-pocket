import * as T from 'three';
import { H } from '../game/constants.ts';
import type { Geometry } from '../game/types.ts';
import {
  batch,
  box,
  cyl,
  fade,
  flat,
  group,
  label,
  lamp,
  lathe,
  lettering,
  plane,
  random,
  rod,
  sphere,
  surface,
  texture,
  torus,
  unlit,
  type Mat,
  type Parent,
} from './primitives.ts';
import { buildTable, type Finishes } from './table.ts';

const amber = 0xffb35f;
const dark = surface(0x17171b, 0.4, 0.5),
  bulb = unlit(0xffe4a5),
  strip = unlit(0xffb45a),
  soft = fade(0xff7c21, 0.34, true);
function brassShade(root: Parent, x: number, z: number, y: number, m: Mat, r: number) {
  const p = group(root, x, y, z);
  cyl(p, dark, 0, (3.52 - y) / 2, 0, 0.009, 3.52 - y);
  cyl(p, dark, 0, r * 0.76, 0, r * 0.205, r * 0.29);
  cyl(p, strip, 0, r * 0.645, 0, r * 0.19, 0.013);
  lathe(
    p,
    m,
    [
      [1, 0],
      [0.98, 0.08],
      [0.88, 0.1],
      [0.46, 0.43],
      [0.42, 0.57],
      [0.18, 0.62],
      [0, 0.62],
    ].map(([a, b]) => [a * r, b * r]),
    0,
    0,
    0,
    36,
  );
  torus(p, dark, 0, 0, 0, r, 0.009);
  cyl(p, bulb, 0, -0.01, 0, r * 0.965, 0.014);
  sphere(p, bulb, 0, -0.012, 0, r * 0.22, r * 0.13, r * 0.22);
  plane(p, soft, 0, -0.027, 0.02, 1.5 * r, 0.8 * r);
}
function neon(root: Parent) {
  const sign = group(root, -2.902, 1.988, -6.03);
  const text = label(1024, 576, (c) => {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineCap = 'round';
    function line() {
      c.beginPath();
      c.moveTo(752, 115);
      c.bezierCurveTo(850, 118, 904, 165, 910, 221);
      c.moveTo(286, 411);
      c.bezierCurveTo(166, 375, 122, 310, 151, 232);
      c.stroke();
      c.beginPath();
      c.moveTo(216, 503);
      c.bezierCurveTo(384, 467, 541, 481, 713, 487);
      c.stroke();
    }
    c.translate(0, 60);
    c.rotate(-0.105);
    for (const [color, blur] of [
      ['#fa3613', 58],
      ['#ff471b', 23],
      ['#ff551d', 10],
      ['#ffce94', 0],
    ] as const) {
      c.shadowColor = '#ff360c';
      c.shadowBlur = blur;
      c.fillStyle = c.strokeStyle = color;
      c.font = '246px Yellowtail';
      c.fillText('Corner', 453, 157);
      c.fillText('Pocket', 570, 353);
      c.lineWidth = blur === 0 ? 5 : 11;
      line();
    }
  });
  plane(sign, fade(0xf34812, 0.61, true), 0, 0.02, 0.01, 4.9, 2.8);
  plane(sign, lettering(text), 0, 0, 0.05, 2.55, 1.435);
  lamp(sign, 0xfc3d10, 3.4, 2.75, 0, 0, 0.78);
}
function backbar(room: Parent, f: Finishes) {
  // Counter and four full shelves. Repeated opaque parts are merged by finish below.
  const b = group(room, -4.36, 0, -1.25);
  b.rotation.y = Math.PI / 2;
  const rng = random(931);
  const panels = surface(0x421f11, 0.57),
    cork = surface(0xc68941),
    ochre = surface(0xdace9a);
  const bottlePapers = ['RYE', '87', 'GIN', 'Oak', 'CP', 'MALT'].map((text, i) => {
    const print = label(256, 96, (c) => {
      c.fillStyle = ['#efe1be', '#912d1b', '#e5dfcf', '#372420', '#204b46', '#c88d3e'][i];
      c.fillRect(0, 0, 256, 96);
      c.fillStyle = c.strokeStyle = i % 2 === 0 && i < 3 ? '#42352a' : '#f2d692';
      c.textAlign = 'center';
      c.lineWidth = 3;
      c.strokeRect(0, 6, 256, 84);
      c.font = '600 53px "Barlow Condensed"';
      c.fillText(text, 128, 66, 88);
      c.font = '600 20px "Barlow Condensed"';
      c.fillText('HOUSE', 46, 53);
      c.fillText('1987', 207, 53);
    });
    return new T.MeshStandardMaterial({ map: print, roughness: 0.83 });
  });
  const bottles = [0x396448, 0x903510, 0x978461, 0x332620, 0x185652, 0x8f571a].map((hex) =>
    surface(hex, 0.19, 0.16),
  );
  for (const x of [-2.1, 0, 2.1]) {
    box(b, panels, x, 1.62, 0, 2.08, 2.55, 0.18);
    for (const dx of [-1.02, 1.02]) box(b, f.walnut, x + dx, 1.73, 0.165, 0.08, 2.35, 0.25);
    for (let row = 0; row < 4; row++) {
      const y = 1.05 + row * 0.448;
      box(b, f.walnut, x, y, 0.185, 2, 0.065, 0.33);
      box(b, strip, x, y + 0.035, 0.118, 1.93, 0.018, 0.037);
      plane(b, soft, x, y + 0.17, 0.105, 2.26, 0.74);
      for (let i = 0; i < 15; i++) {
        if (rng() < 0.18) continue;
        const X = x - 0.89 + i * 0.126,
          h = 0.24 + 0.145 * rng(),
          r = 0.032 + 0.016 * rng(),
          z = 0.226 + rng() * 0.067;
        const type = Math.floor(rng() * bottles.length);
        const material = bottles[type];
        lathe(
          b,
          material,
          [
            [r, 0],
            [r, h * 0.6],
            [r * 0.87, h * 0.72],
            [0.017, h * 0.79],
            [0.017, h],
            [0, h],
          ],
          X,
          y + 0.035,
          z,
          10,
        );
        cyl(
          b,
          rng() > 0.24 ? bottlePapers[type] : ochre,
          X,
          y + 0.035 + h * 0.335,
          z,
          r + 0.0008,
          h * 0.215,
          r + 0.001,
          10,
        );
        cyl(b, cork, X, y + 0.035 + h, z, 0.019, 0.027, 0.019, 10);
        cyl(b, f.bronze, X, y + 0.025 + h * 0.88, z, 0.0179, 0.011, 0.0179, 10);
      }
    }
    box(b, f.walnut, x, 2.907, 0.1, 2.113, 0.109, 0.47, 0.018);
    box(b, strip, x, 2.85, 0.216, 2, 0.015, 0.067);
  }
  box(b, f.espresso, 0, 0.485, 1.045, 6.62, 0.97, 0.69, 0.03);
  box(b, f.walnut, 0, 1.017, 1.05, 6.74, 0.105, 0.96, 0.044);
  box(b, f.bronze, 0, 1.015, 1.535, 6.62, 0.014, 0.012);
  box(b, strip, 0, 0.94, 1.41, 6.6, 0.022, 0.065);
  for (let i = 0; i < 11; i++) {
    const x = i * 0.59 - 2.95;
    box(b, panels, x, 0.5, 1.402, 0.51, 0.67, 0.035, 0.016);
    box(b, f.walnut, x, 0.5, 1.423, 0.452, 0.609, 0.018, 0.008);
  }
  rod(b, f.bronze, [-3.3, 0.2, 1.54], [3.3, 0.2, 1.54], 0.024);
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 0.945;
    const stool = group(b, x, 0, 1.96);
    cyl(stool, dark, 0, 0.06, 0, 0.13, 0.092, 0.251);
    cyl(stool, f.bronze, 0, 0.379, 0, 0.042, 0.625);
    torus(stool, f.bronze, 0, 0.28, 0, 0.184, 0.013);
    for (const k of [-1, 1]) rod(stool, dark, [0, 0.28, 0], [k * 0.18, 0.28, 0], 0.011);
    cyl(stool, f.trim, 0, 0.674, 0, 0.211, 0.047);
    torus(stool, f.bronze, 0, 0.69, 0, 0.204, 0.01);
    cyl(stool, f.leather, 0, 0.743, 0, 0.203, 0.09, 0.222);
    sphere(stool, f.leather, 0, 0.786, 0, 0.204, 0.024, 0.204);
    flat(stool, fade(0x100706, 0.79), 0, 0.005, 0, 0.97, 0.97);
    if (i % 2 === 1) {
      brassShade(b, x, 1.12, 2.073, panels, 0.247);
      lamp(b, amber, 2.88, 2.65, x, 1.97, 0.98);
      const glass = surface(0xbf9e6d, 0.22, 0.22);
      cyl(b, glass, x, 1.157, 1.34, 0.048, 0.17, 0.037);
      cyl(b, bulb, x, 1.236, 1.34, 0.047, 0.012);
    }
  }
}
function booth(row: Parent, x: number, z: number, leather: Mat, f: Finishes) {
  const seat = group(row, x, 0, z);
  box(seat, f.espresso, 0, 0.194, 0, 2.24, 0.37, 0.706, 0.036);
  box(seat, leather, 0, 0.468, 0, 2.22, 0.2, 0.731, 0.083);
  box(seat, leather, 0, 0.802, -0.309, 2.24, 0.851, 0.226, 0.08).rotation.x = -0.115;
  for (let i = 0; i < 12; i++) {
    const x = i * 0.179 - 0.99;
    box(seat, leather, x, 0.87, -0.215, 0.178, 0.629, 0.115, 0.055).rotation.x = -0.11;
    for (const y of [0.761, 0.958])
      sphere(seat, f.leather, x, y, -0.143 - (y - 0.76) * 0.11, 0.012, 0.012, 0.006, 8);
  }
  for (const dx of [-1.08, 1.08]) box(seat, leather, dx, 0.542, 0.072, 0.148, 0.406, 0.76, 0.07);
  cyl(seat, dark, 0, 0.341, 0.87, 0.032, 0.674);
  cyl(seat, dark, 0, 0.05, 0.87, 0.144, 0.069, 0.2);
  cyl(seat, f.walnut, 0, 0.682, 0.87, 0.354, 0.054, 0.354, 36);
  torus(seat, f.bronze, 0, 0.682, 0.87, 0.354, 0.006);
  cyl(seat, f.bronze, 0, 0.781, 0.87, 0.026, 0.158);
  cyl(seat, bulb, 0, 0.907, 0.87, 0.055, 0.114, 0.113);
  plane(seat, soft, 0, 0.91, 0.93, 0.57, 0.45);
}
function lounge(room: Parent, f: Finishes) {
  const wall = group(room, 4.437, 0, 0.12);
  wall.rotation.y = -Math.PI / 2;
  const wine = surface(0x6e261d, 0.43);
  for (const x of [-3.55, -1.13, 1.29, 3.71]) booth(wall, x, 0.56, wine, f);
  for (const x of [-2.94, -0.5, 2.05]) lamp(wall, amber, 1.72, 2.76, x, 1.77, 1.21);
  for (const x of [-3.9, -1.47, 1, 3.44]) {
    box(wall, f.bronze, x, 2.078, 0.031, 0.12, 0.38, 0.067);
    cyl(wall, bulb, x, 2.086, 0.12, 0.066, 0.257);
    plane(wall, soft, x, 2.082, 0.172, 0.891, 1.09);
    for (const y of [1.942, 2.206]) cyl(wall, f.bronze, x, y, 0.12, 0.079, 0.022);
  }
  for (const lean of [-1, 1]) {
    const rack = group(room, lean * 3.57, 0, 3.5);
    rack.rotation.y = -lean * 2.426;
    cueRack(rack, f);
  }
  const back = group(room, 3.153, 0, -5.922);
  cueRack(back, f);
}
function cueRack(parent: Parent, f: Finishes) {
  box(parent, f.espresso, 0, 1.201, 0, 1.403, 2.158, 0.146, 0.053);
  box(parent, f.leather, 0, 1.204, 0.078, 1.231, 1.994, 0.035);
  for (const h of [0.284, 1.644]) box(parent, f.walnut, 0, h, 0.151, 1.281, 0.066, 0.158, 0.014);
  const shaft = surface(0xecc48e, 0.33);
  for (let i = 0; i < 10; i++) {
    const x = -0.519 + i * 0.115;
    cyl(parent, i % 3 ? f.walnut : dark, x, 0.55, 0.151, 0.014, 0.505, 0.022);
    cyl(parent, shaft, x, 1.284, 0.151, 0.007, 0.98, 0.014);
    for (const y of [0.411, 0.689, 0.773]) cyl(parent, f.bronze, x, y, 0.151, 0.018, 0.016);
  }
  const badge = label(512, 112, (c) => {
    c.fillStyle = '#f3b974';
    c.font = '600 56px "Barlow Condensed"';
    c.textAlign = 'center';
    c.fillText('H O U S E   C U E S', 256, 80);
  });
  plane(parent, lettering(badge), 0, 2.01, 0.11, 1.044, 0.234);
}
function windows(room: Parent, f: Finishes) {
  const rng = random(421),
    ink = unlit(0x111923),
    glass = unlit(0x1f3042);
  const lights = [0xe6a161, 0x4987a1, 0x65554c, 0x928277].map(unlit);
  for (const [x, z, angle] of [
    [0.464, -6.03, 0],
    [0, 5.03, Math.PI],
    [2.83, 5.03, Math.PI],
    [-2.83, 5.03, Math.PI],
    [4.42, -4.45, -Math.PI / 2],
    [4.42, -2.064, -Math.PI / 2],
    [4.42, 0.328, -Math.PI / 2],
    [4.42, 2.72, -Math.PI / 2],
  ]) {
    const w = group(room, x, 1.996, z);
    w.rotation.y = angle;
    box(w, dark, 0, 0, 0, 2.184, 1.833, 0.066);
    box(w, glass, 0, 0, 0.043, 2.06, 1.71, 0.013);
    for (let i = 0; i < 9; i++) {
      const h = 0.58 + rng() * 0.95,
        bx = -0.917 + 0.23 * i;
      box(w, ink, bx, -0.845 + h / 2, 0.064, 0.231, h, 0.01);
      for (let r = 0; r < Math.floor(h / 0.113); r++)
        for (let col = 0; col < 2; col++) {
          if (rng() > 0.27) continue;
          box(
            w,
            lights[Math.floor(rng() * 4)],
            bx - 0.056 + 0.112 * col,
            -0.763 + r * 0.111,
            0.074,
            0.047,
            0.04,
            0.006,
          );
        }
    }
    for (const d of [-1.054, -0.533, 0, 0.533, 1.054]) box(w, dark, d, 0, 0.101, 0.049, 1.8, 0.077);
    for (const y of [-0.852, 0, 0.523, 0.852]) box(w, dark, 0, y, 0.108, 2.11, 0.047, 0.072);
    box(w, f.walnut, 0, -0.916, 0.095, 2.244, 0.09, 0.222);
    for (let i = 0; i < 6; i++)
      box(w, f.espresso, 0, 0.829 - i * 0.066, 0.173, 2.118, 0.049, 0.069).rotation.x = -0.205;
  }
}
export function makeRoom(scene: T.Scene, g: Geometry, f: Finishes) {
  scene.background = new T.Color(0x1e1718);
  scene.fog = new T.FogExp2(0x251719, 0.061);
  scene.add(new T.HemisphereLight(0xffe9d6, 0x856256, 0.89));
  const daylight = new T.DirectionalLight(0xcceaff, 1.11);
  daylight.position.set(2, 5, -3);
  scene.add(daylight);
  const room = group(scene);
  const floor = surface(0xc0936c, 0.62);
  floor.map = texture('wood_floor_worn', 3.45, 4.4);
  flat(room, floor, 0, 0, -0.5, 9.84, 12.84);
  const brick = surface(0xb8846c, 0.94);
  brick.map = texture('brick_wall_02', 4.5, 1.5);
  const ceiling = surface(0x282322, 0.93);
  box(room, ceiling, 0, 3.62, -0.4, 9.3, 0.144, 11.45);
  const panel = surface(0x4e3028, 0.58);
  for (const [x, z, a] of [
    [0, -6.13, 0],
    [0, 5.12, Math.PI],
    [-4.515, 0, Math.PI / 2],
    [4.515, 0, -Math.PI / 2],
  ]) {
    const side = group(room, x, 0, z);
    side.rotation.y = a;
    plane(side, brick, 0, 1.759, 0, 12.77, 3.6);
    box(side, panel, 0, 0.451, 0.018, 12.77, 0.902, 0.06);
    for (let i = -6; i <= 6; i++) box(side, f.espresso, i * 0.88, 0.463, 0.061, 0.057, 0.935, 0.037);
    for (const h of [0.085, 0.93, 3.055]) box(side, f.walnut, 0, h, 0.04, 12.77, 0.114, 0.14);
  }
  for (const z of [-5.9, -3.04, 0, 2.94, 4.96]) {
    box(room, f.espresso, 0, 3.381, z, 9.12, 0.303, 0.181);
    box(room, dark, 0, 3.244, z, 9.12, 0.042, 0.214);
    for (const x of [-4.39, 4.39]) box(room, f.espresso, x, 1.77, z, 0.195, 3.54, 0.169);
  }
  for (const x of [-3.3, -1.6, 1.6, 3.3]) rod(room, dark, [x, 3.203, 5.03], [x, 3.203, -6.08], 0.057);
  windows(room, f);
  backbar(room, f);
  neon(room);
  lounge(room, f);
  // A wall-mounted wooden triangle with a brass hook.
  const triangle = group(room, 1.98, 1.84, -5.924);
  for (const s of [-1, 1]) rod(triangle, f.walnut, [0, 0.31, 0], [s * 0.32, -0.241, 0], 0.028, 0.029, 8);
  rod(triangle, f.walnut, [-0.328, -0.241, 0], [0.328, -0.241, 0], 0.031, 0.031, 8);
  cyl(triangle, f.bronze, 0, 0.29, 0, 0.017, 0.092).rotation.x = Math.PI / 2;
  const green = surface(0x0e533b, 0.283, 0.3);
  const second = buildTable(room, g, f);
  second.rotation.y = Math.PI / 2;
  second.position.set(-0.144, 0, -4.246);
  for (const x of [-1.041, -0.144, 0.753]) brassShade(room, x, -4.246, 1.856, green, 0.286);
  rod(room, dark, [-1.08, 2.19, -4.246], [0.81, 2.19, -4.246], 0.025);
  lamp(room, 0xffe0a6, 4.65, 2.45, -0.148, 1.646, -4.252);
  const extras = [0xe8e8d9, 0xc12212, 0x171619, 0xd9a71c, 0x275ab1].map((c) => surface(c, 0.25));
  for (let i = 0; i < 9; i++)
    sphere(
      room,
      extras[i % 5],
      -1.23 + 2.19 * (i / 9),
      H + 0.028,
      -4.66 + 0.833 * (((i * 7) % 9) / 9),
      0.028,
      0.028,
      0.028,
      12,
    );
  batch(room);
  room.traverse((node) => {
    node.updateMatrix();
    node.matrixAutoUpdate = false;
  });
  const shade = group(scene);
  box(shade, dark, 0, 2.221, 0, 0.743, 0.135, 1.756, 0.03);
  box(shade, f.bronze, 0, 2.174, 0, 0.747, 0.016, 1.76, 0.006);
  box(shade, unlit(0xfff5d9), 0, 2.145, 0, 0.677, 0.02, 1.689, 0.008);
  for (const z of [-0.64, 0.64])
    for (const x of [-0.247, 0.247]) rod(shade, dark, [x, 2.272, z], [x, 3.605, z], 0.006);
  for (const z of [-0.693, 0.693]) lamp(scene, 0xfff5e4, 4.23, 3.24, 0, 2.024, z);
  shade.position.y = 0.097;
  return shade;
}
