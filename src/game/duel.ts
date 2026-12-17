import { clearStall, checkStall } from './stalemate.ts';
import { pockets, type Group, type Pocket } from './contract.ts';
import { decide, groupOf } from './rules.ts';
import { R, POCKET_NAMES } from './constants.ts';
import type { Ball, Point, Playback, Shot } from './types.ts';

export type Player = 'player' | 'npc';
export type Hand = 'head' | 'full';
export type Choice =
  | 'solid'
  | 'stripe'
  | 'accept'
  | 'shooter-break'
  | 'opponent-break'
  | 'spot-continue'
  | 'spot-head-hand'
  | 'head-hand';
export const choiceText: Record<Choice, string> = {
  solid: '选全色',
  stripe: '选花色',
  accept: '接手台面',
  'shooter-break': '原开球者重开',
  'opponent-break': '接手重开',
  'spot-continue': '黑八复位，继续击球',
  'spot-head-hand': '黑八复位，开球区自由球',
  'head-hand': '开球区自由球',
};
export type Turn = {
  balls: Ball[];
  player: Player;
  group: Group | null;
  breaking: boolean;
  hand: Hand | null;
  called?: Pocket;
  seed: number;
  safety?: boolean;
};
export type Plan = { safety?: boolean; shot: Shot; place?: Point; called?: Pocket; elevation: number };
export type Result = Pick<Playback, 'events' | 'final' | 'crossedHead'>;
export const rival = (p: Player): Player => (p === 'player' ? 'npc' : 'player');
export const other = (g: Group): Group => (g === 'solid' ? 'stripe' : 'solid');
const groupName = (g: Group) => (g === 'solid' ? '全色' : '花色');
const name = (actor: Player) => (actor === 'player' ? '你' : '马克');
const reason: Record<string, string> = {
  scratch: '母球落袋或离台',
  'off-table': '目标球离台',
  'behind-line': '母球未先越过开球线',
  miss: '未碰到目标球',
  'wrong-first': '首碰错误',
  'no-rail': '碰球后未进袋也未碰库',
  'early-eight': '提前打进黑八',
  'eight-off': '黑八离台',
  'wrong-pocket': '黑八进错球袋',
};
export const onEight = (group: Group | null, balls: Ball[]) =>
  !!group && !balls.some((b) => groupOf(b.id) === group);
export function canPlace(balls: Ball[], p: Point, area: Hand) {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= 0.635 - R - 0.0001 &&
    Math.abs(p.y) <= 1.27 - R - 0.0001 &&
    (area === 'full' || p.y < -0.635) &&
    balls.every((b) => !b.id || Math.hypot(p.x - b.x, p.y - b.y) > 2 * R + 0.0001)
  );
}
export function placeWhite(balls: Ball[], point: Point, area: Hand): Ball[] {
  if (!canPlace(balls, point, area)) throw new Error('母球不能压球或越过边界');
  return [{ id: 0, x: point.x, y: point.y }, ...balls.filter((b) => b.id)];
}
export function spot(balls: Ball[], id: number) {
  // Walk along the string, jumping over each occupied exclusion interval.
  const rest = balls.filter((b) => b.id !== id),
    clearance = 2 * R + 0.00015;
  for (const sign of [1, -1]) {
    let y = 0.635;
    for (let i = 0; i <= rest.length; i++) {
      const block = rest.find((b) => Math.hypot(b.x, b.y - y) < clearance);
      if (!block) return [...rest, { id, x: 0, y }];
      y = block.y + sign * (Math.sqrt(clearance ** 2 - block.x ** 2) + 0.00001);
      if (Math.abs(y) > 1.27 - R) break;
    }
  }
  throw new Error('置球点被占用');
}
export function judge(turn: Turn, result: Result) {
  const { balls, breaking, group, hand, called } = turn;
  const hit = result.events.find((e) => e.kind === 'hit' && (!e.a || !e.b));
  const behind =
    hand === 'head' &&
    !result.crossedHead &&
    hit?.kind === 'hit' &&
    result.events
      .filter((e) => e.batch === hit.batch && e.kind === 'hit' && (!e.a || !e.b))
      .every((e) => e.kind === 'hit' && balls.some((b) => b.id === (e.a || e.b) && b.y < -0.635));
  return decide(
    {
      objects: balls.filter((b) => b.id).map((b) => b.id),
      breaking,
      group,
      safety: turn.safety,
      calledPocket: called,
    },
    { events: result.events, settled: true, infringement: behind ? 'behind-line' : undefined },
  );
}
export type Pending = { title: string; options: readonly Choice[]; shooter: Player };
/** Only settled shots and explicit choices mutate a match. Animation cannot grant ball in hand. */
export class Duel {
  private rack: Ball[];
  private seed: number;
  balls: Ball[];
  turn: Player;
  breaking = true;
  playerGroup: Group | null = null;
  called?: Pocket;
  hand: Hand | null = null;
  placed = false;
  pending: Pending | null = null;
  winner: Player | null = null;
  opener: Player;
  stall = clearStall();
  safety = false;
  shots = 0;
  history: string[] = [];
  last = '';
  constructor(rack: Ball[], first: Player = 'player', seed = 1) {
    this.rack = rack.map((b) => ({ ...b }));
    this.balls = this.rack.slice();
    this.opener = this.turn = first;
    this.seed = seed;
  }
  get group() {
    return this.playerGroup && this.turn === 'npc' ? other(this.playerGroup) : this.playerGroup;
  }
  // Only after a breaking foul: if every legal object lies behind the string,
  // the incoming player may spot one of the nearest tied balls before placing white.
  get headSpotOptions() {
    if (this.hand !== 'head' || this.placed || this.pending || this.winner || this.respotted) return [];
    const black = onEight(this.group, this.balls);
    const legal = this.balls.filter(
      (b) => b.id && (black ? b.id === 8 : this.group ? groupOf(b.id) === this.group : b.id !== 8),
    );
    const nearest = Math.max(...legal.map((b) => b.y));
    if (nearest >= -0.635) return [];
    return legal.filter((b) => Math.abs(b.y - nearest) < 1e-7).map((b) => b.id);
  }
  private respotted = false;
  requestSpot(id: number) {
    if (!this.headSpotOptions.includes(id)) throw new Error('当前不能申请复位这颗球');
    this.balls = spot(this.balls, id);
    this.respotted = true;
    return this.log(`${name(this.turn)}申请复位 ${id} 号球　·　开球区自由球`);
  }
  get mayDefend() {
    return !!this.group && this.ready && !this.breaking && !onEight(this.group, this.balls);
  }
  declareSafety(on: boolean) {
    if (!this.mayDefend) throw Error('已分组且还有本组球时才能声明防守');
    this.safety = on;
  }
  concede(who: Player) {
    if (this.winner) throw Error('本局已经结束');
    this.winner = rival(who);
    this.pending = null;
    this.stall = clearStall();
    this.safety = false;
    this.hand = null;
    this.called = undefined;
    this.placed = false;
    return this.log(`${name(who)}认输　·　${this.action}`);
  }
  private rerack(first: Player) {
    this.turn = this.opener = first;
    this.balls = this.rack.slice();
    this.breaking = true;
    this.hand = null;
    this.pending = null;
    this.placed = false;
    this.safety = false;
    this.playerGroup = null;
    this.called = undefined;
    this.respotted = false;
    this.stall = clearStall();
  }
  resolveStall(accept: boolean) {
    if (!this.stall.offer || this.winner || this.pending) throw Error('当前没有僵局提议');
    if (accept) {
      this.rerack(this.opener);
      return this.log(`双方同意重摆，不计胜负　·　${this.action}`);
    }
    this.stall.offer = false;
    this.stall.extra = 6;
    return this.log(`继续本局，双方各有三次上手机会　·　${this.action}`);
  }
  get needsCall() {
    return onEight(this.group, this.balls) && !this.called;
  }
  get needsPlacement() {
    return !!this.hand && !this.placed;
  }
  get ready() {
    return !this.stall.offer && !this.winner && !this.pending && !this.needsCall && !this.needsPlacement;
  }
  get snapshot(): Turn {
    return {
      balls: this.balls,
      player: this.turn,
      group: this.group,
      breaking: this.breaking,
      hand: this.hand,
      called: this.called,
      safety: this.safety,
      seed: (this.seed + this.shots * 7907) >>> 0,
    };
  }
  get action() {
    if (this.winner) return this.winner === 'player' ? '你赢了' : '马克赢了';
    if (this.pending) return this.pending.title;
    if (this.needsPlacement) return this.hand === 'head' ? '开球区自由球' : '全台自由球';
    if (this.needsCall) return '请为黑八指定球袋';
    return `${name(this.turn)}${this.breaking ? '开球' : '击球'}`;
  }
  private log(message: string) {
    this.history.unshift(`第 ${this.shots} 杆　${message}`);
    this.last = message;
    return message;
  }
  private assign(group: Group) {
    this.playerGroup = this.turn === 'player' ? group : other(group);
    return `你打${groupName(this.playerGroup)}，马克打${groupName(other(this.playerGroup))}`;
  }
  private offerIfEmpty() {
    if (this.playerGroup || this.pending || this.winner || this.breaking) return;
    if (
      !this.balls.some((b) => groupOf(b.id) === 'solid') ||
      !this.balls.some((b) => groupOf(b.id) === 'stripe')
    )
      this.pending = {
        title: '开放台已有一组清空，请选组',
        options: ['solid', 'stripe'],
        shooter: this.turn,
      };
  }
  private give(area: Hand) {
    this.hand = area;
    this.placed = false;
    this.balls = this.balls.filter((b) => b.id !== 0);
  }
  place(p: Point) {
    if (!this.hand || this.pending || this.stall.offer || this.winner) throw new Error('现在不能摆母球');
    this.balls = placeWhite(this.balls, p, this.hand);
    this.placed = true;
  }
  reposition() {
    if (!this.hand || this.pending || this.stall.offer || this.winner) return;
    this.give(this.hand);
  }
  call(p: Pocket) {
    if (
      !pockets.includes(p) ||
      !onEight(this.group, this.balls) ||
      this.winner ||
      this.pending ||
      this.stall.offer ||
      this.needsPlacement
    )
      throw new Error('现在不能指袋');
    this.called = p;
  }
  choose(option: Choice) {
    if (!this.pending || !this.pending.options.includes(option) || this.winner)
      throw new Error('无效的台面选择');
    const { shooter } = this.pending;
    this.pending = null;
    let text = `${name(this.turn)}选择${choiceText[option]}`;
    switch (option) {
      case 'solid':
      case 'stripe':
        text = this.assign(option);
        break;
      case 'shooter-break':
      case 'opponent-break':
        this.rerack(option === 'shooter-break' ? shooter : rival(shooter));
        break;
      case 'spot-continue':
        this.balls = spot(this.balls, 8);
        break;
      case 'spot-head-hand':
        this.give('head');
        this.balls = spot(this.balls, 8);
        break;
      case 'head-hand':
        this.give('head');
        break;
      case 'accept':
        break;
    }
    this.offerIfEmpty();
    return this.log(`${text}　·　${this.action}`);
  }
  settle(outcome: Result) {
    if (!this.ready) throw new Error('还有待完成的台面选择');
    const pre = this.snapshot,
      shooter = this.turn,
      next = rival(shooter);
    const decision = judge(pre, outcome);
    if (decision.action === 'must-call' || decision.action === 'wait') throw new Error('本杆尚不能结算');
    const { events } = outcome;
    const first = events.find((e) => e.kind === 'hit' && (!e.a || !e.b));
    const hits = new Set(
      events.flatMap((e) =>
        e.kind === 'hit' && e.batch === first?.batch && (!e.a || !e.b) ? [e.a || e.b] : [],
      ),
    );
    const dropped = events.flatMap((e) => (e.kind === 'down' && e.ball ? [e.ball] : []));
    const facts = [
      `${name(shooter)}${hits.size ? '首碰 ' + [...hits].join('、') + ' 号球' : '未碰到目标球'}`,
    ];
    const ordinary = dropped.filter((id) => id !== 8);
    if (ordinary.length) facts.push(ordinary.join('、') + ' 号入袋');
    if (pre.safety) facts.unshift('已声明防守');
    if (pre.called) facts.push(`指定${POCKET_NAMES[pre.called]}`);
    const eight = events.find((e) => e.kind === 'down' && e.ball === 8);
    if (eight?.kind === 'down') facts.push(`黑八进${POCKET_NAMES[eight.pocket]}`);
    const off = events.flatMap((e) => (e.kind === 'off' && e.ball ? [e.ball] : []));
    if (off.length) facts.push(`${off.join('、')} 号离台`);
    const actions: string[] = [];
    this.shots++;
    this.safety = false;
    this.respotted = false;
    this.balls = outcome.final;
    this.breaking = false;
    this.hand = null;
    this.placed = false;
    this.called = undefined;
    const offer = (title: string, options: readonly Choice[]) => {
      this.pending = { shooter, title, options };
    };
    switch (decision.action) {
      case 'continue':
        if ('assign' in decision && decision.assign) actions.push(this.assign(decision.assign));
        actions.push(pre.breaking ? '开放台，继续击球' : `${name(shooter)}继续击球`);
        break;
      case 'pass':
        this.turn = next;
        actions.push(`${pre.breaking ? '开放台，' : ''}换${name(next)}击球`);
        break;
      case 'hand':
        this.turn = next;
        this.give('full');
        actions.push(
          decision.reason === 'miss' ? '犯规' : `${reason[decision.reason]}，犯规`,
          `${name(next)}获全台自由球`,
        );
        break;
      case 'choose-group':
        offer('两组同时入袋，选择球组后继续', ['solid', 'stripe']);
        break;
      case 'break-eight':
        offer('开球进黑八', decision.choices);
        break;
      case 'break-eight-foul':
        this.turn = next;
        facts.push(reason[decision.reason]);
        offer('开球进黑八并犯规', decision.choices);
        break;
      case 'weak-break':
        this.turn = next;
        offer('开球未进球且碰库目标球不足四颗', decision.choices);
        break;
      case 'break-foul':
        this.turn = next;
        actions.push(`开球犯规：${reason[decision.reason]}`);
        if (decision.choices.length === 1) {
          this.give('head');
          actions.push(`${name(next)}获开球区自由球`);
        } else offer('开球犯规，选择如何接手', decision.choices);
        if (decision.spotEight) this.balls = spot(this.balls, 8);
        break;
      case 'win':
        this.winner = shooter;
        actions.push(this.action);
        break;
      case 'loss':
        this.winner = next;
        actions.push(reason[decision.reason], this.action);
        break;
    }
    this.offerIfEmpty();
    const stall = checkStall(
      this.stall,
      pre,
      this.snapshot,
      !!(this.winner || this.pending || dropped.length || off.length),
    );
    if (stall === 'clear') this.stall = clearStall();
    else if (stall === 'reset') {
      this.rerack(this.opener);
      actions.splice(0, actions.length, `僵局未解，本局重摆　·　${this.action}`);
    } else if (stall === 'offer') actions.push('马克提议重摆');
    else if (this.stall.extra !== null) actions.push(`僵局观察还剩 ${this.stall.extra} 次上手`);
    if (this.pending)
      actions.push(
        this.turn === 'player' ? this.pending.title : `${this.pending.title.split('，')[0]}，由马克选择`,
      );
    return this.log(`${facts.join(' · ')}\n${actions.join(' · ')}`);
  }
}
