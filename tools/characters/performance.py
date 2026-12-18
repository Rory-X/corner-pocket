"""Key and sample original motion controls with Blender's animation editor.

Tracks are scalar control values, not world transforms. The game retargets them
on floor contacts, table geometry and shaft position using the same IK as play.
"""
from pathlib import Path
import json
import sys
import bpy

ROOT=Path(__file__).resolve().parents[2]
# x = normalised clip time. Group controls by beat instead of storing dozens of
# full, nearly identical 55-bone clips for left/right and different cue lengths.
KEYS={
    'address': [(0,0),(.18,.064),(.46,.49),(.79,.95),(1,1)],
    'plant': [(0,0),(.19,.075),(.39,.49),(.8,.993),(.91,1),(1,1)],
    'shoulder': [(0,0),(.27,.03),(.62,.66),(.91,1),(1,1)],
    'settle': [(0,0),(.3,.31),(.56,.91),(.79,1.039),(1,1)],
    'release': [(0,0),(.21,.045),(.59,.62),(.86,.94),(1,1)],
    'recover': [(0,0),(.12,.023),(.38,.41),(.77,.95),(1,1)],
    'swing': [(0,0),(.16,.081),(.4,.413),(.7,.85),(.91,.992),(1,1)],
    'clearance': [(0,0),(.14,.28),(.35,1),(.62,.67),(.86,.27),(1,0)],
    'roll': [(0,0),(.24,.31),(.48,.091),(.84,-.128),(1,0)],
    'stride': [(0,-.87),(.07,-1),(.26,-.15),(.52,.925),(.59,1),(.79,.1),(1,-.87)],
    'balance': [(0,0),(.15,.71),(.34,.37),(.5,0),(.65,-.71),(.84,-.37),(1,0)],
    'breathe': [(0,0),(.18,.33),(.39,1),(.53,.91),(.84,.075),(1,0)],
    'watch': [(0,0),(.15,.07),(.26,1),(.49,.87),(.63,0),(.82,-.81),(1,0)],
    'shift': [(0,0),(.21,.89),(.44,.99),(.59,.69),(.71,-.45),(.83,-.57),(1,0)],
    'chalk': [(0,0),(.18,.41),(.32,1),(.72,1),(.89,.27),(1,0)],
    'rub': [(0,0),(.32,0),(.41,.82),(.49,-1),(.57,.94),(.65,-.83),(.72,0),(1,0)],
    'nod': [(0,0),(.15,.24),(.3,-1),(.53,.36),(.67,-.22),(1,0)],
    'doubt': [(0,0),(.2,-.72),(.42,.95),(.65,-.57),(.82,.12),(1,0)],
    'grin': [(0,0),(.23,.86),(.45,1),(.81,.43),(1,0)],
    'signal': [(0,0),(.18,.23),(.37,1),(.58,.87),(.79,.19),(1,0)],
    'blink': [(0,0),(.22,.73),(.34,1),(.5,.97),(.76,.21),(1,0)],
    'feather': [(0,0),(.14,.23),(.42,1),(.56,.948),(.83,.16),(1,0)],
    'drawBack': [(0,0),(.25,.12),(.69,.86),(.9,.996),(1,1)],
}


def key_controls():
    obj=bpy.data.objects.new('Performance | timing',None)
    bpy.context.collection.objects.link(obj)
    obj.hide_render=True
    obj.empty_display_size=.045
    for name,keys in KEYS.items():
        for t,v in keys:
            obj[name]=float(v)
            obj.keyframe_insert(data_path=f'["{name}"]', frame=1+120*t,group='Controls')
    action=obj.animation_data.action
    action.name='Corner Pocket | performance curves'
    channels=action.layers[0].strips[0].channelbags[0].fcurves
    samples={}
    for curve in channels:
        for point in curve.keyframe_points:
            point.handle_left_type=point.handle_right_type='AUTO_CLAMPED'
            point.interpolation='BEZIER'
        curve.update()
        samples[curve.data_path[2:-2]]=[round(curve.evaluate(1+i*4),4) for i in range(31)]
    assert samples.keys()==KEYS.keys()
    bpy.context.scene.frame_set(1)
    return samples


if __name__=='__main__':
    if not bpy.app.background or bpy.app.online_access:
        raise RuntimeError('Use Blender offline in background mode')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    data=key_controls()
    out=ROOT/'src/game/motion.ts'
    out.write_bytes(('// Baked Blender F-curves · tools/characters/performance.py\nconst clips = '+
        json.dumps(data,indent=0).replace(',\n',', ').replace(' [\n',' [').replace('\n]',']').replace('], ','],\n')+''';

/** Continuous phase, relative to a step/beat rather than the render rate. */
export function motion(name: keyof typeof clips, phase: number) {
  const values = clips[name];
  const tick = Math.max(0, Math.min(1, phase)) * (values.length - 1);
  const i = Math.floor(tick);
  const a = values[i];
  return a + ((values[i + 1] ?? a) - a) * (tick - i);
}
''').encode())
    print('Motion controls:',len(data),file=sys.stdout)
