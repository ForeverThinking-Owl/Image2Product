"""Host-reported specification records; validation and precedence, no retrieval."""
import calendar
import re
from urllib.parse import unquote, urlsplit

from .contracts import DOMAINS, SOURCE_KINDS, require, text, valid_parameter, same_number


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
    return checked_sources(sources, {k: v[0] for k, v in DOMAINS.items()}, valid_parameter)


def checked_sources(sources, units, valid):
    require(isinstance(sources, dict), "parameter_sources must be an object")
    required = {"value", "unit", "kind", "url", "title", "publisher", "locator", "accessed_on", "applicability"}
    result = {}
    for key in sorted(sources):
        entry = sources[key]
        require(key in units and isinstance(entry, dict) and set(entry) == required,
                "invalid parameter source: " + key)
        require(entry["unit"] == units[key] and valid(key, entry["value"]),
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
    return apply_sources(known, normalize_sources(sources))


def apply_sources(known, normalized):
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
    return source_decisions(parameters, normalize_sources(sources))


def source_decisions(parameters, normalized):
    if not normalized:
        return None
    return {"authority": "HOST_REPORTED_SOURCE_REFERENCE_NOT_VERIFIED",
            "scope": "NOMINAL_DESIGN_REFERENCE_ONLY", "sources": normalized,
            "decisions": [{"id": key, "source_value": entry["value"], "confirmed_nominal_value": parameters[key],
                           "matches_source_value": same_number(parameters[key], entry["value"])}
                          for key, entry in normalized.items()], "production_release": "NONE"}
