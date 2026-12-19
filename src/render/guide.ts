import * as T from 'three';
import { R, H } from '../game/constants.ts';
import { makeContactRings } from './contact.ts';
import type { Ball, Point, Preview } from '../game/types.ts';
import { group, mesh, type Parent } from './primitives.ts';

// Lane geometry lies on the cloth; depth testing (including against the balls) is intentional.
function ribbon(parent: Parent, outgoing: boolean) {
  const positions = new T.BufferAttribute(new Float32Array(49 * 6), 3);
  const uv = new T.BufferAttribute(new Float32Array(49 * 4), 2);
  const indices: number[] = [];
  for (let i = 0; i < 48; i++) {
    const j = i * 2;
    indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', positions);
  geo.setAttribute('uv', uv);
  geo.setIndex(indices);
  const mat = new T.ShaderMaterial({
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
    forceSinglePass: true,
    uniforms: { outgoing: { value: outgoing } },
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec2 vUv;uniform bool outgoing;
      void main(){
        // Overscan by 25% so the soft halo falls outside the actual ball-width edge.
        float u=abs(vUv.x-.5)*2.5;
        float px=max(.009,fwidth(u));
        float d=abs(u-1.);
        float edge=1.-smoothstep(.008,.027+px*.95,d);
        float halo=exp(-d*16.0);
        float body=1.-smoothstep(.97,1.02,u);
        float strength=outgoing ? 1.-smoothstep(.23,1.,vUv.y) : smoothstep(.0,.055,vUv.y);
        float alpha=(outgoing ? .29 : .125)*body+.19*halo+.71*edge;
        vec3 ivory=mix(vec3(.71,.92,.84),vec3(1.,.938,.73),edge+halo*.35);
        gl_FragColor=vec4(ivory,min(.95,alpha)*strength);
        #include <colorspace_fragment>
      }`,
  });
  const o = mesh(parent, geo, mat);
  o.frustumCulled = false;
  return function set(points: Point[]) {
    o.visible = points.length >= 2;
    for (let i = 0; i < points.length; i++) {
      const p = points[i],
        a = points[Math.max(i - 1, 0)],
        b = points[Math.min(i + 1, points.length - 1)];
      const scale = (1.25 * R) / Math.max(1e-8, Math.hypot(b.x - a.x, b.y - a.y));
      const dx = (b.y - a.y) * scale,
        dy = (b.x - a.x) * scale;
      positions.setXYZ(2 * i, p.x - dx, H + 0.00046, -p.y - dy);
      positions.setXYZ(2 * i + 1, p.x + dx, H + 0.00046, -p.y + dy);
      uv.setXY(2 * i, 0, i / (points.length - 1));
      uv.setXY(2 * i + 1, 1, i / (points.length - 1));
    }
    positions.needsUpdate = uv.needsUpdate = true;
    geo.setDrawRange(0, Math.max(0, points.length - 1) * 6);
  };
}
export function makeGuide(parent: Parent) {
  const root = group(parent),
    targets = makeContactRings(root),
    main = ribbon(root, false),
    short = ribbon(root, true);
  const mat = new T.MeshBasicMaterial({
    color: 0xfff0c9,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const ghost = mesh(root, new T.RingGeometry(R - 0.00136, R + 0.0007, 64), mat);
  ghost.rotation.x = -Math.PI / 2;
  const halo = mesh(
    root,
    new T.SphereGeometry(R, 48, 28),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying float rim;void main(){vec4 p=modelViewMatrix*vec4(position,1.);
      rim=1.-max(0.,dot(normalMatrix*normal,normalize(-p.xyz)));gl_Position=projectionMatrix*p;}`,
      fragmentShader: `varying float rim;void main(){gl_FragColor=vec4(1.,.967,.854,.018+.19*pow(rim,1.75)+.72*smoothstep(.66,.94,rim));}`,
    }),
  );
  root.visible = false;
  return {
    root,
    set(g: Preview, balls: readonly Ball[]) {
      targets(g.first, balls);
      main(g.path);
      const p = g.path.at(-1)!;
      halo.visible = ghost.visible = g.first.length > 0;
      ghost.position.set(p.x, H + 0.0011, -p.y);
      halo.position.set(p.x, H + R, -p.y);
      const d = g.outgoing;
      short(
        d
          ? [0, 1].map((t) => ({
              x: d.start.x + d.dir.x * (R * 0.95 + d.stub * t),
              y: d.start.y + d.dir.y * (R * 0.95 + d.stub * t),
            }))
          : [],
      );
    },
  };
}
