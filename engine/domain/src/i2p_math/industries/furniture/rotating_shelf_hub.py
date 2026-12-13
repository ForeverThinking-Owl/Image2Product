"""Dimensional redesign study for a recessed steel hub in each rotating arm."""
from math import sqrt

from ...contracts import exact, require, vector
from ...units import mm
from .rotating_corner_shelf import CAP_DIAMETER, PROFILE_ID, derive
from .rotating_shelf_joinery import _validate as _joinery
from .rotating_shelf_pivot import _check, _difference, _q
from .rotating_shelf_stock import _validate as _stock

ALGORITHM = "furniture.rotating_shelf_hub"
LIMITED = ("shaft_od_mm", "seat_id_mm", "sleeve_id_mm", "sleeve_length_mm")
DIMENSIONS = (*LIMITED, "body_od_mm", "body_length_mm", "flange_od_mm", "flange_mm",
              "panel_bore_mm", "pocket_od_mm", "pocket_depth_mm", "pcd_mm",
              "screw_od_mm", "screw_length_mm", "core_od_mm", "head_od_mm",
              "clearance_od_mm", "countersink_od_mm", "pilot_od_mm", "pilot_depth_mm",
              "washer_id_mm", "washer_od_mm")
MINIMUMS = ("min_wall_mm", "min_web_mm", "min_cover_mm", "min_land_mm")
FIELDS = ("type", "candidate_id", "source", *DIMENSIONS, *MINIMUMS, "limits")


def _validate(spec):
    exact(spec, FIELDS, "hub_spec")
    require(spec["type"] == "STEEL_FLANGED_HUB", "expected a flanged steel hub")
    source = exact(spec["source"], ("locator", "applicability"), "hub source")
    for name, value, limit in (("candidate_id", spec["candidate_id"], 120),
                               ("locator", source["locator"], 500),
                               ("applicability", source["applicability"], 500)):
        require(isinstance(value, str) and 0 < len(value) <= limit and value.strip() and value.isprintable(),
                "invalid hub " + name)
    sizes = {key: _q(mm(spec[key], key)) for key in (*DIMENSIONS, *MINIMUMS)}
    limits = exact(spec["limits"], LIMITED, "hub limits")
    bounds = {}
    for key in LIMITED:
        lo, hi = map(_q, vector(limits[key], 2, key, 0.000001, 100000))
        require(lo <= sizes[key] <= hi, key + " limits must include the nominal dimension")
        bounds[key] = lo, hi
    return sizes, bounds


def check_substrate(parameters, stock_spec, hub_spec, joinery_spec=None):
    """Check the alternative pocket against separately screened stock and arm dowels."""
    p = derive(parameters)["nominal_inputs"]
    sizes, _ = _validate(hub_spec)
    band = _stock(stock_spec)[1] if stock_spec is not None else 0
    radius, pocket = _q(p["wing_depth_mm"]) / 2, sizes["pocket_od_mm"] / 2
    web = sizes["min_web_mm"]
    failures = []
    if radius - band - pocket < web:
        failures.append("Hub pocket lacks web at the arm substrate edge.")
    if joinery_spec is not None:
        joint, rows, limits = _joinery(joinery_spec)
        # Reserve the pocket projection at every height, including the pilots.
        # Use the nearest point of each edge hole's largest UV projection.
        u = max(0, _q(p["pivot_to_divider_mm"]) - limits["edge_depth_mm"][1])
        r = limits["hole_diameter_mm"][1] / 2
        v = max(0, min(abs(station - radius) for station in rows[0]) - r)
        clearance = max(web, joint["min_web_mm"], joint["min_cover_mm"])
        if u*u + v*v < (pocket + clearance)**2:
            failures.append("Arm dowel bore enters the reserved hub pocket and web.")
    return failures


def _components(g, count):
    def part(ident, role, quantity, od, bore, length, note):
        return {"id": ident, "role": role, "quantity": quantity, "od_mm": od,
                "id_mm": bore, "length_mm": length, "note": note}

    return [
        part("HUB", "STEEL_HUB", count, g["body_od_mm"], g["seat_id_mm"], g["body_length_mm"],
             "Body OD excludes the integral flange. Overall length includes it."),
        part("LINER", "INSTALLED_SLEEVE", count, g["seat_id_mm"], g["sleeve_id_mm"], g["sleeve_length_mm"],
             "Installed envelope in steel. Free OD and press fit remain unverified."),
        part("FIX", "COUNTERSUNK_SCREW", 4 * count, g["screw_od_mm"], None, g["screw_length_mm"],
             "Length includes the 90 degree head. Only the core is shown inside the panel."),
        part("RING", "THRUST_WASHER", 3, g["washer_od_mm"], g["washer_id_mm"], None,
             "Radial proposal for three positions. Resolve centering, thickness and axial stack separately."),
    ]


def solve(parameters, hub_spec):
    """Keep the reviewed pivot and arm datums. Evaluate only the alternative hub envelope."""
    model = derive(parameters)
    p = model["nominal_inputs"]
    ids = [part["id"] for part in model["parts"] if part.get("footprint") == "arm"]
    s, bounds = _validate(hub_spec)
    shaft, seat, inside, length = (bounds[k] for k in LIMITED)
    wall, web, cover, land = (s[k] for k in MINIMUMS)
    panel, radius = _q(p["panel_mm"]), _q(p["wing_depth_mm"]) / 2
    body, height = s["body_od_mm"], s["body_length_mm"]
    flange, thickness = s["flange_od_mm"], s["flange_mm"]
    bore, pocket, depth = s["panel_bore_mm"], s["pocket_od_mm"], s["pocket_depth_mm"]
    bolt_radius = s["pcd_mm"] / 2
    core, pilot, screw = s["core_od_mm"], s["pilot_od_mm"], s["screw_od_mm"]
    hole, head, sink = s["clearance_od_mm"], s["head_od_mm"], s["countersink_od_mm"]
    washer, opening = s["washer_od_mm"], s["washer_id_mm"]

    # Matching 90 degree cones. The screw cone extends past the conical cut
    # into the larger straight clearance hole before reaching shank diameter.
    sink_depth = (sink - hole) / 2
    recess, head_depth = (sink - head) / 2, (head - screw) / 2
    embed = s["screw_length_mm"] + recess - depth
    checks = [
        _check("running_clearance", "Installed ID minus shaft OD", ["C-01", *ids],
               _difference(inside, shaft), strict=True),
        _check("sleeve_wall", "Installed sleeve radial envelope", ids,
               tuple(v / 2 for v in _difference(seat, inside)), strict=True),
        _check("steel_wall", "Steel wall around bearing seat", ids,
               tuple((body - v) / 2 for v in reversed(seat)), (wall, None)),
        _check("sleeve_recess", "Sleeve recess below hub top", ids, _difference((height, height), length)),
    ]

    def check(key, label, value, minimum=0, maximum=None, strict=False):
        checks.append(_check(key, label, ids, (value, value), (minimum, maximum), strict))

    check("shaft_datum", "Shaft change from reviewed design",
          s["shaft_od_mm"] - _q(p["shaft_diameter_mm"]), 0, 0)
    check("body_extension", "Body height beyond flange", height - thickness, strict=True)
    check("body_recess", "Hub recess below upper panel face", panel - height)
    check("body_clearance", "Panel bore minus body OD", bore - body, strict=True)
    check("flange_clearance", "Pocket diameter minus flange OD", pocket - flange, strict=True)
    check("flange_flush", "Pocket depth minus flange thickness", depth - thickness, 0, 0)
    check("pocket_web", "Pocket to arm perimeter", radius - pocket / 2, web)
    check("core_clearance", "Pilot diameter minus screw core", pilot - core, strict=True)
    check("thread_bite", "Thread outside radius beyond pilot", (screw - pilot) / 2, strict=True)
    check("screw_clearance", "Flange clearance hole minus screw OD", hole - screw, strict=True)
    check("head_seat", "Head bearing width on cone", (head - hole) / 2, strict=True)
    check("head_recess", "Head face recess from underside", recess)
    check("flange_web", "Flange remaining above countersink", thickness - sink_depth, web)
    check("head_tail", "Straight shank inside flange", thickness - recess - head_depth, strict=True)
    check("embedment", "Screw penetration from pocket floor", embed, strict=True)
    check("tip_clearance", "Screw tip to pilot bottom", s["pilot_depth_mm"] - embed, strict=True)
    check("pilot_cover", "Pilot bottom to upper panel face", panel - depth - s["pilot_depth_mm"], cover)
    check("bore_web", "Screw thread to panel bore", bolt_radius - (screw + bore) / 2, web)
    check("body_web", "Countersink to hub body", bolt_radius - (sink + body) / 2, web)
    check("rim_web", "Countersink to flange edge", (flange - sink) / 2 - bolt_radius, web)

    # The closest cardinal stations are one quadrant apart. Rationalize
    # chord minus target so that the exact squared comparison decides its sign.
    chord2 = 2 * bolt_radius**2
    target = max(sink, screw, pilot) + web
    reserve = float(chord2 - target**2) / (sqrt(float(chord2)) + float(target))
    check("station_spacing", "Adjacent station gap beyond minimum web", reserve)
    check("washer_clearance", "Washer ID minus panel bore", opening - bore, strict=True)
    check("washer_land", "Supported radial washer width", (washer - opening) / 2, land)
    check("washer_envelope", "Radial margin inside cap", (_q(CAP_DIAMETER) - washer) / 2)
    check("head_clearance", "Countersink to cap and washer",
          bolt_radius - (sink + max(washer, CAP_DIAMETER)) / 2, strict=True)

    failed = [c["id"] for c in checks if c["status"] == "FAIL"]
    geometry, components = None, []
    if not failed:
        r = float(bolt_radius)
        geometry = {key: float(s[key]) for key in DIMENSIONS}
        geometry.update(arm_radius_mm=float(radius), arm_length_mm=p["pivot_to_divider_mm"], panel_mm=p["panel_mm"],
                        countersink_depth_mm=float(sink_depth), head_recess_mm=float(recess),
                        head_depth_mm=float(head_depth), fastener_centers_mm=[[r, 0], [0, r], [-r, 0], [0, -r]])
        components = _components(geometry, len(ids))

    return {
        "schema_version": "i2p-shelf-hub/1.0", "profile_id": PROFILE_ID, "units": "mm",
        "authority": "ENGINEERING_DRAFT", "production_release": "NONE", "hardware_check": "NOT_RUN",
        "scope": "STEEL_HUB_REDESIGN_ONLY", "revision_required": True,
        "status": "FAIL" if failed else "PASS", "failures": failed, "checks": checks,
        "parameters": p, "candidate": hub_spec, "arm_ids": ids,
        "original_bore_mm": p["bore_diameter_mm"], "bore_change_mm": float(bore - _q(p["bore_diameter_mm"])),
        "geometry": geometry, "components": components,
        "assumptions": [
            "A new reviewed revision is required. The proposed through bore and underside pocket replace the arm bore.",
            "One integral steel hub and plain sleeve per arm. Both lower faces sit flush at the underside.",
            "Independent shaft, steel seat, installed ID and length limits. Other dimensions and locations are nominal.",
            "Four matching 90 degree seats on the local U and V axes. Blind pilot depths start at the pocket floor.",
            "Replace earlier washers with the proposed concentric rings. Their openings clear the through bore on top.",
        ],
        "unresolved": [
            "Verify supplier evidence, seat material, free OD, press fit, installed ID, alignment and retention.",
            "Check thread form, pilot shape, substrate, tolerances, pull-out, tool access and all other panel holes.",
            "Resolve washer centering, axial play, caps, supports, loads, wear, motion and stability by separate review.",
        ],
    }
