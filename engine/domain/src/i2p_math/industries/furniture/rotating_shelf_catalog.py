"""Source-bound sleeve envelope comparison before a complete fit declaration."""
from fractions import Fraction

from ...contracts import exact, require, vector
from ...units import mm
from .rotating_corner_shelf import PROFILE_ID, derive

ALGORITHM = "furniture.rotating_shelf_sleeve_catalog"
FIELDS = ("candidate_id", "source", "shaft_mm", "housing_bore_mm", "length_mm", "flange")


def _q(x):
    return Fraction(str(x))


def _compare(design, washer, candidate):
    exact(candidate, FIELDS, "catalog candidate")
    source = exact(candidate["source"], ("locator", "applicability"), "catalog source")
    for label, value, limit in (("candidate_id", candidate["candidate_id"], 120),
                                ("locator", source["locator"], 500),
                                ("applicability", source["applicability"], 500)):
        require(isinstance(value, str) and 0 < len(value) <= limit and value.strip() and value.isprintable(),
                "invalid catalog " + label)
    shaft, housing, length = (_q(mm(candidate[k], k)) for k in FIELDS[2:5])
    require(shaft < housing, "catalog shaft must be smaller than required housing")
    reasons = []
    ds = shaft - _q(design["shaft_diameter_mm"])
    dh = housing - _q(design["bore_diameter_mm"])
    room = _q(design["panel_mm"]) - length
    if ds:
        reasons.append("CHANGE_SHAFT")
    if dh:
        reasons.append("CHANGE_HOUSING")
    if room < 0:
        reasons.append("EXCEEDS_PANEL")
    flange = candidate["flange"]
    obstacle = housing
    if flange is not None:
        exact(flange, ("od_mm", "thickness_mm"), "catalog flange")
        obstacle = _q(mm(flange["od_mm"], "flange od"))
        thickness = _q(mm(flange["thickness_mm"], "flange thickness"))
        require(obstacle > housing and thickness < length, "invalid catalog flange envelope")
        reasons.append("FLANGE_NEEDS_NEW_SEAT")
    clearance = None
    if washer is not None:
        # Test the widest published envelope at a flush washer face.
        clearance = [float(d - obstacle) for d in washer]
        if clearance[0] <= 0:
            reasons.append("REVIEW_WASHER_ID")
    return {"candidate": candidate, "status": "REDESIGN" if reasons else "NEEDS_FIT_DATA",
            "reasons": reasons, "shaft_change_mm": float(ds), "housing_change_mm": float(dh),
            "panel_minus_catalog_length_mm": float(room), "washer_diametral_clearance_mm": clearance}


def compare(parameters, candidates, washer_id_mm):
    model = derive(parameters)
    require(isinstance(candidates, list) and 1 <= len(candidates) <= 32, "expected 1 to 32 catalog entries")
    washer = None
    if washer_id_mm is not None:
        washer = tuple(map(_q, vector(washer_id_mm, 2, "washer_id_mm", 0.000001, 100000)))
        require(washer[0] <= washer[1], "reversed washer ID range")
    design = model["nominal_inputs"]
    rows = [_compare(design, washer, candidate) for candidate in candidates]
    require(len({c["candidate_id"].strip().casefold() for c in candidates}) == len(rows),
            "duplicate catalog candidate")
    return {"schema_version": "i2p-shelf-sleeve-catalog/1.0", "profile_id": PROFILE_ID,
            "units": "mm", "parameters": design, "washer_id_mm": washer_id_mm, "results": rows,
            "scope": "Nominal catalog envelopes and optional flush washer clearance only.",
            "assumptions": [
                "Compare shaft and required housing diameters to the nominal shaft and panel bore.",
                "Required housing diameter is not the free sleeve OD. Flanges need a new axial study.",
                "Positive deltas enlarge the current design. A changed shaft or bore requires new review."],
            "unresolved": ["Verify housing material, tolerances, sleeve retention, wear and support.",
                           "Use installed limits in a separate unflanged sleeve fit check when applicable."],
            "authority": "ENGINEERING_DRAFT", "hardware_check": "NOT_RUN", "production_release": "NONE"}
