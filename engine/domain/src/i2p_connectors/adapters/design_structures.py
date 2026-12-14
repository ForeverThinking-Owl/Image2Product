"""Read-only cross-layout search. Only the existing reviewed G11 route can execute CAD."""
from collections import Counter

from i2p_domain.design import fingerprint
from i2p_domain.design_requirements import BASE, control, requirements, unit
from i2p_domain.design_search import CORE, binding, measure
from i2p_domain.design_structures import (DIRECTIONS, FRAME_EDGES, LAYOUTS, MAX_LAYOUTS, MAX_ROWS,
                                          VERSION, generate, proposals)
from i2p_domain.discovery import BOOK, _fields
from i2p_math.contracts import require
from i2p_math.optimization import ALGORITHM, criteria
from .design_decision import READY, map_criteria, trace, tradeoffs
from .design_optimize import rank
from .design_plan import compile_plan

CONTEXT = ("target_id", "briefs", "subjects", "available_tools", "host")
SEARCH = ("target_id", "pool", "structures_sha256", "requirements", "requirements_sha256")
METRICS = {"width_mm", "depth_mm", "height_mm", "solids", "instance_count", "slot_count", "material_count"}
LIMITS = [
    "Only supplied options and supported face placements are enumerated. No global optimum.",
    "Nominal envelope contacts only. Curved faces, strength, stability and assembly access need separate checks.",
    "Role counts do not establish the original structure, function or actual material suitability.",
]


def project(request):
    return {k: request[k] for k in CONTEXT if k in request}


def prepare(request, source):
    _fields(request, ("target_id",), (*CONTEXT, "pool"), "structure generation")
    start = compile_plan(project(request), source)
    target = request["target_id"]
    route = next(r for r in start["routes"] if r["id"] == target)
    family = route["family"]
    result = dict(BASE, schema_version=VERSION, target_id=target, family=family, limitations=LIMITS,
                  structures_sha256=None, route=route, metrics=sorted(METRICS),
                  max_evaluations=MAX_ROWS, max_custom_layouts=MAX_LAYOUTS)
    if route["action"] in ("SPLIT_GROUP", "REVIEW_CONFLICT"):
        return dict(result, status=route["action"]), None
    if family in BOOK["families"] and BOOK["families"][family].get("profile"):
        return dict(result, status="PROFILE_ROUTE", profile_id=BOOK["families"][family]["profile"],
                    discovery_status=start["status"], guidance="Resolve discovery and use the registered profile."), None
    if start["status"] not in ("CHOOSE_STRUCTURE", "CUSTOM_RECIPE_ONLY"):
        return dict(result, status=start["status"]), None
    result.update(templates=LAYOUTS.get(family, {}), custom_faces=DIRECTIONS)
    if "pool" not in request:
        return dict(result, status="NEED_POOL"), None
    pool = request["pool"]
    catalog, groups = generate(pool, family, start["target"])
    result.update(catalog)
    if not catalog["combinations"]:
        status = "NEED_MODULES" if family == "seating" and "rules" not in pool and not pool.get("modules") else "NO_LAYOUT"
        return dict(result, status=status), None
    if catalog["combinations"] > MAX_ROWS:
        if catalog["combinations"] > 2**53-1:
            result["combinations"] = str(catalog["combinations"])
        return dict(result, status="NARROW_SEARCH"), None
    pin = fingerprint(dict(version=VERSION, request=request, source=source, catalog=catalog))
    return dict(result, status="REVIEW_STRUCTURES", structures_sha256=pin,
                next_call=dict(tool="i2p_design_search", repeat_original_inputs=True, executed=False,
                               structures_sha256=pin, fill=["requirements", "requirements_sha256"])), groups


def structures(request, source):
    return prepare(request, source)[0]


def objectives(ir):
    axes = []
    for item in ir["bounds"]+ir["objectives"]:
        if item["metric"] == "control":
            key = control(item)
            if key[0] in (*CORE, "radius_mm", "modules") and key not in axes:
                axes.append(key)
    require(len(axes) <= 32, "Too many named controls")
    mapping, missing = map_criteria(ir, METRICS, axes)
    search = dict(bounds=[], objectives=[])
    for item in mapping:
        dest = "objectives" if "direction" in item else "bounds"
        search[dest].append({k: v for k, v in item.items() if k != "ids"})
    if not missing:
        criteria(**search)
    return mapping, missing, axes, search


def evaluate(args, layout, axes, source):
    values = []
    for field, key in axes:
        try:
            owner, index = binding(args, field, key)
            values.append(owner[index])
        except (ValueError, KeyError):
            return dict(status="MISSING_CONTROL", field=field, key=key)
    observed = {}
    try:
        plan = compile_plan(args, source, observed)
    except ValueError as error:
        return dict(status="INVALID_DESIGN", reason=str(error)[:360])
    if not plan["plan_sha256"]:
        return dict(status=plan["status"], missing=plan.get("missing", []))
    contacts = plan["assembly"]["nominal_contacts"]
    if layout["layout"] == "perimeter_frame":
        edges = {frozenset((c["from"], c["to"])) for c in contacts}
        gaps = [pair for pair in FRAME_EDGES if frozenset(pair) not in edges]
        if gaps:
            return dict(status="OPEN_FRAME", missing_contacts=gaps)
    metrics = measure(plan, observed, args, args, values, values)
    del metrics["changes"]  # A topology search has no shared G12 baseline.
    metrics.update(instance_count=len(layout["instances"]), slot_count=len(layout["slots"]),
                   material_count=len(args[layout["mode"]]["materials"]))
    return dict(status="EVALUATED", metrics=metrics, plan_sha256=plan["plan_sha256"],
                warnings=plan["warnings"], missing_tools=plan["missing_tools"], nominal_contacts=len(contacts))


def layout_summary(rows, ranking):
    """Retain a feasible representative of every layout even when globally dominated."""
    groups = {}
    for row in rows:
        key = (row["layout"], row["modules"])
        group = groups.setdefault(key, dict(layout=key[0], modules=key[1], outcomes=Counter(), ids=set()))
        group["outcomes"][row["status"]] += 1
        group["ids"].add(row["id"])
    for group in groups.values():
        ids = group.pop("ids")
        group["best"] = next((k for k in ranking["ranked"] if k in ids), None)
        group["pareto"] = [k for k in ranking["pareto"] if k in ids]
    return list(groups.values())


def search(request, source, selection=None):
    _fields(request, SEARCH, CONTEXT, "structure search")
    context, pool = project(request), request["pool"]
    catalog, groups = prepare(dict(context, pool=pool), source)
    require(groups is not None and request["structures_sha256"] == catalog["structures_sha256"],
            "Changed or unavailable structures. Generate again")
    ir = requirements(dict(target_id=request["target_id"], requirements=request["requirements"]), source)
    require(ir["requirements_sha256"] == request["requirements_sha256"], "Stale requirements or source")
    result = dict(BASE, schema_version=VERSION, target_id=request["target_id"], family=catalog["family"],
                  structures_sha256=catalog["structures_sha256"], requirements_sha256=ir["requirements_sha256"],
                  search_sha256=None, limitations=LIMITS, unresolved=ir["unresolved"], breakdown=ir["breakdown"],
                  excluded=catalog["excluded"])
    if ir["status"] not in READY:
        return dict(result, status=ir["status"], requirements=ir)
    mapping, gaps, axes, rules = objectives(ir)
    if gaps:
        return dict(result, status="UNSUPPORTED_METRICS", gaps=gaps)
    normalized = {r["id"]: r for r in ir["normalized"]}
    rows, seen = [], {}
    chosen = None
    for layout, picks, entry in proposals(pool, catalog, groups):
        key = "S%03d" % len(rows)
        row = dict(id=key, layout=layout["layout"], modules=layout["modules"], parts=picks,
                   role_counts=layout["role_counts"])
        identity = fingerprint(entry)
        if identity in seen:
            row.update(status="DUPLICATE", equivalent_to=seen[identity])
        else:
            seen[identity] = key
            row.update(evaluate(dict(context, **entry), layout, axes, source))
        rows.append(row)
        if selection is not None and selection["candidate_id"] == key:
            chosen = dict(context, **entry)
    ranking = rank(rows, rules)
    pin = fingerprint(dict(version=VERSION, source=source, request=request, rows=rows, ranking=ranking))
    ranked, best, pareto = ranking["ranked"], ranking["best"], ranking["pareto"]
    units = {name: unit(name) for name in sorted(METRICS)}
    units.update(("v"+str(i), unit(field)) for i, (field, _) in enumerate(axes))
    result.update(search_sha256=pin, algorithm=ALGORITHM, mapping=mapping, units=units,
                  controls=[dict(metric="v"+str(i), field=f, key=k) for i, (f, k) in enumerate(axes)],
                  requirements=normalized, combinations=len(rows), evaluated=len(seen), feasible=len(ranked),
                  outcomes=dict(Counter(r["status"] for r in rows)), best=best, ranked=ranked, pareto=pareto,
                  by_layout=layout_summary(rows, ranking))
    for row in rows:
        row["checks"] = trace(row, mapping, normalized)
    if selection is not None:
        require(selection["search_sha256"] == pin, "Stale search. Compare current structures again")
        require(chosen is not None and selection["candidate_id"] in ranked, "Select a feasible structure")
    if not ranked:
        return dict(result, status="NO_FEASIBLE_SAMPLE", candidates=rows)
    selected = selection["candidate_id"] if selection is not None else best
    choice = next(r for r in rows if r["id"] == selected)
    result.update(tradeoffs=tradeoffs(rows, pareto, choice, rules["objectives"]))
    if selection is None:
        return dict(result, status="REVIEW_CANDIDATES", candidates=rows,
                    next_call=dict(tool="i2p_design_select", executed=False, repeat_original_inputs=True,
                                   search_sha256=pin, candidate_id=best))
    checked = compile_plan(chosen, source)
    require(checked["plan_sha256"] == choice["plan_sha256"], "Selected plan did not reproduce")
    missing = list(checked["missing_tools"])
    if "available_tools" in chosen and "i2p_design_plan" not in chosen["available_tools"]:
        missing.append("i2p_design_plan")
    result.update(selected=choice, role_review=checked["role_review"], assembly=checked["assembly"],
                  plan_sha256=checked["plan_sha256"], missing_tools=missing)
    if missing:
        return dict(result, status="NEED_TOOL")
    if source:
        chosen.update(run_id=source["run_id"], source_binding_sha256=source["source_binding_sha256"])
    return dict(result, status="REVIEW_DESIGN", next_call=dict(tool="i2p_design_plan", arguments=chosen, executed=False))


def select(request, source):
    _fields(request, (*SEARCH, "search_sha256", "candidate_id"), CONTEXT, "structure selection")
    original = dict(request)
    selection = {k: original.pop(k) for k in ("candidate_id", "search_sha256")}
    return search(original, source, selection)
