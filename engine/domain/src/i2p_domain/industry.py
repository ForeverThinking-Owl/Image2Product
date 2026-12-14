"""Industry routes over explicit parts, joints, demands and acceptance evidence."""
from collections import defaultdict

from i2p_math.contracts import finite, require, vector
from i2p_math.execution import execute_standard
from i2p_math.interface_envelope import ALGORITHM
from i2p_math.manufacturing.layers import identifier
from .components import assemble
from .design import fingerprint
from .discovery import _fields, _items, _name

VERSION = "i2p-industry/1.0"
EDGES = ("top", "right", "bottom", "left")


def positive(value):
    return finite(value, "positive input", 1e-6, 1e8)


def interval(value, deviation):
    return dict(nominal_mm=value, plus_minus_mm=deviation)


def panels(request):
    recipe = request["recipe"]
    model = assemble([], recipe)
    parts = {}
    for item in model["instances"]:
        section = recipe["components"][item["component"]]
        material = section["core_material"]
        require(section["profile"]["type"] == "box" and not section["layers"]
                and recipe["materials"][material]["kind"] == "RIGID", "Use bare rectangular rigid panels")
        parts[item["id"]] = dict(material=material, size_mm=item["size_mm"], origin_mm=item["origin_mm"])
    joints = []
    for row in model["contacts"]:
        bounds = row["face_bounds"]
        center = {b["axis"]: (b["min_mm"]+b["max_mm"])/2 for b in bounds}
        center[row["normal_axis"]] = row["coordinate_mm"]
        joints.append(dict(id="J"+str(len(joints)+1), parts=[row["from"], row["to"]],
                           method="PIN", center_mm=center, contact=row))
    require(joints and len(joints) <= 96, "Expected 1 to 96 panel interfaces")
    return parts, joints


def patterns(request):
    parts, joints, used = {}, [], set()
    allowance = positive(request["allowance_mm"])
    for row in _items(request["pieces"], 32, "pattern pieces"):
        _fields(row, ("id", "material", "size_mm"), (), "pattern piece")
        key = identifier(row["id"])
        require(key not in parts, "Repeated piece ID")
        size = vector(row["size_mm"], 2, "stitch rectangle", 0.1, 100000)
        parts[key] = dict(material=_name(row["material"], "fabric", 240), size_mm=size,
                          cut_mm=[s+2*allowance for s in size])
    require(len(parts) >= 2, "Supply at least two pattern pieces")
    for row in _items(request.get("seams", []), 64, "seams"):
        _fields(row, ("id", "edges"), ("opening_mm",), "seam")
        keys, lengths = [], []
        for end in _items(row["edges"], 2, "seam edges"):
            _fields(end, ("piece", "edge"), (), "pattern edge")
            key, edge = identifier(end["piece"]), end["edge"]
            require(key in parts and edge in EDGES and (key, edge) not in used, "Unknown or reused edge")
            used.add((key, edge))
            keys.append(key)
            lengths.append(parts[key]["size_mm"][EDGES.index(edge) % 2])
        require(len(set(keys)) == 2, "Pair two different pieces")
        opening = positive(row["opening_mm"]) if "opening_mm" in row else 0
        require(opening < min(lengths), "Opening must leave a stitched segment")
        joints.append(dict(id=identifier(row["id"]), parts=keys, method="SEAM", edges=row["edges"],
                           lengths_mm=lengths, opening_mm=opening, allowance_mm=allowance))
    return parts, joints


def service(request, parts, index):
    forces, paths, names = defaultdict(list), [], set()
    for load in _items(request.get("loads", []), 64, "service demands"):
        _fields(load, ("id", "from", "support", "path", "force_N", "source"), (), "load")
        key = identifier(load["id"])
        node = identifier(load["from"])
        require(key not in names and node in parts, "Duplicate load or unknown starting part")
        names.add(key)
        path = [node]
        _name(load["source"], "load basis", 240)
        for joint in _items(load["path"], 64, "force path"):
            require(identifier(joint) in index and node in index[joint]["parts"], "Disconnected load path")
            a, b = index[joint]["parts"]
            node = b if a == node else a
            require(node not in path, "Cyclic load path")
            path.append(node)
            forces[joint].append(positive(load["force_N"]))
        require(len(path) > 1 and node == load["support"], "Path must end at its specified support")
        paths.append(dict(load, sequence=path))
    return forces, paths


def process(parts, joints, panel):
    steps = []

    def add(action, target, after, **details):
        key = "OP"+str(len(steps)+1)
        steps.append(dict(id=key, action=action, target=target, after=after, **details))
        return key

    cut = {k: add("CUT_PANEL" if panel else "CUT_PATTERN", k, [],
                  size_mm=v.get("cut_mm", v["size_mm"]), material=v["material"]) for k, v in parts.items()}
    assembled = []
    for joint in joints:
        key = joint["id"]
        inputs = [cut[p] for p in joint["parts"]]
        if panel:
            prepared = add("MARK_AND_BORE", key, inputs, center_mm=joint["center_mm"],
                           hole_mm=joint["rule"].get("hole_mm"))
            assembled.append(add("FIT_PIN", key, [prepared]))
        else:
            assembled.append(add("STITCH", key, inputs, leave_open_mm=joint["opening_mm"]))
    if not panel:
        for joint in joints:
            if joint["opening_mm"]:
                turn = add("TURN", joint["id"], assembled)
                fill = add("FILL", joint["id"], [turn])
                assembled = [add("CLOSE_OPENING", joint["id"], [fill])]
    add("INSPECT", "assembly", assembled or list(cut.values()))
    return steps


def plan(request, source=None):
    _fields(request, ("industry", "source"), ("recipe", "pieces", "seams", "allowance_mm",
            "rule", "overrides", "loads", "target_id"), "industry design")
    _name(request["source"], "design source", 240)
    industry = request["industry"]
    require(industry in ("panel", "plush"), "Choose panel or plush")
    panel = industry == "panel"
    if source:
        target = _name(request.get("target_id"), "selected subject")
        require(source["recognition_sha256"] and any(s["id"] == target and s["admitted"] for s in source["subjects"])
                and (source["selection"] == [target] or not source["selection"] and len(source["subjects"]) == 1),
                "Select one admitted recognized subject")
    else:
        require("target_id" not in request, "A subject requires its archived run")
    required = {"recipe"} if panel else {"pieces", "allowance_mm"}
    forbidden = {"pieces", "allowance_mm", "seams"} if panel else {"recipe"}
    require(required <= request.keys() and not forbidden.intersection(request), "Mixed or missing industry geometry")
    parts, joints = panels(request) if panel else patterns(request)
    index = {row["id"]: row for row in joints}
    require(len(index) == len(joints), "Repeated connection ID")
    overrides = request.get("overrides", {})
    _fields(overrides, (), index, "joint overrides")
    forces, loads = service(request, parts, index)
    checks, fits, gaps = [], [], []

    def check(target, metric, actual, limit, passed, basis):
        checks.append(dict(target=target, metric=metric, actual=actual, limit=limit,
                           status="PASS" if passed else "FAIL", source=basis))

    def need(target, field, action):
        gaps.append(dict(target=target, field=field, action=action))
        checks.append(dict(target=target, metric=field, status="INCOMPLETE", action=action))

    base = request.get("rule", {})
    fields = (("hole_mm", "pin_mm", "hole_pm_mm", "pin_pm_mm", "clearance_mm", "edge_margin_mm")
              if panel else ("length_pm_mm", "max_mismatch_mm", "min_allowance_mm", "min_opening_mm"))
    keys = (*fields, "capacity_N", "source")
    _fields(base, (), keys, "joint rule")
    if not panel:
        paired = {(e["piece"], e["edge"]) for j in joints for e in j["edges"]}
        for k in parts:
            for edge in EDGES:
                if (k, edge) not in paired:
                    need(k, edge, "Pair this edge with another pattern edge")
        openings = [j for j in joints if j["opening_mm"]]
        if not openings:
            need("assembly", "opening_mm", "Declare a turning opening on one seam")
        else:
            check("assembly", "turn_openings", len(openings), 1, len(openings) == 1, "Single fill route")
        reached = {next(iter(parts))}
        for _ in parts:
            for j in joints:
                if reached.intersection(j["parts"]):
                    reached.update(j["parts"])
        if len(paired) == 4*len(parts) or len(reached) == len(parts):
            check("assembly", "connected_pieces", len(reached), len(parts), len(reached) == len(parts), "Seam graph")
    if not loads:
        need("assembly", "loads", "Supply simultaneous loads in N, their source, paths and supports")
    for joint in joints:
        key = joint["id"]
        override = overrides.get(key, {})
        _fields(override, (), keys, "joint rule override")
        if override:
            _name(override.get("source"), "override source", 240)
        rule = {**base, **override}
        joint["rule"] = rule
        joint["basis"] = "PROPOSED" if panel else "DECLARED_PAIR"
        joint["sources"] = {field: (override if field in override else base).get("source")
                            for field in rule if field != "source"}
        if any(v is None for v in joint["sources"].values()) and "source" in rule:
            need(key, "rule.source", "Identify the source of the inherited rule inputs")
        if not forces[key]:
            need(key, "load_path", "Declare the service demand through this joint")
        missing = [field for field in keys if field not in rule]
        for field in missing:
            need(key, field, "Supply "+field+" in the joint rule or a sourced override")
        if "source" in rule:
            _name(rule["source"], "rule source", 240)
        if "capacity_N" in rule:
            positive(rule["capacity_N"])
        first = second = limits = None
        if panel and not set(missing).intersection(fields[:-1]):
            first = interval(rule["hole_mm"], rule["hole_pm_mm"])
            second = interval(rule["pin_mm"], rule["pin_pm_mm"])
            limits = rule["clearance_mm"]
        if panel and {"hole_mm", "hole_pm_mm", "edge_margin_mm"} <= rule.keys():
            span = min(b["max_mm"]-b["min_mm"] for b in joint["contact"]["face_bounds"])
            minimum = finite(rule["edge_margin_mm"], "edge margin", 0, 1e6)
            width = positive(rule["hole_mm"])+finite(rule["hole_pm_mm"], "hole deviation", 0, 1e6)
            margin = (span-width)/2
            check(key, "min_edge_margin_mm", margin, minimum, margin >= minimum, rule.get("source"))
        if not panel:
            if "length_pm_mm" in rule and "max_mismatch_mm" in rule:
                first, second = [interval(v, rule["length_pm_mm"]) for v in joint["lengths_mm"]]
                delta = finite(rule["max_mismatch_mm"], "mismatch", 0, 1e6)
                limits = [-delta, delta]
            for field, dim in (("min_allowance_mm", "allowance_mm"), ("min_opening_mm", "opening_mm")):
                if field not in rule:
                    continue
                minimum = positive(rule[field])
                if dim == "allowance_mm" or joint[dim]:
                    check(key, field, joint[dim], minimum, joint[dim] >= minimum, rule.get("source"))
        result = execute_standard(ALGORITHM, dict(first=first, second=second, limits_mm=limits,
                                  forces_N=forces[key], capacity_N=rule.get("capacity_N")))["result"]
        if result["fit"] != "INCOMPLETE":
            fits.append(dict(target=key, first=first, second=second, limits_mm=limits,
                             difference_mm=result["difference_mm"], margin_mm=result["fit_margin_mm"]))
            check(key, "clearance_mm" if panel else "seam_mismatch_mm", result["difference_mm"], limits,
                  result["fit"] == "PASS", rule.get("source"))
        joint.update(demand_N=result["demand_N"], reserve_N=result["reserve_N"])
        if result["load"] != "INCOMPLETE":
            check(key, "max_force_N", result["demand_N"], rule["capacity_N"],
                  result["load"] == "PASS", rule.get("source"))
    failed = sum(c["status"] == "FAIL" for c in checks)
    result = dict(ok=True, schema_version=VERSION, industry=industry, source=request["source"],
                  status="FAIL" if failed else "INCOMPLETE" if gaps else "PASS",
                  parts=parts, connections=joints, loads=loads, tolerances=fits,
                  operations=process(parts, joints, panel), criteria=checks, missing=gaps,
                  failed=failed, algorithm=ALGORITHM, production_release="NONE", machine_execution="DISABLED",
                  limitations=["Declared simultaneous forces only. No equilibrium, moments or stability analysis.",
                               "Operation dependencies do not verify access, tooling or collision-free assembly.",
                               "Centered pin fit only. No drilling depth or strength qualification." if panel else
                               "Flat rectangular stitch lines. No drape, fill volume or toy safety qualification."])
    result["plan_sha256"] = fingerprint(dict(request=request, source=source, result=result))
    return result
