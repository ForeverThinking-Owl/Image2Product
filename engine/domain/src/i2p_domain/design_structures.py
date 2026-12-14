"""Finite assemblies from reusable sections, named roles and finished-face mates."""
from collections import Counter, defaultdict
from itertools import product
from math import prod

from i2p_math.contracts import finite, require
from i2p_math.manufacturing.layers import identifier
from . import components
from .design import kit_recipe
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
# Empty module counts deliberately leave seat generation unresolved.
LAYOUTS = {
    "table": {
        "four_posts": ["tabletop", "leg"],
        "central_post": ["tabletop", "pedestal"],
        "central_base": ["tabletop", "pedestal", "base"],
        "twin_posts": ["tabletop", "pedestal"],
        "perimeter_frame": ["tabletop", "rail_x", "rail_y"],
    },
    "seating": {
        "row": ["seat"], "backed": ["seat", "backrest"],
        "armed": ["seat", "armrest"], "sofa": ["seat", "backrest", "armrest"],
    },
    "bed": {
        "platform": ["deck"], "sleeping_platform": ["deck", "mattress"],
        "headed_platform": ["deck", "headboard"], "complete_bed": ["deck", "headboard", "mattress"],
    },
}
FRAME_EDGES = [(side, end) for side in ("left", "right") for end in ("front", "back")]


def instance(name, slot, anchor="origin", align="min min min"):
    return dict(id=name, component=slot, relative_to=anchor, align=align.split(), offset_mm=[0, 0, 0])


def distinct(values, limit, label):
    require(_items(values, limit, label), "Empty "+label)
    require(all(isinstance(v, str) for v in values) and len(set(values)) == len(values),
            "Expected distinct names in "+label)
    return values


def templates(family, pool):
    """Generate kit placements through G11. Additional table layouts use G8 recipes."""
    catalog = LAYOUTS.get(family, {})
    names = distinct(pool.get("layouts", list(catalog)), 16, "layouts")
    require(set(names) <= catalog.keys(), "Layout incompatible with the selected product")
    require(family == "seating" or "modules" not in pool, "Only seating uses module counts")
    counts = [None]
    if family == "seating":
        counts = _items(pool.get("modules", []), 15, "module counts")
        require(all(type(n) is int and 1 <= n <= 15 for n in counts) and len(set(counts)) == len(counts),
                "Supply distinct seat counts from 1 to 15")
    for name, count in product(names, counts):
        slots = catalog[name]
        if name in ("twin_posts", "perimeter_frame"):
            parts = [instance("tabletop", "tabletop")]
            if name == "twin_posts":
                parts.extend([instance("left", "pedestal", "tabletop", "min center before"),
                              instance("right", "pedestal", "tabletop", "max center before")])
            else:
                parts.extend([instance("left", "rail_y", "tabletop", "min center before"),
                              instance("right", "rail_y", "tabletop", "max center before"),
                              instance("front", "rail_x", "tabletop", "center min before"),
                              instance("back", "rail_x", "tabletop", "center max before")])
            mode = "recipe"
        else:
            kit = dict(source=pool["source"], sections=dict.fromkeys(slots), materials={})
            if count is not None:
                kit["modules"] = count
            parts = kit_recipe(family, kit)["instances"]
            mode = "kit"
        yield dict(layout=name, slots=slots, instances=parts, modules=count, mode=mode)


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
        section = edit({"kit": {"sections": {name: spec}}}, rows, point)["kit"]["sections"][name]
        yield dict(id=part["id"], values=patch, section=section)


def library(pool, generic):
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
        default = "frame" if slot in ("rail_x", "rail_y") else slot
        role = _name(part.get("role", default), "component role")
        require(role in BOOK["roles"] and (generic or role == default), "Invalid role for slot "+slot)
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
    _fields(pool, ("source", "materials", "parts"), ("modules", "layouts", "rules", "pinned"), "pool")
    _name(pool["source"], "component proposal source", 240)
    generic = "rules" in pool
    if generic:
        require("modules" not in pool and "layouts" not in pool, "Use either custom rules or family layouts")
    else:
        require(family in LAYOUTS, "Provide custom connection rules for this brief")
    roles, groups = library(pool, generic)
    required = Counter(target.get("roles", []))
    for part in target.get("parts", []):
        if part["state"] in DIRECT:
            required[part["role"]] += part.get("count", 1)
    plans, excluded, total = [], [], 0
    for layout in (custom(pool["rules"]) if generic else templates(family, pool)):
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
            if layout["mode"] == "kit":
                kit = dict(source=pool["source"], materials=stock, sections=sections)
                if layout["modules"] is not None:
                    kit["modules"] = layout["modules"]
                entry = dict(kit=kit)
            else:
                entry = dict(recipe=dict(materials=stock, base_materials={}, components=sections,
                                         instances=layout["instances"]))
            yield layout, picks, entry
