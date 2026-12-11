"""Compose Product IR from reviewed nominal inputs and registered calculations."""
from .contracts import DOMAINS, require, trim, length, valid_parameter
from .proposals import design_record
from .sources import source_record


def build_cabinet_ir(parameters, name, intent, proposals, sources, solved, contacts):
    # Registered math results are supplied by the host; no duplicated formulas.
    require(isinstance(name, str) and trim(name) and length(name) <= 500 and
            intent in ("replicate", "redesign", "new_design", "concept"), "invalid product title/intent")
    require(isinstance(parameters, dict) and set(parameters) == set(DOMAINS) and
            all(valid_parameter(k, v) for k, v in parameters.items()), "invalid cabinet parameters")
    require(solved.get("ok") is True and contacts.get("ok") is True, "registered cabinet calculations required")
    completion, research = design_record(parameters, proposals), source_record(parameters, sources)
    geometry = solved["result"]
    result = {
        "schema_version": "i2p-product/1.0", "profile_id": geometry["profile_id"],
        "product": {"name": name, "category": "panel_furniture", "intent": intent},
        "parameters": [{"id": key, "value": parameters[key], "unit": DOMAINS[key][0],
                        "evidence": "USER_DEFINED_NOMINAL_TARGET", "measured": False} for key in sorted(parameters)],
        "evidence": [
            {"id": "user-nominal-targets", "type": "USER_DEFINED", "note": "Accepted design targets, not measurements inferred from a photo."},
            {"id": "derived", "type": "ENGINEERED", "note": "Deterministic registered geometry."},
            {"id": "unknown", "type": "UNKNOWN", "note": "Material, hardware, tolerances and production constraints are not yet established."}
        ],
        "calculations": [{"algorithm_id": solved["algorithm_id"], "version": solved["algorithm_version"]},
                         {"algorithm_id": contacts["algorithm_id"], "version": contacts["algorithm_version"]}],
        "nominal_geometry": geometry, "assembly": contacts["result"]["contacts"],
        "unresolved": geometry["engineering_blockers"], "authority": "ENGINEERING_DRAFT", "production_release": "NONE"
    }
    if completion:
        result["design_completion"] = completion
    if research:
        result["parameter_research"] = research
    return result
