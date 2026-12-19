import * as T from 'three';

// The same plane UV spans the whole room, while the wood grain tiles. Bake pool
// lights, window spill and static contact occlusion once, not on every fragment.
export const floorSize = { width: 9.84, depth: 12.84, centerZ: -0.5 };
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const sq = (a: number) => a * a;
const spot = (x: number, z: number) => Math.exp(-x * x - z * z);
function shade(x: number, z: number, w: number, d: number, soft: number) {
  return spot(Math.max(0, Math.abs(x) - w) / soft, Math.max(0, Math.abs(z) - d) / soft);
}
function slit(x: number, spacing: number) {
  const p = x / spacing;
  return clamp((Math.abs(p - Math.round(p)) - 0.05) * 7);
}
export function floorLight(x: number, z: number) {
  const edge = clamp(Math.min(4.52 - Math.abs(x), 5.12 - z, z + 6.13) / 0.62);
  const ao =
    (0.5 + 0.5 * edge) *
    (1 - 0.91 * shade(x, z, 0.4, 0.99, 0.56)) *
    (1 - 0.89 * shade(x + 0.144, z + 4.246, 0.93, 0.39, 0.56)) *
    (1 - 0.86 * shade(x + 3.6, z + 1.25, 0.66, 3.2, 0.51)) *
    (1 - 0.84 * shade(x - 4, z, 0.35, 4.25, 0.49));
  const main = spot(x / 1.83, z / 2.39);
  const back = spot((x + 0.17) / 1.76, (z + 4.25) / 1.67);
  const barDistance = Math.abs(z + 1.25);
  const bar =
    spot((x + 2.63) / 0.62, Math.max(0, barDistance - 2.93) / 0.52) *
    (0.72 + 0.28 * Math.cos((z + 1.25) * 3.325));
  const neon = spot((x + 2.63 + (z + 5) * 0.21) / 0.86, (z + 5.4) / 1.65);
  const booth =
    spot((x - 3) / 0.63, Math.max(0, Math.abs(z - 0.12) - 4.22) / 0.44) *
    (0.57 + 0.43 * Math.cos((z + 1.02) * 2.596));
  const side =
    spot((x - 2.97) / 1.01, z / 5.25) * slit(z + 0.37 * (x - 2), 0.534) * slit(3.65 - x, 0.79);
  const front = spot(x / 3.91, (z - 4.15) / 1.19) * slit(x + 0.4 * (z - 4), 0.633) * slit(z, 0.8);
  const blue = side + 0.69 * front;
  const base = 0.49 + 0.58 * main + 0.45 * back;
  const orange = 0.78 * bar + 0.44 * booth;
  return [
    ao * (base + orange + 0.74 * neon + 0.1 * blue),
    ao * (base + 0.56 * orange + 0.08 * neon + 0.36 * blue),
    ao * (base + 0.11 * orange + 0.025 * neon + 0.89 * blue),
    ao * blue,
  ];
}
export function bakeFloorMap(w = 256, h = 336) {
  const { width, depth, centerZ } = floorSize;
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const rgba = floorLight(((i + 0.5) / w - 0.5) * width, (0.5 - (j + 0.5) / h) * depth + centerZ);
      for (let k = 0; k < 4; k++)
        data[(j * w + i) * 4 + k] = Math.round(255 * clamp(rgba[k] * (k === 3 ? 1 : 0.5)));
    }
  const map = new T.DataTexture(data, w, h);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}
export function lightFloor(m: T.MeshStandardMaterial) {
  const map = bakeFloorMap();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.floorWash = { value: map };
    shader.vertexShader =
      'varying vec2 roomUV;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nroomUV=uv;');
    shader.fragmentShader =
      'uniform sampler2D floorWash; varying vec2 roomUV;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
     vec4 pool=texture2D(floorWash,roomUV);
     float wear=smoothstep(.02,.21,diffuseColor.r);
     diffuseColor.rgb*=2.*pool.rgb;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
     roughnessFactor=clamp(roughnessFactor+.17-.33*wear,.24,1.);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `float rake=1.-max(0.,dot(normal,normalize(vViewPosition)));
     outgoingLight+=vec3(.016,.055,.103)*pool.a*(.4+wear)*(.28+.85*rake);
     outgoingLight+=vec3(.072,.028,.006)*max(0.,pool.r-pool.g)*(.6+rake)*wear;
     #include <opaque_fragment>`,
        );
  };
}

/** A soft reflection probe, in world coordinates. Leave rough surfaces alone;
 * the two light bars and shop windows are only visible at grazing incidence. */
export function polish(m: T.MeshStandardMaterial, strength: number) {
  m.customProgramCacheKey = () => 'frame-probe';
  m.onBeforeCompile = (shader) => {
    shader.uniforms.shine = { value: strength };
    shader.fragmentShader =
      'uniform float shine;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
     vec3 eyeDir=normalize(vViewPosition);
     vec3 reflection=transformDirectionByInverseViewMatrix(reflect(-eyeDir,normal),viewMatrix);
     float rake=pow(1.-clamp(dot(normal,eyeDir),0.,1.),3.);
     float edgeLight=1.-smoothstep(.03,.14,abs(reflection.y-.18));
     float segments=smoothstep(.06,.18,abs(fract(reflection.z*4.2+.31)-.5));
     vec3 windows=mix(vec3(.42,.19,.064),vec3(.074,.176,.26),smoothstep(-.2,.36,reflection.x));
     vec2 q=abs(reflection.xz)/max(.001,reflection.y);
     float panel=(1.-smoothstep(.15,.44,q.x))*(1.-smoothstep(.36,.81,q.y));
     outgoingLight+=shine*(.23+.77*rake)*(edgeLight*(.35+.65*segments)*windows+panel*vec3(.67,.54,.37));
     #include <opaque_fragment>`,
      );
  };
}

// Twin low-intensity lamps: static illumination of the rear shelves and the
// booth row is now baked rather than running a point-light loop for every ball.
export function houseLights(root: T.Group) {
  const key = new T.PointLight(0xffb671, 4.96, 3.82, 2);
  key.position.set(-3.31, 2.14, -1.25);
  const fill = new T.PointLight(0xffba80, 2.18, 3.8, 2);
  fill.position.set(3.47, 2.12, 0.14);
  root.add(key, fill);
}

// Side strips under the shelves, independently of the player-table lights.
// Store the warm spill in static vertex colours so lighting cost is paid once.
export function bakeShelves(root: T.Group) {
  root.traverse((node) => {
    if (!(node instanceof T.Mesh) || !(node.material instanceof T.MeshStandardMaterial)) return;
    const g = node.geometry;
    const p = g.getAttribute('position');
    const color = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      const shelf =
        clamp(1 - Math.abs(z - 0.25) * 2.55) * clamp((y - 0.88) * 5.4) * clamp((3.07 - y) * 6);
      const down = sq(Math.max(0, Math.cos(x * 1.662)));
      const burn =
        shelf * (0.51 + 0.31 * Math.cos((y - 1.17) * 14.02)) +
        0.48 * down * clamp(1 - Math.abs(y - 1) * 1.7);
      const border = 1 + 0.68 * clamp((Math.abs(x) - 0.49) * 0.43);
      color[i * 3] = border * (1 + burn);
      color[i * 3 + 1] = border * (1 + 0.54 * burn);
      color[i * 3 + 2] = border * (1 + 0.21 * burn);
    }
    g.setAttribute('color', new T.BufferAttribute(color, 3));
    // All inputs have already been merged in the counter's local coordinate frame.
    const original = node.material;
    const m = original.clone();
    m.onBeforeCompile = original.onBeforeCompile;
    m.customProgramCacheKey = original.customProgramCacheKey.bind(original);
    m.vertexColors = true;
    node.material = m;
  });
}
