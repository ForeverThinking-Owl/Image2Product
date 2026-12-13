"""Paired blind dowels for three specific seams in each rigid shelf wing."""
from fractions import Fraction

from ...contracts import exact, require, vector
from ...units import mm
from .rotating_corner_shelf import FILLET, PROFILE_ID, derive

ALGORITHM = "furniture.rotating_shelf_joinery"
LIMITED = ("dowel_diameter_mm", "dowel_length_mm", "hole_diameter_mm",
           "face_depth_mm", "edge_depth_mm", "face_embed_mm")
SIZES = (*LIMITED, "min_cover_mm", "min_web_mm", "min_end_clearance_mm")
STATIONS = ("arm_stations_mm", "sector_stations_mm", "back_stations_mm")
FIELDS = ("type", "candidate_id", "source", *SIZES, *STATIONS)


def _q(value):
    return Fraction(str(value))


def _validate(spec):
    bounded = isinstance(spec, dict) and "limits" in spec
    exact(spec, (*FIELDS, "limits") if bounded else FIELDS, "joinery_spec")
    require(spec["type"] == "PAIRED_BLIND_DOWELS", "unsupported shelf connector")
    source = exact(spec["source"], ("locator", "applicability"), "joinery source")
    for field, value, limit in (("candidate_id", spec["candidate_id"], 120),
                                ("locator", source["locator"], 500),
                                ("applicability", source["applicability"], 500)):
        require(isinstance(value, str) and 0 < len(value) <= limit and value.strip() and value.isprintable(),
                "invalid joinery " + field)
    sizes = {k: _q(mm(spec[k], k)) for k in SIZES}
    bounds = {k: (sizes[k], sizes[k]) for k in LIMITED}
    if bounded:
        limits = exact(spec["limits"], LIMITED, "dowel limits")
        for key in LIMITED:
            lo, hi = map(_q, vector(limits[key], 2, key, 0.000001, 100000))
            require(lo <= sizes[key] <= hi, key + " limits must include the nominal dimension")
            bounds[key] = lo, hi
    rows = []
    for key in STATIONS:
        pair = list(map(_q, vector(spec[key], 2, key, 0.000001, 100000)))
        require(pair[0] < pair[1], key + " must increase strictly")
        rows.append(pair)
    return sizes, rows, bounds


def _layout(model, rows, sizes):
    face, edge, diameter = sizes["face_depth_mm"], sizes["edge_depth_mm"], sizes["hole_diameter_mm"]
    p = model["nominal_inputs"]
    length, t, half = _q(p["pivot_to_divider_mm"]), _q(p["panel_mm"]), _q(p["wing_depth_mm"]) / 2
    holes, connectors = [], []
    for wing in ("L", "R"):
        divider, back = wing + "-01", wing + "-02"
        for k, base in enumerate(model["derived"]["level_bases_mm"][wing]):
            z = _q(base) + t / 2
            arm, sector = wing + "-A" + str(k), wing + "-E" + str(k)
            seams = (("AD", "ARM_DIVIDER", divider, arm, 1, 0),
                     ("SD", "SECTOR_DIVIDER", divider, sector, -1, 0),
                     ("SB", "SECTOR_BACK", back, sector, 0, -1))
            for row, (code, contact, upright, board, du, dv) in zip(rows, seams):
                for index, station in enumerate(row, 1):
                    ident = f"J-{wing}{k}-{code}{index}"
                    if du:
                        x, y = (0 if du > 0 else t), station
                    else:
                        x, y = station, t
                    entry = [float(length + x), float(y - half), float(z)]
                    connectors.append({"id": ident, "wing": wing, "level": k, "contact": contact,
                                       "station_mm": float(station), "face_part": upright, "edge_part": board,
                                       "face_hole": ident + "-F", "edge_hole": ident + "-E"})
                    for part, sign, depth, role in ((upright, 1, face, "FACE"), (board, -1, edge, "EDGE")):
                        holes.append({"id": ident + "-" + role[0], "connector_id": ident,
                                      "part_id": part, "role": role, "entry_uvz_mm": entry.copy(),
                                      "direction_uvz": [sign * du, sign * dv, 0],
                                      "depth_mm": float(depth), "diameter_mm": float(diameter)})
    return holes, connectors


def _difference(a, b):
    return a[0] - b[1], a[1] - b[0]


def _screen(p, sizes, rows, bounds):
    dowel, length, holes, faces, edges, embed = (bounds[k] for k in LIMITED)
    cover, web = sizes["min_cover_mm"], sizes["min_web_mm"]
    diameter, face, edge = holes[1], faces[1], edges[1]
    edge_embed = _difference(length, embed)
    fits = {
        "diametral_clearance_mm": _difference(holes, dowel),
        "face_end_gap_mm": _difference(faces, embed),
        "edge_end_gap_mm": _difference(edges, edge_embed),
    }
    arm, sector, back = rows
    d, t, reach, bore = (_q(p[k]) for k in ("wing_depth_mm", "panel_mm",
                                            "pivot_to_divider_mm", "bore_diameter_mm"))
    radius = diameter / 2
    problems = []

    def check(ok, message):
        if not ok:
            problems.append(message)

    check(min(holes[0], faces[0], edges[0]) >= Fraction(1, 10),
          "Hole dimensions below the 0.1 mm machined STEP feature limit.")
    check(fits["diametral_clearance_mm"][0] >= 0, "Dowel diameter can exceed the bore diameter.")
    check(edge_embed[0] > 0, "The edge-side embedment must be positive.")
    check(fits["face_end_gap_mm"][0] >= sizes["min_end_clearance_mm"],
          "Face hole has insufficient dowel end clearance.")
    check(fits["edge_end_gap_mm"][0] >= sizes["min_end_clearance_mm"],
          "Edge hole has insufficient dowel end clearance.")
    check(t - face >= cover, "Blind face depth leaves insufficient cover in the upright.")

    # The vertical panels extend beyond the extreme horizontals. Pitch exceeds
    # twice the panel thickness, so this bound also separates all adjacent rows.
    check(t / 2 - radius >= web, "Panel thickness leaves insufficient web above or below the hole.")
    for key, (first, last) in zip(STATIONS, rows):
        check(last - first >= diameter + web, key + " leaves insufficient web between paired bores.")
    check(min(abs(a - b) for a in arm for b in sector) >= diameter + web,
          "Opposite divider holes require more lateral stagger.")

    check(min(arm[0], d - arm[1]) >= radius + web, "Arm station too close to a straight side.")
    check(reach - edge >= bore / 2 + max(cover, web), "Arm depth enters the reserved pivot bore strip.")

    # In the sector frame X=U-reach, Y=V+d/2. The straight seams start
    # at (t,t). Bound the entire blind cylinder by its projection rectangle.
    check(min(sector[0], back[0]) >= t + radius + web, "Sector station too close to the inside corner.")
    check(back[1] + radius + web <= d - _q(FILLET), "Back hole enters the rounded corner strip.")
    limit = d - max(cover, web)
    for label, row in (("Sector-to-divider", sector), ("Sector-to-back", back)):
        check(limit > 0 and (t + edge)**2 + (row[1] + radius)**2 <= limit**2,
              label + " bore lacks cover at the outer arc.")
    # The two perpendicular rows share a panel. Their first holes are
    # closest to the corner. Require web on at least one projection axis.
    check(max(sector[0], back[0]) >= t + edge + radius + web,
          "Crossed sector bores lack a separating web.")
    checks = {key: list(map(float, interval)) for key, interval in fits.items()}
    low, high = fits["diametral_clearance_mm"]
    checks["contact_possible"] = low <= 0 <= high
    return problems, checks


def solve(parameters, joinery_spec):
    """Screen the repeated pattern before assigning nominal hole IDs and paired positions."""
    model = derive(parameters)
    sizes, rows, bounds = _validate(joinery_spec)
    failures, checks = _screen(model["nominal_inputs"], sizes, rows, bounds)
    holes, connectors = ([], []) if failures else _layout(model, rows, sizes)
    scope = (["Independent size intervals, fixed locations and nominal panels. Web checks use the largest holes.",
              "Zero diametral clearance allows contact. No upper fit limit or adhesive gap is verified."]
             if "limits" in joinery_spec else ["Nominal dimensions only. No tolerance limits supplied."])
    return {
        "schema_version": "i2p-shelf-joinery/1.0", "profile_id": PROFILE_ID, "units": "mm",
        "authority": "ENGINEERING_DRAFT", "production_release": "NONE", "hardware_check": "NOT_RUN",
        "candidate": joinery_spec, "status": "FAIL" if failures else "PASS", "failures": failures,
        "tolerance_checks": checks if "limits" in joinery_spec else None,
        "holes": holes, "connectors": connectors,
        "assumptions": [
            "Straight cylindrical blind holes with flat bottoms. CAD and hole positions use nominal dimensions.",
            *scope,
            "Two dowels per selected seam per level. The back meets the divider without a direct connector.",
            "U and V follow the wing at 90 degrees. Swap U and V for right-wing world X and Y. Z is up.",
            "Arm and sector stations start at V = -depth/2. Back stations start at U = pivot-to-divider length.",
        ],
        "unresolved": [
            "Verify substrate, adhesive, joint strength, dimensional tolerances and pull-out resistance.",
            "Check real tool access, assembly sequence, clamping, moisture allowance and first-article fit.",
            "Resolve support, pivot retention, loading and stability separately.",
        ],
    }
