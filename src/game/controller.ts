import { motion } from './motion.ts';
import {
  blank,
  openRack,
  stamp,
  lastTurns,
  restore,
  type Journal,
  type Clip,
  type Entry,
} from './journal.ts';
import { afterShot, type Reaction } from './remarks.ts';
import type { Broadcast } from './broadcast.ts';
import { WorkerFault } from './matchClient.ts';
import { lagLayout, startLag, recordLag, type LagSession } from './lag.ts';
import { chooseForMark } from './npc.ts';
import { type Duel, type Player, type Plan, type Choice, type Turn } from './duel.ts';
import { Practice, drawAt } from './practice.ts';
import { POCKET_NAMES } from './constants.ts';
import type { Ball, Layout, Playback, Point, Pocket, Setup, Shot } from './types.ts';

export type Mode = Layout | 'duel';
export type Screen =
  | 'player'
  | 'thinking'
  | 'approach'
  | 'lining'
  | 'place'
  | 'call'
  | 'choose'
  | 'lag-result'
  | 'deadlock'
  | 'end'
  | 'error'
  | 'rolling';
/** Rehearse without touching the shot. The rack break retains two long
 * warm-up sweeps even on an intentionally weak break. A soft positional
 * shot gets one shorter check. Every path hands off at the same backstop. */
export function rehearsalDraw({ power, yaw }: Shot, t: number, breaking = false) {
  const change = 0.042 * Math.sin(4 * yaw + power * 6);
  const soft = power < 0.23 && !breaking;
  const peak = breaking ? 0.977 : 1.05 + change;
  const first = breaking ? 0.467 : 0.57;
  const warm =
    0.024 +
    (breaking ? 0.069 : 0.036 + 0.039 * power) * motion('feather', (t - first) / (peak - first)) +
    (soft
      ? 0
      : (breaking ? 0.074 : 0.028 + 0.051 * power) * motion('feather', (t - peak) / (1.54 - peak)));
  const start = soft ? 1.33 : 1.55;
  return warm + (drawAt(power) - warm) * motion('drawBack', (t - start) / (2.045 - start));
}

export type Driver = {
  lag: (shot: Shot, mark: Shot) => Promise<Playback>;
  plan: (turn: Turn) => Promise<Plan>;
  approach?: (white: Point, yaw: number) => number;
  play: (balls: Ball[], shot: Shot) => Promise<Playback>;
  rest: (balls: Ball[], reset: boolean) => void;
  begin: (record: Playback) => void;
  notice: (message: string, ms?: number) => void;
  broadcast?: (message: Broadcast, ms?: number) => void;
  unlock: () => void;
  save?: (book: Journal) => void;
};
export class TableController {
  readonly stroke: Practice;
  private setup: Setup;
  private driver: Driver;
  game: Duel | null = null;
  lag: LagSession | null = null;
  mode: Mode = 'drill';
  screen: Screen = 'player';
  revision = 0;
  elapsed = 0;
  plan: Plan | null = null;
  private past = { player: 0, npc: 0 };
  private book: Journal | null = null;
  clips: Clip[] = [];
  private checkpoint(e?: Entry) {
    if (!this.book) return;
    if (e) this.book.entries.push(e);
    try {
      this.driver.save?.(this.book);
    } catch {
      /* Storage is optional, not a scoring condition. */
    }
  }
  async resume(data: string) {
    const token = this.revision;
    const state = await restore(data, this.setup, this.driver);
    if (this.revision !== token) return false;
    this.game = state.game;
    this.lag = state.lag;
    this.mode = 'duel';
    this.clips = state.clips;
    this.book = state.book;
    this.past = state.book.past;
    this.run = state.run;
    this.lastRemark = state.lastRemark;
    if (this.lag?.result) {
      this.stroke.reset('break');
      this.stroke.install(state.lagBalls);
    }
    this.route(!this.lag?.result);
    return true;
  }
  get score() {
    const winner = this.game?.winner;
    return {
      player: this.past.player + Number(winner === 'player'),
      npc: this.past.npc + Number(winner === 'npc'),
      rack: this.past.player + this.past.npc + 1,
    };
  }
  get scoreText() {
    const s = this.score;
    return `第 ${s.rack} 局　·　你 ${s.player} : ${s.npc} 马克`;
  }
  get canReview() {
    return (
      !!this.clips.length &&
      this.stroke.phase === 'walk' &&
      !this.stroke.overhead &&
      !['thinking', 'approach', 'lining', 'rolling', 'error'].includes(this.screen)
    );
  }
  get canConcede() {
    return !!this.game && !this.game.winner && this.screen !== 'rolling';
  }
  concede() {
    if (!this.canConcede) return;
    this.game!.concede('player');
    this.checkpoint({ op: 'concede' });
    this.route();
  }
  resolveStall(accept: boolean) {
    if (this.screen !== 'deadlock' || !this.game) return;
    const text = this.game.resolveStall(accept);
    this.checkpoint({ op: 'stall', accept });
    this.route(accept);
    this.announce(text);
  }
  defend() {
    const g = this.game;
    if (!g || !this.userInput || this.stroke.overhead || !['walk', 'aim'].includes(this.stroke.phase))
      return;
    if (!g.mayDefend) {
      this.driver.notice('已分组且还有本组球时才能声明防守', 1900);
      return;
    }
    g.declareSafety(!g.safety);
    this.checkpoint({ op: 'defend', on: g.safety });
    this.driver.notice(g.safety ? '本杆声明防守，合法进球也换手' : '已取消防守声明', 1800);
  }
  private waiting = false;
  private walkSeconds = 0;
  error = '';
  reaction: Reaction | null = null;
  private run = 0;
  private lastRemark = -5;
  private activeShot: Shot | null = null;
  constructor(setup: Setup, driver: Driver) {
    this.setup = setup;
    this.driver = driver;
    this.stroke = new Practice(setup);
  }
  get userInput() {
    return this.screen === 'player' && (!this.game || this.game.turn === 'player');
  }
  get watching() {
    return !!this.plan && (this.screen === 'lining' || this.stroke.phase === 'stroke');
  }
  get reports() {
    return this.game?.reports ?? this.lag?.reports ?? this.stroke.reports;
  }
  get history() {
    return this.reports.map((row) => row.text);
  }
  private announce(text: string, ms = 2800) {
    const result = this.reports[0]?.result;
    if (!result || !this.driver.broadcast) return this.driver.notice(text, ms);
    // Decisions and the rack result already have their own visible dialog.
    if (this.screen === 'choose' || this.screen === 'end' || this.screen === 'deadlock') return;
    this.driver.broadcast(result, result.groups ? 3900 : ms);
  }
  get npcDraw() {
    if (!this.plan || this.screen !== 'lining') return this.stroke.draw;
    return rehearsalDraw(this.plan.shot, this.elapsed, !!this.game?.breaking);
  }
  get lagDraw() {
    const lag = this.lag,
      s = this.stroke;
    if (!lag) return 0;
    const back = drawAt(lag.mark.power);
    if (s.phase === 'stroke') return (back * s.draw) / drawAt(s.power);
    if (s.phase === 'follow') return 0;
    if (s.phase === 'charging') return 0.033 + (back - 0.033) * Math.min(1, s.power / 0.21);
    return 0.033 + 0.011 * Math.sin(this.elapsed * 5);
  }
  // Only a new challenge lags. A decided opener is used by continueLag/rematch.
  start(mode: Mode, first?: Player, seed = Math.floor(Math.random() * 4294967296)) {
    this.past = { player: 0, npc: 0 };
    this.mode = mode;
    this.clips = [];
    this.book = mode === 'duel' ? blank(this.setup, seed, first) : null;
    this.run = 0;
    this.lastRemark = -5;
    this.game = this.book && first ? openRack(this.setup, this.book, first) : null;
    this.lag = mode === 'duel' && !first ? startLag(seed) : null;
    if (mode !== 'duel') this.stroke.reset(mode);
    this.route(true);
  }
  continueLag() {
    const lag = this.lag;
    if (this.screen !== 'lag-result' || !lag?.result) return;
    const first = lag.result.winner;
    this.checkpoint({ op: 'continue' });
    if (!first) {
      this.lag = startLag(lag.seed, lag);
      this.route(true);
      return;
    }
    this.game = openRack(this.setup, this.book!, first);
    this.lag = null;
    this.game.reports.push(...lag.reports);
    this.route(true);
    this.driver.notice(`首局　·　${this.game.action}`);
  }
  rematch() {
    if (this.screen !== 'end' || !this.game?.winner) return;
    const { player, npc } = this.score;
    this.start('duel', this.game.winner);
    this.past = { player, npc };
    this.book!.past = this.past;
    this.checkpoint();
    this.driver.notice(`胜方开球　·　${this.game!.action}`);
  }
  private route(reset = false) {
    this.revision++;
    this.elapsed = 0;
    this.plan = null;
    this.walkSeconds = 0;
    this.waiting = false;
    this.error = '';
    this.activeShot = null;
    const game = this.game;
    this.reaction = null;
    if ((game || this.lag) && reset) this.stroke.reset('break');
    if (this.lag && !this.lag.result) {
      this.stroke.install(lagLayout());
      this.stroke.feet = { ...this.stroke.feet, x: this.stroke.white.x };
    }
    if (game) this.stroke.install(game.balls);
    this.driver.rest(this.stroke.balls, reset);
    this.screen = this.lag?.result
      ? 'lag-result'
      : !game
        ? 'player'
        : game.winner
          ? 'end'
          : game.stall.offer
            ? 'deadlock'
            : game.turn === 'npc'
              ? 'thinking'
              : game.pending
                ? 'choose'
                : game.needsPlacement
                  ? 'place'
                  : game.needsCall
                    ? 'call'
                    : 'player';
    // Keep Pointer Lock through the active table flow, including the opponent's
    // thinking/approach/shot. Only choice/result/error screens should return the
    // cursor for UI interaction.
    if (!['player', 'thinking', 'approach', 'lining', 'rolling'].includes(this.screen))
      this.driver.unlock();
  }
  choose(choice: Choice) {
    const g = this.game;
    if (!g || this.screen !== 'choose') return;
    const text = g.choose(choice);
    this.checkpoint({ op: 'choose', choice });
    this.route(g.breaking);
    this.announce(text, 3500);
  }
  requestSpot(id: number) {
    if (this.screen !== 'place' || !this.game) return;
    const text = this.game.requestSpot(id);
    this.checkpoint({ op: 'spot', id });
    this.route();
    this.announce(text);
  }
  place(p: Point) {
    if (this.screen !== 'place' || !this.game) return;
    this.game.place(p);
    this.checkpoint({ op: 'place', point: { x: p.x, y: p.y } });
    this.route();
  }
  call(p: Pocket) {
    if (this.screen !== 'call' || !this.game) return;
    this.game.call(p);
    this.checkpoint({ op: 'call', pocket: p });
    this.route();
    this.driver.notice(`黑八指定${POCKET_NAMES[p]}　·　按 C 可改选`);
  }
  reconsider(which: 'call' | 'place') {
    const g = this.game;
    if (!g || !this.userInput || this.stroke.phase !== 'walk' || this.stroke.overhead) return;
    if (which === 'call' && g.called) g.called = undefined;
    else if (which === 'place' && g.hand) g.reposition();
    else return;
    this.checkpoint({ op: 'undo', what: which });
    this.route();
  }
  release(now: number) {
    if (!this.userInput || (this.game && !this.game.ready)) return;
    const job = this.stroke.release(now);
    if (job) this.submit(job);
  }
  private submit(job: { id: number; data: { balls: Ball[]; shot: Shot } }) {
    const key = this.revision;
    this.screen = 'rolling';
    this.activeShot = job.data.shot;
    const lag = this.lag;
    const task = lag
      ? this.driver.lag(job.data.shot, lag.mark)
      : this.driver.play(job.data.balls, job.data.shot);
    task
      .then((record) => {
        if (lag && !record.lag) throw new Error('比球记录不完整，请重新出杆');
        if (key === this.revision && this.stroke.acceptShot(job.id, record)) this.driver.begin(record);
      })
      .catch((e) => {
        if (key !== this.revision || !this.stroke.acceptShot(job.id, null)) return;
        if (this.plan || e instanceof WorkerFault) this.fail(e);
        else {
          this.screen = 'player';
          this.driver.notice(String(e instanceof Error ? e.message : e));
        }
      });
  }
  private fail(e: unknown) {
    this.error = e instanceof Error ? e.message : String(e);
    this.revision++;
    this.screen = 'error';
    this.driver.unlock();
  }
  retry() {
    if (this.screen !== 'error') return;
    // After contact the command is already in the journal. Only retry adjudication.
    if (this.stroke.phase === 'follow' && this.stroke.record) {
      this.screen = 'rolling';
      this.finish();
      return;
    }
    const shot = this.activeShot,
      plan = this.plan;
    // No penalty for a failed computation. Retry the same committed input, not a new roll.
    if (!this.game && !this.lag) this.stroke.install(this.stroke.balls);
    this.route();
    if (shot) {
      this.plan = plan;
      this.submit(this.stroke.computerStroke(shot));
    }
  }
  skipApproach() {
    if (this.screen !== 'approach' || !this.plan) return;
    this.elapsed = 0;
    this.screen = 'lining';
    if (this.plan.called) this.driver.notice(`马克指定黑八进${POCKET_NAMES[this.plan.called]}`, 2350);
  }
  private think() {
    const g = this.game!,
      key = this.revision;
    if (g.pending) {
      const choice = chooseForMark(g);
      const text = g.choose(choice);
      this.checkpoint({ op: 'choose', choice });
      this.route(g.breaking);
      this.announce(text, 3500);
      return;
    }
    if (g.headSpotOptions.length) {
      const id = g.headSpotOptions[0];
      const text = g.requestSpot(id);
      this.checkpoint({ op: 'spot', id });
      this.route();
      this.announce(text);
      return;
    }
    this.waiting = true;
    this.driver
      .plan(g.snapshot)
      .then((plan) => {
        if (key !== this.revision) return;
        if (plan.place) g.place(plan.place);
        if (plan.called) g.call(plan.called);
        if (plan.safety) g.declareSafety(true);
        if (!g.ready) throw new Error('对手未完成摆球或指袋');
        this.stroke.install(g.balls);
        this.driver.rest(g.balls, false);
        this.elapsed = 0;
        this.plan = plan;
        this.walkSeconds = this.driver.approach?.(this.stroke.white, plan.shot.yaw) ?? 0;
        this.screen = 'approach';
        if (!(this.walkSeconds > 0)) this.skipApproach();
      })
      .catch((e) => {
        if (key === this.revision) this.fail(e);
      });
  }
  tick(now: number, dt: number) {
    this.elapsed += dt;
    if (this.reaction) {
      this.reaction.time += dt;
      if (this.reaction.time > 2.55 || this.stroke.phase !== 'walk' || this.stroke.overhead)
        this.reaction = null;
    }
    if (this.screen === 'thinking' && !this.waiting) {
      // Use most of the old thinking beat for the approach instead of forcing
      // the player to wait twice. Keep the pause for choices and respots.
      const ready = this.driver.approach && !this.game?.pending && !this.game?.headSpotOptions.length;
      if (this.elapsed > (ready ? 0.17 : 0.94)) this.think();
    }
    if (this.screen === 'approach' && this.elapsed >= this.walkSeconds) this.skipApproach();
    if (this.screen === 'lining' && this.plan && this.elapsed >= 2.18)
      this.submit(this.stroke.computerStroke(this.plan.shot));
    const impulse = this.stroke.advance(now, this.stroke.phase === 'stroke' ? Math.min(0.06, dt) : dt);
    const record = this.stroke.record,
      shot = this.activeShot;
    // Only contact commits. A held or cancelled cue does not count. Reloading
    // during a rolling shot settles this same command once instead of rerolling.
    if (impulse && record && shot) {
      const digest = stamp(record),
        actor = this.game?.turn ?? 'player';
      const title = this.lag
        ? `比球 ${this.lag.attempt}`
        : this.game
          ? `第 ${this.game.shots + 1} 杆　·　${actor === 'player' ? '你' : '马克'}`
          : `练习　·　第 ${this.clips.length + 1} 杆`;
      const clip: Clip = {
        balls: this.stroke.balls,
        actor,
        shot,
        stamp: digest,
        title,
        mark: this.lag?.mark,
        breaking: this.game?.breaking ?? (this.mode === 'break' && !this.clips.length),
        turns: this.lag ? undefined : lastTurns(record),
      };
      this.clips.push(clip);
      if (this.lag) this.checkpoint({ op: 'lag', shot, stamp: digest });
      else if (this.game)
        this.checkpoint({
          op: 'strike',
          actor,
          shot,
          stamp: digest,
          called: this.plan?.called,
          place: this.plan?.place,
          safety: this.plan?.safety,
        });
    }
    return impulse;
  }
  finish() {
    const s = this.stroke,
      record = s.record;
    if (!record || s.phase !== 'follow' || s.time < record.duration + 0.22 || this.screen !== 'rolling')
      return;
    try {
      const clip = this.clips.at(-1);
      if (this.lag) {
        if (!record.lag) throw new Error('比球记录缺失');
        const result = recordLag(this.lag, record.lag);
        if (clip) clip.result = result;
        s.install(record.final);
        this.route();
        return;
      }
      const before = this.game?.snapshot;
      const shooter = this.game?.turn;
      const text = this.game ? this.game.settle(record) : s.finish();
      if (clip && text) clip.result = this.reports[0].result;
      if (shooter)
        this.run = shooter === 'player' ? Math.min(this.run, 0) - 1 : Math.max(this.run, 0) + 1;
      this.route(!!this.game?.breaking);
      if (before && this.game && !this.game.stall.offer && !this.game.breaking) {
        const line = afterShot(before, this.game, record, this.run, this.lastRemark);
        if (line) {
          this.lastRemark = this.game.shots;
          this.reaction = { line, time: 0 };
        }
      }
      if (text) this.announce(text, this.game ? 2900 : 2400);
    } catch (e) {
      this.fail(e);
    }
  }
}
