"""Flatten every part of a model into 2D cutting patterns.

A pattern has two lines, and this writes both:

  stitch line  the outline of the piece exactly as modelled — you sew here
  cut line     the same outline pushed outward by the seam allowance — you cut here

That is how a real pattern is drawn. Which edges are seams and which are
folds is a workshop decision this tool cannot make, so every edge gets the
allowance; the summary says so instead of pretending.

Each part is written twice: DXF R12 (two layers, CUT and STITCH, which cutting
software reads) and SVG (which people read).

Run headless:
    blender -b --factory-startup --python patterns.py -- \
        --glb <model.glb> --out-dir <dir> --target-mm 200 [--axis z] [--seam-mm 8]
"""
import json
import math
import os
import sys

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


def signed_area(points):
    total = 0.0
    for index in range(len(points)):
        x1, y1 = points[index]
        x2, y2 = points[(index + 1) % len(points)]
        total += x1 * y2 - x2 * y1
    return total * 0.5


def offset_ring(points, distance):
    """Push a closed ring outward by distance, with mitred corners.

    The miter length is clamped so a sharp corner cannot shoot a spike across
    the piece; on a rounded plush outline that never triggers.
    """
    count = len(points)
    if count < 3 or abs(distance) < 1e-9:
        return [tuple(point) for point in points]
    orientation = 1.0 if signed_area(points) > 0 else -1.0
    result = []
    for index in range(count):
        prev_point = points[(index - 1) % count]
        point = points[index]
        next_point = points[(index + 1) % count]

        ax, ay = point[0] - prev_point[0], point[1] - prev_point[1]
        bx, by = next_point[0] - point[0], next_point[1] - point[1]
        la = math.hypot(ax, ay) or 1e-9
        lb = math.hypot(bx, by) or 1e-9
        ax, ay = ax / la, ay / la
        bx, by = bx / lb, by / lb

        n1x, n1y = -ay * orientation, ax * orientation
        n2x, n2y = -by * orientation, bx * orientation
        mx, my = n1x + n2x, n1y + n2y
        length = math.hypot(mx, my)
        if length < 1e-9:
            mx, my = n1x, n1y
            length = 1.0
        mx, my = mx / length, my / length
        cos_half = max(0.35, mx * n1x + my * n1y)
        reach = abs(distance) / cos_half
        result.append((point[0] + mx * reach, point[1] + my * reach))
    return result


def write_dxf(layers, dir_positive, path):
    with open(path, "w", encoding="ascii") as handle:
        handle.write("0\nSECTION\n2\nENTITIES\n")
        for name, rings in layers:
            for ring in rings:
                for index in range(len(ring)):
                    (x1, y1) = ring[index]
                    (x2, y2) = ring[(index + 1) % len(ring)]
                    handle.write("0\nLINE\n8\n%s\n" % name)
                    handle.write("10\n%.4f\n20\n%.4f\n30\n0.0\n" % (x1 if dir_positive else x1, y1))
                    handle.write("11\n%.4f\n21\n%.4f\n31\n0.0\n" % (x2, y2))
        handle.write("0\nENDSEC\n0\nEOF\n")


def write_svg(cut_rings, stitch_rings, path, title):
    points = [point for ring in cut_rings + stitch_rings for point in ring]
    if not points:
        return
    margin = 12.0
    minx = min(p[0] for p in points) - margin
    maxx = max(p[0] for p in points) + margin
    miny = min(p[1] for p in points) - margin
    maxy = max(p[1] for p in points) + margin
    width = maxx - minx
    height = maxy - miny
    flip = maxy + miny

    def path_of(rings):
        out = []
        for ring in rings:
            if len(ring) < 3:
                continue
            commands = ["M %.3f %.3f" % (ring[0][0], flip - ring[0][1])]
            for point in ring[1:]:
                commands.append("L %.3f %.3f" % (point[0], flip - point[1]))
            commands.append("Z")
            out.append('<path d="%s"/>' % " ".join(commands))
        return "".join(out)

    with open(path, "w", encoding="utf-8") as handle:
        handle.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="%.2f %.2f %.2f %.2f" width="%d" height="%d">\n'
                     % (minx, miny, width, height, int(width * 4), int(height * 4)))
        handle.write('<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" fill="#f7f4ee"/>\n'
                     % (minx, miny, width, height))
        handle.write('<text x="%.2f" y="%.2f" font-family="sans-serif" font-size="%.2f" fill="#5f5c56">%s</text>\n'
                     % (minx + 4, miny + 14, max(7.0, width * 0.022), title))
        handle.write('<g fill="none" stroke="#b03a2e" stroke-width="0.6">%s</g>\n' % path_of(cut_rings))
        handle.write('<g fill="none" stroke="#8a8378" stroke-width="0.35" stroke-dasharray="2 2">%s</g>\n'
                     % path_of(stitch_rings))
        handle.write("\n</svg>\n")


def main():
    args = parse_args()
    glb = args.get("glb")
    out_dir = args.get("out-dir")
    target_mm = float(args.get("target-mm") or 0)
    seam_mm = float(args.get("seam-mm") or 8.0)
    axis = (args.get("axis") or "z").lower()
    if not glb or not out_dir or target_mm <= 0:
        emit({"ok": False, "error": {"code": "BAD_ARGS", "message": "--glb, --out-dir and --target-mm are required"}})
        return 2
    if seam_mm < 0 or seam_mm > 40:
        emit({"ok": False, "error": {"code": "BAD_SEAM", "message": "seam allowance must be 0..40 mm"}})
        return 2

    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.import_scene.gltf(filepath=glb)
    except Exception as exc:
        emit({"ok": False, "error": {"code": "IMPORT_FAILED", "message": str(exc)}})
        return 2

    objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not objects:
        emit({"ok": False, "error": {"code": "NO_MESH", "message": "no mesh in the model"}})
        return 2

    mins = Vector((1e18, 1e18, 1e18))
    maxs = Vector((-1e18, -1e18, -1e18))
    for obj in objects:
        for corner in obj.bound_box:
            point = obj.matrix_world @ Vector(corner)
            for index in range(3):
                mins[index] = min(mins[index], point[index])
                maxs[index] = max(maxs[index], point[index])
    extent = maxs - mins
    axis_index = {"x": 0, "y": 1, "z": 2}.get(axis, 2)
    mm_per_unit = target_mm / max(extent[axis_index], 1e-9)

    os.makedirs(out_dir, exist_ok=True)
    items = []
    total_area = 0.0
    total_pieces = 0

    for obj in objects:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.01)
        bpy.ops.object.mode_set(mode="OBJECT")

        mesh = obj.data
        if not mesh.uv_layers or not mesh.polygons:
            continue
        uvs = mesh.uv_layers[0].data

        key = lambda value: round(value, 5)
        parent = list(range(len(mesh.polygons)))

        def find(index):
            while parent[index] != index:
                parent[index] = parent[parent[index]]
                index = parent[index]
            return index

        def union(a, b):
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[rb] = ra

        edge_map = {}
        for polygon in mesh.polygons:
            corners = []
            for loop_index in polygon.loop_indices:
                corners.append((mesh.loops[loop_index].vertex_index,
                                key(uvs[loop_index].uv[0]), key(uvs[loop_index].uv[1])))
            for index in range(len(corners)):
                edge_key = tuple(sorted([corners[index], corners[(index + 1) % len(corners)]]))
                edge_map.setdefault(edge_key, []).append(polygon.index)

        for owners in edge_map.values():
            for other in owners[1:]:
                union(owners[0], other)

        islands = {}
        for polygon in mesh.polygons:
            islands.setdefault(find(polygon.index), []).append(polygon.index)

        stitch_rings = []
        for faces in islands.values():
            face_set = set(faces)
            boundary = {}
            for face_index in faces:
                polygon = mesh.polygons[face_index]
                corners = []
                for loop_index in polygon.loop_indices:
                    corners.append((mesh.loops[loop_index].vertex_index,
                                    key(uvs[loop_index].uv[0]), key(uvs[loop_index].uv[1])))
                for index in range(len(corners)):
                    a = corners[index]
                    b = corners[(index + 1) % len(corners)]
                    edge_key = tuple(sorted([a, b]))
                    if len([owner for owner in edge_map[edge_key] if owner in face_set]) == 1:
                        boundary[a] = b
            if not boundary:
                continue
            start_point = next(iter(boundary))
            ring = [start_point]
            current = boundary[start_point]
            guard = 0
            while current != start_point and guard < len(boundary) + 2:
                ring.append(current)
                current = boundary.get(current)
                if current is None:
                    break
                guard += 1
            if len(ring) >= 3:
                stitch_rings.append([(point[1] * mm_per_unit, point[2] * mm_per_unit) for point in ring])

        cut_rings = [offset_ring(ring, seam_mm) for ring in stitch_rings]

        name = obj.name.replace(".", "_")
        dxf_path = os.path.join(out_dir, name + ".dxf")
        svg_path = os.path.join(out_dir, name + ".svg")
        write_dxf([("STITCH", stitch_rings), ("CUT", cut_rings)], True, dxf_path)
        write_svg(cut_rings, stitch_rings, svg_path,
                  "%s  |  %d pieces  |  seam %g mm" % (obj.name, len(stitch_rings), seam_mm))

        area_mm2 = 0.0
        for face_index in range(len(mesh.polygons)):
            if find(face_index) in islands:
                area_mm2 += mesh.polygons[face_index].area * mm_per_unit * mm_per_unit
        total_area += area_mm2
        total_pieces += len(stitch_rings)
        items.append({
            "part": obj.name,
            "pieces": len(stitch_rings),
            "area_mm2": round(area_mm2, 1),
            "dxf": os.path.basename(dxf_path),
            "svg": os.path.basename(svg_path),
        })

    emit({
        "ok": True,
        "parts": len(items),
        "pieces": total_pieces,
        "area_mm2": round(total_area, 1),
        "seam_mm": seam_mm,
        "layers": ["STITCH", "CUT"],
        "mm_per_unit": round(mm_per_unit, 4),
        "target_mm": target_mm,
        "axis": axis,
        "items": items,
    })
    return 0


if __name__ == "__main__":
    sys.exit(main())
