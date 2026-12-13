"""Nominal panel drawings at the reviewed 90-degree shelf pose. No toolpaths."""
import math
import re

from i2p_math.contracts import require
from i2p_math.precision import format_number


def _local(path, origin, mirror=False):
    """Translate a closed footprint. Reflection reverses every arc sweep."""
    def point(p):
        x, y = reversed(p) if mirror else p
        return [x - origin[0], y - origin[1]]

    segments = []
    for segment in path["segments"]:
        kind = segment["kind"]
        require(kind in ("LINE", "ARC_CCW"), "unsupported shelf edge")
        edge = {"kind": kind, "to": point(segment["to"])}
        if kind == "ARC_CCW":
            edge.update(kind="ARC_CW" if mirror else kind, center=point(segment["center"]),
                        radius=segment["radius"])
        segments.append(edge)
    require(segments[-1]["to"] == point(path["start"]), "open shelf profile")
    return {"start": point(path["start"]), "segments": segments}


def panel_info(model, part):
    """Flat drawing frame, in mm. Origin is expressed in the named basis."""
    name, group = part["footprint"], part["rigid_group"]
    require(part["kind"] == "PANEL" and group in ("L", "R") and name in ("arm", "sector", "divider", "back"),
            "invalid shelf panel")
    path = model["footprints_mm"][name]
    thickness = part["panel_mm"]
    center = diameter = section = None
    if name in ("arm", "sector"):
        # The semicircle reaches its minimum U between endpoints.
        mirror = group == "R"
        basis = "X,Y"
        if name == "arm":
            nose, = (s for s in path["segments"] if s["kind"] == "ARC_CCW")
            radius = nose["radius"]
            origin = [-radius, -radius]
            hole, = path["through_holes"]
            require(hole["center"] == [0, 0], "unexpected shelf pivot")
            center, diameter = [radius, radius], hole["diameter"]
        else:
            origin = list(path["start"])
            if mirror:
                origin.reverse()
        outline = _local(path, origin, mirror)
        points = [s["to"] for s in outline["segments"]]
        width, height = (max(p[i] for p in points) for i in (0, 1))
    else:
        # The primary pattern lies on the broad face. The back's long
        # corner round belongs to a separate UV end section.
        along = 1 if name == "divider" else 0
        basis = "V,Z" if along else "U,Z"
        origin = [path["start"][along], part["base_z_mm"]]
        width = max(s["to"][along] for s in path["segments"]) - origin[0]
        height = part["extrude_z_mm"]
        corners = [[width, 0], [width, height], [0, height], [0, 0]]
        outline = {"start": [0, 0], "segments": [{"kind": "LINE", "to": p} for p in corners]}
        if name == "back":
            section = _local(path, path["start"])
    return {"width_mm": width, "height_mm": height, "thickness_mm": thickness,
            "basis": basis, "origin_mm": origin, "outline": outline, "section": section,
            "bore_center_mm": center, "bore_diameter_mm": diameter, "blank_only": section is not None}


def _panels(model):
    require(model["schema_version"] == "i2p-rotating-corner-shelf/1.0"
            and model["profile_id"] == "rotating_corner_shelf"
            and model["pose_convention"]["reference_deg"] == 90, "invalid drawing profile")
    panels = {}
    for part in model["parts"]:
        if part["kind"] == "CYLINDER_PLACEHOLDER":
            continue
        ident = part["id"]
        path = f"engineering/panels/{ident}.dxf"
        require(part["kind"] == "PANEL" and re.fullmatch(r"[LR]-(?:0[12]|[AE][0-8])", ident)
                and ident[0] == part["rigid_group"] and path not in panels, "invalid drawing ID")
        panels[path] = part
    require(len(panels) == model["derived"]["panels"] > 0, "incomplete panel set")
    return panels


def _bulge(p, edge):
    """The signed tangent of a quarter sweep belongs to its starting vertex."""
    if edge["kind"] == "LINE":
        return 0
    cx, cy = edge["center"]
    q = edge["to"]
    u, v = p[0] - cx, p[1] - cy
    x, y = q[0] - cx, q[1] - cy
    sweep = math.atan2(abs(u*y - v*x), u*x + v*y)
    require(sweep > 0, "empty shelf arc")
    b = 1 if sweep == math.pi else math.tan(sweep/4)
    return -b if edge["kind"] == "ARC_CW" else b


def _tables():
    """Named layers and model/paper space owners for the ASCII R2000 subset."""
    layers = ("0", "OUTLINE", "BORE_THRU", "SECTION", "NOTES")
    tables = [
        ("LTYPE", "Linetype", [("Continuous", [3, "Solid line", 72, 65, 73, 0, 40, 0.0])]),
        ("LAYER", "Layer", [(name, [62, color, 6, "Continuous"])
                            for name, color in zip(layers, (7, 7, 1, 5, 3))]),
        ("STYLE", "TextStyle", [("Standard", [40, 0.0, 41, 1.0, 50, 0.0, 71, 0, 42, 3.0, 3, "txt", 4, ""])]),
        ("BLOCK_RECORD", "Block", [("*Model_Space", []), ("*Paper_Space", [])]),
    ]
    tags = [0, "SECTION", 2, "TABLES"]
    for index, (kind, cls, entries) in enumerate(tables, 1):
        tags.extend([0, "TABLE", 2, kind, 5, index, 330, 0, 100, "AcDbSymbolTable", 70, len(entries)])
        for i, (name, props) in enumerate(entries):
            tags.extend([0, kind, 5, 10*index + i, 330, index, 100, "AcDbSymbolTableRecord",
                         100, "AcDb" + cls + "TableRecord", 2, name])
            if kind != "BLOCK_RECORD":
                tags.extend([70, 0])
            tags.extend(props)
        tags.extend([0, "ENDTAB"])
    tags.extend([0, "ENDSEC", 0, "SECTION", 2, "BLOCKS"])
    for i, name in enumerate(("*Model_Space", "*Paper_Space")):
        owner = [330, 40+i, 100, "AcDbEntity", 8, "0"]
        tags.extend([0, "BLOCK", 5, 50+2*i, *owner, 100, "AcDbBlockBegin", 2, name, 70, 0,
                     10, 0, 20, 0, 30, 0, 3, name, 1, "",
                     0, "ENDBLK", 5, 51+2*i, *owner, 100, "AcDbBlockEnd"])
    return tags + [0, "ENDSEC"]


def _drawing(ident, info):
    tags = [0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1015", 9, "$HANDSEED", 5, "100",
            9, "$INSUNITS", 70, 4, 9, "$MEASUREMENT", 70, 1, 0, "ENDSEC",
            *_tables(), 0, "SECTION", 2, "ENTITIES"]
    handle = 60

    def entity(kind, layer, cls, fields):
        nonlocal handle
        tags.extend([0, kind, 5, handle, 330, 40, 100, "AcDbEntity", 8, layer, 100, cls, *fields])
        handle += 1

    def profile(path, layer, dy=0):
        points = [90, len(path["segments"]), 70, 1]
        p = path["start"]
        for edge in path["segments"]:
            points.extend([10, p[0], 20, p[1] + dy, 42, _bulge(p, edge)])
            p = edge["to"]
        entity("LWPOLYLINE", layer, "AcDbPolyline", points)

    def note(y, label):
        entity("TEXT", "NOTES", "AcDbText", [10, 0, 20, y, 30, 0, 40, 3, 1, label, 100, "AcDbText"])

    profile(info["outline"], "OUTLINE")
    if info["bore_center_mm"] is not None:
        x, y = info["bore_center_mm"]
        entity("CIRCLE", "BORE_THRU", "AcDbCircle", [10, x, 20, y, 30, 0, 40, info["bore_diameter_mm"]/2])
    if info["section"]:
        profile(info["section"], "SECTION", info["height_mm"] + 12)
        note(info["height_mm"] + 5, "UV END SECTION ONLY / OUTLINE SHOWS BLANK")
    note(-7, f'{ident} / {info["basis"]} / T {format_number(info["thickness_mm"])} mm / NOMINAL DRAFT')
    tags.extend([0, "ENDSEC", 0, "EOF"])
    return ("\r\n".join(map(str, tags)) + "\r\n").encode("ascii")


def drawings(model):
    return {name: _drawing(part["id"], panel_info(model, part)) for name, part in _panels(model).items()}


def _entities(raw):
    """Read only our exact, regenerated R2000 subset. No general DXF intake."""
    lines = raw.decode("ascii").splitlines()
    pairs = list(zip(map(int, lines[::2]), lines[1::2]))
    require(pairs[pairs.index((9, "$INSUNITS")) + 1] == (70, "4"), "non-mm shelf drawing")
    entities = {}
    for code, value in pairs[pairs.index((2, "ENTITIES")) + 1:]:
        if code == 0:
            if value == "ENDSEC":
                break
            kind = value
            fields = {}
        elif code == 8 and value != "NOTES":
            require(value not in entities, "duplicate shelf profile")
            entities[value] = (kind, fields)
        else:
            fields.setdefault(code, []).append(value)
    return entities


def _check_profile(entity, path, dy=0):
    kind, fields = entity
    count = len(path["segments"])
    require(kind == "LWPOLYLINE" and fields[70] == ["1"] and fields[90] == [str(count)]
            and all(len(fields[k]) == count for k in (10, 20, 42)), "unclosed shelf drawing")
    points = [(float(x), float(y)) for x, y in zip(fields[10], fields[20])]
    require(points[0] == (path["start"][0], path["start"][1] + dy), "drawing start mismatch")
    arcs = 0
    for i, edge in enumerate(path["segments"]):
        p, q = points[i], points[(i+1) % count]
        require(p != q and q == (edge["to"][0], edge["to"][1] + dy), "drawing edge mismatch")
        b = float(fields[42][i])
        if edge["kind"] == "LINE":
            require(b == 0, "curved straight edge")
            continue
        # Recover center and radius from the DXF chord and signed bulge,
        # independently of the exporter's angular construction.
        require(0 < abs(b) <= 1 and (b < 0) == (edge["kind"] == "ARC_CW"), "arc handedness mismatch")
        factor = (1-b*b)/(4*b)
        center = ((p[0]+q[0])/2 - (q[1]-p[1])*factor, (p[1]+q[1])/2 + (q[0]-p[0])*factor)
        target = (edge["center"][0], edge["center"][1]+dy)
        require(math.dist(center, target) <= 1e-7 and abs(math.dist(center, p) - edge["radius"]) <= 1e-7,
                "shelf arc geometry mismatch")
        arcs += 1
    return arcs


def verify_drawings(model, files):
    """Check the complete ID set, canonical bytes and reconstructed features."""
    panels = _panels(model)
    require(isinstance(files, dict) and files.keys() == panels.keys(), "shelf drawing inventory mismatch")
    bores, arcs, blanks = 0, 0, []
    for name, part in panels.items():
        info, raw = panel_info(model, part), files[name]
        require(isinstance(raw, bytes) and raw == _drawing(part["id"], info), "shelf DXF changed: " + name)
        entities = _entities(raw)
        arcs += _check_profile(entities.pop("OUTLINE"), info["outline"])
        if info["section"]:
            arcs += _check_profile(entities.pop("SECTION"), info["section"], info["height_mm"] + 12)
            blanks.append(part["id"])
        if info["bore_center_mm"] is not None:
            kind, fields = entities.pop("BORE_THRU")
            require(kind == "CIRCLE" and [float(fields[i][0]) for i in (10, 20)] == info["bore_center_mm"]
                    and float(fields[40][0])*2 == info["bore_diameter_mm"], "shelf through bore mismatch")
            bores += 1
        require(not entities, "unexpected shelf drawing geometry")
    return {"status": "PASS", "units": "mm", "format": "DXF_R2000", "panels": len(panels),
            "through_bores": bores, "arcs": arcs, "blank_only": blanks, "production_release": "NONE"}
