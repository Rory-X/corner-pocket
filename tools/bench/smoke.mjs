// Opt-in release checks. Run against the actual dist/ and offline file, not the
// instrumented benchmark bundle. Each case gets an empty local profile.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { preview } from 'vite';
import child from 'node:child_process';

const [target, kind = 'both'] = process.argv.slice(2);
assert.ok(['chrome', 'msedge', 'firefox', 'webkit'].includes(target));
assert.ok(['web', 'offline', 'both'].includes(kind));
// Apply windowsHide to browser helpers in this CLI only. Never focus a user tab.
if (process.platform === 'win32') {
  const spawn = child.spawn;
  child.spawn = (file, args, options) => spawn(file, args, { ...options, windowsHide: true });
}
const pw = await import(
  process.env.CP_PLAYWRIGHT ? pathToFileURL(process.env.CP_PLAYWRIGHT).href : 'playwright-core'
);
const browser =
  target === 'firefox'
    ? await pw.firefox.launch({ headless: true, firefoxUserPrefs: { 'media.volume_scale': '0.0' } })
    : target === 'webkit'
      ? await pw.webkit.launch({ headless: true })
      : await pw.chromium.launch({
          channel: target,
          headless: true,
          args: ['--enable-gpu', '--mute-audio'],
        });
let site;
async function verify(offline) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [],
    warnings = [],
    externals = [];
  const url = offline
    ? pathToFileURL(resolve('CornerPocket.html')).href
    : `http://127.0.0.1:${site.httpServer.address().port}/corner-test/`;
  if (offline) await ctx.setOffline(true);
  const tag = `${target} ${browser.version()} ${offline ? 'file (offline)' : 'web (subdirectory)'}`;
  page.setDefaultTimeout(35000);
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 260));
    else if (m.type() === 'warning' && /角色|加载失败|GL_INVALID/.test(m.text()))
      warnings.push(m.text().slice(0, 200));
  });
  ctx.on('request', (r) => {
    if (/^https?:/.test(r.url()) && (offline || !r.url().startsWith(url)))
      externals.push(r.url().slice(0, 95));
  });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url().slice(0, 120)}`);
  });
  const state = async (name) => page.waitForSelector(`#game[data-state="${name}"]`);
  const press = async (key) => page.keyboard.press(key);
  const pick = async (text) => page.getByRole('button', { name: text, exact: true }).click();
  const saved = async () => page.evaluate(() => localStorage.getItem('corner-pocket.table.v1'));
  const open = async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => document.querySelector('#loading').hidden || !document.querySelector('#retry').hidden,
    );
    assert.ok(await page.isHidden('#retry'), await page.textContent('#status'));
  };
  try {
    await open();
    await state('walk');
    assert.ok(await page.isVisible('#lagInfo'));
    await press('h');
    await page.waitForSelector('#instructions');
    assert.equal(await page.locator('.dialog').evaluate((e) => e.scrollTop), 0);
    await press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'resume');
    await press('Escape');
    const gl = await page.evaluate(() => {
      const g = document.getElementById('table').getContext('webgl2');
      return [g.drawingBufferWidth, g.drawingBufferHeight, g.isContextLost()];
    });
    assert.deepEqual(gl, [1280, 720, false]);
    await page.mouse.click(640, 388, { button: 'right' });
    await state('aim');
    await page.keyboard.down('v');
    await state('overhead');
    await page.mouse.down();
    await page.keyboard.up('v');
    await state('aim');
    await page.mouse.up();
    await page.keyboard.down('f');
    await press('ArrowUp');
    await page.keyboard.up('f');
    await page.waitForFunction(() => document.querySelector('#spin i').style.top !== '50%');
    await page.mouse.click(640, 388, { button: 'middle' });
    await page.waitForFunction(() => document.querySelector('#spin i').style.top === '50%');
    await page.mouse.down();
    await state('charging');
    await page.mouse.down({ button: 'right' });
    await page.mouse.up({ button: 'right' });
    await page.mouse.up();
    await state('aim');
    assert.equal(await saved(), null);
    await page.mouse.click(640, 388);
    await state('follow');
    const lag = await saved();
    assert.ok(lag?.includes('"lag"'));
    // Restore mid-roll. A deliberate weak lag gives Mark the opener.
    await open();
    await pick('继续对局');
    await state('lag-result');
    assert.match(await page.textContent('#rulingTitle'), /马克赢得开球权/);
    await press('Space');
    await state('approach');
    await press('Space');
    await state('opponent');
    await state('follow');
    const post = await saved();
    assert.ok(post?.includes('"actor":"npc"'));
    await open();
    await pick('继续对局');
    await page.waitForSelector('#ruling', { state: 'hidden' });
    await press('Escape');
    await page.waitForSelector('#concede');
    await pick('本局认输');
    await press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), '确认认输');
    await press('ArrowLeft');
    await press('Enter');
    await press('Escape');
    await pick('本局认输');
    await pick('确认认输');
    await state('end');
    assert.match(await page.textContent('#rulingTag'), /0 : 1/);
    const settled = await saved();
    await press('p');
    await page.waitForSelector('#replayToggle:enabled');
    await press('Space');
    await press('a');
    await page.waitForFunction(
      () =>
        document.querySelector('#clipStatus').textContent === '回放' &&
        document.querySelector('#clipName').textContent.includes('比球'),
    );
    await press('d');
    await page.waitForSelector('#replayToggle:enabled');
    await press('t');
    await press('v');
    await press('Escape');
    await state('end');
    assert.equal(await saved(), settled);
    await pick('返回练习台');
    await state('walk');
    await press('n');
    await page.locator('#radio').click();
    await page.waitForFunction(() => document.querySelector('#musicStatus').textContent === '正在播放');
    await press('j');
    await page.waitForFunction(
      () => document.querySelector('#musicStatus').textContent === '音乐已暂停',
    );
    await press('Escape');
    await press('4');
    await pick('继续对局');
    await state('end');
    assert.equal(await saved(), settled);
    await pick('再来一局');
    await state('approach');
    await press('Escape');
    assert.match(await page.textContent('#matchScore'), /第 2 局/);
    assert.deepEqual(externals, []);
    assert.deepEqual(warnings, []);
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      tag,
      'input, cancel, lag, NPC, reload, score, replay, music, return, winner break',
    );
  } catch (err) {
    console.error(
      'FAILED',
      tag,
      { errors, warnings, externals },
      await page
        .evaluate(() => ({
          state: document.querySelector('#game')?.dataset.state,
          notice: document.querySelector('#notice')?.textContent,
          ruling: document.querySelector('#rulingTitle')?.textContent,
          music: document.querySelector('#musicStatus')?.textContent,
        }))
        .catch(() => null),
    );
    throw err;
  } finally {
    await ctx.close();
  }
}
try {
  if (kind !== 'offline') {
    site = await preview({
      base: '/corner-test/',
      preview: { host: '127.0.0.1', port: 0, open: false },
      logLevel: 'error',
    });
    await verify(false);
  }
  if (kind !== 'web') await verify(true);
} finally {
  await browser.close();
  await site?.close();
}
