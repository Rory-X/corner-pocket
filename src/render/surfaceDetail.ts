import * as T from 'three';

// A single, repeatable, linear detail map. RG are the slope of a field of
// pores, B is uneven pigment, A is fine fibre/follicle coverage. Let texture
// filtering integrate the relief at a distance rather than scintillate.
let grain: T.DataTexture | undefined;
function microstructure() {
  if (grain) return grain;
  const size = 256, count = size*size;
  let seed = 18459;
  const rand = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const at = (x:number,y:number) => (x & 255) + ((y & 255)<<8);
  const field = new Float32Array(count), flecks = new Float32Array(count);
  for(let i=0;i<count;i++) field[i]=.28*(rand()-.5);
  for(let i=0;i<3440;i++) {
    const x=rand()*size, y=rand()*size, radius=.45+rand()*.96;
    for(let a=Math.floor(x)-2;a<=x+2;a++) for(let b=Math.floor(y)-2;b<=y+2;b++) {
      const d=((a-x)**2+.68*(b-y)**2)/(radius*radius);
      field[at(a,b)]+=(.42*d-.84)*Math.exp(-d);
    }
  }
  for(let i=0;i<117;i++){
    const x=rand()*size, y=rand()*size, curl=rand()*.32+.06, bend=rand()*.56-.25;
    const n=7+Math.floor(rand()*18);
    for(let j=0;j<n;j++){
      const u=x+j*(bend+curl*j/n), a=Math.floor(u), b=Math.floor(y+j);
      const opacity=.94*(1-j/n);
      flecks[at(a,b)]+=(1-(u-a))*opacity;
      flecks[at(a+1,b)]+=(u-a)*opacity;
    }
  }
  const rgba=new Uint8ClampedArray(count*4);
  for(let i=0;i<count;i++){
    const x=i&255,y=i>>8;
    rgba[4*i]=128+128*(field[at(x-1,y)]-field[at(x+1,y)]);
    rgba[4*i+1]=128+128*(field[at(x,y-1)]-field[at(x,y+1)]);
    rgba[4*i+2]=135+field[i]*94+67*(rand()+rand()-1);
    rgba[4*i+3]=255*flecks[i];
  }
  grain=new T.DataTexture(new Uint8Array(rgba.buffer),size,size);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  grain.generateMipmaps=true;
  grain.minFilter=T.LinearMipmapLinearFilter;
  grain.magFilter=T.LinearFilter;
  grain.anisotropy=4;
  grain.needsUpdate=true;
  return grain;
}

// Millimetres in the original mesh, not world or camera space. No per-frame
// vertex work. Share the same landmarks between the posed hand and its cutaway.
export function skinLandmarks(mesh:T.SkinnedMesh) {
  const {position,skinIndex}=mesh.geometry.attributes;
  const {bones,boneInverses}=mesh.skeleton;
  const rest=boneInverses.map(m=>new T.Vector3().setFromMatrixPosition(m.clone().invert()).multiplyScalar(1000));
  const origin=(n:string)=>rest[bones.findIndex(b=>b.name===n)];
  const coords=new T.BufferAttribute(new Float32Array(position.count*4),4);
  const p=new T.Vector3();
  for(const side of ['l','r']){
    const wrist=origin('hand_'+side),elbow=origin('lowerarm_'+side);
    const axis=wrist.clone().sub(elbow).normalize();
    const across=origin('index_01_'+side).clone().sub(origin('pinky_01_'+side)).normalize();
    across.projectOnPlane(axis).normalize();
    const out=axis.clone().cross(across).normalize().multiplyScalar(side==='r'?1:-1);
    for(let i=0;i<position.count;i++){
      const id=skinIndex.getX(i),name=bones[id].name;
      if(!name.endsWith('_'+side))continue;
      p.fromBufferAttribute(position,i).multiplyScalar(1000);
      const finger=/^(index|middle|pinky|ring|thumb)_0([123])_/.exec(name);
      if(finger){
        const k=Number(finger[2]);
        const segment=k===3?new T.Vector3().fromArray(bones[id].userData.tipOffset).multiplyScalar(1000):
          origin(`${finger[1]}_0${k+1}_${side}`).clone().sub(rest[id]);
        const length=segment.length();
        p.sub(rest[id]);
        const u=p.dot(segment)/length;
        const crease=k===3?Math.abs(u):Math.min(Math.abs(u),Math.abs(u-length));
        coords.setXYZW(i,crease,p.dot(across),p.dot(out),2);
      }else if(/^(upperarm|lowerarm|hand)_/.test(name)){
        p.sub(wrist);
        coords.setXYZW(i,-p.dot(axis),p.dot(across),p.dot(out),1);
      }
    }
  }
  mesh.geometry.setAttribute('dermis',coords);
}

const skin = `
  vec4 relief=texture2D(film,vMapUv*41.);
  vec4 variation=texture2D(film,vMapUv*9.7);
  float flush=texture2D(film,vMapUv*1.71).b-.5;
  float tone=.34*(relief.b-.5)+.245*(variation.b-.5);
  diffuseColor.rgb*=vec3(1.+tone+.25*flush, .98+tone-.08*flush, .97+tone-.18*flush);
  vec2 slope=(relief.rg-.5)*.47+(variation.rg-.5)*.112;
  float fibre=0.;
  float nail=0.;
  float crease=0.;
  float thin=0.;
`;
const hands=`
  float arm=smoothstep(.1,.99,site.w)*(1.-smoothstep(1.01,1.9,site.w));
  float finger=smoothstep(1.12,1.97,site.w);
  float u=site.x, v=site.y, z=site.z;
  float outer=smoothstep(5.,21.,z);
  float creaseD=u+.33*sin(v*1.45)+.64*flush;
  crease=finger*(1.-smoothstep(1.,7.,u))*(.27+.73*pow(.5+.5*cos(creaseD*3.2),3.));
  float forearm=arm*smoothstep(5.,49.,u)*(1.-smoothstep(235.,287.,u));
  float wrist=arm*exp(-pow(abs(u-12.)/10.,2.))*(1.-.85*outer)*.57;
  crease+=wrist*pow(.5+.5*sin(.88*u+.097*v+1.86*flush),7.);
  float knuckle=exp(-.009*u*u)*finger;
  float heat=.59*knuckle+.6*arm*exp(-.00055*pow(abs(u-267.),2.))+.17*finger;
  thin=.44*finger;
  float vein=v+4.*sin(u*.038+1.3)+1.1*sin(u*.12+v*.08)+.033*u+flush*3.;
  float branch=v-.22*u+34.+4.*sin(u*.054);
  float blood=forearm*outer*(.88*exp(-.081*vein*vein)+.7*exp(-.146*branch*branch)*smoothstep(80.,141.,u));
  float fuzz=min(.35,texture2D(film,vMapUv*4.).a)*outer*forearm;
  diffuseColor.rgb*=vec3(1.-.123*blood,.997-.197*heat,.98-.235*heat+.035*blood)
                   *(1.-.48*fuzz-.29*crease);
  float edge=smoothstep(.446,.51,details.x);
  nail=smoothstep(.19,.77,details.y)*(1.-edge);
  diffuseColor.rgb=mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.96,1.04,1.12)+vec3(.07,.028,.03),nail);
  vec2 st=vec2(textile.x+.32*textile.z,textile.z-.35*textile.x);
  float lod=1.-smoothstep(.26,1.16,max(fwidth(st.x),fwidth(st.y)));
  vec2 strands=sin(vec2(st.x+st.y,st.x-st.y)*vec2(4.5,4.1));
  float weave=lod*strands.x*strands.y;
  float top=details.z*smoothstep(12.,29.,st.y)*(1.-smoothstep(87.,107.,st.y));
  float panel=abs(st.x+41.)-.027*st.y;
  float cord=1.-smoothstep(.34,1.38,abs(panel-13.));
  float stitch=1.-smoothstep(.2,.42,abs(fract(st.y*.252)-.5));
  float vents=1.-smoothstep(.43,.84,length(mod(st+1.88,3.76)-1.88));
  float inset=top*(1.-smoothstep(10.,13.,panel));
  float seam=(1.-smoothstep(.0,.08,abs(details.x-.525)));
  vec3 spandex=mix(vec3(.005,.008,.011),vec3(.018,.036,.049),smoothstep(.48,.67,details.x));
  spandex*=1.+.41*weave+.68*(variation.b-.5)+.22*flush-.31*crease;
  spandex*=1.+inset*(.53-.96*vents*lod)-.51*seam;
  spandex=mix(spandex,vec3(.147,.197,.18),cord*top*(.25+.75*stitch));
  spandex+=vec3(.064,.077,.064)*(1.-smoothstep(.01,.034,abs(details.x-.57)));
  spandex=mix(spandex,vec3(.49,.18,.046),top*(1.-smoothstep(.84,1.55,abs(abs(st.y-.39*st.x-69.)-2.65)))*(1.-smoothstep(5.,8.,abs(st.x+41.))));
  diffuseColor.rgb=mix(diffuseColor.rgb,spandex,edge);
  fibre=edge;
  slope=mix(slope*(1.-.75*nail),.21*lod*strands+.2*(variation.rg-.5),edge);
`;
const finish=`
  vec3 nWorld=transformDirectionByInverseViewMatrix(normal,viewMatrix);
  vec3 eyeDir=normalize(vViewPosition);
  float grazing=pow(1.-saturate(dot(normal,eyeDir)),2.);
  float window=saturate(dot(nWorld,normalize(vec3(-.78,.43,.51))));
  float bar=saturate(dot(nWorld,normalize(vec3(.8,.51,.24))));
  vec3 bounce=vec3(.115,.21,.312)*window+vec3(.233,.107,.05)*bar;
  // Wrap diffuse through the terminator; keep pore highlights crisp rather
  // than blurring the entire shading result or the incoming colour texture.
  float lit=dot(nWorld,normalize(vec3(.36,.8,-.5)));
  float wrap=saturate((lit+.41)/1.41)-saturate(lit);
  outgoingLight*=vec3(.87,.887,.924);
  outgoingLight+=diffuseColor.rgb*(bounce+(1.-fibre)*vec3(.27,.086,.045)*wrap*(1.+thin));
  outgoingLight+=grazing*(bounce*mix(.42,.232,fibre)+vec3(.004,.006,.007));
`;

// Keep the garment print, face controls and existing normal/roughness maps.
// All passes share one detail texture, and no additional render target.
export function finishSkin(m:T.MeshStandardMaterial, body:boolean) {
  const previous=m.onBeforeCompile;
  const channels=body?'varying vec4 site; varying vec3 textile; varying vec3 details;':'';
  m.onBeforeCompile=(s,renderer)=>{
    previous.call(m,s,renderer);
    s.uniforms.film={value:microstructure()};
    if(body) s.vertexShader=channels+`attribute float bridgeCover; attribute vec2 handFinish; attribute vec4 dermis;\n`+
      s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      textile=position*1000.; details=vec3(bridgeCover,handFinish); site=dermis;`);
    s.fragmentShader=channels+'uniform sampler2D film;\n'+s.fragmentShader
      .replace('#include <map_fragment>',`#include <map_fragment>\n${skin}${body?hands:''}`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor-.083+.37*(variation.b-.5)+.22*flush+.12*crease,.39,.86);
        roughnessFactor=mix(mix(roughnessFactor,.31,nail),.82,fibre);`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        normal=normalize(normal+tbn[0]*slope.x+tbn[1]*slope.y);`)
      .replace('#include <opaque_fragment>',finish+'\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey=()=>body?'dermis-arm-1':'dermis-face-1';
}

export function finishCloth(m:T.MeshStandardMaterial, player:boolean){
  const previous=m.onBeforeCompile;
  m.onBeforeCompile=(s,renderer)=>{
    previous.call(m,s,renderer);
    s.uniforms.film={value:microstructure()};
    s.fragmentShader='uniform sampler2D film;\n'+s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 cotton=texture2D(film,vMapUv*19.);
        float dye=texture2D(film,vMapUv*3.1).b-.5;
        vec2 thread=vMapUv*2048.;
        float detail=1.-smoothstep(.55,2.,max(fwidth(thread.x),fwidth(thread.y)));
        float nap=detail*sin(4.2*thread.y)*sin(5.3*thread.x+sin(4.2*thread.y));
        diffuseColor.rgb*=1.+.23*nap+.45*(cotton.b-.5)+.285*dye;
        ${player?`diffuseColor.rgb=mix(diffuseColor.rgb, diffuseColor.rgb*vec3(.71,.775,.82)+vec3(.012,.003,.002),smoothstep(.9,1.0,restPos.y));`:''}`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        normal=normalize(normal+tbn[0]*((cotton.r-.5)*.45+.074*nap)+tbn[1]*(cotton.g-.5)*.42);`)
      .replace('#include <opaque_fragment>',`float fibre=1.,thin=0.;\n${finish}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>player?'club-knit-1':'oxford-1';
}
