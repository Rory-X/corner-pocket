import { motion } from './motion.ts';
import type { Duel, Player, Turn, Result } from './duel.ts';

// Dialogue is flavour, not commentary on a trial. Only the controller can
// trigger a line, after the complete shot has been adjudicated.
export const script = {
  gift: ['谢啦，这份大礼我收下了。', 'tease'],
  kind: ['老兄，你太客气了。', 'tease'],
  turn: ['终于轮到我了！', 'tease'],
  coffee: ['要不先去喝杯咖啡？', 'tease'],
  streak: ['这下手感来了！', 'nod'],
  touch: ['手感不错。', 'nod'],
  clean: ['这杆真干净。', 'nod'],
  close: ['就差一点。', 'shake'],
  miss: ['哎，我的错。', 'shake'],
  beat: ['你赢了，打得漂亮。', 'nod'],
  next: ['再来一局？', 'tease'],
  lucky: ['这杆有点运气。', 'nod'],
  rack: ['摆球，再来！', 'nod'],
  brush: ['我才刚热身呢。', 'tease'],
  sharp: ['有两下子。', 'nod'],
  escape: ['这都能解出来？', 'nod'],
} as const;
export type Line = keyof typeof script;
export type Gesture = (typeof script)[Line][1];
export type Reaction = { line: Line; time: number };
export type Finished = {
  winner: Player | null;
  turn: Player;
  pending: boolean;
  hand: boolean;
  assigned: boolean;
  shots: number;
};
export function chooseLine(
  before: Turn,
  after: Finished,
  out: Result,
  run: number,
  last: number,
): Line | null {
  const hash = (n: number) => (Math.imul(n ^ 0x45d9f3b, 0x9e3779b1) >>> 0) / 0x100000000;
  const value = hash(before.seed);
  if (after.winner) return after.winner === 'player' ? 'beat' : value < 0.53 ? 'next' : 'rack';
  if (
    before.breaking ||
    before.called ||
    after.pending ||
    after.assigned ||
    after.shots - last < 5 ||
    value > 0.46
  )
    return null;
  const player = before.player === 'player';
  const choice = (a: Line, b: Line) => (hash(before.seed ^ 0x73ba014d) < 0.5 ? a : b);
  if (after.hand) return player ? choice('gift', 'kind') : 'miss';
  const scored = out.events.filter((e) => e.kind === 'down' && e.ball).length;
  const first = out.events.findIndex((e) => e.kind === 'hit' && (!e.a || !e.b));
  const kicked = first > 0 && out.events.slice(0, first).some((e) => e.kind === 'rail' && !e.ball);
  if (player && kicked) return 'escape';
  if (player && scored && after.turn === 'player') return run <= -2 ? choice('clean', 'sharp') : 'touch';
  if (player && after.turn === 'npc') {
    if (run <= -2) return 'turn';
    if (first >= 0 && out.events.some((e) => e.kind === 'rail' && e.rail.startsWith('a') && e.ball))
      return 'close';
  }
  if (!player && scored && after.turn === 'npc') {
    if (run >= 2) return choice('streak', 'coffee');
    if (kicked || scored >= 2) return 'lucky';
  }
  if (!player && !scored && after.shots < 6) return 'brush';
  return null;
}
export function afterShot(before: Turn, game: Duel, record: Result, run: number, last: number) {
  return chooseLine(
    before,
    {
      turn: game.turn,
      winner: game.winner,
      shots: game.shots,
      pending: !!game.pending,
      assigned: before.group === null && game.group !== null,
      hand: !!game.hand,
    },
    record,
    run,
    last,
  );
}
export function gesture(reaction: Reaction) {
  const { time, line } = reaction,
    type = script[line][1];
  const t = time / 1.67;
  const accent = motion('signal', t),
    tilt = motion('nod', t);
  const quick = line === 'escape' || line === 'sharp' || line === 'touch';
  const confident = line === 'rack' || line === 'coffee' || line === 'streak';
  return {
    lift:
      accent *
      (type === 'tease' ? 0.83 : confident ? 0.56 : quick ? 0.39 : type === 'nod' ? 0.21 : 0.087),
    tilt:
      type === 'nod'
        ? tilt * (quick ? 0.093 : 0.133)
        : type === 'tease'
          ? 0.132 * accent + 0.038 * tilt
          : -0.128 * accent,
    turn:
      type === 'shake'
        ? motion('doubt', t) * 0.174
        : accent * (type === 'tease' ? -0.16 : quick ? 0.103 : 0.064),
  };
}
