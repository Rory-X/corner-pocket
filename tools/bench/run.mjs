// Windows-only, opt-in. Bundles the normal app in memory with one QA access
// point. Never attaches to an existing browser, user profile or game instance.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpus } from 'node:os';
import { gzipSync } from 'node:zlib';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import assert from 'node:assert/strict';
import { run } from './sample.mjs';

const { chromium } = await import(
  process.env.CP_PLAYWRIGHT ? pathToFileURL(process.env.CP_PLAYWRIGHT).href : 'playwright-core'
);
const targets = {
  'chrome-low': {
    exe: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    prefer: 'low_power',
    width: 1280,
    height: 720,
  },
  'edge-high': {
    exe: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    prefer: 'high_performance',
    width: 1920,
    height: 1080,
  },
};
const target = process.argv[2],
  profile = targets[target];
assert.ok(profile, 'choose chrome-low or edge-high');
const quick = process.argv.includes('--quick'),
  trials = quick ? 1 : 3,
  seconds = quick ? 3 : 60;
const who = target + '-' + Date.now();
const dir = resolve('.scratch', 'perf', who);
await mkdir(dir, { recursive: true });
const env = await build({
  publicDir: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'in-memory-corner-pocket-benchmark',
      enforce: 'pre',
      transform(src, id) {
        if (id.endsWith('/src/main.ts')) {
          const anchor = 'frame(performance.now());';
          assert.ok(src.includes(anchor));
          return src.replace(
            anchor,
            `window.__bench={stage,reset,session,match,worker,keys,audio,updatePreview};${anchor}`,
          );
        }
        if (id.endsWith('/render/stage.ts')) {
          const anchor = 'return { render, balls';
          assert.ok(src.includes(anchor));
          return src.replace(anchor, `return { renderer, render, balls`);
        }
      },
    },
  ],
  build: { write: false },
});
const files = new Map(
  env.output.map((f) => ['/' + f.fileName, Buffer.from(f.type === 'chunk' ? f.code : f.source)]),
);
files.set('/eight.svg', await readFile('public/eight.svg'));
const fingerprint = createHash('sha256');
for (const k of [...files.keys()].sort()) fingerprint.update(k).update(files.get(k));
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.jpg': 'image/jpeg',
};
// Record the bytes actually emitted by the fixture server (including the worker
// target and its wasm). CDP's page-only counter often omits both of them.
const zipped = new Map(
  [...files]
    .filter(([name]) => /\.(js|wasm|css|html|svg)$/.test(name))
    .map(([name, data]) => [name, gzipSync(data)]),
);
let responses = [];
const server = createServer((req, res) => {
  const path = req.url === '/' ? '/index.html' : req.url;
  const compressed = zipped.has(path) && req.headers['accept-encoding']?.includes('gzip');
  const data = (compressed ? zipped : files).get(path);
  if (!data || req.method !== 'GET') {
    res.writeHead(404).end();
    return;
  }
  responses.push({ path, bytes: data.length });
  res.writeHead(200, {
    ...(compressed ? { 'Content-Encoding': 'gzip' } : {}),
    'Content-Type': mime[extname(path)] || 'application/octet-stream',
    'Content-Length': data.length,
    'Cache-Control': path === '/index.html' ? 'no-cache' : 'max-age=3600',
  });
  res.end(data);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}/`;
const { width, height, exe, prefer } = profile;
const child = spawn(
  exe,
  [
    '--headless=new',
    '--remote-debugging-port=0',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-component-update',
    '--no-first-run',
    '--disable-background-networking',
    '--disable-sync',
    '--mute-audio',
    '--user-data-dir=' + resolve(dir, 'profile'),
    '--enable-gpu',
    '--use-angle=d3d11',
    '--force_' + prefer + '_gpu',
    'about:blank',
  ],
  { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
);
let browser;
const report = {
  cpu: cpus()[0].model,
  target,
  width,
  height,
  seconds,
  trials,
  fingerprint: fingerprint.digest('hex'),
  started: new Date().toISOString(),
  errors: [],
  samples: [],
};
const save = async () => writeFile(resolve(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
try {
  const endpoint = await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(Error('browser startup timeout')), 20000);
    child.stderr.on('data', (s) => {
      const match = String(s).match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        res(match[1]);
      }
    });
    child.on('error', rej);
    child.on('exit', (code) => rej(Error('exited ' + code)));
  });
  browser = await chromium.connectOverCDP(endpoint);
  report.version = browser.version();
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => report.errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') report.errors.push(m.text().slice(0, 410));
  });
  page.on('requestfailed', (r) => report.errors.push('Request failed: ' + r.url().slice(0, 120)));
  const load = async () => {
    await page.goto(origin);
    await page.waitForSelector('#game[data-state=walk]', { timeout: 45000 });
    const data = await page.evaluate(() => {
      const bench = window.__bench,
        gl = bench.stage.renderer.getContext(),
        ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
        width: gl.drawingBufferWidth,
        height: gl.drawingBufferHeight,
        ms: performance.now(),
        dpr: devicePixelRatio,
      };
    });
    assert.ok(data.gpu && !/swiftshader|software|llvmpipe|warp/i.test(data.gpu), 'hardware required');
    assert.equal(width, data.width);
    assert.equal(height, data.height);
    return data;
  };
  const measureLoad = async () => {
    responses = [];
    const data = await load();
    const size = () => responses.reduce((n, r) => n + r.bytes, 0);
    data.walkBytes = size();
    await page.waitForTimeout(1800);
    data.loadedBytes = size();
    data.responses = responses.slice();
    return data;
  };
  report.cold = await measureLoad();
  report.warm = await measureLoad();
  assert.ok(report.cold.responses.some((r) => r.path.endsWith('.wasm')));
  assert.equal(report.warm.gpu, report.cold.gpu);
  await page.mouse.click(Math.round(width / 2), Math.round(height / 2));
  await page.evaluate(() => {
    window.__bench.audio.wake();
    window.__bench.reset('drill');
  });
  console.log('profile', who, ...[report.cold, report.warm].map(({ responses, ...rest }) => rest));
  await save();
  for (let i = 1; i <= trials; i++)
    for (const scene of ['walk', 'aim', 'break', 'npc']) {
      const data = await page.evaluate(run, { scene, seconds });
      report.samples.push({ i, scene, ...data });
      await save();
      assert.equal(data.info.audio, 'running');
      if (!quick) {
        for (const v of {
          walk: ['walk'],
          aim: ['aim'],
          break: ['charging', 'stroke', 'follow'],
          npc: ['approach', 'thinking', 'opponent', 'follow'],
        }[scene])
          assert.ok(data.views[v], `missing ${scene}: ${v}`);
        if (scene === 'aim')
          assert.ok(
            data.visible > 0 && data.marked > 0 && data.preview?.count > 0,
            'aim guide did not render',
          );
        if (scene === 'break' || scene === 'npc')
          assert.ok(data.submit?.count >= 5, 'missing shot workload');
        if (scene === 'npc') assert.ok(data.plan?.count >= 5, 'missing NPC search');
      }
      console.log('trial', i, scene, JSON.stringify(data));
    }
  report.stability = await page.evaluate(run, { scene: 'reset', seconds });
  // Only use forced GC outside timings. Two JS heap snapshots before GC can
  // reflect the collector schedule rather than resources retained on reset.
  const cdp = await page.context().newCDPSession(page);
  const retained = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize;
  };
  report.retained = [await retained()];
  for (let i = 0; i < 2; i++) {
    const next = await page.evaluate(run, { scene: 'reset', seconds });
    report.retained.push(await retained());
    assert.deepEqual(
      next.visits.at(-1),
      report.stability.visits.at(-1),
      'render or audio resource drift',
    );
  }
  await cdp.detach();
  console.log('post-GC heap', report.retained);
  report.probes = await page.evaluate(run, { scene: 'probes', seconds });
  console.log('probes', JSON.stringify(report.probes));
  assert.deepEqual(report.errors, []);
  report.complete = true;
  report.finished = new Date().toISOString();
  await save();
  console.log('done', dir, JSON.stringify(report.stability), report.errors);
} finally {
  await save();
  try {
    if (browser) {
      await (await browser.newBrowserCDPSession()).send('Browser.close');
      await browser.close();
    }
  } catch {
    /* closed */
  }
  if (child.exitCode === null) {
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 1200))]);
    if (child.exitCode === null) child.kill();
  }
  server.closeAllConnections();
  server.close();
}
