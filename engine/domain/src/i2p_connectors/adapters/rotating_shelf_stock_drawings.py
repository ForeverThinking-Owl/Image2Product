"""Full-size substrate patterns in the nominal shelf drawing frames."""
import math

from i2p_math.contracts import require

from .rotating_shelf_drawings import _check_profile, _drawing, _entities, _panels, panel_info

FOLDER = "engineering/substrates"


def _patterns(model, stock):
    """Use the compensated paths without changing the reviewed, finished panels."""
    require(stock["status"] == "PASS", "substrate drawings require a passing stock study")
    parts = list(_panels(model).values())
    rows = {row["id"]: row for row in stock["panels"]}
    require(len(parts) == len(stock["panels"]) and rows.keys() == {p["id"] for p in parts},
            "substrate panel inventory mismatch")
    substrate = {**model, "footprints_mm": stock["substrate_footprints_mm"]}
    patterns = {}
    for part in parts:
        ident = part["id"]
        row = rows[ident]
        info = panel_info(substrate, part)
        grain = row["grain_on_drawing"]
        require(row["wing"] == part["rigid_group"] and row["footprint"] == part["footprint"]
                and row["thickness_mm"] == info["thickness_mm"] and row["basis"] == info["basis"]
                and grain in ("NONE", *info["basis"].split(",")), "substrate panel frame mismatch")
        label = f"{ident} / SUBSTRATE ONLY / 1:1 / GRAIN {grain}"
        if part["footprint"] == "arm":
            label += " / ORIGINAL NOMINAL BORE"
        patterns[f"{FOLDER}/{ident}.dxf"] = (row, info, label)
    return patterns


def drawings(model, stock):
    return {name: _drawing(label, info) for name, (_, info, label) in _patterns(model, stock).items()}


def _band_length(fields, footprint):
    """Measure the contact run from the signed-bulge polyline, excluding end trim."""
    points = list(zip(map(float, fields[10]), map(float, fields[20])))
    # Reflection preserves vertex order. The arm starts at the unbanded
    # divider seam. The sector arc and divider front are each the second edge.
    edges = {"arm": (1, 2, 3), "sector": (1,), "divider": (1,), "back": ()}
    length = 0
    for i in edges[footprint]:
        chord = math.dist(points[i], points[(i+1) % len(points)])
        b = abs(float(fields[42][i]))
        if b:
            radius = chord * (1 + b*b) / (4*b)
            length += radius * 4 * math.atan(b)
        else:
            length += chord
    return length


def _check_outline(entity, info, row, nominal, band):
    """Cross-check the reconstructed arcs and measured extents against the stock register."""
    outline = info["outline"]
    arcs = _check_profile(entity, outline)
    # Only the minimum along the nose falls between vertices. Both maxima
    # are vertices in the zero-based frame, including on the reflected wing.
    size = [max(map(float, entity[1][axis])) for axis in (10, 20)]
    require(math.dist(size, row["substrate_mm"]) <= 1e-7, "substrate drawing size mismatch")
    require(abs(_band_length(entity[1], row["footprint"]) - row["band_net_mm"]) <= 1e-7,
            "substrate drawing and edge band length disagree")
    arm = row["footprint"] == "arm"
    if arm or row["footprint"] == "sector":
        require(arcs == 1, "expected one curved substrate edge")
        edge, = (e for e in outline["segments"] if e["kind"] != "LINE")
        radius = nominal["wing_depth_mm"] / (2 if arm else 1) - band
        center = [radius if arm else -nominal["panel_mm"]] * 2
        require((edge["kind"] == "ARC_CW") == (row["wing"] == "R")
                and abs(edge["radius"] - radius) <= 1e-7 and math.dist(edge["center"], center) <= 1e-7,
                "substrate arc compensation or reflection mismatch")
    else:
        require(arcs == 0, "unexpected curved upright blank")
    return arcs


def verify_drawings(model, stock, files):
    """Read the actual R2000 files and check nominal datums after the band inset."""
    patterns = _patterns(model, stock)
    require(isinstance(files, dict) and files.keys() == patterns.keys(), "substrate DXF inventory mismatch")
    nominal = model["nominal_inputs"]
    band = stock["candidate"]["band_mm"]
    bores, arcs, blanks = 0, 0, []
    for name, (row, info, label) in patterns.items():
        raw = files[name]
        require(isinstance(raw, bytes) and raw == _drawing(label, info), "substrate DXF changed: " + name)
        entities = _entities(raw)
        arcs += _check_outline(entities.pop("OUTLINE"), info, row, nominal, band)
        if row["footprint"] == "back":
            require(stock["substrate_footprints_mm"]["back"] == model["footprints_mm"]["back"],
                    "the back fillet must remain unchanged")
            count = _check_profile(entities.pop("SECTION"), info["section"], info["height_mm"] + 12)
            require(count == 1, "missing back fillet")
            arcs += count
            blanks.append(row["id"])
        if row["footprint"] == "arm":
            kind, fields = entities.pop("BORE_THRU")
            center = [float(fields[k][0]) for k in (10, 20)]
            inset = nominal["wing_depth_mm"] / 2 - band
            require(kind == "CIRCLE" and float(fields[40][0])*2 == nominal["bore_diameter_mm"]
                    and math.dist(center, [inset, inset]) <= 1e-7
                    and math.dist(center, [-v for v in info["origin_mm"]]) <= 1e-7,
                    "substrate through bore changed the nominal pivot")
            bores += 1
        require(not entities, "unexpected substrate drawing geometry")
    return {"status": "PASS", "units": "mm", "format": "DXF_R2000", "panels": len(patterns),
            "through_bores": bores, "arcs": arcs, "blank_only": blanks, "production_release": "NONE"}
