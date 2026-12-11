"""Pure Python domain logic. No network, project writes, or arbitrary execution."""
import calendar
import json
import math
import re
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

PROTOCOL = "i2p-python-domain/1.0"
MAX_INPUT = 2 * 1024 * 1024
MAX_OUTPUT = 4 * 1024 * 1024
CONTRACT = json.loads(Path(__file__).with_name("contracts.json").read_text(encoding="utf-8"))
DOMAINS = {key: (unit, lo, hi) for key, _, unit, lo, hi in CONTRACT["cabinet_fields"]}
SOURCE_KINDS = CONTRACT["source_kinds"]
# Preserve ECMAScript trim and UTF-16 length at the historic record boundary.
JS_SPACE = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def trim(value):
    return value.strip(JS_SPACE)


def length(value):
    return len(value.encode("utf-16-le", "surrogatepass")) // 2


def text(value, label, maximum):
    require(isinstance(value, str) and trim(value) and length(value) <= maximum, "invalid " + label)
    return trim(value)


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def same_number(a, b):
    return number(a) and number(b) and a == b


def valid_parameter(key, value):
    if key not in DOMAINS or not number(value):
        return False
    unit, lo, hi = DOMAINS[key]
    return lo <= value <= hi and (unit != "count" or value == int(value))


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


def source_url(value):
    value = text(value, "source URL", 2000)
    # Keep original spelling; the host additionally uses its historic WHATWG parser.
    match = re.match(r"^(https?):(.*)$", value, re.IGNORECASE | re.DOTALL)
    require(match is not None, "public HTTP(S) source URL required")
    rest = match.group(2).replace("\\", "/").replace("\r", "").replace("\n", "").replace("\t", "")
    try:
        parsed = urlsplit(match.group(1).lower() + "://" + rest.lstrip("/"))
        host = unquote(parsed.hostname or "").lower()
        port = parsed.port
        require(bool(host) and host != "localhost" and not parsed.username and not parsed.password
                and (port is None or 0 <= port <= 65535), "public HTTP(S) source URL required")
    except (ValueError, UnicodeError):
        raise ValueError("public HTTP(S) source URL required") from None
    return value


def source_date(value):
    value = text(value, "access date", 10)
    require(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value) is not None, "invalid access date")
    year, month, day = map(int, value.split("-"))
    require(1 <= month <= 12 and 1 <= day <= calendar.monthrange(year, month)[1], "invalid access date")
    return value


def normalize_sources(sources):
    require(isinstance(sources, dict), "parameter_sources must be an object")
    required = {"value", "unit", "kind", "url", "title", "publisher", "locator", "accessed_on", "applicability"}
    result = {}
    for key in sorted(sources):
        entry = sources[key]
        require(key in DOMAINS and isinstance(entry, dict) and set(entry) == required,
                "invalid parameter source: " + key)
        require(entry["unit"] == DOMAINS[key][0] and valid_parameter(key, entry["value"]),
                "invalid source value or unit: " + key)
        require(entry["kind"] in SOURCE_KINDS, "invalid source kind: " + key)
        url, date = source_url(entry["url"]), source_date(entry["accessed_on"])
        result[key] = {"value": entry["value"], "unit": entry["unit"], "kind": entry["kind"], "url": url,
                       "title": text(entry["title"], "title", 300),
                       "publisher": text(entry["publisher"], "publisher", 300),
                       "locator": text(entry["locator"], "page/table/section", 300),
                       "accessed_on": date,
                       "applicability": text(entry["applicability"], "model match/applicability", 1000)}
    return result


def fill_sources(known, sources):
    require(isinstance(known, dict), "known parameters must be an object")
    normalized = normalize_sources(sources)
    candidate, filled, conflicts = dict(known), [], []
    for key, entry in normalized.items():
        if candidate.get(key) is None:
            candidate[key] = entry["value"]
            filled.append(key)
        elif not same_number(candidate[key], entry["value"]):
            conflicts.append({"field": key, "retained_value": candidate[key], "source_value": entry["value"],
                              "reason": "Source reference differs from existing target or photo-derived suggestion; preserve existing input and review applicability."})
    return {"candidate_parameters": candidate, "sources": normalized, "filled_fields": filled,
            "conflicts": conflicts, "authority": "HOST_REPORTED_SOURCE_REFERENCE_NOT_VERIFIED",
            "production_release": "NONE"}


def source_record(parameters, sources):
    normalized = normalize_sources(sources)
    if not normalized:
        return None
    return {"authority": "HOST_REPORTED_SOURCE_REFERENCE_NOT_VERIFIED",
            "scope": "NOMINAL_DESIGN_REFERENCE_ONLY", "sources": normalized,
            "decisions": [{"id": key, "source_value": entry["value"], "confirmed_nominal_value": parameters[key],
                           "matches_source_value": same_number(parameters[key], entry["value"])}
                          for key, entry in normalized.items()], "production_release": "NONE"}


def normalize_annotations(value, binding, info):
    fields = {"origin", "image_sha256", "image_width_px", "image_height_px", "coordinate_space", "limitations"}
    require(isinstance(value, dict) and set(value) == fields, "host annotation context: fields must match contract")
    require(value["origin"] in ("HOST_MODEL", "USER"), "annotation origin must be HOST_MODEL or USER")
    require(value["image_sha256"] == binding["image_sha256"] and
            same_number(value["image_width_px"], info["width"]) and same_number(value["image_height_px"], info["height"]),
            "host annotation image identity or raster dimensions mismatch")
    require(value["coordinate_space"] == "ORIGINAL_RASTER_PIXELS", "annotations must use original raster pixel coordinates")
    limits = value["limitations"]
    require(isinstance(limits, list) and len(limits) <= 32 and
            all(isinstance(s, str) and trim(s) and length(s) <= 1000 for s in limits),
            "invalid annotation limitations")
    return dict(value)


def plan_iteration(source_stage, feedback_kind, detail, channel=None):
    require(source_stage in CONTRACT["stages"], "invalid source_stage")
    require(isinstance(feedback_kind, str) and feedback_kind in CONTRACT["feedback"], "invalid feedback_kind")
    require(channel is None or channel in ("web", "print", "engineering"), "invalid delivery channel")
    require(isinstance(detail, str) and trim(detail) and length(detail) <= 4000,
            "feedback requires a concise actual observation or request")
    require(source_stage != "DELIVER" or channel in ("web", "print", "engineering"),
            "delivery feedback must identify its channel")
    rule = CONTRACT["feedback"][feedback_kind]
    return {"schema_version": "i2p-iteration-plan/1.0", "source_stage": source_stage,
            "feedback_kind": feedback_kind, "channel": channel, "detail": trim(detail),
            "return_to": rule["target"], "recheck": list(rule["recheck"]),
            "new_product_revision_if_design_changes": rule["revision_required"], "next_action": rule["reason"],
            "requires_actual_user_confirmation": rule["revision_required"] is True,
            "scope": "ROUTING_RECOMMENDATION_ONLY", "production_release": "NONE"}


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


def probe():
    require(sys.version_info >= (3, 8), "Python 3.8 or newer required for the domain core")
    return {"python_version": ".".join(map(str, sys.version_info[:3])), "domain_protocol": PROTOCOL}


OPERATIONS = {
    "probe": probe, "normalize_proposals": normalize_proposals, "complete_design": complete_design,
    "design_record": design_record, "normalize_sources": normalize_sources, "fill_sources": fill_sources,
    "source_record": source_record, "normalize_annotations": normalize_annotations,
    "plan_iteration": plan_iteration, "build_cabinet_ir": build_cabinet_ir
}


def dispatch(request):
    require(sys.version_info >= (3, 8), "Python 3.8 or newer required for the domain core")
    require(isinstance(request, dict) and set(request) == {"protocol", "operation", "arguments"} and
            request["protocol"] == PROTOCOL, "invalid domain request protocol")
    operation, args = request["operation"], request["arguments"]
    require(isinstance(operation, str) and operation in OPERATIONS and isinstance(args, dict), "unknown domain operation")
    return OPERATIONS[operation](**args)


def reject_constant(value):
    raise ValueError("nonfinite JSON value: " + value)


def main():
    try:
        raw = sys.stdin.buffer.read(MAX_INPUT + 1)
        require(len(raw) <= MAX_INPUT, "domain request exceeds size limit")
        result = dispatch(json.loads(raw.decode("utf-8"), parse_constant=reject_constant))
        reply = {"protocol": PROTOCOL, "ok": True, "result": result}
        payload = json.dumps(reply, ensure_ascii=True, allow_nan=False, separators=(",", ":")).encode("ascii")
        require(len(payload) <= MAX_OUTPUT, "domain response exceeds size limit")
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError, UnicodeError, RecursionError) as error:
        payload = json.dumps({"protocol": PROTOCOL, "ok": False, "error": str(error)[:500]},
                             ensure_ascii=True).encode("ascii")
    sys.stdout.buffer.write(payload + b"\n")


if __name__ == "__main__":
    main()
