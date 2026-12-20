"""Desktop panel route. Explicit rectangular stock, bores, pockets and edge bands."""
from collections import defaultdict
from decimal import Decimal
import json
from pathlib import Path
from graphlib import TopologicalSorter, CycleError
import heapq

from calculations import BLANK, compare
from panel_contract import fields, finite, require
from panel_policy import EDGES
from .design import fingerprint
from .design_requirements import BASE
from .material_plan import code, exact, known_text

BOOK = json.loads(Path(__file__).with_name("process_catalog.json").read_text(encoding="utf-8"))
LIMITS = dict(BASE, schema_version=BOOK["schema_version"], limitations=BOOK["limitations"],
              cam="DISABLED", purchasing="DISABLED", physical_qualification="NOT_ESTABLISHED")
MAX_STEPS = 512


def dimensions(values):
    require(isinstance(values, list) and len(values) == 3, "Supply three ordered dimensions")
    return [finite(v, "span", 1e-8, 1000000) for v in values]


def finding(status, issue, target, action, **details):
    return dict(status=status, code=issue, target=target, action=action, **details)


def group_features(features, parts):
    require(len(features) <= 256, "Invalid features")
    groups, seen = defaultdict(list), set()
    for row in features:
        fields(row, ("id", "kind", "part_id", "source", "values"), (), "feature")
        key, kind, pid = code(row["id"]), row["kind"], row["part_id"]
        require(key not in seen and pid in parts, "Duplicate feature or unknown part")
        seen.add(key)
        known_text(row["source"])
        require(kind in ("DRILL", "MILL"), "Unsupported panel feature")
        exact(row["values"], BOOK["operations"][kind]["inputs"], "feature values")
        for name, value in row["values"].items():
            finite(value, name, 0 if name in ("u_mm", "v_mm") else 1e-8, 1e6)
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


def prepare(parts, bands, issues, calculations):
    jobs = []
    for pid, part in parts.items():
        u, v, _ = part["size_mm"]
        edges = bands[pid]
        exact(edges, EDGES, "band thicknesses")
        for key in EDGES:
            finite(edges[key], key, 0, 20)
        part.update(blank_mm=None, edge_basis="DECLARED")
        if edges["uMin"] + edges["uMax"] >= u or edges["vMin"] + edges["vMax"] >= v:
            issues.append(finding("FAIL", "NO_SUBSTRATE", pid, "Reduce edge builds or revise the panel."))
            continue
        jobs.append((pid, BLANK, dict(finished_u_mm=u, finished_v_mm=v, bands=edges)))
    for (pid, _, inputs), result in zip(jobs, calculations.run(jobs)):
        part, edges = parts[pid], inputs["bands"]
        for axis in ("u", "v"):
            size = result["blank_"+axis+"_mm"] + edges[axis+"Min"] + edges[axis+"Max"]
            compare(size, inputs["finished_"+axis+"_mm"], BLANK, pid + "." + axis)
        part["blank_mm"] = [result["blank_u_mm"], result["blank_v_mm"], part["size_mm"][2]]


def panel_route(request, calculations):
    rows = [dict(id=code(p["id"]), material_id=code(p["material_id"]), form="panel",
                 size_mm=dimensions(p["size_mm"]), source=known_text(p["source"]), profile="box")
            for p in request["parts"]]
    parts = {p["id"]: p for p in rows}
    require(0 < len(parts) == len(rows) <= 16, "Invalid part count or duplicate ID")
    size = dimensions(request["assembly_mm"])
    bands = request["bands"]
    exact(bands, parts, "band references")
    groups = group_features(request["features"], parts)
    issues, steps, tails = [], {}, {}
    prepare(parts, bands, issues, calculations)

    def add(key, kind, owners, size, parents, values=None, quantity=1, **extra):
        require(key not in steps and len(steps) < MAX_STEPS, "Duplicate operation or route exceeds 512 steps")
        materials = sorted({parts[k]["material_id"] for k in owners if parts[k]["material_id"]})
        steps[key] = dict(id=key, kind=kind, part_ids=owners, material_ids=materials, size_mm=size,
                          predecessors=sorted(set(parents)), quantity=quantity, values=values or {}, **extra)
        return key

    for pid, part in parts.items():
        blank = part["blank_mm"]
        hole_intersections(groups[pid], issues)
        head = add("prepare:"+pid, BOOK["preparation"]["panel"], [pid], blank, [])
        for feature in groups[pid]:
            kind = feature["kind"]
            if "panel" not in BOOK["operations"][kind]["forms"]:
                issues.append(finding("FAIL", "FORM_MISMATCH", feature["id"], "Review process and stock form."))
            if blank:
                geometry(feature, blank, issues)
            head = add("feature:"+feature["id"], kind, [pid], blank, [head],
                       feature["values"], source=feature["source"])
        for edge, value in bands[pid].items():
            if value:
                dims = part["size_mm"]
                head = add("band:"+pid+":"+edge, "EDGE_BAND", [pid], dims, [head],
                           dict(band_mm=value, length_mm=dims[1 if edge.startswith("u") else 0]))
        tails[pid] = add("inspect:"+pid, "INSPECT", [pid], part["size_mm"], [head])
    if len(parts) > 1:
        add("assembly", "ASSEMBLE", list(parts), size, tails.values())
        add("final", "INSPECT", list(parts), size, ["assembly"])
    model = dict(parts=rows, envelope_mm=size, accessories=[], upstream=None, issues=issues)
    # Stable operation IDs break ties between concurrently ready workshop steps.
    sequence = TopologicalSorter({key:row["predecessors"] for key,row in steps.items()})
    order = []
    try:
        sequence.prepare()
        ready = []
        while sequence.is_active():
            for key in sequence.get_ready():
                heapq.heappush(ready,key)
            order.append(heapq.heappop(ready))
            sequence.done(order[-1])
    except CycleError:
        issues.append(finding("FAIL", "PROCESS_PRECEDENCE_CYCLE", "route", "Review added precedence constraints."))
    status = verdict(issues)
    pin = fingerprint(dict(book=BOOK, request=request, source=None, model=model, operations=steps, order=order))
    routes = {pid: [] for pid in parts}
    for key in order:
        for pid in steps[key]["part_ids"]:
            routes[pid].append(key)
    return dict(LIMITS, **model, status=status, operations=list(steps.values()), order=order, by_part=routes,
                route_sha256=pin, next_call=dict(tool="i2p_process_check", repeat_original_inputs=True,
                                                 route_sha256=pin, executed=False) if order else None)


def verdict(issues):
    return "FAIL" if any(i["status"] == "FAIL" for i in issues) else "INCOMPLETE" if issues else "REVIEW"
