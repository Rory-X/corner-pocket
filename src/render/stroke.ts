import { drawAt } from '../game/practice.ts';
import type { Aim, Playback } from '../game/types.ts';
import { cueContact } from './stance.ts';

// A short bridge limits the distance the player can pull the cue through the V,
// not the input range. The existing stroke clock and power curve are unchanged.
export function visualDraw(draw: number, reach: number) {
  return draw <= 0 ? draw : draw * Math.min(1, Math.max(0.018, reach - 0.016) / drawAt(1));
}

// At impact the recorded motion has already begun. Let the cue follow a short
// way behind the departing white, never ahead of it or beneath the cloth.
// Cut early for a fast contact, so even a tap-in is visible from the next view.
export function followThrough(record: Playback, aim: Aim, power: number, t: number) {
  if (record.lag || t < 0 || t >= 0.176 || t >= record.duration) return null;
  const first = record.events.find((e) => (e.kind === 'hit' ? !e.a || !e.b : e.ball === 0));
  if (first && t + 0.085 >= first.t) return null;
  const stride = record.ids.length * 7;
  const n = record.frames.length / stride - 1;
  const i = record.ids.indexOf(0) * 7;
  if (n < 1 || i < 0) return null;
  const sample = (t * n) / record.duration;
  const j = i + Math.floor(sample) * stride;
  const a = sample - Math.floor(sample);
  const f = record.frames;
  const dx = f[j] + (f[j + stride] - f[j]) * a - f[i];
  const dy = f[j + 1] + (f[j + 1 + stride] - f[j + 1]) * a - f[i + 1];
  const room = Math.max(0, dx * Math.sin(aim.yaw) + dy * Math.cos(aim.yaw));
  const tip = cueContact(aim, record.elevation);
  const cloth = (tip.y - 0.007) / Math.max(1e-5, Math.sin(record.elevation));
  const u = Math.min(1, t / 0.112);
  const travel = (0.018 + 0.094 * power) * (1 - (1 - u) ** 2);
  return -Math.max(0, Math.min(0.7 * room, cloth, travel)) || 0;
}
