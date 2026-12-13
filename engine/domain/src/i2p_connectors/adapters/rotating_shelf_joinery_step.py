"""Isolated 90-degree drilled-panel assembly and independent STEP readback."""
import importlib.util
import json
import math
from pathlib import Path
import re
import sys

import cadquery as cq
from OCP.BRepAdaptor import BRepAdaptor_Surface

STEP = Path("engineering/joinery-panels.step")
HOLES = Path("engineering/joinery-holes.json")


def installed(name):
    """Only fixed, installed geometry workers may run, never a job snapshot."""
    spec = importlib.util.spec_from_file_location(name, Path(__file__).resolve().with_name(name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


machined = installed("machined_step")
check = installed("rotating_shelf_validation")
require = check.require


def read(path, limit):
    require(path.resolve(strict=True) == Path.cwd() / path and path.is_file()
            and path.stat().st_size <= limit, "expected a bounded local file")
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    require(len(data) <= limit, "oversized joinery input")
    return json.loads(data)


def inventory(model, packet):
    n = model["nominal_inputs"]["opening_count"]
    require(type(n) is int and 1 <= n <= 8, "invalid opening count")
    ids = {f"{wing}-0{num}" for wing in "LR" for num in (1, 2)}
    ids.update(f"{wing}-{kind}{level}" for wing in "LR" for kind in "AE" for level in range(n + 1))
    boards = {p["id"]: p for p in model["parts"] if p["kind"] == "PANEL"}
    require(boards.keys() == ids and all(p["rigid_group"] == k[0] for k, p in boards.items())
            and len(model["parts"]) == len(boards) + 3, "invalid shelf board inventory")
    holes = packet["holes"]
    require(set(packet) == {"holes"} and isinstance(holes, list) and len(holes) == 24 * (n + 1),
            "invalid blind hole inventory")
    features = {k: [] for k in boards}
    seen, pairs = set(), {}
    for row in holes:
        name = row["part_id"]
        hole_id = row["id"]
        require(name in boards and isinstance(hole_id, str) and hole_id not in seen
                and row["role"] == ("FACE" if name[2] == "0" else "EDGE")
                and isinstance(row["connector_id"], str) and row["connector_id"],
                "invalid panel hole identity")
        seen.add(hole_id)
        pairs.setdefault(row["connector_id"], []).append(row)
        entry, direction = row["entry_uvz_mm"], row["direction_uvz"]
        require(all(isinstance(v, list) and len(v) == 3 for v in (entry, direction))
                and all(type(x) in (float, int) and math.isfinite(x) and abs(x) <= 200000
                        for x in [*entry, *direction, row["diameter_mm"], row["depth_mm"]])
                and direction[2] == 0 and set(map(abs, direction[:2])) == {0, 1},
                "invalid blind hole vector or size")
        if name[0] == "R":
            entry = [entry[1], entry[0], entry[2]]
            direction = [direction[1], direction[0], 0]
        feature = machined.cylinder(entry, direction, row["diameter_mm"], row["depth_mm"])
        features[name].append(feature)
    for pair in pairs.values():
        require(len(pair) == 2, "connector needs two blind holes")
        a, b = pair
        require(a["role"] != b["role"] and a["part_id"][0] == b["part_id"][0]
                and a["entry_uvz_mm"] == b["entry_uvz_mm"] and a["diameter_mm"] == b["diameter_mm"]
                and a["direction_uvz"] == [-d for d in b["direction_uvz"]], "unpaired blind holes")
    counts = {"01": 4 * (n + 1), "02": 2 * (n + 1), "A": 2, "E": 4}
    require(all(len(group) == counts[k[2:] if k[2] == "0" else k[2]] for k, group in features.items()),
            "unexpected bore count per board")
    return boards, features


def build(model, boards, features):
    require(STEP.parent.resolve(strict=True) == Path.cwd() / STEP.parent
            and not STEP.is_symlink() and not STEP.exists(), "unsafe or existing joinery STEP")
    engine = installed("rotating_shelf_engine")
    solids = engine.reference_parts(cq, {**model, "parts": list(boards.values())})
    assembly = cq.Assembly(name="joinery_panels_90")
    for name, solid in solids.items():
        bored = solid.cut(*(h["shape"] for h in features[name]))
        assembly.add(machined.solid(bored), name=name)
    assembly.export(str(STEP))


def verify_panel(solid, part, edges, features):
    """Each side bore needs one full cylindrical wall and one inward-facing floor.

    The top and bottom retain every original arc, line and pivot bore.
    """
    machined.solid(solid)
    z = part["base_z_mm"]
    ends = [z, z + part["extrude_z_mm"]]
    walls, floors = [], []
    planes = cylinders = 0
    for face in solid.Faces():
        if face.geomType() == "CYLINDER":
            axis = BRepAdaptor_Surface(face.wrapped).Cylinder().Axis().Direction()
            if math.hypot(axis.X(), axis.Y()) <= 1e-9:
                cylinders += 1
            else:
                walls.append(face)
            continue
        require(face.geomType() == "PLANE", "unexpected drilled panel surface")
        normal = face.normalAt()
        if abs(normal.z) <= 1e-9:
            boundary = face.Edges()
            if len(boundary) == 1 and boundary[0].geomType() == "CIRCLE":
                floors.append((face, normal.toTuple(), face.Center().toTuple()))
            else:
                planes += 1
            continue
        levels = [v for v in ends if abs(face.Center().z - v) <= check.EPS_MM]
        require(math.hypot(normal.x, normal.y) <= 1e-9 and len(levels) == 1, "board height mismatch")
        ends.remove(levels[0])
        remaining = list(edges)
        for edge in face.Edges():
            matches = [e for e in remaining if check.matches(edge, e)]
            require(len(matches) == 1, "unexpected board profile, pivot bore or breakout")
            remaining.remove(matches[0])
        require(not remaining, "missing board profile")
    require(not ends and planes + cylinders == len(edges) and cylinders == sum(e[0] > 0 for e in edges)
            and len(floors) == len(walls) == len(features), "unexpected drilled panel topology")
    for h in features:
        matches = [i for i, wall in enumerate(walls) if machined.check_wall(wall, h)]
        require(len(matches) == 1, "blind hole diameter, position or depth mismatch")
        wall = walls.pop(matches[0])
        base = machined.add(h["entry"], h["direction"], h["depth"])
        normal = tuple(-d for d in h["direction"])
        found = [i for i, (f, n, c) in enumerate(floors)
                 if machined.vector(normal, n) and machined.vector(base, c)
                 and math.isclose(f.Area(), math.pi * h["radius"]**2, rel_tol=check.VOLUME_REL)]
        require(len(found) == 1, "missing or reversed blind hole floor")
        floor_edge = floors.pop(found[0])[0].Edges()[0]
        circles = [e for e in wall.Edges() if e.geomType() == "CIRCLE" and e.IsClosed()]
        require(len(circles) == 2 and any(e.isSame(floor_edge) for e in circles)
                and any(machined.vector(e.arcCenter().toTuple(), h["entry"]) for e in circles),
                "missing bore mouth or disconnected floor")


def validate(model, boards, features):
    remaining = [(s, s.Center(), s.Volume()) for s in check.read_solids(STEP, len(boards))]
    with STEP.open("rb") as stream:
        data = stream.read(check.MAX_BYTES + 1)
    require(len(data) <= check.MAX_BYTES, "oversized joinery STEP")
    labels = re.findall(rb"\bNEXT_ASSEMBLY_USAGE_OCCURRENCE\s*\(\s*'[^']*'\s*,\s*'([^']*)'", data)
    products = re.findall(rb"\bPRODUCT\s*\(\s*'([^']*)'\s*,\s*'([^']*)'", data)
    names = [k.encode("ascii") for k in boards]
    require(labels == names and products == [(n, n) for n in [b"joinery_panels_90", *names]],
            "panel STEP labels differ from inventory")
    for name, part in boards.items():
        area, center, edges = check.section(model, part, 90)
        height = part["extrude_z_mm"]
        blank = area * height
        centroid = (center.real, center.imag, part["base_z_mm"] + height / 2)
        holes = features[name]
        removed = math.fsum(h["volume"] for h in holes)
        target = blank - removed
        require(target > 0, "nonpositive board volume")
        moments = [machined.add(h["entry"], h["direction"], h["depth"] / 2) for h in holes]
        expected = tuple((c * blank - math.fsum(q[k] * h["volume"] for q, h in zip(moments, holes)))
                         / target for k, c in enumerate(centroid))
        tol = min(check.VOLUME_REL * blank, 0.001 * min(h["volume"] for h in holes))
        matches = [i for i, (_, p, v) in enumerate(remaining)
                   if abs(v - target) <= tol and machined.vector(p.toTuple(), expected)]
        require(len(matches) == 1, "joinery STEP removed volume or centre mismatch " + name)
        verify_panel(remaining.pop(matches[0])[0], part, edges, holes)


def main(args):
    path = Path.cwd() / "inputs/request.json"
    require(len(args) == 2 and Path(args[0]) == path and args[1] in ("--build", "--validate"),
            "invalid joinery worker arguments")
    request = read(path, 16 * 1024 * 1024)
    model = request["product_ir"]["nominal_geometry"]
    require(re.fullmatch(r"[a-f0-9]{64}", request["revision_sha256"]) and request["job_id"] == Path.cwd().name
            and model["profile_id"] == "rotating_corner_shelf"
            and model["schema_version"] == "i2p-rotating-corner-shelf/1.0", "invalid shelf request")
    boards, features = inventory(model, read(HOLES, 1024 * 1024))
    operation = build if args[1] == "--build" else validate
    operation(model, boards, features)
    return {"ok": True, "panels": len(boards), "holes": sum(map(len, features.values())),
            "units": "mm", "production_release": "NONE"}


if __name__ == "__main__":
    try:
        print(json.dumps(main(sys.argv[1:]), separators=(",", ":"), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:500]}))
        sys.exit(2)
