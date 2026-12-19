import { H, R, OB_POCKETS } from '../game/constants.ts';
import type { Geometry, Playback } from '../game/types.ts';

// Shot-space coordinates are in metres, +Y up. Keep one screen direction for
// the whole stroke, including the escape to a static wide. No swing through a
// spectator, the light fitting or the underside of a rail.
export type Lens = { eye: [number, number, number]; target: [number, number, number]; fov: number };
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const smooth = (t: number) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
const radial = Math.sin(0.335),
  lateral = Math.cos(0.335);
const centre = H + R;
const fields = 4;
const angle = 0.81;
const maximum = 3.28;
const key = 'corner-pocket.cameras.v1';
export type CameraStore = Pick<Storage, 'getItem' | 'setItem'>;
export class CameraMode {
  private store?: CameraStore;
  enabled: boolean;
  private skipped: Playback | null = null;
  constructor(reduce: boolean, store?: CameraStore) {
    this.enabled = !reduce;
    this.store = store;
    try {
      const saved = store?.getItem(key);
      if (saved === 'wide' || saved === 'follow') this.enabled = saved === 'follow';
    } catch {
      /* No storage required in a local file. */
    }
  }
  set(value: boolean) {
    this.enabled = value;
    this.skipped = null;
    try {
      this.store?.setItem(key, value ? 'follow' : 'wide');
    } catch {
      /* in-memory only */
    }
  }
  skip(p: Playback) {
    if (!p.lag) this.skipped = p;
  }
  follows(p: Playback) {
    return this.enabled && p !== this.skipped && !p.lag;
  }
  reset() {
    this.skipped = null;
  }
}

// Perspective fit, not an XY bounding box: reserve a ball radius perpendicular
// to each frustum plane, and additional room for the pocket lip and the HUD.
function fit(
  x: number,
  y: number,
  z: number,
  r: number,
  side: number,
  sin: number,
  cos: number,
  tx: number,
  ty: number,
) {
  const along = x * side * lateral + z * radial;
  const near = cos * along + sin * y;
  const h = Math.abs(radial * x - side * lateral * z);
  const v = Math.abs(cos * y - sin * along);
  return near + Math.max((h + r * Math.sqrt(1 + tx * tx)) / tx, (v + r * Math.sqrt(1 + ty * ty)) / ty);
}
function lens(side: number, x: number, z: number, d: number, pitch: number, tan: number): Lens {
  // Very tall frames widen the lens rather than moving through the ceiling.
  const ceiling = Math.min(maximum, 2.3 / Math.sin(pitch));
  // Ease from a physical dolly to an optical zoom before reaching the ceiling.
  const range = Math.min(d, ceiling) - 0.055 * Math.max(0, 1 - Math.abs(d - ceiling) / 0.22) ** 2,
    h = range * Math.cos(pitch);
  return {
    eye: [x + side * h * lateral, centre + range * Math.sin(pitch), z + h * radial],
    target: [x, centre, z],
    fov: (360 / Math.PI) * Math.atan(tan * (1 + Math.max(0, d - range) / (range - 1.45))),
  };
}
const slope = (aspect: number) => Math.max(0.404, 0.637 / Math.max(0.1, aspect));
function fullDistance(aspect: number, side: number) {
  const ty = slope(aspect),
    tx = ty * aspect;
  let d = 2.8;
  for (const x of [-0.78, 0.78])
    for (const z of [-1.42, 1.42])
      d = Math.max(
        d,
        fit(x, 0, z, 0.037, side, Math.sin(angle), Math.cos(angle), tx * 0.944, ty * 0.928),
      );
  return d;
}
export const viewSide = (yaw: number) => (Math.sin(yaw) > 0.35 ? -1 : 1);
export function fullTable(aspect: number, side: number) {
  return lens(side, 0, 0, fullDistance(aspect, side), angle, slope(aspect));
}

/** Causal camera track. At sample i only use positions through i and events
 * already reached. No shot choice, call, score, forecast or final state. The
 * same samples give the same camera at any render rate and on replay seeks. */
export function createTrack(p: Playback, geometry: Geometry, yaw: number, aspect: number) {
  const { frames, ids, events, duration } = p,
    stride = 7 * ids.length;
  const count = frames.length / stride,
    dt = duration / Math.max(1, count - 1);
  const path = new Float32Array(count * fields);
  const side = viewSide(yaw),
    tan = slope(aspect),
    wide = fullDistance(aspect, side);
  const tx = tan * aspect * 0.847,
    ty = tan * 0.79;
  // Retain a brief memory of every collision. Don't forget a just-potted ball
  // on the very frame when the physics sampler removes it from the cloth.
  const subject = ids.map((id, j) => ({
    id,
    x: frames[j * 7],
    y: frames[j * 7 + 2] - R,
    z: -frames[j * 7 + 1],
    until: -1,
    gone: false,
  }));
  const lookup = new Map(subject.map((o) => [o.id, o]));
  // Shot focus state: after the cue-ball contact, favor that object ball for a
  // short, hysteretic hold instead of letting the white ball pull the frame back.
  let focusId = -1,
    focusUntil = -Infinity,
    contactAt = -Infinity,
    settleAt = -Infinity,
    pocketFocus = false;
  const breakShot = events.filter((e) => e.kind === 'hit').length > 3 && duration > 4.2;
  let x = 0,
    z = 0,
    d = wide,
    pitch = angle,
    evt = 0,
    hold = 0.235,
    focus = 0,
    quiet = 0,
    flight = 0;
  // Filter the requested velocity, not the displayed samples. A rail, pocket
  // or expiring subject used to reverse a full-speed pan within a single tick.
  let vx = 0,
    vz = 0,
    vd = 0,
    vp = 0;
  const pan = 1 - Math.exp(-dt * 5.4),
    dolly = 1 - Math.exp(-dt * 3.7),
    ease = 1 - Math.exp(-dt * 12);
  let computed = -1;
  function advance(i: number) {
    const now = i * dt;
    while (evt < events.length && events[evt].t <= now) {
      const e = events[evt++];
      if (e.kind === 'hit') {
        lookup.get(e.a)!.until = now + 0.43;
        lookup.get(e.b)!.until = now + 0.43;
        if (!breakShot && (e.a === 0 || e.b === 0) && focusId < 0) {
          focusId = e.a === 0 ? e.b : e.a;
          contactAt = now;
          focusUntil = now + 0.72;
          pocketFocus = false;
        }
      } else {
        const obj = lookup.get(e.ball)!;
        if (e.kind === 'rail') {
          obj.until = now + 0.34;
          focus = now + 0.23;
        } else {
          obj.gone = true;
          obj.until = now + 0.46;
          if (e.kind === 'down') {
            const mouth = geometry.pockets[OB_POCKETS.indexOf(e.pocket)].center;
            obj.x = mouth.x;
            obj.z = -mouth.y;
            obj.y = -0.017;
            focus = now + 0.44;
          }
        }
      }
    }
    let minX = Infinity,
      minZ = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity,
      active = 0,
      fastest = 0;
    for (let j = 0; j < subject.length; j++) {
      const o = subject[j];
      if (!o.gone) {
        const a = stride * i + j * 7;
        const dx = frames[a] - o.x,
          dz = -frames[a + 1] - o.z,
          dy = frames[a + 2] - R - o.y;
        o.x = frames[a];
        o.y = frames[a + 2] - R;
        o.z = -frames[a + 1];
        const speed2 = (dx * dx + dy * dy + dz * dz) / Math.max(dt * dt, 1e-12);
        if (speed2 > 1e-8) {
          o.until = now + 0.34;
          active++;
          fastest = Math.max(fastest, speed2);
          // A hard cushion rebound can lift a ball right over the wood. Reserve
          // extra room as soon as it climbs, never from a future off-table event.
          if (o.y > 0.042 && speed2 > 3.5) flight = now + 0.34;
        }
      }
      if (o.until < now && (o.id || o.gone)) continue;
      minX = Math.min(minX, o.x);
      maxX = Math.max(maxX, o.x);
      minZ = Math.min(minZ, o.z);
      maxZ = Math.max(maxZ, o.z);
    }
    if (active >= 4 || fastest > 8.41) hold = now + 0.35;
    if (active === 0 && fastest < 1e-8 && now - quiet > 0.16) settleAt = settleAt < 0 ? now : settleAt;
    else settleAt = -Infinity;
    if (active || focus > now) quiet = now;
    const settleMix = settleAt > -Infinity ? 1 - smooth((now - settleAt) / 0.84) : 1;
    const strength =
      minX <= maxX ? settleMix * smooth((now - hold) / 0.48) * (1 - smooth((now - quiet - 0.25) / 0.87)) : 0;
    const centreX = (maxX + minX) * 0.5,
      centreZ = (maxZ + minZ) * 0.5,
      focused = !breakShot && focusId >= 0 && focusUntil >= now,
      subjectFocus = focused ? lookup.get(focusId) : undefined,
      contactMix = focused ? smooth((now - contactAt) / 0.58) : 0,
      focusMix = pocketFocus ? 1 : contactMix,
      targetX = strength
        ? strength * (focused && subjectFocus ? centreX * (1 - focusMix) + subjectFocus.x * focusMix : centreX)
        : 0,
      targetZ = strength
        ? strength * (focused && subjectFocus ? centreZ * (1 - focusMix) + subjectFocus.z * focusMix : centreZ)
        : 0;
    const dx = targetX - x,
      dz = targetZ - z;
    const move = Math.min(pan, (dt * 1.22) / Math.max(0.0001, Math.sqrt(dx * dx + dz * dz)));
    vx += ease * (move * dx - vx);
    vz += ease * (move * dz - vz);
    x += vx;
    z += vz;
    const close = strength * clamp(1 - 0.32 * fastest, 0, 1);
    // Lift, rather than lower, as the action reaches the near cushion. Otherwise
    // a rolling white can hide below the wood despite being inside the frustum.
    const nearRail = clamp((side * x - 0.26) * 3.1, 0, 1);
    vp += ease * (dolly * (angle + (0.19 * nearRail - 0.083) * close - pitch) - vp);
    pitch += vp;
    const sin = Math.sin(pitch),
      cos = Math.cos(pitch);
    // The preferred frame has room for nearby cushions. Only the tighter
    // physical visibility guard may override the dolly speed limiter; otherwise
    // a pocket transition could cause a one-frame jump even in a full break.
    let limit = 0,
      guard = 0;
    for (const o of subject) {
      if (o.until < now && (o.id || o.gone)) continue;
      limit = Math.max(limit, fit(o.x - x, o.y, o.z - z, 0.096, side, sin, cos, tx, ty));
      guard = Math.max(
        guard,
        fit(
          o.x - x,
          o.y,
          o.z - z,
          o.gone ? 0.072 : 0.041,
          side,
          sin,
          cos,
          tan * aspect * 0.93,
          tan * 0.917,
        ),
      );
    }
    const reach = Math.max(limit + 0.15, 1.63 - 0.53 * close + 0.22 * Math.min(2, Math.sqrt(fastest)));
    const desired = wide + strength * (reach - wide) + (flight > now ? 0.77 : 0);
    vd += ease * (clamp((desired - d) * dolly, -dt * 1.62, dt * 2.4) - vd);
    if (d + vd < guard) vd = guard - d;
    d += vd;
    const k = i * fields;
    path[k] = x;
    path[k + 1] = z;
    path[k + 2] = d;
    path[k + 3] = pitch;
  }
  function sample(t: number) {
    const raw = clamp(t / Math.max(1e-9, dt), 0, count - 1),
      lo = Math.floor(raw),
      hi = Math.min(count - 1, lo + 1),
      w = raw - lo;
    // Cache only as far as the displayed frame; initialisation is O(ball count).
    while (computed < hi) advance(++computed);
    const field = (f: number) => path[fields * lo + f] * (1 - w) + path[fields * hi + f] * w;
    return lens(side, field(0), field(1), field(2), field(3), tan);
  }
  return { sample, side, aspect };
}

export function director(geometry: Geometry) {
  let current: Playback | null = null,
    track: ReturnType<typeof createTrack> | null = null,
    lastSide = 1;
  return function shotView(
    record: Playback | undefined,
    t: number,
    yaw: number,
    aspect: number,
    follow: boolean,
  ) {
    if ((record ?? null) !== current || (track && track.aspect !== aspect)) {
      current = record ?? null;
      if (record) lastSide = viewSide(yaw);
      track = record && !record.lag ? createTrack(record, geometry, yaw, aspect) : null;
    }
    return track && follow ? track.sample(t) : fullTable(aspect, lastSide);
  };
}
