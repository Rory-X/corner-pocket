"""Offline local occlusion for the cloth and skin, run by build.py in Blender."""
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

if not bpy.app.background or bpy.app.online_access:
    raise RuntimeError('Bake requires an offline background process')
path = Path(sys.argv[sys.argv.index('--')+1])
with np.load(path) as data:
    positions, indices, enabled = (data[k] for k in ('positions', 'indices', 'enabled'))
# Compute a neutral-pose contact term, not a fixed light direction. Use the
# primary surfaces only; alpha-card lashes and hair would cast opaque shadows.
tree = BVHTree.FromPolygons(positions.tolist(), indices.tolist(), all_triangles=True)
a, b, c = positions[indices].transpose(1, 0, 2)
area = np.cross(b - a, c - a)
normals = np.zeros_like(positions)
for col in indices.T:
    np.add.at(normals, col, area)
samples = []
for i in range(40):
    r = ((i+.5)/40)**.5
    samples.append(Vector((r*math.cos(i*2.399963),r*math.sin(i*2.399963),math.sqrt(1-r*r))))
ao = np.ones(len(positions))
for i in np.flatnonzero(enabled):
    normal = Vector(normals[i]).normalized()
    if not normal.length:
        continue
    basis = normal.to_track_quat('Z', 'Y')
    start = Vector(positions[i]) + normal*.00038
    value = 0
    for direction in samples:
        distance = tree.ray_cast(start, basis @ direction, .085)[3]
        if distance is not None:
            value += (1 - distance/.085)**1.35
    ao[i] = max(.16, 1 - 1.06*value/len(samples))
np.save(path.with_suffix('.npy'), ao)
print('Baked contact',len(indices),'triangles',int(enabled.sum()),'vertices')
