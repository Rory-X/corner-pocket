import * as T from 'three';
import { H, R } from '../game/constants.ts';
import type { Ball, Preview } from '../game/types.ts';

/**
 * The first-contact IDs come from the same trace as the ghost, not the direction
 * stub (which is absent for a split hit). Draw in a plane normal to the sightline:
 * a ring on the cloth alone would collapse to a thin ellipse at cue height.
 */
export function makeContactRings(parent: T.Object3D) {
  const face = new T.PlaneGeometry(2, 2);
  const material = new T.ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    uniforms: { radius: { value: R } },
    vertexShader: `
      uniform float radius;
      varying vec2 disk;
      void main() {
        vec3 center = (modelViewMatrix * instanceMatrix[3]).xyz;
        float distanceToEye = max(length(center), radius * 1.01);
        vec3 towardEye = -center / distanceToEye;
        vec3 right = normalize(cross(vec3(0.,1.,0.), towardEye));
        vec3 up = cross(towardEye, right);
        // Project the sphere's exact tangent cone. Move the whole plane a little
        // toward the eye to keep the lower arc clear of the cloth, without x-ray.
        float forward = distanceToEye - radius * .52;
        float extent = radius * forward / sqrt(distanceToEye*distanceToEye-radius*radius);
        disk = position.xy * 1.85;
        vec3 point = -towardEye*forward + (disk.x*right + disk.y*up)*extent;
        gl_Position = projectionMatrix * vec4(point,1.);
      }`,
    fragmentShader: `
      varying vec2 disk;
      void main() {
        float r=length(disk);
        float px=max(.002,length(vec2(dFdx(r),dFdy(r))));
        float d=abs(r - 1.065 - .85*px);
        float w=max(.026,.84*px);
        float core=1.-smoothstep(max(.0,w-.58*px),w+.58*px,d);
        float glow=exp(-d/max(.085,1.75*px));
        float outside=smoothstep(.995,1.015+px*.33,r)*(1.-smoothstep(1.58,1.84,r));
        vec3 tint=mix(vec3(1.,.30,.035),vec3(1.,.77,.27),core);
        gl_FragColor=vec4(tint,outside*min(.99,core+.48*glow));
        #include <colorspace_fragment>
      }`,
  });
  const rings = new T.InstancedMesh(face, material, 15);
  rings.name = 'Predicted first contact';
  rings.count = 0;
  rings.frustumCulled = false;
  rings.renderOrder = 3;
  rings.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const world = new T.Matrix4();
  parent.add(rings);
  return (first: Preview['first'], balls: readonly Ball[]) => {
    let n = 0;
    for (const ball of balls) {
      if (!ball.id || !first.includes(ball.id)) continue;
      rings.setMatrixAt(n++, world.makeTranslation(ball.x, H + R, -ball.y));
    }
    rings.count = n;
    rings.visible = n > 0;
    if (n) rings.instanceMatrix.needsUpdate = true;
  };
}
