import * as T from 'three';
import { polish } from './lighting.ts';
import { H } from '../game/constants.ts';
import type { Geometry, Point } from '../game/types.ts';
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
  random,
  rod,
  surface,
  texture,
  torus,
  type Mat,
  type Parent,
} from './primitives.ts';

export function finishes() {
  const grain = texture('walnut_veneer_02', 1.6, 1);
  const walnut = new T.MeshStandardMaterial({ map: grain, color: 0xe6a576, roughness: 0.33 });
  const espresso = new T.MeshStandardMaterial({ map: grain, color: 0x875339, roughness: 0.42 });
  const bronze = surface(0xd49b54, 0.32, 0.68),
    trim = surface(0x2c2421, 0.33, 0.4),
    leather = surface(0x2a1c17, 0.68);
  polish(walnut, 0.25);
  polish(espresso, 0.14);
  polish(bronze, 0.93);
  polish(trim, 0.29);
  // Micro weave, in cloth space. Mipmaps prevent the fibres shimmering at grazing angles.
  const rng = random(8),
    size = 256,
    data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i++)
    data[i] = 176 + Math.floor(59 * rng()) + ((i + (i >> 8)) % 2) * 18;
  const weave = new T.DataTexture(data, size, size, T.RedFormat);
  weave.wrapS = weave.wrapT = T.RepeatWrapping;
  weave.generateMipmaps = true;
  weave.minFilter = T.LinearMipmapLinearFilter;
  weave.magFilter = T.LinearFilter;
  weave.anisotropy = 8;
  weave.needsUpdate = true;
  const felt = surface(0x087f75, 0.97);
  felt.onBeforeCompile = (s) => {
    s.uniforms.threadMap = { value: weave };
    s.vertexShader =
      'varying vec2 clothPos;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nclothPos=position.xy;',
      );
    s.fragmentShader =
      'varying vec2 clothPos;uniform sampler2D threadMap;\n' +
      s.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      float weave = texture2D(threadMap,clothPos*5.0).r;
            float dye = texture2D(threadMap,clothPos*0.16).r;
      float nap = texture2D(threadMap,clothPos*vec2(.83,1.78)).r;
      vec2 band = vec2(.635,1.27) - abs(clothPos);
      float rail = min(band.x,band.y);
      diffuseColor.rgb *= (0.12 + 1.055*weave + 0.18*(dye-.8)+0.24*(nap-.8))*(.53+.47*smoothstep(-.01,.045,rail));
    `,
      );
  };
  return {
    walnut,
    espresso,
    bronze,
    trim,
    leather,
    felt,
    rail: surface(0x0a7265, 0.89),
    black: surface(0x090708, 0.96),
    ivory: surface(0xffe8bb, 0.25),
  };
}
export type Finishes = ReturnType<typeof finishes>;

function lips(table: Parent, g: Geometry, m: Mat) {
  // Each face runs jaw -> tangent arc -> nose -> tangent arc -> jaw. Arc and segment
  // endpoints are taken verbatim from the same table as the WASM collision solver.
  for (const [a, b, c, j, k] of [
    [0, 17, 16, 0, 11],
    [3, 2, 1, 2, 1],
    [6, 5, 4, 4, 3],
    [9, 8, 7, 6, 5],
    [12, 11, 10, 8, 7],
    [15, 14, 13, 10, 9],
  ]) {
    const jaw1 = g.linear[a],
      main = g.linear[b],
      jaw2 = g.linear[c];
    const s = new T.Shape();
    s.moveTo(jaw1.p1.x, jaw1.p1.y);
    s.lineTo(jaw1.p2.x, jaw1.p2.y);
    function arc(index: number, p: Point, q: Point) {
      const { center, radius } = g.circular[index];
      const start = Math.atan2(p.y - center.y, p.x - center.x),
        end = Math.atan2(q.y - center.y, q.x - center.x);
      const delta = Math.atan2(Math.sin(end - start), Math.cos(end - start));
      for (let l = 1; l <= 8; l++)
        s.lineTo(
          center.x + radius * Math.cos(start + (delta * l) / 8),
          center.y + radius * Math.sin(start + (delta * l) / 8),
        );
    }
    arc(j, jaw1.p2, main.p1);
    s.lineTo(main.p2.x, main.p2.y);
    arc(k, main.p2, jaw2.p1);
    s.lineTo(jaw2.p2.x, jaw2.p2.y);
    s.closePath();
    const h = main.height;
    const shape = new T.ExtrudeGeometry(s, {
      depth: h - 0.009,
      bevelSegments: 3,
      bevelThickness: 0.005,
      bevelSize: 0.0025,
      steps: 1,
    });
    mesh(table, shape, m, 0, H + 0.005, 0).rotation.x = -Math.PI / 2;
  }
}
function bed(table: Parent, g: Geometry, f: Finishes) {
  const s = new T.Shape();
  s.moveTo(-0.77, -1.396);
  s.lineTo(0.77, -1.396);
  s.lineTo(0.77, 1.396);
  s.lineTo(-0.77, 1.396);
  s.closePath();
  const leatherThread = surface(0xc39965, 0.8);
  const inner = f.black.clone();
  inner.side = T.DoubleSide;
  for (const {
    center: { x, y },
    radius: r,
  } of g.pockets) {
    const cut = new T.Path();
    cut.absarc(x, y, r, 0, 2 * Math.PI, false);
    s.holes.push(cut);
    cyl(table, f.black, x, H - 0.093, -y, r + 0.005, 0.01);
    const liner = new T.CylinderGeometry(r, r * 0.79, 0.119, 48, 1, true);
    liner.scale(-1, 1, 1);

    mesh(table, liner, inner, x, H - 0.058, -y);
    torus(table, f.leather, x, H - 0.002, -y, r + 0.002, 0.0035);
    // Black leather pocket collars are open on the play side.
    const phi = y === 0 ? (x > 0 ? 0 : Math.PI) : Math.atan2(y * 0.51, x);
    const span = y === 0 ? 1.65 : 2.07;
    const collar = new T.Shape();
    collar.absarc(x, y, r + 0.016, phi - span, phi + span, false);
    collar.absarc(x, y, r + 0.003, phi + span, phi - span, true);
    collar.closePath();
    mesh(
      table,
      new T.ExtrudeGeometry(collar, {
        depth: 0.042,
        bevelSize: 0.002,
        bevelThickness: 0.002,
        bevelSegments: 2,
      }),
      f.leather,
      0,
      H,
      0,
    ).rotation.x = -Math.PI / 2;
    // Interrupted saddle stitching and recessed brass screws on the leather irons.
    const point = (a: number, h: number): [number, number, number] => [
      x + (r + 0.008) * Math.cos(a),
      H + h,
      -y - (r + 0.008) * Math.sin(a),
    ];
    for (let i = 0; i < 26; i++) {
      const a = phi - span + ((i + 0.26) * span) / 13;
      rod(table, leatherThread, point(a, 0.044), point(a + span / 22, 0.044), 0.00052, 0.00052, 5);
    }
    for (const s of [-1, 1]) {
      const [x1, y1, z1] = point(phi + s * span * 0.82, 0.044);
      cyl(table, f.bronze, x1, y1, z1, 0.0036, 0.0015, 0.0036, 12);
      box(table, f.espresso, x1, y1 + 0.00081, z1, 0.0041, 0.00035, 0.0007).rotation.y = phi;
    }
    const seam = new T.TorusGeometry(r + 0.012, 0.001, 6, 40, 2 * span);
    seam.rotateZ(phi - span);
    mesh(table, seam, f.bronze, x, H + 0.044, -y).rotation.x = -Math.PI / 2;
  }
  mesh(table, new T.ShapeGeometry(s, 32), f.felt, 0, H, 0).rotation.x = -Math.PI / 2;
  lips(table, g, f.rail);
  const spot = surface(0xd2e0c5, 0.98);
  for (const z of [-0.635, 0.635]) {
    cyl(table, spot, 0, H + 0.00005, z, 0.008, 0.0001);
    cyl(table, f.rail, 0, H + 0.0002, z, 0.004, 0.0001);
  }
}
export function buildTable(parent: Parent, g: Geometry, f: Finishes) {
  const table = group(parent);
  flat(table, fade(0x090300, 0.84), 0, 0.004, 0, 3.37, 5.2);
  box(table, f.espresso, 0, 0.639, 0, 1.49, 0.219, 2.753, 0.04);
  box(table, f.trim, 0, 0.743, 0, 1.54, 0.045, 2.79, 0.02);
  box(table, f.walnut, 0, 0.711, 0, 1.538, 0.018, 2.793, 0.008);
  box(table, f.bronze, 0, 0.702, 0, 1.533, 0.004, 2.79, 0.002);
  box(table, f.trim, 0, 0.526, 0, 1.425, 0.039, 2.699, 0.016);
  box(table, f.walnut, 0, 0.499, 0, 1.368, 0.031, 2.629, 0.012);
  for (const x of [-0.55, 0.55])
    for (const z of [-1.12, 1.12]) {
      lathe(
        table,
        f.espresso,
        [
          [0.11, 0.033],
          [0.117, 0.05],
          [0.115, 0.087],
          [0.088, 0.108],
          [0.073, 0.235],
          [0.1, 0.325],
          [0.115, 0.35],
          [0.103, 0.39],
          [0.128, 0.43],
          [0.131, 0.54],
        ],
        x,
        0,
        z,
      );
      cyl(table, f.trim, x, 0.025, z, 0.107, 0.05);
      cyl(table, f.bronze, x, 0.057, z, 0.118, 0.014);
      torus(table, f.bronze, x, 0.35, z, 0.112, 0.006);
      flat(table, fade(0x0c0500, 0.8), x, 0.006, z, 0.59, 0.59);
    }
  for (const side of [-1, 1]) {
    const z = side * 1.361;
    box(table, f.walnut, 0, H + 0.008, z, 1.214, 0.077, 0.088, 0.009);
    box(table, f.trim, 0, H + 0.01, side * 1.406, 1.216, 0.052, 0.005, 0.002);
    box(table, f.bronze, 0, H + 0.022, side * 1.409, 1.214, 0.003, 0.002);
    for (const i of [-1, 0, 1]) {
      const diamond = box(table, f.ivory, i * 0.3175, H + 0.0468, z, 0.011, 0.0006, 0.011);
      diamond.rotation.y = Math.PI / 4;
      diamond.scale.z = 1.13;
    }
    for (const half of [-1, 1]) {
      const x = side * 0.727;
      box(table, f.walnut, x, H + 0.008, half * 0.654, 0.088, 0.077, 1.168, 0.01);
      box(table, f.trim, side * 0.772, H + 0.01, half * 0.654, 0.004, 0.051, 1.161, 0.002);
      box(table, f.bronze, side * 0.775, H + 0.022, half * 0.654, 0.002, 0.003, 1.161);
      for (const i of [1, 2, 3])
        box(table, f.ivory, x, H + 0.0468, half * i * 0.3175, 0.011, 0.0006, 0.011).rotation.y =
          Math.PI / 4;
      const cap = group(table, side * 0.702, H - 0.03, half * 1.34);
      box(cap, f.leather, side * 0.036, -0.011, 0, 0.075, 0.102, 0.16, 0.022);
      box(cap, f.leather, -side * 0.024, -0.011, half * 0.034, 0.147, 0.102, 0.075, 0.022);
      for (const norm of [-0.03, 0.03]) sphereRivet(cap, side * 0.074, 0.001, norm, f.bronze);
    }
    box(table, f.leather, side * 0.753, H - 0.022, 0, 0.057, 0.106, 0.161, 0.018);
    for (const a of [-1, 1])
      rod(
        table,
        f.bronze,
        [side * 0.758, H + 0.039, a * 0.078],
        [side * 0.695, H + 0.039, a * 0.078],
        0.002,
      );
  }
  for (const side of [-1, 1]) {
    for (const d of [0.697, 0.756])
      for (const half of [-1, 1])
        box(table, f.espresso, d * side, H + 0.04661, half * 0.654, 0.0013, 0.00044, 1.15);
    for (const d of [1.33, 1.39])
      box(table, f.espresso, 0, H + 0.04661, side * d, 1.18, 0.00044, 0.0013);
    for (const z of [-0.899, 0.899]) {
      const plate = box(table, f.bronze, 0.749 * side, 0.626, z, 0.019, 0.066, 0.173, 0.008);
      for (const t of [-0.06, 0.06]) sphereRivet(plate, side * 0.01, 0, t, f.trim);
    }
  }
  bed(table, g, f);
  const badge = label(512, 96, (ctx) => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#d1b079';
    ctx.font = '600 54px "Barlow Condensed"';
    ctx.fillText('C O R N E R   P O C K E T', 256, 67);
  });
  box(table, f.trim, 0, 0.627, 1.38, 0.324, 0.069, 0.014, 0.005);
  plane(table, lettering(badge), 0, 0.627, 1.388, 0.28, 0.0525);
  batch(table);
  return table;
}
function sphereRivet(p: Parent, x: number, y: number, z: number, m: Mat) {
  cyl(p, m, x, y, z, 0.005, 0.004).rotation.z = Math.PI / 2;
}
