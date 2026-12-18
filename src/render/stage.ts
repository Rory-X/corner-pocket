import { motion } from '../game/motion.ts';
import { makeDissolve, exitTime } from './cuts.ts';
import { makeRimProbe } from '../game/rim.ts';
import type { Reaction } from '../game/remarks.ts';
import { director } from './camera.ts';
import { company } from './company.ts';
import { makeWalker } from './navigation.ts';
import { dressed, type Cast } from './cast.ts';
import type { LagResult } from '../game/lag.ts';
import * as T from 'three';
import { H, R } from '../game/constants.ts';
import { mesh, flat, fade } from './primitives.ts';
import type { Aim, Ball, Geometry, Point, Playback } from '../game/types.ts';
import { finishes, buildTable } from './table.ts';
import { makeRoom } from './room.ts';
import { BallSet } from './balls.ts';
import { chalkBlock, makeCue } from './actors.ts';
import { makeGuide } from './guide.ts';

export type View = 'walk' | 'aim' | 'charging' | 'overhead' | 'follow' | 'opponent' | 'approach';
export type Pose = {
  view: View;
  feet: Point;
  look: number;
  tilt: number;
  walking: boolean;
  white: Ball;
  balls: readonly Ball[];
  aim: Aim;
  elevation: number;
  draw: number;
  showGuide: boolean;
  loweringCue: boolean;
  approachTime?: number;
  npcTime?: number;
  lag?: { mark: Aim; draw: number; result: LagResult | null };
  placing?: { point: Point; ok: boolean; head: boolean };
  interactive?: boolean;
  record?: Playback;
  elapsed?: number;
  tracking?: boolean;
  reviewing?: boolean;
  thinking?: boolean;
  reaction?: Reaction | null;
};
const Y = new T.Vector3(0, 1, 0);
export function createStage(canvas: HTMLCanvasElement, geometry: Geometry, cast: Cast) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(49, 1, 0.012, 36);
  const overhead = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 9);
  overhead.up.set(-1, 0, 0);
  overhead.position.set(0, 3.02, 0);
  overhead.lookAt(0, 0, 0);
  const shotView = director(geometry),
    reviewView = director(geometry);
  const dissolve = makeDissolve(renderer);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const walker = makeWalker();
  const f = finishes();
  const shade = makeRoom(scene, geometry, f);
  const patrons = company(scene, f);
  const table = buildTable(scene, geometry, f);
  table.name = 'Table 01';
  chalkBlock(scene, [0.725, H + 0.0469, 0.86]);
  chalkBlock(scene, [-0.728, H + 0.0469, -0.518]);
  const landing = new T.MeshBasicMaterial({
    color: 0xfff8de,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });
  const ghost = mesh(scene, new T.SphereGeometry(R, 32, 24), landing);
  const edge = mesh(scene, new T.RingGeometry(R + 0.003, R + 0.006, 64), landing);
  edge.rotation.x = -Math.PI / 2;
  const shadeBall = flat(scene, fade(0x061c1a, 0.72), 0, H + 0.0007, 0, 0.104, 0.104);
  const line = flat(
    scene,
    new T.MeshBasicMaterial({ color: 0xffdfa0, transparent: true, opacity: 0.85 }),
    0,
    H + 0.001,
    0.635,
    1.27,
    0.0045,
  );
  const rim = makeRimProbe(geometry);
  const balls = new BallSet(scene, geometry),
    playerCue = makeCue(scene, f, rim, cast.player?.bridge),
    markCue = makeCue(
      scene,
      f,
      rim,
      cast.mark?.bridge,
      cast.mark ? undefined : cast.fallback?.makeShooter,
    ),
    guide = makeGuide(scene);
  const midline = flat(
    scene,
    new T.MeshBasicMaterial({ color: 0xfff4cf, transparent: true, opacity: 0.34, depthWrite: false }),
    0,
    H + 0.0009,
    0,
    0.0025,
    geometry.length,
  );
  const measures = [0xfffaee, 0xffc431].map((color) => {
    const ink = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false });
    return {
      bar: flat(scene, ink, 0, H + 0.001, 0, 0.004, 1),
      tick: flat(scene, ink, 0, H + 0.0012, 0, 0.054, 0.004),
    };
  });
  const player = cast.player
      ? dressed(scene, f, cast.player, true)
      : cast.fallback!.character(scene, f, true),
    guest = cast.mark ? dressed(scene, f, cast.mark, false) : cast.fallback!.character(scene, f, false);
  const eye = new T.Vector3(),
    target = new T.Vector3(),
    lookAt = new T.Vector3(),
    offset = new T.Vector3();
  let last: View = 'walk',
    time = 0,
    lowering = 0,
    initial = true,
    reviewing = false,
    arrival = false,
    portrait = false,
    portraitYaw = 0,
    reply: Reaction | null = null,
    backing = 0,
    previousDraw = 0,
    farSide = false,
    establishing = true;
  function resize() {
    dissolve.reset(true);
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5, Math.sqrt(2450000 / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const half = Math.max(0.95, 1.59 / camera.aspect);
    overhead.left = -half * camera.aspect;
    overhead.right = half * camera.aspect;
    overhead.top = half;
    overhead.bottom = -half;
    overhead.updateProjectionMatrix();
    overhead.updateMatrixWorld(true);
  }
  resize();
  window.addEventListener('resize', resize);
  function screenPoint(p: Point) {
    const point = new T.Vector3(p.x, H, -p.y).project(overhead);
    return { left: `${(1 + point.x) * 50}%`, top: `${(1 - point.y) * 50}%` };
  }
  function tablePoint(e: MouseEvent) {
    const rect = canvas.getBoundingClientRect();
    const vec = new T.Vector3(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2,
      0,
    ).unproject(overhead);
    return { x: vec.x, y: -vec.z };
  }
  function render(p: Pose, dt: number) {
    // Keep both the top label and the transport strip off key pocket lips.
    const safeFrame = p.reviewing
      ? Math.max(0.63, 1 - (canvas.clientWidth <= 645 ? 154 : 99) / Math.max(1, canvas.clientHeight))
      : 1;
    const place = p.placing;
    const lag = p.lag;
    balls.setLag(!!lag);
    midline.visible = !!lag;
    measures.forEach(({ bar, tick }, i) => {
      const b = p.balls.find((b) => b.id === i);
      const score = i === 0 ? lag?.result?.player : lag?.result?.npc;
      bar.visible = tick.visible = !!b && !!score && !score.fault && score.mm !== null;
      if (b && bar.visible) {
        const edge = -b.y + R,
          nose = geometry.length / 2;
        bar.scale.y = Math.max(0.0001, nose - edge);
        bar.position.set(b.x, H + 0.001, (nose + edge) / 2);
        tick.position.set(b.x, H + 0.0012, edge);
      }
    });
    ghost.visible = shadeBall.visible = edge.visible = !!place;
    line.visible = !!place?.head;
    if (place) {
      const { x, y } = place.point;
      ghost.position.set(x, H + R, -y);
      shadeBall.position.set(x, H + 0.0007, -y);
      edge.position.set(x, H + 0.001, -y);
      landing.color.setHex(place.ok ? 0xfff8de : 0xeb6245);
    }
    const { view, feet, white, aim } = p;
    const canBlend = p.tracking && !p.reviewing && !lag && !reducedMotion.matches;
    if (reviewing !== !!p.reviewing) {
      reviewing = !!p.reviewing;
      initial = true;
      dissolve.reset();
    }
    if (!canBlend) dissolve.reset();
    time += dt;
    const heading = Math.atan2(white.x - feet.x, white.y - feet.y);
    // `feet` is the shooting line at the right foot. Place the torso just left and
    // behind it to leave the near corner and cue ball visible over the shoulder.
    const hx = Math.sin(heading),
      hz = Math.cos(heading);
    player.root.position.set(feet.x - 0.32 * hz - 0.19 * hx, 0, -feet.y - 0.32 * hx + 0.19 * hz);
    player.root.rotation.y = -heading;
    player.root.visible = view === 'walk';
    const spectator = walker.update(
      white,
      dt,
      p.approachTime,
      !lag && view === 'walk' ? { x: player.root.position.x, y: -player.root.position.z } : undefined,
    );
    guest.root.visible = lag
      ? view === 'walk'
      : view !== 'overhead' && view !== 'opponent' && view !== 'follow';
    guest.root.position.set(lag ? 0.485 : spectator.point.x, 0, lag ? 1.865 : -spectator.point.y);
    guest.root.rotation.y = lag ? 0.09 : -spectator.yaw;
    if (!lag && view === 'walk' && player.root.position.distanceTo(guest.root.position) < 0.63)
      guest.root.visible = false;
    const betweenTurns =
      (view === 'walk' || view === 'follow' || view === 'approach') &&
      !p.record &&
      !p.walking &&
      !p.interactive &&
      canBlend;
    if (betweenTurns && cast.mark && p.reaction && p.reaction.time <= 0.001) {
      reply = p.reaction;
      portraitYaw = guest.root.rotation.y;
    }
    // A short reaction insert only between turns. Never take control of aim,
    // placing, review, or the player's walking camera after movement starts.
    if (!betweenTurns || !p.reaction || spectator.shot?.arrival || (p.approachTime ?? 0) > 0.42)
      reply = null;
    const speaking = !!reply && reply === p.reaction && reply.time < 1.48;
    if (speaking) {
      player.root.visible = false;
      guest.root.visible = true;
    }
    const watching = view === 'opponent';
    const opponent = watching || p.npcTime !== undefined;
    const shooter = opponent ? guest : player;
    const fullBody = opponent ? cast.mark : cast.player;
    const finishing =
      !!fullBody && view === 'follow' && !!p.record && !reviewing && !lag && !!p.tracking;
    const recovery = finishing ? T.MathUtils.smoothstep(p.elapsed ?? 0, 0.245, 1.25) : 0;
    if (watching || view === 'aim') previousDraw = p.draw;
    if (finishing && last !== 'follow') backing = Math.min(0, previousDraw);
    const sighting = view === 'aim' || view === 'charging';
    playerCue.rig.visible = sighting || (finishing && !opponent);
    guide.root.visible = sighting && p.showGuide;
    markCue.rig.visible = watching || (finishing && opponent) || (!!lag && sighting);
    if (lag && sighting) markCue.pose(p.balls[1], p.balls, lag.mark, 0.047, lag.draw);
    if (last === 'walk' && view === 'aim' && !lag) lowering = 0.18;
    if (!p.loweringCue || lag) lowering = 0;
    const settle = watching
      ? 1 - motion('plant', (p.npcTime ?? 0) / 0.56)
      : T.MathUtils.smoothstep(lowering, 0, 0.18);
    lowering = Math.max(0, lowering - dt);
    const cue = opponent ? markCue : playerCue;
    const shotTime = finishing ? 2.34 + (p.elapsed ?? 0) : p.npcTime;
    const plan = cue.rig.visible
      ? cue.pose(
          white,
          p.balls,
          aim,
          p.elevation,
          finishing ? backing * (1 - recovery) : p.draw,
          shotTime,
          settle,
          recovery,
        )
      : null;
    if (finishing && plan?.closeUp) cue.rig.visible = false;
    if (fullBody && (watching || finishing) && plan && !plan.closeUp) {
      shooter.root.visible = true;
      shooter.root.position.set(white.x, 0, -white.y);
      shooter.root.rotation.y = -aim.yaw;
      const support = cue.support(shotTime ?? 0, plan.edge);
      support.recovery = recovery;
      const ball = balls.cuePosition;
      // Use the current frame, never a future point on the recorded trajectory.
      if (finishing && ball) {
        const local = offset.copy(ball).sub(shooter.root.position).applyAxisAngle(Y, aim.yaw);
        support.pursuit = T.MathUtils.clamp(Math.atan2(-local.x, 0.56 - local.z), -0.52, 0.52);
      }
      shooter.animate(time, dt, false, support, 0, opponent ? p.reaction : null);
    } else {
      player.animate(time, dt, p.walking);
      guest.animate(
        time,
        dt,
        !lag && spectator.walking,
        undefined,
        lag ? 0 : speaking ? 0.117 : spectator.glance,
        p.reaction,
      );
    }
    // Overhead has its own camera. Releasing V restores the exact previous pose, not an orbit.
    if (view === 'overhead') {
      portrait = false;
      // Never tween back from a stale perspective pose after a placement or V.
      last = view;
      initial = true;
      dissolve.reset();
      const half = Math.max(
        (lag ? 1.1 : p.interactive ? 1.056 : 0.95) / safeFrame,
        1.59 / camera.aspect,
      );
      overhead.left = -half * camera.aspect;
      overhead.right = half * camera.aspect;
      overhead.top = half;
      overhead.bottom = -half;
      overhead.updateProjectionMatrix();
      shade.visible = false;
      patrons(time, overhead, true);
      renderer.render(scene, overhead);
      return false;
    }
    let fov = 50;
    if (view !== 'walk' || !lag || !p.tracking || time > 2.4) establishing = false;
    if (speaking) {
      const u = T.MathUtils.smoothstep(reply!.time, 0, 1.48);
      // Frame the face, gesture and cue tip; track the shoulder, not the head
      // bone, so a blink or a nod cannot shake the camera.
      eye
        .set(0.262 - u * 0.039, 1.65, -1.145 + 0.071 * u)
        .applyAxisAngle(Y, portraitYaw)
        .add(guest.root.position);
      target.set(-0.015, 1.539, -0.086).applyAxisAngle(Y, portraitYaw).add(guest.root.position);
      fov = 35;
    } else if (lag && view === 'walk') {
      const intro = establishing ? 1 - T.MathUtils.smoothstep(time, 0.16, 2.35) : 0;
      eye.set(0.128 * intro, 2.26 + 0.478 * intro, 3.01 + 1.11 * intro);
      target.set(-0.119 * intro, 0.825 + 0.27 * intro, 0.124 - 0.69 * intro);
      fov = 49 + intro * 6;
    } else if (lag && (view === 'aim' || view === 'charging')) {
      // Frame both hands in one shot and keep the two directions independent.
      eye.set(-0.063, H + 0.64, 1.615);
      target.set(-0.054, H + 0.028, 0.231);
      fov = 44;
    } else if (view === 'walk') {
      const rotation = heading + p.look;
      const s = Math.sin(rotation),
        c = Math.cos(rotation);
      eye.set(feet.x - s * 0.9 + c * 1.18, 1.95, -feet.y + c * 0.9 + s * 1.18);
      target.set(eye.x + s * 2.71 - c * 1.72, 0.811 + p.tilt, eye.z - c * 2.71 - s * 1.72);
      fov = 52;
    } else if (view === 'approach' && spectator.shot) {
      // A steady sideline view, with a second lens for the final strides on
      // long trips. Never pan across the time cut or show a predicted lane.
      const { anchor, arrival } = spectator.shot;
      const d = Math.hypot(anchor.x, anchor.y);
      const side = arrival ? -0.83 : 0.68;
      const back = arrival ? 2.22 : 2.58;
      eye.set(
        anchor.x + (-back * anchor.x + side * anchor.y) / d,
        arrival ? 1.31 : 1.54,
        -anchor.y + (back * anchor.y + side * anchor.x) / d,
      );
      target.set(
        0.77 * spectator.point.x + 0.23 * anchor.x,
        arrival ? 1.147 : 1.042,
        -0.77 * spectator.point.y - 0.23 * anchor.y,
      );
      fov = arrival ? 40 : 45;
    } else if (view === 'opponent') {
      const yaw = -aim.yaw;
      const u = T.MathUtils.smoothstep(p.npcTime ?? 0, 0, 2.15);
      offset.set(white.x, H, -white.y);
      if (plan?.closeUp && !plan.rest) {
        // A low side view at the rail would expose the end of the camera-only
        // sleeve. Look down on the bridge and ball, not up along the forearm.
        eye.set(0.366 - u * 0.034, 0.385 - u * 0.042, -0.04 + u * 0.019);
        target.set(-0.011, 0.061 + 0.071 * Math.sin(p.elevation), Math.min(0.17, 0.59 * plan.z));
      } else if (plan?.rest) {
        // Keep the mechanical rest and tip together in frame.
        eye.set(0.621 - u * 0.073, 0.295 - u * 0.045, -0.193 + u * 0.062);
        target.set(0, 0.037 + 0.15 * Math.sin(p.elevation), Math.min(0.215, plan.z * 0.55));
      } else {
        const rise = 1 - motion('address', (p.npcTime ?? 0) / 0.77);
        eye.set(
          1.56 - u * 0.139 + 0.172 * rise,
          0.676 - u * 0.13 + 0.12 * rise,
          -0.348 + u * 0.073 - 0.071 * rise,
        );
        target.set(-0.038, 0.183 + 0.23 * Math.sin(p.elevation) + 0.268 * rise, 0.461 + 0.054 * rise);
      }
      eye.applyAxisAngle(Y, yaw).add(offset);
      target.applyAxisAngle(Y, yaw).add(offset);
      fov = plan?.closeUp && !plan.rest ? 35 : 41;
    } else if (view === 'aim' || view === 'charging') {
      const s = Math.sin(aim.yaw),
        c = Math.cos(aim.yaw);
      // The bridge may switch to the rest during a fine adjustment. It must
      // not shift the lens. Keep the eye above even a 60-degree raised butt.
      const distance = 0.61;
      // Leave sight of the white over the hooked index at close range.
      // Use distance, not a binary rail flag, to keep the transition smooth.
      const railRise=.117*(1-T.MathUtils.smoothstep(plan?.z ?? .35,.16,.303));
      const lift = Math.max(0.246, 0.145 + distance * Math.tan(plan?.elevation ?? p.elevation)) + railRise;
      eye.set(white.x - s * distance, H + lift, -white.y + c * distance);
      target.set(white.x + s * 0.327, H + 0.041 - lift * 0.053, -white.y - c * 0.327);
      fov = 43;
    } else if (p.thinking && last === 'follow' && !initial) {
      // Mark plans during a very short beat. Hold the last composition instead
      // of starting a zoom out only to cut away a few frames later.
      eye.copy(camera.position);
      target.copy(lookAt);
      fov = camera.fov;
    } else {
      const lens = (reviewing ? reviewView : shotView)(
        p.record,
        p.elapsed ?? 0,
        aim.yaw,
        camera.aspect,
        !!p.tracking,
      );
      eye.fromArray(lens.eye);
      target.fromArray(lens.target);
      fov = (360 / Math.PI) * Math.atan(Math.tan((lens.fov * Math.PI) / 360) / safeFrame);
    }
    if (view !== 'follow')
      fov = Math.max(
        fov,
        (2 * Math.atan((Math.tan((fov * Math.PI) / 360) * 1.5) / camera.aspect) * 180) / Math.PI,
      );
    const arriving = !!spectator.shot?.arrival;
    const newLens = portrait !== speaking;
    const cut = newLens || view !== last || (view === 'approach' && arriving !== arrival);
    arrival = arriving;
    let blend = false;
    if (cut && canBlend) {
      if (newLens && portrait) blend = dissolve.start('reply', 0.132);
      else if (last === 'follow' && (speaking || view === 'walk' || view === 'approach'))
        blend = dissolve.start('rest', 0.18);
      else if (last === 'approach' && (view === 'opponent' || view === 'approach'))
        blend = dissolve.start('walk', 0.145);
      else if (view === 'follow' && p.record)
        blend = dissolve.start('cue', exitTime(p.record, p.elapsed ?? 0));
      else dissolve.reset();
    }
    const mix =
      initial ||
      newLens ||
      blend ||
      view === 'approach' ||
      last === 'approach' ||
      (lag && last !== view && (last === 'walk' || view === 'walk')) ||
      (view === 'opponent' && last !== 'opponent') ||
      (view === 'follow' && (p.record || last === 'opponent'))
        ? 1
        : 1 - Math.exp(-dt * (view === 'aim' || view === 'charging' ? 15 : view === 'follow' ? 10 : 12));
    if ((last === 'aim' || last === 'charging') && view === 'walk') player.root.visible = false;
    if (
      view === 'walk' &&
      camera.position.distanceTo(offset.copy(player.root.position).setY(1.48)) < 0.705 &&
      !initial
    )
      player.root.visible = false;
    camera.position.lerp(eye, mix);
    lookAt.lerp(target, mix);
    // Never shoot through the spectator as the shoulder camera follows the player.
    const pos = guest.root.position;
    if (
      !speaking &&
      !finishing &&
      view !== 'opponent' &&
      Math.hypot(camera.position.x - pos.x, camera.position.z - pos.z) < 0.83
    )
      guest.root.visible = false;
    if (finishing && plan && !plan.closeUp) {
      // Keep side-on and far-side finishes. Cut away from a near-side
      // shooter instead of looking through a body as the lens moves in.
      if (last !== 'follow' || initial) {
        const towardTable =
          (camera.position.x - white.x) * Math.sin(aim.yaw) -
          (camera.position.z + white.y) * Math.cos(aim.yaw);
        farSide = towardTable > -0.96;
      }
      shooter.root.visible = cue.rig.visible = farSide;
    }
    if ('detail' in player) player.detail(camera.position);
    if ('detail' in guest) guest.detail(camera.position);
    portrait = speaking;
    camera.fov += mix * (fov - camera.fov);
    camera.updateProjectionMatrix();
    camera.lookAt(lookAt);
    shade.visible = view !== 'follow' && camera.position.y < 2.12;
    last = view;
    initial = false;
    patrons(time, camera, false);
    renderer.render(scene, camera);
    if (canBlend) {
      dissolve.draw(dt);
      if (speaking && (reply!.time > 1.34 || (p.approachTime ?? 0) > 0.29)) dissolve.capture('reply');
      else if (p.record && (sighting || watching)) dissolve.capture('cue');
      else if (p.record && (p.elapsed ?? 0) >= p.record.duration) dissolve.capture('rest');
      else if (view === 'approach' && spectator.shot) {
        const { remaining, time } = spectator.shot;
        // Copy only near the two possible cuts, not throughout the walk.
        if (remaining < 0.115 || (remaining >= time && remaining - time < 0.2)) dissolve.capture('walk');
      }
    }
    return !lag && guest.root.visible && spectator.walking;
  }
  return { render, balls, guide, screenPoint, tablePoint, walker };
}

export function walkPosition(
  feet: Point,
  white: Point,
  look: number,
  keys: Set<string>,
  dt: number,
  spectator: Point,
): Point {
  const a = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
  const b = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
  if (!a && !b) return feet;
  const heading = Math.atan2(white.x - feet.x, white.y - feet.y) + look;
  const dx = Math.cos(heading) * a + Math.sin(heading) * b,
    dy = Math.cos(heading) * b - Math.sin(heading) * a;
  const scale = (dt * 1.46) / Math.hypot(a, b);
  const x = T.MathUtils.clamp(feet.x + dx * scale, -1.86, 2.25),
    y = T.MathUtils.clamp(feet.y + dy * scale, -2.84, 2.59);
  // Slide over each face independently so diagonal motion never tunnels through a rail.
  const clear = (x: number, y: number) =>
    Math.hypot(Math.max(0, Math.abs(x) - 0.767), Math.max(0, Math.abs(y) - 1.402)) >= 0.27 &&
    Math.hypot(x - spectator.x, y - spectator.y) >=
      Math.min(0.53, Math.hypot(feet.x - spectator.x, feet.y - spectator.y));
  const X = clear(x, feet.y) ? x : feet.x;
  return { x: X, y: clear(X, y) ? y : feet.y };
}
