import * as T from 'three';
import {
  batch,
  box,
  cyl,
  group,
  label,
  rod,
  sphere,
  surface,
  torus,
  type Parent,
} from './primitives.ts';
import type { Finishes } from './table.ts';

/** Local +Z runs up the forearm, +Y is the back of the hand. The close-up
 * uses a single indexed dial with a printed minute track, not sixty meshes. */
export function wristwatch(parent: Parent, f: Finishes, detail: boolean) {
  const root = group(parent);
  const strap = surface(0x38251e, 0.69),
    steel = surface(0xa88451, 0.36, 0.49);
  const band = rod(root, strap, [0, 0, -0.011], [0, 0.001, 0.018], 0.035, 0.036, 40);
  band.scale.z = 0.725;
  band.scale.x = 0.906;
  // Rounded inner lining continues under the bezel instead of exposing a cut cylinder end.
  sphere(root, strap, 0, 0, 0.004, 0.0324, 0.0236, 0.0195, 32);
  for (const z of [-0.009, 0.016]) {
    const hem = torus(root, steel, 0, 0.001, z, 0.0356, 0.00054);
    hem.rotation.x = 0;
    hem.scale.y = 0.73;
    hem.scale.x = 0.904;
  }
  const watch = group(root, 0, 0.023, 0.004);
  const dial = surface(0x112a2b, 0.41);
  cyl(watch, steel, 0, 0.003, 0, 0.017, 0.007, 0.0164, 48);
  cyl(watch, dial, 0, 0.0068, 0, 0.0151, 0.0011, 0.0151, 48);
  torus(watch, steel, 0, 0.0074, 0, 0.0156, 0.00091);
  for (const sign of [-1, 1]) box(watch, steel, sign * 0.016, 0.001, 0, 0.006, 0.005, 0.021, 0.001);
  if (detail) {
    const face = label(384, 384, (c) => {
      c.translate(192, 192);
      const paint = c.createRadialGradient(-52, -67, 0, 0, 0, 215);
      paint.addColorStop(0, '#345654');
      paint.addColorStop(1, '#071618');
      c.fillStyle = paint;
      c.fillRect(-192, -192, 384, 384);
      for (let i = 0; i < 60; i++) {
        const hour = i % 5 === 0;
        c.fillStyle = hour ? '#f5dfab' : '#979276';
        c.fillRect(hour ? -5 : -2, -174, hour ? 10 : 4, hour ? 30 : 13);
        c.rotate(Math.PI / 30);
      }
      c.textAlign = 'center';
      c.fillStyle = '#f1dcab';
      c.font = 'bold 25px Georgia';
      c.fillText('CP', 0, -66);
      c.font = 'bold 18px Georgia';
      c.fillText('AUTOMATIC', 0, 85);
    });
    const insert = new T.Mesh(
      new T.CircleGeometry(0.01491, 48),
      new T.MeshStandardMaterial({ map: face, roughness: 0.29 }),
    );
    insert.rotation.x = -Math.PI / 2;
    insert.position.y = 0.00752;
    watch.add(insert);
    rod(watch, steel, [0, 0.004, 0.015], [0, 0.004, 0.019], 0.0025);
    rod(watch, surface(0xca582f, 0.4), [-0.003, 0.00851, -0.002], [0.011, 0.00852, 0.008], 0.00032);
  }
  rod(watch, f.ivory, [0, 0.00785, 0], [0.01, 0.00785, -0.007], 0.00087, 0.00045);
  rod(watch, f.ivory, [0, 0.00812, 0], [-0.007, 0.00812, -0.005], 0.00123, 0.00056);
  cyl(watch, steel, 0, 0.00858, 0, 0.00136, 0.0011);
  batch(root);
  return root;
}

function seam(root: Parent, m: T.Material, path: T.Vector3[], radius: number, loop = false) {
  root.add(
    new T.Mesh(
      new T.TubeGeometry(new T.CatmullRomCurve3(path, loop), path.length * 2, radius, 6, loop),
      m,
    ),
  );
}

export function glasses(head: Parent) {
  const root = group(head, 0, 0.0415, -0.112);
  const tortoise = surface(0x32251e, 0.34, 0.16),
    bronze = surface(0xca9559, 0.36, 0.52);
  const glass = new T.MeshStandardMaterial({
    roughness: 0.17,
    opacity: 0.081,
    color: 0x9abdb8,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const line = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), 0.644);
  for (const sign of [-1, 1]) {
    const side = group(root, sign * 0.0355, 0, 0);
    side.rotation.y = -sign * 0.206;
    side.rotation.x = -0.066;
    const path = Array.from({ length: 48 }, (_, i) => {
      const t = (i * Math.PI) / 24,
        x = line(Math.cos(t)),
        y = line(Math.sin(t));
      return new T.Vector3(0.0276 * x * (1 + y * 0.047), 0.0178 * y + 0.0011 * sign * x, 0.0015 * x * x);
    });
    seam(side, tortoise, path, 0.00117, true);
    seam(
      side,
      tortoise,
      path.slice(0, 25).map((p) => p.clone().add(new T.Vector3(0, 0.00069, 0))),
      0.00154,
    );
    const lens = new T.Shape(path.map((p) => new T.Vector2(p.x, p.y)));
    side.add(new T.Mesh(new T.ShapeGeometry(lens), glass));
    sphere(root, bronze, sign * 0.063, 0.009, 0.0052, 0.0021, 0.0012, 0.0013);
    const temple = [
      [0.062, 0.01, 0.006],
      [0.071, 0.011, 0.021],
      [0.078, 0.009, 0.064],
      [0.08, 0.008, 0.086],
      [0.079, -0.006, 0.108],
    ];
    seam(
      root,
      tortoise,
      temple.map(([x, y, z]) => new T.Vector3(sign * x, y, z)),
      0.00187,
    );
    rod(root, bronze, [sign * 0.066, 0.0105, 0.012], [sign * 0.068, 0.0106, 0.0156], 0.0021);
    sphere(root, tortoise, sign * 0.009, -0.002, 0.001, 0.0016, 0.0049, 0.0022);
  }
  seam(
    root,
    tortoise,
    [
      new T.Vector3(-0.009, 0.006, -0.004),
      new T.Vector3(0, 0.009, -0.006),
      new T.Vector3(0.009, 0.006, -0.004),
    ],
    0.0017,
  );
  batch(root);
}

export function cap(head: Parent) {
  const root = group(head, 0, 0.086, -0.006);
  const twill = surface(0x203238, 0.87),
    edge = surface(0x424d47, 0.78),
    accent = surface(0xd4ab70, 0.8);
  twill.onBeforeCompile=(s)=>{
    s.vertexShader='varying vec3 hat;\n'+s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nhat=position*1000.;');
    s.fragmentShader='varying vec3 hat;\n'+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      vec2 weave=vec2(hat.x+.55*hat.z,hat.y+hat.z-.28*hat.x);
      float resolvable=1.-smoothstep(.33,1.02,max(fwidth(weave.x),fwidth(weave.y)));
      float diagonal=sin(4.2*weave.y)*sin(4.6*weave.x+1.36*sin(weave.y*3.1));
      diffuseColor.rgb*=.88+.36*diagonal*resolvable+.09*sin(weave.x*.75)*sin(weave.y*.91);
    `);
  };
  root.rotation.x = 0.102;
  // Profile a six-panel crown, gently pinched near the top. One continuous
  // surface at the band; no intersecting sphere and cylinder around the brow.
  const crown = new T.LatheGeometry(
    [
      [-0.026, 0.089],
      [-0.024, 0.091],
      [-0.007, 0.092],
      [0.008, 0.091],
      [0.023, 0.088],
      [0.042, 0.077],
      [0.056, 0.061],
      [0.066, 0.04],
      [0.071, 0.023],
      [0.074, 0],
    ].map(([y, r]) => new T.Vector2(r, y)),
    72,
  );
  const pos = crown.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const theta = Math.atan2(pos.getX(i), pos.getZ(i));
    const wrinkle = Math.sin(theta*28+pos.getY(i)*82)*.008+Math.sin(theta*15-pos.getY(i)*60)*.011;
    const fold = 1 - 0.028 * Math.max(0, Math.cos(theta * 6)) ** 7+wrinkle*(1-T.MathUtils.smoothstep(pos.getY(i),.015,.056));
    pos.setXYZ(i, pos.getX(i) * fold, pos.getY(i), pos.getZ(i) * fold * 1.244);
  }
  crown.computeVertexNormals();
  root.add(new T.Mesh(crown, twill));
  for (let i = 0; i < 6; i++) {
    const theta = (i * Math.PI) / 3;
    const rim = Array.from({ length: 10 }, (_, j) =>
      new T.Vector3().fromBufferAttribute(pos, i * 120 + j),
    );
    seam(root, edge, rim, 0.00054);
    const hole = torus(
      root,
      edge,
      0.062 * Math.sin(theta + 0.524),
      0.056,
      0.0777 * Math.cos(theta + 0.524),
      0.003,
      0.00091,
    );
    hole.quaternion.setFromUnitVectors(
      new T.Vector3(0, 0, 1),
      new T.Vector3(Math.sin(theta + 0.524), 1.42, Math.cos(theta + 0.524)).normalize(),
    );
  }
  const band = torus(root, edge, 0, -0.024, 0, 0.09, 0.00146);
  band.scale.y = 1.25;
  sphere(root, edge, 0, 0.074, 0, 0.006, 0.0036, 0.006);
  box(root, twill, 0, -0.016, 0.113, 0.069, 0.019, 0.007, 0.002);
  box(root, accent, 0.017, -0.016, 0.117, 0.015, 0.013, 0.003, 0.001);
  // Bow the bill at the sides. The two inset rows follow the curved edge.
  const visor = new T.SphereGeometry(1, 60, 24);
  const attr = visor.attributes.position;
  for (let i = 0; i < attr.count; i++) {
    const x = attr.getX(i),
      z = attr.getZ(i);
    attr.setXYZ(i, x * 0.087, -0.023 - 0.023 * x * x + 0.003 * attr.getY(i), -0.108 + z * 0.078);
  }
  visor.computeVertexNormals();
  root.add(new T.Mesh(visor, twill));
  for (const r of [0.88, 0.94])
    seam(
      root,
      edge,
      Array.from({ length: 29 }, (_, i) => {
        const t = (Math.PI * i) / 28,
          x = r * Math.cos(t);
        return new T.Vector3(
          0.087 * x,
          -0.0226 - 0.023 * x * x + 0.003 * Math.sqrt(1 - r * r),
          -0.108 - 0.078 * r * Math.sin(t),
        );
      }),
      0.00048,
    );
  const crest = group(root, 0, 0.008, -0.1169);
  crest.rotation.x = 0.113;
  for (const [y, r] of [
    [0.007, 0.007],
    [-0.007, 0.0088],
  ])
    torus(crest, accent, 0, y, 0, r, 0.00154).rotation.x = 0;
  batch(root);
}
