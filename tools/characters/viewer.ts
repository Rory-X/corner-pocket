// Local art review, deliberately isolated from the app, storage and game HUD.
// Draws the release actors in the release room. No stills or baked video.
import './viewer.css';
import * as T from 'three';
import { loadPlayers, dressed } from '../../src/render/cast.ts';
import { makeRoom } from '../../src/render/room.ts';
import { buildTable, finishes } from '../../src/render/table.ts';
import { makeCue } from '../../src/render/actors.ts';
import { BallSet } from '../../src/render/balls.ts';
import { makeRimProbe } from '../../src/game/rim.ts';
import { motion } from '../../src/game/motion.ts';
import { script, type Line } from '../../src/game/remarks.ts';
import { drawAt } from '../../src/game/practice.ts';
import { followThrough } from '../../src/render/stroke.ts';
import { rehearsalDraw } from '../../src/game/controller.ts';
import type { Geometry, Playback } from '../../src/game/types.ts';

const voices = import.meta.glob<string>('../../src/voice/*.mp3', {
  query: '?url',
  eager: true,
  import: 'default',
});
const takes = JSON.parse(document.getElementById('fixtures')!.textContent!) as {
  geometry: Geometry;
  clips: Record<
    string,
    { balls: { x: number; y: number; id: number }[]; power: number; yaw: number; record: Playback }
  >;
};
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const canvas = $<HTMLCanvasElement>('canvas');
const pause = $('#pause'),
  speed = $('#slower'),
  select = $<HTMLSelectElement>('#lines'),
  status = $('#busy');
const modes = {
  portrait: ['近景 · 眼神与呼吸', 5.9],
  carry: ['站立持杆 · 腕线与握点', 5.6],
  pocket: ['角袋 · 跨杆手架与支点', 3.3],
  walk: ['走位 · 起步、停步与重心', 4.5],
  chalk: ['待机 · 擦巧克', 3.8],
  shot: ['出杆 · 俯身、试杆、送杆与起身', 4.85],
  bridge: ['架杆手 · 手套与腕表', 3.23],
  rail: ['贴库 · 抬杆与收短后摆', 3.18],
  line: ['马克', 2.95],
} as const;
type Mode = keyof typeof modes;
let actor: 'mark' | 'player' = 'mark',
  mode: Mode = 'shot',
  view = 'side',
  playing = true,
  rate = 1,
  clock = 0,
  time = 0;
const seek = $<HTMLInputElement>('#seek');
seek.max = String(modes.shot[1] * 1000);
const voice = new Audio();
voice.volume = 0.65;
for (const [key, [text]] of Object.entries(script)) select.add(new Option(text, key));
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const up = v(0, 1, 0),
  arm = v(),
  center = v(),
  basis = v();
const orbit = { yaw: 0, pitch: 0, zoom: 1 };
const home = () => Object.assign(orbit, { yaw: 0, pitch: 0, zoom: 1 });
canvas.addEventListener('dblclick', home);
canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
canvas.onpointermove = (e) => {
  if (!canvas.hasPointerCapture(e.pointerId)) return;
  orbit.yaw += e.movementX * 0.007;
  // A long orbit behind the gripping hand would put the eye inside the torso.
  if (mode === 'shot' && view === 'grip') orbit.yaw = T.MathUtils.clamp(orbit.yaw, -1.48, 1.22);
  orbit.pitch = T.MathUtils.clamp(orbit.pitch + e.movementY * 0.005, -0.5, 0.54);
};
canvas.onwheel = (e) => {
  e.preventDefault();
  orbit.zoom = T.MathUtils.clamp(orbit.zoom * Math.exp(0.0009 * e.deltaY), 0.63, 1.55);
};
async function review() {
  const [cast] = await Promise.all([
    loadPlayers(),
    document.fonts.load('36px Yellowtail'),
    document.fonts.load('600 36px "Barlow Condensed"'),
  ]);
  if (!cast.mark || !cast.player) throw Error('缺少角色模型');
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(38, 1, 0.009, 36),
    f = finishes(),
    g = takes.geometry;
  makeRoom(scene, g, f).visible = false;
  buildTable(scene, g, f);
  const balls = new BallSet(scene, g),
    rim = makeRimProbe(g);
  const leads = {
    mark: dressed(scene, f, cast.mark, false),
    player: dressed(scene, f, cast.player, true),
  };
  const cues = {
    mark: makeCue(scene, f, rim, cast.mark.bridge),
    player: makeCue(scene, f, rim, cast.player.bridge),
  };
  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    renderer.setPixelRatio(
      Math.min(devicePixelRatio, 1.5, Math.sqrt(2700000 / (innerWidth * innerHeight))),
    );
    renderer.setSize(innerWidth, innerHeight, false);
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();
  const playVoice = () => {
    voice.playbackRate = 0.983 * rate;
    void voice.play().catch(() => {
      if (mode === 'line' && voice.error) $('#legend').textContent = '请用桌面浏览器试听对白';
    });
  };
  function restart(reset = true) {
    if (reset) home();
    time = 0;
    voice.pause();
    if (mode === 'line') {
      voice.src = voices['../../src/voice/mark-' + select.value + '.mp3'];
      voice.currentTime = 0;
      if (playing) playVoice();
    }
    $('#legend').textContent =
      mode === 'line' ? `马克　“${script[select.value as Line][0]}”` : modes[mode][0];
    for (const el of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      el.setAttribute('aria-pressed', String(el.dataset.mode === mode));
      el.disabled = actor === 'player' && el.dataset.mode === 'line';
    }
    for (const el of document.querySelectorAll<HTMLButtonElement>('[data-actor]'))
      el.setAttribute('aria-pressed', String(el.dataset.actor === actor));
    select.hidden = mode !== 'line';
    $('#views').hidden = seek.hidden = mode !== 'shot';
    $('#hint').textContent =
      (mode === 'shot' ? '拖动进度条定位　·　← → 逐帧　·　' : '') + '拖动环视　·　滚轮缩放　·　双击复位';
    for (const key of ['player', 'mark'] as const) {
      leads[key].root.visible = false;
      cues[key].rig.visible = false;
    }
    const lead = leads[actor];
    lead.root.visible = true;
    lead.root.position.set(0.19, 0, 1.912);
    lead.root.rotation.y = 0;
    // Clear a previous planted stance before switching subjects. Prime the
    // original idle clock so the chalk take begins just before pickup.
    const solver = cast[actor]!.rig;
    solver.pose(0, 0, false, {
      time: 1,
      depth: 0.78,
      grip: v(0.025, 0.973, 1.197),
      bridge: v(-0.082, 0.818, 0.337),
      elevation: 0.047,
    });
    if (mode === 'chalk') solver.pose(0, actor === 'player' ? 10.11 : 5.68, false);
    const fixture = takes.clips[mode === 'rail' || mode === 'pocket' ? mode : 'shot'];
    balls.rest(fixture.balls, true);
    balls.begin(fixture.record);
  }
  const resume = () => {
    playing = true;
    pause.textContent = '暂停';
  };
  for (const el of document.querySelectorAll<HTMLButtonElement>('[data-mode]'))
    el.onclick = () => {
      mode = el.dataset.mode as Mode;
      resume();
      restart();
    };
  for (const el of document.querySelectorAll<HTMLButtonElement>('[data-actor]'))
    el.onclick = () => {
      const previous = time;
      actor = el.dataset.actor as typeof actor;
      if (actor === 'player' && mode === 'line') mode = 'portrait';
      restart(false);
      if (mode === 'shot') time = previous;
    };
  for (const el of document.querySelectorAll<HTMLButtonElement>('[data-view]'))
    el.onclick = () => {
      view = el.dataset.view!;
      home();
      for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-view]'))
        tab.setAttribute('aria-pressed', String(tab === el));
    };
  const scrub = (seconds: number) => {
    if (playing) pause.click();
    time = T.MathUtils.clamp(seconds, 0, modes.shot[1]);
  };
  seek.oninput = () => scrub(seek.valueAsNumber / 1000);
  $('#impact').onclick = () => scrub(2.34);
  pause.onclick = () => {
    if (playing) {
      playing = false;
      voice.pause();
      pause.textContent = '继续';
    } else {
      resume();
      if (mode === 'line') {
        if (time >= modes.line[1]) restart(false);
        else if (!voice.ended) playVoice();
      }
    }
  };
  speed.onclick = () => {
    rate = rate === 1 ? 0.5 : 1;
    speed.textContent = rate + '×';
    voice.playbackRate = 0.983 * rate;
  };
  select.onchange = () => {
    resume();
    restart(false);
  };
  $('#repeat').onclick = () => {
    resume();
    restart(false);
  };
  window.onkeydown = (e) => {
    if (mode === 'shot' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      e.preventDefault();
      scrub(time + (e.code === 'ArrowLeft' ? -1 : 1) / 60);
      return;
    }
    if (
      e.target instanceof HTMLSelectElement ||
      (e.target instanceof HTMLButtonElement && mode !== 'shot')
    )
      return;
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      pause.click();
    }
    if (e.key.toLowerCase() === 'r') restart(false);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) pause.click();
  });
  let last = 0;
  function frame(now: number) {
    const dt = playing && last ? Math.min(0.065, (now - last) * 0.001) * rate : 0;
    last = now;
    clock += dt;
    time += dt;
    const duration = modes[mode][1];
    if (time > duration) {
      if (mode === 'line' && playing) {
        playing = false;
        time = duration;
        pause.textContent = '继续';
      } else if (mode !== 'portrait') restart(false);
      else time = 0;
    }
    const character = leads[actor],
      cue = cues[actor],
      root = character.root;
    let fov = 38;
    const line = select.value as Line;
    if (mode === 'shot' || mode === 'bridge' || mode === 'rail' || mode === 'pocket') {
      const { record, power, yaw, balls: layout } = takes.clips[mode === 'rail' || mode === 'pocket' ? mode : 'shot'];
      const full = mode === 'shot';
      const aim = { tipRight: 0, tipUp: 0, yaw, power };
      const t = time,
        post = t - 2.34;
      const recovery = full ? T.MathUtils.smoothstep(post, 0.245, 1.25) : 0;
      const draw =
        t < 2.18
          ? rehearsalDraw(aim, t)
          : post < 0
            ? drawAt(power) * (1 - ((t - 2.18) / 0.16) ** 2)
            : (followThrough(record, aim, power, Math.min(post, 0.105)) ?? 0) * (1 - recovery);
      const white = layout[0];
      root.visible = full;
      cue.rig.visible = true;
      const plan = cue.pose(
        white,
        layout,
        aim,
        record.elevation,
        draw,
        full ? t : undefined,
        full ? 1 - motion('plant', t / 0.56) : 0,
        recovery,
      );
      balls.sample(record, Math.max(post, 0));
      if (full) {
        root.position.set(white.x, 0, -white.y);
        const support = cue.support(t, plan.edge);
        support.recovery = recovery;
        character.animate(t, dt, false, support);
        seek.valueAsNumber = Math.round(t * 1000);
        $('#legend').textContent = `${modes.shot[0]}　${t.toFixed(2)} s`;
        if (view === 'grip') {
          center.copy(support.grip).add(root.position);
          center.y -= 0.088;
          center.z -= 0.017;
          arm.set(0.365, 0.038, -0.102);
          fov = 42;
        } else if (view === 'plant') {
          // Follow the returning wrist too; a locked table camera otherwise
          // shows empty cloth for the final third of the clip.
          center.copy(cast[actor]!.rig.position.get('hand_l')!).add(root.position);
          center.add(v(0.044, -0.003, -0.089));
          arm.set(0.17, 0.216, -0.288);
          fov = 42;
        } else if (view === 'front') {
          center.set(0, 0.94, 1.25);
          arm.set(0, 0.04, -1.69);
          fov = 32;
        } else if (view === 'above') {
          center.set(-0.153, 0.99, 1.45);
          arm.set(0.12, 1.79, -0.01);
          fov = 41;
        } else {
          const upright = Math.max(1 - motion('address', t / 0.61), motion('recover', recovery));
          center.set(-0.078, 1.03 + 0.24 * upright, 1.37 + 0.046 * upright);
          arm.set(1.53 + 0.31 * upright, 0.296, -0.705);
          fov = 42;
        }
      } else {
        center.set(plan.tip.x - 0.039, 0.786 + plan.supportY, plan.z + 0.012);
        if (mode === 'rail') {
          center.set(-0.036, 0.877, plan.z);
          arm.set(0.31, 0.249, -0.097);
        } else if (mode === 'pocket') {
          center.set(plan.tip.x - .061,.829 + plan.nominal, plan.z - .031);
          arm.set(.186,.237,-.235);
        } else arm.set(-0.17, 0.214, 0.234);
        center.applyAxisAngle(up,-yaw).add(v(white.x,0,-white.y));
        arm.applyAxisAngle(up,-yaw);
        fov = 36;
      }
    } else {
      const walking = mode === 'walk';
      if (walking) {
        const distance = Math.min(2.56, Math.max(0, time - 0.3) * 0.81);
        root.position.set(1.48, 0, 1.28 - distance);
        root.rotation.y = 1.29 * T.MathUtils.smoothstep(time, 3.1, 3.73);
      }
      character.animate(
        clock,
        dt,
        walking && time > 0.3 && time < 3.46,
        undefined,
        walking ? 0.15 : 0,
        mode === 'line'
          ? {
              line,
              time: !voice.paused && voice.readyState >= 2 ? voice.currentTime / 0.983 + 0.045 : time,
            }
          : null,
      );
      center.copy(root.position);
      if (mode === 'walk') {
        center.y = 0.86;
        arm.set(1.87, 0.19, -1.71);
        fov = 56;
      } else if (mode === 'carry') {
        center.add(v(.231,actor === 'player'?1.126:1.155,-.221));
        arm.set(.766,.219,-.396);
        fov=42;
      } else if (mode === 'chalk') {
        center.y = 1.301;
        arm.set(0.47, 0.266, -1.827);
        fov = 38;
      } else {
        center.y = actor === 'player' ? 1.633 : 1.668;
        center.z -= 0.054;
        arm.set(0.133, 0.014, -0.846);
        fov = 36;
      }
    }
    const side = basis.crossVectors(up, arm).normalize();
    arm.applyAxisAngle(side, orbit.pitch).applyAxisAngle(up, orbit.yaw).multiplyScalar(orbit.zoom);
    camera.position.copy(center).add(arm);
    camera.position.y = Math.max(0.88, camera.position.y);
    camera.position.x = T.MathUtils.clamp(camera.position.x, -4.2, 4.2);
    camera.position.z = T.MathUtils.clamp(camera.position.z, -5.68, 4.83);
    camera.lookAt(center);
    camera.fov = Math.max(
      fov,
      T.MathUtils.radToDeg(
        2 * Math.atan((Math.tan(T.MathUtils.degToRad(fov / 2)) * 1.32) / camera.aspect),
      ),
    );
    camera.updateProjectionMatrix();
    character.detail(camera.position);
    renderer.render(scene, camera);
    $('#progress').style.transform = `scaleX(${time / duration})`;
    requestAnimationFrame(frame);
  }
  restart();
  frame(performance.now());
  status.hidden = true;
  $('footer').hidden = false;
}
review().catch((error) => {
  status.textContent = `预览加载失败 · ${error.message}`;
  console.error(error);
});
