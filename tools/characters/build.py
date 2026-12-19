"""Build the clothed GLB actors. Only needed when changing character designs.

Run from the repository root with Python 3.12, NumPy, Node 24 and FFmpeg on PATH.
Source data, not the MPFB program, is used. No extracted archive paths are trusted.
"""
from pathlib import Path
import argparse
import hashlib
import json
import re
import shutil
import struct
import subprocess
import urllib.request
import zipfile

import numpy as np

import studio

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
CACHE = ROOT / '.scratch/model'
DEST = ROOT / 'src/characters'
MORPHS = {
    'host': {'african-male-young': .82, 'asian-male-young': .18,
             'universal-male-young-maxmuscle-averageweight': .35, 'head-age-incr': .4},
    'regular': {'caucasian-female-young': .6, 'asian-female-young': .15, 'caucasian-female-old': .25},
    'visitor': {'african-female-young': .59, 'asian-female-young': .13, 'caucasian-female-young': .28},
    'player': {
        'caucasian-male-young': .51, 'african-male-young': .32, 'asian-male-young': .17,
        'universal-male-young-maxmuscle-averageweight': .48,
        'universal-male-young-averagemuscle-maxweight': .09,
        'head-square': .37, 'chin-prominent-incr': .27, 'nose-width2-incr': .29,
        'l-cheek-bones-incr': .34, 'r-cheek-bones-incr': .29, 'neck-scale-horiz-incr': .16,
        'mouth-dimples-in': .24, 'chin-width-incr': .25, 'nose-curve-convex': .16,
    },
    'mark': {
        'caucasian-male-young': .52, 'asian-male-young': .22, 'caucasian-male-old': .26,
        'universal-male-young-maxmuscle-averageweight': .24,
        'universal-male-young-averagemuscle-maxweight': .26, 'head-age-incr': .38,
        'head-rectangular': .48, 'nose-curve-convex': .48, 'nose-hump-incr': .27,
        'chin-width-incr': .54, 'chin-cleft-incr': .56, 'chin-prominent-incr': .39,
        'l-cheek-bones-incr': .37, 'r-cheek-bones-incr': .45, 'forehead-temple-decr': .22,
        'l-cheek-inner-decr': .35, 'r-cheek-inner-decr': .29, 'neck-scale-horiz-incr': .36,
    },
}


# Outfit, footwear, hair, body material, height. The three secondary actors are
# only viewed across the room. Build lower LODs, not extra copies of the leads.
BACKGROUND = {
    'host': ('male_casualsuit03', 'shoes04', 'short03',
             'middleage_african_male/middleage_darkskinned_male_diffuse', 1.856),
    'regular': ('female_casualsuit01', 'shoes03', 'bob02',
                'middleage_caucasian_female/middleage_lightskinned_female_diffuse', 1.713),
    'visitor': ('female_casualsuit01', 'shoes01', 'ponytail01',
                'young_african_female/young_darkskinned_female_diffuse', 1.759),
}


def reduce_faces(faces, positions, uv):
    pairs, index = np.unique(faces.reshape(-1, 2), axis=0, return_inverse=True)
    payload = (struct.pack('<II', len(pairs), len(faces)) +
               positions[pairs[:, 0]].astype('<f4').tobytes() + uv[pairs[:, 1]].astype('<f4').tobytes() +
               index.astype('<u4').tobytes())
    result = subprocess.run(['node', str(HERE/'lod.mjs')], input=payload, stdout=subprocess.PIPE,
                            check=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    return pairs[np.frombuffer(result.stdout, dtype='<u4')].reshape(-1, 3, 2)


def sources(allow_download):
    CACHE.mkdir(parents=True, exist_ok=True)
    for url, digest in json.loads((HERE / 'sources.json').read_text()).items():
        path = CACHE / ('system.zip' if url.endswith('.zip') else url.rsplit('/', 1)[1])
        if not path.exists() and allow_download:
            print('Fetching', path.name, flush=True)
            with urllib.request.urlopen(url, timeout=180) as response, path.open('xb') as dest:
                shutil.copyfileobj(response, dest)
        with path.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != digest:
                raise ValueError(f'Unexpected source digest: {path.name}')


def parse_obj(raw, body=False):
    vertices, uv, triangles, groups = [], [], [], {}
    group = ''
    for line in raw.decode('utf8').splitlines():
        if line.startswith('v '):
            vertices.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('vt '):
            u, v = map(float, line.split()[1:3])
            uv.append([u, 1-v])
        elif line.startswith('g '):
            group = line.split()[1]
        elif line.startswith('f '):
            points = [tuple(int(x)-1 for x in p.split('/')[:2]) for p in line.split()[1:]]
            if group.startswith('joint-'):
                groups.setdefault(group, set()).update(i for i, _ in points)
            if body and group != 'body':
                continue
            for i in range(2, len(points)):
                triangles.append([points[0], points[i-1], points[i]])
    return np.array(vertices), np.array(uv), np.array(triangles), groups


def fit(source, name, body, weights, deleted, bindings=None):
    # MHCLO vertices are either direct vertex references or barycentric anchors
    # with an offset in the fitted character's measured coordinate system.
    obj = next(k for k in source.namelist() if k.endswith('/'+name+'.obj'))
    spec = source.read(obj[:-3]+'mhclo').decode('utf8')
    original, uv, faces, _ = parse_obj(source.read(obj))
    if 'delete_verts' in spec:
        spec, mask = spec.split('delete_verts')
        for a, b in re.findall(r'(\d+)(?:\s+-\s+(\d+))?', mask):
            deleted[int(a):int(b or a)+1] = True
    scale = np.ones(3)
    for axis, a, b, length in re.findall(r'([xyz])_scale\s+(\d+)\s+(\d+)\s+([.\d]+)', spec):
        d = 'xyz'.index(axis)
        scale[d] = abs(body[int(a),d]-body[int(b),d]) / float(length)
    refs = np.array([line.split() for line in spec.split('verts 0')[1].splitlines()
                     if line.strip() and line.strip()[0].isdigit()], dtype=float)
    if len(original) != len(refs):
        raise ValueError('Bad vertex map for '+name)
    if refs.shape[1] == 1:
        ix = refs[:,0].astype(int)
        if bindings is not None:
            bindings[name]=(ix[:,None], np.ones((len(ix),1,1)))
        return body[ix], uv, faces, weights[ix]
    ix = refs[:,:3].astype(int)
    coeff = refs[:,3:6,None]
    if bindings is not None:
        bindings[name]=(ix,coeff)
    pos = np.sum(body[ix]*coeff, axis=1) + refs[:,6:]*scale
    return pos, uv, faces, np.sum(weights[ix]*coeff, axis=1).clip(min=0)


def texture(source, path, width, alpha=False, filters=''):
    # Convert the source maps as part of GLB packing; no image files are extracted.
    fmt = ['-c:v','png','-pix_fmt','rgba','-compression_level','9'] if alpha else [
        '-c:v','mjpeg','-q:v','4','-pix_fmt','yuvj420p']
    args = ['ffmpeg','-v','error','-nostdin','-i','pipe:0','-vf',
            filters+f'scale={width}:{width}:flags=lanczos','-frames:v','1',*fmt,'-f','image2pipe','pipe:1']
    return subprocess.run(args, input=source.read(path), stdout=subprocess.PIPE, check=True,
                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)).stdout


class GLB:
    """One shared skeleton, sparse face shapes, no code, network paths or external textures."""
    def __init__(self, actor, rig, joints, tails, origin, transform):
        self.background = actor in BACKGROUND
        self.binary = bytearray()
        self.transform, self.origin = transform, origin
        self.doc = {'asset': {'version':'2.0', 'generator':'Corner Pocket / clubhouse',
                              'copyright':'MakeHuman graphics CC0 / Corner Pocket'},
                    'scene':0, 'scenes':[{'nodes':[0,1]}], 'nodes':[{'name':actor,'skin':0,'mesh':0}],
                    'meshes':[{'primitives':[]}], 'bufferViews':[], 'accessors':[], 'images':[],
                    'materials':[], 'textures':[]}
        keys = list(rig)
        assert keys[0]=='Root'
        matrices = []
        for joint, bone in rig.items():
            pos = joints[joint]
            parent = bone['parent']
            node = {'name':joint, 'translation':(pos-joints.get(parent, np.zeros(3))).tolist(),
                    'extras':{'tipOffset':(tails[joint]-pos).tolist()}}
            children = [i+1 for i,k in enumerate(keys) if rig[k]['parent']==joint]
            if children:
                node['children']=children
            self.doc['nodes'].append(node)
            ibm = np.eye(4)
            ibm[3,:3]=-pos   # glTF matrices are column-major
            matrices.append(ibm.ravel())
        self.doc['skins']=[{'joints':list(range(1,len(rig)+1)), 'skeleton':1,
                            'inverseBindMatrices':self.access(np.array(matrices),'<f4','MAT4')}]

    def view(self, data):
        self.binary.extend(b'\0'*(-len(self.binary)%4))
        views=self.doc['bufferViews']
        views.append({'buffer':0,'byteOffset':len(self.binary),'byteLength':len(data)})
        self.binary.extend(data)
        return len(views)-1

    def access(self, data, dtype, shape, normalized=False, bounds=False):
        a=np.ascontiguousarray(data,dtype=dtype)
        entry={'bufferView':self.view(a.tobytes()), 'componentType':{'<f4':5126,'<u2':5123,'u1':5121}[dtype],
               'count':len(a),'type':shape}
        if normalized:
            entry['normalized']=True
        if bounds:
            entry.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        self.doc['accessors'].append(entry)
        return len(self.doc['accessors'])-1

    def texture(self, name, pixels, alpha=False):
        i=len(self.doc['images'])
        self.doc['images'].append({'name':name,'bufferView':self.view(pixels),
                                   'mimeType':'image/png' if alpha else 'image/jpeg'})
        self.doc['textures'].append({'source':i})
        return {'index':i}

    def shape(self, values, threshold=.000045):
        # Unaffected vertices implicitly read zero. Do not store full-body
        # deltas or duplicate the 30 targets on rigid shoes, eyes and clothes.
        ids=np.flatnonzero(np.max(abs(values),axis=1)>threshold)
        if not len(ids):
            return None
        delta=values[ids].astype('<f4')
        attr={'componentType':5126, 'type':'VEC3', 'count':len(values),
              'min':delta.min(0).clip(max=0).tolist(), 'max':delta.max(0).clip(min=0).tolist(),
              'sparse':{'count':len(ids), 'indices':{'componentType':5123,
                'bufferView':self.view(ids.astype('<u2').tobytes())},
                'values':{'bufferView':self.view(delta.tobytes())}}}
        self.doc['accessors'].append(attr)
        return len(self.doc['accessors'])-1

    def add(self, name, geometry, pixels, roughness, alpha=None, tint=(1,1,1), *,
            ao=None, normal=None, spec=None, shapes=None, shared=None, smooth=None, distant=None):
        pos,uv,faces,weights=geometry
        pos=(pos-self.origin)*self.transform
        if self.background:
            faces = reduce_faces(faces, pos, uv)
        # Keep soft vertex normals continuous across UV seams. Split indices only afterwards.
        indices=(smooth if smooth is not None else faces)[:,:,0]
        def vertex_normals(points):
            corners=points[indices]
            result=np.zeros_like(points)
            area=np.cross(corners[:,1]-corners[:,0], corners[:,2]-corners[:,0])
            for j in range(3):
                np.add.at(result,indices[:,j],area)
            length=np.linalg.norm(result,axis=1)
            result/=length.clip(min=1e-12)[:,None]
            result[length<1e-10]=[0,1,0]
            return result
        normals=vertex_normals(pos)
        pairs,index=np.unique(faces.reshape(-1,2),axis=0,return_inverse=True)
        vi,ti=pairs.T
        if len(vi)>=65535 or not np.isfinite(pos[vi]).all():
            raise ValueError('Invalid geometry: '+name)
        skin=weights[vi]
        joints=np.argsort(-skin,axis=1,kind='stable')[:,:4]
        w=np.take_along_axis(skin,joints,axis=1)
        if w.sum(1).min()<=0:
            raise ValueError('Missing weights: '+name)
        w=np.rint(255*w/w.sum(1,keepdims=True)).astype(int)
        w[:,0]+=255-w.sum(1)
        assert w.min()>=0 and w.max()<=255
        attrs={'POSITION':self.access(pos[vi],'<f4','VEC3',bounds=True),
               'NORMAL':self.access(normals[vi],'<f4','VEC3'),
               'TEXCOORD_0':self.access(np.rint(uv[ti].clip(0,1)*65535),'<u2','VEC2',True),
               'JOINTS_0':self.access(joints,'u1','VEC4'), 'WEIGHTS_0':self.access(w,'u1','VEC4',True)}
        if ao is not None:
            term=ao[vi,None]
            colour=np.hstack((.12+.88*term,term,term**1.08,np.ones_like(term)))
            attrs['COLOR_0']=self.access(np.rint(colour*255),'u1','VEC4',True)
        m=len(self.doc['materials'])
        if shared is None:
            pbr={'baseColorTexture':self.texture(name,pixels,alpha),'metallicFactor':0,
                 'baseColorFactor':[*tint,1], 'roughnessFactor':roughness}
            mat={'name':name,'pbrMetallicRoughness':pbr, 'doubleSided':name not in ('skin','face')}
            if normal:
                mat['normalTexture']={**self.texture(name+' relief',normal),'scale':.68 if name=='uniform' else .52}
            if spec:
                pbr['metallicRoughnessTexture']=self.texture(name+' roughness',spec)
            if alpha:
                mat.update(alphaMode='MASK',alphaCutoff=alpha)
        else:
            mat={**self.doc['materials'][shared],'name':name}
        self.doc['materials'].append(mat)
        primitive={'attributes':attrs,'material':m,'indices':self.access(index.reshape(-1),'<u2','SCALAR')}
        if distant is not None:
            # The low-cost view uses the exact same vertex attributes, skin
            # and textures. Only 16-bit triangle indices are duplicated.
            remap={tuple(key):i for i,key in enumerate(pairs)}
            lod=np.array([remap[tuple(point)] for point in distant.reshape(-1,2)])
            self.doc['nodes'][0].setdefault('extras',{}).setdefault('distanceIndices',{})[name]=self.access(lod,'<u2','SCALAR')
        if shapes:
            targets={}
            for key,delta in shapes.items():
                if 'mouth' in key and name in ('brows','lashes'):
                    continue
                slot=self.shape(delta[vi]*self.transform)
                if slot is not None:
                    targets[key]={'POSITION':slot}
                    if name=='face':
                        # Recompute eyelid and lip lighting rather than shading
                        # the open mouth with its closed-mouth vertex normals.
                        posed=pos.copy()
                        posed[:len(delta)]+=delta*self.transform
                        normal_slot=self.shape((vertex_normals(posed)-normals)[vi],.004)
                        if normal_slot is not None:
                            targets[key]['NORMAL']=normal_slot
            if targets:
                primitive['targets']=list(targets.values())
                self.doc['scenes'][0]['nodes'].append(len(self.doc['nodes']))
                self.doc['nodes'].append({'name':name,'skin':0,'mesh':len(self.doc['meshes'])})
                self.doc['meshes'].append({'name':name,'primitives':[primitive],
                    'weights':[0]*len(targets),'extras':{'targetNames':list(targets)}})
                return
        self.doc['meshes'][0]['primitives'].append(primitive)

    def write(self,path):
        data=self.binary
        data.extend(b'\0'*(-len(data)%4))
        self.doc['buffers']=[{'byteLength':len(data)}]
        text=json.dumps(self.doc,allow_nan=False,separators=(',',':')).encode()
        text+=b' '*(-len(text)%4)
        path.write_bytes(struct.pack('<4sII',b'glTF',2,28+len(text)+len(data))+
                         struct.pack('<I4s',len(text),b'JSON')+text+
                         struct.pack('<I4s',len(data),b'BIN\0')+data)
        tris=sum(self.doc['accessors'][p['indices']]['count']//3 for mesh in self.doc['meshes'] for p in mesh['primitives'])
        print(path.name, tris, 'triangles,',len(data),'bytes')


def expressions(body):
    # Separate left and right controls for lid timing, brow asymmetry and smirks.
    for url in sorted(json.loads((HERE/'sources.json').read_text())):
        if '/expression/units/' not in url:
            continue
        path=CACHE/url.rsplit('/',1)[1]
        name=path.name.split('.')[0]
        if not re.fullmatch(r'(eye|eyebrows)-(left|right)-.*|nose-(left|right)-(dilatation|elevation)|'
                            r'mouth-(open|compression|elevation|depression|pursing|retraction|parling|'
                            r'upward-retraction|protusion|eversion|corner-puller)',name):
            continue
        d=np.loadtxt(path)
        delta=np.zeros_like(body)
        delta[d[:,0].astype(int)]=d[:,1:]
        if name=='mouth-corner-puller':
            left=np.clip(.5+body[:,0]*4,0,1)[:,None]
            yield 'smile-left',delta*left
            yield 'smile-right',delta*(1-left)
        else:
            yield name,delta


def build(actor,source):
    player=actor=='player'
    body,uv,faces,groups=parse_obj((CACHE/'base.obj').read_bytes(),True)
    for name,factor in MORPHS[actor].items():
        delta=np.loadtxt(CACHE/(name+'.target.gz'))
        body[delta[:,0].astype(int)]+=delta[:,1:]*factor
    rig=json.loads((CACHE/'rig.game_engine.json').read_text())
    w=json.loads((CACHE/'weights.game_engine.json').read_text())['weights']
    weights=np.zeros((len(body),len(rig)))
    for i,name in enumerate(rig):
        for index,weight in w[name]:
            weights[index,i]=weight
    deleted=np.zeros(len(body),dtype=bool)
    suit='male_casualsuit06' if player else 'male_casualsuit01'
    shoe='shoes01' if player else 'shoes04'
    hair='short04' if player else 'short01'
    background=actor in BACKGROUND
    if background:
        suit,shoe,hair,body_map,height = BACKGROUND[actor]
    else:
        height = 1.794 if player else 1.833
    bindings={}
    details=['low-poly'] if background else ['high-poly','teeth_base']
    if not background:
        for side in ('l','r'):
            rig['eye_'+side]={'head':{'cube_name':'joint-'+side+'-eye'},
                'tail':{'cube_name':'joint-'+side+'-eye-target'},'parent':'head'}
        weights=np.pad(weights,((0,0),(0,2)))
    meshes={k:fit(source,k,body,weights,deleted,bindings)
            for k in (suit,shoe,hair,'eyebrow002','eyelashes01',*details)}
    origin=body[sorted(groups['joint-ground'])].mean(0)
    origin[1]=meshes[shoe][0][:,1].min()
    factor=height/(body[:13380,1].max()-origin[1])
    transform=factor*np.array([-1,1,-1]) # Metres; face -Z, cue hand on +X

    def landmark(definition):
        ids=sorted(groups[definition['cube_name']]) if 'cube_name' in definition else definition['vertex_indices']
        return (body[ids].mean(0)-origin)*transform

    joints={k:landmark(b['head']) for k,b in rig.items()}
    tails={k:landmark(b['tail']) for k,b in rig.items()}
    glb=GLB(actor,rig,joints,tails,origin,transform)
    # Preserve one ring of skin inside cuffs; never export the covered torso.
    sel=~deleted[faces[:,:,0]].all(1)
    visible=faces[sel & (body[faces[:,:,0],1].max(1)>.1)]
    skin='skins/young_caucasian_male2/young_lightskinned_male_diffuse2.png' if player else 'skins/middleage_caucasian_male/middleage_lightskinned_male_diffuse.png'
    clothes=f'clothes/{suit}/{suit}'
    if background:
        skin='skins/'+body_map+'.png'
        glb.add('skin',(body,uv,visible,weights),texture(source,skin,384,False,
                'drawbox=x=0:y=575:w=1290:h=945:color=0x955b45:t=fill,'),.68,tint=(1,.93,.87))
        filters='hue=h=126:s=0.71,eq=brightness=0.09,' if actor=='visitor' else 'colorchannelmixer=rr=1.08:gg=1.05:bb=.89,'
        glb.add('uniform',meshes[suit],texture(source,clothes+'_diffuse.png',384,False,filters),.86)
        glb.add('footwear',meshes[shoe],texture(source,f'clothes/{shoe}/{shoe}_diffuse.png',128),.64)
        glb.add('hair',meshes[hair],texture(source,f'hair/{hair}/{hair}_diffuse.png',192,True),.88,.35)
        glb.add('eyes',meshes['low-poly'],texture(source,'eyes/materials/brown_eye.png',64),.26)
    else:
        morphs=dict(expressions(body))
        def transfer(name):
            ix,coeff=bindings[name]
            return {key:np.sum(d[ix]*coeff,axis=1) for key,d in morphs.items()}

        hand=np.array([bool(re.match(r'hand|index|middle|ring|pinky|thumb',k)) for k in rig])
        skin_mesh=studio.refine((body,uv,visible,weights),weights[:,hand].sum(1)>.01)
        uniform=studio.refine(meshes[suit],meshes[suit][0][:,1]>.8,True)
        if player:
            arm=np.array([k.startswith(('upperarm','lowerarm')) for k in rig])
            skin_mesh=studio.refine(skin_mesh,(skin_mesh[3][:,arm].sum(1)>.95) &
                                    (np.abs(skin_mesh[0][:,0])>2.25))
            studio.forearms(skin_mesh,joints,origin,transform)
            uniform=studio.jersey(uniform,origin,transform)
        if actor=='mark':
            # Pull back and taper the left cuff under the watch. Preserve the
            # original skin ring and fabric topology in both distance levels.
            wrist=joints['hand_l']
            axis=joints['lowerarm_l']-wrist
            axis/=np.linalg.norm(axis)
            delta=(uniform[0]-origin)*transform-wrist
            length=delta@axis
            radial=delta-length[:,None]*axis
            influence=np.clip((.124-length)/.118,0,1)
            influence[(length<-.03)|(np.linalg.norm(radial,axis=1)>.068)]=0
            uniform[0][:]+=influence[:,None]*(.022*axis-.235*radial)/transform
        ao,cloth_ao=studio.bake((skin_mesh,uniform),origin,transform)
        p,uv,tri,w=skin_mesh
        head=p[tri[:,:,0],1].max(1)>body[:13380,1].max()-2.64
        # Darken the skin under the cut to suppress bright pinholes between
        # alpha cards; do not close the silhouette with a solid helmet.
        hairline=(height-.061)+.25*p[:,2]*factor-.092*abs(p[:,0])*factor
        scalp=np.clip(((p[:,1]-origin[1])*factor-hairline)/.04,0,1)
        ao*=1-.82*scalp
        colour,normal,rough=studio.portrait(source,skin,player)
        glb.add('skin',(p,uv,tri[~head],w),colour,1,ao=ao,normal=normal,spec=rough,smooth=tri,
                distant=visible[body[visible[:,:,0],1].max(1)<=body[:13380,1].max()-2.64],
                tint=(.78,.59,.51) if player else (.97,.866,.788))
        glb.add('face',(p,uv,tri[head],w),None,1,ao=ao,shapes=morphs,shared=0,smooth=tri)
        colour,normal=studio.outfit(source,clothes,player)
        glb.add('uniform',uniform,colour,.849,ao=cloth_ao,normal=normal,distant=meshes[suit][2])
        glb.add('footwear',meshes[shoe],texture(source,f'clothes/{shoe}/{shoe}_diffuse.png',512),.54)
        glb.add('hair',studio.groom(meshes[hair],player),studio.hair_cards(source,f'hair/{hair}/{hair}_diffuse.png',player),.78,.41)
        # Drop the transparent outer cornea shell, whose UVs sit in the
        # bottom-right alpha swatch. Corneal reflections are shaded in-game.
        ep,eu,ef,ew=meshes['high-poly']
        eyes=ep,eu,ef[~(eu[ef[:,:,1]]>.856).all(axis=(1,2))],ew
        eyes[3][:]=0
        for side in ('l','r'):
            col=list(rig).index('eye_'+side)
            eyes[3][eyes[0][:,0]*joints['eye_'+side][0]<0,col]=1
        iris='brown' if player else 'grey'
        glb.add('eyes',eyes,texture(source,f'eyes/materials/{iris}_eye.png',512),.21,tint=(.66,.59,.54))
        glb.add('brows',meshes['eyebrow002'],texture(source,'eyebrows/eyebrow002/eyebrow002.png',384,True),
                .82,.32,shapes=transfer('eyebrow002'))
        glb.add('lashes',meshes['eyelashes01'],texture(source,'eyelashes/eyelashes01/eyelashes01.png',192,True),
                .82,.3,shapes=transfer('eyelashes01'))
        teeth,tuv,tf,tw=meshes['teeth_base']
        tf=reduce_faces(tf,teeth*factor,tuv)
        glb.add('teeth',(teeth,tuv,tf,tw),texture(source,'teeth/teeth_base/teeth.png',256),.39,
                tint=(.46,.4,.35),shapes={'mouth-open':transfer('teeth_base')['mouth-open']})
    glb.write(DEST/(actor+'.glb'))


if __name__=='__main__':
    options=argparse.ArgumentParser(description=__doc__)
    options.add_argument('--fetch',action='store_true',help='download missing pinned CC0 source data (~280 MB)')
    mode=options.add_mutually_exclusive_group()
    mode.add_argument('--leads',action='store_true',help='only rebuild player and Mark')
    mode.add_argument('--background',action='store_true',help='only rebuild the lower-detail patrons')
    args = options.parse_args()
    sources(args.fetch)
    DEST.mkdir(exist_ok=True)
    with zipfile.ZipFile(CACHE/'system.zip') as archive:
        for who in (BACKGROUND if args.background else ('mark','player') if args.leads else MORPHS):
            build(who,archive)
