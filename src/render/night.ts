import * as T from 'three';
import { label, random } from './primitives.ts';

// Original cut-paper city layers. The foreground is sampled at a different
// apparent depth through the mullions; it is never attached to the camera.
function district(near: boolean) {
  const rng = random(near ? 379 : 186);
  const w = 2048,
    h = 512;
  const map = label(w, h, (c) => {
    const lights = ['#f7cc7c', '#ceb89c', '#c3d8df', '#d7743f', '#7ec0cb'];
    if (!near) {
      const sky = c.createLinearGradient(0, 0, 0, h);
      for (const [t, color] of [
        [0, '#0b1830'],
        [0.36, '#1b3750'],
        [0.64, '#455263'],
        [1, '#142832'],
      ] as const)
        sky.addColorStop(t, color);
      c.fillStyle = sky;
      c.fillRect(0, 0, w, h);
      for (let j = 0; j < 230; j++) {
        c.fillStyle = `rgba(194,221,255,${0.1 + rng() * 0.65})`;
        c.fillRect(rng() * w, rng() * 218, 1.6, 1.6);
      }
    }
    function block(x: number, width: number, top: number, shade: string) {
      c.fillStyle = shade;
      c.fillRect(x, top, width, h);
      c.fillRect(x + width * 0.09, top - 12, width * 0.4, 13);
      c.fillRect(x + width * 0.74, top - 6, width * 0.17, 7);
      if (rng() > 0.58) {
        const antenna = x + width * 0.32;
        c.fillRect(antenna, top - 50, 2, 43);
        c.fillRect(antenna - 4, top - 33, 10, 3);
        c.fillStyle = '#fa5a35';
        c.fillRect(antenna - 1, top - 51, 4, 3);
      }
      const dx = near ? 28 : 11,
        dy = near ? 42 : 16;
      for (let y = top + 14; y < h; y += dy) {
        for (let xx = x + 6; xx < x + width - dx * 0.69; xx += dx) {
          const lit = rng();
          c.globalAlpha = lit > 0.79 ? 0.32 + rng() * 0.63 : 0.72;
          c.fillStyle = lit > 0.79 ? lights[Math.floor(rng() * lights.length)] : '#0a1420';
          if (lit > 0.92) {
            c.shadowColor = c.fillStyle;
            c.shadowBlur = 9;
          }
          c.fillRect(xx, y, dx * 0.53, dy * 0.49);
          c.shadowBlur = 0;
          if (near) {
            c.fillStyle = shade;
            c.fillRect(xx, y + dy * 0.23, dx * 0.58, 1.8);
            c.fillRect(xx + dx * 0.27, y, 1.6, dy * 0.5);
            c.fillStyle = '#273239';
            c.fillRect(xx - 2, y + dy * 0.51, dx * 0.61, 2);
          }
          c.globalAlpha = 1;
        }
      }
      if (near) {
        c.fillStyle = '#151a21';
        c.fillRect(x, top + 3, width, 5);
        if (width > 123) {
          const bx = x + width * 0.38;
          for (let y = top + 36; y < 508; y += 42) {
            c.fillStyle = '#0e121a';
            c.fillRect(bx, y, 56, 4);
            c.fillRect(bx, y - 11, 56, 2);
            for (let xx = bx; xx < bx + 56; xx += 6) c.fillRect(xx, y - 10, 1, 10);
            c.save();
            c.translate(bx, y);
            c.rotate(0.75);
            c.fillRect(0, 0, 61, 3);
            c.restore();
          }
        }
      }
    }
    for (let x = 0; x < w;) {
      const width = near ? 97 + Math.floor(rng() * 115) : 35 + Math.floor(rng() * 76);
      const top = near ? 238 + rng() * 130 : 75 + rng() * 195;
      const shade = near ? (rng() > 0.5 ? '#172430' : '#182331') : rng() > 0.5 ? '#24364a' : '#203042';
      block(x, width, top, shade);
      x += width;
    }
    if (near)
      for (let i = 0; i < 5; i++) {
        const x = i * 390 + 93 + rng() * 114,
          y = 298 + rng() * 83;
        c.fillStyle = '#0b171f';
        c.fillRect(x, y, 5, 220);
        c.fillRect(x - 30, y - 4, 35, 5);
        for (const blur of [75, 26, 11]) {
          c.shadowBlur = blur;
          c.shadowColor = '#fd9944';
          c.fillStyle = '#ffe3a1';
          c.fillRect(x - 33, y, 16, 6);
        }
        c.shadowBlur = 0;
      }
  });
  map.wrapS = T.RepeatWrapping;
  return map;
}
export function windowPanorama() {
  return new T.ShaderMaterial({
    uniforms: { sky: { value: district(false) }, street: { value: district(true) } },
    vertexShader: `varying vec3 world;varying vec3 inward;varying vec2 pane;
   void main(){
     vec4 p=modelMatrix*vec4(position,1.);world=p.xyz;
     inward=mat3(modelMatrix)*normal;pane=uv;
     gl_Position=projectionMatrix*viewMatrix*p;
   }`,
    fragmentShader: `uniform sampler2D sky;uniform sampler2D street;
   varying vec3 world;varying vec3 inward;varying vec2 pane;
   void main(){
     vec3 n=normalize(inward),r=normalize(world-cameraPosition);
     vec3 u=cross(vec3(0.,1.,0.),n);
     float k=max(.21,-dot(n,r));
     vec2 ray=vec2(dot(u,r),r.y)/k;
     vec2 wall=vec2(dot(world,u),world.y-1.8);
     float shift=dot(n,vec3(.31,0.,.66));
     vec2 distant=(wall+ray*15.)/vec2(61.,15.25)+vec2(shift,.473);
     vec2 nearUV=(wall+ray*5.2)/vec2(28.,7.)+vec2(shift,.421);
     vec3 color=texture2D(sky,distant).rgb;
     vec4 streetView=texture2D(street,nearUV);
     color=mix(color,streetView.rgb,streetView.a);
     vec2 edge=min(pane,1.-pane);
     float gloss=pow(1.-k,2.);
     float fixture=(1.-smoothstep(.011,.042,abs(ray.y-.098)))*smoothstep(.28,.49,fract(ray.x*3.+.3));
     color*=.55+.25*smoothstep(.0,.09,min(edge.x,edge.y));
     color+=vec3(.062,.032,.016)*gloss+vec3(.117,.060,.018)*fixture;
     color+=vec3(.002,.004,.006);
     gl_FragColor=vec4(color,1.);
     #include <colorspace_fragment>
   }`,
  });
}
