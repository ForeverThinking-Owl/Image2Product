"""Typed host observations and nominal Product IR for two pivoting shelf wings."""
from i2p_math.contracts import finite, integer
from i2p_math.execution import execute_standard
from i2p_math.industries.furniture.rotating_corner_shelf import FIELDS, GEOMETRY, PROFILE_ID
from i2p_math.registry import lookup
from i2p_math.units import count, mm

from .contracts import length, require, text, trim
from .proposals import apply_proposals, checked_proposals, proposal_decisions
from .sources import apply_sources, checked_sources, source_decisions

UNITS = {k: "count" if k == "opening_count" else "mm" for k in FIELDS}
FEATURES = ("two_wings", "common_vertical_axis", "staggered_levels")
OBSERVATIONS = set(FEATURES) | {"origin", "opening_count", "poses", "motion_intent", "limitations"}


def _valid(key, value):
    try:
        if key == "opening_count":
            count(value, key, 1, 8)
        else:
            mm(value, key)
    except ValueError:
        return False
    return True


def _known(parameters):
    # Keep numeric conflicts for the registered preflight, including invalid counts.
    require(isinstance(parameters, dict) and set(parameters) <= set(FIELDS),
            "expected known rotating shelf fields only")
    for key, value in parameters.items():
        if value is not None:
            finite(value, key)
    return dict(parameters)


def rotating_shelf_inputs(parameters, proposals, sources):
    """Use declared specifications before proposals. Neither replaces an existing value."""
    research = apply_sources(_known(parameters), checked_sources(sources, UNITS, _valid))
    design = apply_proposals(research["candidate_parameters"], checked_proposals(proposals, FIELDS, _valid))
    return {"candidate_parameters": design["candidate_parameters"],
            "proposals": design["proposals"], "sources": research["sources"],
            "design_filled_fields": design["filled_fields"], "source_filled_fields": research["filled_fields"],
            "source_conflicts": research["conflicts"]}


def rotating_shelf_reference(observation, known_parameters):
    """Classify reported structure and pose changes without inferring metric dimensions."""
    require(isinstance(observation, dict) and set(observation) <= OBSERVATIONS
            and observation.get("origin") in ("HOST_MODEL", "USER"), "invalid shelf observation or origin")
    observed = {"origin": observation["origin"]}
    missing, blockers = [], []
    for key in FEATURES:
        if key not in observation:
            missing.append(key)
            continue
        require(type(observation[key]) is bool, "expected boolean observation: " + key)
        observed[key] = observation[key]
        if not observed[key]:
            blockers.append(key)

    candidate, suggestions = _known(known_parameters), {}
    if "opening_count" in observation:
        n = integer(observation["opening_count"], "observed opening count", 0, 100000)
        observed["opening_count"] = n
        if not _valid("opening_count", n):
            blockers.append("opening_count")
        else:
            suggestions["opening_count"] = n
            if candidate.get("opening_count") is None:
                candidate["opening_count"] = n

    raw = observation.get("poses", [])
    require(isinstance(raw, list) and len(raw) <= 32, "expected up to 32 timed shelf poses")
    poses = []
    for item in raw:
        require(isinstance(item, dict) and set(item) == {"time_s", "pose"}
                and item["pose"] in ("INNER", "STRAIGHT", "OUTER"), "invalid timed shelf pose")
        timestamp = finite(item["time_s"], "pose time in seconds", 0)
        require(not poses or timestamp > poses[-1]["time_s"], "strictly increasing pose times required")
        poses.append({"time_s": timestamp, "pose": item["pose"]})
    observed["poses"] = poses
    limits = observation.get("limitations", [])
    require(isinstance(limits, list) and len(limits) <= 32, "expected up to 32 observation limitations")
    observed["limitations"] = [text(s, "observation limitation", 1000) for s in limits]
    if "motion_intent" in observation:
        observed["motion_intent"] = text(observation["motion_intent"], "user motion intent", 1000)
    if len({pose["pose"] for pose in poses}) > 1:
        motion = "REPORTED_POSE_CHANGE"
    elif "motion_intent" in observed:
        motion = "USER_DESIGN_INTENT"
    else:
        motion = "UNRESOLVED"
        missing.append("motion")
    status = "UNSUPPORTED_PROFILE" if blockers else (
        "NEED_PROFILE_EVIDENCE" if missing else "CANDIDATE_NEEDS_CONFIRMATION")
    return {"schema_version": "i2p-rotating-shelf-reference/1.0", "profile_id": PROFILE_ID,
            "observation": observed, "motion_basis": motion, "missing_evidence": missing,
            "blockers": blockers, "status": status, "suggestions": suggestions,
            "candidate_parameters": candidate, "measured": False,
            "authority": "REPORTED_OBSERVATIONS_ONLY", "production_release": "NONE"}


def build_rotating_shelf_ir(parameters, name, intent, proposals, sources, solved, motion_intent=None):
    """Bind the host calculation to the reviewed inputs and registered geometry."""
    require(isinstance(name, str) and trim(name) and length(name) <= 500 and
            intent in ("replicate", "redesign", "new_design", "concept"), "invalid product title/intent")
    inputs = {"parameters": _known(parameters)}
    version = lookup(GEOMETRY)["version"]
    require(isinstance(solved, dict) and solved.get("ok") is True and solved.get("algorithm_id") == GEOMETRY
            and solved.get("algorithm_version") == version and solved.get("inputs", inputs) == inputs,
            "registered rotating shelf calculation required")
    # The domain operation is also callable through the bridge. Rebuild with the same
    # registered algorithm so altered part data cannot enter IR through that boundary.
    geometry = execute_standard(GEOMETRY, inputs)["result"]
    require(geometry == solved.get("result"), "rotating shelf geometry differs from registered calculation")
    completed = proposal_decisions(parameters, checked_proposals(proposals, FIELDS, _valid))
    research = source_decisions(parameters, checked_sources(sources, UNITS, _valid))
    ir = {
        "schema_version": "i2p-product/1.0", "profile_id": PROFILE_ID,
        "product": {"name": name, "category": "panel_furniture", "intent": intent},
        "parameters": [{"id": k, "value": parameters[k], "unit": UNITS[k],
                        "evidence": "USER_DEFINED_NOMINAL_TARGET", "measured": False} for k in sorted(FIELDS)],
        "evidence": [
            {"id": "user-nominal-targets", "type": "USER_DEFINED", "note": "Reviewed nominal design targets."},
            {"id": "derived", "type": "ENGINEERED", "note": "Symmetric poses illustrate an assumed common pivot."},
            {"id": "unknown", "type": "UNKNOWN", "note": "Actual hardware, linkage and travel limits remain unknown."},
        ],
        "calculations": [{"algorithm_id": GEOMETRY, "version": version}],
        "nominal_geometry": geometry,
        "assembly": {"rigid_groups": geometry["rigid_groups"], "pivot": geometry["pivot"],
                     "pose_convention": geometry["pose_convention"]},
        "unresolved": geometry["engineering_blockers"], "authority": "ENGINEERING_DRAFT",
        "production_release": "NONE",
    }
    if motion_intent is not None:
        ir["motion_intent"] = text(motion_intent, "user motion intent", 1000)
    if completed:
        ir["design_completion"] = completed
    if research:
        ir["parameter_research"] = research
    return ir
