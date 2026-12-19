import { wristwatch } from './wardrobe.ts';
import type { RimProbe } from '../game/rim.ts';
import { railPhase } from './handPose.ts';
import { railPad, woodMargin, planSupport } from './stance.ts';
import { cueSupport, poseShaft, type BridgeDetail } from './bridge.ts';
import type { makeShooter } from './tailor.ts';
import * as T from 'three';
import { H } from '../game/constants.ts';
import type { Aim, Ball } from '../game/types.ts';
import {
  batch,
  box,
  cyl,
  fade,
  flat,
  group,
  label,
  lettering,
  rod,
  sphere,
  surface,
  torus,
  type Mat,
  type Parent,
  type XYZ,
} from './primitives.ts';
import type { Finishes } from './table.ts';

export function cue(parent: Parent, f: Finishes) {
  const g = group(parent),
    maple = surface(0xf0c68d, 0.37),
    bone = surface(0xfff4d8, 0.32),
    chalk = surface(0x456d88, 0.95);
  // The moving shaft slides through a stationary guide. Shade only the
  // maple crossing that contact, not the ferrule or the rest of the cue.
  const guide = { value: -1 };
  maple.onBeforeCompile = (s) => {
    s.uniforms.guideAt = guide;
    s.vertexShader='varying vec2 mapleUV;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nmapleUV=vec2(uv.x,mix(.023,.743,uv.y));');
    s.fragmentShader='varying vec2 mapleUV; uniform float guideAt;\n'+s.fragmentShader.replace('#include <map_fragment>',
      `#include <map_fragment>
        float dist=(mapleUV.y-guideAt)*(guideAt>.5?16.:43.);
        float angle=mapleUV.x*6.283185;
        float fibre=sin(47.*angle+1.42*sin(mapleUV.y*18.+angle*3.));
        diffuseColor.rgb*=1.-.52*exp(-dist*dist)+.04*fibre*(1.-smoothstep(.004,.014,fwidth(mapleUV.x)));`);
  };
  g.userData.guide=guide;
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
  const cradle = group(rest);
  const stem = cyl(rest, metal, 0, 0, 0, 0.0036, 1, 0.0044);
  // Felt-friendly rubber feet, brass spider and a shallow V below the moving shaft.
  for (const sign of [-1, 1]) {
    rod(rest, metal, [0, 0.014, 0], [sign * 0.042, 0.005, 0], 0.005, 0.0036);
    cyl(rest, foot, sign * 0.042, 0.0033, 0, 0.0057, 0.0066, 0.0061);
    rod(cradle, metal, [0, 0.014, 0], [sign * 0.014, 0.033, 0], 0.004, 0.0038);
    sphere(cradle, foot, sign * 0.014, 0.033, 0, 0.0041);
  }
  sphere(rest, metal, 0, 0.0145, 0, 0.008);
  rod(rest, metal, [0, 0.0145, 0], [-0.019, 0.015, 0.062], 0.007, 0.0078);
  rod(rest, f.walnut, [-0.019, 0.015, 0.062], [-0.43, 0.08, 1.64], 0.0078, 0.014);
  rod(rest, f.trim, [-0.026, 0.016, 0.09], [-0.027, 0.016, 0.094], 0.0081);
  const shadow = flat(rest, fade(0x070b02, 0.75), 0, 0.0008, 0, 0.165, 0.045);
  shadow.renderOrder = 1;
  const extension = rod(axis, f.trim, [0, 0, 0], [0, 0, 1], 0.015, 0.012);
  function raise(height: number) {
    // Only the telescoping neck length changes. Keep a round cradle and flat feet.
    const lift = Math.max(-0.01, height - 0.03);
    cradle.position.y = lift;
    stem.visible = lift > 0;
    stem.scale.y = Math.max(0.001, lift);
    stem.position.y = 0.014 + lift / 2;
  }
  return { rest, extension, raise };
}
// One soft footprint under the bridge. Tight contact under each fingertip
// keeps them grounded even at grazing angles, without real-time shadow maps.
function bridgeShade(parent: Parent) {
  const map = label(256, 256, (ctx) => {
    ctx.translate(176, 128);
    const spot = (x: number, z: number, rx: number, rz: number, opacity: number) => {
      ctx.save();
      ctx.translate(x, z);
      ctx.scale(rx, rz);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(1,18,11,${opacity})`);
      g.addColorStop(1, 'rgba(1,18,11,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    };
    spot(-54, 19, 121, 107, 0.69);
    spot(-53, 54, 66, 52, 0.82);
    for (const [x, z] of [
      [13, -54],
      [-19, -93],
      [-72, -86],
      [-121, -51],
    ]) {
      spot(x, z, 25, 30, 0.47);
      spot(x, z, 12, 18, 0.86);
    }
  });
  return flat(parent, lettering(map), 0, 0, 0, 0.256, 0.256);
}

export function makeCue(
  parent: Parent,
  f: Finishes,
  probe: RimProbe,
  glove?: BridgeDetail,
  fallback?: typeof makeShooter,
) {
  const rig = group(parent),
    axis = group(rig),
    stick = cue(axis, f),
    hand = glove ?? bridgeHand(rig);
  if (glove) {
    rig.add(glove);
    // Cover the skin / sleeve junction at the same wrist as the full rig.
    glove.watch = wristwatch(glove, f, true);
  }
  const mark = fallback?.(rig, f),
    otherHand = mark ? bridgeHand(rig, false) : null;
  const { rest, extension, raise } = makeRest(rig, axis, f);
  const shadow = bridgeShade(rig);
  const railShadows = [0,1,2].map(()=>flat(rig,fade(0x200e07,.82),0,0,0,.046,.055));
  const streak = flat(rig, fade(0x00140b, 0.51), 0, 0.0008, 0.42, 0.03, 0.95);
  rig.visible = false;
  function pose(
    white: Ball,
    balls: readonly Ball[],
    aim: Aim,
    elevation: number,
    draw: number,
    npcTime?: number,
    settling = 0,
    recovery = 0,
  ) {
    const npc = npcTime !== undefined;
    const plan = planSupport(white, balls, aim, elevation, npc, probe);
    const { tip, rail, edge, base, height, z, closeUp } = plan;
    if (mark && otherHand) mark.root.visible = otherHand.visible = npc && !closeUp;
    hand.visible = !plan.rest && (!npc || closeUp);
    rest.visible = plan.rest;
    extension.visible = plan.rest && edge > 1.25;
    rig.position.set(white.x, H, -white.y);
    rig.rotation.y = -aim.yaw;
    const { placeY, placeZ, travel } = poseShaft(axis, hand, plan, draw, npcTime, settling, recovery);
    stick.position.z = travel;
    if (plan.rest) {
      rest.position.set(tip.x, 0.0002 + placeY, z + placeZ);
      raise(height);
      extension.position.z = 1.481 + stick.position.z;
      extension.scale.y = Math.max(0.24, edge - 0.98);
    } else if (npcTime !== undefined && otherHand) {
      otherHand.position.copy(hand.position);
      otherHand.scale.copy(hand.scale);
      mark?.pose(npcTime, axis, otherHand, stick.position.z, edge);
    }
    const grounded=!plan.rest && settling<.55 && recovery<.34;
    const opacity=(1-T.MathUtils.smoothstep(recovery,.16,.34)) *
      (npcTime===undefined||closeUp?1-settling:T.MathUtils.smoothstep(npcTime,.33,.49));
    stick.userData.guide.value=grounded && plan.tucked ? plan.reach-travel-.008 : -1;
    shadow.visible=grounded && !rail;
    shadow.material.opacity=opacity;
    shadow.position.set(hand.position.x-.048,base+.00051,hand.position.z);
    // Contact shadows must not bridge empty space over a pocket. Test each
    // projected pad against the same wood rectangles as the placement solver.
    for(let i=0;i<railShadows.length;i++){
      const shade=railShadows[i];
      shade.visible=grounded && rail;
      if(!shade.visible)continue;
      const phase=railPhase(plan.nominal);
      const dx=railPad(i,phase,0),dz=railPad(i,phase,1);
      const x=hand.position.x+dx, back=hand.position.z+dz;
      const sx=Math.sin(aim.yaw),sy=Math.cos(aim.yaw);
      const margin=woodMargin(white.x+x*sy-back*sx, white.y-x*sx-back*sy);
      shade.visible=margin>0;
      shade.position.set(x,base+.00041,back);
      shade.scale.setScalar(T.MathUtils.clamp(margin/.019,.1,1));
      shade.material.opacity=opacity*.82;
    }
    streak.visible = !rail && settling < 0.55 && recovery < 0.17;
    streak.position.x = tip.x;
    return plan;
  }
  function support(time: number, depth: number) {
    return cueSupport(axis, hand.position, time, stick.position.z, depth);
  }
  return { rig, pose, support };
}

/** A cut of blue master chalk with a recessed, used top and paper wrapper. */
export function chalkBlock(parent: Parent, xyz: XYZ) {
  const root = group(parent, ...xyz),
    blue = surface(0x407795, 0.99),
    paper = surface(0x173648, 0.82),
    rim = surface(0xe4c38e, 0.77);
  root.rotation.y = 0.28;
  box(root, paper, 0, 0.01, 0, 0.023, 0.02, 0.023, 0.0018);
  for (const h of [0.003, 0.017]) box(root, rim, 0, h, 0, 0.0231, 0.001, 0.0231, 0.00045);
  box(root, blue, 0, 0.0203, 0, 0.022, 0.002, 0.022, 0.0008);
  torus(root, blue, 0, 0.0213, 0, 0.007, 0.0011);
  cyl(root, surface(0x224159, 0.92), 0, 0.0214, 0, 0.0058, 0.00025);
  flat(root, fade(0x060300, 0.75), 0, 0.0002, 0, 0.048, 0.044);
  batch(root);
  return root;
}
