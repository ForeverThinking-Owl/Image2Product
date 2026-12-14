"""Bind the installation sequence to the same revision as machining and stock."""
import csv
from io import StringIO
from i2p_math.contracts import require
from i2p_domain.project_installation import plan_for
from i2p_domain.project_instructions import view, page
from .fitting_schedules import table
from .revisions import sha

PATHS = dict(assembly="assembly.html",assembly_plan="assembly.json",assembly_view="assembly-order.svg",
             assembly_steps="assembly-steps.csv",assembly_checks="assembly-checks.csv")
FILES = set(PATHS.values())


def package(doc,pin,assets,encode):
    ir = doc["product_ir"]
    plan = ir["installation"]
    require(plan_for(ir)==plan,"Installation replay mismatch")
    def rows(name):
        return list(csv.DictReader(StringIO(assets[name].decode("utf-8-sig"))))
    steps = plan["steps"]
    placed = {r["id"]:r["sku"] for r in rows("placements.csv")}
    require(placed=={h["id"]:h["sku"] for h in ir["fabrication"]["hardware"]},"Placement reference mismatch")
    ops = {r["operation"] for r in rows("operations.csv") if r["revision_sha256"]==pin}
    parts = {r["part"] for r in rows("bom.csv") if r["category"]=="PANEL" and r["revision_sha256"]==pin}
    require(parts=={s["part"] for s in steps}|set(plan["pending"]) and
            all(set(s["operations"])<=ops and set(s["fittings"])<=placed.keys() for s in steps),"Assembly schedule mismatch")
    outputs = {"assembly.html":page(doc),"assembly-order.svg":view(ir).encode(),
        "assembly-steps.csv":table("step part entry offset_x_mm offset_y_mm offset_z_mm positions drawings operations revision_sha256",
            ([s["number"],s["part"],s["side"],*s["offset_mm"]," ".join(s["fittings"])," ".join(s["sheets"]),
              " ".join(s["operations"]),pin] for s in steps)),
        "assembly-checks.csv":table("step part position kind axis outward length_mm diameter_mm approach_mm status revision_sha256",
            ([s["number"],s["part"],c["id"],c["kind"],c.get("axis"),c.get("outward"),c.get("length_mm"),
              c.get("diameter_mm"),c.get("approach_mm"),c["status"],pin] for s in steps for c in s["checks"]))}
    outputs["assembly.json"] = encode(dict(project_id=doc["project_id"],revision=doc["revision"],revision_sha256=pin,plan=plan,
        inputs={k:sha(assets[k]) for k in ("drawing-index.json","bom.csv","operations.csv","features.csv","placements.csv","materials.json")},
        files={k:sha(v) for k,v in outputs.items()}))
    return outputs
