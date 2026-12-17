import { R } from './constants.ts';
import type { Ball, Point } from './types.ts';
import type { Turn } from './duel.ts';
import { groupOf } from './rules.ts';

// Club rule, not a timer or a three-foul loss. A safety sequence is only a
// candidate when the same visitor sees the same object layout more than once.
export type Stalemate = { visits: string[]; extra: number | null; offer: boolean };
export const clearStall = (): Stalemate => ({ visits: [], extra: null, offer: false });
const sign = (b: Ball) => `${b.id}:${Math.round(b.x * 1000)},${Math.round(b.y * 1000)}`;
const key = (turn: Turn) =>
  `${turn.player}/${turn.group ?? 'open'}/${turn.balls
    .filter((b) => b.id)
    .map(sign)
    .sort()
    .join(';')}`;
function lane(a: Point, b: Point, balls: Ball[], target: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    d = dx * dx + dy * dy;
  if (!d) return false;
  return !balls.some((o) => {
    if (!o.id || o.id === target) return false;
    const u = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.y - a.y) * dy) / d));
    return Math.hypot(o.x - a.x - u * dx, o.y - a.y - u * dy) < 2 * R;
  });
}
// Geometric opportunity, never a ruling, automatic pocket call or recommendation.
export function openAttacks(turn: Turn) {
  const { balls, group } = turn;
  if (!balls.length || balls[0].id !== 0) return 0;
  const white = balls[0];
  let count = 0;
  const eight = group && !balls.some((b) => groupOf(b.id) === group);
  for (const b of balls) {
    if (!b.id || !(eight ? b.id === 8 : group ? groupOf(b.id) === group : b.id !== 8)) continue;
    for (const x of [-0.635, 0.635])
      for (const y of [-1.27, 0, 1.27]) {
        const angle = Math.atan2(x - b.x, y - b.y),
          dx = Math.sin(angle),
          dy = Math.cos(angle);
        const contact = { x: b.x - 2 * R * dx, y: b.y - 2 * R * dy };
        if (Math.abs(contact.x) > 0.635 - R || Math.abs(contact.y) > 1.27 - R) continue;
        const sx = contact.x - white.x,
          sy = contact.y - white.y;
        if (sx * dx + sy * dy < 0.63 * Math.hypot(sx, sy)) continue;
        if (lane(white, contact, balls, b.id) && lane(b, { x, y }, balls, b.id)) count++;
      }
  }
  return count;
}
export function checkStall(
  state: Stalemate,
  before: Turn,
  after: Turn,
  progress: boolean,
): 'offer' | 'reset' | 'carry' | 'clear' {
  if (progress || before.breaking || after.breaking || before.player === after.player) return 'clear';
  const last = key(after);
  // Compare the same side's chances, not one colour with its opponent's. Hand
  // placement isn't known yet and isn't an invitation to display a suggested ball.
  const previous = state.visits.find((entry) => entry.startsWith(`${after.player}/`));
  const opportunities = openAttacks(after);
  if (previous && opportunities > Number(previous.split('|')[1])) return 'clear';
  const repeated = state.visits.some((v) => v.split('|')[0] === last);
  state.visits.unshift(`${last}|${opportunities}`);
  if (state.visits.length > 6) state.visits.length = 6;
  if (state.extra !== null) {
    if (!repeated) return 'clear';
    state.extra--;
    return state.extra === 0 ? 'reset' : 'carry';
  }
  if (state.visits.length === 6 && repeated) {
    state.offer = true;
    return 'offer';
  }
  return 'carry';
}
