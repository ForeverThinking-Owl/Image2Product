"""Build a parts model from a parts plan.

The plan is data, not code: the session model decides what the object is made
of, this script only makes it. Every part becomes its own named object, which
is what makes the viewer able to take it apart.

Run headless:
    blender -b --factory-startup --python build_parts.py -- \
        --plan <parts.json> --glb <out.glb> [--photo <cut-out.png>]
"""
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector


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


def hex_to_rgb(value, fallback=(0.7, 0.7, 0.7)):
    text = str(value or "").strip().lstrip("#")
    if len(text) == 6:
        try:
            return tuple(int(text[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
        except ValueError:
            pass
    return fallback


MATERIALS = {}


def material(name, rgb, roughness=0.9):
    if name in MATERIALS:
        return MATERIALS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next((node for node in mat.node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
        bsdf.inputs["Roughness"].default_value = float(roughness)
    MATERIALS[name] = mat
    return mat


def projected_material(image, base_rgb):
    """Photo colour on front-facing surfaces, flat colour elsewhere.

    The texture is baked opaque by the engine, so this reads the same in
    Blender's workbench and in three.js.
    """
    mat = bpy.data.materials.new("parts_projection")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = next((node for node in nodes if node.type == "BSDF_PRINCIPLED"), None)
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    coordinates = nodes.new("ShaderNodeTexCoord")
    links.new(coordinates.outputs["UV"], texture.inputs["Vector"])
    geometry = nodes.new("ShaderNodeNewGeometry")
    dot = nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    dot.inputs[1].default_value = (0.0, -1.0, 0.0)
    links.new(geometry.outputs["Normal"], dot.inputs[0])
    facing = nodes.new("ShaderNodeMath")
    facing.operation = "GREATER_THAN"
    facing.inputs[1].default_value = 0.1
    links.new(dot.outputs["Value"], facing.inputs[0])
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    links.new(facing.outputs["Value"], mix.inputs["Factor"])
    mix.inputs[6].default_value = (base_rgb[0], base_rgb[1], base_rgb[2], 1.0)
    links.new(texture.outputs["Color"], mix.inputs[7])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9
    return mat


def make_ellipsoid(part, mat):
    position = part.get("position") or [0, 0, 0]
    size = part.get("size") or [0.1, 0.1, 0.1]
    rotation = part.get("rotation") or [0, 0, 0]
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1.0, segments=40, ring_count=22, location=position)
    obj = bpy.context.object
    obj.name = part["name"]
    obj.scale = size
    obj.rotation_euler = rotation
    bpy.ops.object.shade_smooth()
    obj.data.materials.append(mat)
    return obj


def make_box(part, mat):
    position = part.get("position") or [0, 0, 0]
    size = part.get("size") or [0.1, 0.1, 0.1]
    rotation = part.get("rotation") or [0, 0, 0]
    bpy.ops.mesh.primitive_cube_add(size=2.0, location=position)
    obj = bpy.context.object
    obj.name = part["name"]
    obj.scale = size
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    return obj


def make_curve(part, mat):
    points = part.get("points") or []
    if len(points) < 2:
        raise ValueError("curve part needs at least two points: " + part["name"])
    width = float(part.get("width") or 0.04)
    flat = float(part.get("flatten") or 1.0)
    curve = bpy.data.curves.new(part["name"] + "_curve", "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 16
    curve.bevel_depth = width
    curve.bevel_resolution = 6
    curve.use_fill_caps = True
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for bezier, point in zip(spline.bezier_points, points):
        bezier.co = Vector(point.get("at") or [0, 0, 0])
        bezier.handle_left_type = "AUTO"
        bezier.handle_right_type = "AUTO"
        bezier.radius = float(point.get("radius") or 1.0)
    obj = bpy.data.objects.new(part["name"], curve)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.object
    if abs(flat - 1.0) > 1e-4:
        obj.scale = (1.0, flat, 1.0)
        bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.shade_smooth()
    obj.data.materials.append(mat)
    return obj


def main():
    args = parse_args()
    plan_path = args.get("plan")
    out = args.get("glb")
    photo = args.get("photo")
    if not plan_path or not out:
        emit({"ok": False, "error": {"code": "BAD_ARGS", "message": "--plan and --glb are required"}})
        return 2
    with open(plan_path, "r", encoding="utf-8") as handle:
        plan = json.load(handle)
    parts = plan.get("parts") or []
    if not parts:
        emit({"ok": False, "error": {"code": "EMPTY_PLAN", "message": "the plan has no parts"}})
        return 2

    bpy.ops.wm.read_factory_settings(use_empty=True)

    palette = plan.get("materials") or {}
    base_rgb = (0.72, 0.68, 0.83)
    fur_key = plan.get("fur_material")
    if fur_key and fur_key in palette:
        base_rgb = hex_to_rgb(palette[fur_key].get("color"), base_rgb)

    image = None
    if photo and os.path.isfile(photo):
        image = bpy.data.images.load(photo)
        try:
            image.alpha_mode = "STRAIGHT"
        except Exception:
            pass
    use_projection = image is not None and str(plan.get("texture", "flat")) == "photo"
    projection = projected_material(image, base_rgb) if use_projection else None

    objects = []
    for part in parts:
        key = part.get("material") or "default"
        spec = palette.get(key) or {}
        rgb = hex_to_rgb(spec.get("color"))
        mat = material(key, rgb, spec.get("roughness", 0.9))
        primitive = part.get("primitive") or "ellipsoid"
        if primitive == "ellipsoid":
            obj = make_ellipsoid(part, mat)
        elif primitive == "box":
            obj = make_box(part, mat)
        elif primitive == "curve":
            obj = make_curve(part, mat)
        else:
            emit({"ok": False, "error": {"code": "BAD_PRIMITIVE", "message": primitive + " (" + part.get("name", "?") + ")"}})
            return 2
        obj["i2p_part"] = part["name"]
        if projection is not None and part.get("surface") == "fur":
            obj.data.materials.clear()
            obj.data.materials.append(projection)
        objects.append(obj)

    # normalise: longest side exactly 1, centred, so downstream scaling is predictable
    bpy.context.view_layer.update()
    mins = Vector((1e18, 1e18, 1e18))
    maxs = Vector((-1e18, -1e18, -1e18))
    for obj in objects:
        for corner in obj.bound_box:
            point = obj.matrix_world @ Vector(corner)
            for axis in range(3):
                mins[axis] = min(mins[axis], point[axis])
                maxs[axis] = max(maxs[axis], point[axis])
    extent = maxs - mins
    scale = 1.0 / max(extent.x, extent.y, extent.z, 1e-9)
    centre = (mins + maxs) * 0.5
    for obj in objects:
        obj.location = (obj.location - centre) * scale
        obj.scale = obj.scale * scale
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.context.view_layer.update()

    if use_projection:
        mins = Vector((1e18, 1e18, 1e18))
        maxs = Vector((-1e18, -1e18, -1e18))
        for obj in objects:
            for corner in obj.bound_box:
                point = obj.matrix_world @ Vector(corner)
                for axis in range(3):
                    mins[axis] = min(mins[axis], point[axis])
                    maxs[axis] = max(maxs[axis], point[axis])
        spanx = max(maxs.x - mins.x, 1e-9)
        spanz = max(maxs.z - mins.z, 1e-9)
        for obj in objects:
            mesh = obj.data
            layer = mesh.uv_layers[0] if mesh.uv_layers else mesh.uv_layers.new(name="UVMap")
            world = obj.matrix_world
            for polygon in mesh.polygons:
                for loop_index in polygon.loop_indices:
                    vertex = mesh.vertices[mesh.loops[loop_index].vertex_index]
                    point = world @ vertex.co
                    layer.data[loop_index].uv = ((point.x - mins.x) / spanx, (point.z - mins.z) / spanz)

    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    exported = False
    last_error = None
    for attempt in ({"filepath": out, "export_format": "GLB"}, {"filepath": out}):
        try:
            bpy.ops.export_scene.gltf(**attempt)
            exported = True
            break
        except Exception as exc:
            last_error = exc
    if not exported or not os.path.isfile(out):
        emit({"ok": False, "error": {"code": "EXPORT_FAILED", "message": str(last_error)}})
        return 2

    triangles = 0
    for obj in objects:
        mesh = obj.data
        mesh.calc_loop_triangles()
        triangles += len(mesh.loop_triangles)
    emit({
        "ok": True,
        "file": os.path.basename(out),
        "bytes": os.path.getsize(out),
        "parts": len(objects),
        "triangles": triangles,
        "names": [obj.name for obj in objects],
        "projection": use_projection,
    })
    return 0


if __name__ == "__main__":
    sys.exit(main())
