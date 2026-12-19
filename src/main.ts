import { reviewDesk } from './review.ts';
import { breakCluster } from './game/replay.ts';
import { rotations } from './render/rotations.ts';
import { savedTable, unpack } from './game/journal.ts';
import { script, type Reaction } from './game/remarks.ts';
import { CameraMode } from './render/camera.ts';
import { tipLabel, nudge } from './game/aim.ts';
import { charge } from './game/contract.ts';
import { followThrough } from './render/stroke.ts';
import { loadPlayers } from './render/cast.ts';
import './style.css';
import { LAYOUT_NAMES, OB_POCKETS, POCKET_NAMES } from './game/constants.ts';
import SimulationWorker from './game/match.worker.ts?worker';
import { MatchClient, WorkerFault } from './game/matchClient.ts';
import { PoolAudio } from './game/audio.ts';
import { TableController, type Mode } from './game/controller.ts';
import { canPlace, choiceText } from './game/duel.ts';
import { lagTitle, lagScore } from './game/lag.ts';
import type { Point, Preview } from './game/types.ts';
import { playerName, type Broadcast } from './game/broadcast.ts';
import { appendBallIcons, renderResult } from './ui/ball-icons.ts';
import type { View } from './render/stage.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('table'),
  game = $('game');
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
appendBallIcons($('solidKey'), [1, 2, 3, 4, 5, 6, 7]);
appendBallIcons($('stripeKey'), [9, 10, 11, 12, 13, 14, 15]);
appendBallIcons($('cueKey'), [0], true);
appendBallIcons($('eightKey'), [8], true);

let noticeTimer = 0;
function hideNotice() {
  clearTimeout(noticeTimer);
  const target = $('notice');
  target.hidden = true;
  target.className = '';
  target.replaceChildren();
}
function notice(message: string | Broadcast, ms = 2800) {
  const target = $('notice');
  hideNotice();
  if (typeof message === 'string') target.textContent = message;
  else {
    target.className = `broadcast broadcast--${message.tone}`;
    renderResult(target, message, true);
  }
  target.hidden = false;
  noticeTimer = window.setTimeout(hideNotice, ms);
}
function fail(error: unknown) {
  $('loading').hidden = false;
  $('status').textContent = `无法载入球桌：${errorMessage(error)}`;
  $('retry').hidden = false;
}
const audio = new PoolAudio(() => notice('部分录音加载失败，可继续游戏'));
$('retry').onclick = () => location.reload();
function button(title: string, fn: () => void) {
  const b = document.createElement('button');
  b.textContent = title;
  b.onclick = fn;
  return b;
}
function question(
  tag: string,
  title: string,
  body: string,
  answers: HTMLButtonElement[],
  balls: number[] = [],
) {
  hideNotice();
  $('ruling').classList.remove('lagResult');
  $('rulingTag').textContent = tag;
  $('rulingTitle').textContent = title;
  const message = $('rulingBody');
  message.replaceChildren();
  appendBallIcons(message, balls);
  message.append(body);
  $('answers').replaceChildren(...answers);
  $('ruling').hidden = false;
  answers[0]?.focus({ preventScroll: true });
}
function stepFocus(panel: HTMLElement, back: boolean) {
  const items = [
    ...panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled,summary,a[href]'),
  ].filter((el) => el.getClientRects().length > 0);
  if (!items.length) return;
  const current = items.indexOf(document.activeElement as HTMLElement);
  const start = current < 0 ? (back ? 0 : -1) : current;
  items[(start + (back ? -1 : 1) + items.length) % items.length].focus();
}
async function boot() {
  const worker = new MatchClient(() => new SimulationWorker());
  const [setup, cast, { createStage, walkPosition }] = await Promise.all([
    worker.request('setup', null),
    loadPlayers(),
    import('./render/stage.ts'),
    document.fonts.load('36px Yellowtail').catch(() => []),
    document.fonts.load('600 36px "Barlow Condensed"').catch(() => []),
  ]);
  const stage = createStage(canvas, setup.geometry, cast);
  let prefs: Storage | undefined;
  try {
    prefs = localStorage;
  } catch {
    /* private / file mode */
  }
  const archive = savedTable(prefs);
  let saved = archive.read();
  let saveProblem = prefs ? '' : '浏览器未开放本地存储';
  let loadingSave = false,
    offeringSave = false;
  function saveError(error: unknown) {
    saveProblem = errorMessage(error);
    notice('自动保存不可用，本次仍可继续游戏。', 3200);
  }
  const cameras = new CameraMode(matchMedia('(prefers-reduced-motion: reduce)').matches, prefs);
  const tracking = $<HTMLInputElement>('autoCamera');
  tracking.checked = cameras.enabled;
  tracking.onchange = () => cameras.set(tracking.checked);
  const keys = new Set<string>();
  let paused = false,
    previewBusy = false,
    lastPreview = -Infinity,
    previous = performance.now();
  let middle = false,
    dragged = 0,
    spinEnd = 0,
    wantedLock = false,
    relockTimer: number | undefined,
    confirming = false,
    viewKey = '';
  let pick: Point = { x: 0, y: -0.824 };
  const locked = () => document.pointerLockElement === canvas;
  const inactive = (): boolean => paused || confirming || document.hidden || review.active;
  const clearRelock = () => {
    if (relockTimer !== undefined) {
      clearTimeout(relockTimer);
      relockTimer = undefined;
    }
  };
  const unlock = () => {
    wantedLock = false;
    clearRelock();
    if (locked()) document.exitPointerLock();
  };
  const match = new TableController(setup, {
    lag: (shot, mark) => worker.request('lag', { shot, mark }),
    plan: (turn) => worker.request('npc', turn),
    play: (balls, shot) => worker.request('play', { balls, shot }),
    save: (book) => {
      if (saveProblem) return;
      try {
        saved = archive.write(book);
      } catch (err) {
        saveError(err);
      }
    },
    approach: stage.walker.approach,
    rest: (balls, reset) => {
      if (reset) stage.walker.reset();
      stage.balls.rest(balls, reset);
    },
    begin: (record) => {
      hideNotice();
      cameras.reset();
      stage.balls.begin(record);
    },
    notice,
    broadcast: notice,
    unlock,
  });
  const session = match.stroke;
  const review = reviewDesk(
    stage,
    match,
    {
      lag: (shot, mark) => worker.request('lag', { shot, mark }),
      play: (balls, shot) => worker.request('play', { balls, shot }),
    },
    audio,
    () => {
      backToPlay();
      previous = performance.now();
    },
  );
  function replay() {
    if (!match.canReview || confirming || review.active) return;
    clearInput();
    layoutMenu(false);
    unlock();
    paused = false;
    $('veil').hidden = true;
    hideNotice();
    review.start(cameras.enabled);
  }
  $('watchReplay').onclick = replay;
  const layoutBtns = document.querySelectorAll<HTMLButtonElement>('[data-layout]');
  function layoutMenu(open: boolean) {
    $('layouts').hidden = !open;
    $('layout').setAttribute('aria-expanded', String(open));
  }
  let historyRevision = -1;
  function history(visible: boolean) {
    if (visible) {
      historyRevision = match.revision;
      $('history').querySelector('h2')!.textContent = match.game ? match.scoreText : '本桌记录';
      const list = $('history').querySelector('ol')!;
      const rows = match.reports.map(({ text, result, icons }) => {
        const item = document.createElement('li');
        const copy = document.createElement('span');
        copy.textContent = text;
        appendBallIcons(item, icons ?? result.balls, true);
        item.append(copy);
        return item;
      });
      if (!rows.length) {
        const empty = document.createElement('li');
        empty.textContent = '本桌还没有出杆';
        rows.push(empty);
      }
      list.replaceChildren(...rows);
      $('history').scrollTop = 0;
    }
    $('history').hidden = !visible;
  }
  function clearInput() {
    keys.clear();
    middle = false;
    session.cancel();
    session.peek(false);
    history(false);
    spinEnd = 0;
    audio.stop();
  }
  function captureMouse() {
    wantedLock = true;
    clearRelock();
    if (locked() || !canvas.requestPointerLock) return;
    try {
      void Promise.resolve(canvas.requestPointerLock()).catch(() => {
        // The browser may reject a re-lock during the context-menu/right-button
        // transition. The following mouseup/pointerlockchange retry owns it.
      });
    } catch {
      /* Middle drag fallback */
    }
  }
  function relockAfterBrowserExit() {
    if (!wantedLock || inactive() || !match.userInput || locked()) return;
    clearRelock();
    relockTimer = window.setTimeout(() => {
      relockTimer = undefined;
      if (wantedLock && !inactive() && match.userInput && !locked()) captureMouse();
    }, 80);
  }
  function displayMode(name: Mode) {
    viewKey = '';
    const title = name === 'duel' ? '八球对抗 · 马克' : LAYOUT_NAMES[name];
    $('layoutName').textContent = title;
    $('resetLabel').textContent = name === 'duel' ? '重新挑战' : '重摆';
    layoutBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layout === name)));
    if (name !== 'duel') notice(`${title}　·　已重新摆球`, 1800);
  }
  function reset(name: Mode, booting = false) {
    clearInput();
    layoutMenu(false);
    paused = confirming = false;
    $('veil').hidden = $('ruling').hidden = true;
    hideNotice();
    offeringSave = false;
    if (name === 'duel' && !booting && saved) {
      try {
        archive.clear();
        saved = null;
        saveProblem = '';
      } catch (err) {
        saveError(err);
      }
    }
    match.start(name);
    displayMode(name);
    canvas.focus();
  }
  function offerSave() {
    if (!saved || loadingSave) return;
    layoutMenu(false);
    clearInput();
    unlock();
    confirming = offeringSave = true;
    const data = saved;
    const practice = () => reset('drill');
    const fresh = () =>
      question('本机存档', '清除本桌记录并重新比球？', '当前对局、回放和累计比分会被清除。', [
        button('返回', offerSave),
        button('清除并重新挑战', () => reset('duel')),
      ]);
    const rejected = (error: unknown) => {
      loadingSave = false;
      question('本机存档', '暂时无法恢复', `${errorMessage(error)}。原记录未改动，可先进入练习台。`, [
        button('进入练习台', practice),
        button('重试', offerSave),
        button('重新挑战', fresh),
      ]);
    };
    const resume = async () => {
      if (loadingSave) return;
      loadingSave = true;
      question('本机存档', '正在复核对局', '逐杆核对球位与判罚，请稍候。', []);
      try {
        if (!(await match.resume(data))) throw Error('已切换球桌');
        loadingSave = offeringSave = false;
        if (match.game && !match.game.breaking)
          stage.balls.orient(rotations(match.clips, match.clips.length));
        displayMode('duel');
        backToPlay();
        if (match.game && !match.game.winner && !match.game.pending && !match.game.stall.offer) {
          const next = match.game.turn === 'npc' ? '马克的回合' : match.game.action;
          notice(`已续局　·　${next}`, 2450);
        }
      } catch (error) {
        rejected(error);
      }
    };
    try {
      const book = unpack(data, setup);
      const strokes = book.entries.filter((e) => e.op === 'strike').length;
      const stage =
        book.first || book.entries.at(-1)?.op === 'continue' || strokes
          ? `第 ${book.past.player + book.past.npc + 1} 局　·　已出杆 ${strokes} 次`
          : '首局比球';
      question(
        'CORNER POCKET　/　本机存档',
        '继续上次的对局？',
        `${stage}\n恢复时会复算已出杆的球路，未出杆的蓄力会取消。`,
        [button('继续对局', resume), button('重新挑战', fresh), button('先去练习', practice)],
      );
    } catch (error) {
      rejected(error);
    }
  }
  function advanceLag() {
    if (inactive() || match.screen !== 'lag-result') return;
    clearInput();
    canvas.focus();
    match.continueLag();
    if (match.userInput) captureMouse();
  }
  function backToPlay() {
    confirming = false;
    $('ruling').hidden = true;
    viewKey = '';
    previous = performance.now();
    canvas.focus();
    if (match.userInput && session.aiming) captureMouse();
  }
  function change(name: Mode) {
    if (inactive()) return;
    if (name === 'duel' && match.mode !== 'duel') {
      // The duel may have advanced in another tab while this tab was practising.
      // Only adopt its current checkpoint outside an active game.
      saved = archive.read();
      if (saved) {
        saveProblem = '';
        offerSave();
        return;
      }
    }
    if (name === 'duel' && match.game?.winner) {
      match.rematch();
      return;
    }
    if (
      match.mode !== 'duel' ||
      match.game?.winner ||
      (match.lag && !saved && match.screen === 'player' && session.phase === 'walk')
    ) {
      reset(name);
      return;
    }
    layoutMenu(false);
    clearInput();
    unlock();
    confirming = true;
    question(
      'CORNER POCKET',
      name === 'duel' ? '重新争夺开球权？' : '退出本局对抗？',
      name === 'duel'
        ? '本桌对局、回放和累计比分会清除。'
        : saved && !saveProblem
          ? '当前对局已保存在本机，按 4 可以回来。'
          : '离开后本局无法恢复。',
      [
        button('继续本局', backToPlay),
        button(name === 'duel' ? '重新挑战' : '切到练习台', () => reset(name)),
      ],
    );
  }
  function dialog(open: boolean, help = false, radio = false) {
    clearInput();
    layoutMenu(false);
    paused = open;
    $('veil').hidden = !open;
    $('veil').classList.toggle('musicOnly', open && radio);
    $('title').textContent = radio ? '球馆点唱机' : help ? '操作说明' : '已暂停';
    $('jukebox').hidden = help;
    $('cameraOption').hidden = help || radio;
    if (open) audio.setScene('room');
    $('instructions').hidden = !help;
    $('houseRules').hidden = !help;
    $('pauseActions').hidden = radio || help || match.mode !== 'duel';
    $('watchReplay').hidden = !match.canReview || radio || help;
    $('concede').hidden = !match.canConcede || help;
    $('matchScore').hidden = !match.game || radio || help;
    $('matchScore').textContent = match.scoreText;
    $('savedState').hidden = radio || help;
    $('savedState').textContent = saveProblem
      ? `自动保存不可用 · ${saveProblem}`
      : match.mode === 'duel'
        ? saved
          ? '已自动保存至本机'
          : '首次出杆后自动保存'
        : saved
          ? '练习不覆盖对抗存档，按 4 继续对局'
          : '练习不自动保存';
    $('fresh').textContent = match.game?.winner ? '再来一局' : '重新挑战';
    if (open) {
      unlock();
      $('veil').querySelector('.dialog')!.scrollTop = 0;
      $(help ? 'close' : 'resume').focus({ preventScroll: true });
    } else {
      previous = performance.now();
      if (!$('ruling').hidden) $('answers').querySelector('button')?.focus({ preventScroll: true });
      else canvas.focus();
      audio.wake();
      if (match.userInput && session.aiming) captureMouse();
    }
  }
  function toggleAim() {
    if (inactive() || session.overhead || !match.userInput) return;
    const prev = session.phase;
    const message = session.toggleAim();
    if (message) {
      notice(message);
      return;
    }
    if (session.phase === 'aim' && prev === 'walk') {
      hideNotice();
      captureMouse();
    } else if (session.phase === 'walk' && prev === 'aim') {
      // Standing up is still inside the active game. Keep pointer lock so the
      // cursor does not escape until the player explicitly presses Escape.
      captureMouse();
    }
  }
  function updatePreview(now: number) {
    if (
      inactive() ||
      !match.userInput ||
      previewBusy ||
      now - lastPreview < (session.phase === 'charging' ? 36 : 14)
    )
      return;
    const task = session.takePreview(now);
    if (!task) return;
    lastPreview = now;
    previewBusy = true;
    worker
      .request('preview', match.lag ? { ...task.data, balls: [task.data.balls[0]] } : task.data)
      .then((result) => {
        session.acceptPreview(task.id, result);
      })
      .catch((e) => {
        if (session.acceptPreview(task.id, null, e instanceof WorkerFault)) notice(errorMessage(e));
      })
      .finally(() => {
        previewBusy = false;
        // Coalesce high-rate mouse input. When the old reply was late, submit
        // the current pose directly instead of waiting one extra render frame.
        if (session.needsPreview) updatePreview(performance.now());
      });
  }
  function toggleSound() {
    audio.toggle();
    const action = audio.muted ? '开启声音' : '静音';
    $('sound').setAttribute('aria-pressed', String(audio.muted));
    $('sound').setAttribute('aria-label', action);
    $('sound').title = action + ' (M)';
    renderMusic();
  }
  const music = audio.music;
  for (const bus of ['room', 'effects', 'voice'] as const) {
    const control = $<HTMLInputElement>(bus + 'Volume');
    if (bus === 'room' && !window.AudioContext) {
      control.closest('label')!.hidden = true;
      continue;
    }
    const show = () => {
      control.value = String(audio.house.levels[bus]);
      $(bus + 'Level').textContent = control.value + '%';
    };
    show();
    control.oninput = () => {
      audio.house.setVolume(bus, control.valueAsNumber);
      show();
      audio.wake();
    };
  }
  const slider = $<HTMLInputElement>('musicVolume');
  function renderMusic() {
    const playing = music.status === 'playing' && !audio.muted;
    const active =
      music.enabled && music.volume > 0 && music.status !== 'failed' && music.status !== 'blocked';
    $('jukebox').classList.toggle('spinning', playing);
    $('radio').classList.toggle('playing', playing);
    $('musicToggle').setAttribute('aria-label', active ? '暂停音乐' : '播放音乐');
    $('musicToggle').setAttribute('aria-pressed', String(active));
    $('musicTitle').textContent = music.current.title;
    $('musicMeta').textContent = `Kevin MacLeod　/　${music.current.style}`;
    $('musicNumber').textContent = String(music.position).padStart(2, '0');
    $('musicStatus').textContent = audio.muted
      ? '全局静音 · M 开启'
      : music.status === 'failed'
        ? '音乐不可用，点击播放重试'
        : music.status === 'blocked'
          ? '点击播放继续'
          : !active
            ? '音乐已暂停'
            : playing
              ? '正在播放'
              : '准备播放';
    slider.value = String(music.volume);
    $('musicLevel').textContent = `${music.volume}%`;
  }
  function toggleMusic() {
    music.toggle();
    audio.wake();
  }
  function skipMusic(direction: 1 | -1) {
    music.skip(direction);
    audio.wake();
  }
  music.onChange = renderMusic;
  renderMusic();
  $('radio').onclick = () => {
    audio.wake();
    dialog(true, false, true);
  };
  $('musicToggle').onclick = toggleMusic;
  $('musicPrev').onclick = () => skipMusic(-1);
  $('musicNext').onclick = () => skipMusic(1);
  slider.oninput = () => {
    music.setVolume(slider.valueAsNumber);
    audio.wake();
  };
  $('veil').addEventListener('click', (e) => {
    if (e.target === $('veil') && $('veil').classList.contains('musicOnly')) dialog(false);
  });
  // Music may start on the first meaningful gesture, never as a page-load side effect.
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!(e.target as Element).closest('#sound,#jukebox')) audio.wake();
    },
    { capture: true },
  );
  $('layout').onclick = () => layoutMenu($('layouts').hidden);
  layoutBtns.forEach((b) => (b.onclick = () => change(b.dataset.layout as Mode)));
  $('sound').onclick = toggleSound;
  $('standAction').onclick = () => {
    audio.wake();
    canvas.focus();
    toggleAim();
  };
  $('full').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      notice('当前浏览器不允许全屏');
    }
  };
  $('help').onclick = () => dialog(true, true);
  $('resume').onclick = $('close').onclick = () => dialog(false);
  $('concede').onclick = () => {
    if (!paused || !match.canConcede) return;
    paused = false;
    confirming = true;
    $('veil').hidden = true;
    question(match.scoreText, '确认本局认输？', '本局将判马克胜，下一局由马克开球。', [
      button('继续本局', backToPlay),
      button('确认认输', () => {
        match.concede();
        backToPlay();
      }),
    ]);
  };
  $('fresh').onclick = () => {
    paused = false;
    $('veil').hidden = true;
    change('duel');
  };
  $('practice').onclick = () => {
    paused = false;
    $('veil').hidden = true;
    change('drill');
  };
  document.addEventListener('mousedown', (e) => {
    if (!(e.target as Element).closest('.modes')) layoutMenu(false);
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const panel = paused
        ? $('veil')
        : confirming
          ? $('answers')
          : review.active
            ? $('reviewDeck')
            : null;
      e.preventDefault();
      if (panel) {
        stepFocus(panel, e.shiftKey);
        return;
      }
    }
    if (!paused && !review.active && !$('ruling').hidden && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        stepFocus($('answers'), e.code === 'ArrowLeft');
        e.preventDefault();
        return;
      }
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
    if (review.active) {
      if (e.code === 'KeyM') toggleSound();
      else review.key(e);
      return;
    }
    if (offeringSave) {
      if (e.code === 'Escape' && !loadingSave) reset('drill');
      return;
    }
    if (e.code === 'Escape') {
      // Escape is the only intentional way out of the immersive pointer-lock
      // state. Cancel any browser-exit retry before opening the pause UI.
      unlock();
      if (confirming) backToPlay();
      else if (!$('layouts').hidden) layoutMenu(false);
      else dialog(!paused);
      return;
    }
    if (confirming) return;
    if (e.code === 'KeyP' && match.canReview) {
      e.preventDefault();
      replay();
      return;
    }
    if (e.code === 'KeyM') {
      toggleSound();
      return;
    }
    if (e.code === 'KeyJ') {
      toggleMusic();
      return;
    }
    if (e.code === 'KeyN') {
      skipMusic(1);
      return;
    }
    if (!paused && !document.hidden) audio.wake();
    if (e.code === 'KeyH') {
      dialog(!paused, true);
      return;
    }
    if (inactive()) return;
    if (e.code === 'Tab') {
      e.preventDefault();
      history(true);
      return;
    }
    if (e.code === 'Space' && session.phase === 'follow' && session.record && !match.lag) {
      e.preventDefault();
      cameras.skip(session.record);
      return;
    }
    if (e.code === 'Space' && match.screen === 'approach') {
      e.preventDefault();
      match.skipApproach();
      return;
    }
    if (e.code === 'Space' && match.screen === 'lag-result') {
      e.preventDefault();
      advanceLag();
      return;
    }
    if (e.code === 'KeyR') {
      change(match.mode);
      return;
    }
    if (/^Digit[1-4]$/.test(e.code)) {
      change((['drill', 'straight', 'break', 'duel'] as const)[Number(e.code.slice(-1)) - 1]);
      return;
    }
    if (!match.userInput) return;
    const tip = keys.has('KeyF');
    const delta = nudge(e.code, tip);
    if (delta && session.phase === 'aim' && !session.overhead) {
      e.preventDefault();
      session.clearSight();
      const message = session.move(delta.dx, delta.dy, !tip || e.shiftKey, tip);
      if (message) notice(message, 1100);
      updatePreview(performance.now());
      return;
    }
    keys.add(e.code);
    if (e.code === 'KeyQ') {
      match.defend();
      return;
    }
    if (e.code === 'KeyV') session.peek(true);
    if (e.code === 'KeyB') match.reconsider('place');
    if (e.code === 'KeyC') match.reconsider('call');
  });
  window.addEventListener(
    'wheel',
    (e) => {
      // Pointer lock keeps the cursor over the canvas even when the log is visible.
      if (!locked() || $('history').hidden || inactive()) return;
      e.preventDefault();
      $('history').scrollTop += e.deltaY * (e.deltaMode === 1 ? 22 : 1);
    },
    { passive: false },
  );
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'KeyV') session.peek(false);
    if (e.code === 'Tab') history(false);
    if (e.code === 'KeyF') spinEnd = performance.now() + 1300;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    if (inactive() || session.overhead) return;
    e.preventDefault();
    canvas.focus();
    audio.wake();
    if (match.screen === 'place' && e.button === 0) {
      pick = stage.tablePoint(e);
      if (canPlace(session.balls, pick, match.game!.hand!)) match.place(pick);
      else notice('请放在允许区域内，并避开其他球', 1600);
      return;
    }
    if (!match.userInput) return;
    if (e.button === 2) toggleAim();
    else if (e.button === 1) {
      middle = true;
      dragged = 0;
    } else if (e.button === 0) {
      if (session.phase === 'walk') {
        if (!match.lag) captureMouse();
      } else {
        const message = session.press(performance.now());
        if (message) notice(message);
      }
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (inactive() || !match.userInput) return;
    if (e.button === 0) match.release(performance.now());
    if (e.button === 2 && session.phase === 'walk' && wantedLock && !locked()) captureMouse();
    if (e.button === 1) {
      if (middle && dragged < 3) {
        session.center();
        spinEnd = performance.now() + 1100;
      }
      middle = false;
    }
  });
  window.addEventListener('mousemove', (e) => {
    if (inactive()) return;
    if (match.screen === 'place') {
      pick = stage.tablePoint(e);
      return;
    }
    if (
      (match.lag && session.phase === 'walk') ||
      !match.userInput ||
      (!locked() && !middle) ||
      (e.movementX === 0 && e.movementY === 0)
    )
      return;
    if (middle) dragged += Math.hypot(e.movementX, e.movementY);
    const message = session.move(e.movementX, e.movementY, e.shiftKey, keys.has('KeyF'));
    if (message) notice(message, 1100);
    if (session.phase === 'aim') updatePreview(performance.now());
  });
  document.addEventListener('pointerlockchange', () => {
    if (locked()) {
      if (!wantedLock) document.exitPointerLock();
      return;
    }
    if (!wantedLock) return;
    if (inactive() || !match.userInput) return;
    relockAfterBrowserExit();
  });
  document.addEventListener('pointerlockerror', () => {
    if (wantedLock && !inactive() && match.userInput) relockAfterBrowserExit();
    else notice('鼠标未锁定，可按住中键拖动瞄准');
  });
  window.addEventListener('pointercancel', clearInput);
  canvas.addEventListener('mouseleave', () => {
    if (!locked()) {
      middle = false;
      session.cancel();
    }
  });
  window.addEventListener('focus', () => audio.setFocus(!document.hidden));
  window.addEventListener('pagehide', () => audio.setFocus(false));
  window.addEventListener('pageshow', () => audio.setFocus(!document.hidden && document.hasFocus()));
  window.addEventListener('blur', () => {
    audio.setFocus(false);
    review.pause();
    clearInput();
    // Clicking a ruling/action button (for example, “开始第一局” after the
    // lag result) can blur the window before its click handler runs. Do not
    // open the pause dialog in that transition; otherwise inactive() blocks
    // the very action that should advance the match.
    if (!$('ruling').hidden) return;
    if ((session.phase !== 'walk' || match.screen !== 'player') && !inactive()) dialog(true);
  });
  document.addEventListener('visibilitychange', () => {
    audio.setFocus(!document.hidden && document.hasFocus());
    if (document.hidden) review.pause();
    clearInput();
    previous = performance.now();
  });
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    clearInput();
    paused = true;
    fail('图形设备连接中断，请重新载入');
  });
  const tipName = $('tipName');
  const forceBar = $('force');
  $('power').style.setProperty('--rebound', `${charge.edge * 100}%`);
  const spinDot = $('spin').querySelector('i')!;
  function overlays(state: string) {
    const key = `${state}-${match.screen}-${match.revision}-${match.game?.safety}-${innerWidth}-${innerHeight}`;
    if (viewKey === key) return;
    viewKey = key;
    const g = match.game;
    game.dataset.state = state;
    game.dataset.phase = match.screen;
    $('powerText').textContent = state === 'charging' ? '松开左键出杆' : '按住左键蓄力';
    const lag = match.lag;
    game.toggleAttribute('data-lag', !!lag);
    $('lagInfo').hidden = !lag || match.screen === 'error';
    if (lag) {
      $('lagTitle').textContent = lag.attempt === 1 ? '首局比球' : `重新比球 · 第 ${lag.attempt} 次`;
      $('lagHint').textContent =
        state === 'follow' || state === 'overhead' || lag.result
          ? '开球端在左　·　回球离左侧短库越近越好'
          : state === 'walk'
            ? '各碰一次远端底库，回球离开球端短库更近者先开球。'
            : '松开左键同时出杆　·　别越过中线或碰侧库';
    }
    $('duelInfo').hidden = state !== 'opponent' && match.screen !== 'thinking' && state !== 'approach';
    $('actorLine').textContent =
      match.screen === 'thinking'
        ? '观察台面'
        : state === 'approach'
          ? '绕台就位　·　空格跳过'
          : g?.called
            ? `黑八 · ${POCKET_NAMES[g.called]}`
            : g?.safety
              ? '本杆声明防守'
              : '准备击球';
    $('ruling').hidden = true;
    const actions = $('actions');
    actions.replaceChildren();
    actions.hidden = true;
    $('defending').hidden = !g?.safety || !match.userInput || session.overhead;
    $('defending').textContent = state === 'charging' ? '本杆防守' : '本杆防守　·　Q 取消';
    if (match.screen === 'error') {
      question('TABLE 01', '这一杆没有结算', match.error, [
        button('重试', () => match.retry()),
        button('返回练习台', () => reset('drill')),
      ]);
      return;
    }
    if (lag?.result) {
      question('首局比球', lagTitle(lag.result), '', [
        button(lag.result.winner ? '开始第一局' : '重新比球', advanceLag),
      ]);
      $('ruling').classList.add('lagResult');
      for (const actor of ['player', 'npc'] as const) {
        const score = document.createElement('span');
        appendBallIcons(score, [actor === 'player' ? 0 : 16]);
        score.append(`${playerName(actor)} ${lagScore(lag.result[actor])}`);
        $('rulingBody').append(score);
      }
      return;
    }
    if (!g) return;
    const tip = (heading: string, text: string) => {
      const bar = document.createElement('div'),
        strong = document.createElement('strong');
      bar.className = 'tip';
      strong.textContent = heading;
      bar.append(strong, document.createTextNode(text));
      actions.append(bar);
      actions.hidden = false;
      return bar;
    };
    const result = g.lastBroadcast;
    if (match.screen === 'deadlock') {
      question(
        match.scoreText,
        '马克提议重摆',
        `${result.tone === 'foul' ? result.event + '。' : ''}连续六次上手未进球，球位重复。重摆不计胜负，由${playerName(g.opener)}开球。`,
        [
          button('同意重摆', () => match.resolveStall(true)),
          button('各再打三次', () => match.resolveStall(false)),
        ],
        result.balls,
      );
    } else if (match.screen === 'end' && g.winner) {
      question(
        `${match.scoreText}　/　${g.shots} 杆`,
        result.next ?? g.action,
        `${result.event}，下一局由${playerName(g.winner)}开球`,
        [
          button('再来一局', () => match.rematch()),
          button('重新挑战', () => reset('duel')),
          button('返回练习台', () => reset('drill')),
        ],
        result.balls,
      );
    } else if (match.screen === 'choose' && g.pending) {
      question(
        'TABLE 01',
        result.next ?? g.pending.title,
        result.event,
        g.pending.options.map((choice) => {
          const option = button(choiceText[choice], () => match.choose(choice));
          if (choice === 'solid' || choice === 'stripe') option.dataset.group = choice;
          return option;
        }),
        result.balls,
      );
    } else if (state === 'place') {
      const bar = tip(
        g.action,
        g.hand === 'head' ? '在左侧开球线后点击放球，击打线后球须先越线' : '移动鼠标选择球位，点击放球',
      );
      for (const id of g.headSpotOptions)
        bar.append(button(`复位 ${id} 号球`, () => match.requestSpot(id)));
    } else if (state === 'call') {
      tip('黑八指袋', '点击你要打进的袋口');
      setup.geometry.pockets.forEach(({ center }, i) => {
        const id = OB_POCKETS[i];
        const b = button('8', () => match.call(id));
        b.className = 'pocket';
        b.title = POCKET_NAMES[id];
        b.setAttribute('aria-label', b.title);
        Object.assign(b.style, stage.screenPoint(center));
        actions.append(b);
      });
    } else if (state === 'walk' && (g.called || g.hand)) {
      const bar = tip(g.called ? `黑八 · ${POCKET_NAMES[g.called]}` : '自由球已放置', '');
      if (g.called) bar.append(button('C 改指袋', () => match.reconsider('call')));
      if (g.hand) bar.append(button('B 重新摆球', () => match.reconsider('place')));
    }
  }
  let lastReaction: Reaction | null = null;
  function hud(now: number) {
    if (!$('history').hidden && historyRevision !== match.revision) history(true);
    const reaction = match.reaction;
    if (lastReaction !== reaction) {
      lastReaction = reaction;
      $('quip').hidden = !reaction;
      if (reaction) {
        $('quipText').textContent = script[reaction.line][0];
        audio.speak(reaction.line);
      } else audio.hush();
    }
    const state = match.userInput
      ? session.view
      : match.watching
        ? 'opponent'
        : match.screen === 'rolling'
          ? session.phase
          : match.screen;
    overlays(state);
    const { tipRight, tipUp } = session.aim;
    $('spin').hidden =
      !session.aiming || session.overhead || !(keys.has('KeyF') || now < spinEnd || tipRight || tipUp);
    if (!$('spin').hidden) {
      const name = tipLabel(session.aim);
      if (tipName.textContent !== name) tipName.textContent = name;
      $('spin').classList.toggle('adjusting', keys.has('KeyF') && session.phase === 'aim');
      spinDot.style.left = `${50 + tipRight * 50}%`;
      spinDot.style.top = `${50 - tipUp * 50}%`;
    }
    forceBar.style.transform = `scaleX(${session.power})`;
    $('power').classList.toggle('feather', session.phase === 'charging' && session.power >= charge.edge);
  }
  let drawnGuide: Preview | undefined;
  function frame(now: number) {
    const dt = Math.max(0, Math.min(0.25, (now - previous) * 0.001));
    previous = now;
    if (review.active) {
      if (!document.hidden) review.frame(dt);
      requestAnimationFrame(frame);
      return;
    }
    if (inactive()) {
      requestAnimationFrame(frame);
      return;
    }
    const old = session.feet;
    if (match.userInput && !match.lag && session.view === 'walk')
      session.feet = walkPosition(
        old,
        session.white,
        session.look,
        keys,
        Math.min(0.05, dt),
        stage.walker.point,
      );
    const walking = old.x !== session.feet.x || old.y !== session.feet.y;
    const impact = match.tick(now, dt);
    const striking = session.phase === 'stroke' || (session.phase === 'follow' && session.time < 0.74);
    audio.setScene(
      striking
        ? 'impact'
        : session.phase === 'follow'
          ? 'rolling'
          : session.aiming || match.watching
            ? 'sighting'
            : 'room',
    );
    updatePreview(now);
    if (impact) audio.strike(impact, match.lag ? -0.51 : session.white.x * 0.55, match.lag?.mark.power);
    const record = session.record;
    if (session.phase === 'follow' && record) {
      const t = Math.min(record.duration, session.time);
      const origin = record.events[session.cursor]?.t ?? 0;
      while (session.cursor < record.events.length && record.events[session.cursor].t <= t) {
        const e = record.events[session.cursor++];
        const cluster = breakCluster(
          record,
          session.cursor - 1,
          match.game?.breaking ?? (match.mode === 'break' && match.clips.length === 1),
        );
        audio.impact(e, Math.min(0.045, e.t - origin), cluster);
      }
      const rolling = stage.balls.sample(record, session.time);
      audio.rolling(session.time >= record.duration ? 0 : rolling.speed, rolling.pan);
      match.finish();
    }
    const interactive = match.screen === 'place' || match.screen === 'call';
    const playing = session.phase === 'follow' ? session.record : null;
    const trackingShot = playing ? cameras.follows(playing) : cameras.enabled;
    $('wideHint').hidden = !playing || !trackingShot || session.time < 0.27;
    const follow =
      record && session.phase === 'follow' && trackingShot
        ? followThrough(record, session.aim, session.power, session.time)
        : null;
    const opponent = match.watching || !!((impact || follow !== null) && match.plan);
    const view: View =
      match.lag && (match.lag.result || (session.phase === 'follow' && !impact))
        ? 'overhead'
        : match.screen === 'approach'
          ? 'approach'
          : opponent
            ? 'opponent'
            : interactive
              ? 'overhead'
              : match.screen === 'thinking' ||
                  match.screen === 'end' ||
                  match.screen === 'choose' ||
                  match.screen === 'deadlock' ||
                  match.screen === 'error'
                ? 'follow'
                : impact || follow !== null
                  ? 'aim'
                  : session.view;
    const hand = match.game?.hand;
    const sight = match.userInput ? session.sight(now) : null;
    if (sight && drawnGuide !== sight.guide) {
      stage.guide.set(sight.guide, session.balls);
      drawnGuide = sight.guide;
    }
    const markWalking = stage.render(
      {
        view,
        reaction: match.reaction,
        record: playing ?? undefined,
        elapsed: session.time,
        tracking: trackingShot,
        thinking: match.screen === 'thinking',
        lag: match.lag
          ? { mark: match.lag.mark, draw: match.lagDraw, result: match.lag.result }
          : undefined,
        balls: session.balls,
        feet: session.feet,
        look: session.look,
        tilt: session.tilt,
        walking,
        white: session.balls.find((b) => !b.id) ?? { id: 0, x: 0, y: 0 },
        aim: match.plan?.shot ?? sight?.aim ?? session.aim,
        elevation: match.plan?.elevation ?? sight?.guide.elevation ?? session.elevation,
        draw: follow ?? (opponent ? match.npcDraw : session.draw),
        loweringCue: session.phase === 'aim',
        showGuide: !!sight,
        interactive,
        approachTime: match.screen === 'approach' ? match.elapsed : undefined,
        npcTime: opponent || (playing && match.plan) ? match.elapsed : undefined,
        placing:
          match.screen === 'place' && hand
            ? { point: pick, ok: canPlace(session.balls, pick, hand), head: hand === 'head' }
            : undefined,
      },
      dt,
    );
    audio.movement(dt, walking, markWalking);
    hud(now);
    requestAnimationFrame(frame);
  }
  reset('duel', true);
  frame(performance.now());
  if (saved) offerSave();
  $('loading').hidden = true;
}
void boot().catch(fail);
