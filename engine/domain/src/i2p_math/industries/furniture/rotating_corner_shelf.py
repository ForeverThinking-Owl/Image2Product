"""Nominal, symmetric two-wing shelf. All dimensions are in millimetres."""
import math
from fractions import Fraction

from ...contracts import exact, finite, require
from ...units import count, mm

PROFILE_ID = "rotating_corner_shelf"
GEOMETRY = "furniture." + PROFILE_ID
PREFLIGHT = GEOMETRY + "_preflight"
MOTION = GEOMETRY + "_motion"
FIELDS = (
    "height_mm", "opening_count", "wing_depth_mm", "pivot_to_divider_mm",
    "panel_mm", "level_offset_mm", "shaft_diameter_mm", "bore_diameter_mm",
)
BOTTOM, TOP, CAP_DIAMETER, FILLET = 6, 4, 44, 1.8
WALL = "inside_corner_axis_distance_mm"
BLOCKERS = (
    "Confirm nominal dimensions, materials, connections and tolerances.",
    "Define bearings, spacers, mechanical stops and actual floor support.",
    "Check hardware fit, load, stability, room and operating clearance.",
)


def _inspect(parameters):
    require(isinstance(parameters, dict) and set(parameters) <= set(FIELDS),
            "expected a rotating shelf parameter object with known fields")
    known, missing, conflicts = {}, [], []

    def conflict(code, *fields):
        conflicts.append({"code": code, "fields": list(fields)})

    for key in FIELDS:
        value = parameters.get(key)
        if value is None:
            missing.append(key)
            continue
        try:
            if key == "opening_count":
                known[key] = count(value, key, 1, 8)
            else:
                known[key] = mm(value, key)
        except ValueError:
            conflict("INVALID_OPENING_COUNT" if key == "opening_count" else "INVALID_LENGTH", key)

    h, n, d, length, t, offset, shaft, bore = (known.get(k) for k in FIELDS)
    if d is not None and d <= CAP_DIAMETER:
        conflict("CAP_EXCEEDS_WING", "wing_depth_mm")
    if bore is not None and bore >= CAP_DIAMETER:
        conflict("BORE_EXCEEDS_CAP", "bore_diameter_mm")
    if t is not None and (t <= FILLET or (d is not None and t - d/2 <= FILLET - d/2)):
        conflict("BACK_FILLET_TOO_LARGE", "panel_mm")
    if d is not None and t is not None and d <= 2*t:
        conflict("NO_END_PANEL_ROOM", "wing_depth_mm", "panel_mm")
    if d is not None and length is not None and length <= d/2:
        conflict("DIVIDER_INSIDE_SWEEP", "pivot_to_divider_mm", "wing_depth_mm")
    if shaft is not None and bore is not None and shaft >= bore:
        conflict("NONPOSITIVE_RADIAL_GAP", "shaft_diameter_mm", "bore_diameter_mm")
    if t is not None and offset is not None and offset <= t:
        conflict("NONPOSITIVE_OVERLAP_GAP", "level_offset_mm", "panel_mm")
    if None not in (h, n, t, offset):
        # Preserve decimal equality at the zero-clearance boundary. Direct
        # subtraction of binary floats can turn contact into a positive gap.
        height, thickness, lift = (Fraction(str(v)) for v in (h, t, offset))
        pitch = (height - BOTTOM - TOP - thickness - lift) / n
        if pitch <= lift + thickness:
            conflict("ADJACENT_LEVEL_CLASH", "height_mm", "opening_count", "panel_mm", "level_offset_mm")
    if conflicts or missing:
        return known, missing, conflicts, {}

    # The only overlap of wing projections can occur in the bored arms.
    # At 90..270 degrees the opposite wing projects at most d/2 along this
    # wing. The divider starts at length > d/2, the end sector beyond that.
    metrics = {
        "pitch_mm": float(pitch), "opening_clear_mm": float(pitch - thickness),
        "overlap_gap_mm": float(lift - thickness), "adjacent_pair_gap_mm": float(pitch - lift - thickness),
        "level_bases_mm": {wing: [float(BOTTOM + k*pitch + dz) for k in range(n+1)]
                           for wing, dz in (("L", 0), ("R", lift))},
        "radial_gap_mm": (bore - shaft)/2, "divider_separation_bound_mm": length - d/2,
        "panels": 4*n + 8, "solids": 4*n + 11,
        "straight_aligned_mm": [2*(length+d), d, h],
        "corner_aligned_mm": [length+1.5*d, length+1.5*d, h],
    }
    levels = metrics["level_bases_mm"]
    if any(levels["L"][k]+t >= levels["R"][k] for k in range(n+1)) or any(
            levels["R"][k]+t >= levels["L"][k+1] for k in range(n)):
        conflict("UNRESOLVED_NUMERIC_GAP", "height_mm", "opening_count", "panel_mm", "level_offset_mm")
        return known, missing, conflicts, {}
    return known, missing, conflicts, metrics


def preflight(parameters):
    """Incomplete or conflicting nominal inputs cannot authorize a layout."""
    known, missing, conflicts, metrics = _inspect(parameters)
    result = {
        "schema_version": "i2p-rotating-shelf-solve/1.0", "profile_id": PROFILE_ID,
        "state": "CONFLICT" if conflicts else "NEED_PARAMETERS" if missing else "MATH_SOLVED",
        "known_parameters": known, "missing_fields": missing, "conflicts": conflicts,
        "authority": "NOMINAL_DESIGN_CALCULATION", "user_confirmation": "REQUIRED",
        "manufacturing_validation": "NOT_EVALUATED", "production_release": "NONE", **metrics,
    }
    if conflicts:
        result["conflict_code"] = conflicts[0]["code"]
    return result


def _solved(parameters):
    known, missing, conflicts, metrics = _inspect(parameters)
    require(not conflicts and not missing, "complete, conflict-free rotating shelf parameters required")
    return known, metrics


def _footprints(d, length, t, bore, band_mm=0):
    """Shared wing-local UV paths. Only exposed banded edges move inward."""
    r = d/2
    nose, sector = r - band_mm, d - band_mm
    reach = math.sqrt(sector*sector - t*t)
    x = length + d

    def line(u, v):
        return {"kind": "LINE", "to": [u, v]}

    def arc(cx, cy, radius, u, v):
        return {"kind": "ARC_CCW", "center": [cx, cy], "radius": radius, "to": [u, v]}

    return {
        "divider": {
            "start": [length, -r],
            "segments": [line(length+t, -r), line(length+t, nose), line(length, nose), line(length, -r)],
        },
        "back": {
            "start": [length+t, -r],
            "segments": [line(x-FILLET, -r), arc(x-FILLET, -r+FILLET, FILLET, x, -r+FILLET),
                         line(x, -r+t), line(length+t, -r+t), line(length+t, -r)],
        },
        "arm": {
            "start": [length, -nose],
            "segments": [line(length, nose), line(0, nose), arc(0, 0, nose, 0, -nose), line(length, -nose)],
            "through_holes": [{"center": [0, 0], "diameter": bore}],
        },
        "sector": {
            "start": [length+t, -r+t],
            "segments": [line(length+reach, -r+t), arc(length, -r, sector, length+t, -r+reach),
                         line(length+t, -r+t)],
        },
    }


def _pose(opening):
    delta = (opening - 90)/2
    return {"opening_deg": opening, "left_delta_deg": -delta, "right_delta_deg": delta}


def derive(parameters):
    """Emit exact arc primitives in the 90-degree reference configuration."""
    p, metrics = _solved(parameters)
    h, n, d, length, t, offset, shaft, bore = (p[k] for k in FIELDS)
    parts = []
    for wing in ("L", "R"):
        def panel(suffix, footprint, z, span, **level):
            parts.append({"id": wing + "-" + suffix, "rigid_group": wing, "kind": "PANEL",
                          "footprint": footprint, "panel_mm": t, "base_z_mm": z,
                          "extrude_z_mm": span, **level})

        panel("01", "divider", 0, h-offset if wing == "L" else h)
        panel("02", "back", 0, h-offset if wing == "L" else h)
        for k in range(n+1):
            role = "BOTTOM" if k == 0 else "TOP" if k == n else "INTERMEDIATE"
            z = metrics["level_bases_mm"][wing][k]
            panel("A"+str(k), "arm", z, t, level=k, role=role)
            panel("E"+str(k), "sector", z, t, level=k, role=role)

    for ident, role, z, span, diameter in (
        ("C-01", "SHAFT", BOTTOM, h-TOP-BOTTOM, shaft),
        ("C-02", "LOWER_CAP", 0, BOTTOM, CAP_DIAMETER),
        ("C-03", "UPPER_CAP", h-TOP, TOP, CAP_DIAMETER),
    ):
        parts.append({"id": ident, "rigid_group": "C", "kind": "CYLINDER_PLACEHOLDER",
                      "role": role, "diameter_mm": diameter, "base_z_mm": z, "extrude_z_mm": span})

    return {
        "schema_version": "i2p-rotating-corner-shelf/1.0", "profile_id": PROFILE_ID,
        "authority": "ENGINEERING_DRAFT", "production_release": "NONE",
        "nominal_inputs": p, "derived": metrics, "parts": parts,
        "assumptions": {"bottom_mm": BOTTOM, "top_mm": TOP, "cap_diameter_mm": CAP_DIAMETER,
                        "back_corner_fillet_mm": FILLET, "arc_radius_equals_wing_depth": True},
        "pivot": {"origin_mm": [0, 0, 0], "axis": [0, 0, 1]},
        "pose_convention": {"reference_deg": 90, "path": "SYMMETRIC",
                            "presets": [_pose(a) for a in (90, 180, 270)]},
        "coordinate_system": "All footprints in local UV at the pivot. Mirror R across x=y after forming arcs. Extrude along world +Z.",
        "rigid_groups": {"L": {"u": "+x", "v": "+y"}, "R": {"u": "+y", "v": "+x"},
                         "C": {"fixed": True, "coaxial": True}},
        "footprints_mm": _footprints(d, length, t, bore),
        "allowed_cap_contacts": [["C-02", "L-A0"], ["C-03", "R-A"+str(n)]],
        "engineering_blockers": list(BLOCKERS),
    }


def motion(parameters, scenario):
    """Envelope of the symmetric path into an optional equal-distance inside corner."""
    p, metrics = _solved(parameters)
    require(isinstance(scenario, dict), "expected a shelf motion scenario")
    fields = ["path", "start_deg", "end_deg"]
    exact(scenario, fields + ([WALL] if WALL in scenario else []), "shelf motion scenario")
    require(scenario["path"] == "SYMMETRIC", "only the symmetric motion path is supported")
    finite(scenario["start_deg"], "start_deg", 90, 90)
    end = finite(scenario["end_deg"], "end_deg", 90, 270)
    result = {
        "schema_version": "i2p-rotating-shelf-motion/1.0", "profile_id": PROFILE_ID,
        "authority": "NOMINAL_DESIGN_CALCULATION", "production_release": "NONE",
        "scope": "Ideal rigid wings. Symmetric rotation from 90 degrees. Boundary contact allowed.",
        "path": "SYMMETRIC", "start_deg": 90, **_pose(end),
        "self_clearance_mm": {k: metrics[k] for k in ("overlap_gap_mm", "adjacent_pair_gap_mm",
                                                     "radial_gap_mm", "divider_separation_bound_mm")},
        "self_check": "PASS", "hardware_check": "NOT_RUN", "wall_check": "NOT_RUN",
    }
    if WALL not in scenario:
        return result

    available = finite(scenario[WALL], WALL, 0)
    # The rounded rear corner's support is x*sin(theta) + y*cos(theta) + f.
    # All other parts lie behind this envelope for 0 <= theta <= pi/2.
    d = p["wing_depth_mm"]
    x = p["pivot_to_divider_mm"] + d - FILLET
    y = d/2 - FILLET
    theta = math.radians((end-90)/2)
    critical = math.atan2(x, y)
    endpoint = x*math.sin(theta) + y*math.cos(theta) + FILLET
    if end == 90:
        endpoint = d/2
    elif end == 270:
        endpoint = p["pivot_to_divider_mm"] + d
    interior = critical < theta
    required = math.hypot(x, y) + FILLET if interior else endpoint
    result.update({
        WALL: available, "end_pose_distance_required_mm": endpoint,
        "minimum_equal_wall_distance_for_path_mm": required,
        "max_at_opening_deg": 90 + 2*math.degrees(critical) if interior else end,
        "wall_check": "PASS" if available >= required else "FAIL",
        "move_out_along_bisector_mm": max(0, required-available)*math.sqrt(2),
    })
    return result
