import type { Point } from '../game/types.ts';
import { stanceDepth } from './stance.ts';

// Centreline of the walkable aisle around the main table, in game coordinates.
// Parameter s is distance in metres clockwise from the far short rail. A circular
// fillet at each corner avoids making the actor pivot through the wooden skirt.
const x0 = 0.84,
  y0 = 1.56,
  r = 0.54,
  arc = (Math.PI * r) / 2;
const quarter = x0 + y0 + arc;
export const perimeter = 4 * quarter;
const wrap = (s: number) => ((s % perimeter) + perimeter) % perimeter;
const clamp = (a: number, l: number, h: number) => Math.max(l, Math.min(a, h));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const bearing = (a: Point, b: Point) => Math.atan2(b.x - a.x, b.y - a.y);
const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const ease = (u: number) => {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
};
export function station(s: number): Point {
  const t = wrap(s);
  const u = quarter - Math.abs((t % (2 * quarter)) - quarter);
  const phi = clamp((u - x0) / r, 0, Math.PI / 2);
  const x = Math.min(u, x0) + r * Math.sin(phi);
  const y = y0 + r * Math.cos(phi) - Math.max(0, u - x0 - arc);
  return { x: t > 2 * quarter ? -x : x, y: t > quarter && t < 3 * quarter ? -y : y };
}
export function nearestStation(p: Point) {
  const x = Math.abs(p.x),
    y = Math.abs(p.y);
  // Projection onto both straight pieces and the bent section; choose by
  // Euclidean distance, including for points inside the loop near a corner.
  const a = clamp(Math.atan2(Math.max(0, x - x0), Math.max(0, y - y0)), 0, Math.PI / 2);
  const options = [Math.min(x0, x), x0 + a * r, quarter - Math.min(y0, y)];
  let s = 0,
    best = Infinity;
  for (const u of options) {
    const d = distance({ x, y }, station(u));
    if (d < best) {
      best = d;
      s = u;
    }
  }
  if (p.y < 0) s = 2 * quarter - s;
  return wrap(p.x < 0 ? -s : s);
}
export function shootingStation(white: Point, yaw: number) {
  const back = stanceDepth(white, yaw) + 0.41;
  return nearestStation({
    x: white.x - back * Math.sin(yaw) - 0.247 * Math.cos(yaw),
    y: white.y - back * Math.cos(yaw) + 0.247 * Math.sin(yaw),
  });
}
export const homeStation = nearestStation({ x: 1.2, y: 2.03 });
export function walkRoute(start: number, end: number) {
  const delta = wrap(end - start + perimeter / 2) - perimeter / 2;
  const sign = Math.sign(delta);
  const length = Math.abs(delta);
  // Show the whole short walk. On a trip around the far side, use a cut between
  // two views of the same path. Never accelerate the walk cycle into a sprint.
  const shown = Math.min(length, 2.88);
  const duration = Math.max(0.76, 0.26 + shown / 1.53);
  const ramp = 0.18;
  function sample(time: number) {
    const t = clamp(time, 0, duration);
    const travel =
      (t < ramp
        ? (t * t) / (2 * ramp)
        : t > duration - ramp
          ? duration - ramp - (duration - t) ** 2 / (2 * ramp)
          : t - ramp / 2) /
      (duration - ramp);
    const cut = length > shown;
    const arrival = cut && t >= duration / 2;
    const d = travel * shown + (arrival ? length - shown : 0);
    const s = start + sign * d;
    const anchor = station(
      start + sign * (cut ? (arrival ? length - shown * 0.25 : shown * 0.25) : length * 0.5),
    );
    const walking = length > 0.12 && t < duration - 0.08;
    return {
      point: station(s),
      s,
      anchor,
      arrival,
      walking,
      heading: bearing(station(s - 0.06 * sign), station(s + 0.06 * sign)),
      time: t,
      remaining: duration - t,
    };
  }
  return { sample, length, duration, end };
}

/** Presentation only. Neither movement nor a skipped approach can request a new
 * shot. During a player's turn, yield space instead of becoming a fixed obstacle. */
export function makeWalker() {
  let s = homeStation;
  let yaw = 2.48;
  let route: ReturnType<typeof walkRoute> | null = null;
  let yieldBy = 0;
  let initialHeading = yaw;
  function reset() {
    s = homeStation;
    yaw = 2.48;
    route = null;
    yieldBy = 0;
  }
  function approach(white: Point, angle: number) {
    route = walkRoute(s, shootingStation(white, angle));
    initialHeading = yaw;
    yieldBy = 0;
    return route.duration;
  }
  function update(white: Point, dt: number, approachTime?: number, player?: Point) {
    let walking = false;
    let shot;
    if (route && approachTime !== undefined) {
      shot = route.sample(approachTime);
      s = shot.s;
      walking = shot.walking;
      const settle = bearing(shot.point, white);
      if (route.length > 0.12) {
        yaw = initialHeading + turn(initialHeading, shot.heading) * ease(shot.time / 0.23);
        yaw += turn(yaw, settle) * ease(1 - shot.remaining / 0.32);
      } else yaw = initialHeading + turn(initialHeading, settle) * ease(shot.time / 0.4);
    } else {
      if (route) {
        // Also lands at the correct end when Space skips the walk.
        s = route.end;
        route = null;
        yaw = bearing(station(s), white);
      }
      if (player) {
        if (Math.abs(yieldBy) < 0.01 && distance(station(s), player) < 1.14) {
          const ahead = distance(station(s + 0.62), player),
            behind = distance(station(s - 0.62), player);
          yieldBy = ahead >= behind ? 0.98 : -0.98;
        }
        const step = clamp(yieldBy, -dt * 1.63, dt * 1.63);
        if (Math.abs(step) > 1e-6) {
          const next = station(s + step);
          yaw += turn(yaw, bearing(station(s), next)) * (1 - Math.exp(-dt * 10));
          s = wrap(s + step);
          yieldBy -= step;
          walking = true;
        }
      }
      if (!walking) yaw += turn(yaw, bearing(station(s), white)) * (1 - Math.exp(-dt * 4));
    }
    const point = station(s);
    const glance = -clamp(turn(yaw, bearing(point, white)), -0.54, 0.54);
    return { point, yaw, glance, walking, shot };
  }
  return {
    reset,
    approach,
    update,
    get point() {
      return station(s);
    },
  };
}
