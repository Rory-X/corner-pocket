import { R } from './constants.ts';
import type { Aim, Geometry, Point } from './types.ts';

// The kernel knows cushion jaws, not the leather and brass behind the opening.
// Share the actual open arc with the table mesh (world XY, not renderer XZ).
export function collarArc({ x, y }: Point) {
  return {
    phi: y === 0 ? (x > 0 ? 0 : Math.PI) : Math.atan2(y * 0.51, x),
    span: y === 0 ? 1.65 : 2.07,
  };
}

export function makeRimProbe(geometry: Geometry) {
  const rims = geometry.pockets.map(({ center, radius }) => {
    const { phi, span } = collarArc(center);
    const points: Point[] = [];
    // Sample both bevels and the two ends every <= 3 mm. An extra 2 mm
    // around the tapered shaft covers the spaces between successive samples.
    const add = (a: number, r: number) => points.push({ x: r * Math.cos(a), y: r * Math.sin(a) });
    for (let i = 0; i <= 120; i++) {
      const angle = phi + span * (i / 60 - 1);
      add(angle, radius + 0.001);
      add(angle, radius + 0.018);
    }
    for (const sign of [-1, 1])
      for (let i = 1; i < 6; i++) add(phi + span * sign, radius + 0.001 + (0.017 * i) / 6);
    return { center, radius, points };
  });
  return function probe(white: Point, aim: Aim) {
    const sx = Math.sin(aim.yaw),
      sy = Math.cos(aim.yaw);
    let elevation = 0,
      bridgeZ = 0;
    for (const { center, radius, points } of rims) {
      const dx = center.x - white.x,
        dy = center.y - white.y;
      const x = dx * sy - dy * sx - aim.tipRight * R;
      const z = -dx * sx - dy * sy;
      if (z < -0.09 || z > 1.78 || Math.abs(x) > radius + 0.044) continue;
      // Slide the bridge back gradually when sweeping across a pocket jaw.
      const edge = Math.max(Math.abs(x) - radius - 0.01, z - 0.256, 0);
      if (edge < 0.034) bridgeZ = Math.max(bridgeZ, (z + radius + 0.035) * (1 - edge / 0.034));
      let near = Infinity;
      const width = 0.009 + 0.006 * Math.max(0, z);
      for (const point of points) {
        const lateral = Math.abs(x + point.x * sy - point.y * sx);
        if (lateral > width + 0.012) continue;
        const back = z - point.x * sx - point.y * sy;
        if (back <= 0 || back > 1.7) continue;
        // Fade the conservative margin at a grazing line to avoid a snap.
        const margin = Math.max(0, lateral - width) / 0.012;
        near = Math.min(near, (back - 0.002) / Math.max(1e-6, 1 - margin * margin));
      }
      if (!Number.isFinite(near)) continue;
      // At station z the normal separation from the top of the cap is
      // z*sin(theta) - h*cos(theta) + tipUp*R. Solve for the minimum pitch.
      const h = 0.047 - R;
      const ratio = (width - aim.tipUp * R) / Math.hypot(near, h);
      elevation = Math.max(elevation, Math.atan2(h, near) + Math.asin(Math.min(1, ratio)));
    }
    return { elevation, bridgeZ };
  };
}
export type RimProbe = ReturnType<typeof makeRimProbe>;
