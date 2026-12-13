"""Fixed nominal shelf job and replay. Never execute code supplied by a job."""
import json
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
from . import rotating_shelf_manufacturing as manufacturing
from . import rotating_shelf_stack_review as pivot_stack
from . import rotating_shelf_joinery_review as joints
from . import rotating_shelf_stock_review as production
from .rotating_shelf_mesh import MAX_BYTES as MAX_STL_BYTES, validate_prototype
from .rotating_shelf_motion import motion_report
from .rotating_shelf_schedules import glb_report, schedules

ENGINE = "rotating_shelf_engine.py"
VALIDATOR = "rotating_shelf_validation.py"
SCRIPTS = (ENGINE, VALIDATOR)
PRINT_WORKER = "rotating_shelf_print.py"
PRINT_CHECK = "rotating_shelf_mesh.py"
PROTOTYPE = "print/prototype.stl"
PRINT_REPORT = "print/prototype.json"
ASSEMBLY = "engineering/assembly-90.step"
BUILD = "reports/geometry-report.json"
VALIDATION = "reports/shelf-step-validation.json"
LOG = "logs/execution-status.json"
MOTION_REPORT = "reports/shelf-motion.json"
# Historical straight-pose jobs contain the original, non-articulated
# exporter. This pin only authenticates a snapshot, never executable input.
STATIC_ENGINE_SHA = "e23e001ca7c242f0c515cb1f8013b3d02774fb61ba38715bc7b396efe5783012"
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
    deadline = time.monotonic() + 55
    timed_out = False
    for python in candidates(configuration):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            out, _ = run_process(python, installed(ENGINE), ["--probe"], remaining, isolated=True)
            reply = parse_report(out)
            if reply.get("ok") is True and reply.get("mesh_validator") == MESH and reply.get("version"):
                return {"available": True, "version": reply["version"], "python": python, "mesh_validator": MESH,
                        "scope": "Shelf Web review, display STL, nominal STEP and panel DXF readback, and optional pivot and bored-panel proposals."}
        except subprocess.TimeoutExpired:
            timed_out = True
        except (OSError, ValueError, IndexError):
            continue
    if timed_out:
        return {"available": False, "version": "unavailable",
                "reason": "Shelf CAD probe timed out. Check runtime load and I2P_CAD_PYTHON before retrying."}
    return {"available": False, "version": "unavailable",
            "reason": "Shelf CAD requires CadQuery and OCP in I2P_CAD_PYTHON. No automatic installation."}


def bound_inputs(job, revision, recheck):
    request = decode(regular(job, "inputs/request.json"))
    expected = {"run_id", "revision_sha256", "product_ir", "job_id", "transition_sha256", "plugin_version"}
    if "motion_scenario" in request:
        expected.add("motion_scenario")
        require(isinstance(request["motion_scenario"], dict), "invalid motion scenario")
    else:
        require(recheck, "shelf execution requires a motion scenario")
    if "print_scale" in request:
        expected.add("print_scale")
        scale = request["print_scale"]
        require("motion_scenario" in request and type(scale) in (int, float)
                and math.isfinite(scale) and 0.01 <= scale <= 1, "invalid shelf prototype scale")
    else:
        # Static and articulated jobs from the preceding alpha predate the
        # print channel. Never synthesize a print result for those archives.
        require(recheck and request.get("plugin_version") == "0.14.0-alpha.1"
                and not (job / "print").exists() and not (job / "print").is_symlink(),
                "shelf print request missing")
    # Rebuild old receipts under their original artifact contracts. A new
    # request must opt in to the complete drawing inventory even without a SKU.
    legacy = request.get("plugin_version") in ("0.14.0-alpha.1", "0.15.0-alpha.1")
    if legacy:
        require(recheck and not any((job / path).exists() or (job / path).is_symlink() for path in (
            manufacturing.FOLDER, manufacturing.REPORT, manufacturing.SHEET, manufacturing.REGISTER)),
            "unexpected shelf manufacturing artifacts on historical job")
    else:
        expected.add("manufacturing_schema")
        require(request.get("manufacturing_schema") == manufacturing.SCHEMA and "print_scale" in request,
                "missing shelf manufacturing request")
        if "pivot_spec" in request:
            expected.add("pivot_spec")
            require(isinstance(request["pivot_spec"], dict), "invalid shelf pivot declaration")
        for key in ("stock_spec", "hub_spec"):
            if key in request:
                expected.add(key)
                require(isinstance(request[key], dict) and request.get("plugin_version") not in
                        ("0.16.0-alpha.1", "0.17.0-alpha.1", "0.18.0-alpha.1"), "invalid shelf " + key)
        if "joinery_spec" in request:
            expected.add("joinery_spec")
            require(isinstance(request["joinery_spec"], dict)
                    and request.get("plugin_version") not in ("0.16.0-alpha.1", "0.17.0-alpha.1"),
                    "invalid shelf joinery request")
        if "stack_spec" in request:
            expected.add("stack_spec")
            require("pivot_spec" in expected and isinstance(request["stack_spec"], dict)
                    and request.get("plugin_version") != "0.16.0-alpha.1", "invalid pivot stack request")
    require(set(request) == expected and request["job_id"] == job.name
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
    return (model, request.get("motion_scenario"), request.get("print_scale"), not legacy,
            request.get("pivot_spec"), request.get("stack_spec"), request.get("joinery_spec"),
            request.get("stock_spec"), request.get("hub_spec"))


def worker(job, python, name, timeout, *options):
    # Run the fixed installed copy with Python's isolated import path. Job
    # snapshots are evidence only, even for a historical recheck.
    out, _ = run_process(python, installed(name), [str(job / "inputs/request.json"), *options],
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


def motion_checks(report, prototype=None):
    result = report["result"]
    checks = [
        CHECKS[0],
        {"id": "shelf_articulated_appearance", "status": "PASS",
         "method": "GLB group, mesh, transform, index and bounds readback",
         "scope": "L and R pivot about C. The straight pose is the bind pose in metres."},
        {"id": "shelf_self_clearance", "status": result["self_check"],
         "method": report["algorithm_id"], "scope": result["scope"]},
        {"id": "shelf_wall_clearance", "status": result["wall_check"],
         "method": "Continuous inside-corner envelope, including interior extrema",
         "scope": "Equal perpendicular distances from the pivot to two fixed walls.",
         "scenario_sha256": report["scenario_sha256"], "scenario": report["scenario"],
         "required_mm": result.get("minimum_equal_wall_distance_for_path_mm"),
         "max_at_opening_deg": result.get("max_at_opening_deg"),
         "move_out_along_bisector_mm": result.get("move_out_along_bisector_mm")},
        {"id": "shelf_hardware", "status": result["hardware_check"],
         "method": "Requires physical specifications", "scope": "Bearings, support and stops."},
    ]
    warnings = ["Motion assumes ideal symmetric wings. The three STEP assemblies are static.", *WARNINGS[1:]]
    if result["wall_check"] == "FAIL":
        warnings.insert(0, "Wall collision on the checked path. Do not use this placement.")
    elif result["wall_check"] == "NOT_RUN":
        warnings.insert(0, "Wall clearance unknown. Supply the pivot distance to both walls.")
    if prototype:
        checks.append({"id": "print_prototype", "status": "PASS",
                       "method": "Fused CAD solid and independent binary STL readback",
                       "scope": "One outward, closed and connected surface at the declared scale. Display only.",
                       "report_artifact_id": PRINT_REPORT})
        checks.append({"id": "physical_print", "status": "NOT_RUN", "method": "Requires printer and material tests",
                       "scope": "Build volume, supports, resolution, strength and physical printability."})
        warnings[-1] = ("The STL is a fixed 90-degree display piece. The shaft fills the pivot bores. "
                        "No articulation, physical print test, machining or production approval.")
    else:
        checks.append(CHECKS[2])
    checks.append(dict(CHECKS[3], scope="Actual room, travel, hardware, stability, loads and manufacturing."))
    return checks, warnings


def prototype_report(job, python, model, scale, revision, version, assembly_sha, recheck):
    # Rebuild from the independently checked 90-degree STEP on both paths.
    # Replay compares the regenerated mesh without writing to the job.
    if recheck:
        regular(job, PROTOTYPE, MAX_STL_BYTES)
    flags = ["--verify"] if recheck else []
    build = worker(job, python, PRINT_WORKER, 90, *flags)
    raw = regular(job, PROTOTYPE, MAX_STL_BYTES)
    require(build.get("ok") is True and build["schema_version"] == "i2p-shelf-print-build/1.0"
            and build["job_id"] == job.name and build["revision_sha256"] == revision
            and build["print_scale"] == scale and build["opening_deg"] == 90 and build["version"] == version
            and build["part_count"] == len(model["parts"]) and build["assembly_sha256"] == assembly_sha
            and build["stl_sha256"] == digest(raw) and build["production_release"] == "NONE",
            "shelf print identity mismatch")
    n = model["nominal_inputs"]
    shaft = next(p for p in model["parts"] if p["id"] == "C-01")
    added = math.pi / 4 * (n["bore_diameter_mm"]**2 - shaft["diameter_mm"]**2) * shaft["extrude_z_mm"]
    require(math.isclose(build["unscaled_fill_mm3"], added, rel_tol=1e-8, abs_tol=1e-6),
            "shelf prototype fill volume mismatch")
    mesh = validate_prototype(raw, model, scale, build["volume_mm3"])
    return {
        "schema_version": "i2p-rotating-shelf-prototype/1.0", "profile_id": PROFILE_ID,
        "revision_sha256": revision, "job_id": job.name, "purpose": "FIXED_DISPLAY_ONLY",
        "source_assembly": ASSEMBLY, "source_assembly_sha256": assembly_sha, "source_parts": len(model["parts"]),
        "opening_deg": 90, "scale": scale, "units": "mm", "coordinate_system": "STEP axes, Z up, pivot at origin",
        "stl_sha256": digest(raw), **mesh,
        "scaled_panel_mm": n["panel_mm"] * scale, "scaled_overlap_gap_mm": model["derived"]["overlap_gap_mm"] * scale,
        "geometry_changes": [
            {"operation": "FILL_SHAFT_CLEARANCE", "shaft_id": shaft["id"],
             "source_diameter_mm": shaft["diameter_mm"], "display_diameter_mm": n["bore_diameter_mm"] * scale,
             "unscaled_length_mm": shaft["extrude_z_mm"], "includes_exposed_shaft": True,
             "unscaled_bore_diameter_mm": n["bore_diameter_mm"], "unscaled_fill_mm3": added,
             "arm_ids": [p["id"] for p in model["parts"] if p.get("footprint") == "arm"]},
            {"operation": "FUSE_FIXED_POSE", "output_solids": 1, "preserve_level_offsets": True},
            {"operation": "UNIFORM_SCALE", "factor": scale}
        ],
        "articulated": False, "physical_print": "NOT_RUN", "device_fit": "NOT_RUN",
        "authority": DRAFT, "production_release": "NONE"
    }


def delivery_channels(motion, prototype):
    # The index categories hold the individual file hashes. These three
    # entries explain what the respective artifacts establish.
    return {
        "web": {"entry": "web/index.html", "model": "web/model.glb", "units": "m",
                "motion_report": MOTION_REPORT, "scenario_sha256": motion["scenario_sha256"],
                "wall_check": motion["result"]["wall_check"], "hardware_check": "NOT_RUN"},
        "print": {"entry": PROTOTYPE, "report": PRINT_REPORT, "units": "mm",
                  "purpose": prototype["purpose"], "opening_deg": prototype["opening_deg"],
                  "scale": prototype["scale"], "mesh_check": "PASS", "physical_print": "NOT_RUN"},
        "engineering": {"assemblies": [f"engineering/assembly-{a}.step" for a in ANGLES],
                        "step_validation": VALIDATION, "parts": prototype["source_parts"],
                        "units": "mm", "authority": DRAFT}
    }


def run(job, revision, environment, recheck=False):
    bound = bound_inputs(job, revision, recheck)
    model, scenario, scale, with_drawings, candidate, spec, joinery_spec, stock_spec, hub_spec = bound
    joint_plan = joints.plan(job, model, joinery_spec)
    study = production.plan(job, model, stock_spec, hub_spec, joint_plan)
    stack = pivot_stack.plan(job, model, candidate, spec)
    proposal = pivot_stack.worker_argument(stack)
    motion = motion_report(model, scenario, revision, job.name) if scenario is not None else None
    require(environment.get("mesh_validator") == MESH, "probe the shelf runtime first")
    python, version = environment["python"], environment["version"]
    ids = [p["id"] for p in model["parts"]]
    csv = schedules(model)
    files = inventory(ids, csv)
    scripts = {"scripts/" + name: installed(name).read_bytes() for name in SCRIPTS}
    if motion:
        files.append([MOTION_REPORT, "nominal_shelf_motion", DRAFT])
    else:
        # Replay of a pre-motion job only. Any new grouped export must
        # retain its scenario, report, motion checks and viewer.
        snapshot = regular(job, "scripts/" + ENGINE)
        require(digest(snapshot.replace(b"\r\n", b"\n")) == STATIC_ENGINE_SHA,
                "unexpected static shelf exporter")
        scripts["scripts/" + ENGINE] = snapshot
    if scale is not None:
        for name, kind in ((PRINT_WORKER, "prototype_builder"), (PRINT_CHECK, "prototype_validator")):
            scripts["scripts/" + name] = installed(name).read_bytes()
            files.append(["scripts/" + name, kind, DRAFT])
    if with_drawings:
        for name in ("rotating_shelf_drawings.py", "rotating_shelf_sheet.py", "rotating_shelf_manufacturing.py"):
            scripts["scripts/" + name] = installed(name).read_bytes()
            files.append(["scripts/" + name, "drawing_adapter", DRAFT])
    if stack:
        for name in pivot_stack.SCRIPTS:
            scripts["scripts/" + name] = installed(name).read_bytes()
            files.append(["scripts/" + name, "pivot_adapter", DRAFT])
    if joint_plan:
        for name in joints.SCRIPTS:
            scripts["scripts/" + name] = installed(name).read_bytes()
            files.append(["scripts/" + name, "shelf_joinery_adapter", DRAFT])
    if study:
        for name in production.SCRIPTS:
            scripts["scripts/" + name] = installed(name).read_bytes()
            files.append(["scripts/" + name, "shelf_production_adapter", DRAFT])
    if not recheck:
        for name in ("scripts", "reports", "logs"):
            (job / name).mkdir()
        for path, data in scripts.items():
            write_bytes(job / path, data)
        build = (worker(job, python, pivot_stack.WORKER, 125, "--build", proposal)
                 if proposal else worker(job, python, ENGINE, 115))
        for path, data in csv.items():
            write_bytes(job / path, data)
    else:
        build = decode(regular(job, BUILD))
    for path, data in {**scripts, **csv}.items():
        require(regular(job, path) == data, "shelf script or schedule mismatch: " + path)
    geometry = [p for p, _, _ in files if p.endswith((".step", ".glb"))]
    hashes = {p: digest(regular(job, p, 18 * 1024 * 1024)) for p in geometry}
    glb = glb_report(job / "web/model.glb", model, articulated=motion is not None)
    if motion:
        require(glb["groups"] == motion["groups"], "GLB groups differ from motion report")
    require(build == {"ok": True, "version": version, "mesh_validator": MESH,
                      "schema_version": "i2p-rotating-shelf-build/1.0", "revision_sha256": revision,
                      "parts": ids, "poses": ANGLES, "glb": glb},
            "shelf build or static appearance mismatch")
    if proposal:
        step_hash = digest(regular(job, pivot_stack.STEP, 18 * 1024 * 1024))
        validation = worker(job, python, pivot_stack.WORKER, 160, "--validate", proposal)
    else:
        validation = worker(job, python, VALIDATOR, 150)
    pivot_validation = validation.pop("pivot_stack", None)
    validate_report(validation, version, revision, len(ids))
    prototype = None
    if scale is not None:
        prototype = prototype_report(job, python, model, scale, revision, version, hashes[ASSEMBLY], recheck)
        hashes[PROTOTYPE] = prototype["stl_sha256"]
        files.extend([[PROTOTYPE, "STL", DRAFT], [PRINT_REPORT, "print_report", DRAFT]])
    if with_drawings:
        extra, review = manufacturing.packet(job, model, candidate, revision, motion, hashes, recheck)
        files.extend(extra)
    if stack:
        if proposal:
            hashes[pivot_stack.STEP] = step_hash
        evidence, comparison = pivot_stack.packet(job, model, stack, review, pivot_validation,
                                                   revision, hashes, recheck)
        files.extend(evidence)
    if joint_plan:
        def run_joinery(mode):
            return worker(job, python, joints.WORKER, 125, mode)
        evidence, joint_review = joints.packet(job, model, joint_plan, revision, hashes, recheck, run_joinery)
        files.extend(evidence)
    if study:
        def run_hub(mode):
            return worker(job, python, production.WORKER, 125, mode)
        evidence, study_report = production.packet(job, model, study, revision, hashes, recheck, run_hub)
        files.extend(evidence)
    require(all(digest(regular(job, p)) == value for p, value in hashes.items()),
            "shelf geometry changed during validation")
    require(bound == bound_inputs(job, revision, recheck), "shelf input changed")
    status = {"status": "RETURNED", "job_id": job.name, "revision_sha256": revision,
              "runtime": validation["runtime"], "geometry_sha256": hashes,
              "script_sha256": {p: digest(data) for p, data in scripts.items()}}
    reports = {BUILD: build, VALIDATION: validation, LOG: status}
    checks, warnings = CHECKS, WARNINGS
    if motion:
        reports[MOTION_REPORT] = motion
        status["scenario_sha256"] = motion["scenario_sha256"]
        checks, warnings = motion_checks(motion, prototype)
    if prototype:
        reports[PRINT_REPORT] = prototype
        status["print_scale"] = scale
    if with_drawings:
        reports[manufacturing.REPORT] = review
    if stack:
        reports[pivot_stack.REPORT] = comparison
    if joint_plan:
        reports[joints.REPORT] = joint_review
    if study:
        reports[production.REPORT] = study_report
    for path, report in reports.items():
        if not recheck:
            write_json(job / path, report)
        actual = decode(regular(job, path))
        if path in (MOTION_REPORT, PRINT_REPORT, manufacturing.REPORT, pivot_stack.REPORT, joints.REPORT,
                    production.REPORT):
            # Numeric quaternion components and boolean evidence flags have
            # distinct types even when Python would equate True with 1.
            require(json.dumps(actual, sort_keys=True) == json.dumps(report, sort_keys=True),
                    "shelf evidence changed: " + path)
        else:
            require(actual == report, "shelf report changed: " + path)
    result = {"ok": True, "version": version, "files": files, "checks": checks, "warnings": warnings}
    if prototype:
        result["channels"] = delivery_channels(motion, prototype)
    if with_drawings:
        manufacturing.attach_review(result, review)
    if stack:
        pivot_stack.attach(result, comparison)
    if joint_plan:
        joints.attach(result, joint_review)
    if study:
        production.attach(result, study_report)
    return result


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
