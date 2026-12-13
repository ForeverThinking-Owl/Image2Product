"""Fixed CAD worker for the reviewed rotating shelf. Runs in the CAD interpreter.

The adapter binds the approved revision and reconstructs the nominal model.
Consume its paths and poses directly. The STEP readback runs independently.
"""
import json
import math
from pathlib import Path
import re
import struct
import sys


def require(condition, message):
    if not condition:
        raise ValueError(message)


def panel(cq, outline, height):
    """Construct arcs in local UV, before the right wing changes handedness."""
    prev = outline["start"]
    path = cq.Workplane("XY").moveTo(*prev)
    for segment in outline["segments"]:
        end = segment["to"]
        if segment["kind"] == "LINE":
            path = path.lineTo(*end)
        else:
            require(segment["kind"] == "ARC_CCW", "unknown shelf segment")
            x, y = segment["center"]
            radius = segment["radius"]
            start_angle = math.atan2(prev[1] - y, prev[0] - x)
            end_angle = math.atan2(end[1] - y, end[0] - x)
            middle = start_angle + ((end_angle - start_angle) % math.tau) / 2
            point = (x + radius * math.cos(middle), y + radius * math.sin(middle))
            path = path.threePointArc(point, tuple(end))
        prev = end
    require(prev == outline["start"], "open shelf outline")
    body = path.close().extrude(height).val()
    for hole in outline.get("through_holes", []):
        # Extend cutters beyond both faces to avoid coincident end caps.
        cutter = cq.Solid.makeCylinder(hole["diameter"] / 2, height + 2, (*hole["center"], -1))
        body = body.cut(cutter)
    return body


def reference_parts(cq, model):
    solids = {}
    for part in model["parts"]:
        name, group = part["id"], part["rigid_group"]
        require(re.fullmatch(r"(?:[LR]-(?:0[12]|[AE][0-8])|C-0[123])", name)
                and name not in solids and group == name[0], "invalid shelf part ID")
        height = part["extrude_z_mm"]
        if group == "C":
            require(part["kind"] == "CYLINDER_PLACEHOLDER", "unsupported central component")
            shape = cq.Solid.makeCylinder(part["diameter_mm"] / 2, height)
        else:
            require(part["kind"] == "PANEL", "unsupported shelf component")
            shape = panel(cq, model["footprints_mm"][part["footprint"]], height)
            if group == "R":
                shape = shape.mirror((1, -1, 0))
        shape = shape.translate((0, 0, part["base_z_mm"]))
        require(shape.isValid() and len(shape.Solids()) == 1 and shape.Volume() > 0,
                "invalid shelf solid " + name)
        solids[name] = shape
    return solids


def export_geometry(cq, model, root, articulated=False):
    parts = reference_parts(cq, model)
    engineering, web = root / "engineering", root / "web"
    engineering.mkdir()
    web.mkdir()
    directory = engineering / "parts"
    directory.mkdir()
    for name, shape in parts.items():
        cq.exporters.export(shape, str(directory / (name + ".step")))
    pivot = model["pivot"]
    axis = (tuple(pivot["origin_mm"]), tuple(pivot["axis"]))
    colors = {"L": cq.Color(0.66, 0.39, 0.18), "R": cq.Color(0.74, 0.46, 0.23),
              "C": cq.Color(0.17, 0.16, 0.15)}
    scene = cq.Assembly(name="shelf")
    groups = {key: cq.Assembly(name=key) for key in colors} if articulated else {}
    for preset in model["pose_convention"]["presets"]:
        opening = preset["opening_deg"]
        assembly = cq.Assembly(name="shelf_" + str(opening))
        delta = {"L": preset["left_delta_deg"], "R": preset["right_delta_deg"], "C": 0}
        for name, body in parts.items():
            group = name[0]
            solid = body.rotate(*axis, delta[group])
            assembly.add(solid, name=name, color=colors[group])
            if opening == 180:
                # Align L to -X. CadQuery converts +Z up to glTF +Y up on export.
                aligned = solid.rotate(*axis, -135).scale(0.001)
                groups.get(group, scene).add(aligned, name=name, color=colors[group])
        assembly.export(str(engineering / ("assembly-%d.step" % opening)))
    # The meshes share the pivot as their local origin. Keep every parent
    # transform at identity in the straight pose, including the fixed axis.
    for group in groups.values():
        scene.add(group)
    target = web / "model.glb"
    scene.export(str(target), tolerance=0.0001, angularTolerance=0.12)
    return target


def accessor_rows(doc, data, accessor, fmt):
    """Read one tightly packed OCCT buffer view, without trusting min/max metadata."""
    view = doc["bufferViews"][accessor["bufferView"]]
    width = struct.calcsize(fmt)
    offset, size = accessor.get("byteOffset", 0), accessor["count"] * width
    base = view.get("byteOffset", 0)
    require(view["buffer"] == 0 and view.get("byteStride", width) == width
            and base >= 0 and offset >= 0 and size > 0 and offset + size <= view["byteLength"]
            and base + view["byteLength"] <= len(data), "invalid shelf GLB accessor bounds")
    return struct.iter_unpack(fmt, data[base + offset:base + offset + size])


def check_hierarchy(doc, model, articulated):
    """Accept exactly the reviewed parent links and identity bind transforms."""
    parts = model["parts"]
    root, *children = doc["nodes"]
    expected = []
    parents = []
    groups = {}
    if articulated:
        require(model["pivot"] == {"origin_mm": [0, 0, 0], "axis": [0, 0, 1]}
                and set(model["rigid_groups"]) == {"L", "R", "C"}
                and model["rigid_groups"]["C"]["fixed"] is True
                and root["name"] == "shelf", "unexpected shelf pivot")
        for group in ("L", "R", "C"):
            members = [(i, p["id"]) for i, p in enumerate(parts) if p["rigid_group"] == group]
            require(members and all(name.startswith(group + "-") for _, name in members),
                    "invalid shelf group membership")
            groups[group] = [name for _, name in members]
            parent = len(expected) + 1
            parents.append(parent)
            expected.append({"name": group, "children": list(range(parent + 1, parent + 1 + len(members)))})
            expected.extend({"mesh": i, "name": name} for i, name in members)
    else:
        parents = list(range(1, len(parts) + 1))
        expected = [{"mesh": i, "name": part["id"]} for i, part in enumerate(parts)]
    require(doc["asset"]["version"] == "2.0" and doc.get("scene", 0) == 0
            and doc["scenes"] == [{"nodes": [0]}] and root["children"] == parents
            and set(root) == {"name", "rotation", "children"}
            and math.dist(root["rotation"], [-math.sqrt(0.5), 0, 0, math.sqrt(0.5)]) < 1e-7
            and len(doc["meshes"]) == len(parts) and children == expected,
            "shelf GLB scene, axes or part inventory mismatch")
    return groups


def check_bind_pose(model, part, lo, hi, radii):
    """Verify placement from actual mesh vertices, independently of node names."""
    def near(value, mm):
        return math.isclose(value, mm / 1000, rel_tol=1e-6, abs_tol=1e-7)

    z = part["base_z_mm"]
    require(near(lo[2], z) and near(hi[2], z + part["extrude_z_mm"]), "shelf part elevation mismatch")
    if part["rigid_group"] == "C":
        require(all(near(r, part["diameter_mm"] / 2) for r in radii), "off-axis shelf cylinder")
        return
    # In the straight bind pose, +U points out along each wing, +V faces
    # forward (-Y before the root conversion). The arm nose is a tessellated
    # semicircle, so only use exact line/arc endpoints for these comparisons.
    outline = model["footprints_mm"][part["footprint"]]
    u, v = zip(*(seg["to"] for seg in outline["segments"]))
    outer = -lo[0] if part["rigid_group"] == "L" else hi[0]
    require(near(outer, max(u)) and near(-hi[1], min(v)) and near(-lo[1], max(v)),
            "shelf wing bind pose mismatch")
    for hole in outline.get("through_holes", []):
        require(near(radii[0], hole["diameter"] / 2), "shelf pivot bore mismatch")


def read_appearance(target, model, articulated=False):
    """Check the fixed OCCT export layout and actual vertex buffers, in metres.

    This is a local output sanity check, not an external GLB intake contract.
    The single root maps (x, y, z) to (x, z, -y). All bind transforms below
    it are identity. Only the viewer rotates L and R about their local +Z.
    """
    limit = 18 * 1024 * 1024
    with target.open("rb") as stream:
        raw = stream.read(limit + 1)
    require(28 <= len(raw) <= limit, "unexpected shelf GLB size")
    magic, version, length, size, kind = struct.unpack_from("<4sIII4s", raw)
    require((magic, version, length, kind) == (b"glTF", 2, len(raw), b"JSON")
            and 0 < size <= min(len(raw) - 28, 512 * 1024), "invalid shelf GLB framing")
    doc = json.loads(raw[20:20 + size])
    nbytes, kind = struct.unpack_from("<I4s", raw, 20 + size)
    data = memoryview(raw)[28 + size:]
    require(kind == b"BIN\x00" and nbytes == len(data)
            and doc["buffers"] == [{"byteLength": nbytes}]
            and not any(k in doc for k in ("animations", "images", "skins", "extensions")),
            "expected a self-contained shelf GLB")
    groups = check_hierarchy(doc, model, articulated)
    if articulated:
        # A loader must see the same vertices as the raw buffer check. The
        # rigid export uses no sparse overrides, compression or morph targets.
        require(not doc.get("extensionsUsed") and not doc.get("extensionsRequired")
                and all("sparse" not in a for a in doc["accessors"])
                and all("extensions" not in v for v in doc["bufferViews"])
                and all("weights" not in m and all("targets" not in p and "extensions" not in p
                                                   for p in m["primitives"]) for m in doc["meshes"]),
                "unexpected geometry override in shelf GLB")
    lo, hi = [math.inf] * 3, [-math.inf] * 3
    # Bound cumulative work during a receipt recheck even for aliased views.
    remaining = nbytes
    for part, mesh in zip(model["parts"], doc["meshes"]):
        require(mesh["name"] == part["id"] and 0 < len(mesh["primitives"]) <= 32, "invalid shelf mesh")
        part_lo, part_hi, radii = [math.inf] * 3, [-math.inf] * 3, [math.inf, 0]
        for primitive in mesh["primitives"]:
            pos = doc["accessors"][primitive["attributes"]["POSITION"]]
            indices = doc["accessors"][primitive["indices"]]
            fmt = {5123: "<H", 5125: "<I"}.get(indices["componentType"])
            require(primitive.get("mode", 4) == 4 and pos["componentType"] == 5126
                    and pos["type"] == "VEC3" and pos["count"] >= 3 and fmt
                    and indices["type"] == "SCALAR" and indices["count"] % 3 == 0,
                    "invalid shelf GLB triangle primitive")
            remaining -= pos["count"] * 12 + indices["count"] * struct.calcsize(fmt)
            require(remaining >= 0 and 0 < indices["count"] <= 300000, "oversized shelf mesh")
            used = {row[0] for row in accessor_rows(doc, data, indices, fmt)}
            require(len(used) == pos["count"] and max(used) < pos["count"], "invalid shelf GLB indices")
            for xyz in accessor_rows(doc, data, pos, "<3f"):
                for i, value in enumerate(xyz):
                    require(math.isfinite(value), "non-finite shelf mesh position")
                    part_lo[i] = min(part_lo[i], value)
                    part_hi[i] = max(part_hi[i], value)
                if articulated:
                    r = math.hypot(xyz[0], xyz[1])
                    radii = [min(radii[0], r), max(radii[1], r)]
        if articulated:
            check_bind_pose(model, part, part_lo, part_hi, radii)
        lo = list(map(min, lo, part_lo))
        hi = list(map(max, hi, part_hi))
    bounds = [hi[i] - lo[i] for i in (0, 2, 1)]
    w, d, h = model["derived"]["straight_aligned_mm"]
    # The straight outer edges, base and top are represented by mesh vertices.
    # Tolerate float32 rounding in metres, not arbitrary tessellation errors.
    require(all(math.isclose(value, ref / 1000, rel_tol=1e-6, abs_tol=1e-7)
                for value, ref in zip(lo + hi, [-w/2, -d/2, 0, w/2, d/2, h])),
            "shelf GLB alignment or extents mismatch")
    report = {"nodes": len(model["parts"]), "bbox_m": bounds, "opening_deg": 180}
    if articulated:
        report["groups"] = groups
    return report


def main(args):
    import cadquery as cq
    result = {"ok": True, "version": str(cq.__version__), "mesh_validator": "builtin-glb/1.0"}
    if args == ["--probe"]:
        return result
    root = Path.cwd()
    path = root / "inputs" / "request.json"
    require(len(args) == 1 and Path(args[0]) == path and path.resolve(strict=True) == path
            and path.is_file() and path.stat().st_size <= 16 * 1024 * 1024, "expected job inputs/request.json")
    request = json.loads(path.read_bytes())
    model = request["product_ir"]["nominal_geometry"]
    require(re.fullmatch(r"[0-9a-f]{64}", request["revision_sha256"])
            and model["profile_id"] == "rotating_corner_shelf"
            and model["schema_version"] == "i2p-rotating-corner-shelf/1.0"
            and 15 <= len(model["parts"]) == model["derived"]["solids"] <= 43
            and [p["opening_deg"] for p in model["pose_convention"]["presets"]] == [90, 180, 270],
            "unsupported rotating shelf geometry")
    articulated = "motion_scenario" in request
    path = export_geometry(cq, model, root, articulated)
    return {**result, "schema_version": "i2p-rotating-shelf-build/1.0",
            "revision_sha256": request["revision_sha256"],
            "parts": [p["id"] for p in model["parts"]], "poses": [90, 180, 270],
            "glb": read_appearance(path, model, articulated)}


if __name__ == "__main__":
    try:
        print(json.dumps(main(sys.argv[1:]), separators=(",", ":"), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:1000]}))
        sys.exit(2)
