import { startingRotation } from './rotations.ts';
import * as T from 'three';
import { H, R, color, OB_POCKETS } from '../game/constants.ts';
import type { Ball, Playback, Point, Geometry } from '../game/types.ts';
import { label, mesh, surface, type Parent } from './primitives.ts';

function ballFinish(id: number, lag = false) {
  const m = surface(0xffffff, 0.163);
  m.map = label(512, 256, (c) => {
    c.fillStyle = lag ? '#ffc333' : id === 0 ? '#fffbef' : color[id > 8 ? id - 8 : id];
    c.fillRect(0, 0, 512, 256);
    if (!id || lag) return;
    c.fillStyle = '#fff9e5';
    if (id > 8) {
      c.fillRect(0, 0, 512, 77);
      c.fillRect(0, 179, 512, 77);
    }
    for (const x of [128, 384]) {
      c.fillStyle = '#fff8e7';
      c.beginPath();
      c.arc(x, 128, 38, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 1.9;
      c.strokeStyle = '#dccfad';
      c.stroke();
      c.fillStyle = '#110e0e';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = `bold ${id >= 10 ? 45 : 53}px Arial`;
      c.fillText(String(id), x, id === 9 || id === 6 ? 126 : 130);
      if (id === 6 || id === 9) c.fillRect(x - 13, 149, 26, 3.3);
    }
  });
  // Reflection of the rectangular table light and bar windows on the phenolic finish.
  m.onBeforeCompile = (s) => {
    s.vertexShader =
      'varying vec3 origin;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\norigin=modelMatrix[3].xyz;',
      );
    s.fragmentShader =
      'varying vec3 origin;\n' +
      s.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec3 refl = transformDirectionByInverseViewMatrix(reflect(-normalize(vViewPosition), normal), viewMatrix);
      vec2 q = abs(origin.xz+refl.xz*(2.232-origin.y)/max(.001,refl.y));
      vec2 windowCoord = abs(vec2(refl.x,refl.y-.27))/max(.001,-refl.z);
      float skylight=(1.-smoothstep(.33,.39,windowCoord.x))*(1.-smoothstep(.115,.154,windowCoord.y));
      float bars=smoothstep(.07,.11,abs(fract(windowCoord.x*6.)-.5));
      outgoingLight+=vec3(.12,.225,.33)*bars*skylight;
      vec2 rect = 1.0 - smoothstep(vec2(.284,.785),vec2(.396,.894),q);
      float bounce = max(0.,-refl.y-.53);
      outgoingLight += vec3(1.,.954,.85)*(rect.x*rect.y*(.82+.6*smoothstep(.002,.028,q.x)) + .14*pow(max(0.,refl.y),6.));
      outgoingLight += vec3(.45,.7,.67)*bounce*.16;
      float side=1.-smoothstep(.02,.107,abs(refl.y-.117));
      outgoingLight+=side*mix(vec3(.126,.046,.014),vec3(.034,.071,.084),smoothstep(-.4,.42,refl.x));
      #include <opaque_fragment>`,
      );
  };
  return m;
}
// One pass for all 16 moving contact shadows. Matrix Y scale carries intensity
// on the horizontal quad; dropping below the felt turns off both lobes.
function makeShadows() {
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 disk;varying vec2 offset;varying float opacity;
    void main(){
      disk=position.xy;opacity=instanceMatrix[1].y;
      offset=instanceMatrix[3].xz*vec2(.15,.068);
      vec3 p=instanceMatrix[3].xyz+vec3(disk.x,0.,disk.y)*.074;
      gl_Position=opacity>0.?projectionMatrix*modelViewMatrix*vec4(p,1.):vec4(2.,2.,2.,1.);
    }`,
    fragmentShader: `varying vec2 disk;varying vec2 offset;varying float opacity;
    void main(){
      vec2 delta=disk-offset;
      float broad=.68*exp(-5.33*dot(delta,delta));
      float contact=.88*exp(-13.3*dot(disk,disk));
      gl_FragColor=vec4(.002,.009,.006,opacity*(broad+contact*(1.-broad)));
      #include <colorspace_fragment>
    }`,
  });
  const g = new T.PlaneGeometry(2, 2);
  // In the shader +Y of the plane maps onto +Z; reverse winding toward +Y.
  mat.side = T.BackSide;
  const shadows = new T.InstancedMesh(g, mat, 16);
  shadows.name = 'Cloth contact shadows';
  shadows.instanceMatrix.setUsage(T.DynamicDrawUsage);
  shadows.frustumCulled = false;
  return shadows;
}
function makeBall(scene: Parent, id: number, geometry: T.SphereGeometry) {
  const ball = mesh(scene, geometry, ballFinish(id));
  return {
    ball,
    finish: ball.material,
    base: new T.Quaternion(),
    hideAt: Infinity,
    dropX: 0,
    dropY: 0,
    dropZ: 0,
    sink: undefined as Point | undefined,
  };
}
const q = new T.Quaternion(),
  end = new T.Quaternion();
export class BallSet {
  private shadows = makeShadows();
  private transform = new T.Matrix4();
  private items: ReturnType<typeof makeBall>[];
  private mouths: Geometry['pockets'];
  private lagBall = ballFinish(1, true);
  setLag(active: boolean) {
    const item = this.items[1];
    item.ball.material = active ? this.lagBall : item.finish;
  }
  constructor(scene: Parent, geometryData: Geometry) {
    scene.add(this.shadows);
    this.mouths = geometryData.pockets;
    const geometry = new T.SphereGeometry(R, 48, 32);
    this.items = Array.from({ length: 16 }, (_, id) => makeBall(scene, id, geometry));
  }
  private position(id: number, x: number, y: number, z: number, visible = true) {
    const { ball } = this.items[id];
    ball.visible = visible;
    ball.position.set(x, H + z, -y);
    const cast = visible && z >= R - 0.003 && Math.abs(x) < 0.645 && Math.abs(y) < 1.276;
    this.transform.makeTranslation(x, H + 0.00068, -y);
    this.transform.elements[5] = cast ? Math.min(1, R / Math.max(R, z)) : 0;
    this.shadows.setMatrixAt(id, this.transform);
    this.shadows.instanceMatrix.needsUpdate = true;
  }
  rest(balls: Ball[], reset = false) {
    this.items.forEach((it, id) => {
      const pos = balls.find((b) => b.id === id);
      this.position(id, pos?.x ?? 0, pos?.y ?? 0, R, !!pos);
      if (reset) it.ball.quaternion.copy(startingRotation(id));
      it.base.copy(it.ball.quaternion);
      it.hideAt = Infinity;
    });
  }
  capture() {
    return this.items.map((o) => o.ball.quaternion.clone());
  }
  orient(q: readonly T.Quaternion[]) {
    this.items.forEach((it, id) => {
      it.base.copy(q[id]);
      it.ball.quaternion.copy(q[id]);
    });
  }
  begin(p: Playback) {
    for (const e of p.events) {
      if (e.kind !== 'down' && e.kind !== 'off') continue;
      const it = this.items[e.ball];
      it.hideAt = e.t;
      it.sink = e.kind === 'down' ? this.mouths[OB_POCKETS.indexOf(e.pocket)].center : undefined;
      const n = p.frames.length / (7 * p.ids.length) - 1;
      const i = Math.max(0, Math.ceil((e.t / p.duration) * n) - 1);
      const j = (i * p.ids.length + p.ids.indexOf(e.ball)) * 7;
      it.dropX = p.frames[j];
      it.dropY = p.frames[j + 1];
      it.dropZ = p.frames[j + 2];
    }
  }
  /** Current, visible position only. A spectator must not anticipate a pot. */
  get cuePosition() {
    const cue = this.items[0].ball;
    return cue.visible ? cue.position : null;
  }
  sample(p: Playback, t: number) {
    const { ids, frames: f, duration } = p;
    const stride = 7 * ids.length,
      n = f.length / stride - 1;
    const time = duration > 0 ? Math.min(1, t / duration) * n : n,
      frame = Math.min(Math.floor(time), n - 1),
      a = time - frame;
    let moving = 0,
      weightedX = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i],
        it = this.items[id],
        j = frame * stride + i * 7,
        k = j + stride;
      if (t >= it.hideAt) {
        const dt = t - it.hideAt;
        // Continue into the pocket throat instead of popping to its centre on the event tick.
        const pocket = it.sink;
        const progress = Math.min(1, dt / 0.096);
        const x = it.dropX + progress * ((pocket?.x ?? it.dropX) - it.dropX);
        const y = it.dropY + progress * ((pocket?.y ?? it.dropY) - it.dropY);
        this.position(id, x, y, it.dropZ - 5 * dt * dt, dt < 0.127);
        continue;
      }
      const skipEnd = ((frame + 1) * duration) / n >= it.hideAt;
      const b = skipEnd ? 0 : a;
      const x = f[j] + (f[k] - f[j]) * b,
        y = f[j + 1] + (f[k + 1] - f[j + 1]) * b,
        z = f[j + 2] + (f[k + 2] - f[j + 2]) * b;
      this.position(id, x, y, z);
      q.set(f[j + 4], f[j + 6], -f[j + 5], f[j + 3]);
      end.set(f[k + 4], f[k + 6], -f[k + 5], f[k + 3]);
      it.ball.quaternion.copy(q.slerp(end, b).multiply(it.base));
      // Contact sound belongs on the felt, not in flight or in a pocket.
      if (!skipEnd && Math.abs(z - R) < 0.001) {
        const speed = (Math.hypot(f[j] - f[k], f[j + 1] - f[k + 1]) * n) / Math.max(0.001, duration);
        moving += speed;
        weightedX += x * speed;
      }
    }
    return { speed: moving, pan: moving > 0 ? weightedX / moving : 0 };
  }
}
