"""Versioned Core client. Configuration belongs to the operator, never a project or tool call."""
from http.client import HTTPConnection, HTTPException, RemoteDisconnected
import math
import os
import re
import sys
from time import monotonic

from library import decode, encode, sha

API = "i2p-calculation/1"
SERVICE = "i2p-service/1"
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
VERSIONS = {NEST: "1.0.1"}
UNITS = {
    "engineering.beam_sizing_ratios": {"thickness_factor": "1", "depth_factor": "1", "span_factor": "1"},
    "geometry.contact_graph": {"degree": "count", "cycle_rank": "count"},
    "manufacturing.layered_assembly": {"origin_mm": "mm", "envelope_mm": "mm", "solid_count": "count"},
    PROJECTION: {"endpoint_mm":"mm", "maximum_mm":"mm", "peak_deg":"deg"},
    STRUCTURE: {"parts": "mm", "clearances": "mm"},
    NEST: {"sheets": "mm", "areas": "mm²", "total_material_cost": "currency_code"},
    REPLAY: {"cut_sequence": "mm", "areas": "mm²", "total_material_cost": "currency_code"},
    SWEEP: {"hits": "index", "outside": "boolean"},
    FLOOR: {"resultant_N": "N", "moment_N_mm": "N·mm", "minimum_edge_distance_mm": "mm", "sliding_reserve_N": "N", "support_polygon_mm": "mm"},
    MOTION: {"poses": "1", "travel_mm": "mm", "pivot_mm": "mm", "angle_deg": "deg"},
    CONTACT: {"coordinate_mm": "mm", "face_bounds": "mm", "area_mm2": "mm²"},
    ROW: {"positions_mm": "mm"},
    FIT: {"difference_mm": "mm", "fit_margin_mm": "mm", "demand_N": "N", "reserve_N": "N"},
    OPENING: {"value_mm": "mm"},
    BLANK: {"blank_u_mm": "mm", "blank_v_mm": "mm"},
    BEAM: {"second_moment_mm4": "mm⁴", "uniform_load_N_per_mm": "N/mm",
           "max_deflection_mm": "mm", "max_bending_stress_MPa": "MPa"},
    METRICS: {"face_area_mm2": "mm²", "perimeter_mm": "mm", "volume_mm3": "mm³", "mass_kg": "kg"},
}
LIMIT = 2 * 1024 * 1024


class CalculationError(RuntimeError):
    """An incomplete check must not advance the journal."""

    def __init__(self, code, **context):
        super().__init__(code)
        self.context = context


def require(condition, code="CORE_INVALID_RESPONSE", **context):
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
            raise CalculationError("CORE_RESULT_MISMATCH", algorithm=algorithm, field=field,
                                   expected=expected, received=actual)
    elif type(actual) is type(expected) and actual == expected:
        return
    raise CalculationError("CORE_RESULT_MISMATCH", algorithm=algorithm, field=field)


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


class CoreClient:
    def __init__(self, url, mode):
        match = re.fullmatch(r"http://(?:127\.0\.0\.1|localhost):([1-9][0-9]{0,4})/?", url)
        require(match and int(match[1]) <= 65535 and mode == "http", "CORE_INVALID_CONFIGURATION")
        self.port = int(match[1])
        self.mode = mode
        self.instance = None
        self.expected_engine = os.environ.get("I2P_CORE_SHA256")
        require(self.expected_engine is None or valid_hash(self.expected_engine), "CORE_INVALID_CONFIGURATION")
        self.service = None

    def request(self, path, payload=None, *, timeout=4, limit=LIMIT, retry=True):
        # A fixed numeric loopback address bypasses DNS, environment proxies and redirects.
        remaining = self.deadline - monotonic()
        require(remaining > 0, "CORE_UNAVAILABLE")
        conn = HTTPConnection("127.0.0.1", self.port, timeout=min(remaining, timeout))
        try:
            headers = {"X-I2P-Instance": self.instance} if self.instance else {}
            if payload is None:
                conn.request("GET", path, headers=headers)
            else:
                body = encode(payload)
                require(len(body) <= self.max_bytes, "CORE_INPUT_LIMIT")
                conn.request("POST", path, body, {**headers, "Content-Type": "application/json"})
            response = conn.getresponse()
            require(response.status == 200, "CORE_HTTP_ERROR", status=response.status)
            require(response.headers.get_content_type() == "application/json" and
                    response.length is not None and 0 < response.length <= limit and
                    "Content-Encoding" not in response.headers and "Transfer-Encoding" not in response.headers)
            data = response.read()
            require(monotonic() <= self.deadline, "CORE_UNAVAILABLE")
            value = decode(data)
            encode(value)  # Reject non-finite numbers and invalid Unicode.
            require(isinstance(value,dict) and value.get("api") == API, "CORE_PROTOCOL_MISMATCH")
            return value
        except CalculationError:
            raise
        except (ConnectionResetError, ConnectionRefusedError, BrokenPipeError, RemoteDisconnected, TimeoutError) as exc:
            # Only stateless batches may be replayed once within the original deadline.
            if retry and path=="/api/v1/batch" and monotonic()<self.deadline:
                conn.close()
                return self.request(path,payload,timeout=timeout,limit=limit,retry=False)
            raise CalculationError("CORE_UNAVAILABLE") from exc
        except (OSError, HTTPException):
            raise CalculationError("CORE_UNAVAILABLE") from None
        except (ValueError, OverflowError, RecursionError):
            raise CalculationError("CORE_INVALID_RESPONSE") from None
        finally:
            conn.close()

    def connect(self):
        # Pin the instance before reading any capability or submitting a job.
        self.deadline = monotonic() + 15
        state = self.request("/api/v1/ready", timeout=4, limit=4096)
        instance = state.get("instance")
        idle = state.get("idle_seconds")
        require(state.get("service") == SERVICE and state.get("status") == "READY"
                and isinstance(instance, str) and re.fullmatch("[a-f0-9]{32}", instance)
                and (self.instance is None or instance == self.instance)
                and "idle_seconds" in state and (idle is None or type(idle) is int and 5 <= idle <= 86400)
                and type(state.get("cad_enabled")) is bool, "CORE_NOT_READY")
        self.engine = state.get("engine_sha256")
        require(valid_hash(self.engine) and self.expected_engine in (None, self.engine), "CORE_IDENTITY_MISMATCH")
        self.instance = instance
        health = self.request("/health", limit=4096)
        require(health.get("status") == "OK", "CORE_NOT_READY")
        caps = self.request("/api/v1/capabilities")
        require(caps.get("service") == SERVICE, "CORE_PROTOCOL_MISMATCH")
        require(caps.get("engine_sha256") == self.engine, "CORE_IDENTITY_MISMATCH")
        self.service = SERVICE
        self.knowledge_sha256 = caps.get("knowledge_sha256")
        self.native_version = caps.get("native_version")
        self.max_bytes = caps.get("max_request_bytes")
        size = caps.get("max_batch")
        require(caps.get("calculation_only") is True and caps.get("project_sessions") is False and
                caps.get("production_release") == "NONE" and caps.get("machine_execution") == "DISABLED" and
                valid_hash(self.engine) and type(size) is int and 1 <= size <= 32 and
                type(self.max_bytes) is int and 0 < self.max_bytes <= 262144 and
                isinstance(caps.get("algorithms"), list), "CORE_INCOMPATIBLE")
        methods = {}
        for row in caps["algorithms"]:
            require(isinstance(row, dict) and isinstance(row.get("id"), str) and row["id"] not in methods)
            methods[row["id"]] = row
        self.methods = methods
        self.batch_size = size

    def require_methods(self, names):
        if not hasattr(self, "methods"):
            self.connect()
        for name in names:
            method = self.methods.get(name, {})
            require(name in UNITS and method.get("version") == VERSIONS.get(name, VERSION), "CORE_VERSION_MISMATCH", algorithm=name)
            require(method.get("availability") in ("PYTHON", "NATIVE_CONFIGURED"),
                    "CORE_BACKEND_UNAVAILABLE", algorithm=name)

    def batches(self, requests):
        # Nested cutting trees can hit the encoded-byte limit before the item count.
        chunk = []
        size = len(encode(dict(items=[])))
        for job in requests:
            cost = len(encode(job))
            # Keep multi-box and cut-tree requests small even on a 32-item service.
            heavy = job["algorithm"] in (SWEEP,NEST,REPLAY)
            count = min(self.batch_size,8) if heavy else self.batch_size
            limit = min(self.max_bytes,16384) if heavy else self.max_bytes
            if chunk and (len(chunk)>=count or size+1+cost>limit):
                yield chunk
                chunk = []
                size = len(encode(dict(items=[])))
            size += cost + bool(chunk)
            chunk.append(job)
        if chunk:
            yield chunk

    def calculate(self, jobs):
        """One capability snapshot and deadline across all phases of this proposal."""
        requests = [dict(algorithm=name, version=VERSIONS.get(name, VERSION), inputs=inputs) for name, inputs in jobs]
        self.require_methods(job["algorithm"] for job in requests)
        receipts = []
        for chunk in self.batches(requests):
            batch = self.request("/api/v1/batch", dict(items=chunk))
            items = batch.get("items")
            require(isinstance(items, list) and len(items) == len(chunk))
            for job, reply in zip(chunk, items):
                route = self.methods[job["algorithm"]]["availability"]
                receipts.append(self.verify(job, reply, route))
            require(batch.get("status") == "SUCCESS")
        return receipts

    def verify(self, job, reply, route):
        name, inputs = job["algorithm"], job["inputs"]
        require(isinstance(reply, dict) and reply.get("api") == API)
        require(reply.get("status") == "SUCCESS", "CORE_CALCULATION_FAILED", algorithm=name)
        require(reply.get("algorithm") == name and reply.get("version") == job["version"] and
                reply.get("engine_sha256") == self.engine and reply.get("input_sha256") == digest(inputs) and
                reply.get("production_release") == "NONE", "CORE_IDENTITY_MISMATCH", algorithm=name)
        result, backend = reply.get("result"), reply.get("backend")
        require(isinstance(result, dict) and reply.get("result_sha256") == digest(result) and
                reply.get("units") == UNITS[name] and isinstance(backend, dict) and
                isinstance(reply.get("knowledge_ids"), list) and isinstance(reply.get("assumptions"), list))
        if route == "PYTHON":
            require(backend.get("kind") == "python_stdlib", "CORE_BACKEND_MISMATCH", algorithm=name)
        else:
            require(backend.get("kind") == "native_cpp" and valid_hash(backend.get("binary_sha256")) and
                    isinstance(self.native_version, str) and backend.get("version") == self.native_version,
                    "CORE_BACKEND_MISMATCH", algorithm=name)
        try:
            check_result(name, inputs, result)
        except (KeyError,ValueError,IndexError,TypeError,ArithmeticError) as exc:
            raise CalculationError("CORE_INVALID_RESPONSE",algorithm=name) from exc
        return {k: reply[k] for k in ("algorithm", "version", "input_sha256", "result_sha256", "result",
                                      "units", "backend", "assumptions", "knowledge_ids", "source") if k in reply}


def configured():
    return CoreClient(os.environ.get("I2P_CORE_URL", "http://127.0.0.1:8765"),
                      os.environ.get("I2P_CORE_MODE", "http"))


def knowledge_catalog():
    client = configured()
    client.connect()
    require(valid_hash(client.knowledge_sha256), "CORE_KNOWLEDGE_UNAVAILABLE")
    response = client.request("/api/v1/knowledge")
    catalog = response.get("catalog")
    require(isinstance(catalog, dict) and response.get("engine_sha256") == client.engine
            and digest(catalog) == response.get("catalog_sha256") == client.knowledge_sha256
            and isinstance(catalog.get("catalog_version"), str)
            and isinstance(catalog.get("entries"), list)
            and all(isinstance(row, dict) and isinstance(row.get("id"), str) for row in catalog["entries"]),
            "CORE_KNOWLEDGE_MISMATCH")
    return catalog


def compute(name, inputs):
    """One isolated concept or geometry calculation without a panel journal."""
    row, = configured().calculate([(name, inputs)])
    return row["result"]
