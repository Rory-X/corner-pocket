import type { Broadcast } from './broadcast.ts';
import { Duel, type Choice, type Player } from './duel.ts';
import { clubRack } from './rack.ts';
import { startLag, recordLag, lagLayout, type LagSession } from './lag.ts';
import { afterShot } from './remarks.ts';
import type { Shot, Point, Pocket, Playback, Setup, Ball } from './types.ts';

const key = 'corner-pocket.table.v1';
const rules = 'club-8/1';
const maxSize = 768 * 1024,
  maxEntries = 2000,
  maxShots = 400;
export type Entry =
  | {
      op: 'strike';
      actor: Player;
      shot: Shot;
      place?: Point;
      called?: Pocket;
      safety?: boolean;
      stamp: string;
    }
  | { op: 'lag'; shot: Shot; stamp: string }
  | { op: 'continue' | 'concede' }
  | { op: 'place'; point: Point }
  | { op: 'call'; pocket: Pocket }
  | { op: 'undo'; what: 'place' | 'call' }
  | { op: 'defend'; on: boolean }
  | { op: 'spot'; id: number }
  | { op: 'choose'; choice: Choice }
  | { op: 'stall'; accept: boolean };
export type Journal = {
  version: 1 | 2;
  rules: string;
  kernel: string;
  seed: number;
  first: Player | null;
  past: { player: number; npc: number };
  entries: Entry[];
  // Older logs have no marker. Their completed commands must still be replayed
  // with the old geometry, including after new strokes are appended.
  rimFrom?: number;
};
export type Clip = {
  balls: Ball[];
  shot: Shot;
  actor: Player;
  stamp: string;
  title: string;
  mark?: Shot;
  breaking?: boolean;
  turns?: Float32Array;
  result?: Broadcast; // Derived at rest, never serialized into the journal.
};
// Preserve only final quaternion deltas for restoring the painted numbers. In
// storage these are reconstructed from the shot, never trusted as input.
export function lastTurns(p: Playback) {
  const q = new Float32Array(p.ids.length * 5),
    stride = p.ids.length * 7;
  const last = p.frames.length - stride;
  for (let j = 0; j < p.ids.length; j++) {
    const id = p.ids[j],
      drop = p.events.find((e) => (e.kind === 'down' || e.kind === 'off') && e.ball === id);
    const end = drop
      ? Math.max(0, Math.ceil((drop.t / p.duration) * (last / stride)) - 1) * stride
      : last;
    const k = end + j * 7;
    q[j * 5] = id;
    q.set(p.frames.subarray(k + 3, k + 7), j * 5 + 1);
  }
  return q;
}
export type ReplayEngine = {
  play: (balls: Ball[], shot: Shot) => Promise<Playback>;
  lag: (a: Shot, b: Shot) => Promise<Playback>;
};
export function blank(setup: Setup, seed: number, first?: Player): Journal {
  return {
    version: 2,
    rules,
    kernel: setup.version,
    seed,
    first: first ?? null,
    past: { player: 0, npc: 0 },
    entries: [],
    rimFrom: 0,
  };
}
// The engine geometry is stable. Version 1 used the fixed practice numbers,
// including when the player had only completed the lag before updating.
export function openRack(setup: Setup, book: Journal, first: Player) {
  const rack = book.version === 1 ? setup.rack : clubRack(setup.rack, book.seed);
  return new Duel(rack, first, book.seed);
}
// Consistency checks, not a signature or anti-cheat scheme. The file contains
// commands, never executable code, inferred fouls, UI text or trusted ball data.
function checksum(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
export function stamp(record: Playback) {
  return checksum(
    JSON.stringify([
      record.ids,
      record.crossedHead,
      record.events.map((e) => [
        e.batch,
        Math.round(e.t * 1e6),
        e.kind,
        e.kind === 'hit'
          ? [e.a, e.b]
          : [e.ball, e.kind === 'rail' ? e.rail : e.kind === 'down' ? e.pocket : null],
      ]),
      record.final.map((b) => [b.id, Math.round(b.x * 1e6), Math.round(b.y * 1e6)]),
      record.lag ?? null,
    ]),
  );
}
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('对局记录不完整或顺序有误');
}
function limit(log: Journal) {
  check(
    log.entries.length <= maxEntries &&
      log.entries.filter((e) => e.op === 'lag' || e.op === 'strike').length <= maxShots,
  );
}
export function pack(log: Journal) {
  limit(log);
  const raw = JSON.stringify(log);
  check(raw.length <= maxSize);
  return checksum(raw) + '\n' + raw;
}
export function unpack(data: string, setup: Setup): Journal {
  check(
    typeof data === 'string' &&
      data.length <= maxSize + 9 &&
      data[8] === '\n' &&
      checksum(data.slice(9)) === data.slice(0, 8),
  );
  let log: Journal;
  try {
    log = JSON.parse(data.slice(9));
  } catch {
    throw Error('无法解析对局记录');
  }
  check(log && Array.isArray(log.entries) && log.past);
  if ((log.version !== 1 && log.version !== 2) || log.rules !== rules || log.kernel !== setup.version)
    throw Error('存档使用的规则或物理版本不同');
  if (log.rimFrom !== undefined)
    check(Number.isSafeInteger(log.rimFrom) && log.rimFrom >= 0 && log.rimFrom <= log.entries.length);
  check(log.first === null || log.first === 'player' || log.first === 'npc');
  check(
    [log.seed, log.past.player, log.past.npc].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff,
    ),
  );
  check(log.first || (!log.past.player && !log.past.npc));
  for (const e of log.entries) {
    check(e && typeof e === 'object');
    switch (e.op) {
      case 'lag':
      case 'strike': {
        const s = e.shot;
        check(
          s &&
            s.legacyRim === undefined &&
            [s.power, s.tipRight, s.tipUp, s.yaw].every(Number.isFinite) &&
            Math.abs(s.yaw) < 32 &&
            Math.hypot(s.tipRight, s.tipUp) <= 0.50000001 &&
            s.power >= 0.04 &&
            s.power <= 1,
        );
        check(typeof e.stamp === 'string' && /^[a-f0-9]{8}$/.test(e.stamp));
        if (e.op === 'strike') {
          check(e.actor === 'player' || e.actor === 'npc');
          check(e.safety === undefined || typeof e.safety === 'boolean');
          if (e.place) check(Number.isFinite(e.place.x) && Number.isFinite(e.place.y));
        }
        break;
      }
      case 'undo':
        check(e.what === 'call' || e.what === 'place');
        break;
      case 'place':
        check(e.point && Number.isFinite(e.point.x) && Number.isFinite(e.point.y));
        break;
      case 'defend':
        check(typeof e.on === 'boolean');
        break;
      case 'stall':
        check(typeof e.accept === 'boolean');
        break;
      case 'spot':
        check(Number.isInteger(e.id));
        break;
      case 'choose':
      case 'concede':
      case 'call':
      case 'continue':
        break;
      default:
        throw Error('存档中有不支持的操作');
    }
  }
  limit(log);
  return log;
}

// Avoid clobbering a game opened in a second tab, or an incompatible save.
// Synchronous localStorage check provides a best-effort stale writer guard.
export function savedTable(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  let known: string | null = null;
  function read() {
    try {
      known = storage?.getItem(key) ?? null;
      return known;
    } catch {
      return null;
    }
  }
  function put(next: string | null) {
    if (!storage) throw Error('浏览器未开放本地存储');
    if (storage.getItem(key) !== known) throw Error('另一页面已更新此桌，未覆盖存档');
    if (next === null) storage.removeItem(key);
    else storage.setItem(key, next);
    known = next;
    return next;
  }
  return { read, write: (book: Journal) => put(pack(book)), clear: () => put(null) };
}
export async function playClip(clip: Clip, engine: ReplayEngine) {
  const p = clip.mark
    ? await engine.lag(clip.shot, clip.mark)
    : await engine.play(clip.balls, clip.shot);
  if (stamp(p) !== clip.stamp) throw Error('复算的碰撞或球位与原记录不符');
  return p;
}
// Build a separate match and use the same reducer as live play. Install it only
// after every command, placement, pocket call and trajectory has been verified.
export async function restore(data: string, setup: Setup, engine: ReplayEngine) {
  const book = unpack(data, setup);
  let lag: LagSession | null = book.first ? null : startLag(book.seed);
  let game: Duel | null = book.first ? openRack(setup, book, book.first) : null;
  let lagBalls = lagLayout(),
    run = 0,
    lastRemark = -5;
  const clips: Clip[] = [];
  const rimFrom = (book.rimFrom ??= book.entries.length);
  for (const [index, entry] of book.entries.entries()) {
    const replayShot = (shot: Shot): Shot => (index < rimFrom ? { ...shot, legacyRim: true } : shot);
    if (lag) {
      if (entry.op === 'lag') {
        check(!lag.result);
        const clip: Clip = {
          balls: lagLayout(),
          actor: 'player',
          shot: replayShot(entry.shot),
          stamp: entry.stamp,
          mark: replayShot(lag.mark),
          title: `比球 ${lag.attempt}`,
        };
        const result = await playClip(clip, engine);
        check(result.lag);
        clips.push(clip);
        clip.result = recordLag(lag, result.lag);
        lagBalls = result.final;
      } else {
        check(entry.op === 'continue' && lag.result);
        if (lag.result.winner) {
          game = openRack(setup, book, lag.result.winner);
          game.reports.push(...lag.reports);
          lag = null;
        } else {
          lag = startLag(lag.seed, lag);
          lagBalls = lagLayout();
        }
      }
      continue;
    }
    check(game && !game.winner);
    const g: Duel = game;
    switch (entry.op) {
      case 'concede':
        g.concede('player');
        break;
      case 'choose':
        g.choose(entry.choice);
        break;
      case 'spot':
        g.requestSpot(entry.id);
        break;
      case 'stall':
        g.resolveStall(entry.accept);
        break;
      case 'place':
        check(g.turn === 'player' && g.needsPlacement);
        g.place(entry.point);
        break;
      case 'call':
        check(g.turn === 'player' && g.needsCall);
        g.call(entry.pocket);
        break;
      case 'defend':
        check(g.turn === 'player');
        g.declareSafety(entry.on);
        break;
      case 'undo': {
        check(g.turn === 'player' && g.ready);
        if (entry.what === 'call') {
          check(g.called);
          g.called = undefined;
        } else {
          check(g.hand && g.placed);
          g.reposition();
        }
        break;
      }
      case 'strike': {
        check(entry.actor === g.turn && !g.pending && !g.stall.offer);
        if (g.turn === 'npc') {
          if (entry.place) g.place(entry.place);
          if (entry.called) g.call(entry.called);
          if (entry.safety) g.declareSafety(true);
        } else check(!entry.place && !entry.called && !entry.safety);
        check(g.ready);
        const before = g.snapshot;
        const clip: Clip = {
          balls: g.balls,
          actor: g.turn,
          shot: replayShot(entry.shot),
          stamp: entry.stamp,
          title: `第 ${g.shots + 1} 杆　·　${g.turn === 'player' ? '你' : '马克'}`,
        };
        const result = await playClip(clip, engine);
        clip.breaking = g.breaking;
        clip.turns = lastTurns(result);
        clips.push(clip);
        g.settle(result);
        clip.result = g.lastBroadcast;
        run = before.player === 'player' ? Math.min(run, 0) - 1 : Math.max(run, 0) + 1;
        if (!g.stall.offer && !g.breaking && afterShot(before, g, result, run, lastRemark))
          lastRemark = g.shots;
        break;
      }
      default:
        throw Error('对局顺序不符');
    }
  }
  return { book, game, lag, lagBalls, clips, run, lastRemark };
}
