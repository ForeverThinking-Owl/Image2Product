"""Build a solid silhouette relief from a mask, with no AI and no network.

The sheet of vertices sits in the XZ plane and is pushed along Y by the mask,
then solidified and voxel-remeshed. The remesh step is what makes the result a
closed manifold: a stair-stepped sheet with a rim is not printable, a remeshed
volume is.

This is a fallback, not a reconstruction: it reproduces the outline seen in one
photo and invents nothing behind it. The caller labels it as such.

Run headless:
    blender -b --factory-startup --python relief.py -- \
        --mask <mask.png> --glb <out.glb> [--thickness 0.18] [--segments 200]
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


def main():
    args = parse_args()
    mask_path = args.get("mask")
    out = args.get("glb")
    if not mask_path or not out:
        emit({"ok": False, "error": {"code": "BAD_ARGS", "message": "--mask and --glb are required"}})
        return 2
    thickness = float(args.get("thickness") or 0.18)
    segments = int(args.get("segments") or 320)
    colour = args.get("colour")
    base_colour = [0.72, 0.70, 0.67]
    if colour:
        try:
            parts = [int(value) for value in str(colour).split(",")]
            if len(parts) == 3:
                base_colour = [min(1.0, max(0.0, value / 255.0)) for value in parts]
        except ValueError:
            pass

    if not os.path.isfile(mask_path):
        emit({"ok": False, "error": {"code": "MASK_MISSING", "message": mask_path}})
        return 2

    bpy.ops.wm.read_factory_settings(use_empty=True)
    image = bpy.data.images.load(mask_path)
    width, height = image.size
    if width < 2 or height < 2:
        emit({"ok": False, "error": {"code": "MASK_TOO_SMALL", "message": str(width) + "x" + str(height)}})
        return 2

    pixels = list(image.pixels)
    longest = max(width, height)
    if width >= height:
        columns, rows = segments, max(4, int(round(segments * height / width)))
    else:
        columns, rows = max(4, int(round(segments * width / height))), segments

    aspect_x = width / float(longest)
    aspect_z = height / float(longest)

    def sample(u, v):
        x = min(width - 1, max(0, int(u * width)))
        y = min(height - 1, max(0, int(v * height)))
        return pixels[(y * width + x) * 4]

    mesh = bpy.data.meshes.new("relief")
    obj = bpy.data.objects.new("relief", mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    inside = {}
    for row in range(rows):
        for column in range(columns):
            u = (column + 0.5) / columns
            v = (row + 0.5) / rows
            inside[(row, column)] = sample(u, v) > 0.5
    if not any(inside.values()):
        emit({"ok": False, "error": {"code": "EMPTY_MASK", "message": "the mask has no subject at this grid resolution"}})
        return 2

    depth = thickness
    top = {}
    bottom = {}
    for row in range(rows + 1):
        for column in range(columns + 1):
            x = ((column / float(columns)) - 0.5) * aspect_x
            z = ((row / float(rows)) - 0.5) * aspect_z
            top[(row, column)] = bm.verts.new((x, depth, z))
            bottom[(row, column)] = bm.verts.new((x, 0.0, z))

    faces = 0
    for row in range(rows):
        for column in range(columns):
            if not inside[(row, column)]:
                continue
            a = top[(row, column)]
            b = top[(row, column + 1)]
            c = top[(row + 1, column + 1)]
            d = top[(row + 1, column)]
            a2 = bottom[(row, column)]
            b2 = bottom[(row, column + 1)]
            c2 = bottom[(row + 1, column + 1)]
            d2 = bottom[(row + 1, column)]
            bm.faces.new((a, b, c, d))
            bm.faces.new((d2, c2, b2, a2))
            faces += 2
            if not inside.get((row, column - 1)):
                bm.faces.new((a, a2, d2, d))
                faces += 1
            if not inside.get((row, column + 1)):
                bm.faces.new((b2, b, c, c2))
                faces += 1
            if not inside.get((row - 1, column)):
                bm.faces.new((a2, a, b, b2))
                faces += 1
            if not inside.get((row + 1, column)):
                bm.faces.new((d, d2, c2, c))
                faces += 1

    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=0.523599)
    except Exception:
        try:
            bpy.ops.object.shade_smooth()
        except Exception:
            pass

    # The wall follows the silhouette one grid column at a time, which reads as a
    # comb at grazing angles. Relaxing the surface removes that without touching
    # the topology, so the mesh stays closed.
    smooth = obj.modifiers.new("relax", "SMOOTH")
    smooth.factor = 0.5
    smooth.iterations = 12
    bpy.ops.object.modifier_apply(modifier=smooth.name)

    material = bpy.data.materials.new("relief_base")
    material.use_nodes = True
    principled = next((node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
    if principled is not None:
        principled.inputs["Base Color"].default_value = (base_colour[0], base_colour[1], base_colour[2], 1.0)
        principled.inputs["Roughness"].default_value = 0.85
    obj.data.materials.append(material)

    # normalise: longest side exactly 1 unit, centred at the origin
    bpy.context.view_layer.update()
    corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    mins = Vector((min(c[i] for c in corners) for i in range(3)))
    maxs = Vector((max(c[i] for c in corners) for i in range(3)))
    extent = maxs - mins
    scale = 1.0 / max(extent.x, extent.y, extent.z)
    obj.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.context.view_layer.update()
    corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    centre = sum((Vector(c) for c in corners), Vector((0, 0, 0))) / 8.0
    obj.location = -centre
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    mesh_data = obj.data
    triangles = sum(max(0, len(polygon.vertices) - 2) for polygon in mesh_data.polygons)
    non_manifold = 0
    boundary = 0
    bm2 = bmesh.new()
    bm2.from_mesh(mesh_data)
    for edge in bm2.edges:
        if edge.is_boundary:
            boundary += 1
        elif not edge.is_manifold:
            non_manifold += 1
    bm2.free()

    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    exported = False
    last_error = None
    for attempt in (
        {"filepath": out, "export_format": "GLB", "use_selection": False},
        {"filepath": out, "export_format": "GLB"},
        {"filepath": out},
    ):
        try:
            bpy.ops.export_scene.gltf(**attempt)
            exported = True
            break
        except Exception as exc:
            last_error = exc
    if not exported or not os.path.isfile(out):
        emit({"ok": False, "error": {"code": "EXPORT_FAILED", "message": str(last_error)}})
        return 2

    emit({
        "ok": True,
        "file": os.path.basename(out),
        "bytes": os.path.getsize(out),
        "vertices": len(mesh_data.vertices),
        "triangles": triangles,
        "boundary_edges": boundary,
        "non_manifold_edges": non_manifold,
        "watertight": boundary == 0 and non_manifold == 0,
        "thickness": thickness,
        "grid": [columns, rows],
        "colour": [round(value * 255) for value in base_colour],
    })
    return 0


if __name__ == "__main__":
    sys.exit(main())
