import type { Reaction } from '../game/remarks.ts';
import * as T from 'three';
import playerUrl from '../characters/player.glb?url';
import markUrl from '../characters/mark.glb?url';
import { createRig, type Support } from './rig.ts';
import {
  batch,
  box,
  cyl,
  fade,
  flat,
  group,
  label,
  rod,
  sphere,
  surface,
  torus,
  type Parent,
} from './primitives.ts';
import { cue } from './actors.ts';
import { bakeBridge } from './bridge.ts';
import type { Finishes } from './table.ts';

export async function loadActor(url: string) {
  const [res, { GLTFLoader }] = await Promise.all([
    fetch(url, { signal: AbortSignal.timeout(12000) }),
    import('three/addons/loaders/GLTFLoader.js'),
  ]);
  if (!res.ok) throw Error(String(res.status));
  const model = (await new GLTFLoader().parseAsync(await res.arrayBuffer(), '')).scene;
  model.traverse((o) => {
    if (o instanceof T.SkinnedMesh && !o.material.map) throw new Error('角色纹理缺失');
  });
  return { model, rig: createRig(model) };
}

/** Load two self-contained actors, each with its own skeleton. A missing optional
 * asset falls back to the original inexpensive stand-in without blocking the game. */
export async function loadPlayers() {
  async function load(url: string) {
    try {
      const { model, rig } = await loadActor(url);
      const bridge = bakeBridge(model, rig);
      return { model, rig, bridge };
    } catch (e) {
      console.warn('角色模型加载失败，使用简化人物', e);
      return null;
    }
  }
  const [player, mark] = await Promise.all([load(playerUrl), load(markUrl)]);
  return { player, mark, fallback: player && mark ? null : await import('./tailor.ts') };
}
export type Cast = Awaited<ReturnType<typeof loadPlayers>>;
function cap(head: Parent) {
  const root = group(head, 0, 0.072, -0.007),
    twill = surface(0x19272a, 0.89),
    edge = surface(0x53615d, 0.77);
  const dome = new T.Mesh(new T.SphereGeometry(1, 44, 18, 0, Math.PI * 2, 0, Math.PI * 0.55), twill);
  dome.position.y = 0.011;
  dome.scale.set(0.092, 0.084, 0.117);
  root.add(dome);
  const band = cyl(root, twill, 0, -0.006, 0, 0.092, 0.039, 0.093, 48);
  band.scale.z = 1.263;
  const brim = sphere(root, twill, 0, -0.03, -0.112, 0.086, 0.006, 0.079, 32);
  brim.rotation.x = -0.12;
  const hem = torus(root, edge, 0, -0.023, 0, 0.093, 0.0015);
  hem.scale.y = 1.262;
  box(root, twill, 0, -0.017, 0.117, 0.068, 0.019, 0.004, 0.002);
  box(root, edge, 0.018, -0.017, 0.12, 0.017, 0.014, 0.004, 0.002);
  for (let i = 0; i < 6; i++) {
    const theta = (i * Math.PI) / 3;
    const arc = new T.CatmullRomCurve3(
      Array.from({ length: 10 }, (_, j) => {
        const a = (j * Math.PI) / 18;
        return new T.Vector3(
          0.0922 * Math.cos(theta) * Math.sin(a),
          0.011 + 0.084 * Math.cos(a),
          0.1174 * Math.sin(theta) * Math.sin(a),
        );
      }),
    );
    root.add(new T.Mesh(new T.TubeGeometry(arc, 13, 0.00085, 6, false), edge));
  }
  sphere(root, edge, 0, 0.095, 0, 0.007, 0.004, 0.007);
  batch(root);
}
function glasses(head: Parent) {
  const root = group(head, 0, 0.041, -0.111),
    m = surface(0x261e17, 0.27, 0.43),
    bronze = surface(0xd2a365, 0.4, 0.49);
  const glass = new T.MeshStandardMaterial({
    roughness: 0.16,
    transparent: true,
    opacity: 0.13,
    color: 0x92a7a3,
    depthWrite: false,
  });
  for (const sign of [-1, 1]) {
    const side = group(root, sign * 0.036, 0.0, 0);
    side.rotation.y = -sign * 0.214;
    const rim = torus(side, m, 0, 0, 0, 0.026, 0.0019);
    rim.rotation.x = 0;
    rim.scale.set(1.12, 0.814, 1);
    sphere(side, glass, 0, 0, 0, 0.0288, 0.0211, 0.0009);
    rod(root, m, [sign * 0.063, 0.008, 0.006], [sign * 0.083, 0.009, 0.077], 0.0024);
    rod(root, m, [sign * 0.083, 0.009, 0.077], [sign * 0.081, -0.004, 0.104], 0.0024);
    sphere(root, bronze, sign * 0.065, 0.007, 0.006, 0.0028);
  }
  rod(root, m, [-0.009, 0.005, -0.004], [0.009, 0.005, -0.004], 0.0022);
  batch(root);
}

// Project the screen print in bind space, before skinning: it stays on the
// shoulder blades even while the spine bends, unlike a separate floating decal.
function clubPrint(m: T.MeshStandardMaterial) {
  const logo = label(512, 320, (c) => {
    c.textAlign = 'center';
    c.fillStyle = c.strokeStyle = '#f7d296';
    c.font = '112px Yellowtail';
    c.fillText('Corner', 255, 117);
    c.font = '600 36px "Barlow Condensed"';
    c.fillText('P O C K E T    C L U B', 256, 173);
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(102, 211);
    c.lineTo(410, 211);
    c.stroke();
    c.font = '600 31px "Barlow Condensed"';
    c.fillText('•   1 9 8 7   •', 256, 267);
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.badge = { value: logo };
    s.vertexShader =
      'varying vec3 restPos;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nrestPos = position;');
    s.fragmentShader =
      'uniform sampler2D badge; varying vec3 restPos;\n' +
      s.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
     vec2 printUV=(restPos.xy-vec2(0.,1.355))/vec2(.316,.198)+.5;
     if(restPos.z>.022&&all(lessThan(abs(printUV-.5),vec2(.5)))){
        vec4 art=texture2D(badge,printUV);diffuseColor.rgb=mix(diffuseColor.rgb,art.rgb,art.a*.91);
     }`,
      );
  };
  m.customProgramCacheKey = () => 'club-print-1';
}
export function dressed(
  scene: Parent,
  f: Finishes,
  actor: NonNullable<Cast['player']>,
  player: boolean,
) {
  const { model, rig } = actor,
    root = group(scene);
  root.name = player ? 'Club player' : 'Mark';
  root.add(model);
  model.traverse((o) => {
    if (!(o instanceof T.SkinnedMesh)) return;
    o.frustumCulled = false;
    const m = o.material as T.MeshStandardMaterial;
    if (m.map) m.map.anisotropy = 4;
    if (player && m.name === 'uniform') clubPrint(m);
    if (m.name === 'hair' || m.name === 'lashes' || m.name === 'brows') m.alphaToCoverage = true;
  });
  const head = rig.bone('head');
  if (player) cap(head);
  else glasses(head);
  const stick = cue(root, f);
  const shade = flat(root, fade(0x110807, 0.83), 0, 0.006, 0, 0.91, 0.69);
  const wrist = group(rig.bone('hand_l'));
  const strap = cyl(wrist, f.leather, 0, 0, 0, 0.035, 0.026, 0.034);
  strap.quaternion.setFromUnitVectors(
    new T.Vector3(0, 1, 0),
    rig.bone('middle_01_l').position.clone().normalize(),
  );
  const watch = cyl(wrist, f.bronze, -0.029, 0.009, -0.008, 0.014, 0.007);
  watch.rotation.z = 1.27;
  function animate(
    time: number,
    dt: number,
    walking: boolean,
    shot?: Support,
    glance = 0,
    reaction?: Reaction | null,
  ) {
    if (!root.visible) return;
    const grip = rig.pose(time, dt, walking, shot, glance, undefined, reaction);
    stick.visible = !shot;
    shade.visible = !shot;
    if (!shot) {
      stick.rotation.set(1.48, 0, 0.045);
      stick.position.copy(grip).add(new T.Vector3(0, 0, -0.608).applyQuaternion(stick.quaternion));
    }
  }
  return { root, animate };
}
