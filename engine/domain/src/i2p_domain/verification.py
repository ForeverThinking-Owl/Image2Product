"""Bounded multi-grid evidence and perturbation screening. No design edits."""
from copy import deepcopy

from i2p_math.contracts import exact, finite, integer, require
from i2p_math.modal_correlation import ALGORITHM
from . import contact, dynamics, mesh_review
from .design import fingerprint
from .material_plan import known_text, text
from .process_plan import finding, verdict

BASE = dict(contact.BASE, schema_version="i2p-verification/1.0", algorithm=ALGORITHM,
            applied=False, physical_validation="NOT_RUN", limitations=[
                "Nested shared planes, selected metrics and supplied cases only. No discretization error bound.",
                "Sensitivity samples are not a probability distribution or a worst-case guarantee.",
                "Static and dynamic model limitations remain in force. No physical validation or release."])


def validate(request):
    spec = exact(request["criteria"], ("source", "max_rounds", "planes_per_round", "max_change", "min_similarity"))
    known_text(spec["source"])
    integer(spec["max_rounds"], "rounds", 2, 3)
    integer(spec["planes_per_round"], "planes", 1, 3)
    finite(spec["max_change"], "fractional change", 1e-8, 0.5)
    finite(spec["min_similarity"], "shape similarity", 0.5, 1)
    modes = {"mode_count", "modes_sha256"}
    response = modes | {"excitation", "response_sha256"}
    given = response.intersection(request)
    require(given in (set(), modes, response), "Supply the full modal or response input and pins")
    if given:
        integer(request["mode_count"], "mode count", 1, 12)
    if given == response:
        require(isinstance(request["excitation"], dict), "Expected sourced excitation")
    return spec


def solve(model, scenario, count, excitation, pins=None):
    static = contact.evaluate(model, scenario)
    if pins is not None:
        require(static["solution_sha256"] == pins["solution_sha256"], "Changed G22 solution")
    require(static["result"].get("balance", {}).get("passed"), "A balanced G22 solution is required")
    dynamic = dynamics.from_static(model, scenario, count, excitation, pins, static) if count else None
    if pins is not None and dynamic:
        require(dynamic["modes_sha256"] == pins["modes_sha256"], "Changed modal study")
        if excitation:
            require(dynamic["response_sha256"] == pins["response_sha256"], "Changed response")
    report = dynamic or static
    summary = dict(mesh_sha256=model["mesh_sha256"], solution_sha256=static["solution_sha256"],
                   grid=model["grid"], elements=len(model["topology"]["elements"]),
                   nodes=len(model["topology"]["nodes_mm"]), status=report["status"], issues=report["issues"],
                   metrics=mesh_review.indicators(model, static, dynamic))
    summary["elements_by_part"] = {b["id"]: len(b["cells"]) for b in model["inputs"]["bodies"]}
    if dynamic:
        summary.update(modes_sha256=dynamic["modes_sha256"], free_dofs=dynamic["result"]["free_dofs"],
                       frequencies_Hz=[r["frequency_Hz"] for r in dynamic["result"]["modes"]])
        if excitation:
            summary["response_sha256"] = dynamic["response_sha256"]
    return dict(model=model, static=static, dynamic=dynamic, summary=summary)


def propose(state, criteria, history):
    return mesh_review.priorities(state["model"], state["static"], state["dynamic"],
                                  int(criteria["planes_per_round"]), history)


def plan(state, criteria):
    first = state["summary"]
    picks = propose(state, criteria, [])
    issues = first["issues"][:]
    if not picks:
        issues.append(finding("INCOMPLETE", "NO_INTERVAL", "grid", "Review grid limits and aspect ratios."))
    result = dict(BASE, status=verdict(issues), issues=issues, criteria=criteria, baseline=first, selected=picks,
                  step_sha256=state["static"]["step_sha256"], convergence="NOT_RUN",
                  scope="RESPONSE" if "response_sha256" in first else "MODAL" if "modes_sha256" in first else "STATIC")
    result["plan_sha256"] = fingerprint(result)
    return result


def refine(first, proposal, request, rebuild):
    criteria = proposal["criteria"]
    state = first
    history, steps, issues = [], [], proposal["issues"][:]
    selected = proposal["selected"]
    stop = "ROUND_LIMIT"
    consecutive = 0
    for _ in range(int(criteria["max_rounds"])):
        if not selected:
            stop = "NO_INTERVAL"
            break
        planes = {k: [r["plane_mm"] for r in selected if r["axis"] == k] for k in "xyz"}
        spec = dict(source=criteria["source"], max_change=criteria["max_change"], planes_mm=planes)
        grid = contact.refined_grid(state["static"], state["model"]["grid"], spec)
        try:
            model = rebuild(grid)
            require(model["geometry"]["step_sha256"] == proposal["step_sha256"], "STEP changed during verification")
            require(model["geometry"]["reader_sha256"] == first["model"]["geometry"]["reader_sha256"],
                    "Changed STEP reader")
            if model["topology"]["interfaces"].keys() != first["model"]["topology"]["interfaces"].keys():
                stop = "INTERFACE_INVENTORY"
                break
            if len(model["topology"]["elements"]) <= state["summary"]["elements"]:
                stop = "NO_MESH_GROWTH"
                break
            following = solve(model, request["scenario"], request.get("mode_count"), request.get("excitation"))
        except ValueError as exc:
            if str(exc) not in ("Use a grid with 1 to 384 free translation DOFs", "Reduce dynamic work",
                               "Total brick budget is 900", "Band work limit. Reduce mesh dimensions",
                               "A balanced G22 solution is required", "Too many STEP sample cells"):
                raise
            stop = "REFINEMENT_BLOCKED"
            issues.append(finding("INCOMPLETE", stop, "grid", str(exc), attempted_grid=grid))
            break
        comparison = mesh_review.compare(state, following, criteria)
        history.extend(p["axis"] for p in selected)
        consecutive = consecutive+1 if comparison["stable"] else 0
        steps.append(dict(selected=selected, comparison=comparison, result=following["summary"]))
        issues.extend(following["summary"]["issues"])
        state = following
        coverage = state["summary"]["elements_by_part"]
        if (consecutive >= 2 and set(history) == set("xyz") and
                all(coverage[pid] > n for pid, n in first["summary"]["elements_by_part"].items())):
            stop = "STABLE"
            break
        selected = propose(state, criteria, history)
    if stop != "STABLE":
        issues.append(finding("INCOMPLETE", "UNVERIFIED_GRID", "grid",
                              "Inspect changed metrics and modes. Review mesh limits or restart from a revised grid.",
                              reason=stop))
    out = dict(BASE, plan_sha256=proposal["plan_sha256"], baseline=first["summary"], criteria=criteria,
               steps=steps, stable_steps=consecutive, convergence=stop, refined_axes=sorted(set(history)),
               final=state["summary"], issues=issues, status=verdict(issues))
    out["refinement_sha256"] = fingerprint(out)
    return out, state


def perturb(request, case):
    exact(case, ("source", "id", "materials", "interfaces", "static_force_factor", "dynamic_force_factor"))
    source = known_text(case["source"])
    scenario, excitation = deepcopy(request["scenario"]), deepcopy(request.get("excitation"))

    def factor(v):
        return finite(v, "sensitivity factor", 0.01, 100)

    changed = []
    for section, fields in (("materials", {"elastic_modulus_factor": "elastic_modulus_MPa",
                                           "density_factor": "density_kg_m3"}),
                            ("interfaces", {"normal_factor": "normal_stiffness",
                                            "tangential_factor": "tangential_stiffness"})):
        data = case[section]
        require(isinstance(data, dict) and data.keys() <= scenario[section].keys(), "Unknown material or interface")
        for key, row in data.items():
            exact(row, fields)
            obj = scenario[section][key]
            for name, field in fields.items():
                value = factor(row[name])
                require(field in obj, "No stiffness on this interface")
                if value != 1:
                    require(field != "density_kg_m3" or request.get("mode_count") or scenario["gravity_m_s2"],
                            "Density is inactive in this static study")
                    obj[field] *= value
                    obj["source"] = source
                    changed.append((key, field, value))
    for obj, key in ((scenario, "static_force_factor"), (excitation, "dynamic_force_factor")):
        value = factor(case[key])
        if value != 1:
            require(obj and any(any(v) for v in obj["forces_N"].values()), "No nonzero force for this factor")
            obj["forces_N"] = {k: [v*value for v in vector] for k, vector in obj["forces_N"].items()}
            obj["source"] = source
            changed.append((key, "forces_N", value))
    require(changed, "Supply an active perturbation")
    return scenario, excitation, tuple(sorted(changed))


def validate_cases(request):
    cases = request["cases"]
    require(isinstance(cases, list) and 1 <= len(cases) <= 4, "Supply one to four sensitivity cases")
    seen, names, pending = set(), {"BASELINE"}, []
    for case in cases:
        scenario, excitation, changes = perturb(request, case)
        name = text(case["id"], 40)
        require(name not in names and changes not in seen, "Duplicate case ID or perturbation")
        names.add(name)
        seen.add(changes)
        pending.append((case, scenario, excitation))
    return pending


def assess(request, refinement, state, observe=None):
    pending = validate_cases(request)
    issues = refinement["issues"][:]
    rows = []
    nominal = state["summary"]["metrics"]
    envelope = {k: dict(low=v, high=v, low_case="BASELINE", high_case="BASELINE") for k, v in nominal.items()}
    for case, scenario, excitation in pending:
        trial = solve(state["model"], scenario, request.get("mode_count"), excitation)
        if observe is not None:
            observe(trial, scenario)
        summary = trial["summary"]
        comparison = mesh_review.compare(state, trial, request["criteria"], sensitivity=True)
        for issue in summary["issues"]:
            issues.append(dict(issue, case_id=case["id"]))
        for metric, limits in list(envelope.items()):
            if metric not in summary["metrics"]:
                del envelope[metric]
                continue
            value = summary["metrics"][metric]
            for side, test in (("low", value < limits["low"]), ("high", value > limits["high"])):
                if test:
                    limits[side] = value
                    limits[side+"_case"] = case["id"]
        if comparison["reasons"]:
            issues.append(finding("INCOMPLETE", "INPUT_SENSITIVITY", case["id"],
                                  "Review input ranges, contact states and shifts in the response."))
        rows.append(dict(case=case, result=summary, sensitivity=comparison))
    status = verdict(issues)
    actions = []
    if any(i["status"] == "FAIL" for i in issues):
        actions.append("REVIEW_DESIGN_AND_LIMITS")
    if refinement["convergence"] != "STABLE":
        actions.append("REVISIT_MESH_AND_MODES")
    if any(i["code"] == "INPUT_SENSITIVITY" for i in issues):
        actions.append("VERIFY_INPUT_RANGES")
    if any(i["code"].endswith("FATIGUE_BASIS") for i in issues):
        actions.append("SOURCE_FATIGUE_CURVES")
    if any(i["code"] == "PULSE_RESOLUTION" for i in issues):
        actions.append("REFINE_PULSE_SAMPLING")
    if not actions:
        actions.append("REVIEW_EVIDENCE" if issues else "INDEPENDENT_VALIDATION")
    routes = {"REVIEW_DESIGN_AND_LIMITS": "i2p_contact_solve", "REVISIT_MESH_AND_MODES": "i2p_contact_mesh",
              "VERIFY_INPUT_RANGES": "i2p_verification_assess", "SOURCE_FATIGUE_CURVES": "i2p_dynamics_response",
              "REFINE_PULSE_SAMPLING": "i2p_dynamics_response"}
    out = dict(BASE, refinement_sha256=refinement["refinement_sha256"], status=status, issues=issues,
               review_routes=[dict(action=a, restart_tool=routes.get(a)) for a in actions],
               convergence=refinement["convergence"], nominal=state["summary"], cases=rows,
               sampled_ranges=envelope, next_actions=actions,
               grade={"FAIL": "BLOCKED", "INCOMPLETE": "UNRESOLVED", "REVIEW": "CONDITIONAL"}[status])
    out["assessment_sha256"] = fingerprint(out)
    return out
