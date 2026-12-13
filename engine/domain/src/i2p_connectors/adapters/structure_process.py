"""Process studies are separate from both the input candidate and reviewed jobs."""
import csv
import json
import re
import tempfile
from pathlib import Path

from i2p_domain.structure import structure_draft
from i2p_domain.structure_process import LIMITS, SCHEMA, plan_process, template
from i2p_math.contracts import require
from i2p_math.manufacturing.member_stock import mass_kg
from i2p_math.precision import format_number
from .cadquery_adapter import candidates, digest, parse_report, regular, run_process, write_json
from .structure_cad import geometry, WORKER as GEOMETRY_WORKER

WORKER = Path(__file__).with_name("structure_process_engine.py").resolve()
FILES = ("plan.json", "report.json", "members.csv", "bands.csv", "hardware.csv", "holes.csv", "drilled-cores.step")


def snapshot(folder, pin):
    root = Path(folder)
    require(root.is_absolute() and root.resolve(strict=True) == root and root.parent.name == "structure-candidates"
            and re.fullmatch("[0-9a-f]{32}", root.name), "Expected a local candidate")
    raw = regular(root, "receipt.json", 32768)
    require(digest(raw) == pin, "Stale candidate")
    receipt = json.loads(raw)
    require(receipt["schema_version"] == "i2p-structure-candidate/1.0" and receipt["preview_id"] == root.name
            and receipt["authority"] == "CONCEPT_ONLY" and receipt["production_release"] == "NONE",
            "Unexpected candidate")

    def read(name):
        data = regular(root, name)
        require(receipt["files"][name] == digest(data), "Changed candidate file: " + name)
        return data

    request = json.loads(read("request.json"))
    draft = json.loads(read("draft.json"))
    profiles = request.pop("profiles", {})
    require(request.pop("run_id", None) == receipt["run_id"] and
            request.pop("source_binding_sha256", None) == receipt["source_binding_sha256"], "Source mismatch")
    rebuilt = structure_draft(source=draft["source"], **request)
    model = geometry(rebuilt, profiles)
    require(model == json.loads(read("geometry.json")), "Candidate geometry changed. Regenerate the CAD preview.")
    return model, read("assembly.step")


def table(root, name, headers, rows):
    with (root / name).open("x", newline="", encoding="utf-8-sig") as stream:
        writer = csv.writer(stream)
        writer.writerow(headers.split())
        for row in rows:
            writer.writerow([format_number(v) if isinstance(v, float) else v for v in row])


def xyz(point):
    return [point[k] for k in "xyz"]


def schedules(root, study, plan):
    rows = []
    for p, result in zip(study["members"], study["cad"]["members"], strict=True):
        require(p["part_id"] == result["part_id"], "Unexpected CAD member order")
        material = plan["materials"][p["material"]]
        result["estimated_net_kg"] = mass_kg(result["net_volume_mm3"], material["density_kg_m3"])
        rows.append([p["part_id"], p["material"], p["form"], material["grade"], material["specification"],
                     material["source"], p["core"]["profile"]["type"], p["local_axes"]["normal"][1],
                     p["grain_axis"], p["gauge_mm"], p["trim_mm"], *xyz(p["finished_mm"]), *xyz(p["core"]["size_mm"]),
                     *xyz(p["rough_size_mm"]), result["hole_count"], result["estimated_net_kg"]])
    table(root, "members.csv", "part_id material form grade specification source profile normal grain gauge_mm trim_mm "
          "finished_x_mm finished_y_mm finished_z_mm core_x_mm core_y_mm core_z_mm "
          "rough_x_mm rough_y_mm rough_z_mm holes estimated_net_kg", rows)
    table(root, "bands.csv", "part_id edge code length_mm thickness_mm width_mm specification source",
          ([r["part_id"], r["edge"], r["code"], r["length_mm"],
            *(plan["bands"][r["code"]][k] for k in ("thickness_mm", "width_mm", "specification", "source"))]
           for r in study["edge_runs"]))
    table(root, "hardware.csv", "code kind quantity part_ids diameter_mm length_mm description source",
          ([k, s["kind"], v["quantity"], " ".join(v["part_ids"]), s.get("diameter_mm", ""), s.get("length_mm", ""),
            s.get("description", s.get("applicability")), s["source_locator"]]
           for k, v in plan["hardware"].items() for s in [v["spec"]]))
    hardware = {c["connector_id"]: c["hardware_item_id"] for c in study["joinery"]["connectors"]}
    table(root, "holes.csv", "hole_id connector_id hardware part_id diameter_mm depth_mm x_mm y_mm z_mm "
          "core_x_mm core_y_mm core_z_mm dx dy dz",
          ([h["hole_id"], h["connector_id"], hardware[h["connector_id"]], h["part_id"], h["diameter_mm"], h["depth_mm"],
            *xyz(h["entry_mm"]), *xyz(h["core_entry_mm"]), *xyz(h["direction"])] for h in study["joinery"]["holes"]))


def generate(folder, receipt_sha256, plan, directory, configuration):
    model, step = snapshot(folder, receipt_sha256)
    base = {"ok": True, "schema_version": SCHEMA, **LIMITS}
    if plan is None:
        return {**base, "status": "NEED_PLAN", "template": template(model),
                "members": model["members"], "contacts": model["contacts"]}
    study = plan_process(model, plan)
    if study["status"] != "NEED_CAD_CHECK":
        return {**base, **study}
    root = Path(directory)
    require(root.is_absolute() and root.resolve(strict=True) == root and not any(root.iterdir())
            and root.parent == Path(folder).parent.parent / "structure-studies"
            and re.fullmatch(r"[.]pending-[0-9a-f]{32}", root.name), "Expected an empty study workspace")
    choices = candidates(configuration)
    require(choices, "Set I2P_CAD_PYTHON to a CadQuery interpreter")
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        work = Path(tmp)
        write_json(work / "input.json", {"geometry": model, "study": study})
        (work / "assembly.step").write_bytes(step)
        out, _ = run_process(choices[0], WORKER, [], 250, cwd=work, isolated=True)
        cad = parse_report(out)
        require(cad.get("ok") is True and cad["step_solids"] == len(study["members"])
                and sum(r["hole_count"] for r in cad["members"]) == study["joinery"]["hole_count"],
                "Incomplete CAD report")
        with (root / "drilled-cores.step").open("xb") as stream:
            stream.write(regular(work, "drilled-cores.step"))
    study.update(status="READY_FOR_REVIEW", preview_id=Path(folder).name, receipt_sha256=receipt_sha256,
                 cad=cad, worker_sha256=digest(WORKER.read_bytes()), geometry_worker_sha256=digest(GEOMETRY_WORKER.read_bytes()))
    schedules(root, study, plan)
    write_json(root / "plan.json", plan)
    write_json(root / "report.json", study)
    return {**base, "status": study["status"], "files": {n: digest(regular(root, n)) for n in FILES},
            "member_count": len(study["members"]), "connector_count": study["joinery"]["connector_count"],
            "hole_count": study["joinery"]["hole_count"], "unmodelled_accessories": study["unmodelled_accessories"]}
