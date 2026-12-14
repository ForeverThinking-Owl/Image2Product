"""Compile a read-only, part-level process graph from nominal engineering evidence."""
from collections import defaultdict
from copy import deepcopy
from decimal import Decimal
import json
from pathlib import Path

from i2p_math.contracts import finite, require
from i2p_math.execution import execute_standard
from i2p_math.manufacturing.process import topological_order
from .design import fingerprint
from .design_requirements import BASE
from .discovery import _fields, _items
from .material_plan import code, exact, known_text

BOOK = json.loads(Path(__file__).with_name("process_catalog.json").read_text(encoding="utf-8"))
OPS = BOOK["operations"]
EDGES = ("uMin", "uMax", "vMin", "vMax")
JOINS = ("WELD", "SEW")
LIMITS = dict(BASE, schema_version=BOOK["schema_version"], limitations=BOOK["limitations"],
              cam="DISABLED", purchasing="DISABLED", physical_qualification="NOT_ESTABLISHED")
MAX_STEPS = 512
MAX_PARTS = 128


def catalog(request, source=None):
    _fields(request, (), (), "process catalog")
    return dict(LIMITS, **{k: deepcopy(BOOK[k]) for k in ("preparation", "operations")},
                catalog_sha256=fingerprint(BOOK), max_steps=MAX_STEPS, max_parts=MAX_PARTS,
                units=dict(dimensions="mm", angle="deg", cost_basis="one product", duration="min"),
                input_routes=["G17_BOM", "DECLARED_PARTS"])


def positive(value, label):
    return finite(value, label, 1e-8, 1000000)


def span(values):
    require(isinstance(values, list) and len(values) == 3, "Supply three ordered dimensions")
    return [positive(v, "span") for v in values]


def manual(request):
    require(request["parts"], "Supply at least one declared part")
    parts = []
    for row in _items(request["parts"], MAX_PARTS, "parts"):
        _fields(row, ("id", "material_id", "form", "size_mm", "source"), (), "part")
        require(isinstance(row["form"], str) and row["form"] in BOOK["preparation"], "Unknown stock form")
        parts.append(dict(id=code(row["id"]), material_id=code(row["material_id"]), form=row["form"],
                          size_mm=span(row["size_mm"]), source=known_text(row["source"]), profile="box"))
    envelope = span(request["assembly_mm"]) if "assembly_mm" in request else None
    return dict(parts=parts, envelope_mm=envelope, accessories=[], upstream=None, issues=[])


def finding(status, issue, target, action, **details):
    return dict(status=status, code=issue, target=target, action=action, **details)


def features_for(request, parts):
    groups, ids = defaultdict(list), set()
    for row in _items(request.get("features", []), 256, "features"):
        _fields(row, ("id", "kind", "part_id", "source", "values"), ("mate_id", "span_mm"), "feature")
        key, kind, pid = code(row["id"]), row["kind"], row["part_id"]
        require(key not in ids and isinstance(pid, str) and pid in parts, "Duplicate feature or unknown part")
        ids.add(key)
        known_text(row["source"])
        require(isinstance(kind, str) and kind in OPS and "inputs" in OPS[kind], "Unsupported feature")
        values = row["values"]
        exact(values, OPS[kind]["inputs"], "feature values")
        for name, value in values.items():
            if name in ("u_mm", "v_mm"):
                finite(value, name, 0, 1e6)
            else:
                positive(value, name)
        if kind in JOINS:
            mate = row.get("mate_id")
            require(isinstance(mate, str) and mate in parts and mate != pid, "Supply a distinct joining mate")
            span(row.get("span_mm"))
        else:
            require("mate_id" not in row and "span_mm" not in row, "Unexpected joining inputs")
        groups[pid].append(row)
    return groups


def geometry(row, blank, issues):
    """Local rectangular envelope only. Coordinates start at the substrate minimum corner."""
    kind, v = row["kind"], row["values"]
    u, w, t = (Decimal(str(n)) for n in blank)
    d = {k: Decimal(str(n)) for k, n in v.items()}
    failures = []
    if kind in ("DRILL", "MILL"):
        if d["depth_mm"] > t:
            failures.append("depth_mm")
        x, y = d["u_mm"], d["v_mm"]
        if kind == "DRILL":
            r = d["diameter_mm"]/2
            if min(x, y, u-x, w-y) < r:
                failures.append("hole_boundary")
        else:
            if x+d["width_mm"] > u or y+d["length_mm"] > w:
                failures.append("pocket_boundary")
            if d["radius_mm"]*2 > min(d["width_mm"], d["length_mm"]):
                failures.append("radius_mm")
    if kind == "BEND":
        if d["angle_deg"] > 180:
            failures.append("angle_deg")
        if d["length_mm"] > max(u, w):
            failures.append("length_mm")
    if failures:
        issues.append(finding("FAIL", "FEATURE_OUTSIDE_DOMAIN", row["id"],
                              "Review the feature against the prepared blank and regenerate the route.",
                              fields=failures, blank_mm=blank))


def hole_intersections(features, issues):
    holes = []
    for row in features:
        if row["kind"] != "DRILL":
            continue
        x, y, diameter = (Decimal(str(row["values"][k])) for k in ("u_mm", "v_mm", "diameter_mm"))
        for other, u, v, width in holes:
            if 4*((x-u)**2+(y-v)**2) < (diameter+width)**2:
                issues.append(finding("INCOMPLETE", "OVERLAPPING_BORES", row["id"],
                                      "Review intersecting cuts or declare a compound feature separately.",
                                      overlaps=other))
                break
        holes.append((row["id"], x, y, diameter))


def prepare(part, bands, issues):
    dims = part["size_mm"]
    if bands is None:
        return dims
    require(part["form"] == "panel" and part["profile"] == "box", "Bands require rectangular panels")
    exact(bands, EDGES, "band thicknesses")
    for key in EDGES:
        finite(bands[key], key, 0, 20)
    if bands["uMin"] + bands["uMax"] >= dims[0] or bands["vMin"] + bands["vMax"] >= dims[1]:
        issues.append(finding("FAIL", "NO_SUBSTRATE", part["id"], "Reduce edge builds or revise the panel."))
        return None
    result = execute_standard("manufacturing.panel_blank",
                              dict(finished_u_mm=dims[0], finished_v_mm=dims[1], bands=bands))
    require(result["route"] == "result", "Panel blank calculation unavailable")
    blank = result["result"]
    return [blank["blank_u_mm"], blank["blank_v_mm"], dims[2]]


def subset(mapping, keys, label):
    require(isinstance(mapping, dict) and mapping.keys() <= set(keys), "Unknown "+label+" reference")


def compile_route(request, source, model):
    parts = {p["id"]: p for p in model["parts"]}
    require(0 < len(parts) == len(model["parts"]) <= MAX_PARTS, "Invalid part count or duplicate ID")
    groups = features_for(request, parts)
    bands = request.get("bands", {})
    subset(bands, parts, "band")
    issues, steps, tails = model["issues"], {}, {}
    tolerances = request.get("tolerances_mm", {})
    joins = [row for row in request.get("features", []) if row["kind"] in JOINS]

    def add(key, kind, owners, size, parents, values=None, quantity=1, **extra):
        require(key not in steps and len(steps) < MAX_STEPS, "Duplicate operation or route exceeds 512 steps")
        materials = sorted({parts[k]["material_id"] for k in owners if parts[k]["material_id"]})
        steps[key] = dict(id=key, kind=kind, part_ids=owners, material_ids=materials, size_mm=size,
                          predecessors=sorted(set(parents)), quantity=quantity, values=values or {}, **extra)
        return key

    for pid, part in parts.items():
        form = part["form"]
        if pid in bands:
            require(isinstance(bands[pid], dict), "Expected edge build declaration")
        blank = prepare(part, bands.get(pid), issues)
        hole_intersections(groups[pid], issues)
        part["blank_mm"] = blank
        if form == "panel":
            part["edge_basis"] = "DECLARED" if pid in bands else "NO_COMPENSATION_ASSUMED"
        if form is None:
            issues.append(finding("INCOMPLETE", "UNRESOLVED_MATERIAL", pid, "Resolve the G17 binding and replay the BOM."))
            head = None
        else:
            head = add("prepare:"+pid, BOOK["preparation"][form], [pid], blank, [])
        if head and part["profile"] != "box" and form not in ("fabric", "coating"):
            head = add("contour:"+pid, "CONTOUR", [pid], part["size_mm"], [head], profile=part["profile"])
        for feature in groups[pid]:
            kind, values = feature["kind"], feature["values"]
            if form and form not in OPS[kind]["forms"]:
                issues.append(finding("FAIL", "FORM_MISMATCH", feature["id"], "Review process and stock form."))
            if kind in JOINS:
                continue
            if part["profile"] != "box" and kind in ("DRILL", "MILL"):
                issues.append(finding("INCOMPLETE", "NON_RECTANGULAR_ACCESS", feature["id"],
                                      "Check feature containment in the actual shape."))
            if blank:
                geometry(feature, blank, issues)
            head = add("feature:"+feature["id"], kind, [pid], blank, [head] if head else [], values, source=feature["source"])
        for edge, value in bands.get(pid, {}).items():
            if value:
                dims = part["size_mm"]
                head = add("band:"+pid+":"+edge, "EDGE_BAND", [pid], dims, [head],
                           dict(band_mm=value, length_mm=dims[1 if edge.startswith("u") else 0]))
        tails[pid] = add("inspect:"+pid, "INSPECT", [pid], part["size_mm"], [head] if head else [])

    for row in joins:
        owners = [row["part_id"], row["mate_id"]]
        if parts[owners[1]]["form"] and parts[owners[1]]["form"] not in OPS[row["kind"]]["forms"]:
            issues.append(finding("FAIL", "MATE_FORM_MISMATCH", row["id"], "Review the mate stock form."))
        key = add("feature:"+row["id"], row["kind"], owners, row["span_mm"], [tails[p] for p in owners],
                  row["values"], source=row["source"])
        for pid in owners:
            tails[pid] = key

    size = model["envelope_mm"]
    for item in model["accessories"]:
        owners = item["attached_to"]
        key = add("install:"+item["part_id"], "INSTALL", owners, size, [tails[p] for p in owners],
                  quantity=int(item["count"]), accessory_id=item["record_id"])
        for pid in owners:
            tails[pid] = key
    if len(parts) > 1 or model["accessories"]:
        if not size:
            issues.append(finding("INCOMPLETE", "ASSEMBLY_ENVELOPE", "assembly", "Declare the assembled envelope."))
        add("assembly", "ASSEMBLE", list(parts), size, tails.values())
        add("final", "INSPECT", list(parts), size, ["assembly"])
    subset(tolerances, steps, "tolerance")
    for key, value in tolerances.items():
        steps[key]["tolerance_mm"] = positive(value, "maximum absolute error")
    for edge in _items(request.get("precedence", []), 256, "precedence"):
        require(isinstance(edge, list) and len(edge) == 2 and edge[0] != edge[1]
                and all(isinstance(k, str) and k in steps for k in edge), "Invalid precedence pair")
        before, after = edge
        steps[after]["predecessors"] = sorted(set(steps[after]["predecessors"]) | {before})
    order, cycles = topological_order(steps)
    if cycles:
        issues.append(finding("FAIL", "PROCESS_PRECEDENCE_CYCLE", "route", "Review added precedence constraints."))
    status = verdict(issues)
    pin = fingerprint(dict(book=BOOK, request=request, source=source, model=model, operations=steps, order=order))
    routes = {pid: [] for pid in parts}
    for key in order:
        for pid in steps[key]["part_ids"]:
            routes[pid].append(key)
    return dict(LIMITS, **model, status=status, operations=list(steps.values()), order=order, by_part=routes,
                route_sha256=pin, next_call=dict(tool="i2p_process_check", repeat_original_inputs=True,
                                                 route_sha256=pin, executed=False) if order else None)


def verdict(issues):
    return "FAIL" if any(i["status"] == "FAIL" for i in issues) else "INCOMPLETE" if issues else "REVIEW"
