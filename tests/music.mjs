import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { MediaClips } from '../src/game/mix.ts';
import { Jukebox, defaultLevel, duck } from '../src/game/jukebox.ts';

const tracks = [
  ['shuffle', 'George Street Shuffle', 'USUAN1300035'],
  ['c-funk', 'C-Funk', 'USUAN1100001'],
  ['hep-cats', 'Hep Cats', 'USUAN1500022'],
].map(([file, title, id]) => ({ url: file + '.mp3', title, id }));
const file = (path) => readFileSync(new URL('../' + path, import.meta.url));
function driver(storage) {
  const loads = [],
    mix = [];
  const player = {
    paused: true,
    ended: false,
    time: 0,
    error: null,
    plays: 0,
    set src(url) {
      loads.push(url);
      this.ended = false;
      this.time = 0;
      this.error = null;
    },
    async play() {
      this.plays++;
      this.paused = false;
    },
    pause() {
      this.paused = true;
    },
    finish() {
      this.ended = true;
      this.paused = true;
      this.onended();
    },
    fail() {
      this.error = { code: 4 };
      this.onerror();
    },
  };
  const context = {
    currentTime: 0,
    bindings: 0,
    createGain() {
      return {
        context,
        gain: {
          setTargetAtTime(value, _, time) {
            mix.push({ value, time });
          },
          cancelScheduledValues() {},
          setValueAtTime() {},
        },
        connect() {},
      };
    },
    createMediaElementSource(source) {
      assert.equal(source, player);
      this.bindings++;
      return { connect: (node) => node };
    },
  };
  const deck = new Jukebox(tracks, player, storage);
  return { player, context, mix, loads, deck, unlock: () => deck.unlock(context, {}) };
}

test('music: MP3s are locally bundled with identity, license and attribution in both versions', () => {
  const credits = file('public/licenses/CREDITS.md').toString(),
    help = file('index.html').toString(),
    playlist = file('src/game/radio.ts').toString();
  for (const t of tracks) {
    const mp3 = file('src/music/' + t.url);
    assert.equal(mp3.toString('ascii', 0, 3), 'ID3');
    assert.ok(mp3.length > 1_850_000);
    for (const value of [t.title, t.id, 'Kevin MacLeod', 'creativecommons.org/licenses/by/4.0/']) {
      assert.ok(mp3.subarray(0, 1024).includes(value), value);
      assert.ok(credits.includes(value));
      assert.ok(help.includes(value));
    }
    assert.ok(playlist.includes(t.url) && playlist.includes(t.id));
  }
});
test('music: user gesture binds a single streaming element and only one song loads at a time', async () => {
  const { player, deck, context, loads, unlock } = driver();
  assert.equal(player.preload, 'none');
  assert.ok(player.paused);
  assert.equal(loads.length, 0);
  unlock();
  unlock();
  await flush();
  unlock();
  assert.equal(context.bindings, 1);
  assert.equal(player.plays, 1);
  assert.equal(deck.status, 'playing');
  assert.deepEqual(loads, ['shuffle.mp3']);
  player.finish();
  await flush();
  assert.equal(deck.position, 2);
  deck.skip(1);
  await flush();
  player.finish();
  await flush();
  assert.equal(deck.position, 1);
  deck.skip(-1);
  await flush();
  assert.equal(deck.position, 3);
  assert.equal(context.bindings, 1);
  assert.deepEqual(loads, ['shuffle.mp3', 'c-funk.mp3', 'hep-cats.mp3', 'shuffle.mp3', 'hep-cats.mp3']);
});
test('music: duck on stance and impact, recover after rolling, no repeated scheduling per frame', async () => {
  const { deck, mix, unlock } = driver();
  unlock();
  await flush();
  const rate = defaultLevel / 100;
  for (const scene of ['sighting', 'impact', 'rolling', 'room']) {
    const before = mix.length;
    for (let i = 0; i < 120; i++) deck.setScene(scene);
    assert.equal(mix.length, before + 1);
    assert.equal(mix.at(-1).value, rate * duck[scene]);
  }
  assert.ok(duck.impact < duck.sighting && duck.sighting < duck.rolling && duck.rolling < duck.room);
  assert.ok(mix[2].time < mix.at(-1).time);
});
test('music: focus, master mute and independent music pause do not overwrite one another or rewind', async () => {
  const { deck, player, loads, unlock } = driver();
  unlock();
  await flush();
  player.time = 51;
  deck.setFocus(false);
  assert.ok(player.paused);
  deck.setMuted(true);
  deck.setFocus(true);
  assert.ok(player.paused);
  deck.setMuted(false);
  await flush();
  assert.ok(!player.paused);
  deck.toggle();
  deck.setMuted(true);
  deck.setMuted(false);
  assert.ok(player.paused);
  deck.toggle();
  await flush();
  assert.ok(!player.paused);
  assert.equal(player.time, 51);
  assert.equal(loads.length, 1);
});
test('music: selected track, paused state and level survive a reload; unavailable storage is optional', async () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key), setItem: (k, v) => store.set(k, v) };
  const a = driver(storage);
  a.unlock();
  a.deck.setVolume(24);
  a.deck.skip(1);
  a.deck.toggle();
  await flush();
  const b = driver(storage);
  b.unlock();
  await flush();
  assert.equal(b.deck.position, 2);
  assert.equal(b.deck.volume, 24);
  assert.equal(b.loads.length, 0);
  assert.ok(b.player.paused);
  b.deck.toggle();
  await flush();
  assert.deepEqual(b.loads, ['c-funk.mp3']);
  b.deck.setVolume(0);
  assert.ok(b.player.paused);
  b.deck.toggle();
  await flush();
  assert.equal(b.deck.volume, defaultLevel);
  const denied = () => {
    throw Error('storage denied');
  };
  const c = driver({ getItem: denied, setItem: denied });
  c.deck.setVolume(180);
  assert.equal(c.deck.volume, 100);
  c.unlock();
  await flush();
  assert.equal(c.deck.status, 'playing');
});
test('music: stale play promises cannot revive a paused track, failures skip once and allow explicit retry', async () => {
  const { deck, player, loads, unlock } = driver();
  const p = Promise.withResolvers(),
    play = player.play;
  player.play = () => p.promise;
  unlock();
  deck.toggle();
  p.resolve();
  await flush();
  assert.equal(deck.status, 'idle');
  assert.ok(player.paused);
  player.play = play;
  deck.toggle();
  await flush();
  for (let i = 0; i < 3; i++) {
    player.fail();
    await flush();
  }
  assert.equal(loads.length, 3);
  assert.equal(deck.status, 'failed');
  unlock();
  assert.equal(loads.length, 3);
  deck.toggle();
  await flush();
  assert.equal(deck.status, 'playing');
  assert.equal(loads.length, 4);
});
test('music: plain media playback retains manual volume, ducking, focus and one streaming source without Web Audio', async () => {
  const { deck, context, loads, player, unlock } = driver();
  deck.setVolume(24);
  deck.setScene('sighting');
  assert.equal(loads.length, 0);
  deck.unlockElement();
  deck.unlockElement();
  await flush();
  assert.equal(deck.status, 'playing');
  assert.equal(player.volume, 0.24 * duck.sighting);
  assert.equal(player.plays, 1);
  deck.setScene('impact');
  assert.equal(player.volume, 0.24 * duck.impact);
  deck.setFocus(false);
  assert.equal(player.volume, 0);
  assert.ok(player.paused);
  deck.setFocus(true);
  await flush();
  assert.equal(player.volume, 0.24 * duck.impact);
  unlock();
  assert.equal(context.bindings, 0);
  assert.equal(loads.length, 1);
  deck.setMuted(true);
  deck.skip(1);
  assert.equal(loads.length, 1);
  assert.ok(player.paused);
  deck.setMuted(false);
  await flush();
  assert.deepEqual(loads, ['shuffle.mp3', 'c-funk.mp3']);
  deck.toggle();
  assert.ok(player.paused);
  assert.equal(deck.status, 'idle');
});
test('music: a stalled inline fallback can be retried without reacting to the old play promise', async () => {
  const { player } = driver();
  const pending = Promise.withResolvers();
  const play = player.play;
  player.play = () => pending.promise;
  const deck = new Jukebox([{ ...tracks[0], url: 'data:audio/mpeg;base64,AA==' }], player);
  deck.unlockElement();
  player.readyState = 0;
  player.onstalled();
  assert.equal(deck.status, 'failed');
  pending.resolve();
  await flush();
  assert.equal(deck.status, 'failed');
  player.play = play;
  deck.toggle();
  await flush();
  assert.equal(deck.status, 'playing');
});
test('media-only contacts: bounded polyphony, silence stalled clips and stop on pause', async (t) => {
  const clips = new MediaClips(),
    played = [];
  const saved = globalThis.Audio;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    globalThis.Audio = class {
      play() {
        played.push(this);
        return this.src === 'stalled' ? new Promise(() => {}) : Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    };
    clips.play('stalled', 0.7, 1);
    assert.equal(clips.play('muted', 0, 1), undefined);
    for (let i = 0; i < 8; i++) clips.play('click', 1.2, 0.97);
    await flush();
    assert.equal(played.length, 6);
    assert.equal(played[1].volume, 1);
    t.mock.timers.tick(350);
    assert.equal(played[0].paused, true);
    assert.ok(!played[1].paused);
    const voice = clips.play('voice', 0.5, 1);
    assert.ok(voice);
    voice.stop();
    assert.ok(played[6].paused);
    clips.stop();
    assert.ok(played.every((v) => v.paused));
  } finally {
    if (saved) globalThis.Audio = saved;
    else delete globalThis.Audio;
  }
});
