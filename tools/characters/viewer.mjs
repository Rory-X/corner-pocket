// An optional local review copy, never bundled with or linked by the game.
import { build } from 'vite';
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { initSync } from '../../vendor/openbilliards/pool_wasm.js';
import { createEngine } from '../../src/game/physicsClient.ts';
import assert from 'node:assert/strict';
initSync({ module: readFileSync('vendor/openbilliards/pool_wasm_bg.wasm') });
const engine = createEngine();
const fixtures = { geometry: engine.setup().geometry, clips: {} };
for (const [name, y, power, x = 0, yaw = 0] of [
  ['shot', -0.68, 0.45],
  ['rail', -1.23, 0.28],
  ['pocket', 1.23, 0.34, 0.604, -Math.PI * 0.75],
]) {
  const balls = [
    { id: 0, x, y },
    { id: 3, x: 0.019, y: 0.61 },
  ];
  const record = engine.play(balls, { yaw, tipRight: 0, tipUp: 0, power });
  fixtures.clips[name] = { balls, power, yaw, record: { ...record, frames: [...record.frames] } };
}
const result = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    write: false,
    lib: { entry: 'tools/characters/viewer.ts', formats: ['es'] },
    target: 'es2022',
    assetsInlineLimit: 10_000_000,
    rolldownOptions: { output: { codeSplitting: false } },
    modulePreload: false,
  },
});
const output = (Array.isArray(result) ? result[0] : result).output;
assert.equal(output.filter((f) => f.type === 'chunk').length, 1);
const code = output.find((f) => f.type === 'chunk').code;
const css = output.find((f) => f.fileName.endsWith('.css')).source;
const notices = readdirSync('public/licenses')
  .map((n) => readFileSync('public/licenses/' + n, 'utf8'))
  .join('\n\n')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;');
const page = readFileSync('tools/characters/viewer.html', 'utf8')
  .replaceAll('{{release}}', JSON.parse(readFileSync('package.json', 'utf8')).version)
  .replace('/* inline */', () => css)
  .replace(
    '<script type="module">',
    () =>
      `<pre hidden>${notices}</pre><script id="fixtures" type="application/json">${JSON.stringify(fixtures)}</script><script type="module">`,
  )
  .replace('/* entry */', () => code.replace(/<\/script/gi, '<\\/script'));
for (const n of ['mark', 'player'])
  assert.ok(page.includes(readFileSync('src/characters/' + n + '.glb', 'base64')));
assert.ok(!page.includes('localStorage'));
assert.ok(
  !/(?:href|src)=[\"'](?:\.\/assets|assets)\//.test(page),
  'review must not depend on a sibling asset folder',
);
assert.ok(page.includes('data:audio/mpeg;base64,'), 'review voices must work offline');
const dir = process.argv[2] ?? '.scratch/rehearsal';
mkdirSync(dir, { recursive: true });
const dest = dir + '/CornerPocket-Cast.html';
writeFileSync(dest, page, { flag: process.argv[2] ? 'wx' : 'w' });
console.log(dest, Buffer.byteLength(page));
