"""Finite assemblies from reusable sections, named roles and finished-face mates."""
from collections import Counter, defaultdict
from itertools import product
from math import prod

from i2p_math.contracts import finite, require
from i2p_math.manufacturing.layers import identifier
from . import components
from .design_search import CORE, edit
from .discovery import BOOK, DIRECT, _fields, _items, _name

VERSION = "i2p-design-structures/1.0"
MAX_ROWS = 256
MAX_LAYOUTS = 64
DIRECTIONS = {
    "above": "center center after", "below": "center center before",
    "left": "before center center", "right": "after center center",
    "front": "center before center", "back": "center after center",
}
def instance(name, slot, anchor="origin", align="min min min"):
    return dict(id=name, component=slot, relative_to=anchor, align=align.split(), offset_mm=[0, 0, 0])


def distinct(values, limit, label):
    require(_items(values, limit, label), "Empty "+label)
    require(all(isinstance(v, str) for v in values) and len(set(values)) == len(values),
            "Expected distinct names in "+label)
    return values


def custom(rule):
    """Each new instance chooses one preceding parent and one face, so no cycles are possible."""
    _fields(rule, ("root", "steps"), (), "connection rules")
    first = instance("root", identifier(rule["root"]))
    known, options = {"root"}, []
    for step in _items(rule["steps"], 15, "attachment steps"):
        _fields(step, ("id", "slot", "anchors", "faces"), (), "attachment step")
        key, slot = identifier(step["id"]), identifier(step["slot"])
        anchors = distinct(step["anchors"], 16, "anchors")
        faces = distinct(step["faces"], 6, "faces")
        require(key not in known and set(anchors) <= known, "Duplicate instance or nonpreceding anchor")
        require(set(faces) <= DIRECTIONS.keys(), "Unknown attachment direction")
        known.add(key)
        options.append([instance(key, slot, anchor, DIRECTIONS[face]) for anchor, face in product(anchors, faces)])
    require(options and prod(map(len, options)) <= MAX_LAYOUTS, "Supply 1 to 64 connection graphs")
    for index, tail in enumerate(product(*options)):
        parts = [first, *tail]
        yield dict(layout="custom_%02d" % index, slots=list(dict.fromkeys(p["component"] for p in parts)),
                   instances=parts, modules=None, mode="recipe")


def used_materials(stock, sections):
    codes = set()
    for section in sections.values():
        _fields(section, ("profile", "core_material", "core_mm", "build", "layers"), (), "section")
        codes.add(section["core_material"])
        for layer in _items(section["layers"], 6, "layers"):
            _fields(layer, ("material", "thickness_mm"), (), "layer")
            codes.add(layer["material"])
    require(codes <= stock.keys(), "Missing component material")
    return {k: stock[k] for k in sorted(codes)}


def variants(part):
    """Only explicit proposal axes vary. Share the same definition across all occurrences."""
    spec, name = part["section"], part["slot"]
    axes = part.get("vary", {})
    _fields(axes, (), (*CORE, "radius_mm"), "component variations")
    rows, values = [], []
    for field in sorted(axes):
        raw = _items(axes[field], 16, "proposed dimensions")
        require(raw, "Missing proposed dimension choices")
        if field == "radius_mm":
            require("radius_mm" in spec["profile"], "Missing radius on this component")
            start = spec["profile"][field]
        else:
            start = spec["core_mm"][CORE.index(field)]
        for v in raw:
            finite(v, field, 0.01 if field == "radius_mm" else 0.1, 100000)
        rows.append(dict(field=field, key=name))
        values.append(list(dict.fromkeys([start, *raw])))
    require(prod(map(len, values)) <= MAX_ROWS, "Too many variants of one component")
    for point in product(*values):
        patch = dict(zip(sorted(axes), point))
        section = edit({"recipe": {"components": {name: spec}}}, rows, point)["recipe"]["components"][name]
        yield dict(id=part["id"], values=patch, section=section)


def library(pool):
    stock = pool["materials"]
    components.materials(stock)
    entries = _items(pool["parts"], 48, "component library")
    require(entries, "Supply component options")
    ids, roles, groups = {}, {}, defaultdict(list)
    for part in entries:
        _fields(part, ("id", "slot", "section"), ("role", "vary"), "part option")
        key, slot = identifier(part["id"]), identifier(part["slot"])
        require(key not in ids, "Duplicate part ID")
        ids[key] = slot
        role = _name(part.get("role", slot if slot in BOOK["roles"] else "other"), "component role")
        require(role in BOOK["roles"], "Invalid role for slot "+slot)
        require(roles.setdefault(slot, role) == role, "A slot must use one role")
        sections = {slot: part["section"]}
        # Check the declared section once. Combination failures belong to the search report.
        components.assemble([], dict(base_materials={}, materials=used_materials(stock, sections),
                                     components=sections, instances=[instance("sample", slot)]))
        groups[slot].extend(variants(part))
        require(len(groups[slot]) <= MAX_ROWS, "Too many variants for slot "+slot)
    pins = pool.get("pinned", {})
    _fields(pins, (), groups, "pinned slots")
    for slot, key in pins.items():
        require(ids.get(identifier(key)) == slot, "Pinned part does not belong to slot")
        # The first variant is the exact, unchanged section, including material and layers.
        groups[slot] = [next(o for o in groups[slot] if o["id"] == key)]
    return roles, groups


def generate(pool, family, target):
    _fields(pool, ("source", "materials", "parts", "rules"), ("pinned",), "pool")
    _name(pool["source"], "component proposal source", 240)
    roles, groups = library(pool)
    required = Counter(target.get("roles", []))
    for part in target.get("parts", []):
        if part["state"] in DIRECT:
            required[part["role"]] += part.get("count", 1)
    plans, excluded, total = [], [], 0
    for layout in custom(pool["rules"]):
        slots = layout["slots"]
        missing = sorted(set(slots)-groups.keys())
        absent = sorted(set(pool.get("pinned", {}))-set(slots))
        counts = Counter(roles.get(p["component"]) for p in layout["instances"])
        shortage = dict(required-counts)
        if missing or absent or shortage:
            excluded.append(dict(layout=layout["layout"], modules=layout["modules"], missing_slots=missing,
                                 omitted_pins=absent, missing_roles=shortage))
            continue
        size = prod(len(groups[slot]) for slot in slots)
        total += size
        plans.append(dict(layout, role_counts=dict(counts), combinations=size))
    # Keep exact counts when a rejected search exceeds portable JSON integer precision.
    for item in plans:
        if item["combinations"] > 2**53-1:
            item["combinations"] = str(item["combinations"])
    return dict(layouts=plans, excluded=excluded, combinations=total, minimum_roles=dict(required),
                slot_roles=roles, choices={k: len(v) for k, v in groups.items()}), groups


def proposals(pool, catalog, groups):
    for layout in catalog["layouts"]:
        slots = layout["slots"]
        for combination in product(*(groups[k] for k in slots)):
            sections = {k: v["section"] for k, v in zip(slots, combination)}
            picks = {k: dict(id=v["id"], values=v["values"]) for k, v in zip(slots, combination)}
            stock = used_materials(pool["materials"], sections)
            entry = dict(recipe=dict(materials=stock, base_materials={}, components=sections,
                                     instances=layout["instances"]))
            yield layout, picks, entry
