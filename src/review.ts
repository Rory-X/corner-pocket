import { renderResult } from './ui/ball-icons.ts';
import type { PoolAudio } from './game/audio.ts';
import type { TableController } from './game/controller.ts';
import type { ReplayEngine } from './game/journal.ts';
import { ReplayDeck, breakCluster, angles, clock } from './game/replay.ts';
import { rotations } from './render/rotations.ts';
import type { createStage } from './render/stage.ts';
import type { Playback } from './game/types.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export function reviewDesk(
  stage: ReturnType<typeof createStage>,
  match: TableController,
  engine: ReplayEngine,
  audio: PoolAudio,
  exit: () => void,
) {
  const deck = new ReplayDeck(engine);
  const seek = $<HTMLInputElement>('scrub'),
    transport = $('reviewDeck'),
    toggle = $<HTMLButtonElement>('replayToggle');
  const back = $<HTMLButtonElement>('previousClip'),
    forward = $<HTMLButtonElement>('nextClip');
  const speed = $<HTMLButtonElement>('clipSpeed'),
    angle = $<HTMLButtonElement>('clipAngle');
  let restore: ReturnType<typeof stage.balls.capture> = [];
  let shown: Playback | null = null;
  const result = $('clipResult');
  let shownResult: typeof deck.result;
  function renderOutcome() {
    if (shownResult === deck.result) return;
    shownResult = deck.result;
    result.hidden = !shownResult;
    if (shownResult) renderResult(result, shownResult);
    else result.replaceChildren();
  }
  function repaint() {
    if (!deck.active) return;
    renderOutcome();
    $('clipName').textContent = deck.clip.title;
    $('clipStatus').textContent = deck.loading ? '正在复核…' : deck.error || '回放';
    back.disabled = deck.index === 0;
    forward.disabled = deck.index + 1 >= deck.count;
    toggle.disabled = seek.disabled = !deck.record;
    toggle.textContent = deck.playing ? '暂停' : deck.time >= deck.length ? '重播' : '播放';
    speed.textContent = deck.speed + '×';
    angle.textContent = deck.clip.mark ? '俯视' : angles[deck.angle];
    angle.disabled = !!deck.clip.mark;
    seek.max = String(deck.length || 1);
  }
  function close() {
    deck.close();
    renderOutcome();
    audio.stop();
    shown = null;
    stage.balls.rest(match.stroke.balls);
    stage.balls.orient(restore);
    restore = [];
    transport.hidden = true;
    $('game').removeAttribute('data-replay');
    exit();
  }
  function togglePlay() {
    deck.toggle();
    if (!deck.playing) audio.stop();
    repaint();
  }
  function scrub(time: number) {
    audio.stop();
    deck.seek(time);
    repaint();
  }
  function rate() {
    deck.changeSpeed();
    repaint();
  }
  function lens() {
    if (!deck.clip.mark) deck.changeAngle();
    repaint();
  }
  function select(i: number) {
    if (i < 0 || i >= deck.count) return;
    audio.stop();
    void deck.select(i).then(repaint);
    repaint();
  }
  function start(follow: boolean) {
    if (!match.canReview || deck.active) return;
    restore = stage.balls.capture();
    $('game').setAttribute('data-replay', '');
    transport.hidden = false;
    void deck.open(match.clips, follow).then(repaint);
    repaint();
    $('exitReplay').focus({ preventScroll: true });
  }
  function frame(dt: number) {
    const p = deck.record,
      clip = deck.clip;
    if (!p) {
      $('clipTime').textContent = '—';
      return;
    }
    if (shown !== p) {
      shown = p;
      stage.balls.rest(clip.balls, true);
      stage.balls.orient(rotations(match.clips, deck.index));
      stage.balls.begin(p);
      dt = 0;
    }
    const run = deck.advance(dt);
    renderOutcome();
    if (run) {
      if (run.strike)
        audio.strike(clip.shot.power, clip.mark ? -0.51 : clip.balls[0].x * 0.55, clip.mark?.power);
      const at = p.events[run.start]?.t ?? 0;
      for (let i = run.start; i < run.end; i++) {
        const e = p.events[i];
        audio.impact(e, Math.min(0.045, (e.t - at) / deck.speed), breakCluster(p, i, !!clip.breaking));
      }
      if (!deck.playing) repaint();
    }
    const mix = stage.balls.sample(p, deck.time);
    audio.setScene(deck.playing ? (deck.time < 0.74 ? 'impact' : 'rolling') : 'room');
    if (run) audio.rolling(deck.playing && deck.time < p.duration ? mix.speed : 0, mix.pan);
    const white = clip.balls[0];
    stage.render(
      {
        view: deck.angle === 2 || clip.mark ? 'overhead' : 'follow',
        reviewing: true,
        balls: clip.mark && deck.time >= p.duration ? p.final : clip.balls,
        white,
        aim: clip.shot,
        feet: match.stroke.feet,
        look: 0,
        tilt: 0,
        walking: false,
        elevation: p.elevation,
        draw: 0,
        loweringCue: false,
        showGuide: false,
        record: p,
        elapsed: deck.time,
        tracking: deck.angle === 0,
        lag: clip.mark
          ? { mark: clip.mark, draw: 0, result: deck.time >= p.duration ? (p.lag ?? null) : null }
          : undefined,
      },
      dt,
    );
    seek.value = String(deck.time);
    const time = `${clock(deck.time)} / ${clock(deck.length)}`;
    if ($('clipTime').textContent !== time) $('clipTime').textContent = time;
  }
  function key(e: KeyboardEvent) {
    switch (e.code) {
      case 'Escape':
      case 'KeyP':
        close();
        break;
      case 'Space':
        togglePlay();
        break;
      case 'ArrowLeft':
        scrub(deck.time - 0.25);
        break;
      case 'ArrowRight':
        scrub(deck.time + 0.25);
        break;
      case 'KeyA':
        select(deck.index - 1);
        break;
      case 'KeyD':
        select(deck.index + 1);
        break;
      case 'KeyV':
        lens();
        break;
      case 'KeyT':
        rate();
        break;
      default:
        return;
    }
    e.preventDefault();
  }
  toggle.onclick = togglePlay;
  angle.onclick = lens;
  speed.onclick = rate;
  back.onclick = () => select(deck.index - 1);
  forward.onclick = () => select(deck.index + 1);
  $('exitReplay').onclick = close;
  seek.oninput = () => scrub(seek.valueAsNumber);
  return {
    start,
    frame,
    key,
    get active() {
      return deck.active;
    },
    pause() {
      if (deck.playing) togglePlay();
    },
  };
}
