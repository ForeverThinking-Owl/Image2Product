"""Render six orthographic views of a GLB with Blender's Workbench engine.

Run headless:
    blender -b --factory-startup --python render_views.py -- \
        --glb <model.glb> --out-dir <dir> --size 900

Prints one line beginning with I2P_RESULT followed by JSON.
Workbench is deliberate: it needs no GPU, no textures decode setup and no
scene lighting, so the same model renders the same way on a laptop and on a
build box. Material base colour textures still show via color_type TEXTURE.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

VIEWS = [
    ("front", Vector((0.0, -1.0, 0.0))),
    ("right", Vector((1.0, 0.0, 0.0))),
    ("top", Vector((0.0, 0.0, 1.0))),
    ("back", Vector((0.0, 1.0, 0.0))),
    ("left", Vector((-1.0, 0.0, 0.0))),
    ("axon", Vector((1.0, -1.0, 0.85))),
]


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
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


def world_bounds():
    mins = [1e18, 1e18, 1e18]
    maxs = [-1e18, -1e18, -1e18]
    found = 0
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        found += 1
        for corner in obj.bound_box:
            point = obj.matrix_world @ Vector(corner)
            for axis in range(3):
                mins[axis] = min(mins[axis], point[axis])
                maxs[axis] = max(maxs[axis], point[axis])
    if found == 0:
        return None, None, 0
    return Vector(mins), Vector(maxs), found


def main():
    args = parse_args()
    glb = args.get("glb")
    out_dir = args.get("out-dir")
    size = int(args.get("size") or 900)
    if not glb or not out_dir:
        emit({"ok": False, "error": {"code": "BAD_ARGS", "message": "--glb and --out-dir are required"}})
        return 2
    if not os.path.isfile(glb):
        emit({"ok": False, "error": {"code": "GLB_MISSING", "message": glb}})
        return 2
    os.makedirs(out_dir, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.import_scene.gltf(filepath=glb)
    except Exception as exc:
        emit({"ok": False, "error": {"code": "IMPORT_FAILED", "message": str(exc)}})
        return 2

    mins, maxs, meshes = world_bounds()
    if mins is None:
        emit({"ok": False, "error": {"code": "NO_MESH", "message": "the GLB imported but contains no mesh"}})
        return 2

    centre = (mins + maxs) * 0.5
    extent = maxs - mins
    span = max(extent.x, extent.y, extent.z)
    if span <= 0:
        emit({"ok": False, "error": {"code": "DEGENERATE", "message": "model bounds have zero size"}})
        return 2

    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_WORKBENCH"
    except TypeError as exc:
        emit({"ok": False, "error": {"code": "ENGINE_UNAVAILABLE", "message": str(exc)}})
        return 2
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.render.use_file_extension = True
    try:
        scene.view_settings.view_transform = "Standard"
    except Exception:
        pass

    shading = scene.display.shading
    try:
        shading.background_type = "VIEWPORT"
        shading.background_color = (0.968, 0.957, 0.933)
    except Exception:
        pass
    shading.light = "STUDIO"
    shading.studio_light = "Default"
    shading.color_type = "TEXTURE"
    shading.show_shadows = True
    shading.show_cavity = True
    shading.cavity_type = "BOTH"
    scene.display.render_aa = "8"

    camera_data = bpy.data.cameras.new("i2p_camera")
    camera = bpy.data.objects.new("i2p_camera", camera_data)
    scene.collection.objects.link(camera)
    camera_data.type = "ORTHO"
    camera_data.clip_start = max(span * 0.001, 0.0001)
    camera_data.clip_end = span * 100.0
    scene.camera = camera

    distance = span * 3.0
    ortho = span * 1.12
    files = []
    for name, direction in VIEWS:
        unit = direction.normalized()
        camera.location = centre + unit * distance
        camera.rotation_euler = (-unit).to_track_quat("-Z", "Y").to_euler()
        camera_data.ortho_scale = ortho
        path = os.path.join(out_dir, "view_" + name + ".png")
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        if not os.path.isfile(path):
            emit({"ok": False, "error": {"code": "RENDER_MISSING", "message": path}})
            return 2
        files.append({"view": name, "file": "view_" + name + ".png", "bytes": os.path.getsize(path)})

    emit({
        "ok": True,
        "views": files,
        "meshes": meshes,
        "size": size,
        "bounds": {
            "min": [round(v, 6) for v in mins],
            "max": [round(v, 6) for v in maxs],
            "extent": [round(v, 6) for v in (extent.x, extent.y, extent.z)],
        },
        "engine": "BLENDER_WORKBENCH",
    })
    return 0


if __name__ == "__main__":
    sys.exit(main())
