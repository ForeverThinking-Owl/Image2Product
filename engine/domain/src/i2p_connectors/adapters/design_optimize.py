"""Read-only search over explicit alternatives, reusing the G11 planner at every point."""
from collections import Counter

from i2p_domain.design_search import controls, edit, measure, neighbors, variables
from i2p_math.contracts import exact, require
from i2p_math.execution import execute_standard
from i2p_math.optimization import ALGORITHM
from .design_plan import OPTIONS, compile_plan, fingerprint

VERSION = "i2p-design-search/1.0"


def evaluate(request, source, rows, point, original, observations=None):
    candidate = edit(request, rows, point)
    if observations is None:
        observations = {}
    try:
        plan = compile_plan(candidate, source, observations)
    except ValueError as error:
        return dict(status="INVALID_DESIGN", reason=str(error)[:360])
    if not plan["plan_sha256"]:
        draft = plan.get("draft", {})
        return dict(status=plan["status"], reason=draft.get("issue", plan["status"]),
                    missing=draft.get("missing", plan.get("missing", [])))
    metrics = measure(plan, observations, request, candidate, point, original)
    result = dict(status="EVALUATED", metrics=metrics, warnings=plan["warnings"],
                  plan_sha256=plan["plan_sha256"])
    if "surface" in plan:
        surface = plan["surface"]
        if surface["pattern_status"] == "EXCEEDS_LIMIT":
            result["exceeded"] = sorted({key for strip in observations["surface"]["pattern"]["strips"]
                                         for check in strip["checks"].values() for key in check["exceeded"]})
        if surface["pattern_status"] != "WITHIN_SAMPLED_LIMITS":
            result.update(status="COVER_"+surface["pattern_status"], failed_strips=surface["failed_strips"])
    return result


def rank(records, search):
    rows = [dict(id=r["id"], metrics=r["metrics"]) for r in records if "metrics" in r]
    if not rows:
        return dict(ranked=[], pareto=[], best=None)
    args = dict(bounds=search["bounds"], objectives=search["objectives"])
    screened = execute_standard(ALGORITHM, dict(args, rows=rows))["result"]
    for row in records:
        if row["id"] in screened["rejected"]:
            row["violations"] = screened["rejected"][row["id"]]
            if row["status"] == "EVALUATED":
                row["status"] = "OUT_OF_BOUNDS"
        elif row["status"] == "EVALUATED":
            row["status"] = "FEASIBLE"
    # Exclude unchecked or failed G9 rows before computing dominance.
    valid = [dict(id=r["id"], metrics=r["metrics"]) for r in records if r["status"] == "FEASIBLE"]
    if not valid:
        return dict(ranked=[], pareto=[], best=None)
    return execute_standard(ALGORITHM, dict(args, rows=valid))["result"]


def optimize(request, source, baseline_observations=None):
    request = dict(request)
    if "selection" in request:
        exact(request["selection"], ("search_sha256", "candidate_id"), "selection")
        require("search" in request, "A selection requires the complete original search")
    selection = request.pop("selection", None)
    # Reject source, routing and scope errors before attempting geometric repair.
    start = compile_plan({k: v for k, v in request.items() if k not in (*OPTIONS, "search")}, source)
    require(start["status"] in ("CHOOSE_STRUCTURE", "CUSTOM_RECIPE_ONLY"), "Resolve G11 first: "+start["status"])
    require(any(k in request for k in ("kit", "recipe", "proposal")), "Supply a G11 design")
    require(all(isinstance(request[k], dict) for k in OPTIONS if k in request), "Expected design objects")
    base = dict(ok=True, schema_version=VERSION, authority="CONCEPT_ONLY", manufacturing_status="HOLD",
                production_release="NONE", machine_execution="DISABLED", algorithm=ALGORITHM,
                target_id=request["target_id"], next_call=None)
    if "search" not in request:
        baseline = evaluate(request, source, [], (), (), baseline_observations)
        return dict(base, status="SEARCH_INPUTS", baseline=baseline, **controls(request))
    search = request.pop("search")
    original, points, rounds = variables(request, search)
    rows = search["variables"]
    records, history, by_id = [], [], {}
    for iteration in range(rounds+1):
        count = len(records)
        for point in points:
            record = evaluate(request, source, rows, point, original)
            key = "C%03d" % len(records)
            records.append(dict(record, id=key, iteration=iteration, values=list(point)))
            by_id[key] = point
        if len(records) == count:
            break
        ranking = rank(records, search)
        best = ranking["best"]
        history.append(dict(iteration=iteration, added=len(records)-count, feasible=len(ranking["ranked"]), best=best))
        if best is None:
            break
        points = list(neighbors(rows, by_id.values(), by_id[best]))
    pin = fingerprint(dict(version=VERSION, request=request, source=source, search=search, records=records))
    selected = best
    if selection is not None:
        require(selection["search_sha256"] == pin, "Stale search. Compare the new alternatives first")
        selected = selection["candidate_id"]
        require(selected in ranking["ranked"], "Select an eligible candidate")
    result = dict(base, search_sha256=pin, search=search, baseline="C000",
                  evaluated=len(records), outcomes=dict(Counter(r["status"] for r in records)), history=history,
                  candidates=records, best=best, pareto=ranking["pareto"], ranked=ranking["ranked"],
                  selected=selected, status="NO_FEASIBLE_SAMPLE", next_call=None,
                  limitations=["Only sampled alternatives are compared. No global or continuous optimum.",
                               "Nominal checks only. No CAD, material qualification or production approval."])
    if selected is None:
        return result
    point = by_id[selected]
    candidate = edit(request, rows, point)
    checked = compile_plan(candidate, source)
    require(checked["plan_sha256"] == next(r["plan_sha256"] for r in records if r["id"] == selected),
            "Non-reproducible design")
    if source:
        candidate.update(run_id=source["run_id"], source_binding_sha256=source["source_binding_sha256"])
    changes = [dict(field=row["field"], key=row.get("key"), before=a, after=b)
               for row, a, b in zip(rows, original, point) if a != b]
    result.update(status="NEED_TOOL" if checked["missing_tools"] else "REVIEW_ALTERNATIVE",
                  changes=changes, missing_tools=checked["missing_tools"], plan_sha256=checked["plan_sha256"],
                  warnings=checked["warnings"], next_call=dict(tool="i2p_design_plan", arguments=candidate,
                                                               executed=False))
    return result
