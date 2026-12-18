import { playClip, type Clip, type ReplayEngine } from './journal.ts';
import type { Playback } from './types.ts';

export const angles = ['跟拍', '全桌', '俯视'] as const;
const speeds = [1, 2, 0.25, 0.5];
export class ReplayDeck {
  private request = 0;
  private cursor = 0;
  private first = true;
  private list: readonly Clip[] = [];
  private engine: ReplayEngine;
  active = false;
  loading = false;
  playing = false;
  time = 0;
  speed = 1;
  angle = 0;
  index = 0;
  error = '';
  record: Playback | null = null;
  constructor(engine: ReplayEngine) {
    this.engine = engine;
  }
  get clip() {
    return this.list[this.index];
  }
  get count() {
    return this.list.length;
  }
  get result() {
    return this.record && this.time >= this.record.duration ? this.clip.result : undefined;
  }
  get length() {
    return this.record ? this.record.duration + 0.15 : 0;
  }
  open(list: readonly Clip[], follow: boolean) {
    if (!list.length) throw Error('没有回放记录');
    this.list = list;
    this.active = true;
    this.speed = 1;
    this.angle = follow ? 0 : 1;
    return this.select(list.length - 1);
  }
  close() {
    this.request++;
    this.list = [];
    this.active = this.loading = this.playing = false;
    this.record = null;
    this.error = '';
  }
  async select(index: number) {
    if (!this.active || !Number.isInteger(index) || index < 0 || index >= this.list.length) return;
    const ticket = ++this.request;
    this.index = index;
    this.time = this.cursor = 0;
    this.loading = this.first = true;
    this.playing = false;
    this.record = null;
    this.error = '';
    try {
      const record = await playClip(this.clip, this.engine);
      if (ticket !== this.request) return;
      this.record = record;
      this.playing = true;
    } catch {
      if (ticket === this.request) this.error = '这杆未通过复核，请切换或返回';
    } finally {
      if (ticket === this.request) this.loading = false;
    }
  }
  seek(t: number) {
    if (!this.record || !Number.isFinite(t)) return;
    // The range input rounds down to milliseconds even at its rightmost stop.
    // Treat that stop as the end so Space restarts rather than playing 0.001 s.
    this.time = t >= this.length - 0.001 ? this.length : Math.max(0, t);
    this.cursor = 0;
    this.playing = false;
    this.first = this.time === 0;
    while (this.cursor < this.record.events.length && this.record.events[this.cursor].t <= this.time)
      this.cursor++;
  }
  toggle() {
    if (!this.record) return;
    if (this.time >= this.length) this.seek(0);
    this.playing = !this.playing;
  }
  changeSpeed() {
    this.speed = speeds[(speeds.indexOf(this.speed) + 1) % speeds.length];
  }
  changeAngle() {
    this.angle = (this.angle + 1) % angles.length;
  }
  advance(dt: number) {
    const p = this.record;
    if (!p || !this.playing) return null;
    const strike = this.first;
    this.first = false;
    const start = this.cursor;
    this.time = Math.min(this.length, this.time + Math.max(0, dt) * this.speed);
    while (this.cursor < p.events.length && p.events[this.cursor].t <= this.time) this.cursor++;
    if (this.time >= this.length) this.playing = false;
    return { strike, start, end: this.cursor };
  }
}

// Replay and live audio share event clustering. Seeks only move the cursor.
export function breakCluster(p: Playback, i: number, breaking: boolean) {
  const e = p.events[i];
  return (
    breaking &&
    p.ids.length === 16 &&
    e.kind === 'hit' &&
    (!e.a || !e.b) &&
    p.events[i + 2]?.t - e.t < 0.004 &&
    (i === 0 || p.events[i - 1].t < e.t - 0.015)
  );
}
export function clock(t: number) {
  const seconds = Math.floor(t);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.${Math.floor(t * 10) % 10}`;
}
