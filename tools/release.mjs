// Local release only. Never upload files or modify a previous release.
import { createHash } from 'node:crypto';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { zipSync, unzipSync } from 'three/addons/libs/fflate.module.js';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (path) => readFile(path, 'utf8');
const { version } = JSON.parse(await read('package.json'));
assert.match(version, /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/);
const lock = JSON.parse(await read('package-lock.json'));
assert.equal(lock.version, version);
assert.equal(lock.packages[''].version, version);
const stem = `CornerPocket-v${version}`;
const html = await read('CornerPocket.html');
const web = await read('dist/index.html');
for (const content of [web, html]) {
  assert.ok(
    content.includes(`<meta name="application-version" content="${version}"`),
    'Build version mismatch',
  );
  assert.ok(
    !content.includes('__bench') && !content.includes('/src/main.ts'),
    'Development entry in release',
  );
}
assert.ok(!/(?:href|src)="\.\/assets\//.test(html) && html.includes('id="licences"'));
const entries = {};
async function collect(path) {
  for (const item of await readdir(resolve('dist', path), { withFileTypes: true })) {
    const name = path + item.name;
    if (item.isDirectory()) {
      await collect(name + '/');
      continue;
    }
    assert.ok(
      item.isFile() &&
        /^(?:index\.html|eight\.svg|licenses\/[\w.-]+|assets\/[\w.-]+\.(?:wasm|mp3|wav|glb|jpg|woff2?|js|css))$/.test(
          name,
        ),
      `Unexpected file: ${name}`,
    );
    entries[name] = await readFile(resolve('dist', name));
  }
}
await collect('');
const keys = Object.keys(entries).sort();
const size = keys.reduce((sum, k) => sum + entries[k].length, 0);
const initial = keys
  .filter((k) => !/^assets\/(shuffle|c-funk|hep-cats)-/.test(k))
  .reduce((n, k) => n + entries[k].length, 0);
assert.ok(size <= 50000000 && initial <= 15000000, 'Web asset budget exceeded');
const code = keys
  .filter((k) => /\.(html|css|js)$/.test(k))
  .map((k) => entries[k].toString())
  .join('\n');
assert.ok(!code.includes('__bench') && !html.includes('__bench'));
assert.ok(keys.some((k) => k.startsWith('assets/match.worker-') && k.endsWith('.js')));
const wasm = keys.filter((k) => k.endsWith('.wasm'));
assert.equal(wasm.length, 1);
assert.ok(entries[wasm[0]].equals(await readFile('vendor/openbilliards/pool_wasm_bg.wasm')));
const assets = keys.filter((k) => k.startsWith('assets/'));
const refs = [...code.matchAll(/[\w.-]+-[\w-]{8}\.(?:wasm|mp3|wav|glb|jpg|woff2?|js|css)\b/g)].map(
  (m) => 'assets/' + m[0],
);
assert.deepEqual([...new Set(refs)].sort(), assets, 'Unreferenced / missing runtime asset');
for (const name of [...assets, 'eight.svg']) {
  if (/\.(css|js)$/.test(name)) continue;
  assert.ok(html.includes(entries[name].toString('base64')), `Offline asset differs: ${name}`);
}
const notices = await readdir('public/licenses');
assert.deepEqual(
  keys.filter((k) => k.startsWith('licenses/')),
  notices.map((n) => 'licenses/' + n).sort(),
);
for (const name of notices) {
  const bytes = await readFile('public/licenses/' + name);
  assert.ok(bytes.equals(entries['licenses/' + name]), `Missing or changed notice: ${name}`);
  assert.ok(
    html.includes(bytes.toString().replaceAll('&', '&amp;').replaceAll('<', '&lt;')),
    `Missing offline notice: ${name}`,
  );
}
const zip = zipSync(Object.fromEntries(keys.map((k) => [k, entries[k]])), {
  level: 6,
  mtime: new Date(2000, 0, 1),
});
const check = unzipSync(zip);
assert.deepEqual(Object.keys(check).sort(), keys);
for (const k of keys) assert.ok(entries[k].equals(check[k]), `ZIP mismatch: ${k}`);
const offline = Buffer.from(html);
const summary = {
  version,
  files: keys.length,
  assets: assets.length,
  site: size,
  excludingMusic: initial,
  zip: zip.length,
  offline: offline.length,
};
const items = {
  'CornerPocket.html': offline,
  [stem + '-web.zip']: zip,
  'README.txt': Buffer.from(`Corner Pocket 街角台球馆 · v${version}

本机游玩：用桌面版 Chrome 或 Edge 打开 CornerPocket.html，首次点击后开启声音。需要 WebGL 2；无需联网或安装程序。换浏览器、换文件路径或清除浏览器数据，可能无法继续原对局。

右键俯身；移动鼠标瞄准（无法锁定时按中键拖动）；按住左键蓄力，松开出杆，右键取消。F 调击点，Shift 精调。金圈标出预计首碰球，不判断是否合法。
首局先比球：白球碰一次远端短库，回到离开球端短库越近越好。开球后仍是开放台；分组只播报一次。清空本组后先点袋再打黑八。胜者下一局开球。

H 操作与规则   Esc 暂停   Tab 记录   P 回放   J 音乐   M 静音
1 自由练习   2 直球   3 开球练习   4 对抗或续局

网页托管：解压 ${stem}-web.zip，将其内容原样放在同一静态站点目录，通过 HTTP(S) 打开 index.html。保留 assets/、licenses/ 和文件名；.wasm 使用 application/wasm，.js 使用 text/javascript。请勿直接双击压缩包内的 index.html。
资源署名：游戏内 H → 音乐、录音与署名。完整许可在离线 HTML 的 licences 区与网页包内的 licenses/。
`),
  'manifest.json': Buffer.from(
    JSON.stringify(
      {
        ...summary,
        web: keys.map((path) => ({ path, bytes: entries[path].length, sha256: sha(entries[path]) })),
      },
      null,
      2,
    ) + '\n',
  ),
};
const sums = Object.entries(items)
  .map(([name, data]) => `${sha(data)}  ${name}\n`)
  .join('');
console.log('Verified', summary, '\n' + sums);
if (process.argv.includes('--pack')) {
  const folder = resolve('releases', stem);
  await mkdir('releases', { recursive: true });
  await mkdir(folder);
  for (const [name, data] of Object.entries({ ...items, 'SHA256SUMS.txt': Buffer.from(sums) })) {
    const path = resolve(folder, name);
    await writeFile(path, data, { flag: 'wx' });
    assert.equal(sha(await readFile(path)), sha(data));
  }
  console.log('Local release:', folder);
}
