"""Verify a G3 study without publishing files or changing an engineering revision."""
import json
import re
import tempfile
from pathlib import Path

from i2p_domain.structure_process import SCHEMA, plan_process
from i2p_domain.structure_verify import evaluate, guide
from i2p_math.contracts import require
from i2p_math.geometry.assembly_pose import ident, vec
from i2p_math.rigid_stability import index
from .cadquery_adapter import candidates, digest, parse_report, regular, run_process, write_json
from .structure_process import snapshot

WORKER = Path(__file__).with_name("structure_verify_engine.py").resolve()


def locations(config, study):
    require(isinstance(config, dict), "Stability declarations required")
    members = {p["part_id"]: p for p in study["members"]}
    points = []
    for s in index(config.get("supports"), ("part_id", "point_mm"), 3, 64, "support").values():
        key = ident(s["part_id"])
        require(key in members and members[key]["core"]["origin_mm"]["z"] == 0 and vec(s["point_mm"])[2] == 0,
                "Support must lie on a floor member at Z zero")
        points.append(s)
    for case in index(config.get("load_cases"), ("point_loads",), 1, 8, "case").values():
        for row in index(case["point_loads"], ("part_id", "point_mm", "force_N"), 0, 32, "load").values():
            require(ident(row["part_id"]) in members and vec(row["point_mm"])[2] >= 0, "Invalid point load")
            points.append(row)
    return points


def load_study(folder, receipt_sha256, study_id, study_sha256):
    model, step = snapshot(folder, receipt_sha256)
    require(isinstance(study_id, str) and re.fullmatch("[0-9a-f]{32}", study_id), "Invalid study ID")
    root = Path(folder).parent.parent / "structure-studies" / study_id
    require(root.resolve(strict=True) == root, "Invalid study path")
    raw = regular(root, "receipt.json", 32768)
    require(digest(raw) == study_sha256, "Changed study receipt")
    receipt = json.loads(raw)
    require(receipt["schema_version"] == SCHEMA and receipt["study_id"] == study_id and
            receipt["preview_id"] == Path(folder).name and receipt["receipt_sha256"] == receipt_sha256,
            "Study and candidate differ")

    def read(name):
        data = regular(root, name)
        require(digest(data) == receipt["files"][name], "Changed study artifact: " + name)
        return data

    plan = json.loads(read("plan.json"))
    study = plan_process(model, plan)
    saved = json.loads(read("report.json"))
    require(study["status"] == "NEED_CAD_CHECK" and saved["status"] == "READY_FOR_REVIEW"
            and all(study[k] == saved[k] for k in ("members", "joinery", "hardware")),
            "Recreate the process study with the current geometry and joint solver")
    return model, study, plan, read, step


def verify(folder, receipt_sha256, study_id, study_sha256, scenario, configuration):
    model, study, plan, read, _ = load_study(folder, receipt_sha256, study_id, study_sha256)
    return review(model, study, plan, read, scenario, configuration)


def review(model, study, plan, read, scenario, configuration):
    if scenario is None:
        return guide(model, study)
    require(isinstance(scenario, dict), "Expected a scenario")
    if "stability" not in scenario:
        return evaluate(model, study, plan, scenario)
    points = locations(scenario["stability"], study)
    choices = candidates(configuration)
    require(choices, "Set I2P_CAD_PYTHON to a CadQuery interpreter")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        write_json(work / "input.json", {"members": study["members"], "holes": study["joinery"]["holes"],
                                         "points": points})
        (work / "drilled-cores.step").write_bytes(read("drilled-cores.step"))
        out, _ = run_process(choices[0], WORKER, [], 250, cwd=work, isolated=True)
        cad = parse_report(out)
        require(cad.get("ok") is True, "Incomplete CAD measurement")
    result = evaluate(model, study, plan, scenario, cad["measured"])
    result["step_check"] = {"status": "PASS", "cadquery_version": cad["cadquery_version"],
                            "solids": len(cad["measured"]), "points": len(points),
                            "worker_sha256": digest(WORKER.read_bytes())}
    return result
