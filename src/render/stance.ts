import { R } from '../game/constants.ts';
import type { Point, Ball } from '../game/types.ts';

// Rear clearance is measured along the cue and along the stance offset. In a
// very long reach the camera follows the support rather than stretching Mark's arms.
export function stanceDepth(white: Point, yaw: number) {
  const sx = Math.sin(yaw),
    sy = Math.cos(yaw);
  function exit(dx: number) {
    const x = white.x + dx * sy,
      y = white.y - dx * sx;
    return Math.min(
      (0.771 + Math.sign(sx) * x) / Math.max(1e-6, Math.abs(sx)),
      (1.405 + Math.sign(sy) * y) / Math.max(1e-6, Math.abs(sy)),
    );
  }
  return Math.max(exit(0), exit(-0.27), exit(-0.45) + 0.112);
}

// Keep the front support clear of nearby balls, in cue-local coordinates. Only
// the support slides along the shaft; the aim, cue contact, and clearance stay fixed.
export function bridgeReach(
  white: Point,
  balls: readonly Ball[],
  yaw: number,
  tipX: number,
  tipZ: number,
  cosElevation: number,
  preferred: number,
  rest: boolean,
) {
  const sx = Math.sin(yaw),
    sy = Math.cos(yaw);
  let best = preferred,
    mostClear = -Infinity;
  for (const delta of [0, 0.035, -0.035, 0.07, -0.07, 0.105, -0.105, 0.14, 0.175]) {
    const d = preferred + delta;
    if (d < 0.196 || d > 0.48) continue;
    let clearance = Infinity;
    const z = tipZ + d * cosElevation;
    for (const ball of balls) {
      if (!ball.id) continue;
      const dx = ball.x - white.x,
        dy = ball.y - white.y;
      const localX = dx * sy - dy * sx - tipX,
        localZ = -dx * sx - dy * sy - z;
      // The brass foot spans 84 mm, the palm sits slightly left of the shaft.
      const x = Math.max(0, Math.abs(localX + (rest ? 0 : 0.045)) - (rest ? 0.043 : 0.056));
      const y = Math.max(0, Math.abs(localZ) - (rest ? 0.005 : 0.071));
      clearance = Math.min(clearance, Math.hypot(x, y) - R - 0.009);
    }
    if (clearance >= 0) return d;
    if (clearance > mostClear) {
      best = d;
      mostClear = clearance;
    }
  }
  return best;
}
