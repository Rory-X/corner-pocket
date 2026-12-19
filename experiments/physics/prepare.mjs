// Only the isolated trial uses these files; no remote code is evaluated by this downloader.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const revision = 'd91013e479272f65533b508a4c851b549659a3b1';
const files = {
  LICENSE: 'a839b2b31172cb5da40b02941628a4085c4c2fd21d77071580a991a9e744dc0a',
  NOTICE: '211077e6e649af742dc6f834fc1802b4513d11744a76b37b6db37ddc58e5244a',
  'THIRD_PARTY_NOTICES.md': 'd61897f5636ec7c0534c780d03034a655a529d3ff6403f19263612448cfe62d5',
  'web/dist/pool-wasm/LICENSE-Apache-2.0.txt':
    'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
  'web/dist/pool-wasm/LICENSE-rust-crates.txt':
    '8ad29bfce229f4bb4ab3d156dff0c34063094af3401450eb079c142836903b8a',
  'web/dist/pool-wasm/NOTICE-pooltool.txt':
    '90d2a9219469eaa1817533debf412044b7d34e9c61f4d8124df853de5008b9f2',
  'web/dist/pool-wasm/pool_wasm.js': '1462a10290440d186f4e21ba79736046b3a91a7b2e7782450e6f05768a307e8f',
  'web/dist/pool-wasm/pool_wasm_bg.wasm':
    'f4559ab99d55eb0a2fd3df8e5ee03ed43e1e3c82184c6e92bbfeff1b45c26b6c',
};
const js = {
  'index.js': '8b0eea5d5932b174ddc8e4d0a7b7f86bd2f1bfb41c2dbd18c7f59ad31b2f2550',
  'physics.js': 'c7ef90bbd41165958cf062777dfb668751fc7823a0f896427bae6e00c077a77a',
  'table.js': 'd922f5d1dac05ab862a900de07f486eec2618da7bdfbc715e19a9198d56cdb6b',
};
const cache = new URL('./.cache/open/', import.meta.url);
const pkg = new URL('./node_modules/billiards-physics/dist/', import.meta.url);
function verify(data, hash, name) {
  if (createHash('sha256').update(data).digest('hex') !== hash)
    throw new Error(`SHA256 mismatch: ${name}`);
}
export async function loadFiles(download = false) {
  if (download) await mkdir(cache, { recursive: true });
  const buffers = {};
  for (const [name, sha] of Object.entries(js)) {
    const data = await readFile(new URL(name, pkg));
    verify(data, sha, name);
    buffers[name] = data;
  }
  for (const [path, sha] of Object.entries(files)) {
    const name = path.split('/').at(-1);
    const target = new URL(name, cache);
    let data;
    try {
      data = await readFile(target);
    } catch (error) {
      if (!download || error.code !== 'ENOENT') throw error;
      const res = await fetch(
        `https://raw.githubusercontent.com/facebookexperimental/openbilliards/${revision}/${path}`,
        { redirect: 'error', signal: AbortSignal.timeout(30000) },
      );
      if (!res.ok) throw new Error(`${res.status} fetching ${path}`);
      data = Buffer.from(await res.arrayBuffer());
      verify(data, sha, name);
      await writeFile(target, data, { flag: 'wx' });
    }
    verify(data, sha, name);
    buffers[name] = data;
  }
  return buffers;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await loadFiles(true);
  console.log('Physics experiment: pinned files and notices verified.');
}
