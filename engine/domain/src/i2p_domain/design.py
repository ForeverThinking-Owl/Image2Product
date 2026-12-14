"""Role-based design hypotheses. Nothing here estimates dimensions from labels or pixels."""
from collections import Counter
import hashlib
import json

from .contracts import require
from .discovery import DIRECT, FAMILIES, LAYOUTS, _fields, _name, _variants
from .structure import structure_draft


def fingerprint(data):
    raw = json.dumps(data, allow_nan=False, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(raw).hexdigest()


def infer(row, item):
    """Prefer direct links, then distinctive roles. Preserve ties and unresolved links."""
    if row["action"] not in ("CHOOSE_LAYOUT", "UNSUPPORTED_SCOPE"):
        return []
    brief = "brief" in row
    parts = ({str(i): {"role": role, "state": "INFERRED"} for i, role in enumerate(item["roles"])}
             if brief else {p["id"]: p for p in item.get("parts", [])})
    card = FAMILIES[row["family"]]
    variants = _variants(card, parts, item.get("relations", []), ("INFERRED",) if brief else DIRECT)
    role_sets = [set(v["reported_parts"]) | set(v["unresolved_roles"]) for v in variants]
    common = set.intersection(*role_sets)
    for variant in variants:
        roles = sorted(variant.pop("reported_parts"))
        links = [link for link in variant["links"] if link["basis"] == "REPORTED_ROLE_LINK"]
        layout = next((k for k in row["layouts"] if k in LAYOUTS and
                       LAYOUTS[k]["variant"] == variant["id"]), None)
        variant.update(matched_roles=roles, role_basis="PROPOSED" if brief else "DIRECT",
                       distinguishing_roles=sorted(set(roles)-common), matched_links=len(links),
                       layout=layout)
        if layout:
            variant["parameters"] = structure_draft(layout)["missing"]

    def priority(v):
        return (v["matched_links"], bool(v["distinguishing_roles"]))

    variants.sort(key=priority, reverse=True)
    for variant in variants:
        variant["leading"] = priority(variant) == priority(variants[0])
    return variants


def kit_recipe(family, kit):
    """Compile a small set of relative face mates. G8 solves all sizes and contacts."""
    _fields(kit, ("source", "materials", "sections"), ("modules",), "kit")
    _name(kit["source"], "design rationale", 240)
    parts = kit["sections"]
    instances = []

    def place(role, anchor="origin", align="min min min", key=None):
        instances.append(dict(id=key or role, component=role, relative_to=anchor,
                              align=align.split(), offset_mm=[0, 0, 0]))

    require(family == "seating" or "modules" not in kit, "Only a seat row takes modules")
    if family == "seating":
        _fields(parts, ("seat",), ("backrest", "armrest"), "seat sections")
        count = kit.get("modules")
        require(type(count) is int and 1 <= count <= 15, "Specify 1 to 15 seat modules")
        for i in range(count):
            suffix = str(i+1) if i else ""
            seat = "seat"+suffix
            if i:
                place("seat", previous, "after min min", seat)
            else:
                place("seat")
            previous = seat
            if "backrest" in parts:
                place("backrest", seat, "center max after", "backrest"+suffix)
        if "armrest" in parts:
            place("armrest", "seat", "min min after", "armL")
            place("armrest", previous, "max min after", "armR")
    elif family == "bed":
        _fields(parts, ("deck",), ("headboard", "mattress"), "platform sections")
        place("deck")
        if "mattress" in parts:
            place("mattress", "deck", "center min after")
        if "headboard" in parts:
            place("headboard", "deck", "center after min")
    elif family == "table":
        place("tabletop")
        if isinstance(parts, dict) and "leg" in parts:
            _fields(parts, ("tabletop", "leg"), (), "four-post sections")
            for i, corner in enumerate(("min min", "max min", "min max", "max max"), 1):
                place("leg", "tabletop", corner+" before", "leg"+str(i))
        else:
            _fields(parts, ("tabletop", "pedestal"), ("base",), "pedestal sections")
            place("pedestal", "tabletop", "center center before")
            if "base" in parts:
                place("base", "pedestal", "center center before")
    else:
        raise ValueError("No automatic kit for this family")
    return dict(base_materials={}, materials=kit["materials"], components=parts, instances=instances)


def compare_roles(item, base, kit, recipe):
    """Compare only assigned roles. Component names are not semantic evidence."""
    counts = Counter(item.get("roles", []))
    for part in item.get("parts", []):
        if part["state"] in DIRECT:
            counts[part["role"]] += part.get("count", 1)
    proposed = Counter(p["role"] for p in base)
    if kit is not None:
        proposed.update(p["component"] for p in recipe["instances"])
    if recipe is not None and kit is None:
        return dict(status="CUSTOM_COMPONENT_ROLES_UNMAPPED", assigned_base=dict(proposed), inputs=dict(counts))
    return dict(status="REVIEW_ROLE_COUNTS" if counts != proposed else "SAME_ROLE_COUNTS",
                inputs=dict(counts), assigned=dict(proposed),
                differences=sorted(k for k in counts.keys() | proposed.keys() if counts[k] != proposed[k]))


KITS = {
    "seating": dict(required=["seat"], optional=["backrest", "armrest"], modules=[1, 15],
                    placement="One backrest per seat when supplied. Paired armrests on the outer seats."),
    "bed": dict(required=["deck"], optional=["headboard", "mattress"],
                placement="Mattress above the deck. Headboard behind the deck."),
    "table": dict(required=["tabletop"], choose_one=[["leg"], ["pedestal"], ["pedestal", "base"]],
                  placement="Four corner legs or one centered pedestal with optional base.")
}


def kit_gaps(family, kit):
    _fields(kit, (), ("source", "materials", "sections", "modules"), "kit")
    missing = [key for key in ("source", "materials", "sections") if not kit.get(key)]
    if family == "seating" and "modules" not in kit:
        missing.append("modules")
    sections = kit.get("sections", {})
    require(isinstance(sections, dict), "Expected a role to section map")
    missing.extend("sections."+role for role in KITS[family]["required"] if role not in sections)
    if family == "table" and not {"leg", "pedestal"}.intersection(sections):
        missing.append("sections.leg or sections.pedestal")
    return missing
