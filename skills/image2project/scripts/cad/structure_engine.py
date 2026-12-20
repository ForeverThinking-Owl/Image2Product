"""Fixed CadQuery worker for local structure candidates. All lengths are mm."""
import math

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
    elif kind == "bezier":
        points = [cq.Vector(u*w, v*d, 0) for u, v in profile["path"]]
        edges = [cq.Edge.makeBezier(points[i:i+4]) for i in range(0, len(points)-1, 3)]
        wire = cq.Wire.assembleEdges(edges)
        check(wire.IsClosed() and wire.isValid(), "Invalid Bezier wire")
        body = cq.Solid.extrudeLinear(wire, [], (0, 0, h))
    elif kind == "polygon":
        points = [tuple(p) for p in profile["points_mm"]]
        body = cq.Workplane("XY").polyline(points).close().extrude(h).val()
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


def rotated(shape, angles):
    z, x = angles
    if z:
        shape = shape.rotate((0,0,0),(0,0,1),z)
    if x:
        shape = shape.rotate((0,0,0),(1,0,0),x)
    return shape


def export(cq, model, solids, owners=None, deflection=0.00005, face_selector=plane_faces, measurements=None):
    members = model["members"]
    assembly = cq.Assembly(name="structure_assembly")
    scene = cq.Assembly(name="structure_assembly")
    exploded = []
    rows = []
    for part in members:
        key = part["id"]
        solid = solids[key]
        if "color" in part:
            tint = [v/255 for v in bytes.fromhex(part["color"][1:])]
            color = cq.Color(*tint, 1.0, True)
        else:
            color = cq.Color(*model["default_rgb"])
        assembly.add(solid, name=key, color=color)
        scene.add(solid.scale(0.001), name=key, color=color)
        if "explode_mm" in part:
            exploded.append(solid.translate(tuple(part["explode_mm"])))
        rows.append({"id": key, "volume_mm3": solid.Volume(), "area_mm2": solid.Area()})
    interfaces = contacts(solids, model["contacts"], owners, face_selector)
    assembly.export("assembly.step")
    verified = read_step(cq, solids)
    if measurements is not None:
        # Report the re-imported STEP solids after same-box and intersection checks.
        for key, solid in verified.items():
            measurements[key] = dict(bounds_mm=bounds(solid), volume_mm3=solid.Volume())
    for before, after in zip(interfaces, contacts(verified, model["contacts"], owners, face_selector), strict=True):
        check(math.isclose(before["area_mm2"], after["area_mm2"], rel_tol=1e-7, abs_tol=1e-6),
              "STEP contact mismatch")
    scene.export("model.glb", tolerance=deflection, angularTolerance=0.08)
    if exploded:
        drawing = rotated(cq.Compound.makeCompound(exploded), model["rotation_deg"])
        projected = drawing.BoundingBox()
        options = dict(model["projection"], projectionDir=(0,0,1), showAxes=False, showHidden=False)
        options["strokeWidth"] = 2*max(projected.xlen/options["width"], projected.ylen/options["height"])
        cq.exporters.export(drawing, "exploded.svg", opt=options)
    return {"ok": True, "cadquery_version": cq.__version__, "step_solids": len(verified),
            "members": rows, "contacts": interfaces}
