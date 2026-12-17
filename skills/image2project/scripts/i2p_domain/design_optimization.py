"""Finite panel design studies. No journal access, approval or host-generated scores."""
from collections import Counter
from itertools import product
from decimal import Decimal
from panel_contract import finite
from math import ceil, floor, prod

from . import design_scoring, engineering_review, design_facts, panel_axes
from .contracts import require
from .concept_review import sizing
from .design import fingerprint
from .project_engineering import KINDS
from .project_fittings import CATALOG

SCHEMA = "i2p-design-study/1.0"
VARIABLES = {"height_mm","width_mm","depth_mm","thickness_mm","material","interior_supports","divider_mount","joint_rules","floor_contacts_mm"}
DEFAULTS = {"interior_supports":0,"divider_mount":"FIXED","joint_rules":{}}
LIMIT = 16


def groups(axes):
    # Topology and mount can be infeasible separately. Search them as one block.
    linked = {"divider_mount","interior_supports"}
    joint = {k:v for k,v in axes.items() if k in linked}
    if joint:
        yield joint
    for key,values in axes.items():
        if key not in linked:
            yield {key:values}


def domain(choices,max_rounds=1):
    """Keep each current value as an option. Reject oversized grids before expansion."""
    require(isinstance(choices,dict) and set(choices)<=VARIABLES,"Invalid optimization choices")
    axes = {}
    for field,values in sorted(choices.items()):
        require(isinstance(values,list) and 1<=len(values)<LIMIT and (field!="material" or len(values)<=len(KINDS)),"Invalid choice count")
        if field=="material":
            require(all(isinstance(v,str) and v in KINDS for v in values),"Unknown panel material")
        checked = [design_facts.validate(field,v) for v in values]
        if field=="floor_contacts_mm":
            axes[field] = sorted(checked,key=fingerprint)
        elif field=="joint_rules":
            require(all(v and all(sku in CATALOG for sku in v.values()) for v in checked),
                    "Supply specific catalog fittings for the selected joints")
            axes[field] = sorted(checked,key=fingerprint)
        else:
            axes[field] = sorted(set(checked))
    require(type(max_rounds) is int and 1<=max_rounds<=4,"Use one to four search rounds")
    if max_rounds==1:
        require(prod(len(v)+1 for v in axes.values())<=LIMIT,"At most 16 combinations including unchanged values")
    else:
        require(axes and sum(prod(len(v)+1 for v in block.values())-1 for block in groups(axes))<LIMIT,
                "Iterative search needs explicit choices and at most 15 neighbors")
    return axes


def mark_trial(facts,patch):
    """A choice made by the solver is provisional even inside an authorized domain."""
    require(patch and set(patch)<=VARIABLES,"Invalid design trial")
    for key,value in patch.items():
        require(key in facts and facts[key]["value"]==value,"Trial input lost")
        record = facts[key]
        facts[key] = dict(record,basis="HOST_PROPOSAL",source="Design study, turn "+str(record["revision"]))


def missing(ir):
    if ir["required"]:
        return ir["required"]
    loads = ir.get("loads",[])
    return sorted({k for row in loads for k in row["missing"]}) if loads else ["service_model"]


def trials(ir):
    # With the same total distributed load, simple-beam deflection scales as span cubed.
    # This only seeds a trial. Rebuild the actual geometry and screen every span below.
    facts = ir["facts"]
    width = facts["width_mm"]["value"]
    reductions = [r["span_mm"]*(1-sizing(r["result_mm"],r["limit"])["span_factor"])
                  for r in ir["loads"] if r["status"]=="FAIL" and r["algorithm"]=="engineering.shelf_beam"]
    options = {"material":sorted(KINDS)}
    if reductions and not facts.get("interior_supports",{}).get("value"):
        trial = floor(width-max(reductions))
        if trial>=1:
            options["width_mm"] = [trial]
    return options


def metrics(ir,report):
    stock = ir["materials"]
    cost = stock["cost"]
    loads = ir["loads"]
    worst = min((r for r in loads if "margin_mm" in r),key=lambda r:r["margin_mm"],default={})
    study = report["structural_reasoning"]
    fab = ir["fabrication"]
    margins = [row["margin"] for row in ir["criteria"] if row.get("metric") in
               ("min_clear_width_mm","min_clear_height_mm") and row["margin"] is not None]
    return dict(clearance_mm=min(margins,default=None),parts=len(ir["parts"]),features=len(fab["features"]),hardware=len(fab["hardware"]),
                fittings={r["sku"]:r["quantity"] for r in fab["bom"]},
                reserve_N=min(study["reserves_N"].values(),default=None),
                stability_margin_mm=study["stability"].get("margin_mm"),
                rated_interfaces=len(fab["qualification"]),bays=1+ir["facts"].get("interior_supports",{}).get("value",0),
                span_count=len(loads),max_span_mm=max((r["span_mm"] for r in loads),default=None),
                open_fit_count=sum(r.get("metric")=="interface_variation" for r in ir["criteria"]),
                deflection=max((r["result_mm"] for r in loads if "result_mm" in r),default=None),margin_mm=worst.get("margin_mm"),
                critical_target=worst.get("target"),limit_mm=worst.get("limit"),net_yield=(stock["metrics"] or {}).get("net_yield"),
                stock_basis=stock["basis"],cost=None if cost["missing"] else cost["total"],currency=cost["currency"],
                failed=ir["failed"],blocking=sorted({k for k,_ in blocks(report)}),status=report["status"],triggered=report["experience"]["triggered"],
                report_sha256=report["report_sha256"])


def unresolved(report):
    return Counter((r["area"],r["target"],r["metric"],r["status"],fingerprint(item))
                   for r in report["checks"] if r["status"] in ("INCOMPLETE","FAIL")
                   for item in r["missing"] or [None])


def blocks(report):
    return {(r["code"],t) for r in report["risks"] if r["level"]=="BLOCK" for t in r["targets"] or [None]}


def grid(axes,current):
    options = []
    for key,values in axes.items():
        if key=="joint_rules":
            values = [{**current[key],**v} for v in values]
        options.append([None]+[v for v in values if v!=current.get(key)])
    for combo in product(*options):
        patch = {k:v for k,v in zip(axes,combo) if v is not None}
        if patch:
            yield patch


def opening_height(current):
    minimum = current.get("design_constraints",{}).get("min_clear_height_mm")
    if minimum and not current.get("part_sizes"):
        n = current["dividers"]
        required = (n+1)*minimum+(n+current["top"]+current["bottom"])*current["thickness_mm"]
        if current["height_mm"]<required<=10000:
            return required
    return None


def automatic(ir,current,objective):
    """Separate trial families avoid multiplying every dimension by every topology."""
    if objective=="clearance_mm":
        limits = current.get("design_constraints",{})
        axes = {}
        t = current["thickness_mm"]
        height = opening_height(current)
        if height:
            axes["height_mm"] = [height]
        if "min_clear_width_mm" in limits:
            supports = current["interior_supports"]
            if supports:
                axes["interior_supports"] = [0]
            required = (supports+1)*limits["min_clear_width_mm"]+(supports+current["sides"])*t
            if current["width_mm"]<required<=10000:
                axes["width_mm"] = [required]
        if axes:
            yield axes
        return
    if objective=="stability_margin_mm":
        options = current.get("stability",{}).get("contact_options_mm",[])
        if options:
            yield {"floor_contacts_mm":options}
        return
    if objective in ("deflection","balanced","net_yield","cost"):
        candidates = trials(ir)
        height = opening_height(current)
        if height and "height_mm" not in current["design_constraints"].get("locked",[]):
            candidates["height_mm"] = [height]
        yield domain(candidates)
    if current.get("dividers") and objective!="reserve_N":
        axes = {"divider_mount":["FIXED" if current["divider_mount"]=="REMOVABLE" else "REMOVABLE"]}
        if current.get("sides")==2 and current.get("top") and current.get("bottom"):
            axes["interior_supports"] = [1,2]
        yield axes
    # A combined alternative can resolve several overloaded interfaces in one pass.
    strongest = {}
    if objective=="reserve_N":
        for key,demand in sorted(current.get("joint_service",{}).items()):
            joint = ir["connections"][key]
            stock = {k:ir["parts"][k]["material"]["id"] for k in joint["parts"]}
            valid = [(rating["capacity_N"],sku) for sku,rating in demand["ratings"].items()
                     if rating["stock"]==stock and CATALOG[sku]["method"]==joint.get("relation")]
            if valid and max(valid)[1]!=joint.get("sku"):
                strongest[key] = max(valid)[1]
        if len(strongest)>1:
            yield {"joint_rules":[strongest]}
    # Only suggest a different catalog item where matching service evidence exists.
    for key,demand in sorted(current.get("joint_service",{}).items()):
        joint = ir["connections"][key]
        options = [{key:sku} for sku in sorted(demand["ratings"]) if sku!=joint.get("sku") and
                   CATALOG[sku]["method"]==joint.get("relation")]
        if options:
            yield {"joint_rules":options}


def topology_guard(current,patch):
    # Named evidence cannot silently move to a shortened or newly numbered panel.
    bound = {"joint_rules","joint_service","part_sizes","holes","slots","movements","installation"}
    require(not any(current.get(k) for k in bound) and "joint_rules" not in patch,
            "Review targeted features, installation or joint evidence before changing bays")
    require(not any("." in k for k in current.get("finishes",{})) and
            not any(current.get("cutting",{}).get(k) for k in ("grain","materials","lock_rotation")),
            "Review part-specific finish and cutting overrides before changing bays")


def check_spans(ir,model,topology):
    if not topology:
        require(model["parts"].keys()==ir["parts"].keys(),"Part inventory changed")
        require({r["target"] for r in model["loads"]}=={r["target"] for r in ir["loads"]},"Load targets changed")
        return
    levels = {r.get("level",r["target"]) for r in ir["loads"]}
    bays = model["facts"]["interior_supports"]["value"]+1
    actual = Counter((r.get("level",r["target"]),r.get("bay",1)) for r in model["loads"])
    require(actual==Counter(product(levels,range(1,bays+1))),"Missing or duplicate bay load")
    require(all(r["load_N"]==ir["facts"]["load_N"]["value"] and
                r["limit"]==ir["facts"]["deflection_limit_mm"]["value"] for r in model["loads"]),
            "Changed service assumptions")
    require(model["installation"]["status"]=="ROUTE_FOUND","Unverified installation route")


def check_evidence(ir,model,report,review,patch,candidate):
    require(not model["failed"],"Failed engineering check")
    extra = blocks(review)-blocks(report)
    gaps = unresolved(review)-unresolved(report)
    # A wholly unpriced trial keeps its open price gate. Never lose any actual quote.
    if ({"interior_supports","divider_mount","joint_rules"}.intersection(patch) and
            not {"stock","rates","remnants"}.intersection(ir["facts"]) and
            any(k=="missing_prices" for k,_ in blocks(report))):
        candidate["new_unpriced_items"] = sorted(t for k,t in extra if k=="missing_prices")
        extra = {(k,t) for k,t in extra if k!="missing_prices"}
        gaps = {k for k in gaps if k[2]!="estimate"}
    if "interior_supports" in patch and "fit_limits" in ir["blockers"]:
        # New interfaces inherit no verified tolerances. Count these explicitly,
        # without suppressing loss of coverage on an existing joint.
        added = model["connections"].keys()-ir["connections"].keys()
        candidate["new_open_fits"] = sorted(k[1] for k in gaps if k[2]=="interface_variation" and k[1] in added)
        gaps = {k for k in gaps if k[2]!="interface_variation" or k[1] not in added}
    require(not extra,"New blocking risk")
    require(not gaps and set(model["blockers"])<=set(ir["blockers"]),"New evidence gap")
    require(all(j["status"] not in ("PROPOSED","UNRESOLVED") for j in model["connections"].values()),
            "Unresolved connection")
    prior = report["structural_reasoning"]
    now = review["structural_reasoning"]
    old,new = prior["reserves_N"],now["reserves_N"]
    resolved = lambda study:{b["joint"] for path in study["paths"] for b in path["branches"] if "reserve_N" in b}
    require(resolved(prior)<=resolved(now),"Lost calculated joint demand")
    if "stability" in ir["facts"]:
        require(now["stability"]["status"]=="WITHIN_ASSUMPTIONS","Refresh the whole assembly case after physical changes")
        for key,c in prior["stability"].get("load_cases",{}).items():
            edge = c["minimum_edge_distance_mm"]
            require(edge is not None and now["stability"]["load_cases"][key]["minimum_edge_distance_mm"]>=edge,
                    "Reduced support margin")
    require(all(k in new and new[k]>=v for k,v in old.items()),"Lost joint qualification or reduced reserve")
    require(new.keys()==ir["facts"].get("joint_service",{}).get("value",{}).keys(),"Unverified service case")


def state_key(ir):
    return fingerprint({**DEFAULTS,**{k:v["value"] for k,v in ir["facts"].items()}})


def neighbors(axes,defaults,incumbent):
    for block in groups(axes):
        rest = {k:v for k,v in incumbent.items() if k not in block}
        if rest and rest!=incumbent:
            yield rest
        for variation in grid(block,defaults):
            patch = {**rest,**variation}
            if patch!=incumbent:
                yield patch


def findings(report,changes):
    """Keep a reproducible link from a rejected trial to its calculated checks."""
    rows = []
    for index,c in enumerate(report["checks"],1):
        if c["status"]!="FAIL":
            continue
        inputs = engineering_review.CHECK_INPUTS.get(c["metric"],())
        rows.append(dict(id="V%03d"%index,changed_inputs=sorted(set(inputs).intersection(changes)),
                         **{k:c[k] for k in ("area","target","metric","value","operator","limit","unit",
                                           "margin","algorithm","source") if c.get(k) is not None}))
    return rows


def repair_dimensions(values,failures):
    """Trial sizes only. The next calculation must rebuild geometry, stock and all checks."""
    if not failures or "members" in values or values.get("part_sizes"):
        return {}
    failed = {r["metric"] for r in failures}
    t = values["thickness_mm"]
    changes = {}
    if "max_deflection" in failed and t>0:
        # A simply supported rectangular section has I proportional to thickness cubed.
        ratios = [r["value"]/r["limit"] for r in failures if r["metric"]=="max_deflection"
                  and r.get("algorithm")=="engineering.shelf_beam" and r.get("limit",0)>0]
        if ratios:
            changes["thickness_mm"] = ceil(t*sizing(max(ratios),1)["thickness_factor"])
    if "min_clear_height_mm" in failed:
        height = opening_height(values)
        if height:
            changes["height_mm"] = height
    if "min_clear_width_mm" in failed:
        n = values.get("interior_supports",0)
        changes["width_mm"] = ((n+1)*values["design_constraints"]["min_clear_width_mm"]
                               +(n+values["sides"])*t)
    return {k:v for k,v in changes.items() if values[k]<v<=design_facts.LIMITS[k][1]}


def validate_batch(proposals,defaults):
    """Validate exact, possibly coupled alternatives without expanding a Cartesian product."""
    require(type(proposals) is list and 0<len(proposals)<LIMIT,"Supply 1 to 15 candidate designs")
    checked = {}
    for proposal in proposals:
        require(type(proposal) is dict and proposal and proposal.keys()<=VARIABLES,"Invalid design alternative")
        patch = {}
        for field,value in sorted(proposal.items()):
            option = domain({field:[value]})[field][0]
            if field=="joint_rules":
                option = {**defaults[field],**option}
            if option!=defaults.get(field):
                patch[field] = option
        require(patch,"An alternative must change the design")
        checked[fingerprint(patch)] = patch
    return checked


def study(ir,report,rules,revision,objective="deflection",choices=None,weights=None,hints=(),*,
          max_rounds=1,min_gain=0,visited=(),proposals=None):
    """Compare against an immutable, trusted review using the next revision for all trials."""
    batch = proposals is not None
    require(not batch or (not choices and max_rounds==1 and not hints),"Use a separate candidate batch")
    weights = design_scoring.preferences(objective,weights)
    axes = domain({} if choices is None else choices,max_rounds)
    finite(min_gain,"minimum gain",0,10**9)
    threshold = Decimal(str(min_gain))
    convergence = dict(max_rounds=max_rounds,min_gain=min_gain,history=[],evaluations=0,
                       method="BLOCK_SEARCH" if max_rounds>1 else "GRID" if axes else "AUTOMATIC")
    reasoning = report["structural_reasoning"]
    floor_only = objective=="stability_margin_mm"
    if "floor_contacts_mm" in axes:
        require(floor_only,"Select stability_margin_mm for contact alternatives")
    if floor_only:
        require(not set(axes)-{"floor_contacts_mm"},"Compare contact patterns separately")
    required = reasoning["stability"]["missing"] if floor_only else missing(ir)
    result = dict(schema_version=SCHEMA,scope="DESIGN_ONLY",objective=objective,weights=weights,
                  strategy=reasoning["strategy"],
                  baseline_sha256=report["report_sha256"],generated=not axes,candidates=[],
                  next="SUPPLY_INPUTS",missing=required,winner=None)
    def finish(status,**fields):
        convergence.setdefault("stop",status)
        convergence["evaluations"] = len(result["candidates"])
        result.update(status=status,convergence=convergence,**fields)
        return dict(result,study_sha256=fingerprint(result))

    if reasoning["strategy"]=="RESOLVE_CONFLICTS" and not axes and not batch:
        return finish("NEEDS_INPUT",missing=["resolve_failed_engineering_checks"])
    if reasoning["strategy"]=="REVIEW_SLIDING":
        return finish("NEEDS_INPUT",missing=["review_friction_and_horizontal_loads"])
    if reasoning["strategy"]=="COMPLETE_STABILITY_INPUTS":
        return finish("NEEDS_INPUT",missing=reasoning["stability"]["missing"])
    if result["missing"]:
        return finish("NEEDS_INPUT")
    facts = ir["facts"]
    if not floor_only and ("members" in facts or "width_mm" not in facts):
        return finish("UNSUPPORTED",next="REVIEW_MEMBERS")
    require(report["model_sha256"]==fingerprint(ir),"Unbound engineering review")
    pending = [k for c in report["checks"] if c["algorithm"]=="project_constraints.checks" and
               c["status"]=="INCOMPLETE" for k in c["missing"]]
    if pending:
        return finish("NEEDS_INPUT",missing=pending)
    before = result["baseline"] = metrics(ir,report)
    needed = {"clearance_mm":"clearance_requirement","stability_margin_mm":"downward_resultant","cost":"complete_prices","net_yield":"stock_layout","reserve_N":"rated_joint_service"}
    missing_metrics = [needed[k] for k in weights if before[k] is None]
    if missing_metrics:
        return finish("NEEDS_INPUT",missing=missing_metrics,
                      details=ir["materials"]["cost"]["missing"][:16] if "complete_prices" in missing_metrics else [])
    if objective=="balanced":
        require(all(Decimal(str(before[k]))>=0 for k in weights),"Resolve a negative joint reserve before weighted ranking")
        result["scoring"] = dict(baseline_points=50,maximum=100,scope="RELATIVE_TO_BASELINE",
                                 maximize=sorted(set(weights)&design_scoring.MAXIMIZE))
        before["score"] = design_scoring.score(before,before,weights)
    current = {k:v["value"] for k,v in facts.items()}
    defaults = {**DEFAULTS,**current}
    variables = result["variables"] = {}
    patches = {}
    learned = {}
    if not batch and not axes and not floor_only:
        for patch in hints[:3]:
            # Re-evaluate exact method combinations only. Never adopt properties or evidence.
            if not patch or set(patch)-{"material","divider_mount","interior_supports","thickness_mm"}:
                continue
            try:
                allowed = domain({k:[v] for k,v in patch.items()})
            except (TypeError,ValueError):
                continue
            method = {k:v[0] for k,v in allowed.items() if v[0]!=defaults.get(k)}
            if method:
                learned[fingerprint(method)] = method
        patches.update(learned)
    if batch:
        patches = validate_batch(proposals,defaults)
        for patch in patches.values():
            require(("floor_contacts_mm" in patch)==floor_only and (not floor_only or len(patch)==1),
                    "Compare floor contact patterns separately")
            for k,v in patch.items():
                var = variables.setdefault(k,dict(current=defaults.get(k),basis=facts.get(k,{}).get("basis"),options=[]))
                if v not in var["options"]:
                    var["options"].append(v)
        result["generated"] = False
        convergence["method"] = "BATCH"
    result["experience_trials"] = len(learned)
    for group in (() if batch else [axes] if axes else automatic(ir,defaults,objective)):
        for k,values in group.items():
            var = variables.setdefault(k,dict(current=defaults.get(k),basis=facts.get(k,{}).get("basis"),options=[]))
            var["options"].extend(v for v in values if v not in var["options"])
        if max_rounds>1:
            continue
        for patch in grid(group,defaults):
            patches[fingerprint(patch)] = patch
            if len(patches)==LIMIT-1:
                break
        if len(patches)==LIMIT-1:
            break
    if not variables and not patches:
        return finish("NEEDS_CHOICES",next="DEFINE_CHOICES")
    if "interior_supports" in variables or defaults["interior_supports"]:
        result["load_scope"] = "Full specified total load per bay, screened separately. Verify upright load paths, stability and actual self weight."

    baseline_failures = findings(report,{})

    def evaluate(patch,turn):
        candidate = dict(changes=patch,round=turn,origin="REVIEWED_METHOD" if fingerprint(patch) in learned else "SEARCH")
        result["candidates"].append(candidate)
        try:
            locked = set(current.get("design_constraints",{}).get("locked",[])).intersection(patch)
            require(not locked,"Locked field "+", ".join(sorted(locked)))
            topology = "interior_supports" in patch
            if topology:
                topology_guard(current,patch)
            if "divider_mount" in patch:
                require(current.get("dividers") and "pin_fit" not in current,"Check fixed fit or missing shelf levels")
            intent = dict(requested=patch,protected=[])
            future = design_facts.apply_facts(facts,{},patch,{},revision,parts=ir["parts"])
            mark_trial(future,patch)
            require({k:v["value"] for k,v in future.items()}==dict(current,**patch),"Unrequested design change")
            model,review = engineering_review.calculate(future,rules,ir.get("appearance"))
            panel_axes.verify(ir,model,intent)
            require(state_key(model) not in visited,"Repeated optimized design")
            failures = findings(review,patch)
            candidate.update(report_sha256=review["report_sha256"],failed_count=len(failures),
                             diagnosis=review["structural_reasoning"]["strategy"])
            if failures:
                candidate["failed_checks"] = failures[:12]
                candidate["failed_metrics"] = sorted({c["metric"] for c in failures})
                candidate["repair_dimensions"] = repair_dimensions(dict(defaults,**patch),failures)
            violations = [dict(metric=c["metric"],value=c["value"],limit=c["limit"],unit=c["unit"],status=c["status"])
                          for c in review["checks"] if c["status"] in ("FAIL","INCOMPLETE") and
                          c["algorithm"]=="project_constraints.checks"]
            if violations:
                candidate["violations"] = violations
                raise ValueError("Design requirement unmet")
            gaps = missing(model)
            if gaps and not floor_only:
                candidate["missing"] = gaps
                candidate["unresolved_joints"] = sorted(k for k,j in model["connections"].items()
                                                         if j["status"]=="UNRESOLVED")[:12]
                raise ValueError("Missing structural evidence")
            check_spans(ir,model,topology)
            after = candidate["metrics"] = metrics(model,review)
            if topology:
                candidate["added_parts"] = sorted(model["parts"].keys()-ir["parts"].keys())
                candidate["removed_parts"] = sorted(ir["parts"].keys()-model["parts"].keys())
            if "divider_mount" in patch or "joint_rules" in patch:
                candidate["connection_methods"] = dict(Counter(j.get("relation","UNRESOLVED")
                                                               for j in model["connections"].values()))
            require(review["experience"]["pack_sha256"]==report["experience"]["pack_sha256"],"Rule pack changed")
            require(not failures,"Failed engineering check")
            if baseline_failures:
                index = {(c["area"],c["target"],c["metric"]):c for c in review["checks"]}
                verified = []
                for old in baseline_failures:
                    proof = index.get((old["area"],old["target"],old["metric"]))
                    require(proof and proof["status"]=="WITHIN_ASSUMPTIONS",
                            "Lost a failed check during recalculation")
                    verified.append(dict(check=old["id"],target=old["target"],metric=old["metric"],
                                         before=old.get("value"),after=proof.get("value"),unit=proof["unit"],
                                         previous_margin=old.get("margin"),margin=proof["margin"],
                                         limit=proof["limit"],status=proof["status"]))
                candidate["rechecked"] = verified[:12]
            check_evidence(ir,model,report,review,patch,candidate)
            require(before["cost"] is None or after["cost"] is not None and before["currency"]==after["currency"],
                    "Lost price coverage")
            require(all(after[k] is not None for k in weights),"Missing objective")
            require(floor_only or after["margin_mm"]>=before["margin_mm"],"Reduced structural margin")
            if objective=="balanced":
                after["score"] = design_scoring.score(before,after,weights)
            gain = design_scoring.gain(before,after,objective,weights)
            candidate.update(improvement=str(gain),status="IMPROVED" if gain>0 else "NO_GAIN")
            return gain,candidate
        except ValueError as exc:
            candidate.update(status="REJECTED",reason=str(exc))
            return None,candidate

    # Every round is compared to the original report, with a single revision number.
    # This keeps balanced scores comparable and makes the final edit reproducible.
    seen = set()
    winner = None
    gain = Decimal(0)
    for turn in range(1,max_rounds+1):
        batch = patches.values() if max_rounds==1 else neighbors(axes,defaults,winner["changes"] if winner else {})
        ranked = []
        count = 0
        for patch in batch:
            key = fingerprint(patch)
            if key in seen:
                continue
            seen.add(key)
            count += 1
            value,row = evaluate(patch,turn)
            if value is not None:
                ranked.append(((-value,len(patch),key),row))
        log = dict(round=turn,evaluated=count,eligible=len(ranked))
        convergence["history"].append(log)
        if not ranked:
            cycle = any(c.get("reason")=="Repeated optimized design" for c in result["candidates"][-count:]) if count else False
            convergence["stop"] = ("REPEATED_DESIGN" if cycle else "EXHAUSTED" if not count
                                   else "NO_FEASIBLE_CHANGE")
            break
        rank,best = min(ranked,key=lambda x:x[0])
        delta = -rank[0]-gain
        log.update(increment=str(delta),best=best["changes"])
        if delta<=0 or delta<threshold:
            convergence["stop"] = "NO_GAIN" if delta<=0 else "BELOW_MIN_GAIN"
            break
        winner,gain = best,-rank[0]
        log["accepted"] = True
        if max_rounds==1:
            convergence["stop"] = "GRID_COMPLETE" if axes else "TRIALS_COMPLETE"
    else:
        convergence.setdefault("stop","ROUND_LIMIT")
    if objective=="balanced":
        result["baseline_pareto"] = design_scoring.frontier(before,result["candidates"],weights)
    if not winner:
        return finish("NO_IMPROVEMENT",next="STOP")
    return finish("RECOMMENDED",winner=winner,next="CHECK_AUTHORIZED_CHOICES")


def bearing_layout(ir, panels):
    """Invert the equal-bay span from project_structure for unchanged envelope and stock."""
    values = {k:r["value"] for k,r in ir["facts"].items()}
    constraints = values.get("design_constraints", {})
    if (not panels or len(panels) != len(ir["loads"]) or values.get("members")
            or not values.get("dividers") or values.get("sides") != 2 or not values.get("top")
            or not values.get("bottom") or "interior_supports" in constraints.get("locked", [])):
        return None
    try:
        topology_guard(values, {})
    except ValueError:
        return None
    thickness = values["thickness_mm"]
    inside = values["width_mm"] - 2 * thickness
    cap = min(p["max_span_mm"] for p in panels)
    # (inside - n*t)/(n+1) <= cap. Keep the continuous estimate separate from accepted layouts.
    count = max(0, ceil((inside - cap) / (cap + thickness)))
    trial = dict(min_interior_by_bending=count, limiting_span_mm=cap, scope="UNVERIFIED_EQUAL_BAYS")
    if count <= 2:
        bay = (inside - count * thickness) / (count + 1)
        if bay > 0 and bay >= constraints.get("min_clear_width_mm", 0):
            trial.update(bay_mm=bay, upright_start_x_mm=[(i+1)*(thickness+bay) for i in range(count)])
    return trial


def inverse_targets(ir, report):
    """Conditional sizing bounds for a bound panel review. No inferred loads or new hole patterns."""
    from fractions import Fraction
    from .concept_review import beam_bounds

    require(report["model_sha256"] == fingerprint(ir), "Unbound inverse study")
    panels, joints, missing = [], [], set()
    for row in ir.get("loads", []):
        missing.update(row["missing"])
        if (row["algorithm"] != "engineering.shelf_beam" or row["missing"] or
                row["load_basis"] != "TOTAL_WITH_SELF_WEIGHT" or not row.get("result_mm") or not row["limit"]):
            continue
        length, depth, thickness = ir["parts"][row["target"]]["finished_mm"]
        bounds = beam_bounds(length, depth, thickness, row["result_mm"], row["limit"])
        if bounds:
            panels.append(dict(target=row["target"], material=row["material"], span_mm=length,
                               thickness_mm=thickness, depth_mm=depth, load_N=row["load_N"],
                               modulus_MPa=row["modulus_MPa"], deflection_mm=row["result_mm"],
                               supports=row["supports"], **bounds))
    for path in report["structural_reasoning"]["paths"]:
        missing.update(path["missing"])
        for branch in path["branches"]:
            cap = branch.get("capacity_N")
            if not cap or not branch["positions"]:
                continue
            count = ceil(Fraction(str(branch["reaction_N"])) / Fraction(str(cap)))
            # For two bearings at fixed pitch p, peak = R (1/2 + |offset|/p).
            # The admissible centre interval excludes uplift. It says nothing about drill clearances.
            centers = None
            if count <= 2 and branch["distribution"] == "TWO_POINT" and branch["reaction_N"] > 0:
                panel = ir["parts"][path["target"]]
                center = panel["origin_mm"]["y"] + panel["size_mm"]["y"] / 2
                low, high = (v["y_mm"] for v in branch["positions"])
                offset = (high - low) * min(0.5, cap / branch["reaction_N"] - 0.5)
                centers = dict(pitch_mm=high - low, pair_midpoint_y_mm=[center - offset, center + offset],
                               balanced_y_mm=[center - (high - low) / 2, center + (high - low) / 2])
            joints.append(dict(joint=branch["joint"], sku=branch["sku"], min_count_by_force=count,
                               reaction_only=centers,
                               capacity_N=cap, source=branch["rating_source"], reaction_N=branch["reaction_N"],
                               positions=branch["positions"], demand_N=branch["demand_N"], status=branch["status"],
                               distribution=branch["distribution"]))
    return dict(panels=panels, layout=bearing_layout(ir, panels), joints=joints,
                missing=sorted(missing), authority="ESTIMATE_ONLY",
                basis="One variable at fixed total load per bay. Recheck self-weight, joints and layout.")
