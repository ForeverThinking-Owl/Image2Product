"""Resolve inspected rectangles against a named, reviewed source revision."""
from i2p_math.contracts import require
from i2p_domain.design import fingerprint


def resolve(repository,root,owner,facts):
    record = facts.get("remnants")
    if not record or "verified" in record:
        return
    rows = []
    for request in record["value"]:
        project = request["project_id"]
        require(owner!=project,"A project cannot supply itself")
        pin,source = repository(root,project).load()
        require(source and source["state"]=="REVIEWED" and source["revision"]==request["revision"],
                "Select the current reviewed source revision")
        plan = source["product_ir"].get("materials",{})
        rem = next((r for r in plan.get("remnants",[]) if r["remnant_id"]==request["id"]),None)
        require(rem and rem["reusable"],"Unknown remnant or trial stock")
        require(all(request[k]<=rem[k]+1e-6 for k in ("u_mm","v_mm")),"Measured rectangle exceeds source")
        key = fingerprint([project,pin,rem["remnant_id"]])
        rows.append(dict(id="REM_"+key[:20],kind="REMNANT",claim=key,origin_project=project,origin_pin=pin,
                         origin_remnant=rem["remnant_id"],origin_revision=request["revision"],source=request["source"],
                         material=rem["material_id"],thickness_mm=rem["thickness_mm"],grain_axis=rem["grain_axis"],
                         u_mm=request["u_mm"],v_mm=request["v_mm"],unit_cost="0",available=1))
    record["verified"] = rows


def check_sources(repository,root,ir):
    """Draft intake can outlive the source review. Recheck selected pins before reservation."""
    for row in ir.get("materials",{}).get("stock",[]):
        if row["kind"]=="REMNANT" and row["used"]:
            pin,source = repository(root,row["origin_project"]).load()
            require(pin==row["origin_pin"] and source and source["state"]=="REVIEWED",
                    "Remnant source changed. Refresh measured stock before review.")
