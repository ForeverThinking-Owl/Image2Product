"""Revision-bound host tasks. Archived checks supply the verdicts, never the host."""
from collections import Counter
from design_loop import lineage
from library import review_file
from collaborative_review import pending_evidence

from i2p_domain.engineering_review import CHECK_INPUTS as INPUTS


def pick(row,*keys):
    return {k:row[k] for k in keys if k in row}


def fact(row):
    info = pick(row,"basis","unit","source","sources","revision")
    value = row.get("value")
    if isinstance(value,(list,dict)):
        info["entries"] = len(value)
    else:
        info["value"] = value
    return info


def identity(row):
    return row["area"],row["target"],row["metric"]


def trace(store,doc,failed):
    """Walk each verified parent once. An observed transition is not proof of causality."""
    traces = []
    pending = []
    for row in failed:
        item = pick(row,"id","area","target","metric","value","operator","limit","margin","unit","source","action")
        item["inputs"] = [k for k in INPUTS.get(row["metric"],doc["delta"]["parameters"])
                          if k in doc["product_ir"]["facts"]]
        traces.append(item)
        pending.append(item)
    for depth in range(9):
        if not pending:
            break
        for item in pending:
            item.update(first_observed_revision=doc["revision"],changed_at_onset=doc["delta"]["parameters"],
                        affected=doc["delta"]["affected"])
        if doc["revision"]==1 or depth==8:
            for item in pending:
                item["history"] = "INITIAL" if doc["revision"]==1 else "TRUNCATED"
            break
        try:
            prior = store.fetch(doc["parent"])
            if prior["revision"]+1!=doc["revision"]:
                raise ValueError("Broken revision chain")
            rows = review_file(store.folder,prior)[1]["checks"]
            previous = {identity(c):c for c in rows}
        except (OSError,ValueError,TypeError,KeyError):
            for item in pending:
                item["history"] = "UNAVAILABLE"
            break
        remaining = []
        for item in pending:
            old = previous.get(identity(item))
            if old and old["status"]=="FAIL":
                remaining.append(item)
            else:
                item["history"] = "TRANSITION" if old else "NEW_CHECK"
                if old:
                    item["prior"] = dict(revision=prior["revision"],**pick(old,"status","value","limit","margin","unit"))
        pending,doc = remaining,prior
    return traces


def rejected(study):
    groups = {}
    for c in study.get("candidates",[]):
        if c["status"]!="REJECTED":
            continue
        reason = c["reason"]
        entry = groups.setdefault(reason,dict(reason=reason,count=0,
            example=pick(c,"id","parent","method","changes","round","violations","failed_checks","unresolved_joints","missing")))
        entry["count"] += 1
    return list(groups.values())


def assess_trials(study,ir,report,rules,revision):
    """Rebuild a diverse shortlist against exactly the same facts, rule pack and next revision."""
    from decimal import Decimal
    from decision_view import geometry
    from i2p_domain import design_facts, design_optimization as core, engineering_review
    from i2p_domain.design import fingerprint
    from i2p_domain.contracts import require

    require(study["baseline_sha256"]==report["report_sha256"],"Changed report during candidate review")
    winner = study.get("winner")
    available = [r for r in study["candidates"] if r["status"] in ("IMPROVED","NO_GAIN")]
    short = []
    if winner:
        require(winner in available and winner["status"]=="IMPROVED","Unverified decision")
        short.append(winner)
    ranked = sorted(available,key=lambda r:(r.get("pareto") is False,-Decimal(r["improvement"]),len(r["changes"]),r["id"]))
    def signature(row):
        metrics = row["metrics"]
        return tuple(metrics.get(k) for k in ("deflection","max_span_mm","reserve_N","stability_margin_mm",
                                              "parts","features","hardware","net_yield","cost","clearance_mm"))
    # Prefer additional improvements to negative controls, then diversify change families.
    for diverse,positive in ((True,True),(False,True),(True,False),(False,False)):
        for row in ranked:
            if len(short)>=3:
                break
            if positive and row["status"]!="IMPROVED":
                continue
            if any(signature(x)==signature(row) for x in short):
                continue
            if diverse and (row.get("pareto") is False or
                    any(set(row["changes"])==set(x["changes"]) for x in short)):
                continue
            short.append(row)
    evidence = {}
    for row in short:
        patch = row["changes"]
        future = design_facts.apply_facts(ir["facts"],{},patch,{},revision,parts=ir["parts"])
        core.mark_trial(future,patch)
        model,replay = engineering_review.calculate(future,rules,ir.get("appearance"))
        require(replay["report_sha256"]==row["report_sha256"]==row["metrics"]["report_sha256"] and
                replay["experience"]["pack_sha256"]==report["experience"]["pack_sha256"] and
                not any(x["status"]=="FAIL" for x in replay["checks"]),"Shortlist replay did not match the trial")
        evidence[row["id"]] = geometry(model,replay)
    study.pop("study_sha256")
    if evidence:
        study["replay"] = evidence
    inverse = core.inverse_targets(ir,report)
    # Preserve actual checked tuples. Independent min/max ranges can invent a feasible combination.
    inverse["method"] = study["convergence"]["method"]
    inverse["checked_options"] = [
        dict(id=row["id"], changes=row["changes"], report_sha256=row["report_sha256"],
             **pick(row["metrics"], "bays","max_span_mm","deflection","clearance_mm","cost","currency","reserve_N"))
        for row in available]
    study["inverse"] = inverse
    study["study_sha256"] = fingerprint(study)
    return study


def comparison_record(study):
    """Keep a compact comparison for the offline guide. Never reconstruct draft arguments here."""
    from i2p_domain.design import fingerprint
    winner = study["winner"]
    data = pick(study,"baseline_sha256","study_sha256","baseline","weights","objective","strategy",
                "status","next","missing","convergence","generated","replay","load_scope","inverse")
    data["selected"] = winner["id"] if winner else None
    data["candidates"] = []
    for row in study["candidates"]:
        item = pick(row,"id","round","method","parent","changes","reason","status","report_sha256",
                    "improvement","pareto","failed_count","missing","new_unpriced_items","new_open_fits",
                    "unresolved_joints","violations","rechecked","failed_checks","metrics")
        item["from"] = {k:study["variables"][k]["current"] for k in row["changes"]}
        data["candidates"].append(item)
    return dict(data,comparison_sha256=fingerprint(data))


def explain(data):
    rows = data["candidates"]
    replay = data.get("replay",{})
    base = data.get("baseline",{})
    from decision_view import difference, rationale
    selected = data["selected"]
    summary = dict(rationale=rationale(data),selected=selected,objective=data["objective"],weights=data.get("weights",{}),
                   study_sha256=data["study_sha256"],report_sha256=data["baseline_sha256"],
                   evaluated=len(rows),rejected=sum(r["status"]=="REJECTED" for r in rows),
                   stop=data["convergence"]["stop"],missing=data.get("missing",[]),
                   authority="COMPARISON_ONLY",production_release="NONE",shortlist=[])
    if data.get("inverse"):
        inverse = data["inverse"]
        summary["inverse"] = dict(inverse, checked_options=[r for r in inverse["checked_options"] if r["id"] in replay])
    for row in sorted((x for x in rows if x["id"] in replay),key=lambda x:x["id"]!=selected):
        m = row["metrics"]
        delta = {key:(str(difference(key,base[key],m[key])) if key=="cost" else m[key]-base[key])
                 for key in ("deflection","max_span_mm","net_yield","clearance_mm","reserve_N",
                 "stability_margin_mm","features","parts","hardware","cost","open_fit_count")
                 if m.get(key) is not None and base.get(key) is not None}
        summary["shortlist"].append(dict(id=row["id"],changes=row["changes"],delta=delta,
               report_sha256=row["report_sha256"],points=m.get("score",{}).get("points"),gain=row["improvement"],
               critical_target=m.get("critical_target"),remaining=m["blocking"],
               missing=replay[row["id"]]["missing"],rechecked=row.get("rechecked",[])[:4]))
    if selected:
        summary["instruction"] = ("Show the selected trial, its rechecked failures and the strongest alternatives. "
            "Explain changed dimensions, access, load scope, fabrication effort and missing evidence. "
            "Preserve all outstanding objections. Compare explicit permitted choices before any authorized draft.")
    else:
        summary["instruction"] = ("No recommended change. Keep this revision. Explain rejected trials and the stopping reason. "
            "Obtain missing evidence or different permitted choices before another search.")
    return summary


def remember(study):
    # Preserve a bounded explanation of an automatic comparison with its draft.
    # Never authorize a later change from this record or import a private rule pack.
    saved = pick(study,"baseline_sha256","objective","strategy","convergence","missing","status","next")
    saved["comparison"] = comparison_record(study)
    saved["rejections"] = rejected(study)[:15]
    saved["lineage"] = lineage(study)
    if study["winner"]:
        saved["winner"] = pick(study["winner"],"changes","improvement")
    return saved


def verification(report,doc):
    rows = []
    changed = set(doc["delta"]["parameters"])
    for i,row in enumerate(report["checks"],1):
        status,metric = row["status"],row["metric"]
        method = ("CORRECT_AND_RETEST" if status=="FAIL" else "SOURCE_EVIDENCE" if status=="INCOMPLETE"
                  else "MANUAL_REVIEW" if status=="REVIEW" else "RECALCULATE_ON_CHANGE")
        inputs = INPUTS.get(metric,())
        action = row.get("action")
        if not action and metric in ("distributed_joint_force","per_position_force_N"):
            action = "Recheck reactions, fastener positions and the declared stock pair against sourced ratings."
        if not action and metric in ("tipping","sliding"):
            action = "Verify the operating mass, contact polygon, surface and applied loads for this case."
        rows.append(dict(row,id="V%03d"%i,method=method,action=action,changed_inputs=sorted(changed.intersection(inputs))))
    return rows


def tasks(ir,response,report,study,failures,gaps,pending):
    steps = []
    def add(key,status,actor,instruction,**data):
        steps.append(dict(id=key,status=status,actor=actor,instruction=instruction,
                          after=[steps[-1]["id"]] if steps else [],**data))

    if not response["ok"] or response.get("notice"):
        add("RECONCILE","READY","HOST","Read the current revision and reconcile the request before another edit.",
            reason=response.get("error") or response.get("notice"))
    elif response.get("next") in ("RETRY","RESUME","CHECK_DELIVERY"):
        add("CHECK_DELIVERY","READY","HOST",response.get("guide",{}).get("instruction","Inspect delivery status before continuing."))
    needed = ir["required"]
    add("DEFINE","NEEDS_INPUT" if needed else "DONE","HOST","Resolve the missing design inputs from sourced facts.",missing=needed)
    add("CALCULATE","BLOCKED" if needed else "DONE","CORE","Rebuild geometry, load paths and the applicable checks.")
    add("VERIFY","BLOCKED" if needed else "FAILED" if failures else "DONE","HOST",
        "Compare each result to its sourced limit. Keep missing evidence open.",failed=len(failures))
    reviewed = response.get("state") in ("REVIEWED","EXPORTED")
    strategy = report.get("structural_reasoning",{}).get("strategy")
    if response.get("next")=="CORRECT_FEATURES":
        add("CORRECT_FEATURES","READY","HOST","Resolve conflicting features before considering changes to the envelope.")
    elif not needed and study.get("applied"):
        add("RECHECK","READY","HOST","Review the recalculated draft against the original requirements and open evidence.")
    elif not needed and study.get("winner"):
        add("CHECK_AUTHORIZATION","READY","HOST","Compare tradeoffs. Draft only with authorized alternatives and recheck the new report.",
            changes=study["winner"]["changes"],strategy=study["strategy"])
    elif not needed and study.get("missing"):
        add("SOURCE_INPUTS","NEEDS_INPUT","HOST","Find sourced data for the active check. Ask only for unresolved evidence.",
            missing=study["missing"],strategy=strategy)
    elif not needed and study.get("status") in ("NEEDS_CHOICES","UNSUPPORTED"):
        add("DEFINE_SCOPE","READY","HOST","Inspect the scope and authorized alternatives for this objective.",strategy=strategy)
    elif not needed and failures:
        if not study and strategy and not reviewed:
            add("COMPARE","READY","HOST","Run the read-only diagnosis against this revision.",strategy=strategy,
                call=dict(tool="i2p_project_continue",arguments=dict(response.get("guide",{}).get("resume",{}),
                          project_id=response["project_id"],expected_revision=response["revision"],reply="optimize")))
        else:
            add("REVISE_STRATEGY","READY","HOST","Trace failed checks. Keep the design and seek different permitted changes or engineering evidence.",
                strategy=strategy)
    if pending:
        add("VERIFY_LOAD_PATHS","NEEDS_INPUT","HOST",pending[0]["action"],
            missing=sorted({key for item in pending for key in item["missing"]}),
            targets=[item["target"] for item in pending])
    if gaps:
        # Evidence work in different areas has a common prerequisite and may proceed independently.
        depends = steps[-1]["id"]
        for area in ("geometry","structure","material","assembly","manufacturing","cost","inspection","evidence"):
            checks = [r for r in gaps if r["area"]==area]
            if not checks:
                continue
            missing = list(dict.fromkeys(k for r in checks for k in r["missing"] if isinstance(k,str)))
            add("VERIFY_"+area.upper(),"BLOCKED" if needed else "NEEDS_INPUT" if missing else "REVIEW",
                "ENGINEER" if area=="inspection" else "HOST",
                checks[0]["action"] or "Review "+area+" assumptions and obtain applicable evidence.",
                checks=[r["id"] for r in checks[:8]],missing=missing[:12],count=len(checks))
            steps[-1]["after"] = [depends]
    add("DESIGN_REVIEW","DONE" if reviewed else "BLOCKED" if failures or needed else "REVIEW","USER",
        "Review this exact draft and disclose outstanding assumptions. Approval requires explicit user intent.")
    if gaps or pending:
        steps[-1]["after"] = [s["id"] for s in steps if s["id"].startswith("VERIFY_")]
    add("DELIVERY","DONE" if response.get("state")=="EXPORTED" else "ON_REQUEST" if reviewed else "BLOCKED","USER",
        "Deliver only requested outputs. Design review does not authorize production.")
    return steps


def decide(store,pin,doc,report,response,detail):
    ir = doc["product_ir"]
    facts = ir["facts"]
    study = response.get("optimization",doc.get("automatic_study",{}))
    receipt = doc.get("optimization",{})
    checks = verification(report,doc)
    failed = [r for r in checks if r["status"]=="FAIL"]
    gaps = [r for r in checks if r["status"] in ("INCOMPLETE","REVIEW")]
    pending = list(pending_evidence(report))
    active = dict(applied=True) if receipt and not study else study
    steps = tasks(ir,response,report,active,failed,gaps,pending)
    from design_target import comparison
    target = comparison(doc)
    if target["blockers"] and not ir["required"] and not failed and response["ok"] and not response.get("notice"):
        steps.insert(0,dict(id="RECONCILE_TARGET",status="READY",actor="HOST",after=[],
                            blockers=target["blockers"],
                            instruction="Resolve blocked goals and required feature IDs in plugin.target. Keep unsupported designs in draft and explain the modeling limit."))
    review = response.get("collaborative_review",{})
    findings = review.get("plugin",{}).get("open_findings",[])
    blocked = review.get("next_action") in ("CHECK_HOST_HISTORY","CHECK_RECORDS")
    if not failed and (blocked or review.get("next_action") in ("REVISE_DESIGN","DISCUSS_FINDINGS")):
        steps.insert(0,dict(id=review["next_action"],status="READY",actor="HOST",after=[],
                            findings=findings, instruction=review.get("agent_step",{}).get(
                                "instruction","Verify the bound records before continuing.")))
    needs_scheme = (target.get("acceptance") and doc["state"]=="DRAFT"
                    and review.get("plugin",{}).get("target",{}).get("scheme_review")!="RECORDED")
    if needs_scheme and not (failed or findings or blocked or target["blockers"]) and response["ok"]:
        steps.insert(0,dict(id="REVIEW_NEW_DESIGN",status="READY",actor="HOST",after=[],
                            instruction="Review actual use, adaptations and risks. Check plugin.target.feature_links and supply feature_notes for each required feature in the scheme review."))
    if target["blockers"] or target["draft_only"] or findings or blocked or needs_scheme:
        for step in steps:
            if step["id"] in ("DESIGN_REVIEW","DELIVERY"):
                step.update(status="BLOCKED",reason=target["blockers"] or findings or ([review["next_action"]] if blocked else ["REVIEW_NEW_DESIGN"] if needs_scheme else ["DRAFT_ONLY"]))
    focus = next((s for s in steps if s["status"] in ("READY","NEEDS_INPUT","REVIEW")),steps[-1])
    causes = trace(store,doc,failed)
    discarded = study.get("rejections") or rejected(study)
    result = dict(revision=doc["revision"],revision_sha256=pin,report_sha256=report["report_sha256"],
                  scope="DESIGN_ONLY",constraints=facts.get("design_constraints",{}).get("value",{}),
                  next_task=focus,checks=dict(Counter(r["status"] for r in checks)),
                  failure_trace=causes if detail else causes[:3],rejections=discarded if detail else discarded[:4],
                  detail_reply="design plan")
    if active.get("applied"):
        result["study_origin"] = "APPLIED"
    elif study:
        result["study_origin"] = "COMPARISON" if response.get("optimization") else "ARCHIVED_COMPARISON"
    if "convergence" in study or "convergence" in receipt:
        result["convergence"] = study.get("convergence",receipt.get("convergence"))
    if detail:
        result["lineage"] = lineage(study) if "candidates" in study else (study or receipt).get("lineage",[])
    if not response["ok"]:
        result["rejected_request"] = pick(response,"error","next","intent")
    if detail:
        requirements = {k:fact(v) for k,v in facts.items()}
        result.update(requirements=requirements,missing=ir["required"],tasks=steps,
                      areas=report["areas"],verification=checks,pending_evidence=pending,blockers=report["blockers"],
                      trace_scope="Last eight verified parents. Changed inputs are leads, not proof of causality.")
    return result
