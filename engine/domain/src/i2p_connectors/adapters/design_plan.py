"""Compile a local candidate plan. Only the transport can dispatch fixed CAD actions."""

from i2p_domain import components, soft_surface, topology
from i2p_domain.design import KITS, fingerprint, compare_roles, infer, kit_gaps, kit_recipe
from i2p_domain.discovery import _fields
from i2p_math.contracts import require
from .structure_cad import geometry
from .structure_workflow import workflow

VERSION = "i2p-design/1.0"
OPTIONS = ("proposal", "kit", "recipe", "study", "design")
LIMITS = ["The selected design is a hypothesis. Labels are not engineering inputs.",
          "Nominal mates still require CAD verification. No loads, process or manufacturing approval.",
          "Surface and zone candidates do not replace the parent or qualify a cover for cutting."]


def preflight(result, steps, base, recipe, request, observations):
    observations["stage"] = "component"
    model = components.assemble(base, recipe)
    foam = soft_surface.targets(model, recipe)
    _, eligible = topology.members(model)
    result["assembly"] = dict(envelope_mm=model["envelope_mm"], solid_count=model["solid_count"],
                              nominal_contacts=model["contacts"], checks_pending=model["checks_pending"],
                              foam_targets=list(foam), zone_targets=list(eligible))
    steps.append(("component", dict(recipe=recipe)))
    surface = None
    if "study" in request:
        observations["stage"] = "surface"
        surface = soft_surface.study(request["study"], foam)
        observations["surface"] = surface
        pattern = surface["pattern"]
        result["surface"] = dict(pattern_status=pattern["status"], failed_strips=pattern["failed_strips"],
                                 response_status=surface["surface"]["response"]["status"])
        if pattern["status"] != "WITHIN_SAMPLED_LIMITS":
            result["warnings"].append("COVER_"+pattern["status"])
        steps.append(("surface", dict(study=request["study"])))
    if "design" in request:
        observations["stage"] = "topology"
        zones = topology.subdivision({}, eligible, surface, request["design"])
        result["zones"] = dict(target_id=zones["target_id"], basis=zones["basis"],
                               nominal_cells=len(zones["layout"]["cells"]), checks_pending=zones["checks_pending"])
        steps.append(("topology", dict(design=request["design"])))


def compile_plan(request, source, observations=None):
    if observations is None:
        observations = {}
    _fields(request, (), ("briefs", "subjects", "host", "available_tools", "target_id", *OPTIONS), "design")
    require(all(isinstance(request[k], dict) for k in OPTIONS if k in request), "Omit unspecified design sections")
    start = {k: v for k, v in request.items() if k not in OPTIONS}
    result = workflow(dict(start), source, None, None)
    result.update(schema_version=VERSION, limitations=LIMITS, warnings=[], steps=[], plan_sha256=None)
    items = request.get("briefs", request.get("subjects"))
    for row, item in zip(result["routes"], items):
        row["alternatives"] = infer(row, item)
        row["rigid_action"] = row["action"]
        if row["action"] in ("CHOOSE_LAYOUT", "UNSUPPORTED_SCOPE") and row["family"] in KITS:
            row["action"] = "CHOOSE_STRUCTURE"
            row["kit"] = KITS[row["family"]]
        elif (row["action"] == "NEED_EVIDENCE" and row["family"] is None and
              "other" in item.get("roles", [])):
            # A free concept may describe an uncatalogued object, never an unidentified image.
            row["action"] = "CUSTOM_RECIPE_ONLY"
    target = result.get("target_id")
    if target is None:
        require(not set(OPTIONS).intersection(request), "Select one design target")
        return result
    row = next(r for r in result["routes"] if r["id"] == target)
    if row["action"] not in ("CHOOSE_STRUCTURE", "CUSTOM_RECIPE_ONLY"):
        return result
    if source and source["recognition_sha256"] and len(source["subjects"]) > 1 and source["selection"] != [target]:
        return dict(result, status="NEED_SELECTION")
    kit, recipe = request.get("kit"), request.get("recipe")
    proposal = request.get("proposal")
    leading = [v for v in row["alternatives"] if v["leading"]]
    suggested = leading[0]["layout"] if len(leading) == 1 else None
    item = items[result["routes"].index(row)]
    result.update(stage="G11", suggested_layout=suggested, target=item, scope=None)
    if row["action"] == "CUSTOM_RECIPE_ONLY":
        require(kit is None and proposal is None, "Unclassified brief requires a custom recipe")
        result["warnings"].append("NO_FAMILY_INFERENCE")
    if kit is not None:
        require(recipe is None and proposal is None, "A kit is a standalone proposal")
        observations["stage"] = "kit"
        gaps = kit_gaps(row["family"], kit)
        if gaps:
            return dict(result, status="NEED_KIT_INPUTS", missing=gaps)
        recipe = kit_recipe(row["family"], kit)
    if recipe is None:
        require(not {"study", "design"}.intersection(request), "Surface and zone steps require components")
        if proposal is None:
            choices = row["layouts"]+(["kit"] if "kit" in row else [])+["recipe"]
            return dict(result, status=row["action"], choices=choices)
    steps, base = [], []
    if proposal is not None:
        observations["stage"] = "structure"
        require(row["rigid_action"] == "CHOOSE_LAYOUT", "No rigid layout available for this target")
        _fields(proposal, (), ("layout", "parameters", "definition", "profiles"), "rigid proposal")
        if "layout" not in proposal and not suggested:
            return dict(result, status="CHOOSE_LAYOUT", choices=row["layouts"])
        resolved = dict(proposal, layout=proposal.get("layout", suggested))
        draft = workflow(dict(start, proposal=resolved), source, None, None)
        result.update(draft=draft["draft"], scope=row["scope"])
        if draft["status"] not in ("REVIEW_CAD_INPUT", "NEED_TOOL"):
            return dict(result, status=draft["status"])
        base = geometry(draft["draft"], resolved.get("profiles", {}))["members"]
        steps.append(("structure", draft["next_call"]["arguments"]))
    if recipe is not None:
        preflight(result, steps, base, recipe, request, observations)
        result["scope"] = "LAYERED_CONCEPT" if not base else "EXTENDED_RIGID_CONCEPT"
    comparison = compare_roles(item, base, kit, recipe)
    result["role_review"] = comparison
    observations["roles"] = comparison
    if comparison["status"] != "SAME_ROLE_COUNTS":
        result["warnings"].append(comparison["status"])
    # Bind design inputs and calculated summaries, independently of host tool visibility.
    identity = {k: v for k, v in request.items() if k not in ("host", "available_tools")}
    pin = fingerprint(dict(schema=VERSION, source=source, request=identity, steps=steps,
                           checks=[result.get(k) for k in ("assembly", "surface", "zones")]))
    needed = ["i2p_design_run"]
    for kind, args in steps:
        if source:
            args["run_id"] = source["run_id"]
        if kind == "component":
            args["design_context"] = dict(schema_version=VERSION, target_id=target, plan_sha256=pin,
                                          source_binding_sha256=source["source_binding_sha256"] if source else None)
        tool = "i2p_"+kind+"_cad"
        needed.extend([tool, tool+"_check"])
        result["steps"].append(dict(kind=kind, tool=tool, check=tool+"_check", inputs=args))
    missing = [name for name in needed if "available_tools" in request and name not in request["available_tools"]]
    result.update(status="NEED_TOOL" if missing else "REVIEW_PLAN", missing_tools=missing, plan_sha256=pin,
                  required_tools=needed)
    if not missing:
        result["next_call"] = dict(tool="i2p_design_run", executed=False, repeat_original_inputs=True,
                                   fill=["reviewed_plan_sha256"])
    return result
