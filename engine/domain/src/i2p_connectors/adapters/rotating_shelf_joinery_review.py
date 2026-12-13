"""Keep the optional board drilling proposal separate from the nominal CAD files."""
import json
from fractions import Fraction

from i2p_math.execution import execute_standard
from i2p_math.industries.furniture.rotating_shelf_joinery import ALGORITHM
from i2p_math.registry import lookup

from .cadquery_adapter import digest, regular, require
from .rotating_shelf_joinery_sheet import sheet
from .rotating_shelf_schedules import _csv

DRAFT = "ENGINEERING_DRAFT"
STEP = "engineering/joinery-panels.step"
HOLES = "engineering/joinery-holes.json"
BORES = "engineering/joinery-holes.csv"
DOWELS = "engineering/joinery-connectors.csv"
SHEET = "engineering/joinery-review.html"
REPORT = "reports/shelf-joinery.json"
WORKER = "rotating_shelf_joinery_step.py"
SCRIPTS = (WORKER, "machined_step.py", "rotating_shelf_joinery_sheet.py", "rotating_shelf_joinery_review.py")


def plan(job, model, spec):
    result = None
    if spec is not None:
        result = execute_standard(ALGORITHM, {"parameters": model["nominal_inputs"], "joinery_spec": spec})["result"]
        require(result["status"] in ("PASS", "FAIL"), "unexpected shelf joinery status")
    absent = [] if result else [SHEET, REPORT, *("scripts/" + name for name in SCRIPTS)]
    if not result or result["status"] != "PASS":
        absent.extend((STEP, HOLES, BORES, DOWELS))
    for name in absent:
        path = job / name
        require(not path.exists() and not path.is_symlink(), "unexpected joinery artifact: " + name)
    return result


def _rows(plan):
    """Directions point into solid material. The right wing swaps U and V at 90 degrees."""
    spec = plan["candidate"]
    dowels, holes = [], []
    embed = spec["face_embed_mm"]
    edge = float(Fraction(str(spec["dowel_length_mm"])) - Fraction(str(embed)))
    for c in plan["connectors"]:
        dowels.append((c["id"], c["wing"], c["level"], c["contact"], c["station_mm"],
                       c["face_part"], c["edge_part"], c["face_hole"], c["edge_hole"],
                       spec["dowel_diameter_mm"], spec["dowel_length_mm"], embed, edge, 1, DRAFT))
    for h in plan["holes"]:
        u, v, z = h["entry_uvz_mm"]
        du, dv, dz = h["direction_uvz"]
        x, y, dx, dy = (u, v, du, dv) if h["part_id"][0] == "L" else (v, u, dv, du)
        holes.append((h["id"], h["connector_id"], h["part_id"], h["role"], h["diameter_mm"],
                      h["depth_mm"], u, v, z, du, dv, dz, x, y, z, dx, dy, dz, DRAFT))
    return {
        DOWELS: _csv(("connector_id", "wing", "level", "contact", "station_mm", "face_part", "edge_part",
                      "face_hole", "edge_hole", "dowel_diameter_mm", "dowel_length_mm", "face_embed_mm",
                      "edge_embed_mm", "quantity", "authority"), dowels),
        BORES: _csv(("hole_id", "connector_id", "part_id", "role", "diameter_mm", "depth_mm",
                     "entry_u_mm", "entry_v_mm", "entry_z_mm", "into_u", "into_v", "into_z",
                     "world_x_mm", "world_y_mm", "world_z_mm", "world_dx", "world_dy", "world_dz",
                     "authority"), holes),
        HOLES: (json.dumps({"holes": plan["holes"]}, sort_keys=True, allow_nan=False,
                           separators=(",", ":")) + "\n").encode(),
    }


def packet(job, model, result, revision, hashes, recheck, run_worker):
    passed = result["status"] == "PASS"
    panels = sum(p["kind"] == "PANEL" for p in model["parts"])
    count = len(result["connectors"])
    require(count == (12 * (model["nominal_inputs"]["opening_count"] + 1) if passed else 0)
            and 2 * count == len(result["holes"]), "unexpected joinery pattern count")
    files = [[REPORT, "shelf_joinery_report", DRAFT], [SHEET, "shelf_joinery_sheet", DRAFT]]
    data = {SHEET: sheet(model, result, revision, job.name)}
    if passed:
        data.update(_rows(result))
        files.extend([[DOWELS, "shelf_dowels", DRAFT], [BORES, "shelf_blind_holes", DRAFT],
                      [HOLES, "shelf_hole_coordinates", DRAFT], [STEP, "shelf_bored_panels", DRAFT]])
    for path, expected in data.items():
        if not recheck:
            with (job / path).open("xb") as stream:
                stream.write(expected)
        require(regular(job, path, 1024 * 1024) == expected, "shelf joinery evidence changed: " + path)
        hashes[path] = digest(expected)
    validation = None
    if passed:
        expected = {"ok": True, "panels": panels, "holes": 2 * count,
                    "units": "mm", "production_release": "NONE"}
        if not recheck:
            require(run_worker("--build") == expected, "incomplete shelf joinery STEP")
        hashes[STEP] = digest(regular(job, STEP, 18 * 1024 * 1024))
        validation = run_worker("--validate")
        require(validation == expected, "incomplete shelf blind hole check")
    return files, {
        **result, "job_id": job.name, "revision_sha256": revision,
        "algorithm_id": ALGORITHM, "algorithm_version": lookup(ALGORITHM)["version"],
        "dowel_count": count, "hole_count": 2 * count, "step_validation": validation,
        "artifact_sha256": {path: hashes[path] for path in (*data, STEP) if path in hashes},
        "nominal_assembly_sha256": hashes["engineering/assembly-90.step"],
        "manufacturing_readiness": "BLOCKED", "machine_execution": "DISABLED",
    }


def attach(result, report):
    channel = result["channels"]["engineering"]
    status = report["status"]
    channel.update(joinery_dimensions=status, joinery_report=REPORT, joinery_review=SHEET)
    if status == "PASS":
        channel.update(bored_panels=STEP, blind_holes=BORES, dowels=DOWELS,
                       dowel_count=report["dowel_count"], blind_hole_count=report["hole_count"])
    result["checks"].extend([
        {"id": "shelf_joinery", "status": status, "method": ALGORITHM, "report_artifact_id": REPORT,
         "scope": "Paired blind dowels with nominal station, cover and web checks. Strength unverified."},
        {"id": "shelf_joinery_step", "status": "PASS" if status == "PASS" else "NOT_RUN",
         "method": "Independent OCCT solid and blind cylinder readback", "report_artifact_id": REPORT,
         "scope": "Proposed bored boards in the 90-degree pose. No physical drilling or hardware approval."}])
    result["warnings"].append("Only the separate joinery study includes the proposed dowel holes. "
                              "Nominal panel DXFs and full assemblies remain unchanged.")
    if status == "FAIL":
        result["warnings"].append("Joint geometry failed. No bored panels or connector schedules were issued.")
    elif not report["tolerance_checks"]:
        result["warnings"].append("Dowel sizing is nominal. No declared tolerance limits were checked.")
    elif report["tolerance_checks"]["contact_possible"]:
        result["warnings"].append("Dowel contact is possible at the declared limits. Verify fit and glue clearance.")
