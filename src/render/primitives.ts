import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type Parent = T.Object3D;
export type Mat = T.Material;
export type XYZ = [number, number, number];
export const up = new T.Vector3(0, 1, 0);
export function group(parent: Parent, x = 0, y = 0, z = 0) {
  const node = new T.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}
export function mesh(parent: Parent, g: T.BufferGeometry, m: Mat, x = 0, y = 0, z = 0) {
  const obj = new T.Mesh(g, m);
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}
export function box(
  parent: Parent,
  m: Mat,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0,
) {
  return mesh(
    parent,
    r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d),
    m,
    x,
    y,
    z,
  );
}
export function sphere(
  parent: Parent,
  m: Mat,
  x: number,
  y: number,
  z: number,
  w: number,
  h = w,
  d = w,
  segments = 20,
) {
  const obj = mesh(parent, new T.SphereGeometry(1, segments, Math.ceil(segments * 0.65)), m, x, y, z);
  obj.scale.set(w, h, d);
  return obj;
}
export function cyl(
  parent: Parent,
  m: Mat,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  base = r,
  n = 24,
) {
  return mesh(parent, new T.CylinderGeometry(r, base, h, n), m, x, y, z);
}
export function rod(parent: Parent, m: Mat, a: XYZ, b: XYZ, ra: number, rb = ra, n = 16) {
  const dir = new T.Vector3(...b).sub(new T.Vector3(...a));
  const o = cyl(
    parent,
    m,
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
    (a[2] + b[2]) / 2,
    rb,
    dir.length(),
    ra,
    n,
  );
  o.quaternion.setFromUnitVectors(up, dir.normalize());
  return o;
}
export function plane(parent: Parent, m: Mat, x: number, y: number, z: number, w: number, h: number) {
  return mesh(parent, new T.PlaneGeometry(w, h), m, x, y, z);
}
export function flat(parent: Parent, m: Mat, x: number, y: number, z: number, w: number, h: number) {
  const obj = plane(parent, m, x, y, z, w, h);
  obj.rotation.x = -Math.PI / 2;
  return obj;
}
export function torus(parent: Parent, m: Mat, x: number, y: number, z: number, r: number, t: number) {
  const obj = mesh(parent, new T.TorusGeometry(r, t, 8, 48), m, x, y, z);
  obj.rotation.x = -Math.PI / 2;
  return obj;
}
export function lathe(
  parent: Parent,
  m: Mat,
  profile: [number, number][],
  x: number,
  y: number,
  z: number,
  n = 24,
) {
  return mesh(
    parent,
    new T.LatheGeometry(
      profile.map(([r, h]) => new T.Vector2(r, h)),
      n,
    ),
    m,
    x,
    y,
    z,
  );
}
export const surface = (color: T.ColorRepresentation, roughness = 0.68, metalness = 0) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });
export const unlit = (color: T.ColorRepresentation) =>
  new T.MeshBasicMaterial({ color, toneMapped: false });
const surfaces = import.meta.glob<string>('../materials/*.jpg', {
  eager: true,
  import: 'default',
  query: '?url',
});
export function texture(id: string, s = 1, t = 1) {
  const map = new T.TextureLoader().load(
    surfaces[`../materials/${id}_diff_1k.jpg`],
    undefined,
    undefined,
    () => {
      console.warn(`材质 ${id} 载入失败，改用纯色`);
      (map as T.Texture).image = new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1);
      map.needsUpdate = true;
    },
  );
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(s, t);
  map.anisotropy = 8;
  return map;
}
export function label(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
export function lettering(map: T.Texture) {
  return new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
}
let falloff: T.Texture;
export function fade(color: number, opacity: number, glow = false) {
  falloff ??= label(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [offset, a] of [
      [0, 1],
      [0.22, 0.85],
      [0.46, 0.46],
      [0.72, 0.13],
      [1, 0],
    ])
      g.addColorStop(offset, `rgba(255,255,255,${a})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const m = lettering(falloff);
  m.color.setHex(color);
  m.opacity = opacity;
  if (glow) m.blending = T.AdditiveBlending;
  return m;
}
export function lamp(
  parent: Parent,
  color: number,
  power: number,
  range: number,
  x: number,
  y: number,
  z: number,
) {
  const o = new T.PointLight(color, power, range, 2);
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}
export function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

/** Bake fixed assemblies once in local coordinates. Materials and lights remain editable. */
export function batch(root: T.Group) {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const list = new Map<Mat, T.Mesh[]>();
  root.traverse((obj) => {
    if (
      !(obj instanceof T.Mesh) ||
      Array.isArray(obj.material) ||
      (obj.material.transparent && !obj.material.userData.bakeFade)
    )
      return;
    const set = list.get(obj.material) ?? [];
    set.push(obj);
    list.set(obj.material, set);
  });
  for (const [mat, parts] of list) {
    if (parts.length < 2) continue;
    const gs = parts.map((part) => {
      const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
      g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, part.matrixWorld));
      part.removeFromParent();
      return g;
    });
    const geometry = mergeGeometries(gs);
    if (!geometry) throw new Error('静态模型合批失败');
    mesh(root, geometry, mat);
    for (const g of gs) g.dispose();
  }
}
