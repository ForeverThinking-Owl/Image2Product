"""Fixed nominal shelf job and replay. Never execute code supplied by a job."""
import math
import re
import subprocess
import time
from pathlib import Path

from i2p_application.revisions import RevisionService, decode, is_digest
from i2p_storage.revisions import FileRevisionRepository
from i2p_math.execution import execute_standard
from i2p_math.industries.furniture.rotating_corner_shelf import GEOMETRY, PROFILE_ID
from .cadquery_adapter import candidates, digest, parse_report, regular, require, run_process, write_json
from .rotating_shelf_schedules import glb_report, schedules

ENGINE = "rotating_shelf_engine.py"
VALIDATOR = "rotating_shelf_validation.py"
SCRIPTS = (ENGINE, VALIDATOR)
BUILD = "reports/geometry-report.json"
VALIDATION = "reports/shelf-step-validation.json"
LOG = "logs/execution-status.json"
ANGLES = [90, 180, 270]
MESH = "builtin-glb/1.0"
DRAFT = "ENGINEERING_DRAFT"
VERIFIED = "VERIFIED_DIGITAL_ARTIFACT"
CHECKS = [
    {"id": "shelf_step_roundtrip", "status": "PASS", "method": "Independent OCCT STEP readback",
     "scope": "All separate parts and complete nominal assemblies at 90, 180 and 270 degrees."},
    {"id": "shelf_static_appearance", "status": "PASS", "method": "GLB node, triangle and bounds readback",
     "scope": "Straight pose in metres with one named mesh per part."},
    {"id": "print_prototype", "status": "NOT_RUN", "method": "No shelf print adapter", "scope": "No STL."},
    {"id": "engineering_release", "status": "NOT_RUN", "method": "Requires physical validation",
     "scope": "Room, travel, hardware, stability, loads and manufacturing."}
]
WARNINGS = [
    "Static nominal poses only. Neither continuous travel nor room clearance has been checked in this job.",
    "The shaft and caps are placeholders. The schedules are not cutting instructions or a purchasing BOM.",
    "No print prototype, machining, hardware approval or production release."
]


def installed(name):
    return Path(__file__).resolve().with_name(name)


def probe(configuration):
    deadline = time.monotonic() + 45
    for python in candidates(configuration):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            out, _ = run_process(python, installed(ENGINE), ["--probe"], min(30, remaining), isolated=True)
            reply = parse_report(out)
            if reply.get("ok") is True and reply.get("mesh_validator") == MESH and reply.get("version"):
                return {"available": True, "version": reply["version"], "python": python, "mesh_validator": MESH,
                        "scope": "Static rotating shelf CAD and independent STEP validation."}
        except (OSError, ValueError, IndexError, subprocess.TimeoutExpired):
            continue
    return {"available": False, "version": "unavailable",
            "reason": "Shelf CAD requires CadQuery and OCP in I2P_CAD_PYTHON. No automatic installation."}


def bound_inputs(job, revision, recheck):
    request = decode(regular(job, "inputs/request.json"))
    require(set(request) == {"run_id", "revision_sha256", "product_ir", "job_id", "transition_sha256",
                             "plugin_version"} and request["job_id"] == job.name
            and request["revision_sha256"] == revision and is_digest(revision)
            and isinstance(request["plugin_version"], str), "unexpected rotating shelf request")
    run_id, transition = request["run_id"], request["transition_sha256"]
    repo = FileRevisionRepository(str(job.parents[2]), run_id)
    require(job == repo.root / "industrial" / "jobs" / job.name and
            re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", job.name), "invalid shelf job")
    service = RevisionService(repo, run_id)
    doc = service.revision(revision)
    archived = regular(job, "inputs/product-ir.json")
    review = service.transition(transition, revision)["review"]
    if not recheck:
        require(service.head() == {"revision_sha256": revision, "transition_sha256": transition},
                "shelf revision changed during execution")
    ir = doc["product_ir"]
    require(digest(archived) == revision and decode(archived) == doc and request["product_ir"] == ir
            and review == decode(regular(job, "inputs/design-review.json")), "shelf job input mismatch")
    model = ir["nominal_geometry"]
    require(ir.get("profile_id") == model.get("profile_id") == PROFILE_ID
            and ir.get("schema_version") == "i2p-product/1.0" and ir.get("production_release") == "NONE"
            and model["schema_version"] == "i2p-rotating-corner-shelf/1.0"
            and execute_standard(GEOMETRY, {"parameters": model["nominal_inputs"]})["result"] == model,
            "shelf IR differs from the registered geometry")
    return model


def worker(job, python, name, timeout):
    # Run the fixed installed copy with Python's isolated import path. Job
    # snapshots are evidence only, even for a historical recheck.
    out, _ = run_process(python, installed(name), [str(job / "inputs/request.json")],
                         timeout, cwd=str(job), isolated=True)
    return parse_report(out)


def validate_report(report, version, revision, count):
    require(report.get("schema_version") == "i2p-rotating-shelf-step-validation/1.0"
            and report["ok"] is True and report["profile_id"] == PROFILE_ID
            and report["revision_sha256"] == revision and report["part_count"] == count
            and report["units"] == "mm" and report["production_release"] == "NONE"
            and report["runtime"]["cadquery"] == version and report["runtime"]["ocp"]
            and [p["opening_deg"] for p in report["poses"]] == ANGLES,
            "unexpected shelf STEP validation identity")
    for pose in report["poses"]:
        require(pose["solids"] == count and pose["checked_pairs"] == math.comb(count, 2)
                and pose["nominal_clearance"] == pose["interference"] == "PASS",
                "incomplete shelf STEP check")


def inventory(ids, csv):
    return [["web/model.glb", "web_model", "CONCEPT"],
            *[[f"engineering/assembly-{a}.step", "step_assembly", DRAFT] for a in ANGLES],
            *[[f"engineering/parts/{name}.step", "step_part", DRAFT] for name in ids],
            *[[path, "panel_schedule" if "panel-" in path else "axis_placeholders", DRAFT] for path in csv],
            [BUILD, "geometry_report", VERIFIED], [VALIDATION, "shelf_step_validation", VERIFIED],
            ["scripts/" + ENGINE, "rebuild_adapter", DRAFT],
            ["scripts/" + VALIDATOR, "step_validator", DRAFT], [LOG, "execution_status", DRAFT]]


def write_bytes(path, data):
    with path.open("xb") as stream:
        stream.write(data)


def execute(job, revision, environment):
    try:
        return run(job, revision, environment)
    except Exception:
        # A failure must not publish a partial inventory or overwrite evidence.
        folder = job / "logs"
        if folder.is_dir() and not folder.is_symlink() and not (job / LOG).exists():
            write_json(job / LOG, {"status": "FAILED_OR_INTERRUPTED", "job_id": job.name,
                                   "revision_sha256": revision})
        raise


def run(job, revision, environment, recheck=False):
    model = bound_inputs(job, revision, recheck)
    require(environment.get("mesh_validator") == MESH, "probe the shelf runtime first")
    python, version = environment["python"], environment["version"]
    ids = [p["id"] for p in model["parts"]]
    csv = schedules(model)
    files = inventory(ids, csv)
    scripts = {"scripts/" + name: installed(name).read_bytes() for name in SCRIPTS}
    if not recheck:
        for name in ("scripts", "reports", "logs"):
            (job / name).mkdir()
        for path, data in scripts.items():
            write_bytes(job / path, data)
        build = worker(job, python, ENGINE, 115)
        for path, data in csv.items():
            write_bytes(job / path, data)
    else:
        build = decode(regular(job, BUILD))
    for path, data in {**scripts, **csv}.items():
        require(regular(job, path) == data, "shelf script or schedule mismatch: " + path)
    geometry = [p for p, _, _ in files if p.endswith((".step", ".glb"))]
    hashes = {p: digest(regular(job, p, 18 * 1024 * 1024)) for p in geometry}
    require(build == {"ok": True, "version": version, "mesh_validator": MESH,
                      "schema_version": "i2p-rotating-shelf-build/1.0", "revision_sha256": revision,
                      "parts": ids, "poses": ANGLES, "glb": glb_report(job / "web/model.glb", model)},
            "shelf build or static appearance mismatch")
    validation = worker(job, python, VALIDATOR, 130)
    validate_report(validation, version, revision, len(ids))
    require(all(digest(regular(job, p)) == value for p, value in hashes.items()),
            "shelf geometry changed during validation")
    require(model == bound_inputs(job, revision, recheck), "shelf input changed")
    status = {"status": "RETURNED", "job_id": job.name, "revision_sha256": revision,
              "runtime": validation["runtime"], "geometry_sha256": hashes,
              "script_sha256": {p: digest(data) for p, data in scripts.items()}}
    for path, report in ((BUILD, build), (VALIDATION, validation), (LOG, status)):
        if not recheck:
            write_json(job / path, report)
        require(decode(regular(job, path)) == report, "shelf report changed: " + path)
    return {"ok": True, "version": version, "files": files, "checks": CHECKS, "warnings": WARNINGS}


def verify(root, run_id, job_id, revision, configuration):
    project = FileRevisionRepository(root, run_id)
    require(isinstance(job_id, str) and re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", job_id),
            "invalid shelf job ID")
    job = project.root / "industrial" / "jobs" / job_id
    regular(project.root, job.relative_to(project.root) / "inputs/request.json")
    environment = probe(configuration)
    if not environment["available"]:
        return {"blocked": environment["reason"]}
    return run(job, revision, environment, recheck=True)
