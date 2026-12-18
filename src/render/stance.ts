import { railPhase } from './handPose.ts';
import type { RimProbe } from '../game/rim.ts';
import { R } from '../game/constants.ts';
import { table } from '../game/contract.ts';
import type { Point, Ball, Aim } from '../game/types.ts';

// Distance towards the butt of the cue, measured along the shaft's horizontal
// projection. Offset rays account for the torso and left shoulder at a corner.
function behind(white: Point, yaw: number, dx: number, width: number, length: number) {
  const sx = Math.sin(yaw),
    sy = Math.cos(yaw);
  const x = white.x + dx * sy,
    y = white.y - dx * sx;
  return Math.min(
    (width + Math.sign(sx) * x) / Math.max(1e-6, Math.abs(sx)),
    (length + Math.sign(sy) * y) / Math.max(1e-6, Math.abs(sy)),
  );
}
export function stanceDepth(white: Point, yaw: number) {
  const exit = (dx: number) => behind(white, yaw, dx, 0.771, 1.405);
  return Math.max(exit(0), exit(-0.27), exit(-0.45) + 0.112);
}

function clearance(
  white: Ball,
  balls: readonly Ball[],
  yaw: number,
  tipX: number,
  z: number,
  rest: boolean,
) {
  const sx = Math.sin(yaw),
    sy = Math.cos(yaw);
  let free = Infinity;
  for (const ball of balls) {
    if (ball.id === white.id) continue;
    const dx = ball.x - white.x,
      dy = ball.y - white.y;
    const localX = dx * sy - dy * sx - tipX,
      localZ = -dx * sx - dy * sy - z;
    // The brass foot spans 84 mm, while the palm sits left of the shaft.
    const x = Math.max(0, Math.abs(localX + (rest ? 0 : 0.058)) - (rest ? 0.048 : 0.095));
    const y = Math.max(0, Math.abs(localZ) - (rest ? 0.008 : 0.117));
    free = Math.min(free, Math.hypot(x, y) - R - 0.006);
  }
  return free;
}

// Only the support moves along the shaft. No target, direction, elevation or
// physical stroke is adjusted to make the animation easier.
export function bridgeReach(
  white: Ball,
  balls: readonly Ball[],
  yaw: number,
  tipX: number,
  tipZ: number,
  cosElevation: number,
  preferred: number,
  rest: boolean,
) {
  let best = preferred,
    mostClear = -Infinity;
  for (const delta of [
    0, 0.035, -0.035, 0.07, -0.07, 0.105, -0.105, 0.14, -0.14, 0.175, -0.175, 0.21, -0.21, 0.245,
  ]) {
    const d = preferred + delta;
    if (d < 0.196 || d > 0.48) continue;
    const free = clearance(white, balls, yaw, tipX, tipZ + d * cosElevation, rest);
    if (free >= 0) return d;
    if (free > mostClear) {
      best = d;
      mostClear = free;
    }
  }
  return best;
}

const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max));
export function cueContact({ tipRight: a, tipUp: b }: Aim, elevation: number) {
  const d = R * Math.sqrt(Math.max(0, 1 - a * a - b * b));
  return {
    x: a * R,
    y: R + b * R * Math.cos(elevation) + d * Math.sin(elevation),
    z: d * Math.cos(elevation) - b * R * Math.sin(elevation),
  };
}

// Contact footprints of the three free fingers, in the shaft frame. Ignore
// the rounded ends of the wooden rails; a point above the liner is NOT a plant.
const pads = [
  [[-.06,-.066],[-.105,-.058],[-.133,-.032]],
  [[-.06,-.07],[-.105,-.058],[-.133,-.04]],
  [[-.087,-.083],[-.125,-.069],[-.146,-.034]],
  [[-.079,-.038],[-.114,-.039],[-.127,-.014]],
  [[-.082,.022],[-.112,.017],[-.131,.019]],
] as const;
export function railPad(i:number, phase:number,axis:0|1) {
  const f=phase%1;
  return pads[Math.floor(phase)][i][axis]*(1-f)+pads[Math.ceil(phase)][i][axis]*f;
}
export function woodMargin(x: number,y: number) {
  x = Math.abs(x); y = Math.abs(y);
  return Math.max(Math.min(.044-Math.abs(y-1.361), .607-x),
    Math.min(.044-Math.abs(x-.727), .584-Math.abs(y-.654)));
}
function railSeat(white: Point, yaw:number, x:number, preferred:number, rim:number, tipY:number, tipZ:number, slope:number) {
  const sx=Math.sin(yaw),sy=Math.cos(yaw);
  let sum=0,weight=0;
  // A continuous, weighted search rather than snapping from one free spot
  // to another at a pocket jaw. Prefer two planted pads to an ideal reach.
  for(let i=-23;i<=23;i++){
    const z=preferred+i*.004;
    const gap=tipY+(z-tipZ)*slope-.0468;
    let score=-(i*i)/105 - Math.max(0,.008-gap)*650 - Math.max(0,z-rim-.022)*210;
    const phase = railPhase(gap);
    for(let j=0;j<3;j++){
      const dx=railPad(j,phase,0), dz=railPad(j,phase,1);
      const a=white.x+(x+dx)*sy-(z+dz)*sx, b=white.y-(x+dx)*sx-(z+dz)*sy;
      score+=3.5*clamp((woodMargin(a,b)+.008)/.022,0,1);
    }
    const w=Math.exp(score);
    sum+=w*z;weight+=w;
  }
  return weight>0 ? sum/weight : preferred;
}

export function planSupport(
  white: Ball,
  balls: readonly Ball[],
  aim: Aim,
  elevation: number,
  npc: boolean,
  probe?: RimProbe,
) {
  // The player can move faster than a preview round trip. Apply the very same
  // minimum lift while waiting for the kernel to check the other obstacles.
  const mouth = probe?.(white, aim);
  elevation = Math.max(elevation, Math.min(Math.PI / 3, mouth?.elevation ?? 0));
  const { yaw } = aim,
    tip = cueContact(aim, elevation);
  const c = Math.cos(elevation),
    s = Math.sin(elevation);
  const edge = stanceDepth(white, yaw);
  const nose = behind(white, yaw, tip.x, table.width / 2, table.length / 2);
  const long = edge > 1.25;
  // A draw shot needs a lower bridge. Slide back a little on the cloth
  // rather than burying the index finger in the felt or bending the cue.
  const natural = npc ? clamp(edge - 0.78, 0.219, 0.43) : 0.206;
  const prefer = Math.max(natural, clamp((0.032 - tip.y) / Math.max(0.001, s), 0, 0.42));
  const find = (rest: boolean) =>
    bridgeReach(white, balls, yaw, tip.x, tip.z, c, rest ? 0.242 : prefer, rest);
  let reach = find(long);
  // Move the bridge onto the flat part of the rail instead of suspending it in
  // space behind the wooden rim. A close rail also shortens the visible pullback.
  const pocket = !!mouth?.bridgeZ && tip.z + reach * c > nose - 0.094;
  const rail = pocket || (nose < 0.374 && tip.z + reach * c > nose - 0.13);
  let rest = long && !rail;
  if (rail) {
    const rim = behind(white, yaw, tip.x, 0.771, 1.405);
    // Bridge across the leather, not into the hole. Leave space in front of
    // the hand for the fingers as well as the ball, even on a short rail shot.
    const preferred = clamp(Math.max(nose + 0.119, (mouth?.bridgeZ ?? 0) - .034), 0.145, rim - 0.009);
    const z = clamp(railSeat(white,yaw,tip.x,preferred,rim,tip.y,tip.z,s/c), .104, rim + (pocket ? .018 : -.007));
    // At a steep elevation the shaft reaches hand height before the centre
    // of the wood. Slide toward the cushion nose rather than float in the air.
    const maxArch = clamp(.063 + (elevation-.57)*.061 + .186*Math.max(0,nose-.045),.063,.083);
    const highLimit = (.0468 + maxArch - tip.y) / Math.max(1e-6,s);
    reach = clamp(Math.min((z - tip.z) / c, highLimit), 0.068, 0.46);
  } else if (
    !rest &&
    (clearance(white, balls, yaw, tip.x, tip.z + reach * c, false) < 0 || tip.y + reach * s > 0.095)
  ) {
    // A compact brass spider can straddle a tight cluster or a high shaft.
    rest = true;
    reach = find(true);
  }
  const base = rail ? 0.0468 : 0;
  const height = tip.y + reach * s;
  const z = tip.z + reach * c;
  const gap = height - base;
  // The index closes over the cue, thumb alongside. Only rotate the whole
  // hand once the highest key is exhausted, about the forward pads.
  const tucked = rail || gap < 0.0308;
  const nominal = tucked ? clamp(gap,.009,.083) : clamp(gap, 0.032, 0.056);
  const pad = tucked ? 0.087 : 0.106;
  const tilt = Math.asin(clamp(gap / Math.hypot(nominal, pad), 0, 1)) - Math.atan2(nominal, pad);
  const blocked = rail ? -clearance(white, balls, yaw, tip.x, z, false) : 0;
  const floor = base + clamp(2 * blocked, 0, 2 * R - base);
  const supportY = floor + Math.max(nominal, gap);
  const scale = clamp(nominal / 0.04, 0.57, 1.22);
  const closeUp =
    rest ||
    tucked ||
    elevation > 0.123 ||
    gap > 0.056 ||
    reach < natural - 0.01 ||
    reach > natural + 0.105;
  return {
    tip,
    edge,
    reach,
    rest,
    rail,
    pocket,
    closeUp,
    base,
    nominal,
    tucked,
    tilt: Math.max(0, tilt),
    scale,
    height,
    z,
    supportY,
    elevation,
  };
}
