"""Worst-case dimensional screen for a coaxial shaft and plain through sleeves."""
from fractions import Fraction

from ...contracts import exact, require, vector
from ...units import mm
from .rotating_corner_shelf import PROFILE_ID, derive

ALGORITHM = "furniture.rotating_shelf_pivot_fit"
INTERVALS = ("shaft_od_mm", "finished_bore_mm", "sleeve_od_mm", "installed_id_mm",
             "sleeve_length_mm", "panel_thickness_mm", "running_clearance_mm", "housing_clearance_mm")
FIELDS = ("type", "candidate_id", "source", *INTERVALS, "min_wall_mm")


def _q(value):
    # Use the same decimal interpretation as the nominal layout at contact.
    return Fraction(str(value))


def _difference(a, b):
    return a[0] - b[1], a[1] - b[0]


def _validate(spec, nominal):
    exact(spec, FIELDS, "pivot_spec")
    require(spec["type"] == "UNFLANGED_SLEEVE", "only an unflanged sleeve is supported")
    source = exact(spec["source"], ("locator", "applicability"), "pivot source")
    for name, value, limit in (("candidate_id", spec["candidate_id"], 120),
                               ("locator", source["locator"], 500),
                               ("applicability", source["applicability"], 500)):
        require(isinstance(value, str) and 0 < len(value) <= limit and value.strip() and value.isprintable(),
                "invalid pivot " + name)

    bounds = {}
    for key in INTERVALS:
        floor = -100000 if key == "housing_clearance_mm" else 0.000001
        lo, hi = vector(spec[key], 2, key, floor, 100000)
        require(lo <= hi, "reversed limits for " + key)
        if key in nominal:
            require(lo <= nominal[key] <= hi, key + " must contain the nominal design value")
        bounds[key] = (_q(lo), _q(hi))
    wall = _q(mm(spec["min_wall_mm"], "min_wall_mm"))
    return bounds, wall


def _check(key, label, parts, interval, limits=(0, None), strict=False):
    low, high = interval
    lower, upper = limits
    margin = low - lower
    if upper is not None:
        margin = min(margin, upper - high)
    if low < lower or (strict and low == lower):
        status, reason = "FAIL", "Positive separation required." if strict else "Lower limit violated."
    elif upper is not None and high > upper:
        status, reason = "FAIL", "Upper limit violated."
    else:
        status, reason = "PASS", "Entire interval within limits."
    return {"id": key, "label": label, "part_ids": parts,
            "interval_mm": [float(low), float(high)],
            "limits_mm": [float(lower), None if upper is None else float(upper)],
            "strict_minimum": strict, "margin_mm": float(margin), "status": status, "reason": reason}


def screen(parameters, pivot_spec=None):
    """Screen one independently bounded candidate against the registered nominal design."""
    model = derive(parameters)
    p, dims = model["nominal_inputs"], model["derived"]
    arms = sorted((part for part in model["parts"] if part.get("footprint") == "arm"),
                  key=lambda part: part["base_z_mm"])
    ids = [part["id"] for part in arms]
    axis = {part["role"]: part for part in model["parts"] if part["rigid_group"] == "C"}
    shaft, bottom, top = axis["SHAFT"], axis["LOWER_CAP"], axis["UPPER_CAP"]
    bore = model["footprints_mm"]["arm"]["through_holes"][0]["diameter"]
    space = (_q(bore) - _q(shaft["diameter_mm"])) / 2
    nominal = {
        "shaft_id": shaft["id"], "shaft_od_mm": shaft["diameter_mm"], "shaft_length_mm": shaft["extrude_z_mm"],
        "finished_bore_mm": bore, "panel_thickness_mm": p["panel_mm"], "radial_space_mm": float(space),
        "arm_ids": ids, "sleeve_count": len(ids), "cap_ids": [bottom["id"], top["id"]],
        "cap_od_mm": model["assumptions"]["cap_diameter_mm"],
        "same_level_gap_mm": dims["overlap_gap_mm"], "next_level_gap_mm": dims["adjacent_pair_gap_mm"],
        "bores": [{"part_id": a["id"], "hole_index": 0, "base_z_mm": a["base_z_mm"]} for a in arms],
    }
    result = {
        "schema_version": "i2p-shelf-pivot-fit/1.0", "profile_id": PROFILE_ID, "units": "mm",
        "status": "NEED_DATA", "scope": "COAXIAL_UNFLANGED_SLEEVE_DIMENSIONS_ONLY",
        "nominal": nominal, "candidate": None, "checks": [], "failures": [],
        "missing_fields": list(FIELDS) if pivot_spec is None else [],
        "assumptions": [
            "One unflanged sleeve per arm bore, seated flush at the lower face. Arm bases and cap faces stay fixed.",
            "Independent dimension intervals. Running and housing clearances are diametral. Negative housing clearance indicates interference.",
            "Wall estimate uses the smaller of free sleeve OD and finished bore, less the declared installed ID, divided by two.",
            "Circular concentric sections and rigid housings. Declared installed ID must cover the entire fit range.",
        ],
        "unresolved": [
            "Verify the source, material, installed dimensions, alignment and actual tolerances.",
            "Check retention, press-fit deformation, thrust support, wear, travel stops, loads and stability separately.",
        ],
        "hardware_check": "NOT_RUN", "authority": "ENGINEERING_DRAFT", "production_release": "NONE",
    }
    if pivot_spec is None:
        return result

    bounds, minimum_wall = _validate(pivot_spec, nominal)
    housing, sleeve, inside = (bounds[k] for k in ("finished_bore_mm", "sleeve_od_mm", "installed_id_mm"))
    panel, length = bounds["panel_thickness_mm"], bounds["sleeve_length_mm"]
    effective_od = tuple(map(min, sleeve, housing))
    wall = tuple(d / 2 for d in _difference(effective_od, inside))
    land = tuple((_q(nominal["cap_od_mm"]) - d) / 2 for d in reversed(housing))
    occupied = tuple(map(max, panel, length))

    # Use exact design spacings instead of subtracting rounded Z coordinates.
    # The last right arm touches the upper cap at nominal thickness.
    offset, thickness = _q(p["level_offset_mm"]), _q(p["panel_mm"])
    span = _q(p["height_mm"]) - bottom["extrude_z_mm"] - top["extrude_z_mm"]
    pitch = (span - offset - thickness) / p["opening_count"]

    def gap(spacing):
        return _difference((spacing, spacing), occupied)

    fit = _difference(housing, sleeve)
    checks = [
        _check("running_clearance", "Installed ID minus shaft OD", [shaft["id"], *ids],
               _difference(inside, bounds["shaft_od_mm"]), bounds["running_clearance_mm"]),
        _check("housing_clearance", "Finished bore minus free sleeve OD", ids, fit, bounds["housing_clearance_mm"]),
        _check("sleeve_wall", "Estimated installed radial wall", ids, wall, (minimum_wall, None)),
        _check("sleeve_recess", "Sleeve recess below upper arm face", ids, _difference(panel, length)),
        _check("cap_land", "Radial cap overlap beyond finished bore", [*nominal["cap_ids"], ids[0], ids[-1]],
               land, strict=True),
        _check("same_level_gap", "Left arm to right arm at each level", ids, gap(offset), strict=True),
        _check("next_level_gap", "Right arm to next left arm", ids[1:-1], gap(pitch - offset), strict=True),
        _check("lower_cap_gap", "Lower cap to bottom arm", [bottom["id"], ids[0]], (0, 0)),
        _check("upper_cap_gap", "Top arm to upper cap", [ids[-1], top["id"]], gap(thickness)),
    ]
    failed = [check["id"] for check in checks if check["status"] == "FAIL"]
    result.update(status="FAIL" if failed else "PASS", checks=checks, failures=failed,
                  candidate=pivot_spec, housing_interference_possible=fit[0] < 0)
    return result
