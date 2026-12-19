// Independent geometric gate, not a physical shot. Zero elevation is useful for
// matched solver tests but can be impossible for an actual cue behind a cushion.
import assert from 'node:assert/strict';
import { loadFiles } from './prepare.mjs';
const files = await loadFiles();
const ob = await import('./.cache/open/pool_wasm.js');
ob.initSync({ module: files['pool_wasm_bg.wasm'] });
const s = JSON.parse(ob.new_rack_scenario('fifteen', 42n));
const check = () => JSON.parse(ob.validate_shot_geometry_json(JSON.stringify(s)));
for (const y of [-1.23, -0.68, 0]) {
  s.system.balls[0].state.pos.y = y;
  s.shot.theta = 0;
  const first = check();
  assert.equal(first.ok, false);
  assert.ok(Number.isFinite(first.min_elevation_deg));
  s.shot.theta = ((first.min_elevation_deg + 0.01) * Math.PI) / 180;
  assert.equal(check().ok, true);
  console.log(
    `y=${y.toFixed(2)} m; minimum ${first.min_elevation_deg.toFixed(3)} deg; clearance passed with +0.01 deg`,
  );
}
