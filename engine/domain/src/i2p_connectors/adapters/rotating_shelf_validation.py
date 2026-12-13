"""Independent analytic readback of the reviewed shelf's nominal STEP files."""
import cmath
import itertools
import json
import math
from pathlib import Path
import re
import sys

import cadquery as cq
import OCP
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
from OCP.IFSelect import IFSelect_RetDone
from OCP.Interface import Interface_CheckStatus
from OCP.STEPControl import STEPControl_Reader
from OCP.TColStd import TColStd_SequenceOfAsciiString
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_VERTEX

# Numerical readback thresholds, independent of any manufacturing tolerance.
EPS_MM = 1e-5
VOLUME_REL = 1e-8
OVERLAP_MM3 = 1e-5
MAX_BYTES = 4 * 1024 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_solids(path, count):
    require(path.resolve() == Path.cwd() / path and path.is_file(), "expected local STEP file")
    with path.open("rb") as stream:
        data = stream.read(MAX_BYTES + 1)
    require(len(data) <= MAX_BYTES and data.isascii() and data.startswith(b"ISO-10303-21;")
            and data.rstrip().endswith(b"END-ISO-10303-21;") and not re.search(
                rb"\b(?:(?:REFERENCE|ANCHOR|SIGNATURE)\s*;|EXTERNAL\w*\s*\(|(?:APPLIED_)?DOCUMENT_\w*\s*\()",
                data, re.I), "unsupported STEP framing or external reference")
    reader = STEPControl_Reader()
    failed = Interface_CheckStatus.Interface_CheckFail
    require(reader.ReadFile(str(path)) == IFSelect_RetDone and reader.NbRootsForTransfer() == 1
            and reader.Model().NbEntities() <= 200000 and reader.WS().ModelCheckList(True).Status() != failed,
            "STEP model read failed")
    lengths, angles, solid_angles = (TColStd_SequenceOfAsciiString() for _ in range(3))
    reader.FileUnits(lengths, angles, solid_angles)
    require(lengths.Length() and all(lengths.Value(i).ToCString().lower() == "millimetre"
                                     for i in range(1, lengths.Length() + 1)), "STEP must declare millimetres")
    reader.SetSystemLengthUnit(1.0)
    require(reader.TransferRoots() == 1 and reader.NbShapes() == 1
            and reader.WS().TransferReader().LastCheckList().Status() != failed, "STEP transfer failed")
    pending = [cq.Shape.cast(reader.OneShape())]
    solids = []
    for _ in range(512):
        if not pending:
            break
        shape = pending.pop()
        if shape.ShapeType() == "Solid":
            solids.append(shape)
        else:
            require(shape.ShapeType() == "Compound", "unexpected non-solid STEP member")
            children = list(shape)
            require(0 < len(children) <= count, "invalid STEP compound")
            pending.extend(children)
    require(not pending and len(solids) == count, "unexpected STEP solid count")
    return solids


def section(model, part, angle):
    """Integrate the reviewed path using signed chord triangles and circular segments.

    Complex numbers represent XY points. Accumulate moments relative to the
    first vertex to avoid cancellation for thin panels far from the pivot.
    """
    group = part["rigid_group"]
    if group == "C":
        radius = part["diameter_mm"] / 2
        return math.pi * radius**2, 0j, [(radius, 0j, math.tau * radius)]
    rotation = cmath.rect(1, math.radians((angle - 90) / 2 * (-1 if group == "L" else 1)))

    def world(p):
        return rotation * (p if group == "L" else complex(p.imag, p.real))

    path = model["footprints_mm"][part["footprint"]]
    origin = complex(*path["start"])
    area, moment, edges, a = 0., 0j, [], 0j
    for segment in path["segments"]:
        b = complex(*segment["to"]) - origin
        triangle = (a.conjugate() * b).imag / 2
        area += triangle
        moment += triangle * (a + b) / 3
        ends = (world(a + origin), world(b + origin))
        if segment["kind"] == "LINE":
            edges.append((0, *ends))
        else:
            require(segment["kind"] == "ARC_CCW", "unsupported shelf profile")
            c = complex(*segment["center"]) - origin
            r = segment["radius"]
            sweep = cmath.phase((b - c) / (a - c)) % math.tau
            direction = cmath.rect(1, cmath.phase(a - c) + sweep / 2)
            extra = r**2 * (sweep - math.sin(sweep)) / 2
            area += extra
            moment += extra * c + direction * (2 / 3) * (r * math.sin(sweep / 2))**3
            edges.append((r, world(c + origin), r * sweep, world(c + origin + r * direction), *ends))
        a = b
    require(a == 0, "open nominal path")
    for hole in path.get("through_holes", []):
        r, c = hole["diameter"] / 2, complex(*hole["center"])
        edges.append((r, world(c), math.tau * r))
        area -= math.pi * r**2
        moment -= math.pi * r**2 * (c - origin)
    require(area > 0, "invalid nominal section")
    return area, world(origin + moment / area), edges


def xy(point):
    return complex(point.x, point.y)


def matches(edge, spec):
    """Lines use (0, start, end), circles use (radius, center, length).

    Arcs append a midpoint and both ends to disambiguate the traversed side.
    STEP may reverse the parameterization or move a full circle's seam.
    """
    radius = spec[0]
    if radius:
        if not (edge.geomType() == "CIRCLE" and abs(edge.radius() - radius) <= EPS_MM
                and abs(xy(edge.arcCenter()) - spec[1]) <= EPS_MM and abs(edge.Length() - spec[2]) <= EPS_MM):
            return False
        if len(spec) == 3:
            return edge.IsClosed()
        if not abs(xy(edge.positionAt(0.5)) - spec[3]) <= EPS_MM:
            return False
    elif edge.geomType() != "LINE":
        return False
    start, end = xy(edge.startPoint()), xy(edge.endPoint())
    a, b = spec[-2:]
    return min(max(abs(start - a), abs(end - b)), max(abs(start - b), abs(end - a))) <= EPS_MM


def check_solid(solid, edges, z, height, name):
    shells = solid.Shells()
    require(solid.isValid() and len(shells) == 1 and BRep_Tool.IsClosed_s(shells[0].wrapped)
            and all(BRep_Tool.MaxTolerance_s(solid.wrapped, kind) <= EPS_MM
                    for kind in (TopAbs_VERTEX, TopAbs_EDGE, TopAbs_FACE)), "invalid STEP topology " + name)
    planes, cylinders, caps = 0, 0, [z, z + height]
    for face in solid.Faces():
        if face.geomType() == "CYLINDER":
            axis = BRepAdaptor_Surface(face.wrapped).Cylinder().Axis().Direction()
            require(math.hypot(axis.X(), axis.Y()) <= 1e-9, "tilted shelf cylinder " + name)
            cylinders += 1
            continue
        require(face.geomType() == "PLANE", "unexpected shelf surface " + name)
        normal = face.normalAt()
        if abs(normal.z) <= 1e-9:
            planes += 1
            continue
        levels = [v for v in caps if abs(face.Center().z - v) <= EPS_MM]
        require(math.hypot(normal.x, normal.y) <= 1e-9 and len(levels) == 1, "STEP face height " + name)
        caps.remove(levels[0])
        remaining = list(edges)
        for edge in face.Edges():
            found = [spec for spec in remaining if matches(edge, spec)]
            require(len(found) == 1, "STEP profile or bore mismatch " + name)
            remaining.remove(found[0])
        require(not remaining, "missing STEP contour " + name)
    require(not caps and planes + cylinders == len(edges) and cylinders == sum(e[0] > 0 for e in edges),
            "STEP extrusion differs from nominal " + name)


def verify_file(path, model, parts, angle):
    remaining = [(s, s.Center(), s.Volume()) for s in read_solids(path, len(parts))]
    items = {}
    for name, part in parts.items():
        area, center, edges = section(model, part, angle)
        z, height = part["base_z_mm"], part["extrude_z_mm"]
        volume = area * height
        candidates = [i for i, (_, p, v) in enumerate(remaining)
                      if abs(xy(p) - center) <= EPS_MM and abs(p.z - z - height / 2) <= EPS_MM
                      and v > 0 and math.isclose(v, volume, rel_tol=VOLUME_REL)]
        require(len(candidates) == 1, f"{path.name} mass, position or inventory mismatch for {name}")
        solid, _, _ = remaining.pop(candidates[0])
        check_solid(solid, edges, z, height, name)
        items[name] = solid
    return items


def check_pose(model, items, angle):
    derived = model["derived"]
    aligned = cq.Compound.makeCompound(list(items.values())).rotate((0, 0, 0), (0, 0, 1), (angle - 90) / 2)
    size = aligned.BoundingBox()
    expected = derived["straight_aligned_mm" if angle == 180 else "corner_aligned_mm"]
    require(math.dist((size.xlen, size.ylen, size.zlen), expected) <= EPS_MM, "assembly envelope mismatch")

    def gap(a, b, key):
        distance = items[a].distance(items[b])
        require(distance > EPS_MM and abs(distance - derived[key]) <= EPS_MM, f"{a}/{b} clearance mismatch")

    for i in range(model["nominal_inputs"]["opening_count"] + 1):
        gap(f"L-A{i}", f"R-A{i}", "overlap_gap_mm")
        if i:
            gap(f"R-A{i-1}", f"L-A{i}", "adjacent_pair_gap_mm")
        for group in ("L", "R"):
            gap(f"{group}-A{i}", "C-01", "radial_gap_mm")
    for a, b in model["allowed_cap_contacts"]:
        require(items[a].distance(items[b]) <= EPS_MM, "missing nominal cap contact")

    boxes = {name: s.BoundingBox() for name, s in items.items()}
    booleans = 0
    for i, j in itertools.combinations(items, 2):
        a, b = boxes[i], boxes[j]
        # The overlapping bounding box is an upper bound on common volume.
        spans = [min(getattr(a, k + "max"), getattr(b, k + "max")) -
                 max(getattr(a, k + "min"), getattr(b, k + "min")) for k in "xyz"]
        if min(spans) <= 0 or math.prod(spans) <= OVERLAP_MM3:
            continue
        booleans += 1
        operation = BRepAlgoAPI_Common(items[i].wrapped, items[j].wrapped)
        require(operation.IsDone() and not operation.Shape().IsNull(), f"intersection failed {i}/{j}")
        common = cq.Shape.cast(operation.Shape())
        require(sum(abs(s.Volume()) for s in common.Solids()) <= OVERLAP_MM3, f"interference {i}/{j}")
    return {"opening_deg": angle, "solids": len(items), "checked_pairs": math.comb(len(items), 2),
            "boolean_checks": booleans, "nominal_clearance": "PASS", "interference": "PASS"}


def validate(request):
    model = request["product_ir"]["nominal_geometry"]
    digest = request["revision_sha256"]
    require(re.fullmatch(r"[a-f0-9]{64}", digest) and model["profile_id"] == "rotating_corner_shelf"
            and model["schema_version"] == "i2p-rotating-corner-shelf/1.0", "invalid shelf request")
    n = model["nominal_inputs"]["opening_count"]
    require(type(n) is int and 1 <= n <= 8, "invalid opening count")
    ids = {"C-01", "C-02", "C-03", "L-01", "L-02", "R-01", "R-02"}
    ids.update(f"{wing}-{kind}{level}" for wing in "LR" for kind in "AE" for level in range(n + 1))
    parts = {p["id"]: p for p in model["parts"]}
    require(parts.keys() == ids and len(parts) == len(model["parts"]) == model["derived"]["solids"]
            and all(name[0] == part["rigid_group"] for name, part in parts.items()), "invalid part inventory")
    root = Path("engineering")
    require({p.name for p in (root / "parts").glob("*.step")} == {name + ".step" for name in ids},
            "unexpected STEP part inventory")
    for name, part in parts.items():
        verify_file(root / "parts" / (name + ".step"), model, {name: part}, 90)
    poses = []
    for angle in (90, 180, 270):
        items = verify_file(root / f"assembly-{angle}.step", model, parts, angle)
        poses.append(check_pose(model, items, angle))
    return {"ok": True, "schema_version": "i2p-rotating-shelf-step-validation/1.0",
            "revision_sha256": digest, "profile_id": model["profile_id"], "units": "mm",
            "runtime": {"cadquery": cq.__version__, "ocp": OCP.__version__},
            "part_count": len(parts), "poses": poses, "production_release": "NONE"}


if __name__ == "__main__":
    try:
        request_path = Path.cwd() / "inputs" / "request.json"
        require(len(sys.argv) == 2 and Path(sys.argv[1]) == request_path
                and request_path.resolve(strict=True) == request_path and request_path.is_file()
                and request_path.stat().st_size <= 16 * 1024 * 1024, "expected job inputs/request.json")
        result = validate(json.loads(request_path.read_bytes()))
    except Exception as error:
        result = {"ok": False, "error": str(error)[:500]}
    print(json.dumps(result, sort_keys=True, separators=(",", ":"), allow_nan=False))
    sys.exit(0 if result["ok"] else 1)
