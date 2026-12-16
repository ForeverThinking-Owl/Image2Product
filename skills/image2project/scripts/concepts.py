"""Functional brief -> support graphs -> revision-bound conditional concept study."""
from itertools import product

from i2p_math.contracts import finite, integer, require
from i2p_domain import concept_review
from i2p_domain.design import fingerprint

import design_loop

FACES = concept_review.ENDS
SECTIONS = ("deck_mm", "web_mm", "post_mm", "rail_height_mm")
SCORES = {"volume": "volume_mm3", "parts": "part_count", "deflection": "deflection_mm"}
LIMITS = ("min_opening_mm", "min_clear_height_mm", "max_parts")
REQUIRED = {"intent", "surface", "access", "sections"}
OPTIONAL = {"solve_budget", "verify_grid","service", "objective", "max_rounds", "screen", *LIMITS}
# No part IDs, stock selections, hardware or service evidence are rebound by a topology change.
ENVELOPE = {"width_mm", "height_mm", "depth_mm", "width_limit_mm", "height_limit_mm", "depth_limit_mm"}
COMMON = ENVELOPE | {"purpose", "material", "band_mm", "load_N", "deflection_limit_mm", "design_constraints"}


def validate(options):
    require(isinstance(options, dict) and REQUIRED <= options.keys() <= REQUIRED | OPTIONAL,
            "Supply a surface function, access faces, surface continuity and candidate sections")
    intent = options["intent"]
    require(isinstance(intent, str) and intent.strip() and intent.isprintable() and len(intent) <= 300,
            "Describe how the surface is used")
    require(options["surface"] in ("continuous", "seams_allowed"), "Specify whether deck seams are acceptable")
    require(options.get("objective", "volume") in SCORES, "Unknown concept objective")
    integer(options.get("max_rounds", design_loop.ROUNDS), "max_rounds", 1, 4)
    require(type(options.get("verify_grid",False)) is bool,"Use a boolean for verify_grid")
    if "solve_budget" in options:
        require(type(options["solve_budget"]) is int and 1 <= options["solve_budget"] <= 32,
                "Use a solve_budget of 1 to 32 candidate checks")
        require(not options.get("verify_grid") and options["surface"] == "continuous",
                "Use the independent solver on continuous surfaces, separately from verify_grid")
    sizes = options["sections"]
    require(isinstance(sizes, dict) and set(sizes) <= set(SECTIONS) and "deck_mm" in sizes
            and ("post_mm" in sizes) == ("rail_height_mm" in sizes)
            and ("web_mm" in sizes or "post_mm" in sizes), "Provide web sections or both post and rail sections")
    for key, values in sizes.items():
        require(isinstance(values, list) and 1 <= len(values) <= 4, "Use one to four sizes per section")
        for v in values:
            finite(v, key, 1, 10000)
        require(len(set(values)) == len(values), "Repeated section size")
    if "service" in options:
        data = options["service"]
        require(isinstance(data, dict) and "source" in data and 2 <= len(data)
                and set(data) <= {"source", *concept_review.BEAM_INPUTS}
                and isinstance(data["source"], str) and data["source"].strip()
                and data["source"].isprintable() and len(data["source"]) <= 240,
                "Identify the source of the surface load, effective modulus or limit")
    return {k: sorted(v) for k, v in sizes.items()}


def requirements(options, facts):
    req = {k: facts[k]["value"] for k in concept_review.DIMENSIONS if k in facts}
    require(len(req) == 3, "Supply width_mm, depth_mm and height_mm as requirements or provisional observations")
    req.update({k: options[k] for k in (*LIMITS, "screen", "access") if k in options})
    for key in ("min_opening_mm", "min_clear_height_mm"):
        if key in req:
            finite(req[key], key, 1e-6, 100000)
    for key in concept_review.BEAM_INPUTS:
        if key in options.get("service", {}):
            value = options["service"][key]
            require(key not in facts or facts[key]["value"] == value, "Conflicting project " + key)
            req[key] = value
    if "deflection_limit_mm" in facts:
        req["deflection_limit_mm"] = facts["deflection_limit_mm"]["value"]
    constraints = facts.get("design_constraints", {}).get("value", {})
    if "min_clear_width_mm" in constraints:
        req["min_clear_width_mm"] = constraints["min_clear_width_mm"]
    if "min_clear_height_mm" in constraints:
        req["min_clear_height_mm"] = max(constraints["min_clear_height_mm"], req.get("min_clear_height_mm", 0))
    return req


def face_conflicts(spec, req):
    ends = FACES[spec["span_axis"]]
    closed = ends if spec["support"] == "web" else [spec.get("closed_face")]
    reasons = [dict(requirement="access." + face, face=face, reason="END_WEB_BLOCKS_ACCESS")
               for face in req["access"] if face in closed]
    if "screen" in req and req["screen"] not in closed:
        reasons.append(dict(requirement="screen", face=req["screen"], reason="NO_END_WEB"))
    return reasons


def systems(sizes, req):
    """Compose each pair of end bearing lines. Closed lines carry load and screen that face."""
    line = (["web"] if "web_mm" in sizes else []) + (["trestle"] if "post_mm" in sizes else [])
    first = {k: v[0] for k, v in sizes.items()}
    for axis, faces in FACES.items():
        for ends in product(line, repeat=2):
            closed = [face for face, kind in zip(faces, ends) if kind == "web"]
            spec = dict(span_axis=axis, bays=1, deck_mm=first["deck_mm"])
            if closed:
                spec["web_mm"] = first["web_mm"]
            if "trestle" in ends:
                spec.update(post_mm=first["post_mm"], rail_height_mm=first["rail_height_mm"])
            if ends[0] == ends[1]:
                spec["support"] = ends[0]
            else:
                spec.update(support="hybrid", closed_face=closed[0])
            # Keep counterexamples for the host, but prioritize the functional matches.
            concept_review.validate_surface(spec, req)
            yield len(face_conflicts(spec, req)), spec


def refinements(row, options, sizes):
    """Do not spend more stock on a blocked opening or an already oversized member."""
    failures = set(row["failed_metrics"])
    if failures - {"deflection_mm"} or row["missing"]:
        return
    if not failures and options.get("objective") != "deflection":
        return
    spec = row["spec"]
    metrics = row["metrics"]
    adjust = ["deck_mm"]
    if "rail_height_mm" in spec:
        rail = ["rail_height_mm", "post_mm"]
        adjust = (rail + adjust if metrics["rail_deflection_mm"] > metrics["deck_deflection_mm"]
                  else adjust + rail)
    split = options["surface"] == "seams_allowed" and spec["bays"] < 3
    if split and options.get("objective") != "parts":
        yield dict(spec, bays=spec["bays"] + 1), "ADD_BEARING_LINE"
    for key in adjust:
        index = sizes[key].index(spec[key])
        if index + 1 < len(sizes[key]):
            yield dict(spec, **{key: sizes[key][index + 1]}), "STIFFEN_" + key[:-3].upper()
    if split and options.get("objective") == "parts":
        yield dict(spec, bays=spec["bays"] + 1), "ADD_BEARING_LINE"


def rank(row, objective):
    metrics = row["metrics"]
    def score(key):
        value = metrics[SCORES[key]]
        return float("inf") if value is None else value
    return ({"WITHIN_ASSUMPTIONS": 0, "INCOMPLETE": 1, "FAIL": 2}[row["status"]],
            len(row["failed_metrics"]), score(objective), score("volume"), score("parts"), row["id"])


def verify_grid(req,sizes,search):
    """Exhaust only the single-bay, access-compatible section grid, separate from the ranked search."""
    original = {fingerprint(r["spec"]):r for r in search}
    visited,extra,excluded = [],[],[]
    for conflicts,seed in systems(sizes,req):
        names = [key for key in SECTIONS if key in seed]
        for values in product(*(sizes[k] for k in names)):
            spec = dict(seed,**dict(zip(names,values)))
            if conflicts:
                excluded.append(spec)
                continue
            require(len(visited)<32,"Narrow the single-bay verification grid to 32 compatible combinations")
            found = original.get(fingerprint(spec))
            report = concept_review.evaluate(spec,req)
            if found:
                require(fingerprint(report)==found["report_sha256"],"Grid replay differs from the reviewed candidate")
                row = found
            else:
                row = dict(report,id="G%02d"%(len(extra)+1),spec=spec,report_sha256=fingerprint(report),
                           method="GRID_ONLY",panel_draft=False)
                extra.append(row)
            visited.append(row["id"])
    return dict(scope="Single bay, declared sections only",combinations=len(visited)+len(excluded),
                checked=visited,excluded=excluded,supplement=extra,
                passed=[r["id"] for r in [*search,*extra] if r["id"] in visited and r["status"]=="WITHIN_ASSUMPTIONS"])


def solve_sections(req, sizes, objective, budget):
    """Order a finite domain without consulting the baseline, replay grid or previous projects."""
    estimate, cache_info = concept_review.section_estimator(req)
    pending, exclusions = [], []
    for conflicts, seed in systems(sizes, req):
        keys = [k for k in SECTIONS if k in seed]
        grid = [dict(seed, **dict(zip(keys, values))) for values in product(*(sizes[k] for k in keys))]
        if conflicts:
            exclusions.append(dict(topology={k:v for k,v in seed.items() if k not in keys},
                                   axes=keys, count=len(grid), specs_sha256=fingerprint(grid), conflicts=face_conflicts(seed,req)))
            continue
        for spec in grid:
            hint = estimate(spec)
            # Invert the remaining allowance after the other member bends. The same post
            # section controls rail width, end setback and transverse access.
            deck, rail = hint["deck"], hint["bearing"]
            fits = hint["clear_height_mm"] >= req.get("min_clear_height_mm", 0)
            fits &= hint["part_count"] <= req.get("max_parts", 100000)
            fits &= hint["front_mm"] >= req.get("min_clear_width_mm", 0)
            if hint["opening_mm"] is not None:
                fits &= hint["opening_mm"] >= req.get("min_opening_mm", 0)
            if hint["deflection_mm"] is not None:
                fits &= bool(deck and spec["deck_mm"] >= deck["min_thickness_mm"])
                if "post_mm" in spec:
                    fits &= bool(rail and spec["post_mm"] >= rail["min_depth_mm"])
            score = hint[SCORES[objective]]
            pending.append(((not fits, score if score is not None else 0, hint["volume_mm3"],
                             hint["part_count"], fingerprint(spec)), spec, hint))
    complete = len(pending) <= budget
    missing = [k for k in concept_review.BEAM_INPUTS if k not in req]
    method = "ENUMERATE" if complete else "GEOMETRY_ORDERED" if missing else "INVERSE_ORDERED"
    rows = []
    for _, spec, hint in sorted(pending, key=lambda item:item[0])[:budget]:
        report = concept_review.evaluate(spec, req)
        failed = [c for c in report["checks"] if c["status"] == "FAIL"]
        rows.append(dict(report, id="D%02d" % (len(rows)+1), round=1, parent=None, method=method,
                         spec=spec, report_sha256=fingerprint(report), failed_checks=failed,
                         failed_metrics=sorted({c["metric"] for c in failed}), panel_draft=False, estimate=hint))
    passed = [r["id"] for r in rows if r["status"] == "WITHIN_ASSUMPTIONS"]
    stop = ("NEEDS_INPUT" if missing else "DOMAIN_CHECKED" if passed and complete else
            "NO_MATCH_IN_DOMAIN" if complete else "PARTIAL_MATCH" if passed else "BUDGET_LIMIT")
    stats = cache_info()
    info = dict(scope="Continuous single bay, declared sections only", method=method, budget=budget,
                authority="CONCEPT_ONLY", production_release="NONE",
                excluded=exclusions, eliminated=sum(x["count"] for x in exclusions), compatible=len(pending),
                checked=[r["id"] for r in rows], complete=complete, passed=passed, first_pass=next(iter(passed),None),
                beam_calls=stats.misses, beam_cache_hits=stats.hits, missing=missing, stop=stop)
    rows.sort(key=lambda r:rank(r,objective))
    best = rows[0] if passed else None
    history = [design_loop.round_summary(1,rows,best and best["id"])]
    history[0]["trials"] = info["checked"]
    return rows, best, info, dict(method=method, history=history, rounds=1, max_rounds=1,
                                  evaluations=len(rows), stop=stop)


def compare(doc, options):
    sizes = validate(options)
    facts = doc["product_ir"]["facts"]
    req = requirements(options, facts)
    objective = options.get("objective", "volume")
    rounds = int(options.get("max_rounds", design_loop.ROUNDS))
    if "solve_budget" in options:
        rows, best, solver, convergence = solve_sections(req,sizes,objective,options["solve_budget"])
    else:
        solver = None
        rows, best, convergence = functional(req,sizes,objective,options,rounds)
    excluded = sorted(set(facts) - COMMON)
    constraints = facts.get("design_constraints", {}).get("value", {})
    if "budget" in constraints:
        excluded.append("budget")
    if set(constraints.get("locked", ())) - ENVELOPE - {"material"}:
        excluded.append("layout_locks")
    if doc.get("desktop_correction_scope"):
        excluded.append("correction_scope")
    if "load_N" in facts and "load_N" not in req:
        excluded.append("unassigned_project_load")
    if "design_target" in doc and "acceptance" not in doc["design_target"]:
        excluded.append("missing_reference_brief")
    draft_inputs = sorted({"band_mm", "material"} - facts.keys())
    can_draft = solver is None and not excluded and doc["state"] == "NEEDS_INPUT" and not draft_inputs
    for row in rows:
        row["panel_draft"] = bool(can_draft and row["spec"]["support"] == "web"
                                  and row["status"] == "WITHIN_ASSUMPTIONS")
    return dict(schema_version="i2p-structure-concepts/1.0", authority="CONCEPT_ONLY", production_release="NONE",
                project_id=doc["project_id"], revision=doc["revision"], brief=doc["brief"],
                intent=options["intent"], options=options, objective=objective, requirements=req,
                screen=req.get("screen"), outside_screen=excluded, draft_inputs=draft_inputs, candidates=rows,
                envelope_basis={k: facts[k]["basis"] for k in concept_review.DIMENSIONS},
                missing=solver["missing"] if solver else rows[0]["missing"], winner=best and best["id"],
                grid=verify_grid(req,sizes,rows) if options.get("verify_grid") else None,
                convergence=convergence, **({"solver":solver} if solver else {}))


def functional(req,sizes,objective,options,rounds):
    seeds = [spec for _, spec in sorted(systems(sizes, req), key=lambda pair: pair[0])]
    batch = [(spec, None, "COMPOSE_ENDS") for spec in seeds]
    rows, seen, history = [], set(), []
    stop = "ROUND_LIMIT"
    for turn in range(1, rounds + 1):
        trials = []
        for spec, parent, method in batch:
            report = concept_review.evaluate(spec, req)
            failed = [c for c in report["checks"] if c["status"] == "FAIL"]
            row = dict(report, id="S%02d" % (len(rows) + 1), round=turn, parent=parent, method=method,
                       spec=spec, report_sha256=fingerprint(report), failed_checks=failed,
                       failed_metrics=sorted({c["metric"] for c in failed}))
            trials.append(row)
            rows.append(row)
            seen.add(fingerprint(spec))
        rows.sort(key=lambda r: rank(r, objective))
        best = rows[0] if rows[0]["status"] == "WITHIN_ASSUMPTIONS" else None
        history.append(design_loop.round_summary(turn, trials, best and best["id"]))
        # Revisit untried moves from earlier rounds. A new bearing or a larger
        # section cannot reduce part count or solid volume in these systems.
        frontier = rows
        if best and objective != "deflection":
            frontier = [r for r in rows if r["status"] == "FAIL" and rank(r, objective)[2:5] < rank(best, objective)[2:5]]
        if best and objective == "deflection" and best["round"] != turn:
            stop = "NO_GAIN"
            break
        batch = design_loop.proposals(frontier, lambda r: refinements(r, options, sizes), seen, 8)
        if not batch:
            if best:
                stop = "CONSTRAINTS_MET"
            else:
                stop = "NEEDS_INPUT" if any(r["status"] == "INCOMPLETE" for r in rows) else "EXHAUSTED"
            break
    return rows, best, dict(method="FUNCTIONAL", history=history, rounds=len(history), max_rounds=rounds,
                            evaluations=len(rows), stop=stop)


def bind(study, pin, core):
    study.update(revision_sha256=pin, core=core)
    study["study_sha256"] = fingerprint(study)
    return study


def panels(row):
    require(row["panel_draft"], "Only a screened all-web proposal on an uncommitted layout can become a panel draft")
    return [dict(id=p["id"], origin_mm=p["origin_mm"], size_mm=p["size_mm"],
                 normal="z" if p["role"] == "deck" else row["spec"]["span_axis"]) for p in row["members"]]


def pair_rows(study):
    """Pick a consistent reference within one study. Never combine candidate IDs across studies."""
    grid = study.get("grid")
    originals = [r for r in study["candidates"] if not grid or r["id"] in grid["checked"]]
    rows = originals+(grid["supplement"] if grid else [])
    ready = [r for r in rows if r["metrics"].get("deflection_mm") is not None and r.get("beam_cases")]
    if len(ready)<2:
        return None,[]
    references = [r for r in originals if r in ready and not set(r["failed_metrics"])-{"deflection_mm"}]
    if not references:
        return None,[]
    base = min(references,key=lambda r:r["metrics"]["deflection_mm"])
    choices = [r for r in ready if r!=base]
    choices.sort(key=lambda r:(r["status"]!="WITHIN_ASSUMPTIONS",r["metrics"]["deflection_mm"],r["id"]))
    return base,choices


def tradeoff(base,other):
    a,b = base["spec"],other["spec"]
    changed = {k:[a.get(k),b.get(k)] for k in sorted(a.keys()|b.keys()) if a.get(k)!=b.get(k)}
    keys = ("deck_deflection_mm","rail_deflection_mm","deflection_mm","clear_height_mm","opening_mm","volume_mm3")
    am,bm = base["metrics"],other["metrics"]
    delta = {k:bm[k]-am[k] for k in keys if am.get(k) is not None and bm.get(k) is not None}
    ref = {x["target"]:x for x in base["beam_cases"]}
    affected = []
    for beam in other["beam_cases"]:
        old = ref.get(beam["target"])
        if old and old["inputs"]!=beam["inputs"]:
            affected.append(dict(member=beam["target"],inputs={k:[old["inputs"].get(k),v]
                            for k,v in beam["inputs"].items() if old["inputs"].get(k)!=v}))
    return dict(reference=base["id"],candidate=other["id"],changed_sections=changed,delta=delta,
                reports=[base["report_sha256"],other["report_sha256"]],beam_input_changes=affected,
                scope="CONCEPT_ONLY",supplemental=other.get("method")=="GRID_ONLY")


def handoff(response, study, guided):
    """Separate the project verdict from the conditional screen of alternative load paths."""
    eligible = [row["id"] for row in study["candidates"] if row["panel_draft"]]
    lead = study["winner"]
    missing = study["missing"]
    if "concept_warning" in response:
        action, message, eligible = "CHECK_RECORDS", response["concept_warning"], []
    elif study.get("solver"):
        stop = study["solver"]["stop"]
        if missing:
            action, message = "SOURCE_SERVICE", "Supply the missing service inputs before interpreting deflection."
        elif lead:
            action = "REVIEW_CONCEPT"
            message = "Explain the conditional lead and coupled dimensions. Check joints, stability and strength separately."
            if stop == "PARTIAL_MATCH":
                message += " Other combinations remain unchecked. Do not claim optimality."
        elif stop == "BUDGET_LIMIT":
            action, message = "REVISE_CONCEPT", "No match yet. Increase solve_budget up to 32 or narrow the declared grid."
        else:
            action, message = "REVISE_CONCEPT", "No match within this finite grid. Explain conflicts before changing inputs."
        message += " Read-only study. Never draft from D rows."
    elif lead:
        action = "REVIEW_CONCEPT"
        message = "Check the proposed load paths, access and sections against the brief. Review unresolved strength, stability and joints separately."
        if lead in eligible:
            message += " With design edit authority, send concept_draft from this study with guide.resume and a new request_id."
        elif study["candidates"][0]["spec"]["support"] != "web":
            message += " Retain the concept model. Do not convert a post or rail to a panel."
        elif study["outside_screen"]:
            message += " Review outside_screen against this project. Keep the current design."
        else:
            action, missing = "SOURCE_DRAFT_INPUTS", study["draft_inputs"]
            message += " Resolve material and band inputs, then compare on the updated revision."
    elif any(c["status"] == "INCOMPLETE" for c in study["candidates"]):
        action = "SOURCE_SERVICE"
        message = "Show the geometric alternatives. Obtain only the missing service evidence before comparing again."
    else:
        action = "REVISE_CONCEPT"
        message = "Explain the limiting checks. Change the permitted sections or functional assumptions only with new input."
    grid = study.get("grid")
    supplemental = [r["id"] for r in grid["supplement"] if r["id"] in grid["passed"]] if grid else []
    if supplemental and "concept_warning" not in response:
        message = ("Explain the separately checked matches "+", ".join(supplemental)+
                   " and their trade-offs. Use view full for scope and report hashes. "
                   "These checks are read-only. Keep the original ranking and stop reason.")
        if not lead:
            action = "REVIEW_CONCEPT"
    result = dict(study, next=action, panel_drafts=eligible, instruction=message)
    reference,choices = pair_rows(study)
    if choices:
        result["tradeoff"] = dict(tradeoff(reference,choices[0]),study_sha256=study["study_sha256"])
    if lead in eligible:
        result["concept_draft"] = dict(study_sha256=study["study_sha256"], candidate_id=lead)
    if guided:
        keys = ("id", "report_sha256", "status", "round", "method", "parent", "spec", "metrics", "failed_metrics", "panel_draft")
        if study.get("grid"):
            grid = study["grid"]
            result["grid"] = dict(combinations=grid["combinations"],checked=grid["checked"],passed=grid["passed"],
                                  supplemental_ids=[x["id"] for x in grid["supplement"]],
                                  supplement=[{k:x[k] for k in ("id","report_sha256","status","metrics","spec")}
                                              for x in grid["supplement"]])
        result["candidates"] = [{k: row[k] for k in keys} for row in study["candidates"]]
        if study["candidates"]:
            focus = study["candidates"][0]
            result["focus"] = {k:focus[k] for k in ("id","members","connections","load_paths","checks","limitations")}
            if "estimate" in focus:
                result["focus"]["estimate"] = focus["estimate"]
    response["concepts"] = result
    if response["state"] == "NEEDS_INPUT" and "guide" in response:
        step = response.get("collaborative_review", {}).get("agent_step")
        if not step or step.get("action") not in ("COMPLETE_BRIEF", "PROPOSE_LAYOUT"):
            return
        response["collaborative_review"]["next_action"] = action
        response["next"] = action
        response["guide"].pop("optimization_step", None)
        response["guide"].pop("strategy", None)
        response["guide"]["missing"] = missing
        step.clear()
        step.update(action=action, instruction=message, candidate=lead, missing=missing)
        response["guide"].update(actor="HOST", instruction=message, decision_step=action)
        response["decision"]["concept_convergence"] = study["convergence"]
        response["decision"]["next_task"] = dict(id=action, actor="HOST", instruction=message, after=[],
                                                  status="OPEN", missing=missing)
