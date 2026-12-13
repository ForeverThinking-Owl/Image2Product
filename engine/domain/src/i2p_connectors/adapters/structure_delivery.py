"""Stage and verify a local review archive without touching either parent snapshot."""
import re
import tempfile
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

from i2p_domain.structure_package import BASE, drawing_views, holds, layout, route, stock_guide
from i2p_domain.structure_sheets import page
from i2p_math.contracts import require
from .cadquery_adapter import candidates, digest, parse_report, regular, run_process, write_json
from .structure_process import table
from .structure_verification import load_study, review

WORKER = Path(__file__).with_name("structure_package_engine.py").resolve()
OUTPUTS = ("index.html", "manifest.json", "review.zip")


def schedules(root, study, plan, stock, result, operations, views):
    report = result["report"]
    usage = report["stock_option_usage"]
    rows, purchases = [], []
    for option in stock["options"]:
        key = option["id"]
        if key not in usage:
            continue
        item = usage[key]
        mat = plan["materials"][option["material"]]
        purchases.append([key, option["material"], mat["form"], option["kind"], option["gauge_mm"],
                          option["u_mm"], option["v_mm"], option["grain_axis"], item["sheets_used"],
                          item["cost_per_sheet"], item["total_cost"], option["source"]])
        rows.append([mat["form"], key, option["material"], item["sheets_used"], "unit",
                     item["total_cost"], option["source"], mat["specification"]])
    table(root, "stock.csv", "code material form kind gauge_mm u_mm v_mm grain_axis quantity unit_cost total_cost_"
          + stock["currency_code"] + " source", purchases)
    for sku, length in study["edge_totals_mm"].items():
        band = plan["bands"][sku]
        rows.append(["BAND_NET", sku, "", length, "mm", "", band["source"], band["specification"]])
    for sku, item in plan["hardware"].items():
        spec = item["spec"]
        rows.append([spec["kind"], sku, "", item["quantity"], "count", "", spec["source_locator"],
                     spec.get("description", spec.get("applicability"))])
    table(root, "bom.csv", "category code material quantity unit stock_cost_" + stock["currency_code"] +
          " source specification", rows)
    table(root, "operations.csv", "id part_id operation feature predecessors",
          ([t["id"], t["part_id"], t["operation"], t["feature"], " ".join(t["predecessors"])] for t in operations))
    table(root, "drawing-index.csv", "file part_id face axis_right axis_up drawing_hole_id hole_id a_mm b_mm diameter_mm depth_mm",
          ([v["file"], v["part_id"], v["face"], *v["axes"],
            *([h["id"], h["hole_id"], *h["point_mm"], h["diameter_mm"], h["depth_mm"]] if h else [""]*6)]
           for v in views for h in v["holes"] or [None]))
    for name, headers, records in (
        ("placements.csv", "piece_id sheet_id stock_id rotated x_mm y_mm u_mm v_mm", report["piece_placements"].values()),
        ("cuts.csv", "sequence_no sheet_id stock_id axis kerf_start_mm kerf_end_mm span_start_mm span_end_mm",
         result["cut_sequence"]),
        ("offcuts.csv", "remnant_id stock_id sheet_id x_mm y_mm u_mm v_mm material_id thickness_mm grain_axis candidate_status",
         result["candidate_remnants"])):
        table(root, name, headers, ([row[k] for k in headers.split()] for row in records))


def drawings(work, target, views, count, configuration):
    choices = candidates(configuration)
    require(choices, "Set I2P_CAD_PYTHON to a CadQuery and ezdxf interpreter")
    write_json(work / "views.json", views)
    out, _ = run_process(choices[0], WORKER, [], 90, cwd=work, isolated=True)
    report = parse_report(out)
    require(report.get("ok") is True and report["drawings"] == len(views)
            and report["blind_circles"] == count, "Incomplete DXF report")
    (target / "drawings").mkdir()
    for i, v in enumerate(views, 1):
        with (target / v["file"]).open("xb") as stream:
            stream.write(regular(work, f"{i:03}.dxf"))
    return dict(report, worker_sha256=digest(WORKER.read_bytes()))


def archive(root, target, manifest):
    names = sorted(p.relative_to(target).as_posix() for p in target.rglob("*") if p.is_file())
    hashes = {n: digest(regular(target, n)) for n in names}
    write_json(target / "manifest.json", dict(manifest, files=hashes))
    hashes["manifest.json"] = digest(regular(target, "manifest.json"))
    with ZipFile(root / "review.zip", "x", compression=ZIP_DEFLATED) as bundle:
        for name in hashes:
            bundle.write(target / name, name)
    with ZipFile(root / "review.zip") as bundle:
        require(bundle.namelist() == list(hashes) and all(digest(bundle.read(n)) == h for n, h in hashes.items()),
                "Archive readback mismatch")
    for name in ("manifest.json", "index.html"):
        with (root / name).open("xb") as stream:
            stream.write(regular(target, name))


def generate(folder, receipt_sha256, study_id, study_sha256, stock, scenario, directory, configuration):
    model, study, plan, read, step = load_study(folder, receipt_sha256, study_id, study_sha256)
    if stock is None:
        return stock_guide(study, plan)
    require(isinstance(scenario, dict) and {"assembly", "stability"} <= scenario.keys(),
            "Provide G4 assembly and stability scenarios")
    root = Path(directory)
    require(root.is_absolute() and root.resolve(strict=True) == root and not any(root.iterdir())
            and root.parent == Path(folder).parent.parent / "structure-packages"
            and re.fullmatch(r"[.]pending-[0-9a-f]{32}", root.name), "Expected empty package workspace")
    result = layout(study, plan, stock)
    if result["status"] != "PASS":
        return {**BASE, "status": "REVISE_STOCK", "reason": result["search_status"], "blocking": result["blocking"]}
    verification = review(model, study, plan, read, scenario, configuration)
    report = result["report"]
    views = drawing_views(study)
    operations = route(study, report["piece_placements"])
    summary = {**BASE, "status": "REVIEW_REQUIRED", "holds": holds(verification),
               "member_count": report["pieces"], "stock_units": report["sheets"], "cut_count": report["cut_count"],
               "currency_code": stock["currency_code"], "stock_cost": report["total_material_cost"],
               "hole_count": study["joinery"]["hole_count"], "drawing_count": len(views), "operation_count": len(operations)}
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        work = Path(tmp)
        target = work / "bundle"
        target.mkdir()
        dxf = drawings(work, target, views, summary["hole_count"], configuration)
        for name in ("members.csv", "bands.csv", "hardware.csv", "holes.csv", "drilled-cores.step", "plan.json", "report.json"):
            (target / name).write_bytes(read(name))
        (target / "assembly.step").write_bytes(step)
        for name, value in (("stock", stock), ("scenario", scenario), ("verification", verification),
                            ("nesting", result), ("geometry", model)):
            write_json(target / (name + ".json"), value)
        schedules(target, study, plan, stock, result, operations, views)
        html = page(summary, study, result, stock, views, operations, verification)
        (target / "index.html").write_text(html, encoding="utf-8")
        archive(root, target, {**summary, "preview_id": Path(folder).name, "receipt_sha256": receipt_sha256,
                               "study_id": study_id, "study_sha256": study_sha256, "dxf_readback": dxf,
                               "machine_check": "NOT_RUN", "nesting_replay": "PASS"})
    return {**summary, "files": {n: digest(regular(root, n)) for n in OUTPUTS}}
