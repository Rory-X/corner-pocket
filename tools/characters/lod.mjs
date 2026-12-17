// Build-time simplifier shipped with the project's pinned Three.js. stdin holds
// vertex count, triangle count, positions, UVs and indices, all little endian.
import { readFileSync } from 'node:fs';
import { MeshoptSimplifier as simplify } from 'three/addons/libs/meshopt_simplifier.module.js';
await simplify.ready;
const input = readFileSync(0);
const n = input.readUInt32LE(0),
  triangles = input.readUInt32LE(4);
const attr = (offset, count) => new Float32Array(input.buffer, input.byteOffset + offset, count);
const p = attr(8, 3 * n),
  uv = attr(8 + n * 12, 2 * n);
const idx = new Uint32Array(input.buffer, input.byteOffset + 8 + n * 20, triangles * 3);
const target = Math.min(triangles, Math.max(120, Math.floor(triangles * 0.22)));
const [result] = simplify.simplifyWithAttributes(
  idx,
  p,
  3,
  uv,
  2,
  [0.1, 0.1],
  null,
  target * 3,
  0.045,
  [],
);
process.stdout.write(Buffer.from(result.buffer, result.byteOffset, result.byteLength));
