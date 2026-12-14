"""Nominal additive layers and placement against finished component faces."""
from math import fsum
import re

from ..contracts import exact, finite, require, vector
from ..geometry.spatial import AXES, aligned_start, contact_rectangles

ALGORITHM = "manufacturing.layered_assembly"
FACES = [k + suffix for k in AXES for suffix in ("_min", "_max")]


def identifier(value):
    require(isinstance(value, str) and re.fullmatch("[A-Za-z][A-Za-z0-9_]{0,39}", value)
            and value not in ("origin", "structure_assembly", "constructor", "prototype"), "Invalid component ID")
    return value


def section(spec):
    exact(spec, ("core_mm", "build", "thicknesses_mm"), "layer stack")
    size = vector(spec["core_mm"], 3, "core", 0.1, 100000)
    mode = spec["build"]
    require(mode in ["wrap", *FACES], "Invalid build direction")
    layers = spec["thicknesses_mm"]
    require(isinstance(layers, list) and len(layers) <= 6, "Expected up to six layers")
    values = vector(layers, len(layers), "layer thickness", 0.1, 1000)
    total = fsum(values)
    wrapped = mode == "wrap"
    negative = mode.endswith("_min")
    result = []
    for i, thickness in enumerate([0, *values]):
        depth = fsum(values[:i])
        origin, spans = {}, {}
        for axis, length in zip(AXES, size):
            if wrapped:
                origin[axis], spans[axis] = total-depth, length+2*depth
            elif mode[0] == axis:
                origin[axis] = total-depth if negative else (length+fsum(values[:i-1]) if i else 0)
                spans[axis] = thickness if i else length
            else:
                origin[axis], spans[axis] = 0, length
        result.append(dict(origin_mm=origin, size_mm=spans, offset_mm=depth, thickness_mm=thickness))
    finished = {k: s + (2*total if wrapped else total if mode[0] == k else 0) for k, s in zip(AXES, size)}
    return finished, result


def solve(base, sections, instances):
    require(isinstance(base, list) and len(base) <= 63, "Invalid base")
    require(isinstance(sections, dict) and 1 <= len(sections) <= 32, "Invalid sections")
    require(isinstance(instances, list) and 1 <= len(instances) <= 32, "Expected 1 to 32 instances")
    if base:
        contact_rectangles({"parts": base})
    boxes = {p["id"]: p for p in base}
    require("origin" not in boxes, "Reserved base name")
    stacks = {identifier(k): section(v) for k, v in sections.items()}
    pending = {}
    for item in instances:
        exact(item, ("id", "component", "relative_to", "align", "offset_mm"), "instance")
        key = identifier(item["id"])
        require(key not in boxes and key not in pending, "Duplicate instance")
        require(identifier(item["component"]) in stacks and isinstance(item["relative_to"], str),
                "Unknown component or anchor")
        pending[key] = item
    require({p["component"] for p in instances} == stacks.keys(), "Unused component")
    resolved = []
    count = len(base)
    while pending:
        for key, item in pending.items():
            ref = item["relative_to"]
            if ref == "origin" or ref in boxes:
                break
        else:
            raise ValueError("Missing anchor or cycle: " + ", ".join(pending))
        del pending[key]
        size, layers = stacks[item["component"]]
        count += len(layers)
        require(count <= 64, "Assembly exceeds 64 solids")
        align = item["align"]
        offset = vector(item["offset_mm"], 3, "offset", -100000, 100000)
        if ref == "origin":
            require(not boxes and align == ["min"]*3 and offset == [0]*3, "Expected one fixed origin")
            origin = dict.fromkeys(AXES, 0)
        else:
            require(isinstance(align, list) and len(align) == 3 and
                    all(a in ("min", "center", "max", "before", "after") for a in align), "Invalid alignment")
            mates = [i for i, a in enumerate(align) if a in ("before", "after")]
            require(len(mates) == 1 and offset[mates[0]] == 0, "Mate one face without a normal offset")
            origin = {k: aligned_start(boxes[ref], k, size[k], align[i], offset[i]) for i, k in enumerate(AXES)}
        boxes[key] = dict(id=key, origin_mm=origin, size_mm=size)
        placed = [dict(s, origin_mm={k: origin[k]+s["origin_mm"][k] for k in AXES}) for s in layers]
        resolved.append(dict(item, size_mm=size, origin_mm=origin, layers=placed))
    parts = list(boxes.values())
    contacts = contact_rectangles({"parts": parts})["contacts"]
    pairs = {frozenset((r["from"], r["to"])) for r in contacts}
    for p in resolved:
        require(p["relative_to"] == "origin" or {p["relative_to"], p["id"]} in pairs,
                "No mating area for " + p["id"])
    lo = {k: min(p["origin_mm"][k] for p in parts) for k in AXES}
    extent = {k: max(p["origin_mm"][k]+p["size_mm"][k] for p in parts)-lo[k] for k in AXES}
    require(max(extent.values()) <= 100000, "Assembly exceeds 100 m")
    return dict(instances=resolved, contacts=contacts, origin_mm=lo, envelope_mm=extent, solid_count=count)
