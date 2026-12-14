"""Rebuild local design cases and test their suggestions against a fresh target."""
from copy import deepcopy

from i2p_domain.design_knowledge import VERSION, aggregate, context, guide, match, summarize
from i2p_domain.design_search import variables
from i2p_math.contracts import integer, require
from i2p_storage.design_cases import directory, publish, read, scan
from .design_optimize import optimize
from .design_plan import OPTIONS, compile_plan

BASE = dict(ok=True, schema_version=VERSION, authority="CONCEPT_ONLY", manufacturing_status="HOLD",
            production_release="NONE", machine_execution="DISABLED", next_call=None)
ORDER = ("STRUCTURE", "LOCAL_SURFACE", "FAMILY")


def describe(request, source):
    project = {k: v for k, v in request.items() if k not in ("selection", "search")}
    start = compile_plan({k: v for k, v in project.items() if k not in OPTIONS}, source)
    require(start["status"] in ("CHOOSE_STRUCTURE", "CUSTOM_RECIPE_ONLY"), "Resolve G11 first: "+start["status"])
    return context(project, start)


def prepare(request, source):
    """The transport verifies any optional G11 checkpoint before publication."""
    request = dict(request)
    expected = request.pop("search_sha256")
    require("search" in request, "Supply the original G12 search")
    result = optimize(request, source)
    require(result["search_sha256"] == expected, "Changed inputs or search result")
    require(result["status"] in ("NO_FEASIBLE_SAMPLE", "REVIEW_ALTERNATIVE", "NEED_TOOL"), "Incomplete search")
    record = summarize(describe(request, source), result)
    return dict(record=record, verification=result["next_call"]["arguments"] if result["selected"] else None)


def remember(root, record, receipts):
    require(record["schema_version"] == VERSION, "Unknown experience format")
    evidence = "NOMINAL_SEARCH" if record["selected"] else "FAILED_SEARCH"
    if receipts:
        require(record["plan_sha256"] is not None, "A failed search has no verified CAD")
        evidence = "CAD_CHECKED_AT_CAPTURE"
    entry = dict(record, evidence=evidence, receipt_hashes=receipts)
    pin, created = publish(root, entry)
    return dict(BASE, status="SAVED" if created else "ALREADY_SAVED", case_sha256=pin, case=entry)


def knowledge(request, source, root):
    if not request and not source:
        return dict(BASE, status="GUIDE", rules=guide(),
                    instructions="Supply a G11 target for local cases. Add the proposed structure for closer matches.")
    request = dict(request)
    limit = integer(request.pop("limit", 8), "limit", 1, 24)
    pin = request.pop("case_sha256", None)
    info = describe(request, source)
    folder = directory(root)
    matches = []
    for key, entry in ([(pin, read(folder, pin))] if pin is not None else scan(folder)):
        result = match(info, entry)
        if result:
            matches.append(dict(case_sha256=key, match=result, case=entry))
    matches.sort(key=lambda row: (not row["match"]["can_propose"], ORDER.index(row["match"]["relation"]),
                                  len(row["match"]["differences"]), row["case_sha256"]))
    return dict(BASE, status="MATCHES" if matches else "NO_MATCH", rules=guide(info["stages"]),
                total=len(matches), summary=aggregate(matches), matches=matches[:limit],
                limitations=["Historical summaries only. Prior CAD checks are not current verification.",
                             "Sampled ranges are descriptive. Do not infer feasibility between observations."])


def project_seed(record, request):
    """Keep complete tuples. Never expand the target domain or reinterpret a variable index."""
    search = request["search"]
    original, grid, _ = variables(request, search)
    rows = search["variables"]
    keys = [(row["field"], row.get("key")) for row in rows]
    axes = [(axis["field"], axis["key"]) for axis in record["axes"]]
    if set(keys) != set(axes):
        return None
    allowed = set(grid)
    for example in record["examples"]:
        values = tuple(example["values"][axes.index(key)] for key in keys)
        if values == original or values not in allowed:
            continue
        reduced = deepcopy(search)
        reduced["refinements"] = 0
        for row, value in zip(reduced["variables"], values):
            row["values"] = [value]
        return dict(id=example["id"], values=list(values), search=reduced, full_grid=len(allowed))
    return None


def reuse(request, source, root):
    request = dict(request)
    pin = request.pop("case_sha256")
    require("search" in request and "selection" not in request, "Supply a new target search without selection")
    info = describe(request, source)
    record = read(directory(root), pin)
    relation = match(info, record)
    output = dict(BASE, case_sha256=pin, match=relation, target_id=request["target_id"])
    if not relation or not relation["can_propose"]:
        return dict(output, status="INCOMPATIBLE" if not relation else "ADVISORY_ONLY")
    seed = project_seed(record, request)
    if seed is None:
        return dict(output, status="NO_ADMISSIBLE_SEED")
    trial = optimize(dict(request, search=seed["search"]), source)
    # A local foam match alone does not justify narrowing the product search.
    reason = None
    if relation["relation"] == "LOCAL_SURFACE":
        reason = "DIFFERENT_STRUCTURE"
    elif not any(key != "C000" for key in trial["ranked"]):
        reason = "NO_FEASIBLE_EDIT"
    result = optimize(request, source) if reason else trial
    return dict(output, status=result["status"], seed=seed, expanded_for=reason,
                trial_outcomes=trial["outcomes"], trial_evaluated=trial["evaluated"],
                trial_plan_sha256=trial.get("plan_sha256"),
                changed_after_expansion=bool(reason and trial.get("plan_sha256") != result.get("plan_sha256")),
                trial_metrics=next((r["metrics"] for r in trial["candidates"] if r["id"] == trial["best"]), None),
                search_result=result, next_call=result["next_call"],
                limitations=["The reduced grid may miss a better design. Run the full target search to compare.",
                             "Only current target checks apply. No historical CAD or approvals transfer."])
