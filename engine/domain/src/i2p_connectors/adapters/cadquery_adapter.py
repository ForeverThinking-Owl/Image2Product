"""CadQuery execution adapter. No arbitrary commands, network calls or installation."""
import hashlib
import json
import math
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from i2p_math.execution import native_check
from . import cadquery_engine

provider_id = "cadquery.assembly"
capability_id = "geometry.assembly"
ENGINE = Path(cadquery_engine.__file__).resolve()
MAX_FILE = 64 * 1024 * 1024
MAX_PROCESS_OUTPUT = 8 * 1024 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def candidates(configuration):
    explicit = os.environ.get("I2P_CAD_PYTHON") or configuration.get("cadPythonPath")
    choices = [explicit] if explicit else [configuration.get("pythonPath"), os.environ.get("I2P_PYTHON"),
                                          "python" if os.name == "nt" else "python3"]
    result = []
    for choice in choices:
        if choice:
            executable = shutil.which(choice)
            if executable:
                # Do not resolve a venv interpreter symlink to its base installation.
                executable = os.path.abspath(executable)
                if executable not in result:
                    result.append(executable)
    return result


def run_process(python, script, arguments, timeout, cwd=None, isolated=False):
    with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
        flags = ["-I", "-B"] if isolated else ["-B"]
        child = subprocess.Popen([python, *flags, str(script), *arguments], cwd=cwd,
                                 stdin=subprocess.DEVNULL, stdout=stdout, stderr=stderr,
                                 creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        try:
            child.wait(timeout=timeout)
        except BaseException:
            if child.poll() is None:
                child.kill()
            child.wait()
            raise
        stdout.seek(0)
        stderr.seek(0)
        out, err = stdout.read(MAX_PROCESS_OUTPUT + 1), stderr.read(MAX_PROCESS_OUTPUT + 1)
        require(len(out) <= MAX_PROCESS_OUTPUT and len(err) <= MAX_PROCESS_OUTPUT,
                "CAD process output exceeds size limit")
        if child.returncode != 0:
            message = "CAD process failed with exit code " + str(child.returncode)
            if isolated:
                try:
                    detail = parse_report(out).get("error")
                    if isinstance(detail, str):
                        message += " (" + detail[:500] + ")"
                except (ValueError, IndexError):
                    pass
            raise ValueError(message)
        return out, err


def parse_report(output):
    value = json.loads(output.decode("utf-8").strip().splitlines()[-1])
    require(isinstance(value, dict), "invalid CAD process response")
    return value


def probe(configuration):
    deadline = time.monotonic() + 60
    for python in candidates(configuration):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            out, _ = run_process(python, ENGINE, ["--probe"], min(30, remaining))
            report = parse_report(out)
            if report.get("ok") is True and isinstance(report.get("version"), str) and isinstance(report.get("mesh_validator"), str):
                return {"available": True, "python": python, "version": report["version"],
                        "mesh_validator": report["mesh_validator"]}
        except (OSError, ValueError, IndexError, UnicodeError, subprocess.TimeoutExpired):
            continue
    return {"available": False, "version": "unavailable",
            "reason": "CadQuery and trimesh required in I2P_CAD_PYTHON environment; no automatic installation."}


def regular(root, relative, limit=MAX_FILE):
    current = root
    parts = Path(relative).parts
    require(parts and not Path(relative).is_absolute() and all(p not in (".", "..") for p in parts),
            "invalid artifact path")
    for name in parts:
        current = current / name
        mode = current.lstat()
        require(not stat.S_ISLNK(mode.st_mode) and not (getattr(mode, "st_file_attributes", 0) & 0x400),
                "unsafe artifact path")
    mode = current.lstat()
    require(stat.S_ISREG(mode.st_mode) and mode.st_size <= limit, "invalid artifact size or type")
    with current.open("rb") as stream:
        result = stream.read(limit + 1)
    require(len(result) <= limit, "artifact exceeds size limit")
    return result


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write_json(path, value):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, ensure_ascii=True, allow_nan=False, indent=2)
        stream.write("\n")


def close(a, b):
    return type(a) in (float, int) and math.isfinite(a) and abs(a - b) <= max(1e-5, 2e-6 * abs(b))


def vector(a, b):
    return isinstance(a, list) and len(a) == len(b) and all(close(x, y) for x, y in zip(a, b))


def check_native(model):
    inputs = model["nominal_inputs"]
    result = native_check("furniture.open_cabinet",
                          [inputs[k] for k in ("width_mm", "height_mm", "depth_mm", "panel_mm", "back_mm", "shelf_count")])
    if result is None:
        require(os.environ.get("I2P_REQUIRE_NATIVE") != "1", "NATIVE_KERNEL_REQUIRED")
        return {"status": "NATIVE_NOT_AVAILABLE", "reason": "Native kernel not installed; native parity not checked."}
    actual = result["result"]
    def near(a, b):
        return type(a) in (int, float) and math.isfinite(a) and abs(a-b) <= 1e-7*max(1, abs(b))
    require(actual.get("kernel_version") == "0.5.0" and len(actual["parts"]) == len(model["parts"]),
            "native cabinet inventory mismatch")
    for key in ("internal_width_mm", "body_depth_mm", "clear_opening_mm", "solid_volume_mm3"):
        require(near(actual[key], model["derived"][key]), "native derived value differs: " + key)
    for a, b in zip(actual["parts"], model["parts"]):
        require(a["id"] == b["id"] and all(near(a[k][axis], b[k][axis]) for k in ("origin_mm", "size_mm") for axis in "xyz"),
                "native panel geometry differs: " + b["id"])
    return {"status": "PASS", "kernel_version": result["execution_backend"]["version"],
            "binary_sha256": result["execution_backend"]["binary_sha256"],
            "scope": "Nominal cabinet geometry parity; not a production validation."}


def validate_report(report, model, revision, scale, environment):
    n = model["nominal_inputs"]
    b, prototype = report.get("step_roundtrip") or {}, report.get("prototype") or {}
    require(report.get("ok") is True and report.get("version") == environment["version"] and
            report.get("mesh_validator") == environment["mesh_validator"] and report.get("revision_sha256") == revision
            and report.get("geometry_units") == "mm" and report.get("glb_units") == "m"
            and b.get("solids") == len(model["parts"]) and b.get("valid") is True
            and vector(b.get("min_mm"), [0, 0, 0]) and vector(b.get("bbox_mm"), [n["width_mm"], n["depth_mm"], n["height_mm"]])
            and close(b.get("volume_mm3"), model["derived"]["solid_volume_mm3"]), "assembly CAD check failed")
    require(vector(report.get("glb_extent_m"), [n["width_mm"]/1000, n["height_mm"]/1000, n["depth_mm"]/1000])
            and prototype.get("watertight") is True and prototype.get("winding_consistent") is True
            and prototype.get("connected_components") == 1 and prototype.get("scale") == scale
            and vector(prototype.get("bbox_mm"), [n[k]*scale for k in ("width_mm", "depth_mm", "height_mm")])
            and close(prototype.get("volume_mm3"), model["derived"]["solid_volume_mm3"]*scale**3),
            "preview/print geometry check failed")
    rows = report.get("panel_roundtrip")
    require(isinstance(rows, list) and len(rows) == len(model["parts"]), "part count mismatch")
    for part in model["parts"]:
        matches = [row for row in rows if row.get("part_id") == part["id"]]
        d = part["finished_panel_mm"]
        q = matches[0].get("roundtrip", {}) if len(matches) == 1 else {}
        require(q.get("solids") == 1 and q.get("valid") is True and vector(q.get("min_mm"), [0, 0, 0])
                and vector(q.get("bbox_mm"), [d["u"], d["v"], d["thickness"]])
                and close(q.get("volume_mm3"), part["volume_mm3"]), "panel verification failed: " + part["id"])


def execute(job_dir, revision_sha256, configuration, environment):
    root = Path(job_dir)
    require(root.is_absolute() and root.resolve(strict=True) == root and root.is_dir()
            and root.parent.name == "jobs" and root.parent.parent.name == "industrial"
            and re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}", root.name),
            "invalid CAD job directory")
    require(isinstance(revision_sha256, str) and re.fullmatch(r"[a-f0-9]{64}", revision_sha256), "invalid revision")
    require(isinstance(environment, dict) and environment.get("available") is True and
            environment.get("python") in candidates(configuration) and isinstance(environment.get("version"), str)
            and isinstance(environment.get("mesh_validator"), str), "CAD environment must be probed")
    request = regular(root, "inputs/request.json")
    archived = regular(root, "inputs/product-ir.json")
    require(digest(archived) == revision_sha256, "archived Product IR digest mismatch")
    data, document = json.loads(request), json.loads(archived)
    ir = document["product_ir"]
    require(data.get("revision_sha256") == revision_sha256 and data.get("product_ir") == ir
            and data.get("run_id") == document.get("run_id"), "CAD request revision mismatch")
    model = ir["nominal_geometry"]
    require(ir.get("profile_id") == model.get("profile_id"), "CAD product and geometry profiles disagree")
    if ir["profile_id"] == "rotating_corner_shelf":
        from . import rotating_shelf_adapter
        return rotating_shelf_adapter.execute(root, revision_sha256, environment)
    scale = data["print_scale"]
    require(type(scale) in (float, int) and 0.01 <= scale <= 1 and
            model["profile_id"] == "frameless_open_equal_shelves", "unsupported CAD profile or print scale")
    native = check_native(model)
    for folder in ("scripts", "reports", "logs"):
        (root / folder).mkdir()
    snapshot = root / "scripts/cadquery_cabinet.py"
    script_bytes = ENGINE.read_bytes()
    script_sha = digest(script_bytes)
    with snapshot.open("xb") as stream:
        stream.write(script_bytes)
    status_file = root / "logs/execution-status.json"
    try:
        out, err = run_process(environment["python"], snapshot, [str(root / "inputs/request.json")], 240, cwd=str(root))
        report = parse_report(out)
        require(digest(regular(root, "scripts/cadquery_cabinet.py")) == script_sha, "execution script changed")
        require(digest(regular(root, "inputs/request.json")) == digest(request)
                and digest(regular(root, "inputs/product-ir.json")) == revision_sha256, "CAD input changed")
        stored = json.loads(regular(root, "reports/geometry-report.json"))
        validate_report(report, model, revision_sha256, scale, environment)
        validate_report(stored, model, revision_sha256, scale, environment)
        require(report == stored, "CAD report disagreement")
        glb = regular(root, "web/model.glb", 18 * 1024 * 1024)
        require(len(glb) >= 20 and glb[:4] == b"glTF" and int.from_bytes(glb[4:8], "little") == 2
                and int.from_bytes(glb[8:12], "little") == len(glb), "GLB framing or size invalid")
        write_json(root / "reports/native-kernel-check.json", native)
        write_json(status_file, {"status": "RETURNED", "script_sha256": script_sha,
                                "provider_version": environment["version"], "mesh_validator": environment["mesh_validator"],
                                "stdout_sha256": digest(out), "stderr_sha256": digest(err)})
    except BaseException:
        if not status_file.exists():
            write_json(status_file, {"status": "FAILED_OR_INTERRUPTED", "script_sha256": script_sha})
        raise
    files = [
        ["web/model.glb", "GLB", "CONCEPT"],
        ["print/prototype.stl", "STL", "VERIFIED_DIGITAL_ARTIFACT"],
        ["print/prototype.json", "print_report", "ENGINEERING_DRAFT"],
        ["engineering/assembly.step", "STEP_ASSEMBLY", "VERIFIED_DIGITAL_ARTIFACT"],
        *[["engineering/parts/" + part["id"] + ".step", "STEP_PART", "VERIFIED_DIGITAL_ARTIFACT"] for part in model["parts"]],
        ["engineering/panel-schedule.csv", "nominal_panel_schedule", "ENGINEERING_DRAFT"],
        ["engineering/cabinet-views.svg", "nominal_projected_bounds", "ENGINEERING_DRAFT"],
        ["reports/geometry-report.json", "geometry_report", "VERIFIED_DIGITAL_ARTIFACT"],
        ["reports/summary.md", "human_readable_summary", "ENGINEERING_DRAFT"],
        ["scripts/cadquery_cabinet.py", "rebuild_adapter", "ENGINEERING_DRAFT"],
        ["reports/native-kernel-check.json", "native_kernel_check", "ENGINEERING_DRAFT"],
        ["logs/execution-status.json", "execution_log", "ENGINEERING_DRAFT"]
    ]
    for file, _, _ in files:
        require(bool(regular(root, file)), "empty CAD artifact: " + file)
    checks = [
        {"id": "native_kernel_parity", "status": "PASS" if native["status"] == "PASS" else "NOT_RUN",
         "method": native.get("kernel_version", "native kernel not available"), "scope": native.get("scope", native.get("reason"))},
        {"id": "step_roundtrip", "status": "PASS", "method": "CadQuery B-Rep validity and readback; independently calculated dimensions and volume",
         "scope": "assembly and each rectangular panel"},
        {"id": "glb_bounds", "status": "PASS", "method": "trimesh scene bounds and expected axes/scale", "scope": "digital appearance preview"},
        {"id": "prototype_mesh", "status": "PASS", "method": "trimesh watertightness, winding, connectivity, bounds and volume",
         "scope": "digital mesh only; no slicer or printer test"},
        {"id": "machine_fit", "status": "NOT_RUN", "method": "requires actual hardware profile", "scope": "physical prototype and manufacture"},
        {"id": "engineering_release", "status": "NOT_RUN", "method": "material, joinery, loads, tolerances and process rules unresolved",
         "scope": "no production release"}
    ]
    return {"files": files, "checks": checks,
            "warnings": ["Nominal design only. STEP validity is not proof of manufacturability.",
                         "Projected rectangles are not a full hidden-line/dimensioned production drawing.",
                         "Prototype scale " + str(scale) + "; nominal thinnest panel " + str(report["prototype"]["nominal_min_panel_mm"])
                         + " mm. Device fit and slicing not checked.", *model["engineering_blockers"]]}
