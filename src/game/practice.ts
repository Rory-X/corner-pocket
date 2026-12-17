import { moveTip } from './aim.ts';
import { createStroke, powerAt, type Aim } from './contract.ts';
import {
  previewPower,
  POCKET_NAMES,
  respot,
  start,
  straightStart,
  layout as layoutOf,
} from './constants.ts';
import type { Ball, Layout, Playback, Point, Preview, Setup, Shot } from './types.ts';

export type Phase = 'walk' | 'aim' | 'charging' | 'stroke' | 'follow';
const centred = (): Aim => ({ yaw: 0, tipRight: 0, tipUp: 0 });
export const direction = (feet: Point, white: Point) => Math.atan2(white.x - feet.x, white.y - feet.y);
export const gap = (feet: Point) =>
  Math.hypot(Math.max(0, Math.abs(feet.x) - 0.77), Math.max(0, Math.abs(feet.y) - 1.405));
const atRest = 0.022;
export const drawAt = (power: number) => atRest + power * 0.164;
const motionTime = 0.16;
type Sight = { id: number; aim: Aim; time: number };

/** Shared stroke clock. Practice records its own results; duels pass the same result to the referee. */
export class Practice {
  phase: Phase = 'walk';
  overhead = false;
  layout: Layout = 'drill';
  feet: Point = { ...start };
  aim = centred();
  look = 0;
  tilt = 0;
  balls: Ball[];
  private rack: Ball[];
  private hold = createStroke();
  private startTime = 0;
  private sent: Shot | null = null;
  private motion = 0;
  private nextShot = 0;
  private generation = 0;
  private previewId = 0;
  private lastPower = previewPower;
  private invalidPose = false;
  private lastElevation = 0.05;
  private guideAim = centred();
  private inFlight?: Sight;
  private sampled?: Sight & { guide: Preview };
  preview: Preview | null = null;
  needsPreview = false;
  power = 0;
  draw = atRest;
  record: Playback | null = null;
  time = 0;
  cursor = 0;
  history: string[] = [];
  constructor(setup: Setup) {
    this.rack = setup.rack;
    this.balls = layoutOf(this.layout, this.rack);
  }
  get white() {
    return this.balls[0];
  }
  get aiming() {
    return this.phase === 'aim' || this.phase === 'charging';
  }
  get view() {
    return this.overhead ? 'overhead' : this.phase === 'stroke' ? 'aim' : this.phase;
  }

  reset(name: Layout) {
    this.generation++;
    this.clearSight();
    this.layout = name;
    this.phase = 'walk';
    this.overhead = false;
    this.hold.cancel();
    this.sent = null;
    this.record = null;
    this.preview = null;
    this.previewId++;
    this.needsPreview = false;
    this.power = this.motion = this.time = this.cursor = this.nextShot = 0;
    this.draw = atRest;
    this.feet = name === 'straight' ? { ...straightStart } : { ...start };
    this.look = this.tilt = 0;
    this.aim = centred();
    this.balls = layoutOf(name, this.rack);
    this.history = [];
  }
  // Install the adjudicated table, invalidating every previous preview / submission.
  install(balls: Ball[]) {
    this.clearSight();
    this.generation++;
    this.previewId++;
    this.hold.cancel();
    this.phase = 'walk';
    this.overhead = false;
    this.sent = null;
    this.record = null;
    this.preview = null;
    this.needsPreview = false;
    this.invalidPose = false;
    this.power = this.motion = this.time = this.cursor = this.look = this.tilt = 0;
    this.draw = atRest;
    this.aim = centred();
    this.balls = balls;
  }
  computerStroke(shot: Shot) {
    if (this.phase !== 'walk') throw new Error('已有一杆正在进行');
    this.aim = shot;
    return this.commit(shot);
  }
  private dirty() {
    this.invalidPose = false;
    this.previewId++;
    this.needsPreview = true;
  }
  clearSight() {
    this.inFlight = this.sampled = undefined;
  }
  // In a mouse sweep input often advances again before the worker returns.
  // Present a complete sampled frame, never a new cue bearing with an old halo.
  // Do not buffer large turns, tip controls, discrete nudges or power changes.
  sight(now: number) {
    if (!this.aiming || this.overhead) return null;
    if (this.aligned) return { aim: this.aim, guide: this.preview! };
    const frame = this.sampled;
    if (
      this.phase === 'aim' &&
      frame &&
      now - frame.time <= 35 &&
      Math.abs(frame.aim.yaw - this.aim.yaw) < 0.025
    )
      return frame;
    // From here we render the unassisted live bearing. An older reply cannot
    // rewind an already presented turn, even when the worker is overloaded.
    this.sampled = undefined;
    if (this.inFlight?.aim !== this.aim) this.inFlight = undefined;
    return null;
  }
  takePreview(now = performance.now()) {
    if (!this.aiming || !this.needsPreview || this.overhead) return null;
    this.needsPreview = false;
    const power = this.phase === 'charging' ? this.power : previewPower;
    this.lastPower = power;
    if (this.phase === 'aim') this.inFlight = { id: this.previewId, aim: this.aim, time: now };
    return { id: this.previewId, data: { balls: this.balls, shot: { ...this.aim, power } } };
  }
  // Changing power invalidates the trajectory and halo, but not the clearance
  // of this same immutable aim. Do not snap a rail bridge flat between previews.
  get elevation() {
    return this.preview?.elevation ?? (this.guideAim === this.aim ? this.lastElevation : 0.05);
  }
  get aligned() {
    // Even a single fine nudge can move a thin cut across the tangent. A ring
    // from a neighbouring ray must not identify the previous ball as a hit.
    return !!this.preview && this.guideAim === this.aim;
  }
  acceptPreview(id: number, result: Preview | null, interrupted = false) {
    if (this.inFlight?.id === id) {
      this.sampled =
        result && this.phase === 'aim' && !this.overhead
          ? { ...this.inFlight, guide: result }
          : undefined;
      this.inFlight = undefined;
    }
    if (id !== this.previewId || !this.aiming) return false;
    this.invalidPose = !interrupted && result === null;
    this.preview = result;
    this.guideAim = this.aim;
    this.lastElevation = result?.elevation ?? 0.05;
    return true;
  }
  toggleAim() {
    if (this.overhead) return;
    this.clearSight();
    if (this.phase === 'charging') {
      this.cancel();
      return;
    }
    if (this.phase === 'walk') {
      if (gap(this.feet) > 0.77) return '向球桌靠近一点，再右键俯身';
      this.phase = 'aim';
      this.aim = { ...centred(), yaw: direction(this.feet, this.white) };
      this.preview = null;
      this.dirty();
    } else if (this.phase === 'aim') {
      this.phase = 'walk';
      this.preview = null;
      this.previewId++;
      this.look = this.tilt = 0;
    }
  }
  peek(on: boolean) {
    if (on) this.clearSight();
    if (!on || this.phase === 'walk' || this.phase === 'aim') this.overhead = on;
  }
  move(dx: number, dy: number, fine: boolean, tip: boolean) {
    if (this.overhead || !Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return;
    if (this.phase === 'walk') {
      this.look = Math.max(-1.45, Math.min(1.45, this.look + dx * 0.0029));
      this.tilt = Math.max(-0.6, Math.min(0.9, this.tilt - dy * 0.003));
      return;
    }
    if (this.phase !== 'aim') return;
    if (tip) {
      this.clearSight();
      this.aim = moveTip(this.aim, dx, dy, fine);
    } else {
      if (!dx) return;
      const angle = direction(this.feet, this.white);
      const delta = this.aim.yaw + dx * (fine ? 0.000145 : 0.00138) - angle;
      const reach = 1.15;
      this.aim = { ...this.aim, yaw: angle + Math.max(-reach, Math.min(reach, delta)) };
      if (Math.abs(delta) > reach) {
        this.dirty();
        return '已到转身极限，右键起身后换个站位';
      }
    }
    this.dirty();
  }
  center() {
    if (!this.overhead && this.phase === 'aim') {
      this.clearSight();
      this.aim = { ...centred(), yaw: this.aim.yaw };
      this.dirty();
    }
  }
  press(now: number) {
    if (this.overhead || this.phase !== 'aim') return;
    if (this.invalidPose) return '当前方向无法出杆，请调整站位或击点';
    if (!this.hold.press(this.aim, now, 0)) return;
    this.clearSight();
    this.phase = 'charging';
    // Discard the reference-power target before the first low-power preview arrives.
    this.preview = null;
    this.startTime = now;
    this.power = powerAt(0);
    this.draw = drawAt(this.power);
    this.dirty();
  }
  cancel() {
    this.hold.cancel();
    if (this.phase !== 'charging') return;
    this.phase = 'aim';
    this.preview = null;
    this.draw = atRest;
    this.power = 0;
    this.dirty();
  }
  release(now: number) {
    if (this.overhead || this.phase !== 'charging') return null;
    const shot = this.hold.release(now, 0);
    if (!shot) return null;
    return this.commit(shot);
  }
  private commit(shot: Shot) {
    this.sent = shot;
    this.power = shot.power;
    this.motion = 0;
    this.draw = drawAt(this.power);
    this.phase = 'stroke';
    this.previewId++;
    this.needsPreview = false;
    return { id: ++this.generation, data: { balls: this.balls, shot } };
  }
  acceptShot(id: number, result: Playback | null) {
    if (this.phase !== 'stroke' || this.generation !== id || this.record) return false;
    this.record = result;
    if (!result) {
      this.phase = 'aim';
      this.preview = null;
      this.sent = null;
      this.power = 0;
      this.draw = atRest;
      this.dirty();
    } else this.preview = result.guide;
    return true;
  }
  /** Returns a nonzero impulse exactly once, at the stroke animation's contact marker. */
  advance(now: number, dt: number): number {
    if (this.phase === 'charging') {
      this.power = powerAt(Math.max(0, now - this.startTime));
      this.draw = drawAt(this.power);
      if (Math.abs(this.lastPower - this.power) > 0.008) this.needsPreview = true;
    } else if (this.phase === 'stroke' && this.sent) {
      this.motion = Math.min(this.record ? motionTime : motionTime * 0.84, this.motion + dt);
      this.draw = drawAt(this.power) * (1 - (this.motion / motionTime) ** 2);
      if (this.motion >= motionTime) {
        this.phase = 'follow';
        this.cursor = this.time = 0;
        this.sent = null;
        return this.power;
      }
    } else if (this.phase === 'follow') this.time += dt;
    return 0;
  }
  finish() {
    if (!this.record || this.phase !== 'follow' || this.time < this.record.duration) return;
    const { events, final } = this.record;
    const hit = events.find((e) => e.kind === 'hit' && (e.a === 0 || e.b === 0));
    const sunk = events.flatMap((e) =>
      e.kind === 'down' && e.ball ? [`${e.ball} 号球进${POCKET_NAMES[e.pocket]}`] : [],
    );
    const scratch = !final.some((b) => b.id === 0);
    const rails = events.filter((e) => e.kind === 'rail').length;
    const first = events.flatMap((e) =>
      e.kind === 'hit' && (e.a === 0 || e.b === 0) && e.batch === hit?.batch ? [e.a || e.b] : [],
    );
    const fact = hit?.kind === 'hit' ? `首碰 ${[...new Set(first)].join('、')} 号球` : '未碰到目标球';
    const result = [fact, ...sunk];
    for (const e of events) {
      if (e.kind === 'off' && e.ball) result.push(`${e.ball} 号球离台`);
      if (e.kind === 'down' && !e.ball) result.push(`母球进${POCKET_NAMES[e.pocket]}，已复位`);
      if (e.kind === 'off' && !e.ball) result.push('母球离台，已复位');
    }
    if (!sunk.length && !scratch && rails) result.push(`碰库 ${rails} 次`);
    this.balls = scratch ? respot(final, 0) : final;
    if (this.balls.length === 1) result.push('已清台，按 R 重新摆球');
    const text = result.join('  ·  ');
    this.history.unshift(`第 ${++this.nextShot} 杆　${text}`);
    this.history.length = Math.min(6, this.history.length);
    this.phase = 'walk';
    this.record = null;
    this.preview = null;
    this.aim = centred();
    this.power = 0;
    this.look = this.tilt = 0;
    this.draw = atRest;
    this.time = 0;
    return text;
  }
}
