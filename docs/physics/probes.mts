// Small analytic checks for the design. These are NOT a full cloth/table solver.
import { table, cloth } from '../architecture/contract.mts';
const R = table.radius, a = cloth.g * cloth.slide, b = cloth.g * cloth.roll;
const sign = Math.sign;

// 1D equal masses. Travel is the distance travelled by the white ball BEFORE contact,
// i.e. initial distance between centres minus one diameter. spin = R * forward omega.
export function straight(speed: number, tipUp: number, travel: number, e: number = cloth.restitution) {
  if (![speed, tipUp, travel, e].every(Number.isFinite) || speed <= 0 ||
      Math.abs(tipUp) > 0.5 || travel < 0 || e < 0 || e > 1) throw new RangeError('invalid shot');
  const s0 = 2.5 * tipUp * speed;
  const slip = speed - s0;
  const dt = Math.abs(slip) / (3.5 * a);
  const accel = -sign(slip) * a;
  const rollSpeed = speed + accel * dt;
  const rollDistance = speed * dt + 0.5 * accel * dt * dt;
  const reach = rollDistance + rollSpeed ** 2 / (2 * b);
  if (travel >= reach) return null;
  let v: number, s: number;
  if (travel < rollDistance) {
    v = Math.sqrt(speed ** 2 + 2 * accel * travel);
    const time = 2 * travel / (speed + v);
    s = s0 - 2.5 * accel * time;
  } else {
    v = Math.sqrt(rollSpeed ** 2 - 2 * b * (travel - rollDistance));
    s = v;
  }
  // Impulse in the normal direction only. Don't overwrite omega at impact.
  const cue = (1 - e) * v / 2;
  const object = (1 + e) * v / 2;
  const rolling = (5 * cue + 2 * s) / 7;
  const slipTime = Math.abs(cue - s) / (3.5 * a);
  const runout = (cue + rolling) * slipTime / 2 + rolling * Math.abs(rolling) / (2 * b);
  return { v, s, cue, object, rolling, runout, rollDistance, reach };
}

// Isolated far rail (+y incoming, +x to the player's right). Equatorial cushion only.
export function farRail(vx: number, vy: number, spinZ: number, e = 0.78, mu = 0.18) {
  if (![vx, vy, spinZ, e, mu].every(Number.isFinite) || vy <= 0 || e < 0 || e > 1 || mu < 0) {
    throw new RangeError('invalid incoming velocity');
  }
  const limit = mu * (1 + e) * vy;
  const dv = Math.max(-limit, Math.min(limit, -(vx - spinZ * R) / 3.5));
  return { vx: vx + dv, vy: -e * vy, spinZ: spinZ - 2.5 * dv / R };
}

// Static obstacles expressed relative to the cue ball, local +y is the shot axis.
// Bound supplied by the earlier of a cushion/pocket event and the stopping distance.
export function firstOnLine(balls: readonly { id: number; x: number; y: number }[], bound: number) {
  if (!Number.isFinite(bound) || bound < 0) throw new RangeError('invalid bound');
  const diameter = 2 * R;
  const hits: { id: number; t: number }[] = [];
  for (const { id, x, y } of balls) {
    if (![x, y].every(Number.isFinite) || Math.hypot(x, y) < diameter - 1e-9) throw new Error('invalid geometry');
    if (y <= 0 || Math.abs(x) >= diameter) continue; // separating or tangent, no impulse
    const t = Math.max(0, y - Math.sqrt(diameter ** 2 - x ** 2));
    if (t <= bound) hits.push({ id, t });
  }
  if (!hits.length) return null;
  const distance = Math.min(...hits.map(h => h.t));
  return { distance, ids: hits.filter(h => h.t <= distance + 1e-8).map(h => h.id).sort((x, y) => x - y),
    leftEdge: -R, rightEdge: R };
}
