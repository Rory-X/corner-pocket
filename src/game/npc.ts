import { R, OB_POCKETS } from './constants.ts';
import { groupOf } from './rules.ts';
import {
  canPlace,
  judge,
  onEight,
  other,
  placeWhite,
  type Choice,
  rival,
  type Duel,
  type Plan,
  type Turn,
} from './duel.ts';
import { table, type Group, type Pocket } from './contract.ts';
import type { Ball, Point, Shot } from './types.ts';
import type { createEngine } from './physicsClient.ts';

const diameter = 2 * R;
const pockets = OB_POCKETS.map((id) => ({
  id,
  x: id[1] === 'R' ? table.width / 2 : -table.width / 2,
  y: id[0] === 'M' ? 0 : id[0] === 'F' ? table.length / 2 : -table.length / 2,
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
function preferredGroup(balls: Ball[]): Group {
  const weight = (g: Group) =>
    opportunity(balls, g) - 0.23 * balls.filter((b) => groupOf(b.id) === g).length;
  return weight('solid') >= weight('stripe') ? 'solid' : 'stripe';
}
export function chooseForMark(game: Duel): Choice {
  if (!game.pending) throw new Error('没有待选事项');
  const { options } = game.pending;
  if (options.includes('solid')) return preferredGroup(game.balls);
  if (options.includes('spot-head-hand')) return 'spot-head-hand';
  if (options.includes('spot-continue')) return 'spot-continue';
  if (options.includes('head-hand')) return 'head-hand';
  return opportunity(game.balls, null) > 0.32 ? 'accept' : 'opponent-break';
}

type Route = {
  target: Ball;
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
      target: b,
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
          best = { target: b, white: w, yaw: angle, call: m.id, cost, power, contact: d, cut };
      }
      if (best) list.push(best);
    }
  }
  const sort = (a: Route, b: Route) => a.cost - b.cost;
  return { pots: list.sort(sort), safe: safe.sort(sort) };
}

// Reflection is only a way to propose a route. Every resulting strike goes
// through the standard geometry check, WASM simulation and the shared referee.
const nose = Math.sqrt(R * R - (diameter * table.noseHeightRatio - R) ** 2);
const cushions = (['x', 'y'] as const).flatMap((axis) =>
  [-1, 1].map((sign) => ({ axis, at: sign * ((axis === 'x' ? table.width : table.length) / 2 - nose) })),
);
function via(a: Point, b: Point, rail: (typeof cushions)[number]) {
  const { axis, at } = rail;
  const mirror = { ...b, [axis]: 2 * at - b[axis] };
  const t = (at - a[axis]) / (mirror[axis] - a[axis]);
  if (!(t > 0.03 && t < 0.97)) return null;
  const point = { x: a.x + (mirror.x - a.x) * t, y: a.y + (mirror.y - a.y) * t };
  if (axis === 'x' ? Math.abs(point.y) > 1.17 || Math.abs(point.y) < 0.096 : Math.abs(point.x) > 0.53)
    return null;
  return point;
}
function rebounds(balls: Ball[], routes: Route[], banks: boolean) {
  const list: Route[] = [];
  for (const r of routes) {
    const { white: w, target: b } = r;
    for (const rail of cushions) {
      const exits = banks ? pockets : [{ x: b.x, y: b.y, id: r.call }];
      for (const exit of exits) {
        const source = banks ? b : w;
        const bounce = via(source, exit, rail);
        if (!bounce || !open(balls, source, bounce, b.id) || !open(balls, bounce, exit, b.id)) continue;
        const forward = bearing(source, bounce);
        const ghost = banks ? along(b, forward, -diameter) : bounce;
        if (
          banks &&
          (!open(balls, w, ghost, b.id) ||
            Math.abs(ghost.x) > table.width / 2 - nose ||
            Math.abs(ghost.y) > table.length / 2 - nose)
        )
          continue;
        const yaw = bearing(w, ghost);
        const cut = Math.atan2(Math.sin(forward - yaw), Math.cos(forward - yaw));
        if (Math.abs(cut) > 1.12) continue;
        const length = distance(source, bounce) + distance(bounce, exit);
        const first = distance(w, ghost);
        const cost = (banks ? first + Math.abs(cut) * 0.91 : 0) + length * 0.72;
        list.push({
          ...r,
          call: exit.id,
          yaw,
          contact: first,
          cut,
          cost,
          power: clamp(0.33 + cost * 0.066, 0.365, 0.63),
        });
      }
    }
  }
  return list.sort((a, b) => a.cost - b.cost);
}

type Engine = Pick<ReturnType<typeof createEngine>, 'trial' | 'clearance'>;
type Play = 'attack' | 'bank' | 'contain' | 'escape';
type Candidate = {
  plan: Plan;
  score: number;
  difficulty: number;
  // The line to a cushion is only the first leg of a kick.
  kick: number;
  play: Play;
  next?: Turn;
  reply?: Turn;
  followup?: 'win' | 'pot' | 'blocked' | 'reply';
};
export const searchLimit = 64;
const strike = (yaw: number, power: number, tipUp: number, tipRight = 0): Shot => ({
  yaw,
  power: clamp(power, 0.14, 0.87),
  tipUp,
  tipRight,
});
const bestFirst = (a: Candidate, b: Candidate) => b.score - a.score;
function offense(r: Route, variation: number) {
  const [factor, tip, shift] = [
    [1.09, -0.15, 0],
    [1.27, -0.285, 0.016],
    [0.95, 0.04, 0.012],
  ][variation];
  const bias = clamp((-Math.sign(r.cut) * shift * diameter) / Math.max(0.13, r.contact), -0.009, 0.009);
  return strike(r.yaw + bias, r.power * factor, tip);
}

// The worker returns only the selected plan. A local audit can also inspect the
// search bounds and which sort of reply the planner actually tested.
export function analyseTurn(turn: Turn, engine: Engine) {
  const rng = random(turn.seed),
    noise = () => rng() + rng() + rng() - 1.5;
  const stats = { trials: 0, continuations: 0, replies: 0, escape: 0, bank: 0, contain: 0, attack: 0 };
  if (turn.breaking) {
    const shot = { yaw: noise() * 0.005, tipRight: 0, tipUp: -0.061, power: 0.88 + rng() * 0.107 };
    const plan: Plan = { shot, elevation: engine.clearance(turn.balls, shot) };
    return { plan, stats, play: 'break' as const, followup: undefined };
  }
  const { pots, safe } = routes(turn),
    eight = onEight(turn.group, turn.balls);
  const lines: Candidate[] = [];
  function evaluate(r: Route, shot: Shot, play: Play) {
    if (stats.trials >= searchLimit) return;
    const balls = turn.hand ? placeWhite(turn.balls, r.white, turn.hand) : turn.balls;
    const called = eight ? r.call : undefined;
    stats.trials++;
    stats[play]++;
    let out;
    try {
      out = engine.trial(balls, shot);
    } catch {
      return;
    }
    const safety = play === 'contain' && !!turn.group && !eight;
    const result = judge({ ...turn, balls, called, safety }, out);
    const line: Candidate = {
      plan: {
        ...(safety ? { safety: true } : {}),
        shot,
        called,
        place: turn.hand ? r.white : undefined,
        elevation: out.elevation,
      },
      difficulty: r.contact + Math.abs(r.cut) * 0.42 + (play === 'bank' ? 0.29 : 0),
      kick: 0,
      score: 0,
      play,
    };
    if (play === 'escape') {
      // Estimate the difficulty of reading a cushion from the *planned* shot.
      // Use the intended return distance and the actual pre-contact rail count.
      let rails = 0;
      for (const event of out.events) {
        if (event.kind === 'hit' && (!event.a || !event.b)) break;
        if (event.kind === 'rail' && !event.ball) rails++;
      }
      if (rails) {
        const returnLeg = distance(along(r.white, shot.yaw, r.contact), r.target);
        line.kick = Math.min(
          2.1,
          0.36 + returnLeg * 0.74 + (rails - 1) * 0.41 + Math.abs(shot.tipRight),
        );
      }
    }
    // A clean pass with no line on the opponent's colour is valuable. A foul is
    // not. No credit for pocketing a ball that belongs to the other player.
    switch (result.action) {
      case 'win':
        line.score = 190;
        break;
      case 'loss':
        line.score = -250;
        break;
      case 'continue':
      case 'choose-group': {
        const group =
          turn.group ?? ('assign' in result ? result.assign : undefined) ?? preferredGroup(out.final);
        const own = out.events.filter((e) => e.kind === 'down' && groupOf(e.ball) === group).length;
        line.score = 40 + 2 * Math.min(3, own) + opportunity(out.final, group) * 6;
        line.next = {
          balls: out.final,
          group,
          breaking: false,
          player: turn.player,
          hand: null,
          seed: turn.seed,
        };
        break;
      }
      case 'pass': {
        const group = turn.group ? other(turn.group) : null;
        const options = targets(out.final, group);
        const visible = options.filter((b) => open(out.final, out.final[0], b, b.id)).length;
        const gift = out.events.filter((e) => e.kind === 'down' && e.ball).length;
        line.score =
          9 - 7.2 * opportunity(out.final, group) - gift * 3.5 + (visible ? -0.25 * visible : 5.2);
        line.reply = {
          balls: out.final,
          group,
          breaking: false,
          player: rival(turn.player),
          hand: null,
          seed: turn.seed,
        };
        break;
      }
      case 'hand':
        line.score = result.reason === 'scratch' ? -42 : result.reason === 'wrong-first' ? -30 : -24;
        break;
      default:
        return;
    }
    line.score -=
      Math.min(3.7, r.cost) * 1.34 +
      out.elevation * 3 +
      shot.power * 0.8 +
      (play === 'bank' ? 1.68 : play === 'escape' ? 0.9 : 0);
    lines.push(line);
  }
  const highest = () => lines.reduce((n, l) => Math.max(n, l.score), -Infinity);
  // Explore a range of follow / draw contacts for the same line. We do not
  // re-simulate and rank the execution error after making the choice.
  for (const r of pots.slice(0, 6)) {
    for (let i = 0; i < 3; i++) evaluate(r, offense(r, i), 'attack');
    if (highest() > 155) break;
  }
  if (highest() < 30) {
    for (const r of rebounds(turn.balls, safe, true).slice(0, 3)) {
      for (const bias of [0, 0.013, -0.013])
        evaluate(
          r,
          strike(r.yaw + (bias * diameter) / Math.max(0.12, r.contact), r.power, -0.095),
          'bank',
        );
      if (highest() > 155) break;
    }
  }
  if (highest() < 30) {
    for (const r of safe.filter((r) => r.cost < 4).slice(0, 3)) {
      for (const cut of [0, -0.51, 0.51, -0.81, 0.81]) {
        const offset = Math.asin(clamp((cut * diameter) / r.contact, -0.93, 0.93));
        evaluate(
          r,
          strike(r.yaw + offset, Math.abs(cut) > 0.7 ? 0.235 + 0.042 * r.contact : r.power, -0.064),
          'contain',
        );
      }
    }
  }
  if (highest() < 0) {
    const escapes = rebounds(turn.balls, safe, false).slice(0, 6);
    for (const r of escapes) {
      // Rebound angle depends on incidence and speed. Sample either side of
      // the reflected line as well as two real off-centre contacts.
      for (const [bias, spin] of [
        [0, 0],
        [0.024, 0],
        [-0.024, 0],
        [0.049, -0.18],
        [-0.049, 0.18],
        [0, 0.23],
        [0, -0.23],
      ]) {
        if (stats.trials >= searchLimit - 5) break;
        evaluate(r, strike(r.yaw + bias, r.power + 0.048, -0.045, spin), 'escape');
      }
    }
  }
  if (highest() < 0) {
    // Try more than one route when the straight path is fully screened. Reserve
    // a direct attempt even if all cushion entries land in a pocket jaw.
    for (const r of safe.slice(0, 3)) evaluate(r, strike(r.yaw, 0.427, -0.071), 'escape');
    for (let i = 0; i < 16; i++) evaluate(safe[0], strike((i * Math.PI) / 8, 0.37, 0.23), 'escape');
  }
  if (!lines.length) throw new Error('马克暂时找不到可以架杆的位置');
  lines.sort(bestFirst);
  // Two-ply search on a small beam of distinct leaves. The group and black call
  // are recalculated from the new snapshot. Never carry hand privileges forward.
  const good = lines[0].score;
  const leaves: Point[] = [];
  const reviewed: Candidate[] = [];
  for (const line of lines) {
    if (good > 155 || line.score < good - 10 || stats.trials >= searchLimit || leaves.length >= 4) break;
    const child = line.next ?? line.reply;
    if (!child || !child.balls[0] || child.balls[0].id !== 0) continue;
    const w = child.balls[0];
    if (leaves.some((p) => distance(w, p) < 0.035)) continue;
    leaves.push(w);
    reviewed.push(line);
    const black = onEight(child.group, child.balls);
    const shots = routes(child).pots.slice(0, 2);
    line.followup = 'blocked';
    let worth = 0;
    for (const next of shots) {
      for (const variant of [0, 2]) {
        if (stats.trials >= searchLimit) break;
        stats.trials++;
        if (line.next) stats.continuations++;
        else stats.replies++;
        const shot = offense(next, variant);
        let after;
        try {
          after = engine.trial(child.balls, shot);
        } catch {
          continue;
        }
        const verdict = judge({ ...child, called: black ? next.call : undefined }, after);
        if (
          verdict.action !== 'win' &&
          verdict.action !== 'continue' &&
          verdict.action !== 'choose-group'
        )
          continue;
        const value = (verdict.action === 'win' ? 13.1 : 7.9) / (1 + next.cost * 0.64);
        if (value > worth) {
          worth = value;
          line.followup = line.next ? (verdict.action === 'win' ? 'win' : 'pot') : 'reply';
        }
        break;
      }
    }
    line.score += line.next ? worth : -worth;
  }
  // Do not award an untested leave an advantage simply because its reply
  // never consumed a slot in the beam. Terminal wins need no second ply.
  const best = (reviewed.length ? reviewed : lines).sort(bestFirst)[0];
  const { plan, difficulty, kick } = best;
  // One committed execution. A kick adds a separate cushion-read error; neither
  // Q nor the outcome of any previous shot decides whether Mark will foul.
  const shot = {
    ...plan.shot,
    yaw: plan.shot.yaw + noise() * (0.0085 + 0.0125 * Math.min(1.5, difficulty)),
    power: clamp(plan.shot.power * (1 + 0.076 * noise()), 0.14, 0.99),
  };
  if (kick) {
    shot.yaw += noise() * 0.033 * kick;
    shot.power = clamp(shot.power * (1 + noise() * 0.052 * kick), 0.14, 0.99);
  }
  const balls = turn.hand && plan.place ? placeWhite(turn.balls, plan.place, turn.hand) : turn.balls;
  // Exactly one perturbation. Only query geometry for it. If that pose is
  // impossible, keep the original validated plan, not a second random try.
  let selected: Plan = plan;
  try {
    selected = { ...plan, shot, elevation: engine.clearance(balls, shot) };
  } catch {
    /* blocked cue */
  }
  return { plan: selected, stats, play: best.play, followup: best.followup };
}
export function planShot(turn: Turn, engine: Engine): Plan {
  return analyseTurn(turn, engine).plan;
}
