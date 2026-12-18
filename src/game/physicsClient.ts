import { makeRimProbe } from './rim.ts';
import { lagLayout, judgeLag } from './lag.ts';
import * as ob from '../../vendor/openbilliards/pool_wasm.js';
import { table, cloth } from './contract.ts';
import { OB_POCKETS, R, sampleHz, maxTip } from './constants.ts';
import type { Ball, Fact, Geometry, Playback, Point, Preview, Setup, Shot } from './types.ts';

type Vec = Point & { z: number };
type State = { pos: Vec; vel: Vec; avel: Vec; motion: string };
type RawBall = { id: number; params: Record<string, number>; state: State };
type Base = { system: { table: Geometry; balls: RawBall[] }; options: Record<string, unknown> };
type RawEvent = {
  t: number;
  post: [number, State][];
  kind:
    | 'Rest'
    | {
        BallBall?: { b1: number; b2: number };
        BallLinearCushion?: { ball: number; seg: number };
        BallCircularCushion?: { ball: number; arc: number };
        BallPocket?: { ball: number; pocket: number };
        BallOffTable?: { ball: number };
        BallTable?: unknown;
        Transition?: unknown;
        Strike?: unknown;
      };
};
type RecordData = { initial: { balls: RawBall[] }; events: RawEvent[]; error?: string };

// Keep the kernel's entire equipment templates: even stationary balls require all parameters.
export function createEngine() {
  const base: Base = JSON.parse(ob.new_rack_scenario('fifteen', 42n));
  const cue: { tip_radius: number; m: number } = JSON.parse(ob.catalog_json()).cues.find(
    (item: { id: string }) => item.id === 'standard',
  ).params;
  const template = base.system.balls[0];
  const params = {
    ...template.params,
    m: table.mass,
    u_s: cloth.slide,
    u_r: cloth.roll,
    e_b: cloth.restitution,
  };
  const geometry: Geometry = JSON.parse(ob.table_geometry_json(R));
  if (geometry.width !== table.width || geometry.length !== table.length || template.params.r !== R) {
    throw new Error('球桌规格与物理引擎不一致');
  }
  const rim = makeRimProbe(geometry);
  function setup(): Setup {
    const rack = base.system.balls.map(({ id, state: { pos } }) => ({
      id,
      x: pos.x,
      y: id ? pos.y : -0.68,
    }));
    // Kernel rack order is spatial, not numeric. The back corners must be opposite groups.
    if (rack[11].id < 8 === rack[15].id < 8) {
      const other = rack.find((b) => b.id && b.id !== 8 && b.id < 8 !== rack[11].id < 8)!;
      [other.id, rack[15].id] = [rack[15].id, other.id];
    }
    return { geometry, rack, version: ob.kernel_version() };
  }
  function scenarioFor(balls: Ball[], input: Shot, parallel?: State) {
    const { yaw, tipRight: a, tipUp: b, power } = input;
    if (
      ![yaw, a, b, power].every(Number.isFinite) ||
      power <= 0 ||
      power > 1 ||
      Math.hypot(a, b) > maxTip + 1e-10 ||
      balls.some(
        (b) =>
          !Number.isInteger(b.id) ||
          b.id < 0 ||
          b.id > 15 ||
          !Number.isFinite(b.x) ||
          !Number.isFinite(b.y),
      ) ||
      balls[0]?.id !== 0 ||
      balls.length > 16 ||
      new Set(balls.map((it) => it.id)).size !== balls.length
    ) {
      throw new Error('无效的击球参数');
    }
    const system = {
      ...base.system,
      balls: balls.map(({ id, x, y }) => ({
        id,
        params,
        state: parallel && id === 1 ? parallel : { ...template.state, pos: { x, y, z: R } },
      })),
    };
    // Input is a ball-surface contact point. OB expects the tip centre and *stick* speed.
    const scale = 1 + cue.tip_radius / R;
    // Horizontal reference calibration only. Sloping strikes are resolved by OB, not renormalized.
    const v0 = (8 * power ** 1.35 * (1 + table.mass / cue.m + 2.5 * (a * a + b * b))) / 2;
    const shot = { theta: 0, phi: Math.PI / 2 - yaw, a: a * scale, b: b * scale, v0, seed: 42 };
    const scenario = { system, shot, options: base.options };
    const clearance = () => JSON.parse(ob.validate_shot_geometry_json(JSON.stringify(scenario)));
    const check = clearance();
    if (!Number.isFinite(check.min_elevation_deg)) throw new Error('球杆净空不足，请调整方向或击点');
    shot.theta = ((check.min_elevation_deg + 0.01) * Math.PI) / 180;
    if (!input.legacyRim) shot.theta = Math.max(shot.theta, rim(balls[0], input).elevation);
    if (shot.theta > Math.PI / 3 || !clearance().ok) throw new Error('这里无法架杆，请调整方向或击点');
    return scenario;
  }
  // The executed NPC stroke needs a legal pose, not a second look at its result.
  function clearance(balls: Ball[], input: Shot) {
    return scenarioFor(balls, input).shot.theta;
  }
  function record(balls: Ball[], input: Shot, parallel?: State) {
    const scenario = scenarioFor(balls, input, parallel);
    const raw = ob.simulate_json(JSON.stringify(scenario));
    const data: RecordData = JSON.parse(raw);
    if (data.error || data.events.at(-1)?.kind !== 'Rest')
      throw new Error('本杆模拟未收敛，请换一个击点重试');
    const ids = data.initial.balls.map((b) => b.id);
    const sampler = ob.WasmSampler.from_record_json(raw);
    const buf = new Float64Array(ids.length * 8);
    const sample = (t: number) => {
      sampler.sample_into(Math.max(0, t), buf);
      return buf;
    };
    return {
      ids,
      sample,
      events: data.events,
      elevation: scenario.shot.theta,
      free: () => sampler.free(),
    };
  }
  type Run = ReturnType<typeof record>;

  // Events can be clusters. A transitive velocity change in `post` isn't a direct hit.
  function direct(run: Run, t: number, primary: number) {
    const { ids, sample } = run;
    const prev = sample(t - 2e-8).slice();
    const p = sample(t - 1e-8);
    const k = ids.indexOf(0) * 8;
    const first = new Set([primary]);
    ids.forEach((id, i) => {
      if (!id || id === primary) return;
      const j = 8 * i;
      const dx = p[j] - p[k],
        dy = p[j + 1] - p[k + 1],
        dz = p[j + 2] - p[k + 2];
      if (
        Math.abs(Math.hypot(dx, dy, dz) - 2 * R) < 2e-7 &&
        dx * (p[k] - prev[k]) + dy * (p[k + 1] - prev[k + 1]) + dz * (p[k + 2] - prev[k + 2]) > 0
      )
        first.add(id);
    });
    return [...first];
  }
  function guide(run: Run): Preview {
    const { ids, sample, elevation, events } = run;
    const k = ids.indexOf(0) * 8;
    const stop = events.find(
      ({ kind: q }) =>
        q === 'Rest' ||
        q.BallBall ||
        q.BallLinearCushion ||
        q.BallCircularCushion ||
        q.BallPocket ||
        q.BallOffTable,
    )!;
    const path: Point[] = [];
    const n = Math.max(1, Math.min(48, Math.ceil(stop.t * 60)));
    for (let i = 0; i <= n; i++) {
      const p = sample(((stop.t - 1e-8) * i) / n);
      path.push({ x: p[k], y: p[k + 1] });
    }
    const hit = stop.kind !== 'Rest' && stop.kind.BallBall;
    const first = hit ? direct(run, stop.t, hit.b1 || hit.b2) : [];
    let outgoing: Preview['outgoing'] = null;
    if (first.length === 1) {
      const v = stop.post.find(([id]) => id === first[0])?.[1].vel;
      const j = ids.indexOf(first[0]) * 8;
      const p = sample(stop.t - 1e-8);
      if (v && Math.hypot(v.x, v.y) > 0.001) {
        const length = Math.hypot(v.x, v.y);
        const start = { x: p[j], y: p[j + 1] },
          dir = { x: v.x / length, y: v.y / length };
        // Bound the direction hint by the object's next real interruption, not
        // a made-up continuation through an adjacent ball, jaw or cushion. Do not
        // send the identity of a second target or its eventual resting place.
        const next = events.find((event) => {
          if (event === stop || event.t < stop.t) return false;
          const q = event.kind;
          return (
            q === 'Rest' ||
            q.BallBall?.b1 === first[0] ||
            q.BallBall?.b2 === first[0] ||
            q.BallLinearCushion?.ball === first[0] ||
            q.BallCircularCushion?.ball === first[0] ||
            q.BallPocket?.ball === first[0] ||
            q.BallOffTable?.ball === first[0]
          );
        });
        if (next) {
          const end = sample(Math.max(stop.t, next.t - 1e-8));
          const advance = (end[j] - start.x) * dir.x + (end[j + 1] - start.y) * dir.y;
          const stub = Math.min(R * 2.18, advance);
          if (stub > 0.002) outgoing = { start, dir, stub };
        }
      }
    }
    return { path, first, outgoing, elevation };
  }
  function facts(run: Run) {
    const result: Fact[] = [];
    let batch = 0,
      anchor = -Infinity,
      witnessed = false;
    for (const { t, kind: k, post } of run.events) {
      if (k === 'Rest' || k.Transition || k.BallTable || k.Strike) continue;
      if (t - anchor > 1e-7) {
        anchor = t;
        batch++;
      }
      // Sound is driven by the normal impulse proxy (delta-v), not a glancing ball's
      // remaining tangential velocity. This never feeds back into the physics.
      const affected = k.BallBall?.b2 ?? k.BallLinearCushion?.ball ?? k.BallCircularCushion?.ball;
      let strength = 0;
      if (affected !== undefined) {
        const i = run.ids.indexOf(affected) * 8;
        const dt = Math.min(0.0001, t * 0.25);
        const before = run.sample(t - dt * 2);
        const x = before[i],
          y = before[i + 1];
        const last = run.sample(t - dt);
        const v = post.find(([id]) => id === affected)?.[1].vel;
        if (v && dt > 1e-8)
          strength =
            Math.hypot(v.x - (last[i] - x) / dt, v.y - (last[i + 1] - y) / dt) * (k.BallBall ? 1 : 0.56);
        else strength = Math.max(0, ...post.map(([, s]) => Math.hypot(s.vel.x, s.vel.y)));
      }
      const fields = { batch, t, strength, x: post[0]?.[1].pos.x ?? 0 };
      if (k.BallBall) {
        const { b1: a, b2: b } = k.BallBall;
        result.push({ ...fields, kind: 'hit', a, b });
        if (!witnessed && (!a || !b)) {
          witnessed = true;
          for (const id of direct(run, t, a || b))
            if (id !== (a || b)) result.push({ ...fields, kind: 'hit', a: 0, b: id });
        }
      } else if (k.BallLinearCushion)
        result.push({
          ...fields,
          kind: 'rail',
          ball: k.BallLinearCushion.ball,
          rail: `s${k.BallLinearCushion.seg}`,
        });
      else if (k.BallCircularCushion)
        result.push({
          ...fields,
          kind: 'rail',
          ball: k.BallCircularCushion.ball,
          rail: `a${k.BallCircularCushion.arc}`,
        });
      else if (k.BallPocket)
        result.push({
          ...fields,
          kind: 'down',
          ball: k.BallPocket.ball,
          pocket: OB_POCKETS[k.BallPocket.pocket],
        });
      else if (k.BallOffTable) result.push({ ...fields, kind: 'off', ball: k.BallOffTable.ball });
      else throw new Error('未知物理事件');
    }
    return result;
  }
  function preview(balls: Ball[], shot: Shot): Preview {
    const run = record(balls, shot);
    try {
      return guide(run);
    } finally {
      run.free();
    }
  }
  function inspectRun(run: Run) {
    const { ids, sample } = run;
    const duration = run.events.at(-1)!.t;
    const events = facts(run);
    const gone = new Set(events.flatMap((e) => (e.kind === 'down' || e.kind === 'off' ? [e.ball] : [])));
    const last = sample(duration);
    const final = ids
      .map((id, i) => ({ id, x: last[8 * i], y: last[8 * i + 1] }))
      .filter((b) => !gone.has(b.id));
    // Before first contact, any reversal of y requires a rail. Check the intervening
    // events as well as intermediate samples (the cue can also swerve).
    const first = events.find((e) => e.kind === 'hit' && (!e.a || !e.b));
    let crossedHead = false;
    if (first && sample(0)[1] < -0.635) {
      for (const e of run.events) {
        if (e.t > first.t) break;
        if (sample(e.t)[1] >= -0.635) {
          crossedHead = true;
          break;
        }
      }
      if (!crossedHead)
        for (let i = 1; i < 32; i++)
          if (sample((first.t * i) / 32)[1] >= -0.635) {
            crossedHead = true;
            break;
          }
    }
    return { events, final, duration, crossedHead, elevation: run.elevation };
  }
  // NPC trials run the same kernel and event adapter, without allocating presentation frames.
  function trial(balls: Ball[], shot: Shot) {
    const run = record(balls, shot);
    try {
      return inspectRun(run);
    } finally {
      run.free();
    }
  }
  function playback(run: Run, isLag = false): Playback {
    try {
      const { ids, sample } = run;
      const outcome = inspectRun(run);
      const { duration } = outcome;
      // Sampling is for display only. Neither the event times nor the final state are quantized.
      const intervals = Math.max(1, Math.ceil(duration * sampleHz));
      const frames = new Float32Array((intervals + 1) * ids.length * 7);
      let cursor = 0;
      for (let i = 0; i <= intervals; i++) {
        const p = sample((duration * i) / intervals);
        for (let j = 0; j < p.length; j += 8) for (let l = 0; l < 7; l++) frames[cursor++] = p[j + l];
      }
      const result: Playback = { ...outcome, guide: guide(run), ids, frames };
      if (isLag) {
        // Check at physical events as well as between them so crossing and
        // returning within a displayed frame is still a foul. After an impact,
        // deflection of an innocent ball cannot make it a second offender.
        const until = outcome.events.find((e) => e.kind === 'hit')?.t ?? duration;
        const crossed: [boolean, boolean] = [false, false];
        function check(t: number) {
          const points = sample(t);
          if (points[0] > 1e-8) crossed[0] = true;
          if (points[8] < -1e-8) crossed[1] = true;
        }
        for (const e of run.events) if (e.t <= until) check(e.t);
        for (let t = 0; t < until; t += 1 / 240) check(t);
        result.lag = judgeLag(geometry, outcome, crossed);
      }
      return result;
    } finally {
      run.free();
    }
  }
  function play(balls: Ball[], shot: Shot) {
    return playback(record(balls, shot));
  }
  function lag(shot: Shot, mark: Shot) {
    const balls = lagLayout();
    // The API applies a cue impulse to slot 0 only. Ask the exact same kernel for
    // Mark's outgoing linear/angular state at t=0; discard the solo trajectory.
    // Insert it as the initial state of slot 1, then solve ONE interacting table.
    const right = record([{ ...balls[1], id: 0 }], mark);
    try {
      const first = right.events[0];
      const launch = first?.post.find(([id]) => id === 0)?.[1];
      if (!launch || first.t !== 0 || first.kind === 'Rest' || !first.kind.Strike)
        throw new Error('比球起杆状态无效');
      return playback(record(balls, shot, launch), true);
    } finally {
      right.free();
    }
  }
  return { setup, preview, play, trial, lag, clearance };
}
