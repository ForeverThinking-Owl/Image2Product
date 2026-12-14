"""Rebuild G17 inputs and preserve the exact G16 geometry bound to their digest."""
from i2p_domain import process_plan as route
from i2p_domain.discovery import _fields
from i2p_domain.supply_bom import bom, nominal_panels
from i2p_math.contracts import require
from .supply import replay

OPTIONS = ("bands", "features", "tolerances_mm", "precedence")


def stock_form(record):
    if not record:
        return None
    kind = record["material_kind"]
    if kind == "RIGID":
        return record["family"] if record["family"] in ("panel", "block", "sheet_metal", "section") else None
    return {"FOAM": "foam", "FABRIC": "fabric", "FINISH": "coating"}[kind]


def from_bom(request, source, verified, geometry=None):
    original = request["bom"]
    require(isinstance(original, dict) and (verified is None or "selection" in original), "Expected G17 inputs")
    solids = {}

    def capture(*args):
        recipe, members, details = replay(*args)
        solids.update((p["id"], p) for p in members)
        return recipe, members, details

    result = bom(original, source, capture, verified)
    require(result["bom_sha256"] == request["bom_sha256"], "BOM changed. Review G17 inputs and digest")
    records = {g["record_id"]: g["record"] for g in result["groups"]}
    issues, parts, accessories = [], [], []
    if "parameters" in original:
        params = original["parameters"]
        envelope = [params[k+"_mm"] for k in ("width", "depth", "height")]
        solids = {p["id"]: p for p in nominal_panels(params)}
    else:
        metrics = result["selected"]["metrics"]
        envelope = [metrics[k+"_mm"] for k in ("width", "depth", "height")]
    for line in result["lines"]:
        pid = line["part_id"]
        if "attached_to" in line:
            accessories.append(line)
            if pid in result["unverified_accessories"]:
                issues.append(route.finding("INCOMPLETE", "ACCESSORY_COMPATIBILITY", pid,
                                            "Obtain a sourced material listing and review the G17 assignment."))
            continue
        solid = solids[pid]
        row = records.get(line["record_id"])
        form = stock_form(row)
        profile = solid.get("profile", {}).get("type", "box")
        if "finished_panel_mm" in solid:
            dims = [solid["finished_panel_mm"][k] for k in ("u", "v", "thickness")]
        else:
            dims = [solid["size_mm"][k] for k in "xyz"]
            if form == "panel":
                gauge = row["properties"]["thickness_mm"]
                if gauge in dims:
                    dims.remove(gauge)
                    dims.append(gauge)
                else:
                    issues.append(route.finding("INCOMPLETE", "PANEL_AXES", pid, "Confirm panel orientation."))
            if solid.get("inner") or form == "fabric":
                issues.append(route.finding("INCOMPLETE", "DEVELOPMENT_REQUIRED", pid,
                                            "Supply a separate developed blank. The envelope is provisional."))
        parts.append(dict(id=pid, material_id=line["record_id"], form=form, size_mm=route.span(dims),
                          profile=profile, source=row["source"]["locator"] if row else None))
    if geometry is not None:
        geometry.update(solids=solids, records=records)
    upstream = {k: result.get(k) for k in ("bom_sha256", "catalog_sha256", "plan_sha256", "checkpoint",
                                           "market", "subtotal", "mass_kg", "gaps", "role_review", "unresolved")}
    return dict(parts=parts, envelope_mm=envelope, accessories=accessories, upstream=upstream, issues=issues)


def plan(request, source, verified=None, *, geometry=None):
    if isinstance(request, dict) and "bom" in request:
        _fields(request, ("bom", "bom_sha256"), OPTIONS, "BOM process study")
        model = from_bom(request, source, verified, geometry)
    else:
        _fields(request, ("parts",), (*OPTIONS, "assembly_mm"), "declared process study")
        require(source is None and verified is None, "Declared parts require an independent study")
        model = route.manual(request)
    return route.compile_route(request, source, model)


def check(request, source, verified=None):
    from i2p_domain.process_check import evaluate
    _fields(request, ("study", "route_sha256", "profiles"), ("assignments", "costing"), "process screen")
    route_plan = plan(request["study"], source, verified)
    require(route_plan["route_sha256"] == request["route_sha256"], "Stale process route. Replan first")
    return evaluate(request, route_plan)
