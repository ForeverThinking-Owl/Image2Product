"""Revision-bound shelf stock and steel housing proposals. Never combine their drilling files."""
import json

from i2p_math.execution import execute_standard
from i2p_math.industries.furniture import rotating_shelf_stock as boards, rotating_shelf_hub as seat
from i2p_math.registry import lookup

from .cadquery_adapter import digest, regular, require
from .rotating_shelf_schedules import _csv
from .rotating_shelf_stock_drawings import FOLDER, drawings, verify_drawings
from .rotating_shelf_stock_sheet import sheet

DRAFT = "ENGINEERING_DRAFT"
SHEET = "engineering/stock-review.html"
REPORT = "reports/shelf-production-study.json"
CUTS = "engineering/stock-cutlist.csv"
BOM = "engineering/hub-components.csv"
GEOMETRY = "engineering/hub-geometry.json"
STEP = "engineering/hub-detail.step"
WORKER = "rotating_shelf_hub_step.py"
SCRIPTS = (WORKER, "rotating_shelf_stock_sheet.py", "rotating_shelf_stock_drawings.py",
           "rotating_shelf_stock_review.py")


def _passed(result):
    return result is not None and result["status"] == "PASS"


def _check(failures):
    return {"status": "FAIL" if failures else "PASS", "failures": failures}


def plan(job, model, stock_spec, hub_spec, joints):
    p = model["nominal_inputs"]

    def evaluate(algorithm, **fields):
        result = execute_standard(algorithm, {"parameters": p, **fields})["result"]
        require(result["status"] in ("PASS", "FAIL") and result["production_release"] == "NONE",
                "unexpected shelf study status")
        return result

    stock = evaluate(boards.ALGORITHM, stock_spec=stock_spec) if stock_spec is not None else None
    hub = evaluate(seat.ALGORITHM, hub_spec=hub_spec) if hub_spec is not None else None
    absent = [] if stock or hub else [SHEET, REPORT, *("scripts/" + name for name in SCRIPTS)]
    if not _passed(stock):
        absent.extend((CUTS, FOLDER))
    if not _passed(hub):
        absent.extend((STEP, BOM, GEOMETRY))
    for name in absent:
        path = job / name
        require(not path.exists() and not path.is_symlink(), "unexpected shelf study artifact: " + name)
    if not stock and not hub:
        return None
    # Each proposal stands on its own. Report interactions separately so a
    # conflict never silently changes a passing individual calculation.
    joint_spec = joints["candidate"] if _passed(joints) else None
    skipped = {"status": "NOT_RUN", "failures": []}
    if stock:
        stock["joinery_web"] = (_check(boards.check_joinery(p, stock_spec, joint_spec))
                                if _passed(stock) and joint_spec else skipped)
    if hub:
        hub["substrate_web"] = (_check(seat.check_substrate(p, stock_spec, hub_spec, joint_spec))
                                if _passed(hub) and _passed(stock) else skipped)
    return stock, hub


def _cutlist(plan):
    header = ("part_id", "wing", "profile", "stock_id", "thickness_mm", "drawing_axes", "grain_local",
              "grain_drawing", "face_a", "face_b", "finished_w_mm", "finished_h_mm", "substrate_w_mm",
              "substrate_h_mm", "rough_w_mm", "rough_h_mm", "rotate_to_sheet_deg", "band_path",
              "band_build_mm", "band_net_mm", "band_blank_mm", "quantity", "substrate_dxf", "authority")
    return _csv(header, ((r["id"], r["wing"], r["footprint"], r["material_id"], r["thickness_mm"],
                          r["basis"], r["grain_axis"], r["grain_on_drawing"], r["face_a"], r["face_b"],
                          *r["finished_mm"], *r["substrate_mm"], *r["rough_mm"], r["sheet_rotation_deg"],
                          r["band_path"], plan["candidate"]["band_mm"] if r["band_path"] != "NONE" else 0,
                          r["band_net_mm"], r["band_blank_mm"], 1, "substrates/" + r["id"] + ".dxf", DRAFT)
                         for r in plan["panels"]))


def packet(job, model, study, revision, hashes, recheck, run_worker):
    stock, hub = study
    files = [[REPORT, "shelf_production_study", DRAFT]]
    artifacts = {}

    def save(path, kind, expected):
        if not recheck:
            with (job / path).open("xb") as stream:
                stream.write(expected)
        data = regular(job, path, 1024 * 1024)
        require(data == expected, "shelf study evidence changed: " + path)
        files.append([path, kind, DRAFT])
        artifacts[path] = digest(data)
        return data

    save(SHEET, "shelf_stock_review", sheet(model, stock, hub, revision, job.name))
    patterns = validation = None
    if _passed(stock):
        save(CUTS, "shelf_stock_cutlist", _cutlist(stock))
        folder = job / FOLDER
        if not recheck:
            folder.mkdir()
        expected = drawings(model, stock)
        require(folder.is_dir() and not folder.is_symlink()
                and (not recheck or set(folder.iterdir()) == {job / path for path in expected}),
                "unexpected substrate drawing inventory")
        actual = {path: save(path, "shelf_substrate_dxf", data) for path, data in expected.items()}
        patterns = verify_drawings(model, stock, actual)
        require(patterns["status"] == "PASS" and patterns["panels"] == stock["totals"]["panels"],
                "incomplete shelf substrate verification")
    if _passed(hub):
        columns = ("id", "role", "quantity", "od_mm", "id_mm", "length_mm", "note")
        save(BOM, "shelf_hub_components", _csv((*columns, "authority"),
             [tuple(row[key] for key in columns) + (DRAFT,) for row in hub["components"]]))
        save(GEOMETRY, "shelf_hub_geometry", (json.dumps(hub["geometry"], sort_keys=True, allow_nan=False,
                                                        separators=(",", ":")) + "\n").encode())
        expected = {"ok": True, "units": "mm", "solids": 7, "production_release": "NONE"}
        if not recheck:
            require(run_worker("--build") == expected, "incomplete shelf hub STEP")
        artifacts[STEP] = digest(regular(job, STEP, 18 * 1024 * 1024))
        validation = run_worker("--validate")
        require(validation == expected, "incomplete shelf hub readback")
        files.append([STEP, "shelf_hub_detail", DRAFT])
    hashes.update(artifacts)
    return files, {
        "schema_version": "i2p-shelf-production-study/1.0", "job_id": job.name, "revision_sha256": revision,
        "algorithms": {key: lookup(key)["version"] for key, plan in
                       ((boards.ALGORITHM, stock), (seat.ALGORITHM, hub)) if plan},
        "stock": stock, "hub": hub, "drawing_validation": patterns, "step_validation": validation,
        "artifact_sha256": artifacts, "nominal_assembly_sha256": hashes["engineering/assembly-90.step"],
        "authority": DRAFT, "hardware_check": "NOT_RUN", "manufacturing_readiness": "BLOCKED",
        "machine_execution": "DISABLED", "production_release": "NONE",
    }


def attach(result, report):
    channel = result["channels"]["engineering"]
    channel.update(stock_review=SHEET, production_study_report=REPORT)

    def check(name, status, method, scope):
        result["checks"].append({"id": "shelf_" + name, "status": status, "method": method,
                                 "report_artifact_id": REPORT, "scope": scope})
        if status == "FAIL":
            result["warnings"].append(scope + " Check the failed limits before proceeding.")

    stock, hub = report["stock"], report["hub"]
    if stock:
        channel["stock_dimensions"] = stock["status"]
        check("stock", stock["status"], boards.ALGORITHM, "Individual substrate and oriented sheet fit.")
        check("stock_joinery", stock["joinery_web"]["status"], boards.ALGORITHM,
              "Web at nominal dowel stations after edge compensation.")
        check("substrate_drawings", "PASS" if _passed(stock) else "NOT_RUN", "R2000 drawing readback",
              "Substrate outlines in mm with the original pivot bore. No dowel drilling.")
        if _passed(stock):
            channel.update(stock_cutlist=CUTS, substrate_folder=FOLDER, substrate_count=stock["totals"]["panels"])
            result["warnings"].append("Check actual stock and edge build. Blank fit excludes nesting and kerf.")
    if hub:
        channel["hub_dimensions"] = hub["status"]
        check("hub", hub["status"], seat.ALGORITHM, "Alternative steel housing and fastener dimensions.")
        check("hub_substrate", hub["substrate_web"]["status"], seat.ALGORITHM,
              "Hub pocket web on the proposed substrate, including any passing arm dowel pattern.")
        check("hub_step", "PASS" if _passed(hub) else "NOT_RUN", "Independent OCCT detail readback",
              "Single proposed arm with housing, installed sleeve and four screw cores.")
        if _passed(hub):
            channel.update(hub_detail=STEP, hub_components=BOM)
            result["warnings"].append("The hub needs a new confirmed panel revision and washer review. "
                                      "Do not combine its bore with existing DXFs or the original stack.")
