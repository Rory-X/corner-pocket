import { R, OB_POCKETS } from './constants.ts';
import { groupOf } from './rules.ts';
import {
  canPlace,
  judge,
  onEight,
  other,
  placeWhite,
  type Choice,
  type Duel,
  type Plan,
  type Turn,
} from './duel.ts';
import type { Group, Pocket } from './contract.ts';
import type { Ball, Point } from './types.ts';
import type { createEngine } from './physicsClient.ts';

const diameter = 2 * R;
const pockets = OB_POCKETS.map((id) => ({
  id,
  x: id[1] === 'R' ? 0.635 : -0.635,
  y: id[0] === 'M' ? 0 : id[0] === 'F' ? 1.27 : -1.27,
}));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const bearing = (a: Point, b: Point) => Math.atan2(b.x - a.x, b.y - a.y);
const along = (p: Point, yaw: number, d: number) => ({
  x: p.x + Math.sin(yaw) * d,
  y: p.y + Math.cos(yaw) * d,
});
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function random(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}
function open(balls: Ball[], a: Point, b: Point, id: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    d2 = dx * dx + dy * dy;
  if (d2 < 1e-10) return false;
  return !balls.some((p) => {
    if (!p.id || p.id === id) return false;
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / d2, 0, 1);
    return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) < diameter - 0.00012;
  });
}
function targets(balls: Ball[], group: Group | null) {
  const eight = onEight(group, balls);
  return balls.filter(
    (b) => b.id && (eight ? b.id === 8 : group ? groupOf(b.id) === group : b.id !== 8),
  );
}
function opportunity(balls: Ball[], group: Group | null) {
  const white = balls[0];
  if (!white || white.id !== 0) return 0;
  let best = 0;
  for (const b of targets(balls, group)) {
    if (!open(balls, white, b, b.id)) continue;
    for (const mouth of pockets) {
      const cut = Math.cos(bearing(white, b) - bearing(b, mouth));
      if (cut > 0.29 && open(balls, b, mouth, b.id))
        best = Math.max(best, cut / (0.58 + distance(white, b) * 0.72 + distance(b, mouth) * 0.55));
    }
  }
  return best;
}
export function chooseForMark(game: Duel): Choice {
  if (!game.pending) throw new Error('没有待选事项');
  const { options } = game.pending;
  if (options.includes('solid')) {
    const weight = (g: Group) =>
      opportunity(game.balls, g) - 0.23 * game.balls.filter((b) => groupOf(b.id) === g).length;
    return weight('solid') >= weight('stripe') ? 'solid' : 'stripe';
  }
  if (options.includes('spot-head-hand')) return 'spot-head-hand';
  if (options.includes('spot-continue')) return 'spot-continue';
  if (options.includes('head-hand')) return 'head-hand';
  return opportunity(game.balls, null) > 0.32 ? 'accept' : 'opponent-break';
}

type Route = {
  white: Point;
  yaw: number;
  call: Pocket;
  cost: number;
  power: number;
  contact: number;
  cut: number;
};
function routes(turn: Turn) {
  const { balls, group, hand } = turn;
  const list: Route[] = [],
    safe: Route[] = [];
  const options = targets(balls, group);
  const fallback: Point[] = [];
  if (hand) {
    for (const y of [-0.76, -1.04, -0.93, 0.25, 0.92, -0.32, 0.61, -1.185])
      for (const x of [0, -0.38, 0.38, -0.18, 0.18])
        if (canPlace(balls, { x, y }, hand)) fallback.push({ x, y });
  } else fallback.push(balls[0]);
  if (!options.length || !fallback.length) throw new Error('没有合法的目标或母球位置');
  for (const b of options) {
    const nearest = pockets.slice().sort((p, q) => distance(p, b) - distance(q, b))[0].id;
    const white = fallback.find((p) => open(balls, p, b, b.id)) ?? fallback[0];
    const yaw = bearing(white, b),
      contact = distance(white, b);
    safe.push({
      white,
      yaw,
      call: nearest,
      cost: contact + (open(balls, white, b, b.id) ? 0 : 4),
      power: 0.404 + 0.05 * contact,
      contact,
      cut: 0,
    });
    if (hand === 'head' && b.y < -0.635) continue;
    for (const m of pockets) {
      if (!open(balls, b, m, b.id)) continue;
      const exit = bearing(b, m),
        ghost = along(b, exit, -diameter);
      if (Math.abs(ghost.x) > 0.635 - R || Math.abs(ghost.y) > 1.27 - R) continue;
      const choices = hand
        ? [0.36, 0.54, 0.235, 0.82, 1.24, 1.7]
            .map((d) => along(ghost, exit, -d))
            .filter((p) => canPlace(balls, p, hand))
            .concat(fallback.slice(0, 8))
        : [balls[0]];
      let best: Route | undefined;
      for (const w of choices) {
        const angle = bearing(w, ghost),
          cut = Math.atan2(Math.sin(exit - angle), Math.cos(exit - angle));
        if (Math.abs(cut) > 1.239 || !open(balls, w, ghost, b.id)) continue;
        const length = distance(b, m),
          d = distance(w, ghost);
        // Prefer visible pockets, modest cuts and controllable speed. This is candidate
        // generation only: the solver below decides whether each shot really works.
        const cost =
          d * 0.64 +
          length * 0.76 +
          Math.abs(cut) * 0.98 +
          (m.y === 0 && Math.abs(Math.sin(exit)) < 0.67 ? 0.48 : 0);
        const power = clamp(
          0.235 + 0.061 * d + 0.078 * length + 0.085 * (1 / Math.cos(cut) - 1),
          0.25,
          0.69,
        );
        if (!best || cost < best.cost)
          best = { white: w, yaw: angle, call: m.id, cost, power, contact: d, cut };
      }
      if (best) list.push(best);
    }
  }
  const sort = (a: Route, b: Route) => a.cost - b.cost;
  return { pots: list.sort(sort), safe: safe.sort(sort) };
}

/** An ordinary player with one deterministic execution error, not a post-shot correction. */
export function planShot(turn: Turn, engine: Pick<ReturnType<typeof createEngine>, 'trial'>): Plan {
  const rng = random(turn.seed),
    noise = () => rng() + rng() + rng() - 1.5;
  if (turn.breaking) {
    const shot = { yaw: noise() * 0.005, tipRight: 0, tipUp: -0.061, power: 0.88 + rng() * 0.107 };
    const result = engine.trial(turn.balls, shot);
    return { shot, elevation: result.elevation };
  }
  const { pots, safe } = routes(turn),
    eight = onEight(turn.group, turn.balls);
  let best: { score: number; plan: Plan; difficulty: number } | undefined;
  function evaluate(r: Route, angle: number, power: number, tipUp: number, attacking: boolean) {
    const balls = turn.hand ? placeWhite(turn.balls, r.white, turn.hand) : turn.balls;
    const shot = { yaw: angle, power: clamp(power, 0.14, 0.87), tipUp, tipRight: 0 };
    const called = eight ? r.call : undefined;
    try {
      const out = engine.trial(balls, shot);
      const result = judge({ ...turn, balls, called }, out);
      const pocketed = out.events.filter((e) => e.kind === 'down' && e.ball).length;
      const group = turn.group ?? ('assign' in result ? result.assign : null) ?? null;
      let score = 0;
      switch (result.action) {
        case 'win':
          score = 150;
          break;
        case 'loss':
          score = -200;
          break;
        case 'choose-group':
        case 'continue':
          score = 42 + Math.min(3, pocketed) * 2 + 5 * opportunity(out.final, group);
          break;
        case 'pass':
          score = 6 - 4 * opportunity(out.final, group ? other(group) : null) - pocketed * 2;
          break;
        case 'hand':
          score = result.reason === 'scratch' ? -42 : result.reason === 'wrong-first' ? -30 : -24;
          break;
        default:
          return;
      }
      score -= Math.min(3, r.cost) * 1.07 + out.elevation * 3 + power * 0.75 + (attacking ? 0 : 1.6);
      if (!best || score > best.score)
        best = {
          score,
          plan: { shot, called, place: turn.hand ? r.white : undefined, elevation: out.elevation },
          difficulty: r.contact + Math.abs(r.cut) * 0.42,
        };
    } catch {
      /* Impossible clearance or unsettled trial. Never modify the live table. */
    }
  }
  for (const r of pots.slice(0, 7)) {
    for (const [factor, tip, shift] of [
      [1.09, -0.15, 0],
      [1.27, -0.285, 0.016],
      [0.95, 0.04, 0.012],
    ]) {
      // Compensation for ball throw is a trial angle, not a change to the target's path.
      const bias = clamp(
        (-Math.sign(r.cut) * shift * diameter) / Math.max(0.13, r.contact),
        -0.009,
        0.009,
      );
      evaluate(r, r.yaw + bias, r.power * factor, tip, true);
    }
    if (best && best.score > 145) break;
  }
  if (!best || best.score < 35) {
    for (const r of safe.slice(0, 5))
      for (const cut of [0, -0.51, 0.51])
        evaluate(r, r.yaw + (cut * diameter) / Math.max(0.09, r.contact), r.power, -0.062, false);
  }
  if (!best || best.score < 0) {
    // Rail-first escapes when no direct target can be reached.
    for (const r of safe.slice(0, 3)) {
      const to = along(r.white, r.yaw, r.contact);
      for (const sign of [-1, 1])
        for (const virtual of [
          { x: sign * (1.27 - 2 * R) - to.x, y: to.y },
          { x: to.x, y: sign * (2.54 - 2 * R) - to.y },
        ]) {
          evaluate(r, bearing(r.white, virtual), 0.53, -0.04, false);
        }
    }
  }
  if (!best || best.score < 0) {
    for (let i = 0; i < 16; i++) evaluate(safe[0], (i * Math.PI) / 8, 0.37, 0.23, false);
  }
  if (!best) throw new Error('马克暂时找不到可以架杆的位置');
  const { plan, difficulty } = best;
  const shot = {
    ...plan.shot,
    yaw: plan.shot.yaw + noise() * (0.0085 + 0.0125 * Math.min(1.5, difficulty)),
    power: clamp(plan.shot.power * (1 + 0.076 * noise()), 0.14, 0.99),
  };
  // Only the selected stroke receives motor noise. Recheck clearance, never rank the
  // noisy outcomes or re-roll a miss. The eventual match uses the regular play command.
  try {
    const balls = turn.hand && plan.place ? placeWhite(turn.balls, plan.place, turn.hand) : turn.balls;
    const { elevation } = engine.trial(balls, shot);
    return { ...plan, shot, elevation };
  } catch {
    return plan;
  }
}
