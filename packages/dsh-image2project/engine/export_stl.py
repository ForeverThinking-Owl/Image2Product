"""Export the locked model as a binary STL at a declared size, and report what
the mesh actually is.

The size is a decision the user makes, never something inferred: a Tripo GLB
carries no real-world units, so any "measured" millimetre value would be
invented. Everything this script reports is either counted or computed.

Run headless:
    blender -b --factory-startup --python export_stl.py -- \
        --glb <model.glb> --stl <out.stl> --target-mm <largest edge in mm> [--axis z|y|x]
"""
import json
import os
import sys

import bmesh
import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    args = {}
    index = 0
    while index < len(argv):
        token = argv[index]
        if token.startswith("--"):
            key = token[2:]
            value = argv[index + 1] if index + 1 < len(argv) and not argv[index + 1].startswith("--") else "true"
            args[key] = value
            index += 2
        else:
            index += 1
    return args


def emit(payload):
    sys.stdout.write("I2P_RESULT " + json.dumps(payload, ensure_ascii=True) + "\n")
    sys.stdout.flush()


def world_bounds(objects):
    mins = [1e18, 1e18, 1e18]
    maxs = [-1e18, -1e18, -1e18]
    for obj in objects:
        for corner in obj.bound_box:
            point = obj.matrix_world @ Vector(corner)
            for axis in range(3):
                mins[axis] = min(mins[axis], point[axis])
                maxs[axis] = max(maxs[axis], point[axis])
    return Vector(mins), Vector(maxs)


def mesh_stats(objects):
    triangles = 0
    vertices = 0
    non_manifold = 0
    boundary = 0
    loose = 0
    for obj in objects:
        mesh = obj.data
        mesh.calc_loop_triangles()
        triangles += len(mesh.loop_triangles)
        vertices += len(mesh.vertices)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        for edge in bm.edges:
            if edge.is_boundary:
                boundary += 1
            elif not edge.is_manifold:
                non_manifold += 1
        loose += sum(1 for vert in bm.verts if not vert.link_edges)
        bm.free()
    return {
        'triangles': triangles,
        'vertices': vertices,
        'boundary_edges': boundary,
        'non_manifold_edges': non_manifold,
        'loose_vertices': loose,
    }


def export_stl(path, scale):
    last_error = None
    try:
        bpy.ops.wm.stl_export(
            filepath=path,
            export_selected_objects=True,
            global_scale=scale,
            ascii_format=False,
            apply_modifiers=True,
        )
        return
    except Exception as exc:
        last_error = exc
    try:
        bpy.ops.export_mesh.stl(
            filepath=path,
            use_selection=True,
            global_scale=scale,
            ascii=False,
            apply_modifiers=True,
        )
        return
    except Exception as exc:
        last_error = exc
    raise RuntimeError('no working STL exporter: ' + str(last_error))


def main():
    args = parse_args()
    glb = args.get('glb')
    stl = args.get('stl')
    target = args.get('target-mm') or args.get('target_mm')
    axis = (args.get('axis') or 'z').lower()
    if not glb or not stl:
        emit({'ok': False, 'error': {'code': 'BAD_ARGS', 'message': '--glb and --stl are required'}})
        return 2
    if not target:
        emit({'ok': False, 'error': {'code': 'NO_TARGET', 'message': '--target-mm is required: the print size is a decision, not a measurement'}})
        return 2
    try:
        target_mm = float(target)
    except ValueError:
        emit({'ok': False, 'error': {'code': 'BAD_TARGET', 'message': str(target)}})
        return 2
    if target_mm <= 0:
        emit({'ok': False, 'error': {'code': 'BAD_TARGET', 'message': 'target must be positive'}})
        return 2

    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.import_scene.gltf(filepath=glb)
    except Exception as exc:
        emit({'ok': False, 'error': {'code': 'IMPORT_FAILED', 'message': str(exc)}})
        return 2

    objects = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
    if not objects:
        emit({'ok': False, 'error': {'code': 'NO_MESH', 'message': 'the GLB contains no mesh'}})
        return 2

    mins, maxs = world_bounds(objects)
    extent = maxs - mins
    axis_index = {'x': 0, 'y': 1, 'z': 2}.get(axis, 2)
    reference = max(extent[axis_index], 1e-9)
    scale = target_mm / reference

    stats = mesh_stats(objects)

    for obj in bpy.context.scene.objects:
        obj.select_set(obj.type == 'MESH')
    os.makedirs(os.path.dirname(os.path.abspath(stl)), exist_ok=True)
    try:
        export_stl(stl, scale)
    except Exception as exc:
        emit({'ok': False, 'error': {'code': 'EXPORT_FAILED', 'message': str(exc)}})
        return 2
    if not os.path.isfile(stl):
        emit({'ok': False, 'error': {'code': 'STL_MISSING', 'message': stl}})
        return 2

    watertight = stats['boundary_edges'] == 0 and stats['non_manifold_edges'] == 0 and stats['loose_vertices'] == 0
    emit({
        'ok': True,
        'file': os.path.basename(stl),
        'bytes': os.path.getsize(stl),
        'objects': len(objects),
        'mesh': stats,
        'watertight': watertight,
        'scale': scale,
        'declared_axis': axis,
        'bbox_units': {
            'min': [round(v, 6) for v in mins],
            'max': [round(v, 6) for v in maxs],
            'extent': [round(v, 6) for v in extent],
        },
        'bbox_mm': {
            'width': round(extent.x * scale, 3),
            'depth': round(extent.y * scale, 3),
            'height': round(extent.z * scale, 3),
        },
    })
    return 0


if __name__ == '__main__':
    sys.exit(main())
