"""Axial limits for two rigid wings supported by three coaxial thrust washers."""
from ...contracts import exact, require, vector
from ...units import mm
from .rotating_corner_shelf import BOTTOM, CAP_DIAMETER, PROFILE_ID, TOP
from .rotating_shelf_pivot import _check, _difference, _q, screen

ALGORITHM = "furniture.rotating_shelf_pivot_stack"
DIMENSIONS = ("shaft_length_mm", "lower_cap_mm", "upper_cap_mm", "lower_washer_mm",
              "thrust_washer_mm", "upper_washer_mm", "washer_od_mm", "washer_id_mm")
FIELDS = ("type", "candidate_id", "source", *DIMENSIONS, "end_play_mm", "min_land_mm")


def _validate(spec, height, lift, panel):
    exact(spec, FIELDS, "stack_spec")
    require(spec["type"] == "THREE_THRUST_WASHERS", "expected three thrust washers")
    source = exact(spec["source"], ("locator", "applicability"), "stack source")
    for key, value, limit in (("candidate_id", spec["candidate_id"], 120),
                              ("locator", source["locator"], 500),
                              ("applicability", source["applicability"], 500)):
        require(isinstance(value, str) and 0 < len(value) <= limit and value.strip() and value.isprintable(),
                "invalid stack " + key)

    nominal, bounds = {}, {}
    for key in DIMENSIONS:
        lo, center, hi = map(_q, vector(spec[key], 3, key, 0.000001, 100000))
        require(lo <= center <= hi, key + " must be ordered [minimum, nominal, maximum]")
        nominal[key] = center
        bounds[key] = (lo, hi)
    low, high = map(_q, vector(spec["end_play_mm"], 2, "end_play_mm", 0.000001, 100000))
    require(low <= high, "reversed end play limits")
    land = _q(mm(spec["min_land_mm"], "min_land_mm"))

    # A change to a nominal board datum or the design envelope requires a new review.
    lower, upper = nominal["lower_cap_mm"], nominal["upper_cap_mm"]
    require(lower + nominal["lower_washer_mm"] == BOTTOM, "lower stack would move left wing")
    require(panel + nominal["thrust_washer_mm"] == lift, "thrust washer would move right wing")
    require(lower + nominal["shaft_length_mm"] + upper == height, "stack would change nominal height")
    return nominal, bounds, (low, high), land


def _add(*terms):
    return sum(t[0] for t in terms), sum(t[1] for t in terms)


def _component(ident, role, od, bore, base, length):
    return {"id": ident, "role": role, "od_mm": float(od), "id_mm": float(bore),
            "z_mm": float(base), "length_mm": float(length)}


def _components(nominal, pivot, sizes, panel, span, lift, pitch):
    """Representative installed envelopes. Keep the nominal board bore and shaft."""
    lower, upper = sizes["lower_cap_mm"], sizes["upper_cap_mm"]
    shaft = sizes["shaft_length_mm"]
    parts = [_component("C-01", "SHAFT", nominal["shaft_od_mm"], 0, lower, shaft),
             _component("C-02", "LOWER_CAP", CAP_DIAMETER, 0, 0, lower),
             _component("C-03", "UPPER_CAP", CAP_DIAMETER, 0, lower + shaft, upper)]
    for ident, role, base in (("W-01", "LOWER_WASHER", lower),
                              ("W-02", "THRUST_WASHER", BOTTOM + panel),
                              ("W-03", "UPPER_WASHER", BOTTOM + span + lift + panel)):
        parts.append(_component(ident, role, sizes["washer_od_mm"], sizes["washer_id_mm"],
                                base, sizes[role.lower() + "_mm"]))

    def midpoint(key):
        return sum(map(_q, pivot[key])) / 2

    od = min(_q(nominal["finished_bore_mm"]), midpoint("sleeve_od_mm"))
    bore, length = midpoint("installed_id_mm"), midpoint("sleeve_length_mm")
    for index, ident in enumerate(nominal["arm_ids"]):
        z = BOTTOM + (index // 2) * pitch + (index % 2) * lift
        parts.append(_component("S-" + ident, "SLEEVE", od, bore, z, length))
    return parts


def solve(parameters, pivot_spec, stack_spec):
    """Independent closed intervals, exact decimal endpoint arithmetic, fixed wing pitches."""
    require(isinstance(pivot_spec, dict), "pivot_spec required for the washer stack")
    baseline = screen(parameters, pivot_spec)
    nominal = baseline["nominal"]
    height, panel, lift = (_q(parameters[k]) for k in ("height_mm", "panel_mm", "level_offset_mm"))
    center, bounds, limits, land = _validate(stack_spec, height, lift, panel)
    span = height - BOTTOM - TOP - panel - lift
    pitch = span / int(parameters["opening_count"])

    # Only the sleeve and shaft checks retain their original datum assumptions.
    checks = [item for item in baseline["checks"] if item["id"] in
              ("running_clearance", "housing_clearance", "sleeve_wall", "sleeve_recess")]
    ids = nominal["arm_ids"]
    washers = ["W-01", "W-02", "W-03"]
    outer, inner = bounds["washer_od_mm"], bounds["washer_id_mm"]
    obstacle = tuple(_q(max(bore, sleeve)) for bore, sleeve in
                     zip(pivot_spec["finished_bore_mm"], pivot_spec["sleeve_od_mm"]))
    checks.extend([
        _check("washer_clearance", "Washer ID minus larger of bore and free sleeve OD",
               [*washers, ids[0], ids[1], ids[-1]], _difference(inner, obstacle), strict=True),
        _check("washer_envelope", "Washer radial margin to cap OD", [*washers, "C-02", "C-03"],
               tuple((CAP_DIAMETER - d) / 2 for d in reversed(outer))),
        _check("washer_land", "Washer radial bearing width", washers,
               tuple(d / 2 for d in _difference(outer, inner)), (land, None)),
    ])

    # The left bottom arm supports the right wing through W-02. Thicknesses
    # of different arms vary independently. Neither rigid wing accumulates
    # pitch error as the number of levels increases.
    thickness = tuple(map(_q, pivot_spec["panel_thickness_mm"]))
    offset = _add(thickness, bounds["thrust_washer_mm"])
    total = _add(bounds["lower_cap_mm"], bounds["shaft_length_mm"], bounds["upper_cap_mm"])
    # At the upper stop the left bottom thickness and W-02 cancel out of
    # offset + play. Reusing independent bounds for both would double count.
    stop = _difference(bounds["shaft_length_mm"], _add(bounds["lower_washer_mm"], (span, span),
                                                       thickness, bounds["upper_washer_mm"]))
    play = _difference(stop, offset)
    nominal_play = (center["shaft_length_mm"] - center["lower_washer_mm"] - span
                    - lift - panel - center["upper_washer_mm"])
    checks.extend([
        _check("same_level_gap", "Left to right clearance above the bottom pair", ids[2:],
               _difference(offset, thickness), strict=True),
        _check("next_level_gap", "Right to next left clearance when seated", ids[1:-1],
               _difference((pitch, pitch), _add(offset, thickness)), strict=True),
        _check("lifted_next_level_gap", "Right to next left clearance at the upper stop", ids[1:-1],
               _difference((pitch, pitch), _add(stop, thickness)), strict=True),
        _check("end_play", "Upper washer to upper cap when seated",
               ["C-01", "W-01", ids[0], "W-02", ids[1], ids[-1], "W-03", "C-03"], play, limits),
    ])
    failed = [c["id"] for c in checks if c["status"] == "FAIL"]
    return {
        "schema_version": "i2p-shelf-pivot-stack/1.0", "profile_id": PROFILE_ID, "units": "mm",
        "authority": "ENGINEERING_DRAFT", "production_release": "NONE", "hardware_check": "NOT_RUN",
        "status": "FAIL" if failed else "PASS", "failures": failed, "checks": checks,
        "baseline_status": baseline["status"], "baseline_failures": baseline["failures"],
        "candidate": stack_spec, "pivot_spec": pivot_spec,
        "nominal_end_play_mm": float(nominal_play), "end_play_mm": list(map(float, play)),
        "overall_height_mm": list(map(float, total)), "arm_offset_mm": list(map(float, offset)),
        "components": _components(nominal, pivot_spec, center, panel, span, lift, pitch),
        "assumptions": [
            "The shaft spans the inner cap faces. Both caps retain the nominal diameter.",
            "Gravity seats the left wing on W-01 and right wing on W-02. W-03 lies on the top right arm.",
            "Independent limits, rigid wings with exact pitches, coaxial parts and horizontal contact faces.",
            "Sleeves seat flush below. Length and installed ID use interval midpoints for the drawing.",
            "Representative sleeve OD is the smaller of nominal bore and midpoint free OD.",
        ],
        "unresolved": [
            "The uprights and lower cap share nominal base Z. Resolve floor clearance and drag separately.",
            "No floor support is assumed. Verify mounting, alignment, retention and installed sleeve fit.",
            "Confirm supplier evidence and deformation after installation.",
            "Check cap fasteners, wear, friction, load capacity, motion and stability physically.",
        ],
    }
