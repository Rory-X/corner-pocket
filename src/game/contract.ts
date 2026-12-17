// Shared contract used by the client, simulations and reference tests. Positions are in metres, times in seconds.
export const table = {
  length: 2.54,
  width: 1.27,
  radius: 0.028575,
  mass: 0.165,
  cornerMouth: 0.1143,
  sideMouth: 0.127,
  noseHeightRatio: 0.635,
} as const;
export const pockets = ['HL', 'HR', 'ML', 'MR', 'FL', 'FR'] as const;
export type Pocket = (typeof pockets)[number];
export type Group = 'solid' | 'stripe';
export type Aim = Readonly<{ yaw: number; tipRight: number; tipUp: number }>;
export type Intent = Aim &
  Readonly<{
    rack: string;
    revision: number;
    shot: number;
    shooter: 'player' | 'npc';
    power: number;
    calledPocket?: Pocket;
    safety: boolean;
  }>;

// Normalized evidence. Same batch = genuinely simultaneous, not merely the same frame/tick.
export type Evidence = { batch: number } & (
  | { kind: 'hit'; a: number; b: number }
  | { kind: 'rail'; ball: number; rail: string }
  | { kind: 'down'; ball: number; pocket: Pocket }
  | { kind: 'off'; ball: number }
);
export type Before = Readonly<{
  breaking: boolean;
  group: Group | null;
  objects: readonly number[];
  calledPocket?: Pocket;
  safety?: boolean;
}>;
export type Trace = Readonly<{
  settled: boolean;
  events: readonly Evidence[];
  // Extra facts from the placement / physical legality checks, not chosen by the UI.
  infringement?: 'behind-line' | 'double-hit' | 'push';
}>;

// Proposed calibration for the experiments only. Not measured equipment data.
export const cloth = { g: 9.81, slide: 0.2, roll: 0.012, restitution: 0.93 } as const;
export const charge = { rampMs: 1450, periodMs: 960, min: 0.04, edge: 0.925 } as const;
/** Shared phase for animation, indicator and release; no time integration per frame. */
export function powerAt(heldMs: number) {
  if (!Number.isFinite(heldMs) || heldMs < 0) throw new RangeError('invalid hold');
  const { rampMs, periodMs, min, edge } = charge;
  if (heldMs < rampMs) {
    const q = heldMs / rampMs;
    return min + (edge - min) * q * q * (3 - 2 * q);
  }
  const phase = ((heldMs - rampMs) % periodMs) / periodMs;
  return edge + ((1 - edge) * (1 - Math.cos(phase * 2 * Math.PI))) / 2;
}

// A hold belongs to one pointer and one live input session. The caller clears it on blur.
export type Hold = Readonly<{ start: number; pointer: number; aim: Aim }>;
function begin(aim: Aim, start: number, pointer: number): Hold {
  if (
    ![start, aim.yaw, aim.tipRight, aim.tipUp].every(Number.isFinite) ||
    Math.hypot(aim.tipRight, aim.tipUp) > 0.5
  )
    throw new RangeError('invalid aim');
  return { aim: { ...aim }, start, pointer };
}
function finish(hold: Hold | null, end: number, pointer: number) {
  if (!hold || pointer !== hold.pointer || end < hold.start) return null;
  return { ...hold.aim, power: powerAt(end - hold.start) };
}

// Mount only while aiming. Cancel on exit, RMB, pointercancel, blur or lock loss.
export function createStroke() {
  let hold: Hold | null = null;
  return {
    press(aim: Aim, start: number, pointer: number) {
      if (hold) return false;
      hold = begin(aim, start, pointer);
      return true;
    },
    release(end: number, pointer: number) {
      if (!hold || hold.pointer !== pointer) return null;
      const active = hold;
      hold = null;
      return finish(active, end, pointer);
    },
    cancel() {
      hold = null;
    },
    canPeek() {
      return hold === null;
    },
  };
}
