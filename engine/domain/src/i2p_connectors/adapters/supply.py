"""Replay a structure choice without invoking CAD or mutating any run."""
from i2p_domain.components import assemble
from i2p_domain.supply_bom import bom as compile_bom
from i2p_math.contracts import finite, require
from .design_plan import compile_plan
from .design_structures import select


def replay(selection, source, verified):
    chosen = select(selection, source)
    require(chosen["status"] == "REVIEW_DESIGN", "Resolve G16 selection first")
    args = dict(chosen["next_call"]["arguments"])
    for key in ("run_id", "source_binding_sha256"):
        args.pop(key, None)
    plan = compile_plan(args, source)
    require(plan["plan_sha256"] == chosen["plan_sha256"] and len(plan["steps"]) == 1
            and plan["steps"][0]["kind"] == "component", "Expected a standalone G16 component plan")
    inputs = plan["steps"][0]["inputs"]
    recipe = inputs["recipe"]
    members = assemble([], recipe)["members"]
    details = {k: chosen[k] for k in ("plan_sha256", "role_review", "unresolved", "selected")}
    if verified is not None:
        report = verified["report"]
        require(verified["inputs"] == inputs, "Component checkpoint belongs to another plan")
        require(report["ok"] is True and report["step_solids"] == len(members) == len(report["members"]),
                "Incomplete component report")
        rows = {row["id"]: row for row in report["members"]}
        for part in members:
            row = rows.get(part["id"])
            require(row and all(row[k] == part[k] for k in ("material", "instance", "layer")),
                    "Component member mismatch")
            volume = finite(row["volume_mm3"], "CAD volume")
            require(volume > 0, "Invalid CAD volume")
            part["cad_mm3"] = volume
        details["checkpoint"] = verified["checkpoint"]
    return recipe, members, details


def bom(request, source, verified=None):
    require(verified is None or isinstance(request, dict) and "selection" in request, "Unexpected component report")
    return compile_bom(request, source, replay, verified)
