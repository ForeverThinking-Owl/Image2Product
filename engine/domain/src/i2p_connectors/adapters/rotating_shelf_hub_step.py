"""Local pivot proposal in mm. One finished arm, steel seat, installed sleeve and four screw cores."""
import importlib.util
import itertools
import json
import math
from pathlib import Path
import re
import sys
from types import SimpleNamespace

import cadquery as cq
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_VERTEX

STEP = Path("engineering/hub-detail.step")
GEOMETRY = Path("engineering/hub-geometry.json")
NAMES = ("L-A0", "STEEL_SEAT", "INSTALLED_SLEEVE", *(f"SCREW_CORE_{i}" for i in range(1, 5)))
FIELDS = """arm_radius arm_length panel shaft_od seat_id sleeve_id sleeve_length body_od body_length
           flange_od flange panel_bore pocket_od pocket_depth pcd screw_od screw_length core_od head_od
           clearance_od countersink_od pilot_od pilot_depth washer_id washer_od countersink_depth
           head_recess head_depth""".split()


def installed(name):
    """Import only fixed installed workers, never a job's archived copy."""
    spec = importlib.util.spec_from_file_location(name, Path(__file__).resolve().with_name(name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


check = installed("rotating_shelf_validation")
require = check.require


def read(path, limit):
    require(path.resolve(strict=True) == Path.cwd() / path and path.is_file()
            and path.stat().st_size <= limit, "expected bounded local hub input")
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    require(len(data) <= limit, "oversized hub input")
    return json.loads(data)


def inventory(model, packet):
    """The adapter has already compared the packet with the registered proposal."""
    require(set(packet) == {"fastener_centers_mm", *(k + "_mm" for k in FIELDS)}, "unknown hub dimensions")
    g = SimpleNamespace(**{k: packet[k + "_mm"] for k in FIELDS})
    require(all(type(q) in (int, float) and math.isfinite(q) and 0 <= q <= 100000
                for q in vars(g).values()), "invalid hub dimension")
    p = model["nominal_inputs"]
    require(g.arm_radius == p["wing_depth_mm"] / 2 and g.arm_length == p["pivot_to_divider_mm"]
            and g.panel == p["panel_mm"] and g.shaft_od == p["shaft_diameter_mm"],
            "hub proposal differs from reviewed arm")
    centers = packet["fastener_centers_mm"]
    r = g.pcd / 2
    require(isinstance(centers, list) and len(centers) == 4 and r > 0
            and all(isinstance(c, list) and len(c) == 2 and all(type(x) in (float, int) for x in c)
                    for c in centers) and set(map(tuple, centers)) == {(r, 0), (-r, 0), (0, r), (0, -r)},
            "expected four cardinal fasteners")
    require(g.flange == g.pocket_depth and 0 < g.countersink_depth < g.flange < g.body_length <= g.panel
            and 0 < g.sleeve_length <= g.body_length and 0 < g.sleeve_id < g.seat_id < g.body_od
            and g.body_od < g.panel_bore < g.flange_od < g.pocket_od < 2 * g.arm_radius
            and 0 < g.head_depth and g.head_recess + g.head_depth < g.flange
            and g.flange < g.head_recess + g.screw_length <= g.flange + g.pilot_depth < g.panel
            and 0 < g.core_od <= g.pilot_od < g.screw_od < g.clearance_od < g.head_od <= g.countersink_od,
            "inconsistent hub detail")
    g.centers = centers
    return g


def tube(diameter, bottom, top, center=(0, 0), top_diameter=None):
    origin = (*center, bottom)
    if top_diameter is None:
        return cq.Solid.makeCylinder(diameter / 2, top - bottom, origin)
    return cq.Solid.makeCone(diameter / 2, top_diameter / 2, top - bottom, origin)


def build(model, g):
    require(STEP.parent.resolve(strict=True) == Path.cwd() / STEP.parent
            and not STEP.is_symlink() and not STEP.exists(), "unsafe or existing hub STEP")
    outline = {**model["footprints_mm"]["arm"], "through_holes": []}
    arm = installed("rotating_shelf_engine").panel(cq, outline, g.panel)
    arm = arm.cut(tube(g.panel_bore, -1, g.panel + 1), tube(g.pocket_od, -1, g.pocket_depth))
    seat = tube(g.flange_od, 0, g.flange).fuse(tube(g.body_od, g.flange, g.body_length))
    seat = seat.cut(tube(g.seat_id, -1, g.body_length + 1))
    sleeve = tube(g.seat_id, 0, g.sleeve_length).cut(tube(g.sleeve_id, -1, g.sleeve_length + 1))
    screws = []
    for c in g.centers:
        arm = arm.cut(tube(g.pilot_od, 0, g.pocket_depth + g.pilot_depth, c))
        sink = tube(g.countersink_od, 0, g.countersink_depth, c, g.clearance_od)
        seat = seat.cut(sink.fuse(tube(g.clearance_od, g.countersink_depth, g.flange + 1, c)))
        # Carry nominal shank diameter through the metal, then model only the
        # core in the board. Thread engagement and driver recess are omitted.
        shoulder = g.head_recess + g.head_depth
        head = tube(g.head_od, g.head_recess, shoulder, c, g.screw_od)
        shank = tube(g.screw_od, shoulder, g.flange, c)
        core = tube(g.core_od, g.flange, g.head_recess + g.screw_length, c)
        screws.append(head.fuse(shank, core))
    scene = cq.Assembly(name="hub_detail")
    colors = ((0.70, 0.42, 0.22), (0.32, 0.44, 0.52), (0.86, 0.61, 0.28), (0.68, 0.72, 0.77))
    for i, (name, part) in enumerate(zip(NAMES, [arm, seat, sleeve, *screws], strict=True)):
        part = part.clean()
        require(part.isValid() and len(part.Solids()) == 1, "invalid hub solid " + name)
        scene.add(part.Solids()[0], name=name, color=cq.Color(*colors[min(i, 3)]))
    scene.export(str(STEP))


def sections(g):
    """Signed frusta, including cylinders, plus the arm's untouched outer profile.

    A wall is (centre, lower z, upper z, lower diameter, upper diameter, sign).
    A plane is (z, outward normal sign, number of edges).
    """
    axis = (0, 0)
    h, f, z = g.panel, g.flange, g.pocket_depth + g.pilot_depth
    arm = [(axis, 0, f, g.pocket_od, g.pocket_od, -1), (axis, f, h, g.panel_bore, g.panel_bore, -1)]
    seat = [(axis, 0, f, g.flange_od, g.flange_od, 1), (axis, f, g.body_length, g.body_od, g.body_od, 1),
            (axis, 0, g.body_length, g.seat_id, g.seat_id, -1)]
    for c in g.centers:
        arm.append((c, f, z, g.pilot_od, g.pilot_od, -1))
        seat.extend([(c, 0, g.countersink_depth, g.countersink_od, g.clearance_od, -1),
                     (c, g.countersink_depth, f, g.clearance_od, g.clearance_od, -1)])
    yield arm, [(0, -1, 5), (h, 1, 5), (f, -1, 6)] + [(z, -1, 1)] * 4
    yield seat, [(0, -1, 6), (f, 1, 6), (g.body_length, 1, 2)]
    yield [(axis, 0, g.sleeve_length, g.seat_id, g.seat_id, 1),
           (axis, 0, g.sleeve_length, g.sleeve_id, g.sleeve_id, -1)], [(0, -1, 2), (g.sleeve_length, 1, 2)]
    a, b, end = g.head_recess, g.head_recess + g.head_depth, g.head_recess + g.screw_length
    for c in g.centers:
        yield [(c, a, b, g.head_od, g.screw_od, 1), (c, b, f, g.screw_od, g.screw_od, 1),
               (c, f, end, g.core_od, g.core_od, 1)], [(a, -1, 1), (f, 1, 2), (end, 1, 1)]


def inspect_solid(solid, walls, planes, outline):
    shells = solid.Shells()
    require(solid.isValid() and len(shells) == 1 and BRep_Tool.IsClosed_s(shells[0].wrapped)
            and all(BRep_Tool.MaxTolerance_s(solid.wrapped, k) <= check.EPS_MM
                    for k in (TopAbs_FACE, TopAbs_EDGE, TopAbs_VERTEX)), "invalid hub solid")
    eps = check.EPS_MM
    sides = nose = 0
    for face in solid.Faces():
        edges = face.Edges()
        kind = face.geomType()
        if kind == "PLANE":
            n = face.normalAt()
            if abs(n.z) <= 1e-9:
                sides += 1
                continue
            z = face.Center().z
            plane = next((p for p in planes if abs(p[0] - z) <= eps and abs(p[1] - n.z) <= 1e-9
                          and p[2] == len(edges)), None)
            require(plane, "incorrect hub face, shoulder or pilot floor")
            planes.remove(plane)
            if outline and len(edges) == 5:
                require(all(sum(check.matches(e, spec) for e in edges) == 1 for spec in outline),
                        "unexpected arm contour")
            continue
        require(kind in ("CYLINDER", "CONE"), "unexpected hub wall")
        surface = BRepAdaptor_Surface(face.wrapped)
        axis = (surface.Cylinder() if kind == "CYLINDER" else surface.Cone()).Axis().Direction()
        require(math.hypot(axis.X(), axis.Y()) <= 1e-9, "tilted hub wall")
        circles = sorted((e for e in edges if e.geomType() == "CIRCLE"), key=lambda e: e.arcCenter().z)
        require(len(circles) == 2, "missing wall ends")
        if outline and all(check.matches(e, outline[2]) for e in circles):
            nose += 1
            continue
        require(all(e.IsClosed() for e in circles), "open hub wall")
        low, high = circles
        a, b = low.arcCenter(), high.arcCenter()
        matches = [w for w in walls
                   if (w[3] == w[4]) == (kind == "CYLINDER")
                   and math.dist(a.toTuple(), (*w[0], w[1])) <= eps and math.dist(b.toTuple(), (*w[0], w[2])) <= eps
                   and abs(2 * low.radius() - w[3]) <= eps and abs(2 * high.radius() - w[4]) <= eps]
        require(len(matches) == 1, "hub wall diameter, position or depth mismatch")
        walls.remove(matches[0])
    require(not walls and not planes and (sides, nose) == ((3, 1) if outline else (0, 0)),
            "incomplete hub detail")


def validate(model, g):
    remaining = [(s, check.xy(s.Center()), s.Volume()) for s in check.read_solids(STEP, len(NAMES))]
    with STEP.open("rb") as stream:
        data = stream.read(check.MAX_BYTES + 1)
    names = [n.encode("ascii") for n in NAMES]
    labels = re.findall(rb"\bNEXT_ASSEMBLY_USAGE_OCCURRENCE\s*\(\s*'[^']*'\s*,\s*'([^']*)'", data)
    products = re.findall(rb"\bPRODUCT\s*\(\s*'([^']*)'\s*,\s*'([^']*)'", data)
    require(len(data) <= check.MAX_BYTES and labels == names
            and products == [(n, n) for n in [b"hub_detail", *names]], "unexpected hub STEP labels")
    arm = next(p for p in model["parts"] if p["id"] == "L-A0")
    outline = check.section(model, arm, 90)[2][:-1]  # discard only the reviewed pivot circle
    items = {}
    for name, (walls, planes) in zip(NAMES, sections(g), strict=True):
        volume = math.fsum(sign * math.pi * (b - a) * (d*d + d*e + e*e) / 12
                           for _, a, b, d, e, sign in walls)
        board = name == "L-A0"
        if board:
            # PCD and central counterbore have zero net first moment in XY.
            r, length = g.arm_radius, g.arm_length
            volume += g.panel * (2*r*length + math.pi*r*r/2)
            center = g.panel * (r*length**2 - 2*r**3/3) / volume
        else:
            center = complex(*walls[0][0])
        found = [i for i, (_, c, v) in enumerate(remaining) if abs(c - center) <= check.EPS_MM
                 and v > 0 and math.isclose(v, volume, rel_tol=check.VOLUME_REL)]
        require(len(found) == 1, "hub STEP volume or position mismatch " + name)
        solid, _, _ = remaining.pop(found[0])
        inspect_solid(solid, walls, planes, outline if board else None)
        items[name] = solid
    for a, b in itertools.combinations(items.values(), 2):
        common = BRepAlgoAPI_Common(a.wrapped, b.wrapped)
        require(common.IsDone() and not common.Shape().IsNull(), "hub intersection failed")
        require(sum(abs(s.Volume()) for s in cq.Shape.cast(common.Shape()).Solids()) <= check.OVERLAP_MM3,
                "hub solid interference")
    seat = items.pop("STEEL_SEAT")
    require(all(seat.distance(part) <= check.EPS_MM for part in items.values()), "missing seat contact")


def main(args):
    path = Path.cwd() / "inputs/request.json"
    require(len(args) == 2 and Path(args[0]) == path and args[1] in ("--build", "--validate"),
            "invalid hub worker arguments")
    request = read(path, 16 * 1024 * 1024)
    model = request["product_ir"]["nominal_geometry"]
    require(re.fullmatch(r"[a-f0-9]{64}", request["revision_sha256"]) and request["job_id"] == Path.cwd().name
            and model["profile_id"] == "rotating_corner_shelf"
            and model["schema_version"] == "i2p-rotating-corner-shelf/1.0", "invalid shelf request")
    g = inventory(model, read(GEOMETRY, 16384))
    operation = build if args[1] == "--build" else validate
    operation(model, g)
    return {"ok": True, "units": "mm", "solids": len(NAMES), "production_release": "NONE"}


if __name__ == "__main__":
    try:
        print(json.dumps(main(sys.argv[1:]), separators=(",", ":"), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:500]}))
        sys.exit(2)
