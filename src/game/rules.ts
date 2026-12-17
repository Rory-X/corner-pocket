// One-shot reference for Corner Pocket (confirmed CP-05, CP-08 through CP-10). No rendering or live state.
import { pockets, type Before, type Trace, type Group } from './contract.ts';

export function groupOf(n: number): Group | null {
  if (n >= 1 && n <= 7) return 'solid';
  if (n >= 9 && n <= 15) return 'stripe';
  return null;
}

export function decide(pre: Before, trace: Trace) {
  const present = new Set(pre.objects);
  if (
    !present.has(8) ||
    present.size !== pre.objects.length ||
    pre.objects.some((n) => !Number.isInteger(n) || n < 1 || n > 15) ||
    (pre.breaking && (pre.group !== null || present.size !== 15))
  ) {
    throw new Error('invalid pre-shot object set');
  }
  // Exceptional open table: do not strand the next shooter if a group has disappeared.
  if (
    pre.group === null &&
    (['solid', 'stripe'] as const).some((g) => !pre.objects.some((n) => groupOf(n) === g))
  )
    return { action: 'choose-group' } as const;
  const onEight = pre.group !== null && !pre.objects.some((n) => groupOf(n) === pre.group);
  if (onEight && !pre.calledPocket) return { action: 'must-call' } as const;
  if (pre.calledPocket && (!onEight || !pockets.includes(pre.calledPocket))) throw new Error('bad call');
  if (pre.safety && (pre.breaking || onEight || !pre.group)) throw new Error('bad safety');
  if (!trace.settled) return { action: 'wait' } as const;

  // The solver strips persistent touching-rail contacts before emitting a new rail entry.
  const first = new Set<number>();
  const railObjects = new Set<number>();
  const pocketGroups = new Set<Group>();
  const out = new Set<number>();
  const dropped = new Set<number>();
  let firstBatch = Infinity,
    lastRail = -1,
    lastBatch = -1;
  let eightPocket: (typeof pockets)[number] | undefined;
  const checkBall = (n: number) => {
    if ((n !== 0 && !present.has(n)) || out.has(n) || dropped.has(n))
      throw new Error('invalid ball event');
  };
  for (const e of trace.events) {
    if (!Number.isSafeInteger(e.batch) || e.batch < 0 || e.batch < lastBatch)
      throw new Error('out-of-order evidence');
    lastBatch = e.batch;
    if (e.kind === 'hit') {
      checkBall(e.a);
      checkBall(e.b);
      if (e.a === e.b) throw new Error('self-collision');
      if ((e.a === 0 || e.b === 0) && e.batch <= firstBatch) {
        firstBatch = e.batch;
        first.add(e.a === 0 ? e.b : e.a);
      }
      continue;
    }
    checkBall(e.ball);
    if (e.kind === 'rail') {
      lastRail = e.batch;
      if (e.ball !== 0) railObjects.add(e.ball);
    } else if (e.kind === 'off') {
      out.add(e.ball);
    } else {
      if (!pockets.includes(e.pocket)) throw new Error('invalid pocket');
      dropped.add(e.ball);
      if (e.ball === 8) eightPocket = e.pocket;
      const g = groupOf(e.ball);
      if (g) pocketGroups.add(g);
    }
  }
  if (
    !first.size &&
    (railObjects.size || out.size > Number(out.has(0)) || dropped.size > Number(dropped.has(0)))
  )
    throw new Error('moving object without first contact');
  const scratch = dropped.has(0) || out.has(0);
  const commonFoul = scratch ? 'scratch' : out.size ? 'off-table' : trace.infringement;
  if (pre.breaking) {
    if (eightPocket)
      return commonFoul
        ? ({
            action: 'break-eight-foul',
            reason: commonFoul,
            choices: ['spot-head-hand', 'opponent-break'],
          } as const)
        : ({ action: 'break-eight', choices: ['spot-continue', 'shooter-break'] } as const);
    if (commonFoul)
      return {
        action: 'break-foul',
        reason: commonFoul,
        spotEight: out.has(8),
        choices: scratch ? (['head-hand'] as const) : (['accept', 'head-hand'] as const),
      } as const;
    if (pocketGroups.size) return { action: 'continue' } as const;
    if (railObjects.size < 4)
      return { action: 'weak-break', choices: ['accept', 'opponent-break', 'shooter-break'] } as const;
    return { action: 'pass' } as const;
  }

  const legalFirst = [...first].some((n) =>
    onEight ? n === 8 : pre.group ? groupOf(n) === pre.group : n !== 8,
  );
  const cause =
    commonFoul ??
    (!first.size
      ? 'miss'
      : !legalFirst
        ? 'wrong-first'
        : !dropped.size && lastRail < firstBatch
          ? 'no-rail'
          : null);
  // Test eligibility at the START of this shot. A later scratch can overturn an apparent win.
  if (out.has(8)) return { action: 'loss', reason: 'eight-off' } as const;
  if (eightPocket) {
    if (!onEight) return { action: 'loss', reason: 'early-eight' } as const;
    if (cause) return { action: 'loss', reason: cause } as const;
    if (eightPocket !== pre.calledPocket) return { action: 'loss', reason: 'wrong-pocket' } as const;
    return { action: 'win' } as const;
  }
  if (cause) return { action: 'hand', reason: cause } as const;
  if (pre.safety) return { action: 'pass' } as const;
  if (pre.group === null) {
    if (pocketGroups.size === 2) return { action: 'choose-group' } as const;
    if (pocketGroups.size === 1) return { action: 'continue', assign: [...pocketGroups][0] } as const;
    return { action: 'pass' } as const;
  }
  return { action: pocketGroups.has(pre.group) ? 'continue' : 'pass' } as const;
}
