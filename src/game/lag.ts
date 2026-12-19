import { table } from './contract.ts';
import type { Report } from './broadcast.ts';
import type { Player } from './duel.ts';
import type { Ball, Geometry, Playback, Shot } from './types.ts';

// Only used on the empty lag table. Slot 1 is Mark's unnumbered cue ball;
// no ball from this layout can enter a rack or be adjudicated as a solid.
export const lagLayout = (): Ball[] => [
  { id: 0, x: -0.305, y: -0.68 },
  { id: 1, x: 0.305, y: -0.68 },
];
export type LagMark = { mm: number | null; fault: string | null };
export type LagResult = { player: LagMark; npc: LagMark; winner: Player | null };
export type LagSession = {
  seed: number;
  attempt: number;
  mark: Shot;
  result: LagResult | null;
  reports: Report[];
};

// Choose once per lag, before the player's input. No ranking against the player's
// stroke or resampling after a cancelled hold. These are ordinary centre-ball shots.
export function startLag(seed: number, previous?: LagSession): LagSession {
  const attempt = (previous?.attempt ?? 0) + 1;
  let x = (seed + Math.imul(attempt, 0x9e3779b1)) >>> 0;
  const rand = () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0;
    return x / 4294967296;
  };
  const mark = {
    yaw: (rand() - 0.5) * 0.043,
    tipRight: 0,
    tipUp: 0,
    power: 0.37 + (rand() + rand() - 1) * 0.062,
  };
  return { seed, attempt, mark, result: null, reports: previous?.reports ?? [] };
}

// Identify the two short cushion faces from the kernel geometry, not segment IDs.
// A pocket jaw (including its circular arc) isn't a valid end-rail contact.
export function judgeLag(
  tableGeometry: Geometry,
  record: Pick<Playback, 'events' | 'final'>,
  crossed: [boolean, boolean],
): LagResult {
  const { events, final } = record;
  const end = table.length / 2;
  function score(id: 0 | 1): LagMark {
    const at = final.find((b) => b.id === id);
    const gap = at ? at.y + end - table.radius : null;
    const mm = gap === null ? null : Math.max(0, Math.round(gap * 1000));
    const fault = (why: string): LagMark => ({ mm, fault: why });
    if (crossed[id]) return fault('越过纵向中线');
    const rails = events.filter((e) => e.kind === 'rail' && e.ball === id);
    let far = 0;
    if (events.some((e) => e.kind === 'down' && e.ball === id)) return fault('落袋');
    if (!at || events.some((e) => e.kind === 'off' && e.ball === id)) return fault('离台');
    if (gap !== null && gap < -0.0001) return fault('停入角袋袋口');
    for (const e of rails) {
      if (e.kind !== 'rail') continue;
      const seg = e.rail.startsWith('s') ? tableGeometry.linear[Number(e.rail.slice(1))] : undefined;
      if (!seg || Math.abs(seg.p1.y - seg.p2.y) > 1e-7 || Math.abs(Math.abs(seg.p1.y) - end) > 1e-7)
        return fault('碰侧库或袋角');
      if (seg.p1.y > 0) far++;
    }
    if (!far) return fault('未碰远端底库');
    if (far > 1) return fault('多次碰远端底库');
    return { mm, fault: null };
  }
  const player = score(0),
    npc = score(1);
  let winner: Player | null = null;
  if (events.some((e) => e.kind === 'hit')) {
    // After interference don't charge the innocent player for induced contacts.
    // The caller records crossing only up to the first collision between them.
    if (crossed[0] !== crossed[1]) {
      winner = crossed[0] ? 'npc' : 'player';
      const safe = crossed[0] ? npc : player;
      safe.fault = null;
      safe.mm = null;
    } else {
      player.fault = npc.fault = '两球相撞，无法判定';
    }
  } else if (player.fault || npc.fault) {
    if (!player.fault) winner = 'player';
    if (!npc.fault) winner = 'npc';
  } else if (player.mm !== npc.mm) winner = player.mm! < npc.mm! ? 'player' : 'npc';
  return { player, npc, winner };
}
export function lagScore(m: LagMark) {
  return m.fault ?? (m.mm === null ? '受对方干扰' : `${(m.mm / 10).toFixed(1)} cm`);
}
export function lagTitle(r: LagResult) {
  if (r.winner) return `${r.winner === 'player' ? '你' : '马克'}赢得开球权`;
  return r.player.fault ? '双方比球无效' : '双方距离相同';
}
export function lagSummary(r: LagResult) {
  return `你（白球） ${lagScore(r.player)}　·　马克（黄球） ${lagScore(r.npc)}`;
}

// Mark's yellow cue is not the numbered 1 ball in a rack.
export function recordLag(lag: LagSession, score: LagResult) {
  lag.result = score;
  const result = { tone: 'info' as const, balls: [0, 16], event: lagTitle(score) };
  lag.reports.unshift({ text: `比球 ${lag.attempt}　${result.event}\n${lagSummary(score)}`, result });
  return result;
}
