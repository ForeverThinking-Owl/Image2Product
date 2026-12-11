"""Compose Product IR from reviewed nominal inputs and registered calculations."""
from .contracts import DOMAINS, require, trim, length, valid_parameter
from .proposals import design_record
from .sources import source_record
from .material_plan import normalize_material_plan, inventory_status
from .joinery import build_joinery_model
from .fit import build_fit_model
from .gdt import build_gdt_model
from .surface_inspection import build_surface_model
from .bore_inspection import build_bore_model


def build_cabinet_ir(parameters, name, intent, proposals, sources, solved, contacts, material_plan=None, joinery_plan=None, tolerance_plan=None, gdt_plan=None, surface_plan=None, bore_plan=None):
    # Registered math results are supplied by the host; no duplicated formulas.
    require(isinstance(name, str) and trim(name) and length(name) <= 500 and
            intent in ("replicate", "redesign", "new_design", "concept"), "invalid product title/intent")
    require(isinstance(parameters, dict) and set(parameters) == set(DOMAINS) and
            all(valid_parameter(k, v) for k, v in parameters.items()), "invalid cabinet parameters")
    require(solved.get("ok") is True and contacts.get("ok") is True, "registered cabinet calculations required")
    completion, research = design_record(parameters, proposals), source_record(parameters, sources)
    geometry = solved["result"]
    result = {
        "schema_version": "i2p-product/1.0", "profile_id": geometry["profile_id"],
        "product": {"name": name, "category": "panel_furniture", "intent": intent},
        "parameters": [{"id": key, "value": parameters[key], "unit": DOMAINS[key][0],
                        "evidence": "USER_DEFINED_NOMINAL_TARGET", "measured": False} for key in sorted(parameters)],
        "evidence": [
            {"id": "user-nominal-targets", "type": "USER_DEFINED", "note": "Accepted design targets, not measurements inferred from a photo."},
            {"id": "derived", "type": "ENGINEERED", "note": "Deterministic registered geometry."},
            {"id": "unknown", "type": "UNKNOWN", "note": "Material, hardware, tolerances and production constraints are not yet established."}
        ],
        "calculations": [{"algorithm_id": solved["algorithm_id"], "version": solved["algorithm_version"]},
                         {"algorithm_id": contacts["algorithm_id"], "version": contacts["algorithm_version"]}],
        "nominal_geometry": geometry, "assembly": contacts["result"]["contacts"],
        "unresolved": geometry["engineering_blockers"], "authority": "ENGINEERING_DRAFT", "production_release": "NONE"
    }
    if material_plan is not None:
        plan = normalize_material_plan(geometry["parts"], material_plan)
        result["material_plan"] = plan
        result["material_inventory_status"] = inventory_status(plan)
        result["evidence"][2]["note"] = "Material declarations do not establish material suitability, joints, tolerances or production constraints."
        result["evidence"].append({"id": "material-plan", "type": "USER_DEFINED", "note": "Reviewed declared inventory; not independent engineering, purchasing or manufacturing validation."})
    if joinery_plan is not None:
        joinery = build_joinery_model(geometry, result["assembly"], result.get("material_plan"), joinery_plan)
        result["joinery_plan"] = joinery.pop("plan")
        result["joinery_model"] = joinery
        result["evidence"].append({"id": "joinery-plan", "type": "USER_DEFINED", "note": "Reviewed connector declarations and derived nominal holes; not machining, fit, strength or assembly-motion approval."})
    if tolerance_plan is not None:
        fit = build_fit_model(geometry, result.get("joinery_plan"), result.get("joinery_model"), tolerance_plan)
        result["tolerance_plan"] = fit.pop("plan")
        result["fit_model"] = fit
        result["evidence"].append({"id": "tolerance-plan", "type": "USER_DEFINED", "note": "Reviewed declared intervals and conditional nominal fit analysis; not measured or physical conformance."})
    if gdt_plan is not None:
        gdt = build_gdt_model(geometry, result.get("joinery_model"), gdt_plan)
        result["gdt_plan"] = gdt.pop("plan")
        result["gdt_model"] = gdt
        result["evidence"].append({"id": "gdt-plan", "type": "USER_DEFINED", "note": "Reviewed nominal datum and hole-group requirements; actual measurement status NOT_RUN."})
    if surface_plan is not None:
        surface = build_surface_model(geometry, surface_plan)
        result["surface_plan"] = surface.pop("plan")
        result["surface_model"] = surface
        result["evidence"].append({"id": "surface-plan", "type": "USER_DEFINED", "note": "Reviewed nominal sampled-surface and datum requirements; measurements NOT_RUN."})
    if bore_plan is not None:
        bore = build_bore_model(result.get("gdt_model"), bore_plan)
        result["bore_plan"] = bore.pop("plan")
        result["bore_model"] = bore
        result["evidence"].append({"id": "bore-plan", "type": "USER_DEFINED", "note": "Reviewed nominal bore form and sampling requirements; measurements NOT_RUN."})
    if completion:
        result["design_completion"] = completion
    if research:
        result["parameter_research"] = research
    return result
