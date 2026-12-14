"""Route independent ideas and G0 subjects without conflating their provenance."""
from .contracts import require
from .discovery import BOOK, DIRECT, FAMILIES, _classify, _fields, _items, _name


def route(key, name, family, missing, conflicts, roles, quantity, basis):
    card = FAMILIES.get(family, {})
    scope = "EXPLICIT_MEMBERS"
    layouts = []
    if quantity > 1:
        action = "SPLIT_GROUP"
    elif conflicts:
        action = "REVIEW_CONFLICT"
    elif missing:
        action = "NEED_EVIDENCE"
    else:
        layouts = ["custom"]
        action = "CHOOSE_LAYOUT"
    return {"id": key, "name": name, "basis": basis, "family": family, "action": action,
            "component_option": "i2p_component_assembly" if action in ("UNSUPPORTED_SCOPE", "CHOOSE_LAYOUT") else None,
            "scope": scope if layouts else None, "layouts": layouts, "missing": missing,
            "conflicts": conflicts, "questions": card.get("questions", ["Identify the product and its parts."])}


def brief_route(brief):
    _fields(brief, ("id", "name", "roles", "item_count"), ("notes",), "design brief")
    key = _name(brief["id"], "brief id")
    name = _name(brief["name"], "brief name", 240)
    if "notes" in brief:
        _name(brief["notes"], "unverified design notes", 500)
    roles = _items(brief["roles"], 48, "proposed roles")
    require(all(isinstance(r, str) and r in BOOK["roles"] for r in roles), "Unknown brief role")
    count = brief["item_count"]
    require(type(count) is int and 1 <= count <= 10000, "Declare a positive item count")
    parts = {i: {"role": r, "state": "INFERRED"} for i, r in enumerate(roles)}
    family, _, missing, conflicts = _classify({}, parts, ("INFERRED",))
    result = route(key, name, family, missing, conflicts, roles, count, "DESIGN_HYPOTHESIS")
    return dict(result, brief=brief, note_policy="Unverified text only. Supply dimensions with independent reasons.")


def subject_route(analysis):
    evidence = analysis["evidence"]
    roles = [p["role"] for p in evidence.get("parts", []) if p["state"] in DIRECT
             for _ in range(min(2, p.get("count", 1)))]
    result = route(analysis["subject_id"], evidence["name"], analysis["family"], analysis["missing"],
                   analysis["conflicts"], roles, 1, "DISCOVERY")
    return dict(result, questions=analysis["questions"], label_issues=analysis["label_issues"],
                reference_action=analysis["next_action"])
