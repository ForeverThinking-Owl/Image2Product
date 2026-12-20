"""Verify deterministic desktop computations and bind their local provenance."""
from copy import deepcopy
from functools import lru_cache
import math
from pathlib import Path
import re
import sys

import engineering
from library import decode, encode, read, sha

VERSION = "1.0.0"
BEAM = "engineering.shelf_beam"
BLANK = "manufacturing.panel_blank"
OPENING = "geometry.even_openings"
METRICS = "manufacturing.panel_metrics"
MOTION = "geometry.box_motion"
CONTACT = "geometry.face_contacts"
ROW = "geometry.centered_row"
FIT = "engineering.interface_envelope"
NEST = "manufacturing.nesting_optimize"
REPLAY = "manufacturing.nesting_verify"
SWEEP = "geometry.sweep_matrix"
FLOOR = "engineering.floor_equilibrium"
GRAPH = "geometry.contact_graph"
LAYERS = "manufacturing.layered_assembly"
STRUCTURE = "geometry.member_layout"
PROJECTION = "geometry.rounded_sweep"

ROOT = Path(engineering.__file__).resolve().parent


def resource(name):
    pins = decode(read(ROOT.parent / "desktop.lock.json"))["resources"]
    return decode(read(ROOT / name, pins["engineering/" + name]))


METHODS = resource("methods.json")
UNITS = {k: spec["units"] for k, spec in METHODS.items()}
VERSIONS = {k: spec["version"] for k, spec in METHODS.items() if spec["version"] != VERSION}


class CalculationError(RuntimeError):
    """An incomplete check must not advance the journal."""

    def __init__(self, code, **context):
        super().__init__(code)
        self.context = context


def require(condition, code="INVALID_CALCULATION_RESULT", **context):
    if not condition:
        raise CalculationError(code, **context)


def digest(value):
    return sha(encode(value))


def valid_hash(value):
    return isinstance(value, str) and re.fullmatch("[a-f0-9]{64}", value)


def compare(actual, expected, algorithm, field="result"):
    """Tolerate only floating-point roundoff. Labels, array order and fields stay exact."""
    if isinstance(expected, dict):
        if isinstance(actual, dict) and actual.keys() == expected.keys():
            for k, v in expected.items():
                compare(actual[k], v, algorithm, field + "." + k)
            return
    elif isinstance(expected, list):
        if isinstance(actual, list) and len(actual) == len(expected):
            for i, v in enumerate(expected):
                compare(actual[i], v, algorithm, field + f"[{i}]")
            return
    elif type(expected) in (int, float):
        if type(actual) in (int, float) and abs(actual) <= sys.float_info.max:
            if math.isclose(actual, expected, rel_tol=1e-11, abs_tol=1e-12):
                return
            raise CalculationError("CALCULATION_RESULT_MISMATCH", algorithm=algorithm, field=field,
                                   expected=expected, received=actual)
    elif type(actual) is type(expected) and actual == expected:
        return
    raise CalculationError("CALCULATION_RESULT_MISMATCH", algorithm=algorithm, field=field)


def numeric(value):
    return type(value) in (float, int) and abs(value) <= sys.float_info.max


def check_contacts(boxes, rows):
    parts = {p["id"]: i for i, p in enumerate(boxes)}
    require(isinstance(rows, list))
    previous = (-1, -1)
    for row in rows:
        require(isinstance(row, dict) and set(row) == {"from", "to", "normal_axis", *UNITS[CONTACT]})
        a, b, axis = row["from"], row["to"], row["normal_axis"]
        require(isinstance(a, str) and isinstance(b, str) and a in parts and b in parts
                and parts[a] < parts[b] and previous < (parts[a], parts[b]) and axis in ("x", "y", "z"))
        previous = (parts[a], parts[b])
        pair = [boxes[i] for i in previous]
        plane = row["coordinate_mm"]
        require(numeric(plane) and all(min(abs(plane-p["origin_mm"][axis]),
                abs(plane-p["origin_mm"][axis]-p["size_mm"][axis])) <= 1e-7 for p in pair))
        bounds = row["face_bounds"]
        require(numeric(row["area_mm2"]) and row["area_mm2"] > 0
                and isinstance(bounds, list) and len(bounds) == 2)
        area = 1
        for dim, bound in zip("xyz".replace(axis, ""), bounds):
            require(isinstance(bound, dict) and set(bound) == {"axis", "min_mm", "max_mm"}
                    and bound["axis"] == dim and numeric(bound["min_mm"]) and numeric(bound["max_mm"])
                    and bound["min_mm"] < bound["max_mm"])
            compare(bound["min_mm"], max(p["origin_mm"][dim] for p in pair), CONTACT, "min_mm")
            compare(bound["max_mm"], min(p["origin_mm"][dim]+p["size_mm"][dim] for p in pair), CONTACT, "max_mm")
            area *= bound["max_mm"] - bound["min_mm"]
        require(math.isclose(area, row["area_mm2"], rel_tol=1e-11))


def check_fit(inputs, result):
    require(set(result) == {"fit", "load", *UNITS[FIT]})
    interval, margin = result["difference_mm"], result["fit_margin_mm"]
    if inputs["limits_mm"] is None:
        require(interval is None and margin is None and result["fit"] == "INCOMPLETE")
    else:
        require(isinstance(interval, list) and len(interval) == 2 and all(map(numeric, interval))
                and interval[0] <= interval[1] and numeric(margin)
                and result["fit"] == ("PASS" if margin >= 0 else "FAIL"))
    demand, reserve = result["demand_N"], result["reserve_N"]
    require((numeric(demand) and demand > 0) if inputs["forces_N"] else demand is None)
    if demand is None or inputs["capacity_N"] is None:
        require(reserve is None and result["load"] == "INCOMPLETE")
    else:
        require(numeric(reserve) and result["load"] == ("PASS" if reserve >= 0 else "FAIL"))


def check_motion(inputs, result):
    hits, poses = result.get("obstructions"), result.get("poses")
    motion = inputs["motion"]
    require(type(poses) is int and isinstance(hits, list)
            and all(type(i) is int and 0 < i < len(inputs["boxes"]) for i in hits)
            and hits == sorted(set(hits)))
    if "axis" in motion:
        require(set(result) == {"poses", "obstructions", "travel_mm"} and poses == 1)
        compare(result["travel_mm"], [motion["travel_mm"] if k == motion["axis"] else 0 for k in "xyz"],
                MOTION, "travel_mm")
    else:
        require(set(result) == {"poses", "obstructions", "angle_deg", "pivot_mm"} and poses == 9
                and type(result["angle_deg"]) is int and result["angle_deg"] == 90*motion["direction"])
        box = inputs["boxes"][0]
        edge = [motion["x_edge"], motion["y_edge"], 0]
        compare(result["pivot_mm"], [x+(sign+1)*length/2 for x,length,sign in
                                    zip(box["origin_mm"],box["size_mm"],edge)], MOTION, "pivot_mm")


def check_sweeps(inputs, result):
    count = len(inputs["offsets"])
    require(set(result) == {"outside","hits"} and all(isinstance(rows,list) and len(rows)==count
                                                     for rows in result.values()))
    for hits,outside in zip(result["hits"],result["outside"]):
        require(type(outside) is bool and isinstance(hits,list)
                and all(type(i) is int and 0<=i<len(inputs["obstacles"]) for i in hits)
                and sorted(set(hits))==hits and (not outside or inputs["workspace"] is not None))


def check_floor(inputs, result):
    cases = result.get("load_cases")
    require(result.get("scope")=="STATIC_TIPPING_AND_TRANSLATION" and result.get("production_release")=="NONE"
            and isinstance(cases,dict) and cases.keys()=={c["id"] for c in inputs["load_cases"]}
            and isinstance(result.get("support_polygon_mm"),list) and len(result["support_polygon_mm"])>=3)
    for row in cases.values():
        require(isinstance(row,dict) and row.get("tipping") in ("PASS","FAIL")
                and "minimum_edge_distance_mm" in row and (row["minimum_edge_distance_mm"] is None
                or numeric(row["minimum_edge_distance_mm"])))
        if inputs["friction_coefficient"] is None:
            require(row.get("sliding")=="INCOMPLETE" and "sliding_reserve_N" not in row)
        else:
            require(row.get("sliding") in ("PASS","FAIL") and numeric(row.get("sliding_reserve_N")))
        states = (row["tipping"],row["sliding"])
        require(row.get("status")==("FAIL" if "FAIL" in states else
                                   "INCOMPLETE" if "INCOMPLETE" in states else "WITHIN_ASSUMPTIONS"))
    states = [row["status"] for row in cases.values()]
    require(result.get("status")==("FAIL" if "FAIL" in states else
                                   "INCOMPLETE" if "INCOMPLETE" in states else "WITHIN_ASSUMPTIONS"))


def check_nesting(name, inputs, result):
    if name == NEST:
        require(result.get("schema_version")=="i2p-nesting/1.0" and result.get("production_release")=="NONE"
                and result.get("authority")=="ENGINEERING_DRAFT" and isinstance(result.get("optimization"),dict))
        if result.get("status")=="INCOMPLETE":
            require("blocking" in result and "sheets" not in result)
            return
        require(result.get("status")=="PASS" and isinstance(result.get("sheets"),list)
                and 1<=len(result["sheets"])<=len(inputs["pieces"]) and isinstance(result.get("strategy"),str))
    else:
        require(result.get("ok") is True)
    report = result.get("report")
    require(isinstance(report,dict) and report.get("ok") is True
            and isinstance(result.get("cut_sequence"),list) and isinstance(result.get("candidate_remnants"),list)
            and report.get("currency_code")==inputs["currency_code"]
            and isinstance(report.get("piece_placements"),dict)
            and report["piece_placements"].keys()=={p["id"] for p in inputs["pieces"]}
            and isinstance(report.get("stock_option_usage"),dict)
            and report["stock_option_usage"].keys()<={p["stock_id"] for p in inputs["stock_options"]}
            and report.get("pieces")==len(inputs["pieces"])
            and report.get("sheets")==len((result if name==NEST else inputs)["sheets"])
            and report.get("cut_count")==len(result["cut_sequence"]))


def check_layout(inputs, result):
    if set(result) == {"geometry_error"}:
        require(isinstance(result["geometry_error"], str) and result["geometry_error"])
        return
    if set(result) == {"missing_parameters"}:
        missing = result["missing_parameters"]
        require(isinstance(missing, list) and missing and all(isinstance(k, str) and k for k in missing))
        return
    require(set(result) == {"parts", "envelope_mm", "contacts", "components", "reachable_ids",
                            "ground_ids", "clearances"})
    definition = inputs["definition"]
    expected = {m["id"] for m in definition["members"]}
    parts = result["parts"]
    require(isinstance(parts, list) and len(parts) == len(expected) and {p["id"] for p in parts} == expected)
    compare(result["envelope_mm"], dict(zip("xyz", [inputs["values_mm"][key]
            for key in ("width", "depth", "height")])), STRUCTURE, "envelope_mm")
    for part in parts:
        require(set(part) == {"id", "origin_mm", "size_mm"})
        for field in ("origin_mm", "size_mm"):
            vector = part[field]
            require(set(vector) == set("xyz") and all(numeric(v) for v in vector.values()))
        require(min(part["size_mm"].values()) > 0)
        for axis, length in result["envelope_mm"].items():
            start = part["origin_mm"][axis]
            require(-1e-7 <= start and start + part["size_mm"][axis] <= length + 1e-7)
    check_contacts(parts, result["contacts"])
    groups = result["components"]
    require(isinstance(groups, list) and all(isinstance(g, list) and g for g in groups)
            and sorted(k for g in groups for k in g) == sorted(expected))
    ground, reached = result["ground_ids"], result["reachable_ids"]
    require(isinstance(ground, list) and isinstance(reached, list) and set(ground) <= set(reached) <= expected)
    require(reached == sorted(set(reached)))
    require(ground == [p["id"] for p in parts if abs(p["origin_mm"]["z"]) <= 1e-7])
    gaps = result["clearances"]
    require(isinstance(gaps, list) and len(gaps) == len(definition["clearances"]))
    by_id = {p["id"]: p for p in parts}
    for gap, request in zip(gaps, definition["clearances"]):
        require(all(gap[k] == request[k] for k in ("from", "to", "axis"))
                and numeric(gap["actual_mm"]) and numeric(gap["minimum_mm"]))
        first, second = by_id[gap["from"]], by_id[gap["to"]]
        axis = gap["axis"]
        compare(gap["actual_mm"], math.fsum([second["origin_mm"][axis], -first["origin_mm"][axis],
                                            -first["size_mm"][axis]]), STRUCTURE, "actual_mm")


def check_result(name, inputs, result):
    if name == "engineering.beam_sizing_ratios":
        require(set(result)==set(UNITS[name]) and all(numeric(x) and x>0 for x in result.values()))
        compare(result["thickness_factor"]*result["span_factor"],1,name)
        compare(result["depth_factor"],inputs["deflection_mm"]/inputs["limit_mm"],name)
        compare(result["thickness_factor"]**3,result["depth_factor"],name)
    elif name == GRAPH:
        nodes = set(inputs["nodes"])
        groups = result.get("components")
        degree = result.get("degree")
        require(isinstance(groups,list) and all(isinstance(g,list) and g for g in groups)
                and sorted(n for g in groups for n in g)==sorted(nodes)
                and isinstance(degree,dict) and set(degree)==nodes
                and all(type(n) is int and 0<=n<len(nodes) for n in degree.values())
                and sum(degree.values())==2*len(inputs["edges"])
                and result.get("connected") is (len(groups)==1)
                and result.get("cycle_rank")==len(inputs["edges"])-len(nodes)+len(groups)
                and isinstance(result.get("bridges"),list) and isinstance(result.get("articulation_nodes"),list))
    elif name == LAYERS:
        parts = result.get("instances")
        expected = {p["id"]:p for p in inputs["instances"]}
        require(isinstance(parts,list) and all(isinstance(p,dict) for p in parts)
                and len(parts)==len(expected) and {p.get("id") for p in parts}==expected.keys()
                and type(result.get("solid_count")) is int and isinstance(result.get("contacts"),list))
        def vector(v,positive=False):
            require(isinstance(v,dict) and set(v)==set("xyz") and all(numeric(x) for x in v.values())
                    and (not positive or min(v.values())>0))
        count = len(inputs["base"])
        for part in parts:
            original = expected[part["id"]]
            compare({k:part.get(k) for k in original},original,name,"instance")
            layers = part.get("layers")
            section = inputs["sections"][part["component"]]
            require(isinstance(layers,list) and len(layers)==1+len(section["thicknesses_mm"]))
            count += len(layers)
            for box in [part,*layers]:
                require(isinstance(box,dict))
                vector(box.get("size_mm"),True)
                vector(box.get("origin_mm"))
            compare(list(layers[0]["size_mm"][k] for k in "xyz"),section["core_mm"],name,"core_mm")
        require(count==result["solid_count"])
        vector(result.get("origin_mm"))
        vector(result.get("envelope_mm"),True)
        boxes = [*inputs["base"],*parts]
        for axis in "xyz":
            start = min(p["origin_mm"][axis] for p in boxes)
            end = max(p["origin_mm"][axis]+p["size_mm"][axis] for p in boxes)
            compare(result["origin_mm"][axis],start,name,"origin_mm")
            compare(result["envelope_mm"][axis],end-start,name,"envelope_mm")
        check_contacts(boxes, result["contacts"])
    elif name == PROJECTION:
        require(set(result) == set(UNITS[name]) and all(numeric(v) for v in result.values()))
        require(0 <= result["peak_deg"] <= inputs["end_deg"]
                and result["maximum_mm"] >= result["endpoint_mm"] >= inputs["radius_mm"])
    elif name == STRUCTURE:
        check_layout(inputs, result)
    elif name in (NEST,REPLAY):
        check_nesting(name, inputs, result)
    elif name == SWEEP:
        check_sweeps(inputs, result)
    elif name == FLOOR:
        check_floor(inputs, result)
    elif name == MOTION:
        check_motion(inputs, result)
    elif name == CONTACT:
        require(set(result) == {"authority", "note", "contacts"} and result["authority"] == "CALCULATED"
                and isinstance(result["note"], str))
        check_contacts(inputs["parts"], result["contacts"])
    elif name == ROW:
        points = result.get("positions_mm")
        require(set(result) == {"positions_mm"} and isinstance(points, list) and len(points) == inputs["count"]
                and all(numeric(x) and 0 <= x <= inputs["span_mm"] for x in points)
                and math.isclose(points[0] + points[-1], inputs["span_mm"], rel_tol=1e-11)
                and all(math.isclose(b-a, inputs["pitch_mm"], rel_tol=1e-11) for a,b in zip(points,points[1:])))
    elif name == FIT:
        check_fit(inputs, result)
    else:
        for field in UNITS[name]:
            require(numeric(result.get(field)) and result[field] >= 0)
        if name == BEAM:
            require(isinstance(result.get("assumptions"), list) and result.get("release") == "NONE" and
                    result.get("authority") == "ENGINEERING_ESTIMATE")
        if name in (OPENING, BLANK):
            require(all(result[key] > 0 for key in UNITS[name]))


@lru_cache(maxsize=1)
def implementation_id():
    """Identify the local algorithms, assumptions, units and validation code in this process."""
    files = {p.name: sha(p.read_bytes()) for p in ROOT.iterdir() if p.suffix in (".py", ".json")}
    files["validation"] = sha(Path(__file__).read_bytes())
    return digest(files)


@lru_cache(maxsize=1)
def knowledge_catalog():
    try:
        catalog = resource("knowledge.json")
    except (KeyError, ValueError, OSError) as exc:
        raise CalculationError("CALCULATION_KNOWLEDGE") from exc
    require(METHODS.keys() == engineering.TOOLS.keys(), "CALCULATION_INVENTORY")
    linked = set()
    ids = set()
    for entry in catalog["entries"]:
        require(entry["id"] not in ids, "DUPLICATE_KNOWLEDGE")
        ids.add(entry["id"])
        linked.update(entry["algorithms"])
    require(linked == METHODS.keys(), "CALCULATION_KNOWLEDGE")
    return catalog


def receipt(name, inputs):
    """Canonicalize through the project encoding to detach inputs and results from mutable models."""
    require(name in METHODS, "UNSUPPORTED_CALCULATION", algorithm=name)
    spec = METHODS[name]
    try:
        payload = encode(inputs)
        args = decode(payload)
        value = engineering.evaluate(name, args, spec["inputs"])
        result = decode(encode(value))
        check_result(name, args, result)
    except (ValueError, KeyError, IndexError, TypeError, ArithmeticError, RecursionError) as exc:
        raise CalculationError("INVALID_CALCULATION", algorithm=name, detail=str(exc)[:160]) from exc
    return dict(algorithm=name, version=spec["version"], input_sha256=sha(payload),
                result_sha256=digest(result), result=result, units=dict(spec["units"]),
                backend={"kind": "python_stdlib"}, assumptions=deepcopy(spec["assumptions"]),
                source=spec["source"], knowledge_ids=[entry["id"] for entry in knowledge_catalog()["entries"]
                                                     if name in entry["algorithms"]])


def compute(name, inputs):
    return receipt(name, inputs)["result"]
