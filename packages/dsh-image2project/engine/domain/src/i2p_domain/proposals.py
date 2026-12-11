"""Nominal design proposals and completion, not visual observations."""
from .contracts import DOMAINS, require, trim, length, valid_parameter, same_number


def normalize_proposals(proposals):
    require(isinstance(proposals, dict), "design_proposals must be an object")
    result = {}
    for key in sorted(proposals):
        entry = proposals[key]
        require(key in DOMAINS and isinstance(entry, dict) and set(entry) == {"reason", "value"},
                "invalid design proposal: " + key)
        require(valid_parameter(key, entry["value"]), "invalid nominal design proposal: " + key)
        reason = entry["reason"]
        require(isinstance(reason, str) and trim(reason) and length(reason) <= 800,
                "concise design rationale required: " + key)
        result[key] = {"value": entry["value"], "reason": trim(reason)}
    return result


def complete_design(known, proposals):
    require(isinstance(known, dict), "known parameters must be an object")
    normalized = normalize_proposals(proposals)
    candidate, filled = dict(known), []
    for key, entry in normalized.items():
        if candidate.get(key) is None:
            candidate[key] = entry["value"]
            filled.append(key)
    return {"candidate_parameters": candidate, "proposals": normalized, "filled_fields": filled,
            "authority": "AGENT_DESIGN_PROPOSALS_NOT_OBSERVATIONS", "production_release": "NONE"}


def design_record(parameters, proposals):
    normalized = normalize_proposals(proposals)
    if not normalized:
        return None
    return {"scope": "USER_CONFIRMED_NOMINAL_DESIGN_ONLY",
            "authority": "AGENT_PROPOSAL_NOT_MEASUREMENT", "proposals": normalized,
            "decisions": [{"id": key, "proposed_value": entry["value"],
                           "confirmed_nominal_value": parameters[key],
                           "matches_proposed_value": same_number(parameters[key], entry["value"])}
                          for key, entry in normalized.items()],
            "production_release": "NONE"}
