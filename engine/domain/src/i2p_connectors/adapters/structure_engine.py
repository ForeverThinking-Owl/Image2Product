"""Fixed CadQuery worker for local structure candidates. All lengths are mm."""
import json
import math
import sys
from pathlib import Path

AXES = "xyz"


def check(ok, message):
    if not ok:
        raise ValueError(message)


def xyz(values):
    return tuple(values[k] for k in AXES)


def bounds(solid):
    box = solid.BoundingBox()
    return (box.xmin, box.ymin, box.zmin, box.xmax, box.ymax, box.zmax)


def same_box(actual, expected):
    return all(abs(a-b) <= 1e-5 for a, b in zip(actual, expected))


def build(cq, part):
    x, y, z = xyz(part["origin_mm"])
    w, d, h = xyz(part["size_mm"])
    profile = part["profile"]
    kind = profile["type"]
    if kind == "cylinder":
        body = cq.Solid.makeCylinder(w/2, h, (w/2, d/2, 0))
    elif kind == "taper":
        body = cq.Solid.makeCone(w/2, w/2*profile["top_ratio"], h, (w/2, d/2, 0))
    elif kind == "pad":
        body = cq.Workplane("XY").box(w, d, h, centered=False).edges().fillet(profile["radius_mm"]).val()
    elif kind == "bezier":
        points = [cq.Vector(u*w, v*d, 0) for u, v in profile["path"]]
        edges = [cq.Edge.makeBezier(points[i:i+4]) for i in range(0, len(points)-1, 3)]
        wire = cq.Wire.assembleEdges(edges)
        check(wire.IsClosed() and wire.isValid(), "Invalid Bezier wire")
        body = cq.Solid.extrudeLinear(wire, [], (0, 0, h))
    elif kind == "polygon":
        points = [tuple(p) for p in profile["points_mm"]]
        body = cq.Workplane("XY").polyline(points).close().extrude(h).val()
    elif kind == "rounded_rectangle":
        body = cq.Workplane("XY").box(w, d, h, centered=False).edges("|Z").fillet(profile["radius_mm"]).val()
    else:
        check(kind == "box", "Unknown profile")
        body = cq.Solid.makeBox(w, d, h)
    solids = body.Solids()
    check(len(solids) == 1 and solids[0].isValid(), "Invalid profile on " + part["id"])
    solid = solids[0].translate((x, y, z))
    check(solid.Volume() > 0 and same_box(bounds(solid), (x, y, z, x+w, y+d, z+h)),
          "Profile changes the member envelope: " + part["id"])
    return solid


def plane_faces(solid, axis, at):
    for face in solid.Faces():
        if face.geomType() == "PLANE" and abs(face.Center().toTuple()[axis]-at) <= 1e-6:
            if abs(face.normalAt().toTuple()[axis]) > 1-1e-10:
                yield face


def contacts(solids, expected, owners=None, face_selector=plane_faces):
    # Profiles are contained in the noninterfering component envelopes.
    # Only existing box face pairs can carry an area after refinement.
    if owners is None:
        owners = {k: [k] for k in solids}
    result = []
    for row in expected:
        a, b = row["from"], row["to"]
        axis = AXES.index(row["normal_axis"])
        value = row["coordinate_mm"]
        area = math.fsum(f.intersect(g).Area() for i in owners[a] for j in owners[b]
                         for f in face_selector(solids[i], axis, value)
                         for g in face_selector(solids[j], axis, value))
        if area <= 1e-6 and row.get("optional") is True:
            area = 0.0
        else:
            check(1e-6 < area <= row["area_mm2"] * (1+1e-7) + 1e-6, "Lost or invalid contact: " + a + " / " + b)
        result.append({"from": a, "to": b, "normal_axis": row["normal_axis"],
                       "box_area_mm2": row["area_mm2"], "area_mm2": area})
    return result


def read_step(cq, originals, filename="assembly.step"):
    remaining = list(cq.importers.importStep(filename).solids().vals())
    check(len(remaining) == len(originals), "STEP solid count mismatch")
    matched = {}
    for key, reference in originals.items():
        matches = [i for i, other in enumerate(remaining) if same_box(bounds(other), bounds(reference))]
        check(len(matches) == 1, "STEP placement mismatch: " + key)
        solid = remaining.pop(matches[0])
        volume = reference.Volume()
        check(solid.isValid() and all(s.Closed() for s in solid.Shells())
              and math.isclose(volume, solid.Volume(), rel_tol=1e-7, abs_tol=1e-6)
              and math.isclose(volume, reference.intersect(solid).Volume(), rel_tol=1e-7, abs_tol=1e-6),
              "STEP shape mismatch: " + key)
        matched[key] = solid
    return matched


def main():
    import cadquery as cq
    model = json.loads(Path("geometry.json").read_bytes())
    members = model["members"]
    solids = {p["id"]: build(cq, p) for p in members}
    return export(cq, model, solids)


def export(cq, model, solids, owners=None, deflection=0.00005, face_selector=plane_faces):
    members = model["members"]
    assembly = cq.Assembly(name="structure_assembly")
    scene = cq.Assembly(name="structure_assembly")
    exploded = []
    rows = []
    for part in members:
        key = part["id"]
        solid = solids[key]
        tint = {"panel": (.79, .45, .19), "post": (.055, .26, .25),
                "rail": (.13, .33, .37), "block": (.44, .53, .62)}[part["kind"]]
        if "color" in part:
            tint = [v/255 for v in bytes.fromhex(part["color"][1:])]
            color = cq.Color(*tint, 1.0, True)
        else:
            color = cq.Color(*tint)
        assembly.add(solid, name=key, color=color)
        scene.add(solid.scale(0.001), name=key, color=color)
        exploded.append(solid.translate(tuple(part["explode_mm"])))
        rows.append({"id": key, "volume_mm3": solid.Volume(), "area_mm2": solid.Area()})
    interfaces = contacts(solids, model["contacts"], owners, face_selector)
    assembly.export("assembly.step")
    verified = read_step(cq, solids)
    for before, after in zip(interfaces, contacts(verified, model["contacts"], owners, face_selector), strict=True):
        check(math.isclose(before["area_mm2"], after["area_mm2"], rel_tol=1e-7, abs_tol=1e-6),
              "STEP contact mismatch")
    scene.export("model.glb", tolerance=deflection, angularTolerance=0.08)
    # OCCT chooses the projector's in-plane axes from its direction. Rotate only
    # the drawing copy into a fixed XY view so world Z always points upward.
    drawing = cq.Compound.makeCompound(exploded).rotate((0, 0, 0), (0, 0, 1), -30)
    drawing = drawing.rotate((0, 0, 0), (1, 0, 0), -59)
    projected = drawing.BoundingBox()
    options = {"width": 1100, "height": 800, "marginLeft": 130, "marginTop": 85,
               "strokeWidth": max(projected.xlen/550, projected.ylen/400),
               "projectionDir": (0, 0, 1), "showAxes": False, "showHidden": False,
               "strokeColor": (24, 65, 74)}
    cq.exporters.export(drawing, "exploded.svg", opt=options)
    return {"ok": True, "cadquery_version": cq.__version__, "step_solids": len(verified),
            "members": rows, "contacts": interfaces}


if __name__ == "__main__":
    try:
        print(json.dumps(main(), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:400]}))
        sys.exit(2)
