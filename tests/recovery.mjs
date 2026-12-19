import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { initSync } from '../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../src/game/physicsClient.ts';
import { MatchClient, WorkerFault } from '../src/game/matchClient.ts';
import { TableController } from '../src/game/controller.ts';
import { pack, restore } from '../src/game/journal.ts';

initSync({
  module: readFileSync(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)),
});
const engine = createEngine(),
  setup = engine.setup();
const shot = { yaw: 0, tipRight: 0, tipUp: 0, power: 0.55 };
function harness() {
  const list = [];
  const client = new MatchClient(() => {
    const w = {
      calls: [],
      closed: false,
      postMessage(msg) {
        this.calls.push(structuredClone(msg));
      },
      terminate() {
        this.closed = true;
      },
      answer(index, payload) {
        this.onmessage({ data: { id: this.calls[index].id, ...payload } });
      },
      crash() {
        this.onerror({ preventDefault() {} });
      },
    };
    list.push(w);
    return w;
  });
  return { list, client };
}
test('a failed transport resends only unresolved frozen inputs, in order; a dead worker cannot complete them', async () => {
  const { list, client } = harness();
  const init = client.request('setup', null);
  list[0].answer(0, { result: setup });
  await init;
  const input = { balls: structuredClone(setup.rack), shot: { ...shot } };
  const one = client.request('preview', input),
    two = client.request('play', input);
  input.shot.power = 0.99;
  input.balls.length = 0;
  list[0].crash();
  assert.ok(list[0].closed);
  assert.deepEqual(list[1].calls, list[0].calls.slice(1));
  list[0].answer(1, { error: 'late' });
  list[0].onmessageerror();
  assert.equal(list.length, 2);
  const r = engine.play(setup.rack, shot);
  list[1].answer(1, { result: r });
  list[1].answer(0, { result: r.guide });
  assert.deepEqual(await one, r.guide);
  assert.equal(await two, r);
});
test('retry budget is per job, ordinary pose errors do not cause retries, and a new request can reconnect', async () => {
  const { list, client } = harness();
  const bad = client.request('preview', { balls: [], shot });
  list[0].answer(0, { error: 'invalid' });
  await assert.rejects(bad, /invalid/);
  assert.equal(list.length, 1);
  const p = client.request('setup', null);
  list[0].answer(1, { fault: 'init' });
  const later = client.request('setup', null);
  list[1].onmessageerror();
  await assert.rejects(p, WorkerFault);
  assert.equal(list.length, 3);
  assert.deepEqual(list[2].calls, [list[1].calls[1]]);
  list[2].crash();
  await assert.rejects(later, WorkerFault);
  assert.equal(list.length, 3);
  const fresh = client.request('setup', null);
  list[3].answer(0, { result: setup });
  assert.equal(await fresh, setup);
  const unavailable = new MatchClient(() => {
    throw Error('unavailable');
  });
  await assert.rejects(unavailable.request('setup', null), WorkerFault);
});
test('a stalled worker is terminated, not left blocking new inputs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { list, client } = harness();
  const promise = client.request('setup', null);
  t.mock.timers.tick(15000);
  assert.equal(list.length, 2);
  assert.ok(list[0].closed);
  t.mock.timers.tick(15000);
  await assert.rejects(promise, WorkerFault);
  assert.ok(list[1].closed);
  assert.equal(list.length, 2);
});
for (const mode of ['practice', 'lag', 'duel'])
  test(`${mode}: after a repeated interruption, manual retry preserves the shot and commits only once`, async () => {
    const saves = [],
      attempts = [];
    const tryOnce = async (method, ...args) => {
      attempts.push(structuredClone(args));
      if (attempts.length === 1) throw new WorkerFault('interrupted');
      return engine[method](...args);
    };
    const c = new TableController(setup, {
      rest() {},
      begin() {},
      unlock() {},
      notice() {},
      save: (book) => saves.push(pack(book)),
      plan() {
        throw Error('unwanted planning');
      },
      play: (...args) => tryOnce('play', ...args),
      lag: (...args) => tryOnce('lag', ...args),
    });
    c.start(mode === 'practice' ? 'straight' : 'duel', mode === 'duel' ? 'player' : undefined, 671);
    const s = c.stroke;
    s.toggleAim();
    s.move(9, -36, false, true);
    const preview = s.takePreview();
    s.acceptPreview(preview.id, null, true);
    assert.equal(s.press(0), undefined);
    c.release(716);
    await flush();
    assert.equal(c.screen, 'error');
    assert.equal(c.clips.length, 0);
    assert.equal(saves.length, 0);
    c.retry();
    c.retry();
    await flush();
    assert.equal(c.screen, 'rolling');
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[0], attempts[1]);
    let contacts = 0;
    for (let i = 0; i < 1700 && c.screen === 'rolling'; i++) {
      if (c.tick(i * 20, 0.02)) contacts++;
      c.finish();
    }
    assert.equal(contacts, 1);
    assert.equal(c.clips.length, 1);
    assert.notEqual(c.screen, 'error');
    assert.equal(saves.length, mode === 'practice' ? 0 : 1);
    if (saves.length) {
      const r = await restore(saves[0], setup, engine);
      assert.equal(r.clips.length, 1);
      assert.deepEqual(r.game, c.game);
      assert.deepEqual(r.lag, c.lag);
    }
  });
