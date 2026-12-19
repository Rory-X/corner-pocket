import * as T from 'three';
import type { Playback } from '../game/types.ts';

// Cross only disjoint angles, never orbit the camera through a player or a lamp.
// Keep one frame on the GPU; no readPixels, second scene render, or extra physics.
export function makeDissolve(renderer: T.WebGLRenderer) {
  const scene = new T.Scene(),
    camera = new T.Camera();
  const uniforms = { still: { value: null as T.FramebufferTexture | null }, opacity: { value: 0 } };
  const material = new T.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms,
    vertexShader: `varying vec2 st;
      void main(){st=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    // The framebuffer has already been tone-mapped and encoded for the display.
    fragmentShader: `uniform sampler2D still; uniform float opacity; varying vec2 st;
      void main(){gl_FragColor=vec4(texture2D(still,st).rgb,opacity);}`,
  });
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  plane.frustumCulled = false;
  scene.add(plane);
  const size = new T.Vector2();
  let source: 'cue' | 'rest' | 'walk' | 'reply' | null = null;
  let duration = 0,
    elapsed = 0,
    age = 0;
  function reset(resize = false) {
    source = null;
    duration = 0;
    if (resize) {
      uniforms.still.value?.dispose();
      uniforms.still.value = null;
    }
  }
  function capture(kind: NonNullable<typeof source>) {
    if (duration || (kind === 'rest' && source === kind)) return;
    if (!uniforms.still.value) {
      renderer.getDrawingBufferSize(size);
      uniforms.still.value = new T.FramebufferTexture(size.x, size.y);
    }
    renderer.copyFramebufferToTexture(uniforms.still.value);
    source = kind;
    age = 0;
  }
  function start(kind: NonNullable<typeof source>, seconds: number) {
    const ready = kind === source && seconds >= 0.045 && age < (kind === 'rest' ? 0.65 : 0.085);
    reset();
    if (ready) {
      elapsed = 0;
      duration = seconds;
    }
    return ready;
  }
  function draw(dt: number) {
    age += dt;
    if (!duration) return;
    elapsed += dt;
    if (elapsed >= duration) return reset();
    uniforms.opacity.value = 1 - T.MathUtils.smoothstep(elapsed, 0, duration);
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    try {
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = auto;
    }
  }
  return { capture, start, draw, reset };
}

// Never cover first contact with the outgoing cue-camera image. The cut is
// immediate for a frozen ball, a very short shot or a nearby cushion.
export function exitTime(record: Playback, elapsed: number) {
  const first = record.events.find((e) => (e.kind === 'hit' ? !e.a || !e.b : !e.ball));
  return Math.max(0, Math.min(0.115, (first?.t ?? record.duration) - elapsed - 0.025));
}
