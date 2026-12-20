"""Bounded, axis-aligned assembly of nominal rectangular members in millimetres."""
import re
from math import fsum
from .contracts import exact, finite, require
from .topology import graph
from .spatial import AXES, aligned_start, contact_rectangles
EPS = 1e-7
NAME = r"[a-z][a-z0-9_]{0,39}"
TERM = re.compile(r"([+-]?)(" + NAME + r")")
EXPRESSION = re.compile(r"-?" + NAME + r"(?:[+-]" + NAME + r"){0,7}")
ALIGN = ("min", "center", "max", "before", "after")


def _id(value):
    require(isinstance(value, str) and re.fullmatch(NAME, value), "Invalid structure identifier")
    return value


def _rows(rows, low, high, label):
    require(isinstance(rows, list) and low <= len(rows) <= high, "Invalid " + label)
    return rows


def _terms(expression, names):
    require(isinstance(expression, str) and len(expression) <= 128, "Expected a length expression")
    if expression == "0":
        return []
    require(EXPRESSION.fullmatch(expression), "Only signed sums of parameter names are permitted")
    terms = [(key, -1 if sign == "-" else 1) for sign, key in TERM.findall(expression)]
    names.update(key for key, _ in terms)
    return terms


def _order(members):
    ordered, visiting = {}, set()

    def visit(key):
        if key == "envelope" or key in ordered:
            return
        require(key in members, "Unknown placement reference " + key)
        require(key not in visiting, "Cyclic placement at " + key)
        visiting.add(key)
        visit(members[key]["relative_to"])
        visiting.remove(key)
        ordered[key] = members[key]

    for key in members:
        visit(key)
    return ordered


def _parse(definition):
    exact(definition, ("members", "arcs", "clearances"), "structure definition")
    names = {"width", "depth", "height"}
    members = {}
    for item in _rows(definition["members"], 2, 64, "members"):
        exact(item, ("id", "size", "relative_to", "align", "offset"), "member")
        key = _id(item["id"])
        require(key != "envelope" and key not in members, "Duplicate or reserved member " + key)
        _id(item["relative_to"])
        require(all(slot in ALIGN for slot in _rows(item["align"], 3, 3, "alignment")), "Invalid alignment")
        members[key] = dict(item)
        for field in ("size", "offset"):
            members[key][field] = [_terms(s, names) for s in _rows(item[field], 3, 3, field)]
    require(len(names) <= 64, "Too many independent dimensions")
    arcs = set()
    for row in _rows(definition["arcs"], 0, 512, "arcs"):
        a, b = _rows(row, 2, 2, "arc endpoints")
        require(_id(a) in members and _id(b) in members and a != b and (a, b) not in arcs,
                "Invalid or duplicate arc")
        arcs.add((a, b))
    gaps = []
    for row in _rows(definition["clearances"], 0, 128, "clearances"):
        exact(row, ("from", "to", "axis", "minimum"), "clearance")
        a, b = _id(row["from"]), _id(row["to"])
        require(a in members and b in members and a != b and row["axis"] in AXES, "Invalid clearance")
        gaps.append((a, b, row["axis"], _terms(row["minimum"], names)))
    require(len(names) <= 64, "Too many independent dimensions")
    return _order(members), gaps, names


def _geometry(definition, members, gaps, values):
    def length(terms):
        return fsum(sign * values[key] for key, sign in terms)

    extent = dict(zip(AXES, [values[key] for key in ("width", "depth", "height")]))
    require(min(extent.values()) >= 1e-6, "Nonpositive envelope")
    boxes = {"envelope": {"origin_mm": dict.fromkeys(AXES, 0), "size_mm": extent}}
    ground = []
    for key, m in members.items():
        parent = boxes[m["relative_to"]]
        origin, size = {}, {}
        for i, axis in enumerate(AXES):
            side = length(m["size"][i])
            require(1e-6 <= side <= 100000, "Invalid size along " + axis + " for " + key)
            start = aligned_start(parent, axis, side, m["align"][i], length(m["offset"][i]))
            require(start >= -EPS and start + side <= extent[axis] + EPS, "Outside envelope along " + axis + ": " + key)
            origin[axis], size[axis] = start, side
        if abs(origin["z"]) <= EPS:
            ground.append(key)
        boxes[key] = {"id": key, "origin_mm": origin, "size_mm": size}
    del boxes["envelope"]
    for axis in AXES:
        lo = min(p["origin_mm"][axis] for p in boxes.values())
        hi = max(p["origin_mm"][axis] + p["size_mm"][axis] for p in boxes.values())
        require(abs(lo) <= EPS and abs(hi - extent[axis]) <= EPS, "Unfilled overall span along " + axis)
    parts = list(boxes.values())
    contacts = contact_rectangles({"parts": parts})["contacts"]
    # Traverse only declared directed arcs that have a measured contact.
    faces = {frozenset((c["from"], c["to"])) for c in contacts}
    outgoing = {key: set() for key in members}
    edges = set()
    for a, b in definition["arcs"]:
        if frozenset((a, b)) in faces:
            outgoing[a].add(b)
            edges.add(tuple(sorted((a, b))))
    components = graph(list(members), [list(pair) for pair in sorted(edges)])["components"]
    seen, todo = set(ground), list(ground)
    while todo:
        for key in outgoing[todo.pop()] - seen:
            seen.add(key)
            todo.append(key)

    checked = []
    for a, b, axis, terms in gaps:
        minimum = length(terms)
        actual = fsum([boxes[b]["origin_mm"][axis], -boxes[a]["origin_mm"][axis], -boxes[a]["size_mm"][axis]])
        checked.append({"from": a, "to": b, "axis": axis, "minimum_mm": minimum, "actual_mm": actual})
    return dict(envelope_mm=extent, parts=parts, ground_ids=ground, components=components,
                reachable_ids=sorted(seen), contacts=contacts, clearances=checked)


def solve(definition, values_mm):
    members, gaps, required = _parse(definition)
    require(isinstance(values_mm, dict) and values_mm.keys() <= required, "Unexpected structure parameter")
    values = {k: finite(v, k, 0, 100000) for k, v in values_mm.items()}
    missing = sorted(required - values.keys())
    if missing:
        return {"missing_parameters": missing}
    try:
        return _geometry(definition, members, gaps, values)
    except ValueError as exc:
        return {"geometry_error": str(exc)}
