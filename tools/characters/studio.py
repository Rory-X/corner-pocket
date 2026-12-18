"""Corner Pocket leads: bind-space detail, original grooming and PBR maps."""
from io import BytesIO
import hashlib
import os
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[1]/'.scratch/model'
BLENDER = os.environ.get('CP_BLENDER',r'E:\tools\Blender\blender-5.2.6-windows-x64\blender.exe')


def refine(mesh, region, fabric=False):
    """Split marked edges on *both* adjoining faces, including across UV islands.
    Project midpoints onto the endpoint tangent planes (a cubic PN edge).
    The hand silhouette gets more samples without moving contact landmarks.
    """
    p,uv,faces,w=mesh
    idx=faces[:,:,0]
    a,b,c=p[idx].transpose(1,0,2)
    n=np.zeros_like(p)
    for col in idx.T:
        np.add.at(n,col,np.cross(b-a,c-a))
    n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
    pi,ti={},{}
    triangles=[]
    for face in faces.tolist():
        mids=[]
        for (i,s),(j,t) in zip(face,[face[1],face[2],face[0]]):
            if not (region[i] and region[j]):
                mids.append(None)
                continue
            edge=tuple(sorted((i,j)))
            seam=tuple(sorted((s,t)))
            mids.append((pi.setdefault(edge,len(p)+len(pi)),ti.setdefault(seam,len(uv)+len(ti))))
        count=sum(bool(x) for x in mids)
        if count==3:
            triangles.extend([[face[i],mids[i],mids[i-1]] for i in range(3)]+[mids])
        elif count:
            k=next(i for i in range(3) if mids[i] and not mids[i-1])
            a,b,c=face[k],face[k-2],face[k-1]
            m,d=mids[k],mids[k-2]
            triangles.append([a,m,c])
            triangles.extend([[m,b,d],[m,d,c]] if count==2 else [[m,b,c]])
        else:
            triangles.append(face)
    i,j=np.array(list(pi)).T
    vec=p[j]-p[i]
    def plane(k):
        return (vec*n[k]).sum(1,keepdims=True)*n[k]
    delta=(plane(j)-plane(i))*.125
    # Keep hard edges (collar, cuffs, button placket) crisp.
    extra=(p[i]+p[j])*.5+delta*np.clip(2*(n[i]*n[j]).sum(1,keepdims=True),0,1)
    p=np.vstack((p,extra))
    uv=np.vstack((uv,uv[np.array(list(ti))].mean(1)))
    w=np.vstack((w,(w[i]+w[j])*.5))
    if fabric:
        # Millimetre-scale tension ridges sweeping from each side seam to the
        # belt line. Suppress at the collar and the sleeve hems.
        x,y,z=p.T
        height=np.clip((y-1.05)*2,0,1)*np.clip((5.9-y)*2,0,1)
        phase=9.6*y+2.2*abs(x)+1.7*np.sin(2.4*x+1.6*z)+.6*z
        ripple=(.012*np.sin(phase)+.006*np.sin(2*phase+.5))*height
        p[:,2]+=ripple*np.tanh(z*3)*np.clip(abs(x)*.79,0,1)
    return p,uv,np.asarray(triangles,dtype=int),w


def bake(meshes, origin, transform):
    verts=[];tris=[];used=[];sizes=[]
    for (p,_,f,_) in meshes:
        verts.append((p-origin)*transform)
        tris.append(f[:,:,0]+sum(sizes))
        used.append(np.bincount(f[:,:,0].ravel(),minlength=len(p))>0)
        sizes.append(len(p))
    p,tri=np.vstack(verts),np.vstack(tris)
    script=HERE/'occlusion.py'
    key=hashlib.sha256(p.tobytes()+tri.tobytes()+script.read_bytes()).hexdigest()
    path=CACHE/(key+'.npz')
    if not path.with_suffix('.npy').is_file():
        np.savez(path,positions=p, indices=tri, enabled=np.concatenate(used))
        subprocess.run([BLENDER,'--background','--factory-startup','--disable-autoexec','--offline-mode',
                        '--python-exit-code','1','--python',str(script),'--',str(path)],
                        check=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    return np.split(np.load(path.with_suffix('.npy')),np.cumsum(sizes)[:-1])


def image(z,path,mode='RGB'):
    return Image.open(BytesIO(z.read(path))).convert(mode)


def encode(img, size=2048, quality=88, alpha=False):
    out=BytesIO()
    if img.width!=size:
        img=img.resize((size,size),Image.Resampling.LANCZOS)
    if alpha:
        # Preserve a ramp of coverage values for MSAA, not binary cutouts.
        img.quantize(250,method=Image.Quantize.FASTOCTREE).save(out,'PNG',optimize=True)
    else:
        img.save(out,'JPEG',quality=quality,optimize=True)
    return out.getvalue()


def rgb(x):
    return Image.fromarray(np.clip(x,0,255).astype('uint8'))


def portrait(source,path,player):
    im=image(source,path)
    # Omit covered torso and legs; keep the hands, nails, neck and inner mouth.
    ImageDraw.Draw(im).rectangle((0,575,1290,1520),fill=(149,91,69))
    section=(1348,660,2048,1460)
    face=np.asarray(im.crop(section).transpose(Image.Transpose.ROTATE_270),np.float32).copy()
    y,u=np.mgrid[:700,:800].astype('f'); x=abs(u-400)
    rng=np.random.default_rng(8412 if player else 743)
    def bell(t):return np.exp(-t*t)
    def fade(t):
        t=np.clip(t,0,1)
        return t*t*(3-2*t)
    def ellipse(a,b,w,h):return bell((x-a)/w)*bell((y-b)/h)
    grain=rng.normal(0,1.9,y.shape)
    zone=fade((y-168)/50)*fade((665-y)/73)*fade((243-x)/53)
    shade=.19*ellipse(74,359,59,29)+.29*ellipse(19,452,15,8)+.11*ellipse(0,464,26,15)
    shade+=.115*ellipse(77,388,57,17)+.2*ellipse(0,549,37,11)+.42*ellipse(0,513,40,4)
    shade+=.15*ellipse(0,633,154,45)+.1*ellipse(162,451,42,64)
    shade+=.076*ellipse(43+.52*(y-455),481,7,29)
    # Lid folds, imperfect forehead furrows and the fine radiating lines at the eye corner.
    wrinkles=np.zeros_like(y)
    for cy,span,width in [(253,86,1.35),(273,113,1.15),(294,90,1.5)]:
        dy=y-cy-2.5*np.sin(u*.054)-3*np.sin(u*.013)-.07*(u-400)
        wrinkles+=(bell(dy/width)-.5*bell((dy-2.4)/width))*bell(x/span)*(.71+.29*np.sin(.095*u))
    for slope in [-.35,.05,.36]:
        wrinkles+=bell((y-368-(x-107)*slope-.7*np.sin(.45*x))/1.24)*bell((x-123)/16)
    wrinkles+=1.7*bell((y-390+.006*(x-65)**2)/2)*bell((x-74)/39)
    shade+=wrinkles*(.033 if player else .081)
    # Uneven pore size, sun spots and capillary tint across the cheeks.
    coarse=rng.normal(124,18,(128,150)).clip(0,255).astype('uint8')
    noise=np.asarray(Image.fromarray(coarse).resize((800,700),Image.Resampling.BILINEAR),dtype='f')-124
    face+=((grain*1.25+noise*.165)*zone)[:,:,None]
    face+=((noise*.11*zone)[:,:,None]*[1,-.48,-.63])
    shade+=.1*ellipse(18,452,16,6)+.14*ellipse(69,351,61,10)
    shade+=.16*ellipse(0,245,209,64) if player else .073*ellipse(0,225,222,45)
    face*=1-shade[:,:,None]
    face+=((ellipse(101,411,47,30)+ellipse(0,438,29,26))[:,:,None]*[8,-3,-2])
    # Sculpt a different beard boundary on each face. Fine, directional hair
    # strokes break up the value mass at the sideburn, cheek and lower lip.
    lip=fade((np.sqrt((x/47)**2+((y-514)/23)**2)-.89)*4.5)
    cheek=fade((y-540+.61*x+6*np.sin(.034*x)+.04*(u-400))/52)
    side=fade((x-141-.075*(y-391))/35)*fade((y-293)/67)
    border=fade((232-x-.24*np.maximum(y-422,0))/50)*fade((673-y)/57)
    moustache=fade((y-465-.27*x)/15)*fade((64-x)/16)*fade((522+.37*x-y)/17)
    mask=np.maximum(np.maximum(cheek,side),moustache)*lip*border
    mask*=1-.38*ellipse(0,476,11,22)-.37*ellipse(34,544,21,14)
    if player:mask*=.37+.18*ellipse(0,577,72,51)
    face*=1-mask[:,:,None]*[.44,.43,.39]
    face=rgb(face)
    ink=ImageDraw.Draw(face,'RGBA')
    for j,i in zip(*np.where(mask>rng.random(x.shape)*2.25)):
        g=rng.random()
        colour=(211,195,173,83) if g<(.019 if player else .13) else (38,25,17,int(41+g*75))
        ink.line((i,j,i+(400-i)*.007+rng.normal(0,.84),j+rng.uniform(1.1,3.4)),fill=colour)
    for sign in (-1,1):
        for _ in range(320):
            k=rng.uniform(30,121)
            j=335+((k-76)/13)**2+rng.normal(0,4.1)+sign*2
            ink.line((400+sign*k,j,400+sign*(k+6),j-3+(k-70)*.082),fill=(39,24,18,58))
    im.paste(face.transpose(Image.Transpose.ROTATE_90),section)
    # Height to tangent space: pore and crease relief, plus local roughness.
    grey=im.convert('L')
    fine=np.array(grey,dtype='f')-np.array(grey.filter(ImageFilter.GaussianBlur(2.6)),dtype='f')
    dy,dx=np.gradient(fine)
    normal=rgb(np.stack((128-3.2*dx,128+3.2*dy,255-.05*(dx*dx+dy*dy)),-1))
    rough=Image.new('RGB',im.size,(255,176,0))
    spec=175-53*ellipse(0,428,37,44)-41*ellipse(0,511,40,28)-16*ellipse(0,271,114,54)+mask*38+grain*3
    rough.paste(rgb(np.stack((np.full_like(x,255),spec,np.zeros_like(x)),-1)).transpose(Image.Transpose.ROTATE_90),section)
    return encode(im,2048,92),encode(normal,1536,87),encode(rough,512,82)


def outfit(source,path,player):
    albedo=np.asarray(image(source,path+'_diffuse.png'),dtype='f').copy()
    ao=np.asarray(image(source,path+'_ao.png','L'),dtype='f')/255
    if player:
        cloth=albedo[:860]
        # Remove both vendor marks by restoring the surrounding neutral cotton.
        cloth[197:425,375:608]=206
        cloth[197:425,884:1314]=206
        cloth[197:425,1450:1580]=206
        cloth[:]=cloth.mean(2)[:,:,None]*[.836,.339,.192]
    else:
        # Fade blue cotton towards charcoal, preserving the seams, buttons and denim.
        albedo[:]=albedo*.46+albedo.mean(2)[:,:,None]*[.5,.493,.427]
    albedo*=np.clip(.33+.67*ao,.4,1)[:,:,None]
    normal=image(source,path+'_normal.png')
    return encode(rgb(albedo),2048,84),encode(normal,1536,81)


def hair_cards(source,path,player):
    im=image(source,path,'RGBA')
    rgba=np.asarray(im,dtype='f').copy()
    # Tint by locks rather than by pixel to preserve strands in the mip chain.
    u=np.arange(im.width)*2048/im.width
    locks=np.sin(u*.82)+.7*np.sin(u*.24)+.43*np.cos(u*2.23)
    rgba[:,:,:3]*=[.76,.71,.68] if player else [1.14,1.19,1.24]
    rgba[:,:,:3]+=np.maximum(locks-.83,0)[None,:,None]*(10 if player else 35)
    rgba[:,:,:3]+=np.array([8,5,3]) if player else np.array([17,11,8])
    return encode(rgb(rgba),768,alpha=True)


def groom(mesh,player):
    p,uv,tri,w=mesh
    if not player:
        # Side part: taper the temples, break the mechanical horizontal line
        # above the ear, comb the top back at a slight angle. Coordinates in dm.
        x,y,z=p.T.copy()
        crown=np.clip((y-y.max()+.69)/.69,0,1)
        temple=np.clip((abs(x)-.42)/.3,0,1)
        fringe=np.clip((z-.81)/.39,0,1)
        p[:,0]+=crown**2*.048
        p[:,1]+=.069*temple*fringe+.018*fringe*np.sin(x*15)-.022*crown
        p[:,2]-=.055*fringe*crown+.008*temple
    return p,uv,tri,w
