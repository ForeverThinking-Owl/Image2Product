"""Read-only G15 orchestration. Recompute every metric from a bounded design input."""
from i2p_domain.design import fingerprint
from i2p_domain.design_requirements import BASE, control, requirements, unit
from i2p_domain.design_search import metric_names, variables
from i2p_domain.discovery import _fields, _items, _name
from i2p_math.contracts import finite, require
from i2p_math.optimization import ALGORITHM, criteria
from .design_optimize import optimize
from .design_plan import OPTIONS, compile_plan

PROJECT = ("host", "available_tools", "briefs", "subjects", *OPTIONS)
REQUIRED = ("target_id", "requirements", "requirements_sha256")
OPTIONAL = (*PROJECT, "variables", "refinements", "rationale", "sample_limits")
READY = ("READY", "READY_WITH_GAPS")


def map_criteria(ir, metrics, axes):
    mapped, gaps = [], []
    for item in ir["bounds"]+ir["objectives"]:
        name = item["metric"]
        if name == "control":
            binding = control(item)
            name = "v"+str(axes.index(binding)) if binding in axes else None
        elif name not in metrics:
            name = None
        if name is None:
            gaps.append(item)
        else:
            mapped.append(dict(metric=name, ids=item["ids"],
                               **{k: item[k] for k in ("min", "max", "direction") if k in item}))
    return mapped, gaps


def proposal_axes(request, ir, setup):
    """Optionally sample explicit control endpoints. Never infer a range from a goal."""
    rows = list(_items(request.get("variables", []), 6, "variables"))
    for row in rows:
        _fields(row, ("field", "values"), ("key",), "variable")
    auto = request.get("sample_limits", False)
    require(type(auto) is bool, "Expected boolean sample_limits")
    allowed = {control(item) for item in setup["variables"]}
    existing = {control(item) for item in rows}
    if auto:
        for bound in ir["bounds"]:
            if bound["metric"] != "control":
                continue
            pair = control(bound)
            if pair not in allowed or pair in existing:
                continue
            values = list(dict.fromkeys(bound[k] for k in ("min", "max") if k in bound))
            rows.append(dict({k: bound[k] for k in ("field", "key") if k in bound}, values=values))
    require(len(rows) <= 6, "Select up to six variable axes including sampled limits")
    return rows


def strategy(request, source):
    _fields(request, REQUIRED, OPTIONAL, "strategy")
    ir = requirements({k: request[k] for k in ("target_id", "requirements")}, source)
    require(request["requirements_sha256"] == ir["requirements_sha256"], "Stale requirements or source")
    result = dict(BASE, target_id=request["target_id"], requirements_sha256=ir["requirements_sha256"],
                  requirements=ir, status=ir["status"], strategy_sha256=None)
    if ir["status"] not in READY:
        return result
    project = {k: request[k] for k in ("target_id", *PROJECT) if k in request}
    axes = []
    if "briefs" not in project and "subjects" not in project:
        return dict(result, status="NEED_DESIGN", routes=["G11"])
    start = compile_plan({k: v for k, v in project.items() if k not in OPTIONS}, source)
    if start["status"] not in ("CHOOSE_STRUCTURE", "CUSTOM_RECIPE_ONLY") or not any(
            k in project for k in ("proposal", "recipe")):
        return dict(result, status="RESOLVE_STRUCTURE", discovery=start)
    setup = optimize(project, source)
    result.update(route="G12", inputs=setup)
    proposed = proposal_axes(request, ir, setup)
    if not proposed:
        return dict(result, status="NEED_VARIABLES")
    axes = [control(row) for row in proposed]
    metrics = metric_names(project)
    mapped, gaps = map_criteria(ir, metrics, axes)
    for item in ir["breakdown"].values():
        item["available_metrics"] = [m for m in item["proposed_metrics"] if m in metrics]
    result.update(mapping=mapped, gaps=gaps, units={m: unit(m) for m in sorted(metrics)})
    if gaps:
        return dict(result, status="UNSUPPORTED_METRICS")
    search = dict(bounds=[], objectives=[])
    for item in mapped:
        group = "objectives" if "direction" in item else "bounds"
        search[group].append({k: v for k, v in item.items() if k != "ids"})
    criteria(**search)
    if result["route"] == "G12":
        rationale = _name(request.get("rationale"), "source of proposed ranges", 240)
        search.update(variables=proposed, refinements=request.get("refinements", 0))
        # Include requirement identity even when edited wording leaves the numeric bounds unchanged.
        search["source"] = "G15 "+ir["requirements_sha256"]+" "+rationale[:170]
        original, _, _ = variables(project, search)
        for i, axis in enumerate(proposed):
            field, _ = control(axis)
            result["units"]["v"+str(i)] = unit(field)
        for row in ir["normalized"]:
            if row["kind"] == "fixed" and row["metric"] == "control":
                i = axes.index(control(row))
                require(original[i] == row["value"] and all(v == original[i] for v in proposed[i]["values"]),
                        "A fixed control cannot be changed")
        args = dict(project, search=search)
        if source:
            args.update(run_id=source["run_id"], source_binding_sha256=source["source_binding_sha256"])
        result["handoff"] = dict(tool="i2p_design_optimize", arguments=args, executed=False)
    pin = fingerprint(dict(request=request, source=source, contract=BASE["schema_version"], search=search, setup=setup))
    return dict(result, status="REVIEW_STRATEGY", strategy_sha256=pin, criteria=search,
                next_call=dict(tool="i2p_design_compare", repeat_original_inputs=True, strategy_sha256=pin, executed=False))


def trace(row, mapping, normalized):
    """Report scoped measurements even for alternatives rejected by another criterion."""
    checks = {}
    for item in mapping:
        value = row.get("metrics", {}).get(item["metric"])
        for key in item["ids"]:
            rule = normalized[key]
            if value is None:
                state = "NOT_EVALUATED"
            elif "direction" in rule:
                state = "OBJECTIVE"
            else:
                state = "PASS" if rule.get("min", value) <= value <= rule.get("max", value) else "FAIL"
            checks[key] = dict(actual=value, status=state)
    return checks


def tradeoffs(rows, pareto, choice, objectives):
    result = {}
    for row in rows:
        if row["id"] in pareto:
            trade = {}
            for obj in objectives:
                name = obj["metric"]
                a, b = row["metrics"][name], choice["metrics"][name]
                trade[name] = "EQUAL" if a == b else "BETTER" if (a < b) == (obj["direction"] == "min") else "WORSE"
            result[row["id"]] = trade
    return result


def compare(request, source):
    _fields(request, (*REQUIRED, "strategy_sha256"), (*OPTIONAL, "selection"), "comparison")
    original = dict(request)
    pin = original.pop("strategy_sha256")
    selection = original.pop("selection", None)
    plan = strategy(original, source)
    require(pin and pin == plan["strategy_sha256"], "Changed or blocked strategy. Review again")
    route, search = plan["route"], plan["criteria"]
    result = dict(BASE, strategy_sha256=pin, requirements_sha256=plan["requirements_sha256"],
                  target_id=plan["target_id"], route=route, mapping=plan["mapping"], units=plan["units"],
                  unresolved=plan["requirements"]["unresolved"], algorithm=ALGORITHM)
    if route == "G12":
        args = {k: original[k] for k in ("target_id", *PROJECT) if k in original}
        ranking = optimize(dict(args, search=search), source)
        rows = ranking["candidates"]
        result.update(search_sha256=ranking["search_sha256"], history=ranking["history"],
                      limitations=ranking["limitations"])
    digest = fingerprint(dict(strategy=pin, rows=rows, ranked=ranking["ranked"], pareto=ranking["pareto"]))
    selected = ranking["best"]
    if "selection" in request:
        _fields(selection, ("comparison_sha256", "candidate_id"), (), "selection")
        require(selection["comparison_sha256"] == digest, "Stale comparison")
        selected = selection["candidate_id"]
        require(selected in ranking["ranked"], "Select a feasible alternative")
    result.update(comparison_sha256=digest, evaluated=len(rows), best=ranking["best"], selected=selected,
                  ranked=ranking["ranked"], pareto=ranking["pareto"], candidates=rows)
    normalized = {item["id"]: item for item in plan["requirements"]["normalized"]}
    result["requirements"] = normalized
    result["breakdown"] = plan["requirements"]["breakdown"]
    for row in rows:
        row["checks"] = trace(row, plan["mapping"], normalized)
    if selected is None:
        return dict(result, status="NO_FEASIBLE_SAMPLE")
    choice = next(row for row in rows if row["id"] == selected)
    result["tradeoffs"] = tradeoffs(rows, result["pareto"], choice, search["objectives"])
    if route == "G12":
        selection = dict(search_sha256=ranking["search_sha256"], candidate_id=selected)
        result["next_call"] = dict(plan["handoff"], arguments=dict(plan["handoff"]["arguments"], selection=selection))
        result["warnings"] = choice.get("warnings", [])
        result["selected_plan_sha256"] = choice["plan_sha256"]
        if "available_tools" in original:
            missing = [name for name in ("i2p_design_optimize", "i2p_design_plan")
                       if name not in original["available_tools"]]
            if missing:
                return dict(result, status="NEED_TOOL", missing_tools=missing, next_call=None)
    return dict(result, status="REVIEW_ALTERNATIVE")
