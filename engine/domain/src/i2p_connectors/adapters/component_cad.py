"""Component planning and isolated local concept export."""
import math
import subprocess
from pathlib import Path
import re

from i2p_domain.components import assemble, catalog, LIMITS
from i2p_math.contracts import require
from i2p_math.manufacturing.member_stock import mass_kg
from .cadquery_adapter import candidates, digest, parse_report, regular, run_process, write_json
from .structure_cad import verify_files, WORKER as GEOMETRY_WORKER
from .structure_process import snapshot, table, xyz

WORKER = Path(__file__).with_name("component_engine.py").resolve()
FILES = ("geometry.json", "assembly.step", "report.json", "model.glb", "exploded.svg", "layers.csv", "materials.csv")


def probe(configuration):
    choices = candidates(configuration)
    if choices:
        try:
            out,_ = run_process(choices[0],WORKER,["--probe"],30,isolated=True)
            return parse_report(out)
        except (ValueError, OSError, IndexError, subprocess.TimeoutExpired):
            pass
    return dict(available=False, reason="Check CadQuery in I2P_CAD_PYTHON. Editing remains available.")


def schedules(root, recipe, model, report):
    def mass(volume, density):
        return mass_kg(volume, density) if density is not None else None

    from .fitting_geometry import cards
    stock = cards(recipe,model)
    totals = {}
    rows = []
    for part, data in zip(model["members"], report["members"], strict=True):
        sku = part["material"]
        card = stock[sku]
        volume = data["volume_mm3"]
        weight = mass(volume, card["density_kg_m3"])
        data.update(instance=part["instance"], layer=part["layer"], material=sku, nominal_mass_kg=weight)
        totals.setdefault(sku, []).append(volume)
        rows.append([part["instance"], part["layer"], part["id"], sku, card["kind"],
                     part.get("thickness_mm") or "", *xyz(part["size_mm"]), volume, weight])
    table(root, "layers.csv", "instance layer solid material kind thickness_mm x_mm y_mm z_mm volume_mm3 nominal_mass_kg", rows)
    summary = []
    for sku, volumes in totals.items():
        card = stock[sku]
        volume = math.fsum(volumes)
        summary.append([sku, card["specification"], card["source"], len(volumes), volume,
                        card["density_kg_m3"], mass(volume, card["density_kg_m3"])])
    table(root, "materials.csv", "material specification source solids volume_mm3 density_kg_m3 nominal_mass_kg", summary)
    missing = [r[0] for r in summary if r[-1] is None]
    report["nominal_mass_kg"] = None if missing else math.fsum(r[-1] for r in summary)
    if missing:
        report["missing_density"] = missing


def process(folder, pin, recipe, directory, configuration, fabrication=None):
    require((folder is None) == (pin is None), "Supply both parent pins")
    base, step = snapshot(folder, pin) if folder is not None else ({"members": []}, None)
    if recipe is None:
        require(directory is None, "Component CAD requires a recipe")
        return catalog(base["members"])
    model = assemble(base["members"], recipe)
    if directory is None:
        return dict(ok=True, status="REVIEW_COMPONENTS", **model)
    root = Path(directory)
    require(root.is_absolute() and root.resolve(strict=True) == root and not any(root.iterdir())
            and root.parent.name == "component-candidates" and re.fullmatch(r"[.]pending-[0-9a-f]{32}", root.name),
            "Expected an empty component workspace")
    choices = candidates(configuration)
    require(choices, "Set I2P_CAD_PYTHON to a CadQuery interpreter")
    checks = model.pop("checks_pending")
    if fabrication is not None:
        from .fitting_geometry import expand
        expand(model,fabrication)
    write_json(root / "geometry.json", model)
    parent = root / "parent.step"
    if step:
        parent.write_bytes(step)
        checks.append("PARENT_STEP")
    out, _ = run_process(choices[0], WORKER, [], 300, cwd=root, isolated=True)
    parent.unlink(missing_ok=True)
    report = parse_report(out)
    require(report.get("ok") is True, "Component worker did not complete")
    verify_files(root, model, report, max_bytes=16*1024*1024, max_triangles=400000)
    report["unconfirmed_box_contacts"] = [r for r in report["contacts"] if not r["area_mm2"]]
    report["contacts"] = [r for r in report["contacts"] if r["area_mm2"]]
    schedules(root, recipe, model, report)
    report.update(**LIMITS, checks=checks, worker_sha256=digest(WORKER.read_bytes()),
                  geometry_worker_sha256=digest(GEOMETRY_WORKER.read_bytes()), parent_receipt_sha256=pin,
                  limitations=["Nominal layers only. No drape, compression, adhesive, load, fit or release.",
                               "Stripes are a viewer illustration. Separation does not establish assembly paths."])
    if fabrication is not None:
        report["checks"].extend(["SUBTRACTED_VOLUME","SOLID_INTERFERENCE","STEP_FEATURED_SOLIDS"])
        report["fitting_worker_sha256"] = digest(WORKER.with_name("fitting_engine.py").read_bytes())
        report["limitations"] = fabrication["policy"]["assumptions"]
    write_json(root / "report.json", report)
    return dict(ok=True, files={name: digest(regular(root, name)) for name in FILES})
