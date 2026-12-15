"""Revision-bound host tasks. Archived checks supply the verdicts, never the host."""
from collections import Counter
from library import review_file

SPAN = ("width_mm","depth_mm","thickness_mm","material","interior_supports","part_sizes","load_N","payload_N")
JOINT = ("joint_service","joint_rules","divider_mount","pin_fit")
INPUTS = {
    "max_deflection":SPAN+("deflection_limit_mm",),
    "min_clear_width_mm":("design_constraints","width_mm","thickness_mm","interior_supports","part_sizes"),
    "min_clear_height_mm":("design_constraints","height_mm","thickness_mm","dividers","top","bottom","part_sizes"),
    "budget":("design_constraints","rates","stock","remnants","cutting","material","joint_rules"),
    "distributed_joint_force":SPAN+JOINT,"per_position_force_N":JOINT,"diametral_clearance":JOINT,
    "tipping":("stability","floor_contacts_mm"),"sliding":("stability","floor_contacts_mm")
}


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
            example=pick(c,"changes","round","violations","failed_checks","unresolved_joints")))
        entry["count"] += 1
    return list(groups.values())


def remember(study):
    # Preserve a bounded explanation of an automatic comparison with its draft.
    # Never authorize a later change from this record or import a private rule pack.
    saved = pick(study,"baseline_sha256","objective","strategy","convergence","missing","status","next")
    saved["rejections"] = rejected(study)[:15]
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


def pending_evidence(report):
    """Plan the work that could not produce a numerical verdict. Keep it outside check counts."""
    reasoning = report.get("structural_reasoning",{})
    for path in reasoning.get("paths",[]):
        if path["missing"]:
            yield dict(target=path["target"],missing=path["missing"],load_N=path["load_N"],
                       joints=[pick(b,"joint","sku","reaction_N","peak_N","status") for b in path["branches"]],
                       action="Confirm the total bay load, bearing path and position stiffness. Match ratings to the actual joints and stock.",
                       acceptance="Recalculate with qualified supports. Resolve missing path evidence and check each demand against its rating.")
    floor = reasoning.get("stability",{})
    if floor.get("missing") and "geometry" not in floor["missing"]:
        yield dict(target="assembly",missing=floor["missing"],
                   action="Source the body case, contacts and applicable floor loads separately from bay loads.",
                   acceptance="Check each declared case against its required tipping margin and sliding capacity.")


def tasks(ir,response,report,study,failures,gaps,pending):
    steps = []
    def add(key,status,actor,instruction,**data):
        steps.append(dict(id=key,status=status,actor=actor,instruction=instruction,
                          after=[steps[-1]["id"]] if steps else [],**data))

    if not response["ok"] or response.get("notice"):
        add("RECONCILE","READY","HOST","Read the current revision and reconcile the request before another edit.",
            reason=response.get("error") or response.get("notice"))
    elif response.get("next") in ("RETRY","RESUME","CHECK_DELIVERY","LEGACY"):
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
        result["convergence"] = (study or receipt)["convergence"]
    if not response["ok"]:
        result["rejected_request"] = pick(response,"error","next","intent")
    if detail:
        requirements = {k:fact(v) for k,v in facts.items()}
        result.update(requirements=requirements,missing=ir["required"],tasks=steps,
                      areas=report["areas"],verification=checks,pending_evidence=pending,blockers=report["blockers"],
                      trace_scope="Last eight verified parents. Changed inputs are leads, not proof of causality.")
    return result
