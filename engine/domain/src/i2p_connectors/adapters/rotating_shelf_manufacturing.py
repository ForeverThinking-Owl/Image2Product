"""Nominal drawing packet for a reviewed shelf. Candidate fit never changes the IR."""
from i2p_math.execution import execute_standard
from i2p_math.industries.furniture.rotating_shelf_pivot import ALGORITHM
from i2p_math.registry import lookup

from .cadquery_adapter import digest, regular, require
from .rotating_shelf_drawings import drawings, panel_info, verify_drawings
from .rotating_shelf_schedules import _csv
from .rotating_shelf_sheet import sheet

SCHEMA = "i2p-shelf-manufacturing/1.0"
REPORT = "reports/shelf-manufacturing.json"
REGISTER = "engineering/panel-register.csv"
SHEET = "engineering/shelf-review.html"
FOLDER = "engineering/panels"
DRAFT = "ENGINEERING_DRAFT"


def _register(model, panels):
    """Report finished nominal face extents in each drawing's own axes."""
    columns = ("part_id", "wing", "profile", "quantity", "basis", "width_mm", "height_mm",
               "thickness_mm", "base_z_mm", "through_bore_x_mm", "through_bore_y_mm",
               "through_bore_diameter_mm", "edge_profile", "material", "banding",
               "joinery", "drawing", "part_step", "authority")
    rows = []
    for part in panels:
        info = panel_info(model, part)
        part_id = part["id"]
        x, y = info["bore_center_mm"] or (None, None)
        rows.append((part_id, part["rigid_group"], part["footprint"], 1, info["basis"],
                     info["width_mm"], info["height_mm"], info["thickness_mm"], part["base_z_mm"],
                     x, y, info["bore_diameter_mm"],
                     "BLANK_PLUS_SECTION" if info["blank_only"] else "NOMINAL_OUTLINE",
                     "UNRESOLVED", "UNRESOLVED", "UNRESOLVED", f"panels/{part_id}.dxf",
                     f"parts/{part_id}.step", DRAFT))
    return _csv(columns, rows)


def packet(job, model, candidate, revision, motion, hashes, recheck):
    """Reconstruct the expected set, then parse the actual on-disk drawings."""
    panels = [p for p in model["parts"] if p["kind"] == "PANEL"]
    pivot = execute_standard(ALGORITHM, {"parameters": model["nominal_inputs"],
                                         "pivot_spec": candidate})["result"]
    expected = drawings(model)
    require(set(expected) == {f"{FOLDER}/{p['id']}.dxf" for p in panels}, "shelf drawing set mismatch")
    wall = motion["result"]["wall_check"]
    artifacts = {**expected, REGISTER: _register(model, panels),
                 SHEET: sheet(model, pivot, revision, job.name, wall)}
    if not recheck:
        (job / FOLDER).mkdir()
        for path, data in artifacts.items():
            with (job / path).open("xb") as stream:
                stream.write(data)
    actual = {path: regular(job, path, 1024 * 1024) for path in expected}
    require({p.name for p in (job / FOLDER).iterdir()} == {p["id"] + ".dxf" for p in panels},
            "unexpected files in shelf drawing folder")
    validation = verify_drawings(model, actual)
    require(validation["status"] == "PASS" and validation["panels"] == len(panels)
            and validation["through_bores"] == pivot["nominal"]["sleeve_count"],
            "shelf drawing and pivot inventories differ")
    actual.update({path: regular(job, path, 1024 * 1024) for path in (REGISTER, SHEET)})
    require(actual == artifacts, "shelf drawing packet differs from the reviewed design")
    hashes.update({path: digest(data) for path, data in actual.items()})
    report = {
        "schema_version": SCHEMA, "profile_id": model["profile_id"], "job_id": job.name,
        "revision_sha256": revision, "units": "mm", "authority": DRAFT, "production_release": "NONE",
        "scenario_sha256": motion["scenario_sha256"], "wall_check": wall,
        "algorithm_id": ALGORITHM, "algorithm_version": lookup(ALGORITHM)["version"],
        "pivot": pivot, "drawings": validation,
        "artifact_sha256": {path: hashes[path] for path in artifacts},
        "source_step_sha256": {path: sha for path, sha in hashes.items() if path.endswith(".step")},
        "manufacturing_readiness": "BLOCKED", "machine_execution": "DISABLED",
        "open_items": ["Material grade, stock thickness, grain and banding allowances",
                       "Joint locations, fasteners, drilling and retention",
                       "Pivot support, cap fastening, spacers, travel limits and measured fit",
                       "Load, stability, actual room clearance and first-article inspection"],
    }
    files = [[path, "nominal_panel_dxf", DRAFT] for path in expected]
    files.extend([[REGISTER, "panel_register", DRAFT], [SHEET, "shelf_review", DRAFT],
                  [REPORT, "shelf_manufacturing_review", DRAFT]])
    return files, report


def attach_review(result, report):
    """Keep geometric evidence, dimensional fit, and release authority distinct."""
    status = report["pivot"]["status"]
    result["channels"]["engineering"].update({
        "entry": SHEET, "panel_register": REGISTER, "panel_drawings": FOLDER,
        "manufacturing_report": REPORT, "drawing_count": report["drawings"]["panels"],
        "pivot_dimensions": status, "manufacturing_readiness": report["manufacturing_readiness"]})
    result["checks"].extend([
        {"id": "shelf_panel_drawings", "status": "PASS", "method": "Independent nominal DXF readback",
         "scope": "Millimetres, panel IDs, closed contours, arcs, pivot bores and back sections.",
         "report_artifact_id": REPORT},
        {"id": "shelf_pivot_dimensions", "status": "NOT_RUN" if status == "NEED_DATA" else status,
         "method": ALGORITHM, "scope": "Declared sleeve dimensions at fixed datums. Hardware unqualified.",
         "report_artifact_id": REPORT}])
    if status == "NEED_DATA":
        result["warnings"].append("Pivot dimensions unchecked. Supply a sourced unflanged sleeve candidate.")
    elif status == "FAIL":
        result["warnings"].append("Pivot candidate failed dimensional checks: " +
                                  ", ".join(report["pivot"]["failures"]) + ".")
    result["warnings"].append("Nominal drawings only. No material, edge allowance, fastening or cutting approval.")
