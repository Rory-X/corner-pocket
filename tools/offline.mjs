// Standalone desktop hand-off. Rebuild from source, do not patch generated worker JS.
import { build } from 'vite';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const pack = await build({
  mode: 'offline',
  publicDir: false,
  logLevel: 'warn',
  worker: { format: 'iife' },
  resolve: {
    alias: [
      {
        find: /^\.\/game\/match\.worker\.ts\?worker$/,
        replacement: resolve('src/game/match.worker.ts') + '?worker&inline',
      },
    ],
  },
  build: {
    write: false,
    rolldownOptions: { output: { codeSplitting: false } },
    assetsInlineLimit: 10_000_000,
    modulePreload: false,
    chunkSizeWarningLimit: 20000,
  },
});
const files = pack.output;
const script = files.filter((f) => f.type === 'chunk');
const css = files.filter((f) => f.fileName.endsWith('.css'));
assert.equal(script.length, 1);
assert.equal(css.length, 1);
const js = script[0].code;
assert.ok(
  js.includes('data:application/wasm;base64,') &&
    js.includes('data:image/jpeg;base64,') &&
    js.includes('new Blob('),
  'Not all assets have been embedded',
);
const samples = (await readdir('src/sounds')).filter((name) => name.endsWith('.wav'));
assert.ok(samples.length > 0);
for (const name of samples) {
  const encoded = await readFile('src/sounds/' + name, 'base64');
  assert.ok(js.includes('data:audio/wav;base64,' + encoded), `Missing embedded recording: ${name}`);
}
for (const name of (await readdir('src/foley')).filter((n) => /\.(wav|mp3)$/.test(n))) {
  const encoded = await readFile('src/foley/' + name, 'base64');
  const mime = name.endsWith('wav') ? 'wav' : 'mpeg';
  assert.ok(js.includes(`data:audio/${mime};base64,` + encoded), `Missing foley: ${name}`);
}
const music = (await readdir('src/music')).filter((name) => name.endsWith('.mp3'));
assert.ok(music.length >= 3);
for (const file of music) {
  const encoded = await readFile('src/music/' + file, 'base64');
  assert.ok(js.includes('data:audio/mpeg;base64,' + encoded), `Missing embedded track: ${file}`);
}
for (const actor of ['mark', 'player', 'host', 'regular', 'visitor']) {
  const data = await readFile(`src/characters/${actor}.glb`, 'base64');
  assert.ok(js.includes('data:model/gltf-binary;base64,' + data), `Missing ${actor} rig`);
}
const voice = (await readdir('src/voice')).filter((n) => n.endsWith('.mp3'));
assert.ok(voice.length >= 16);
for (const name of voice) {
  const data = await readFile('src/voice/' + name, 'base64');
  assert.ok(js.includes('data:audio/mpeg;base64,' + data), `Missing dialogue: ${name}`);
}
const icon = await readFile('public/eight.svg', 'base64');
const licenses = [];
for (const file of (await readdir('public/licenses')).sort())
  licenses.push(`${file}\n\n${await readFile('public/licenses/' + file, 'utf8')}`);
const html = files
  .find((f) => f.fileName === 'index.html')
  .source.replace('./eight.svg', `data:image/svg+xml;base64,${icon}`)
  .replace(
    /<script type="module"[^>]+><\/script>/,
    () => `<script type="module">${js.replaceAll(/<\/script/gi, '<\\/script')}</script>`,
  )
  .replace(/<link rel="stylesheet"[^>]+>/, () => `<style>${css[0].source}</style>`)
  .replace(
    '</body>',
    () =>
      `<template id="licences">${licenses.join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</template></body>`,
  );
assert.ok(!html.includes('src="./assets/') && !html.includes('href="./assets/'));
await writeFile('CornerPocket.html', html);
console.log(
  `CornerPocket.html · ${(Buffer.byteLength(html) / 1024 ** 2).toFixed(2)} MiB · all runtime resources embedded`,
);
