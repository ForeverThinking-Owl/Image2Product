"""Separate washer-stack evidence. The reviewed shelf and its original caps stay unchanged."""
import json

from i2p_math.execution import execute_standard
from i2p_math.industries.furniture.rotating_shelf_stack import ALGORITHM
from i2p_math.registry import lookup
from .cadquery_adapter import digest, regular, require
from .rotating_shelf_schedules import _csv
from .rotating_shelf_stack_sheet import sheet

STEP = "engineering/pivot-stack.step"
LIST = "engineering/pivot-components.csv"
SHEET = "engineering/pivot-review.html"
REPORT = "reports/pivot-stack.json"
WORKER = "rotating_shelf_stack_step.py"
SCRIPTS = (WORKER, "rotating_shelf_stack_sheet.py", "rotating_shelf_stack_review.py")
DRAFT = "ENGINEERING_DRAFT"


def plan(job, model, pivot, spec):
    result = None
    if spec is not None:
        result = execute_standard(ALGORITHM, {"parameters": model["nominal_inputs"],
                                              "pivot_spec": pivot, "stack_spec": spec})["result"]
        require(result["status"] in ("PASS", "FAIL"), "invalid pivot stack status")
    absent = [] if result else [SHEET, REPORT, *("scripts/" + name for name in SCRIPTS)]
    if not result or result["status"] != "PASS":
        absent.extend((STEP, LIST))
    for name in absent:
        path = job / name
        require(not path.exists() and not path.is_symlink(), "unexpected stack artifact: " + name)
    return result


def worker_argument(stack):
    if stack and stack["status"] == "PASS":
        # Fixed vocabulary and computed dimensions only. User text never enters argv.
        return json.dumps({"status": "PASS", "components": stack["components"]},
                          allow_nan=False, separators=(",", ":"))
    return None


def schedule(stack):
    columns = ("id", "role", "od_mm", "id_mm", "z_mm", "length_mm")
    rows = []
    for part in stack["components"]:
        arm = part["id"][2:] if part["role"] == "SLEEVE" else ""
        rows.append((*(part[k] for k in columns), arm, 1, "PROPOSED_ENVELOPE", "UNRESOLVED", DRAFT))
    return _csv((*columns, "arm_id", "quantity", "basis", "material", "authority"), rows)


def packet(job, model, stack, baseline, validation, revision, hashes, recheck):
    passed = stack["status"] == "PASS"
    require(baseline["pivot"]["status"] == stack["baseline_status"]
            and baseline["pivot"]["failures"] == stack["baseline_failures"],
            "original pivot check differs from comparison")
    data = {SHEET: sheet(model, stack, revision, job.name)}
    files = [[SHEET, "pivot_review", DRAFT], [REPORT, "pivot_stack_report", DRAFT]]
    if passed:
        arms = len(baseline["pivot"]["nominal"]["arm_ids"])
        require(validation == {"status": "PASS", "arms": arms, "components": arms + 6,
                               "solids": 2 * arms + 6, "units": "mm", "opening_deg": 90,
                               "production_release": "NONE"} and STEP in hashes,
                "incomplete pivot STEP readback")
        data[LIST] = schedule(stack)
        files.extend([[LIST, "pivot_components", DRAFT], [STEP, "pivot_step", DRAFT]])
    else:
        require(validation is None and STEP not in hashes, "failed pivot cannot have CAD evidence")
    for path, expected in data.items():
        if not recheck:
            with (job / path).open("xb") as stream:
                stream.write(expected)
        require(regular(job, path, 1024 * 1024) == expected, "changed pivot review: " + path)
        hashes[path] = digest(expected)
    return files, {
        **stack, "algorithm_id": ALGORITHM, "algorithm_version": lookup(ALGORITHM)["version"],
        "revision_sha256": revision, "job_id": job.name, "step_validation": validation,
        "artifact_sha256": {path: hashes[path] for path in (STEP, LIST, SHEET) if path in hashes},
        "baseline_assembly_sha256": hashes["engineering/assembly-90.step"],
        "manufacturing_readiness": "BLOCKED", "machine_execution": "DISABLED",
    }


def attach(result, report):
    status = report["status"]
    engineering = result["channels"]["engineering"]
    engineering.update(stack_dimensions=status, stack_report=REPORT, stack_review=SHEET)
    if status == "PASS":
        engineering.update(stack_step=STEP, stack_components=LIST)
    result["checks"].extend([
        {"id": "shelf_pivot_stack", "status": status, "method": ALGORITHM,
         "scope": "Proposed cap, shaft and washer limits. Original layout checked separately.",
         "report_artifact_id": REPORT},
        {"id": "shelf_pivot_stack_step", "status": "PASS" if status == "PASS" else "NOT_RUN",
         "method": "Independent OCCT readback of the alternative 90-degree pivot",
         "scope": "Arm solids and coaxial envelopes only. Fastening and support unverified.",
         "report_artifact_id": REPORT}])
    result["warnings"].append("The three full assemblies, Web model and STL keep their original geometry. "
                              "Only the pivot review describes the alternative stack.")
    if status == "FAIL":
        result["warnings"].append("No alternative STEP or component list. Failed limits: " +
                                  ", ".join(report["failures"]) + ".")
