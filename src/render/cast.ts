import { finishSkin, finishCloth } from './surfaceDetail.ts';
import type { Reaction } from '../game/remarks.ts';
import * as T from 'three';
import playerUrl from '../characters/player.glb?url';
import markUrl from '../characters/mark.glb?url';
import { createRig, stanceBack, type Support } from './rig.ts';
import { fade, flat, group, label, type Parent } from './primitives.ts';
import { cap, glasses, wristwatch } from './wardrobe.ts';
import { chalkBlock, cue } from './actors.ts';
import { bakeBridge } from './bridge.ts';
import type { Finishes } from './table.ts';

export async function loadActor(url: string) {
  const [res, { GLTFLoader }] = await Promise.all([
    fetch(url, { signal: AbortSignal.timeout(12000) }),
    import('three/addons/loaders/GLTFLoader.js'),
  ]);
  if (!res.ok) throw Error(String(res.status));
  const { scene: model, parser } = await new GLTFLoader().parseAsync(await res.arrayBuffer(), '');
  const indices = new Map<string, T.BufferAttribute>();
  const detail = model.children.find((n) => n.userData.distanceIndices)?.userData.distanceIndices;
  if (detail)
    for (const [name, id] of Object.entries(detail)) {
      if (typeof id !== 'number') throw Error('角色远景数据损坏');
      indices.set(name, await parser.getDependency('accessor', id));
    }
  model.traverse((o) => {
    if (o instanceof T.SkinnedMesh && !o.material.map) throw new Error('角色纹理缺失');
  });
  return { model, rig: createRig(model), indices };
}

/** Load two self-contained actors, each with its own skeleton. A missing optional
 * asset falls back to the original inexpensive stand-in without blocking the game. */
export async function loadPlayers() {
  async function load(url: string) {
    try {
      const { model, rig, indices } = await loadActor(url);
      const bridge = bakeBridge(model, rig);
      return { model, rig, bridge, indices };
    } catch (e) {
      console.warn('角色模型加载失败，使用简化人物', e);
      return null;
    }
  }
  const [player, mark] = await Promise.all([load(playerUrl), load(markUrl)]);
  return { player, mark, fallback: player && mark ? null : await import('./tailor.ts') };
}
export type Cast = Awaited<ReturnType<typeof loadPlayers>>;
// Project the screen print in bind space, before skinning: it stays on the
// shoulder blades even while the spine bends, unlike a separate floating decal.
function clubPrint(m: T.MeshStandardMaterial) {
  const logo = label(1024, 640, (c) => {
    c.scale(2, 2);
    c.textAlign = 'center';
    c.fillStyle = c.strokeStyle = '#f7d296';
    c.font = '112px Yellowtail, Georgia';
    c.lineWidth = 2.5;
    c.strokeText('Corner', 255, 117);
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
     vec4 art=texture2D(badge,printUV);
     if(restPos.z>.003&&all(lessThan(abs(printUV-.5),vec2(.5)))){
        diffuseColor.rgb=mix(diffuseColor.rgb,art.rgb,art.a*.94);
     }`,
      );
  };
  m.customProgramCacheKey = () => 'club-print-2';
}
// A cropped haircut needs a transition from skin to dense cards. Measure
// this once on the two actual rest meshes, including the temple asymmetry.
function roots(face:T.BufferGeometry,hair:T.BufferGeometry) {
  const p=face.attributes.position, h=hair.attributes.position;
  const roots=new T.BufferAttribute(new Float32Array(p.count),1);
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    if(y<1.642 || (Math.abs(x)<.053&&y<1.725)) continue;
    let d=.021**2;
    for(let k=0;k<h.count;k++) {
      const dy=h.getY(k)-y;
      if(dy<-.012||dy>.021)continue;
      const dx=h.getX(k)-x,dz=h.getZ(k)-z;
      d=Math.min(d,dx*dx+dy*dy+dz*dz);
    }
    roots.setX(i,1-T.MathUtils.smoothstep(Math.sqrt(d),.001,.018));
  }
  face.setAttribute('roots',roots);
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
  const levels: { mesh: T.SkinnedMesh; near: T.BufferGeometry; far: T.BufferGeometry }[] = [];
  const features: T.SkinnedMesh[] = [];
  let hair:T.BufferGeometry|undefined,face:T.BufferGeometry|undefined;
  model.traverse((o) => {
    if (!(o instanceof T.SkinnedMesh)) return;
    o.frustumCulled = false;
    const m = o.material as T.MeshStandardMaterial;
    const index = actor.indices.get(m.name);
    if (index) {
      const far = new T.BufferGeometry();
      for (const k of Object.keys(o.geometry.attributes))
        far.setAttribute(k, o.geometry.getAttribute(k));
      far.setIndex(index);
      levels.push({ mesh: o, near: o.geometry, far });
    }
    if (['lashes', 'teeth'].includes(m.name)) features.push(o);
    if (m.map) m.map.anisotropy = 4;
    if (m.name === 'uniform') {
      if(player)clubPrint(m);
      finishCloth(m, player);
    }
    if (m.name === 'hair') {
      hair=o.geometry;
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float strand=vMapUv.x*3290.+12.*sin(vMapUv.y*17.);
          float weave=(1.-smoothstep(.65,3.2,fwidth(strand)))*sin(strand);
          float locks=sin(141.*vMapUv.x+3.*sin(vMapUv.y*12.));
          diffuseColor.rgb*=.89+.45*weave+.16*locks;
          diffuseColor.a*=.94+.25*weave;`,
        );
      };
      m.customProgramCacheKey = () => 'short-crop-1';
      m.alphaToCoverage = true;
      m.alphaTest = 0.43;
      m.roughness = 0.81;
    }
    if (m.name === 'brows' || m.name === 'lashes') {
      m.transparent = true;
      m.opacity = m.name === 'lashes' ? 0.53 : 0.74;
      m.alphaTest = 0.08;
      m.depthWrite = false;
      m.color.setHex(0xb79985);
    }
    if (m.name === 'eyes') {
      // A soft box reflection on the wet cornea. Keep the pupil dark, not
      // emissive: the catchlight moves off-centre with a change of gaze.
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec3 reflected=reflect(-normalize(vViewPosition),normal);
          float light=pow(max(0.,dot(reflected,normalize(vec3(.27,.34,1.)))),54.);
          float rim=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.);
          vec2 iris=vMapUv-(vMapUv.x<.5?vec2(.292,.702):vec2(.704,.296));
          float glint=1.-smoothstep(.004,.016,length(iris-vec2(.026,-.031)));
          float lid=smoothstep(-.096,.065,iris.y);
          float pupil=1.-smoothstep(.038,.055,length(iris));
          float field=1.-smoothstep(.088,.117,length(iris));
          float irisDetail=sin(atan(iris.y,iris.x)*35.+length(iris)*31.);
          float ring=smoothstep(.087,.108,length(iris))*(1.-smoothstep(.108,.129,length(iris)));
          outgoingLight*=(.42+.58*lid)*(1.-.39*ring)*(1.-.32*pupil);
          outgoingLight+=vec3(.036,.029,.016)*(1.-pupil)*field*lid*(.8+.2*irisDetail);
          outgoingLight+=vec3(.9,.96,1.)*(.48*light+.027*rim+.62*glint);
          #include <opaque_fragment>`,
        );
      };
      m.customProgramCacheKey = () => 'iris-1';
    }
    if (m.name === 'face') {
      face=o.geometry;
      m.onBeforeCompile = (s) => {
        s.uniforms.capShade = { value: player ? 1 : 0 };
        s.vertexShader =
          'attribute float roots; varying float hairFade; varying vec3 bindHead;\n' +
          s.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nbindHead=position;hairFade=roots;',
          );
        s.fragmentShader =
          'varying vec3 bindHead; varying float hairFade; uniform float capShade;\n' +
          s.fragmentShader.replace(
            '#include <opaque_fragment>',
            `
            float depth=smoothstep(.059,.125,-bindHead.z);
            float y=bindHead.y+abs(bindHead.x)*.235;
            float brim=smoothstep(1.656,1.736,y)*depth;
            float hairline=smoothstep(1.772,1.808,y)*depth;
            outgoingLight*=mix(1.-.28*hairline,1.-.56*brim,capShade);
            vec2 comb=vec2(bindHead.x+bindHead.y*.29+bindHead.z*.63,bindHead.y);
            float lock=sin(comb.x*4791.+sin(comb.y*153.)*2.);
            float rootMask=smoothstep(.017,.999, hairFade+.85*(variation.b-.52)+.08*lock);
            outgoingLight*=1.-.79*rootMask;
            outgoingLight+=vec3(.021,.014,.011)*rootMask;
            float fresnel=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
            outgoingLight+=diffuseColor.rgb*vec3(.072,.038,.022)*fresnel;
            #include <opaque_fragment>`,
          );
      };
      finishSkin(m,false);
    }
  });
  if(face&&hair){
    roots(face,hair);
    for(const level of levels) if(level.mesh.geometry===face) level.far.setAttribute('roots',face.getAttribute('roots'));
  }
  const head = rig.bone('head');
  if (player) cap(head);
  else glasses(head);
  const stick = cue(root, f);
  stick.userData.guide.value = 0.608;
  const shade = flat(root, fade(0x110807, 0.83), 0, 0.006, 0, 0.91, 0.69);
  const watch = wristwatch(rig.bone('hand_l'), f, false);
  const back = rig.bone('middle_01_l').position.clone().normalize().negate();
  const across = rig.bone('index_01_l').position.clone().sub(rig.bone('pinky_01_l').position);
  const normal = back.clone().cross(across).normalize();
  watch.quaternion.setFromRotationMatrix(
    new T.Matrix4().makeBasis(normal.clone().cross(back), normal, back),
  );
  const chalk = chalkBlock(root, [0, 0, 0]);
  const along = new T.Vector3(0, 0, 1);
  function animate(
    time: number,
    dt: number,
    walking: boolean,
    shot?: Support,
    glance = 0,
    reaction?: Reaction | null,
  ) {
    if (!root.visible) return;
    const grip = rig.pose(time, dt, walking, shot, glance, undefined, reaction, root);
    const performance = rig.performance;
    stick.visible = !shot;
    shade.visible = true;
    shade.position.set(shot ? -0.247 : 0, 0.006, shot ? stanceBack(shot.depth) + 0.162 : 0);
    chalk.visible = !shot && performance.chalk > 0.17;
    if (!shot) {
      stick.quaternion.setFromUnitVectors(along, performance.cueDirection);
      stick.position.copy(grip).addScaledVector(performance.cueDirection, -0.608);
      if (chalk.visible) {
        chalk.rotation.set(0.56 + performance.rub * 0.45, 0.29 + performance.rub * 0.31, 0.82);
        chalk.position.copy(performance.chalkPoint);
        chalk.position.y -= 0.011;
        chalk.scale.setScalar(T.MathUtils.smoothstep(performance.chalk, 0.17, 0.37));
      }
    }
  }
  let distant = false;
  const headPos = new T.Vector3();
  function detail(eye: T.Vector3) {
    if (!root.visible) return;
    const d = headPos
      .copy(rig.position.get('head')!)
      .applyQuaternion(root.quaternion)
      .add(root.position)
      .distanceTo(eye);
    if (distant ? d < 3.06 : d > 3.48) {
      distant = !distant;
      for (const { mesh, near, far } of levels) mesh.geometry = distant ? far : near;
      for (const mesh of features) mesh.visible = !distant;
    }
  }
  return { root, animate, detail };
}
