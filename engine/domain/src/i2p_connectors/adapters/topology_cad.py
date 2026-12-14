"""Adaptive topology study pinned to component and optional surface receipts."""
import json
from pathlib import Path
import re

from i2p_domain.topology import LIMITS, SCOPE, connectivity, plan
from i2p_math.contracts import require
from .cadquery_adapter import candidates, digest, parse_report, regular, run_process, write_json
from .structure_cad import verify_files, WORKER as GEOMETRY_WORKER
from .structure_process import table, xyz

WORKER = Path(__file__).with_name("topology_engine.py").resolve()
FILES = ("plan.json", "geometry.json", "assembly.step", "model.glb", "exploded.svg", "report.json",
         "topology.json", "zones.csv", "interfaces.csv")


def snapshot(folder, pin, kind):
    root = Path(folder)
    require(root.is_absolute() and root.resolve(strict=True) == root and root.parent.name == kind+"-candidates"
            and re.fullmatch("[0-9a-f]{32}", root.name), "Invalid local candidate")
    raw = regular(root, "receipt.json", 32768)
    require(digest(raw) == pin, "Changed " + kind + " receipt")
    receipt = json.loads(raw)
    require(receipt["schema_version"] == "i2p-"+kind+"-candidate/1.0" and receipt["preview_id"] == root.name
            and receipt["authority"] == "CONCEPT_ONLY" and receipt["production_release"] == "NONE", "Invalid parent")

    def read(name):
        content = regular(root, name)
        require(receipt["files"][name] == digest(content), "Changed parent file " + name)
        return json.loads(content)

    return read


def schedules(root, proposal, model, report):
    rows = []
    cells = {c["id"]: c for c in proposal["layout"]["cells"]}
    for part, data in zip(model["members"], report["members"], strict=True):
        key = part["id"]
        rows.append([key, proposal["material"], *xyz(part["origin_mm"]), *xyz(part["size_mm"]),
                     cells[key]["deviation_bound_mm"], data["volume_mm3"]])
    table(root, "zones.csv", "zone material x_mm y_mm z_mm width_mm depth_mm height_mm deviation_bound_mm volume_mm3", rows)
    table(root, "interfaces.csv", "from to normal_axis area_mm2",
          ([c["from"], c["to"], c["normal_axis"], c["area_mm2"]] for c in report["contacts"]))


def process(folder, pin, surface_folder, surface_pin, design, directory, configuration):
    parent = snapshot(folder, pin, "component")
    require((surface_folder is None) == (surface_pin is None), "Incomplete surface binding")
    surface = None
    if surface_folder is not None:
        read = snapshot(surface_folder, surface_pin, "surface")
        original = read("request.json")
        require(original.get("component_id") == Path(folder).name and original.get("component_sha256") == pin,
                "G9 must use the same G8 parent")
        surface = read("study.json")
    proposal = plan(parent("geometry.json"), parent("report.json"), surface, design)
    if directory is None:
        return proposal
    require(design is not None, "Select a topology design")
    root = Path(directory)
    require(root.is_absolute() and root.resolve(strict=True) == root and not any(root.iterdir())
            and root.parent.name == "topology-candidates" and re.fullmatch(r"[.]pending-[0-9a-f]{32}", root.name),
            "Expected an empty topology workspace")
    choices = candidates(configuration)
    require(choices, "Set I2P_CAD_PYTHON to a CadQuery interpreter")
    write_json(root / "plan.json", proposal)
    out, _ = run_process(choices[0], WORKER, [], 300, cwd=root, isolated=True)
    report = parse_report(out)
    require(report.get("ok") is True, "Topology CAD failed")
    model = json.loads(regular(root, "geometry.json"))
    verify_files(root, model, report, max_bytes=16*1024*1024, max_triangles=400000)
    graph = connectivity([p["id"] for p in model["members"]], report["contacts"])
    require(graph["connected"], "Trimmed zones are disconnected")
    write_json(root / "topology.json", dict(**LIMITS, product=proposal["product"], zones=graph,
                                            replaced_member=proposal["target_id"], parent_mates="NOT_REVALIDATED"))
    schedules(root, proposal, model, report)
    report.update(**LIMITS, scope=SCOPE, target_id=proposal["target_id"], basis=proposal["basis"],
                  original_pattern_status=proposal.get("surface_reference", {}).get("original_pattern_status"),
                  parent_mates="NOT_REVALIDATED",
                  parent_sha256=pin, surface_sha256=surface_pin, interface_count=len(graph["contacts"]),
                  worker_sha256=digest(WORKER.read_bytes()), geometry_worker_sha256=digest(GEOMETRY_WORKER.read_bytes()),
                  surface_worker_sha256=digest(WORKER.with_name("surface_engine.py").read_bytes()),
                  checks=["TRIMMED_FOOTPRINT_AREA", "CLOSED_STEP", "STEP_INTERSECTION", "FACE_CONTACTS",
                          "CONNECTED_ZONES", "GLB_PARTS_BOUNDS_VOLUME"])
    write_json(root / "report.json", report)
    return dict(ok=True, files={name: digest(regular(root, name)) for name in FILES})
