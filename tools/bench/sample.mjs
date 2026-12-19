// Serialized into a dedicated, instrumented production build by the runner.
export async function run({ scene, seconds }) {
  const { match: m, session: s, stage, keys, worker, audio, reset, updatePreview } = window.__bench;
  if (document.hidden) throw Error('background tab');
  const stats = (values) => {
    if (!values.length) return null;
    const a = values.slice().sort((a, b) => a - b),
      q = (k) => +a[Math.ceil(k * a.length) - 1].toFixed(3);
    return {
      count: a.length,
      p50: q(0.5),
      p95: q(0.95),
      p99: q(0.99),
      max: q(1),
      long: a.filter((t) => t > 50).length,
    };
  };
  const next = () => new Promise((r) => requestAnimationFrame(r));
  function info() {
    const { memory, render, programs } = stage.renderer.info;
    const { context, voices } = audio;
    return {
      geometries: memory.geometries,
      textures: memory.textures,
      programs: programs.length,
      draws: render.calls,
      triangles: render.triangles,
      voices: voices.size,
      audio: context?.state,
      heap: performance.memory?.usedJSHeapSize,
    };
  }
  if (scene === 'reset') {
    const all = [];
    for (let i = 0; i < 24; i++) {
      reset('break');
      await next();
      s.toggleAim();
      await next();
      await next();
      reset('drill');
      await next();
      await next();
      all.push(info());
    }
    return {
      first: all[4],
      last: all.at(-1),
      visits: all.slice(4).map((o) => [o.geometries, o.textures, o.programs, o.voices]),
    };
  }
  if (scene === 'probes') {
    reset('break');
    const rack = s.balls;
    reset('drill');
    const drill = s.balls;
    const ball = (id, x, y) => ({ id, x, y });
    const cases = {
      near: [ball(0, 0, -0.62), ball(1, 0.004, -0.47), ball(8, -0.25, 0.79)],
      obstructed: [...drill.filter((b) => b.id !== 12), ball(12, 0.019, -0.39)],
      cushion: [ball(0, 0.2, -1.23), ball(6, 0.23, -0.45), ball(8, -0.28, 0.73)],
      rack,
    };
    const probes = {};
    for (const [name, balls] of Object.entries(cases)) {
      const preview = [],
        play = [];
      const count = seconds < 60 ? 10 : 100;
      for (let i = -5; i < count; i++) {
        const shot = {
          yaw: Math.sin(i * 2.4) * 0.013,
          power: (name === 'rack' ? 0.95 : 0.48) + 0.04 * Math.cos(i * 0.7),
          tipRight: 0,
          tipUp: 0,
        };
        const start = performance.now();
        const guide = await worker.request('preview', { balls, shot });
        const mid = performance.now();
        const full = await worker.request('play', { balls, shot });
        const end = performance.now();
        if (JSON.stringify(guide) !== JSON.stringify(full.guide))
          throw Error('prediction differs from full simulation');
        if (i >= 0) {
          preview.push(mid - start);
          play.push(end - mid);
        }
      }
      probes[name] = { preview: stats(preview), play: stats(play) };
    }
    return probes;
  }
  // Measure a real post-break NPC turn, not the inexpensive opening stroke.
  const openings = [];
  if (scene === 'npc') {
    for (let seed = 17413; seed < 17416; seed++) {
      m.start('duel', 'player', seed);
      const record = await worker.request('play', {
        balls: s.balls,
        shot: { yaw: 0.01, tipRight: 0, tipUp: 0, power: 0.95 },
      });
      openings.push({ seed, record });
    }
  }
  let sample = [],
    previous = 0,
    sequence = 0,
    preview = [],
    plans = [],
    submission = [],
    visible = 0,
    marked = 0;
  const rings = stage.guide.root.getObjectByName('Predicted first contact');
  const raw = worker.request.bind(worker),
    views = {};
  let measured = false;
  worker.request = async (task, data) => {
    const t = performance.now(),
      result = await raw(task, data);
    if (measured)
      (task === 'preview' ? preview : task === 'npc' ? plans : submission).push(performance.now() - t);
    return result;
  };
  function start() {
    if (scene === 'npc') {
      const { seed, record } = openings[sequence++ % openings.length];
      m.start('duel', 'player', seed);
      m.game.settle(record);
      m.route();
      if (m.screen !== 'thinking' || !m.game.ready) throw Error('missing open-table NPC turn');
    } else reset(scene === 'break' ? 'break' : 'drill');
    if (scene === 'aim' || scene === 'break') s.toggleAim();
  }
  const untilWarm = scene === 'walk' || scene === 'aim' ? 2200 : 3900;
  let phaseAt = 0,
    shootAt = 0,
    firstShot,
    watch = false;
  try {
    start();
    const startAt = await next();
    let origin = 0;
    while (true) {
      const now = await next(),
        t = (now - startAt) * 0.001;
      if (document.hidden) throw Error('background tab');
      if (m.screen === 'error') throw Error(m.error);
      if (!measured && now - startAt >= untilWarm) {
        measured = true;
        origin = previous = now;
      }
      if (measured && now > previous) {
        const dt = now - previous;
        sample.push(dt);
        if (watch) {
          firstShot = Math.max(firstShot ?? 0, dt);
          if (now - shootAt > 480) watch = false;
        }
        const state = document.querySelector('#game').dataset.state;
        views[state] = (views[state] || 0) + 1;
        if (stage.guide.root.visible) {
          visible++;
          if (rings.visible && rings.count > 0) marked++;
        }
        previous = now;
        if (now - origin >= seconds * 1e3) break;
      }
      if (scene === 'walk') {
        keys.clear();
        keys.add(Math.cos(t * 1.43) > 0 ? 'KeyA' : 'KeyD');
        s.look = 0.17 * Math.sin(t * 0.62);
      } else if (scene === 'aim') {
        s.move(2.2 * Math.cos(t * 4.03), 0, true, false);
        updatePreview(performance.now());
      } else if (scene === 'break') {
        if (s.phase === 'walk') {
          start();
          phaseAt = now;
        }
        if (s.phase === 'aim') {
          s.press(now);
          phaseAt = now;
        }
        if (s.phase === 'charging' && now - phaseAt > 1900) {
          m.release(now);
          shootAt = now;
          watch = measured && firstShot === undefined;
        }
        if (s.phase === 'follow' && s.time > 2.4) start();
      } else if (scene === 'npc') {
        if ((s.phase === 'follow' && s.time > 0.53) || m.screen === 'player') start();
      }
    }
    return {
      fps: +((sample.length * 1000) / sample.reduce((a, b) => a + b, 0)).toFixed(2),
      frame: stats(sample),
      preview: stats(preview),
      plan: stats(plans),
      submit: stats(submission),
      firstShot,
      views,
      visible,
      marked,
      info: info(),
    };
  } finally {
    keys.clear();
    worker.request = raw;
  }
}
