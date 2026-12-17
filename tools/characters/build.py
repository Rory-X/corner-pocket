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
    },
    'mark': {
        'caucasian-male-young': .52, 'asian-male-young': .22, 'caucasian-male-old': .26,
        'universal-male-young-maxmuscle-averageweight': .24,
        'universal-male-young-averagemuscle-maxweight': .26, 'head-age-incr': .23,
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


def fit(source, name, body, weights, deleted):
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
        return body[ix], uv, faces, weights[ix]
    ix = refs[:,:3].astype(int)
    coeff = refs[:,3:6,None]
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
    """One mesh, one shared skin, no code, network paths or external textures."""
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

    def add(self, name, geometry, pixels, roughness, alpha=None, tint=(1,1,1)):
        pos,uv,faces,weights=geometry
        pos=(pos-self.origin)*self.transform
        if self.background:
            faces = reduce_faces(faces, pos, uv)
        # Keep soft vertex normals continuous across UV seams. Split indices only afterwards.
        indices=faces[:,:,0]
        corners=pos[indices]
        normals=np.zeros_like(pos)
        area=np.cross(corners[:,1]-corners[:,0], corners[:,2]-corners[:,0])
        for j in range(3):
            np.add.at(normals,indices[:,j],area)
        length=np.linalg.norm(normals,axis=1)
        normals/=length.clip(min=1e-12)[:,None]
        normals[length<1e-10]=[0,1,0]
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
        m=len(self.doc['materials'])
        self.doc['images'].append({'name':name,'bufferView':self.view(pixels),
                                   'mimeType':'image/png' if alpha else 'image/jpeg'})
        self.doc['textures'].append({'source':m})
        mat={'name':name,'pbrMetallicRoughness':{'baseColorTexture':{'index':m},'metallicFactor':0,
              'baseColorFactor':[*tint,1], 'roughnessFactor':roughness}, 'doubleSided':name!='skin'}
        if alpha:
            mat.update(alphaMode='MASK',alphaCutoff=alpha)
        self.doc['materials'].append(mat)
        self.doc['meshes'][0]['primitives'].append({'attributes':attrs,'material':m,
            'indices':self.access(index.reshape(-1),'<u2','SCALAR')})

    def write(self,path):
        data=self.binary
        data.extend(b'\0'*(-len(data)%4))
        self.doc['buffers']=[{'byteLength':len(data)}]
        text=json.dumps(self.doc,allow_nan=False,separators=(',',':')).encode()
        text+=b' '*(-len(text)%4)
        path.write_bytes(struct.pack('<4sII',b'glTF',2,28+len(text)+len(data))+
                         struct.pack('<I4s',len(text),b'JSON')+text+
                         struct.pack('<I4s',len(data),b'BIN\0')+data)
        tris=sum(self.doc['accessors'][p['indices']]['count']//3 for p in self.doc['meshes'][0]['primitives'])
        print(path.name, tris, 'triangles,',len(data),'bytes')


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
    meshes={k:fit(source,k,body,weights,deleted) for k in (suit,shoe,hair,'low-poly','eyebrow002','eyelashes01')}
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
    if background:
        skin='skins/'+body_map+'.png'
    glb.add('skin',(body,uv,visible,weights),texture(source,skin,384 if background else 1024,False,
            'drawbox=x=0:y=575:w=1290:h=945:color=0x955b45:t=fill,'),.68,
            tint=(.83,.68,.57) if player else (1,.93,.87))
    clothes=f'clothes/{suit}/{suit}'
    # The player wears a rust club tee. Replace the manufacturer's chest print
    # with clean cloth; the local club artwork is projected in bind coordinates.
    filters=('drawbox=x=0:y=0:w=iw:h=860:color=0xc05c39:t=fill,' if player else
             'colorchannelmixer=rr=1.08:gg=1.05:bb=.89,')
    if actor=='visitor':
        filters='hue=h=126:s=0.71,eq=brightness=0.09,'
    glb.add('uniform',meshes[suit],texture(source,clothes+'_diffuse.png',384 if background else 1024,False,filters),.86)
    glb.add('footwear',meshes[shoe],texture(source,f'clothes/{shoe}/{shoe}_diffuse.png',128 if background else 384),.64)
    glb.add('hair',meshes[hair],texture(source,f'hair/{hair}/{hair}_diffuse.png',192 if background else 512,True),.88,.35)
    glb.add('eyes',meshes['low-poly'],texture(source,'eyes/materials/brown_eye.png',64 if background else 256),.26)
    if not background:
        glb.add('brows',meshes['eyebrow002'],texture(source,'eyebrows/eyebrow002/eyebrow002.png',256,True),.8,.16)
        glb.add('lashes',meshes['eyelashes01'],texture(source,'eyelashes/eyelashes01/eyelashes01.png',128,True),.9,.39)
    glb.write(DEST/(actor+'.glb'))


if __name__=='__main__':
    options=argparse.ArgumentParser(description=__doc__)
    options.add_argument('--fetch',action='store_true',help='download missing pinned CC0 source data (~280 MB)')
    options.add_argument('--background',action='store_true',help='only rebuild the lower-detail patrons')
    args = options.parse_args()
    sources(args.fetch)
    DEST.mkdir(exist_ok=True)
    with zipfile.ZipFile(CACHE/'system.zip') as archive:
        for who in (BACKGROUND if args.background else MORPHS):
            build(who,archive)
