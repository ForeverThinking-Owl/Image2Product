"""Versioned Core client. Configuration belongs to the operator, never a project or tool call."""
from http.client import HTTPConnection, HTTPException
import math
import os
import re
import sys
from time import monotonic

from library import decode, encode, sha

API = "i2p-calculation/1"
VERSION = "1.0.0"
BEAM = "engineering.shelf_beam"
BLANK = "manufacturing.panel_blank"
OPENING = "geometry.even_openings"
METRICS = "manufacturing.panel_metrics"
UNITS = {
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


class CoreClient:
    def __init__(self, url, mode):
        match = re.fullmatch(r"http://(?:127\.0\.0\.1|localhost):([1-9][0-9]{0,4})/?", url)
        require(match and int(match[1]) <= 65535 and mode in ("compare", "http"), "CORE_INVALID_CONFIGURATION")
        self.port = int(match[1])
        self.mode = mode

    def request(self, path, payload=None):
        # A fixed numeric loopback address bypasses DNS, environment proxies and redirects.
        remaining = self.deadline - monotonic()
        require(remaining > 0, "CORE_UNAVAILABLE")
        conn = HTTPConnection("127.0.0.1", self.port, timeout=min(remaining, 4))
        try:
            if payload is None:
                conn.request("GET", path)
            else:
                body = encode(payload)
                require(len(body) <= self.max_bytes, "CORE_INPUT_LIMIT")
                conn.request("POST", path, body, {"Content-Type": "application/json"})
            response = conn.getresponse()
            require(response.status == 200, "CORE_HTTP_ERROR", status=response.status)
            require(response.headers.get_content_type() == "application/json" and
                    response.length is not None and 0 < response.length <= LIMIT)
            data = response.read()
            require(monotonic() <= self.deadline, "CORE_UNAVAILABLE")
            value = decode(data)
            encode(value)  # Reject non-finite numbers and invalid Unicode.
            require(value.get("api") == API, "CORE_PROTOCOL_MISMATCH")
            return value
        except CalculationError:
            raise
        except (OSError, HTTPException):
            raise CalculationError("CORE_UNAVAILABLE") from None
        except (ValueError, OverflowError, RecursionError):
            raise CalculationError("CORE_INVALID_RESPONSE") from None
        finally:
            conn.close()

    def connect(self):
        self.deadline = monotonic() + 15
        caps = self.request("/api/v1/capabilities")
        self.engine = caps.get("engine_sha256")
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

    def calculate(self, jobs, reference=None):
        """One capability snapshot and deadline across all phases of this proposal."""
        if not hasattr(self, "methods"):
            self.connect()
        methods, size = self.methods, self.batch_size
        requests = []
        for name, inputs in jobs:
            method = methods.get(name, {})
            require(name in UNITS and method.get("version") == VERSION, "CORE_VERSION_MISMATCH", algorithm=name)
            require(method.get("availability") in ("PYTHON", "NATIVE_CONFIGURED"),
                    "CORE_BACKEND_UNAVAILABLE", algorithm=name)
            requests.append(dict(algorithm=name, version=VERSION, inputs=inputs))
        receipts = []
        for offset in range(0, len(requests), size):
            chunk = requests[offset:offset + size]
            batch = self.request("/api/v1/batch", dict(items=chunk))
            items = batch.get("items")
            require(isinstance(items, list) and len(items) == len(chunk))
            for job, reply in zip(chunk, items):
                route = methods[job["algorithm"]]["availability"]
                receipts.append(self.verify(job, reply, route, reference))
            require(batch.get("status") == "SUCCESS")
        return receipts

    def verify(self, job, reply, route, reference):
        name, inputs = job["algorithm"], job["inputs"]
        require(isinstance(reply, dict) and reply.get("api") == API)
        require(reply.get("status") == "SUCCESS", "CORE_CALCULATION_FAILED", algorithm=name)
        require(reply.get("algorithm") == name and reply.get("version") == VERSION and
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
        for field in UNITS[name]:
            number = result.get(field)
            require(type(number) in (float, int) and 0 <= number <= sys.float_info.max)
        if name == BEAM:
            require(isinstance(result.get("assumptions"), list) and result.get("release") == "NONE" and
                    result.get("authority") == "ENGINEERING_ESTIMATE")
        if name in (OPENING, BLANK):
            require(all(result[key] > 0 for key in UNITS[name]))
        if self.mode == "compare":
            require(reference is not None, "CORE_REFERENCE_REQUIRED")
            compare(result, reference(name, inputs), name)
        return {k: reply[k] for k in ("algorithm", "version", "input_sha256", "result_sha256", "result",
                                      "units", "backend", "assumptions", "knowledge_ids", "source") if k in reply}


def configured():
    url = os.environ.get("I2P_CORE_URL", "")
    mode = os.environ.get("I2P_CORE_MODE", "compare" if url else "embedded")
    if mode == "embedded":
        return None
    return CoreClient(url, mode)
