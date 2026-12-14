"""Nominal contact observations and explicit separated interfaces for G18 parts."""
from itertools import combinations

from i2p_math.contracts import finite, require
from i2p_math.execution import execute_standard
from .discovery import _items
from .joinery import AXES
from .material_plan import exact, known_text
from .process_plan import LIMITS, finding, verdict

BASE = dict(LIMITS, schema_version="i2p-assembly/1.0", structural_qualification="NOT_RUN",
            limitations=["Axis-aligned nominal envelopes only. Check actual contact, deformation and retention.",
                         "An attachment graph cannot establish stability or load capacity.",
                         "No assembly execution, tool actuation or production release."])
FAMILIES = {"DOWEL": ("dowel", "cylindrical_dowel"), "SCREW": ("screw",),
            "HINGE": ("hinge", "overlay_hinge"), "SLIDE": ("slide", "linear_slide")}
METHODS = {"FREE": "UNCONNECTED", "REST": "BEARING_CONTACT", "BOND": "FIXED",
           "WELD": "FIXED", "SEW": "FLEXIBLE", "DOWEL": "LOCATING",
           "SCREW": "FIXED", "TENON": "LOCATING", "HINGE": "REVOLUTE", "SLIDE": "PRISMATIC"}


def bodies(route, geometry, placements):
    if not geometry:
        exact(placements, [p["id"] for p in route["parts"]], "part placements")
    result = {}
    for p in route["parts"]:
        pid = p["id"]
        if geometry:
            solid = geometry["solids"][pid]
            origin, size = solid["origin_mm"], solid["size_mm"]
            axes = solid.get("local_axes")
            if axes is None and p["form"] == "panel" and size["z"] != p["size_mm"][2]:
                normal = next((k for k in AXES if size[k] == p["size_mm"][2]), "z")
                keys = [k for k in AXES if k != normal] + [normal]
                axes = dict(zip(("u", "v", "normal"), ["+"+k for k in keys]))
        else:
            pose = placements[pid]
            exact(pose, ("origin_mm", "axes"), "placement")
            order = pose["axes"]
            require(isinstance(order, str) and sorted(order) == list(AXES), "Expected a permutation of xyz")
            position = pose["origin_mm"]
            require(isinstance(position, list) and len(position) == 3, "Expected XYZ origin")
            origin = dict(zip(AXES, position))
            size = dict(zip(order, p["size_mm"]))
            axes = dict(zip(("u", "v", "normal"), ["+"+k for k in order]))
        result[pid] = dict(id=pid, origin_mm=origin, size_mm=size, profile=p["profile"],
                           local_axes=axes or dict(u="+x", v="+y", normal="+z"),
                           material_id=p["material_id"], form=p["form"], source=p["source"])
    return result


def links(parts, interfaces, issues):
    contacts = []
    for a, b in combinations(sorted(parts), 2):
        try:
            rows = execute_standard("geometry.face_contacts", dict(parts=[parts[a], parts[b]]))
            require(rows["route"] == "result", "Contact calculation unavailable")
            contacts.extend(rows["result"]["contacts"])
        except ValueError as error:
            if not str(error).startswith("interfering parts "):
                raise
            hard = all(parts[p]["profile"] == "box" for p in (a, b))
            issues.append(finding("FAIL" if hard else "INCOMPLETE", "OVERLAPPING_ENVELOPES", a,
                                  "Check both members and their actual solid geometry.", other=b))
    occupied = {frozenset((c["from"], c["to"])) for c in contacts}
    for entry in _items(interfaces, 120, "separated interfaces"):
        exact(entry, ("from", "to", "axis", "max_gap_mm", "source"), "separated interface")
        a, b, k = entry["from"], entry["to"], entry["axis"]
        require(all(isinstance(v, str) and v in parts for v in (a, b)) and a != b and k in AXES,
                "Invalid interface parts or axis")
        pair = frozenset((a, b))
        require(pair not in occupied, "Duplicate or contacting pair")
        occupied.add(pair)
        maximum = finite(entry["max_gap_mm"], "gap", 0, 100000)
        lo, hi = sorted((parts[a], parts[b]), key=lambda p: p["origin_mm"][k])
        gap = hi["origin_mm"][k] - (lo["origin_mm"][k] + lo["size_mm"][k])
        require(gap > 0, "Expected positive separation along the declared axis")
        bounds = []
        for axis in AXES:
            if axis == k:
                continue
            start = max(p["origin_mm"][axis] for p in (lo, hi))
            end = min(p["origin_mm"][axis]+p["size_mm"][axis] for p in (lo, hi))
            require(end > start, "Separated faces have no shared projection")
            bounds.append(dict(axis=axis, min_mm=start, max_mm=end))
        if gap > maximum:
            issues.append(finding("FAIL", "GAP_LIMIT", a, "Review the specified interface separation.",
                                  other=b, actual_mm=gap, limit_mm=maximum))
        contacts.append({**entry, "source": known_text(entry["source"]), "gap_mm": gap,
                         "normal_axis": k, "face_bounds": bounds})
    return contacts


def build(request, route, geometry):
    require(2 <= len(route["parts"]) <= 16, "Assembly review supports 2 to 16 parts")
    require(not geometry or "placements" not in request, "Cannot override G17 placements")
    parts = bodies(route, geometry, request.get("placements"))
    anchor = request["anchor_part_id"]
    require(isinstance(anchor, str) and anchor in parts, "Unknown anchor")
    issues = list(route["issues"])
    for p in parts.values():
        if p["profile"] != "box":
            issues.append(finding("INCOMPLETE", "PROFILE_ENVELOPE", p["id"], "Review actual surface contacts."))
    hardware = {line["part_id"]: dict(line, record=geometry["records"][line["record_id"]])
                for line in route["accessories"]}
    contacts = links(parts, request.get("interfaces", []), issues)
    wrapped = {k for k, v in geometry.get("solids", {}).items() if v.get("inner")}
    for issue in issues:
        if issue["code"] == "OVERLAPPING_ENVELOPES" and wrapped.intersection((issue["target"], issue["other"])):
            issue["status"] = "INCOMPLETE"
    for op in route["operations"]:
        if op["kind"] in ("WELD", "SEW") and not any(
                {face["from"], face["to"]} == set(op["part_ids"]) for face in contacts):
            issues.append(finding("INCOMPLETE", "MISSING_INTERFACE", op["id"],
                                  "Review the joining pair and the physical contact area."))
        if op["kind"] == "BEND":
            issues.append(finding("INCOMPLETE", "FORMED_GEOMETRY_REQUIRED", op["id"],
                                  "Supply a separate final geometry study for the formed member."))
    for index, row in enumerate(contacts, 1):
        pair = {row["from"], row["to"]}
        choices = {}
        for key, item in hardware.items():
            if pair <= set(item["attached_to"]):
                for method, families in FAMILIES.items():
                    if item["record"]["family"] in families:
                        choices.setdefault(method, []).append(key)
        operations = [op for op in route["operations"] if op["kind"] in ("SEW", "WELD")
                      and set(op["part_ids"]) == pair]
        row.update(id="C%03d" % index, hardware_options=choices, joining_operations=operations,
                   basis="SEPARATED" if "gap_mm" in row else "NOMINAL_FACE")
    return dict(BASE, route_sha256=route["route_sha256"], anchor_part_id=anchor, parts=parts,
                contacts=contacts, hardware=hardware, methods=METHODS, upstream=route["upstream"],
                process_status=route["status"], bands=request["study"].get("bands", {}),
                issues=issues, status=verdict(issues), decision_template={c["id"]: None for c in contacts})
