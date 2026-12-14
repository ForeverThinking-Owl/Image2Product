"""Shared worker contract for fresh CAD jobs and independently reopened deliveries."""
from i2p_math.contracts import require
from .revisions import decode

CAD = {"request.json","geometry.json","assembly.step","model.glb","exploded.svg","report.json",
       "layers.csv","materials.csv","index.html"}
DELIVERY = CAD | {"model.html","receipt.json","project.json"}


def validate_cad(ir,report):
    plan = ir.get("fabrication")
    instances = list(ir["parts"])
    if plan:
        instances.extend(plan["bands"])
        instances.extend(h["id"] for h in plan["hardware"] if h["solid"])
    contacts = {tuple(sorted((c["from"],c["to"])))+(c["normal_axis"],) for c in report["contacts"]}
    expected = {tuple(c["parts"])+(c["axis"],) for c in ir["connections"].values()}
    require(report["ok"] is True and not report["unconfirmed_box_contacts"] and contacts==expected
            and report["step_solids"]==len(instances)
            and sorted(p["instance"] for p in report["members"])==sorted(instances), "CAD assembly mismatch")


def verified_report(doc, pin, assets):
    """Bind the actual worker inputs and assembly report to the same project revision."""
    ir = doc["product_ir"]
    request = decode(assets["request.json"])
    context = request["design_context"]
    require(context["plan_sha256"]==pin and context["target_id"]==doc["project_id"]
            and request["recipe"]==ir["recipe"], "CAD revision mismatch")
    require(request.get("fabrication")==ir.get("fabrication"), "Wrong fitting revision")
    report = decode(assets["report.json"])
    validate_cad(ir, report)
    return report
