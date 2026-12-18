"""Create and reopen *new* editable character studies. Never overwrite artists' work."""
import hashlib
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
INPUT=ROOT/'.scratch/rehearsal'
sys.path.insert(0,str(HERE))
from performance import key_controls


def check(actor,meta):
    scene=bpy.context.scene
    arm,=[obj for obj in scene.objects if obj.type=='ARMATURE']
    assert len(arm.data.bones)==55
    face=next(o for o in scene.objects if o.type=='MESH' and o.name.startswith('face'))
    assert len(face.data.shape_keys.key_blocks)==31
    assert face.find_armature()==arm
    assert len([im for im in bpy.data.images if im.packed_file])>=11
    assert len(scene.timeline_markers)==len(meta['markers'])
    assert scene.objects['Playing Cue'].animation_data.action
    assert arm.animation_data.action and face.data.shape_keys.animation_data.action
    assert scene.objects['Club Cap' if actor=='player' else 'Readers'].parent_bone=='head'
    assert scene.objects['Wristwatch'].parent_bone=='hand_l'
    worst=0
    peak=0
    for sample in meta['probes']:
        scene.frame_set(sample['frame'])
        for name,value in sample['keys'].items():
            actual=face.data.shape_keys.key_blocks[name].value
            if abs(actual-value)>.0002:
                raise ValueError(f"{actor} frame {sample['frame']} {name}: {actual} differs from {value}")
            if name=='mouth-open':
                peak=max(peak,actual)
        x,y,z=sample['tip']
        cue=scene.objects['Playing Cue'].matrix_world.translation
        assert (cue-Vector((x,-z,y))).length<.00035
        for name,(x,y,z) in sample['landmarks'].items():
            # The playback sampler is Y-up, Blender uses Z-up.
            gap=(arm.matrix_world @ arm.pose.bones[name].head-Vector((x,-z,y))).length
            if gap>.00035:
                raise ValueError(f"{actor} frame {sample['frame']} {name}: {gap:.6f} m drift")
            worst=max(worst,gap)
    if actor=='mark':
        assert peak>.22
    return {'shape_probes':len(meta['probes'])*30,'tip_probes':len(meta['probes']),'sha256_source':meta['hash'],'bones':len(arm.data.bones),'landmark_probes':len(meta['probes'])*5,
            'maximum_error_mm':worst*1000,'sections':dict(meta['markers']),'fps':scene.render.fps}


def make(actor,folder):
    meta=json.loads((INPUT/(actor+'.json')).read_text())
    assert hashlib.sha256((ROOT/'src/characters'/(actor+'.glb')).read_bytes()).hexdigest()==meta['hash']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system='METRIC'
    scene.render.fps=60
    scene.render.fps_base=1
    scene.render.engine='CYCLES'
    scene.cycles.device='GPU'
    scene.frame_start=1
    scene.frame_end=meta['end']
    bpy.ops.import_scene.gltf(filepath=str(INPUT/(actor+'.glb')),bone_heuristic='BLENDER',
                             import_pack_images=True,bone_shape_scale_factor=.13)
    for n,frame in meta['markers'].items():
        scene.timeline_markers.new(n,frame=frame)
    key_controls()
    scene['source_sha256']=meta['hash']
    scene['preview']='In-place poses | marks = cuts | gameplay uses dynamic IK and shaders'
    # Keep the viewport on the actor. The interchange contains no world props,
    # lamps, scripts or network paths. Pose and facial tracks remain editable.
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                view=area.spaces.active
                view.region_3d.view_distance=2.8
                view.region_3d.view_location=(0,0,.99)
                view.overlay.show_overlays=False
                view.shading.color_type='TEXTURE'
    bpy.ops.object.select_all(action='DESELECT')
    arm=next(obj for obj in scene.objects if obj.type=='ARMATURE')
    arm.select_set(True)
    bpy.context.view_layer.objects.active=arm
    scene.frame_set(meta['markers']['Feather / firm']+68)
    # Some importer versions manage controllers with the NLA. Validate the
    # pose in the saved file, not just in the source object graph.
    check(actor,meta)
    scene.frame_set(meta['markers']['Feather / firm']+68)
    path=folder/(actor+'.blend')
    if path.exists():
        raise FileExistsError(path)
    bpy.ops.wm.save_as_mainfile(filepath=str(path),compress=True)
    bpy.ops.wm.open_mainfile(filepath=str(path),use_scripts=False)
    report=check(actor,meta)
    report['sha256_blend']=hashlib.sha256(path.read_bytes()).hexdigest()
    print('CHECK',actor,report)
    return report


if __name__=='__main__':
    if not bpy.app.background or bpy.app.online_access:
        raise RuntimeError('Use offline Blender in background mode')
    destination=(Path(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else INPUT/'workshop')
    destination.mkdir(exist_ok=False,parents=True)
    results={who:make(who,destination) for who in ('mark','player')}
    (destination/'check.json').write_text(json.dumps(results,indent=2)+'\n',encoding='utf8')
