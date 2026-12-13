"""Bounded, axis-aligned assembly of nominal rectangular members in millimetres."""
import re
from math import fsum

from ...contracts import exact, finite, require
from ...geometry.spatial import AXES, contact_rectangles

ALGORITHM = "furniture.parametric_structure"
EPS = 1e-7  # Same numerical boundary as geometry.face_contacts, not a fabrication tolerance.
NAME = r"[a-z][a-z0-9_]{0,39}"
TERM = re.compile(r"([+-]?)(" + NAME + r")")
EXPRESSION = re.compile(r"-?" + NAME + r"(?:[+-]" + NAME + r"){0,7}")
ALIGN = ("min", "center", "max", "before", "after")
KINDS = ("panel", "post", "rail", "block")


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
    exact(definition, ("members", "connections", "clearances"), "structure definition")
    names = {"width", "depth", "height"}
    members = {}
    for item in _rows(definition["members"], 2, 64, "members"):
        exact(item, ("id", "kind", "role", "size", "relative_to", "align", "offset"), "member")
        key = _id(item["id"])
        require(key != "envelope" and key not in members, "Duplicate or reserved member " + key)
        _id(item["relative_to"])
        _id(item["role"])
        require(item["kind"] in KINDS, "Unknown member kind")
        require(all(slot in ALIGN for slot in _rows(item["align"], 3, 3, "alignment")), "Invalid alignment")
        members[key] = dict(item)
        for field in ("size", "offset"):
            members[key][field] = [_terms(s, names) for s in _rows(item[field], 3, 3, field)]
    require(len(names) <= 64, "Too many independent dimensions")
    links = set()
    for row in _rows(definition["connections"], 1, 256, "connections"):
        exact(row, ("from", "to", "relation"), "connection")
        pair = frozenset((_id(row["from"]), _id(row["to"])))
        require(len(pair) == 2 and pair <= members.keys() and pair not in links, "Invalid or duplicate connection")
        require(row["relation"] in ("attached_to", "supported_by"), "Invalid connection relation")
        links.add(pair)
    gaps = []
    for row in _rows(definition["clearances"], 0, 128, "clearances"):
        exact(row, ("from", "to", "axis", "minimum"), "clearance")
        a, b = _id(row["from"]), _id(row["to"])
        require(a in members and b in members and a != b and row["axis"] in AXES, "Invalid clearance")
        gaps.append((a, b, row["axis"], _terms(row["minimum"], names)))
    require(len(names) <= 64, "Too many independent dimensions")
    return _order(members), gaps, names


def _result(status, **data):
    return {"status": status, "authority": "CONCEPT_ONLY", "production_release": "NONE",
            "machine_execution": "DISABLED", **data}


def _geometry(definition, members, gaps, values):
    def length(terms):
        return fsum(sign * values[key] for key, sign in terms)

    extent = dict(zip(AXES, [values[key] for key in ("width", "depth", "height")]))
    require(min(extent.values()) >= 1e-6, "Nonpositive envelope")
    boxes = {"envelope": {"origin_mm": dict.fromkeys(AXES, 0), "size_mm": extent}}
    schedule = {}
    ground = []
    for key, m in members.items():
        parent = boxes[m["relative_to"]]
        origin, size = {}, {}
        for i, axis in enumerate(AXES):
            span, side = parent["size_mm"][axis], length(m["size"][i])
            require(1e-6 <= side <= 100000, "Invalid size along " + axis + " for " + key)
            delta = {"min": 0, "max": span-side, "center": (span-side)/2, "before": -side, "after": span}
            start = fsum([parent["origin_mm"][axis], delta[m["align"][i]], length(m["offset"][i])])
            require(start >= -EPS and start + side <= extent[axis] + EPS, "Outside envelope along " + axis + ": " + key)
            origin[axis], size[axis] = start, side
        if abs(origin["z"]) <= EPS:
            ground.append(key)
        boxes[key] = {"id": key, "kind": m["kind"], "role": m["role"], "origin_mm": origin, "size_mm": size}
        group = (m["kind"], m["role"], *size.values())
        schedule.setdefault(group, []).append(key)
    del boxes["envelope"]
    for axis in AXES:
        lo = min(p["origin_mm"][axis] for p in boxes.values())
        hi = max(p["origin_mm"][axis] + p["size_mm"][axis] for p in boxes.values())
        require(abs(lo) <= EPS and abs(hi - extent[axis]) <= EPS, "Unfilled overall span along " + axis)
    parts = list(boxes.values())
    contacts = contact_rectangles({"parts": parts})["contacts"]
    faces = {frozenset((c["from"], c["to"])): c for c in contacts}
    adjacency = {key: set() for key in members}
    supports = {key: set() for key in members}
    for link in definition["connections"]:
        a, b = link["from"], link["to"]
        face = faces.pop(frozenset((a, b)), None)
        require(face is not None, "Missing face contact: " + a + " / " + b)
        if link["relation"] == "supported_by":
            require(face["normal_axis"] == "z" and boxes[a]["origin_mm"]["z"] > boxes[b]["origin_mm"]["z"],
                    "Support must be directly below " + a + ": " + b)
        else:
            supports[a].add(b)
        supports[b].add(a)
        adjacency[a].add(b)
        adjacency[b].add(a)

    def reached(seeds, graph):
        seen, todo = set(seeds), list(seeds)
        while todo:
            for key in graph[todo.pop()] - seen:
                seen.add(key)
                todo.append(key)
        return seen

    require(len(reached(ground[:1], adjacency)) == len(parts), "Disconnected assembly")
    require(len(reached(ground, supports)) == len(parts), "No declared connection path to ground")
    checked = []
    for a, b, axis, terms in gaps:
        minimum = length(terms)
        actual = fsum([boxes[b]["origin_mm"][axis], -boxes[a]["origin_mm"][axis], -boxes[a]["size_mm"][axis]])
        require(minimum >= 0 and actual + EPS >= minimum, "Invalid or insufficient gap: " + a + " / " + b)
        checked.append({"from": a, "to": b, "axis": axis, "minimum_mm": minimum, "actual_mm": actual})
    groups = [{"kind": key[0], "role": key[1], "size_mm": dict(zip(AXES, key[2:])),
               "quantity": len(ids), "part_ids": ids} for key, ids in schedule.items()]
    return _result("REVIEW_CONTACTS" if faces else "READY_FOR_REVIEW",
                   coordinate_system="mm, x right, y back, z up, origin at lower front left",
                   envelope_mm=extent, parts=parts, member_schedule=groups, ground_ids=ground,
                   contacts=contacts, undeclared_contacts=list(faces.values()),
                   connections=definition["connections"], clearances=checked)


def solve(definition, values_mm):
    members, gaps, required = _parse(definition)
    require(isinstance(values_mm, dict) and values_mm.keys() <= required, "Unexpected structure parameter")
    values = {k: finite(v, k, 0, 100000) for k, v in values_mm.items()}
    missing = sorted(required - values.keys())
    if missing:
        return _result("NEED_PARAMETERS", missing=missing)
    try:
        return _geometry(definition, members, gaps, values)
    except ValueError as exc:
        return _result("REVISE", issue=str(exc))
