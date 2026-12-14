"""Read-only, qualitative product discovery before profile-specific engineering."""
import json
from copy import deepcopy
from pathlib import Path

from .contracts import number, require, text

BOOK = json.loads(Path(__file__).with_name("discovery.json").read_text(encoding="utf-8"))
LAYOUTS = json.loads(Path(__file__).with_name("structure_layouts.json").read_text(encoding="utf-8"))
FAMILIES = BOOK["families"]
DIRECT = ("VISIBLE", "USER_REPORTED")


def _fields(value, required, optional, label):
    require(isinstance(value, dict) and set(required) <= value.keys() <= set(required) | set(optional),
            "Unexpected or missing fields in " + label)


def _name(value, label, limit=128):
    require(text(value, label, limit) == value and value.isprintable(), "Invalid " + label)
    return value


def _items(value, maximum, label):
    require(isinstance(value, list) and len(value) <= maximum, "Invalid " + label)
    return value


def _result(**fields):
    return {"ok": True, "schema_version": BOOK["schema_version"], "authority": "ADVISORY_ONLY",
            "production_release": "NONE", "machine_execution": "DISABLED", **fields}


def _host(host):
    _fields(host, (), BOOK["capabilities"], "host")
    declared = {k: host.get(k) for k in BOOK["capabilities"]}
    require(all(v is None or type(v) is bool for v in declared.values()), "Expected true, false or null")
    inspect = declared["inspect_image"]
    if inspect is True:
        route = "STRUCTURED_OBSERVATION" if declared["decompose_structure"] else "GUIDED_OBSERVATION"
    elif declared["ask_user"]:
        route = "USER_OBSERVATIONS"
    else:
        route = "EXISTING_EVIDENCE_ONLY"
    return {"declared": declared, "unknown": [k for k, v in declared.items() if v is None],
            "observation_route": route, "provider_access": "NOT_PROBED",
            "artifact_handoff": "CHECK_INTAKE_CONTRACT" if declared["exchange_files"] else "UNCONFIRMED",
            "consent": "NOT_EVALUATED"}


def host_capabilities(**args):
    _fields(args, (), ("host",), "capability request")
    host = _host(args.get("host", {}))
    return _result(host=host, next_tool="i2p_recognition_guide",
                   guidance="Declare only capabilities available in this session. A declaration grants no access.")


def recognition_guide(source=None, **args):
    _fields(args, (), ("family", "host"), "guide request")
    family = args.get("family")
    require("family" not in args or isinstance(family, str) and family in FAMILIES, "Unknown family")
    host = _host(args.get("host", {}))
    prompts = {
        "STRUCTURED_OBSERVATION": "Report each subject, its parts and their observed relationships.",
        "GUIDED_OBSERVATION": "Start with one distinctive part per subject. Use the family questions on a second pass.",
        "USER_OBSERVATIONS": "Collect the user's description. Mark those facts USER_REPORTED.",
        "EXISTING_EVIDENCE_ONLY": "Use supplied facts only. Leave missing observations UNKNOWN."
    }
    families = {family: FAMILIES[family]} if family else FAMILIES
    variants = {v for card in families.values() for v in card["variants"]}
    layouts = {k: v["description"] for k, v in LAYOUTS.items() if v["variant"] in variants}
    return _result(host=host, source=source, draft_layouts=layouts, instruction=prompts[host["observation_route"]],
                   families=deepcopy(families), roles=dict(BOOK["roles"]), states=list(BOOK["states"]),
                   relations=list(BOOK["relations"]), next_tool="i2p_product_analysis",
                   required_context="For VISIBLE facts use an archived run and its current source_binding_sha256.",
                   label_policy="Copy labels exactly. Keep absent units unknown. Do not infer a measurement.")


def _state(item, visible):
    state = item["state"]
    require(state in BOOK["states"], "Invalid evidence state")
    if state == "VISIBLE":
        require(visible, "VISIBLE requires an archived image and declared visual access")
    return state


def _box(box, visible, outer=(0, 0, 1, 1)):
    require(visible and isinstance(box, list) and len(box) == 4 and all(number(v) for v in box),
            "Normalized image box requires a visible source and four coordinates")
    x, y, right, bottom = box
    require(outer[0] <= x < right <= outer[2] and outer[1] <= y < bottom <= outer[3],
            "Invalid or out-of-subject image box")
    return box


def _parts(subject, visible, box):
    parts = {}
    for part in _items(subject.get("parts", []), 48, "parts"):
        _fields(part, ("id", "role", "state"), ("name", "count", "bbox_normalized"), "part")
        key = _name(part["id"], "part id")
        require(key not in parts, "Duplicate part id within subject")
        role = part["role"]
        require(isinstance(role, str) and role in BOOK["roles"], "Unknown part role")
        if role == "other" or "name" in part:
            _name(part.get("name"), "part name", 240)
        state = _state(part, visible)
        if "count" in part:
            require(state in DIRECT and type(part["count"]) is int and 1 <= part["count"] <= 10000,
                    "Only visible or user-reported parts can carry a positive count")
        if "bbox_normalized" in part:
            _box(part["bbox_normalized"], visible and state == "VISIBLE", box)
        parts[key] = part
    return parts


def _relations(subject, parts, visible):
    edges = set()
    parents = {}
    for row in _items(subject.get("relations", []), 96, "relations"):
        _fields(row, ("from", "relation", "to", "state"), (), "relation")
        a, b = (_name(row[k], k) for k in ("from", "to"))
        kind = row["relation"]
        require(a != b and a in parts and b in parts, "Expected distinct endpoints within this subject")
        require(kind in BOOK["relations"], "Unknown relation")
        edge = (min(a, b), kind, max(a, b)) if kind == "attached_to" else (a, kind, b)
        require(edge not in edges, "Duplicate relationship")
        edges.add(edge)
        state = _state(row, visible)
        if state in DIRECT:
            endpoints = [parts[k]["state"] for k in (a, b)]
            require(all(s in DIRECT for s in endpoints) and
                    (state != "VISIBLE" or all(s == "VISIBLE" for s in endpoints)),
                    "A reported relation requires supported endpoints")
        if kind == "part_of" and state in (*DIRECT, "INFERRED"):
            require(a not in parents, "Multiple parent assemblies")
            parents[a] = b
    for node in parents:
        seen = set()
        while node in parents:
            require(node not in seen, "Cyclic part hierarchy")
            seen.add(node)
            node = parents[node]


def _variants(card, parts, relations, signal_states=DIRECT):
    """Keep generic role links separate from claims about individual instances."""
    by_role = {}
    for key, part in parts.items():
        if part["state"] in signal_states:
            by_role.setdefault(part["role"], []).append(key)
    observed = set()
    for edge in relations:
        if edge["state"] in DIRECT:
            a, b = (parts[edge[k]]["role"] for k in ("from", "to"))
            observed.add((a, edge["relation"], b))
            if edge["relation"] == "attached_to":
                observed.add((b, "attached_to", a))
    result = []
    for name, links in card["variants"].items():
        roles = sorted({role for a, _, b in links for role in (a, b)})
        result.append({"id": name, "basis": "DESIGN_HYPOTHESIS",
                       "reported_parts": {k: by_role[k] for k in roles if k in by_role},
                       "unresolved_roles": [k for k in roles if k not in by_role],
                       "links": [{"from_role": a, "relation": kind, "to_role": b,
                                  "basis": "REPORTED_ROLE_LINK" if (a, kind, b) in observed else "PROPOSED"}
                                 for a, kind, b in links]})
    return result


def _classify(subject, parts, signal_states=DIRECT):
    roles = {p["role"] for p in parts.values() if p["state"] in signal_states}
    matches = {}
    for key, card in FAMILIES.items():
        signals = roles.intersection(card["signals"])
        # Common construction details may also occur in a more specific assembly.
        for role, shared in card.get("shared_signals_when", {}).items():
            if role in roles:
                signals.difference_update(shared)
        if signals:
            matches[key] = sorted(signals)
    hint = subject.get("family")
    require("family" not in subject or isinstance(hint, str) and hint in FAMILIES, "Unknown family")
    options = set(matches)
    if hint:
        options.add(hint)
    if len(options) > 1:
        return None, matches, [], ["REVIEW_FAMILY_CONFLICT"]
    if not options:
        return None, matches, ["IDENTIFY_PRODUCT_FAMILY"], []
    key = next(iter(options))
    missing = []
    if key not in matches:
        missing.append("CONFIRM_DISTINCTIVE_PART")
    card = FAMILIES[key]
    conflicts = ["UNSUPPORTED_" + role.upper() for role in card.get("excluded", []) if role in roles]
    for rule in card.get("requirements", []):
        # Discovery counts direct evidence only. Independent briefs supply
        # proposed roles in a separate call and never amend observations.
        observed = sum(p.get("count", 1) for p in parts.values()
                       if p["state"] in signal_states and p["role"] == rule["role"])
        if observed < rule.get("count", 1):
            missing.append(rule["missing"])
        elif "count" in rule and observed > rule["count"]:
            conflicts.append(rule["conflict"])
    return key, matches, missing, conflicts


def _next(action, message, tool=None):
    return {"action": action, "guidance": message, "tool": tool}


def _decision(card, missing, conflicts, source, host):
    if conflicts:
        return _next("REVIEW_CONFLICT", "Resolve contradictory structure or separate the subjects.")
    if missing:
        if host["declared"]["inspect_image"]:
            return _next("INSPECT_FEATURES", "Revisit only the missing features.", "i2p_recognition_guide")
        if host["declared"]["ask_user"]:
            return _next("ASK_USER", "Ask for missing facts together. Keep the user's statements separate.")
        return _next("NEED_EVIDENCE", "No source of the missing facts has been declared.")
    if not card.get("profile"):
        return _next("REVIEW_CONCEPT", "Review the hypotheses. This family has no registered furniture workflow.")
    if not source:
        return _next("NEED_ARCHIVE", "For image-led design, archive the reference first.", "i2p_create_project")
    if not source["recognition_sha256"]:
        if not host["declared"]["inspect_image"]:
            return _next("NEED_EVIDENCE", "Obtain reliable reference observations before recording recognition.")
        return _next("NEED_RECOGNITION", "Record actual subject evidence before reference fitting.",
                     "i2p_save_recognition")
    if len(source["subjects"]) > 1 and len(source["selection"]) != 1:
        return _next("NEED_SELECTION", "Obtain the user's selection before confirming a target.", "i2p_confirm")
    return _next("CHECK_REFERENCE", "Supply the profile observations for independent validation.",
                 "i2p_furniture_reference")


def _analyze(subject, source, host):
    _fields(subject, ("id", "name"), ("family", "bbox_normalized", "parts", "relations", "labels"), "subject")
    key = _name(subject["id"], "subject id")
    _name(subject["name"], "subject name", 240)
    visible = bool(source and host["declared"]["inspect_image"])
    box = [0, 0, 1, 1]
    if source and source["recognition_sha256"]:
        target = next((s for s in source["subjects"] if s["id"] == key), None)
        require(target is not None and target["admitted"], "Unrecognized or inadmissible subject")
        require(not source["selection"] or key in source["selection"], "Mismatch with selected subject")
        if "bbox_normalized" in target:
            box = target["bbox_normalized"]
    if "bbox_normalized" in subject:
        box = _box(subject["bbox_normalized"], visible, box)
    parts = _parts(subject, visible, box)
    _relations(subject, parts, visible)
    label_issues = []
    for i, label in enumerate(_items(subject.get("labels", []), 8, "labels")):
        _fields(label, ("text", "state"), ("unit",), "label")
        _name(label["text"], "label", 240)
        require(_state(label, visible) in DIRECT, "Supply only visible or user-reported labels")
        unit = label.get("unit", "unknown")
        require(unit in ("mm", "cm", "m", "in", "unknown"), "Unknown label unit")
        if unit == "unknown":
            label_issues.append({"index": i, "action": "CONFIRM_UNIT"})
    family, matches, missing, conflicts = _classify(subject, parts)
    card = FAMILIES.get(family, {})
    eligible = not conflicts and not missing and "profile" in card
    verdict = _decision(card, missing, conflicts, source, host)
    questions = list(card.get("questions", ["Identify the intended object and its functional parts."]))
    if label_issues:
        questions.insert(0, "Which units and axes apply to the printed size labels?")
    if verdict["action"] == "CHECK_REFERENCE":
        verdict["arguments_needed"] = {"run_id": source["run_id"], "subject_id": key,
                                        "profile_id": card["profile"], "observation_fields": card["reference_fields"]}
    layouts = [k for k, v in LAYOUTS.items() if not conflicts and not missing
               and v["variant"] in card.get("variants", {})]
    return {"draft_layouts": layouts, "subject_id": key, "evidence": subject, "family": family, "matched_signals": matches,
            "missing": missing, "conflicts": sorted(set(conflicts)), "label_issues": label_issues,
            "questions": questions,
            "structures": [] if conflicts or not card else _variants(card, parts, subject.get("relations", [])),
            "profile_candidate": card["profile"] if eligible else None,
            "reference_fields": card["reference_fields"] if eligible else [],
            "next_action": verdict}


def product_analysis(source=None, **args):
    _fields(args, ("subjects",), ("host",), "analysis request")
    host = _host(args.get("host", {}))
    subjects = _items(args["subjects"], 16, "subjects")
    require(subjects, "Expected at least one subject")
    results = [_analyze(s, source, host) for s in subjects]
    require(len({s["subject_id"] for s in results}) == len(results), "Duplicate subject id")
    return _result(host=host, source=source, subjects=results, measurements_verified=False,
                   design_reviewed=False, limitations=[
                       "Counts apply only to reported observations. Hidden quantities remain unresolved.",
                       "Labels have no automatic scale or axis mapping. Proposed links require review.",
                       "A profile candidate only identifies a reference check. It cannot authorize CAD."])
