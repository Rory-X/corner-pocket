import { POCKET_NAMES } from './constants.ts';
import type { Evidence, Group } from './contract.ts';
import type { Choice, Duel, Player } from './duel.ts';
import type { decide } from './rules.ts';

// The live banner has one event and one instruction. Replays show the event only.
export type Broadcast = {
  tone: 'good' | 'turn' | 'foul' | 'choice' | 'win' | 'info';
  balls: number[];
  event: string;
  next?: string;
  groups?: string;
};
export type Report = { text: string; result: Broadcast; icons?: number[] };
type Decision = Exclude<ReturnType<typeof decide>, { action: 'wait' | 'must-call' }>;
type Reason = Extract<Decision, { reason: string }>['reason'];
export const reason: Record<Reason, string> = {
  scratch: '母球落袋或离台',
  'off-table': '目标球离台',
  'behind-line': '母球未先越过开球线',
  'double-hit': '连击犯规',
  push: '推杆犯规',
  miss: '未碰到目标球',
  'wrong-first': '首碰错误',
  'no-rail': '碰球后未进袋也未碰库',
  'early-eight': '提前打进黑八',
  'eight-off': '黑八离台',
  'wrong-pocket': '黑八进错球袋',
};
export const playerName = (p: Player) => (p === 'player' ? '您' : '马克');
export const groupLine = (group: Group, you = '您') =>
  group === 'solid' ? `${you}打全色，马克打花色` : `${you}打花色，马克打全色`;
const ballName = (id: number) => (id === 0 ? '母球' : id === 8 ? '黑八' : `${id} 号球`);

// Keep the ordered numbers with the evidence; never infer them from localized text.
export function shotFacts(events: readonly Evidence[]) {
  const hits = new Set<number>(),
    dropped: number[] = [],
    off: number[] = [],
    details: string[] = [];
  let first: number | undefined,
    cue = '',
    rails = 0;
  for (const e of events) {
    if (e.kind === 'hit') {
      if (e.a && e.b) continue;
      first ??= e.batch;
      if (e.batch === first) hits.add(e.a || e.b);
    } else if (e.kind === 'rail') rails++;
    else {
      const down = e.kind === 'down';
      if (e.ball) (down ? dropped : off).push(e.ball);
      else cue = down ? '母球落袋' : '母球离台';
      details.push(`${ballName(e.ball)}${down ? '进' + POCKET_NAMES[e.pocket] : '离台'}`);
    }
  }
  const contact = hits.size ? `首碰 ${[...hits].join('、')} 号球` : '未碰到目标球';
  if (rails) details.push(`碰库 ${rails} 次`);
  return { hits: [...hits], contact, dropped, off, cue, details };
}
type Facts = ReturnType<typeof shotFacts>;
export function reportIcons(facts: Facts, result: Broadcast) {
  const ids = [...new Set([...result.balls, ...facts.dropped, ...facts.off])];
  return ids.length ? ids : facts.hits;
}
const pocketed = (balls: number[]) => (balls.length > 1 ? `${balls.length} 球入袋` : '入袋');

export function practiceBroadcast(facts: Facts, cleared: boolean): Broadcast {
  const { dropped, cue, off } = facts;
  const next = cleared ? '按 R 重新摆球' : '您继续击球';
  if (cue)
    return { tone: 'info', balls: [0], event: `${cue}，已复位`, next: cleared ? next : undefined };
  if (off.length) return { tone: 'info', balls: off, event: '目标球离台', next };
  if (cleared) return { tone: 'good', balls: dropped, event: '已清台', next };
  return {
    tone: dropped.length ? 'good' : 'info',
    balls: dropped,
    event: dropped.length ? pocketed(dropped) : '未进球',
    next,
  };
}

type Table = Pick<Duel, 'turn' | 'hand' | 'winner' | 'pending' | 'breaking' | 'stall' | 'playerGroup'>;
export function nextAction(g: Table, again = false) {
  const who = playerName(g.turn);
  if (g.stall.offer) return '马克提议重摆';
  if (g.pending) {
    const group = g.pending.options.includes('solid');
    if (g.turn === 'npc') return group ? '马克选组' : '由马克选择';
    return group ? '请选择球组' : '请选择处理方式';
  }
  if (g.breaking) return `由${who}开球`;
  if (g.hand) return `${who}获${g.hand === 'head' ? '开球区' : ''}自由球`;
  return again ? `${who}继续击球` : `轮到${who}击球`;
}
export function choiceBroadcast(g: Table, choice: Choice): Broadcast {
  const next = nextAction(g, true);
  switch (choice) {
    case 'solid':
    case 'stripe':
      return { tone: 'good', balls: [], event: groupLine(g.playerGroup!), next };
    case 'shooter-break':
    case 'opponent-break':
      return { tone: 'info', balls: [], event: '重新摆球', next };
    case 'spot-continue':
    case 'spot-head-hand':
      return { tone: 'info', balls: [8], event: '黑八复位', next };
    case 'accept':
      return {
        tone: 'turn',
        balls: [],
        event: `${playerName(g.turn)}接手台面`,
        next: g.pending ? next : undefined,
      };
    case 'head-hand':
      return { tone: 'turn', balls: [0], event: next };
  }
}

function foulEvent(cause: Reason, facts: Facts) {
  if (cause === 'scratch') return { balls: [0], event: facts.cue || reason.scratch };
  if (cause === 'wrong-first') return { balls: facts.hits, event: '首碰犯规' };
  if (cause === 'off-table') return { balls: facts.off, event: reason[cause] };
  return { balls: [], event: reason[cause] };
}

// Consume the referee's settled decision and the *resulting* table. In particular
// a scratch overrides a pot, and the shooter isn't necessarily the winner.
export function shortBroadcast(g: Table, decision: Decision, facts: Facts, safety: boolean): Broadcast {
  const { dropped, cue } = facts;
  if (g.breaking) return { tone: 'info', balls: [], event: '僵局重摆', next: nextAction(g) };
  const next = nextAction(g, decision.action === 'continue');
  const event = dropped.length ? pocketed(dropped) : safety ? '防守完成' : '未进球';
  switch (decision.action) {
    case 'win':
    case 'loss': {
      let why = '黑八入袋';
      if (decision.action === 'loss') {
        const cause = decision.reason;
        why = ['eight-off', 'early-eight', 'wrong-pocket'].includes(cause)
          ? reason[cause]
          : `黑八入袋，${foulEvent(cause, facts).event}`;
      }
      return {
        tone: decision.action === 'win' ? 'win' : 'foul',
        balls: cue ? [8, 0] : [8],
        event: why,
        next: `${playerName(g.winner!)}赢得本局`,
      };
    }
    case 'break-eight':
      return { tone: 'choice', balls: [8], event: '开球进黑八', next };
    case 'break-eight-foul':
      return {
        tone: 'foul',
        balls: cue ? [8, 0] : [8],
        event: `开球进黑八，${foulEvent(decision.reason, facts).event}`,
        next,
      };
    case 'weak-break':
      return { tone: 'choice', balls: [], event: '开球未进，碰库球不足四颗', next };
    case 'choose-group':
      return { tone: 'choice', balls: dropped, event: '两组同时入袋', next };
    case 'hand':
    case 'break-foul':
      return { tone: 'foul', ...foulEvent(decision.reason, facts), next };
    case 'continue': {
      const result: Broadcast = { tone: 'good', balls: dropped, event, next };
      if ('assign' in decision && decision.assign) result.groups = groupLine(g.playerGroup!);
      return result;
    }
    case 'pass':
      return { tone: 'turn', balls: dropped, event, next };
  }
}
