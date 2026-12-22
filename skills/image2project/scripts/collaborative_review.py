"""Desktop coordination over immutable design evidence. No calculation or approval authority."""
from library import calculation_identity
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import os
import re

from library import atomic, read, encode
import design_target
from workspace_input import CollaborativeReview as words

STAGES = ("concept", "scheme", "detail", "process", "delivery", "inspection")
OUTCOMES = ("DISCUSS", "REVISE", "NO_CONCERN")
SCHEMA = "i2p-collaborative-review/1.0"
AREA_STAGE = dict(geometry="concept", material="scheme", structure="detail", assembly="detail",
                  manufacturing="process", cost="process", inspection="process")
EVIDENCE_STAGE = dict(required_inputs="concept", material_confirmation="scheme",
                      stock_specification="scheme", process_capability="process",
                      workshop_validation="process",fixture_restraint="process",physical_inspection="inspection")
MAX_REVIEWS = 64


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def validate_assessment(item, pin, checks):
    fields = {"revision_sha256", "base_review_sha256", "outcome", "requirements", "usability", "risks", "check_ids"}
    require(type(item) is dict and set(item)-{"recheck","feature_notes"} == fields, "Invalid host assessment fields")
    if "feature_notes" in item:
        require(design_target.valid_notes(item["feature_notes"]), "Supply one short note per required feature ID")
    if "recheck" in item:
        record = item["recheck"]
        require(type(record) is dict and set(record)=={"finding_sha256","owner","basis"} and
                isinstance(record["finding_sha256"],str) and re.fullmatch("[a-f0-9]{64}",record["finding_sha256"]) and
                all(type(record[k]) is str and record[k].isprintable() and record[k].strip() and len(record[k])<=480
                    for k in ("owner","basis")), "Identify one earlier finding, its reviewer and evidence")
    require(item["revision_sha256"] == pin, "Stale assessment. Read this revision first.")
    require(item["outcome"] in OUTCOMES, "Unsupported assessment outcome")
    for name in ("requirements", "usability", "risks"):
        value = item[name]
        require(isinstance(value, str) and value.strip() and len(value) <= 480 and value.isprintable(),
                "Supply a short single-line assessment for " + name)
    ids = item["check_ids"]
    require(type(ids) is list and len(ids) <= 32 and all(isinstance(k, str) and k in checks for k in ids)
            and len(set(ids)) == len(ids), "Use unique check IDs from this revision")


def validate_followup(items, stage, assessment, checks):
    """An explicit evidence-backed reply can settle one discussion, never a revision request."""
    if "recheck" not in assessment:
        return
    digest = assessment["recheck"]["finding_sha256"]
    row = next((r for r in items if r["sha256"]==digest),None)
    require(row and row["stage"]==stage and row["assessment"]["outcome"]=="DISCUSS" and
            not any(r["assessment"].get("recheck",{}).get("finding_sha256")==digest and
                    r["assessment"]["outcome"]=="NO_CONCERN" for r in items),
            "Reference an open discussion in the same stage and revision")
    ids = assessment["check_ids"]
    require(ids and row["assessment"]["check_ids"] and set(ids)==set(row["assessment"]["check_ids"]),
            "Recheck the original set of cited checks")
    if assessment["outcome"]=="NO_CONCERN":
        require(all(checks[k]["status"]=="WITHIN_ASSUMPTIONS" and not checks[k].get("missing") for k in ids),
                "Do not close failed or incomplete checks")
    else:
        require(assessment["outcome"]=="REVISE","Escalate to revision or submit a supported recheck")


def open_entries(items):
    closed = {v["recheck"]["finding_sha256"] for r in items for v in [r["assessment"]]
              if "recheck" in v and v["outcome"]=="NO_CONCERN"}
    return [r for r in items if r["assessment"]["outcome"]!="NO_CONCERN" and r["sha256"] not in closed]


def read_history(path, pin, checks):
    if not os.path.lexists(path):
        return []
    items = json.loads(read(path, limit=1024*1024))
    require(type(items) is list and 0 < len(items) <= MAX_REVIEWS, "Invalid host review journal")
    previous, seen = None, set()
    for row in items:
        require(set(row) == {"request_id", "stage", "assessment", "created", "sha256"} and
                row["stage"] in STAGES and row["request_id"] not in seen, "Invalid review entry")
        payload = {k:v for k,v in row.items() if k != "sha256"}
        require(hashlib.sha256(encode(payload)).hexdigest() == row["sha256"], "Invalid review digest")
        validate_assessment(row["assessment"], pin, checks)
        validate_followup(items[:len(seen)], row["stage"], row["assessment"], checks)
        require(row["assessment"]["base_review_sha256"] == previous, "Invalid review chain")
        previous = row["sha256"]
        seen.add(row["request_id"])
    return items


def history(folder, pin, report, stage=None, submission=None):
    """Read or append under the desktop project lock. Nothing is carried across revisions."""
    path = folder/("host-review-" + pin + ".json")
    checks = {"V%03d" % i:c for i,c in enumerate(report["checks"],1)}
    try:
        items = read_history(path, pin, checks)
    except (ValueError, TypeError, KeyError, AttributeError, OSError, RecursionError):
        require(submission is None, "Host review history unavailable. Restore it before writing.")
        return dict(available=False, entries=[])
    base = items[-1]["sha256"] if items else None
    receipt = None
    if submission is not None:
        request_id, assessment = submission
        validate_assessment(assessment, pin, checks)
        previous = next((x for x in items if x["request_id"] == request_id), None)
        if previous:
            require(previous["stage"] == stage and previous["assessment"] == assessment,
                    "Review request ID already used with different content")
            receipt = dict(sha256=previous["sha256"], replayed=True)
        else:
            require(assessment["base_review_sha256"] == base, "Stale host review. Refresh the assessment first.")
            validate_followup(items,stage,assessment,checks)
            require(len(items) < MAX_REVIEWS, "Host review journal is full for this revision")
            row = dict(stage=stage, request_id=request_id, assessment=assessment,
                       created=datetime.now(timezone.utc).isoformat(timespec="seconds"))
            base = row["sha256"] = hashlib.sha256(encode(row)).hexdigest()
            items.append(row)
            data = encode(items)
            require(len(data)<=1024*1024, "Host review journal exceeds the read limit")
            atomic(path, data)
            receipt = dict(sha256=base, replayed=False)
    result = dict(available=True, entries=items, base_review_sha256=base)
    if receipt:
        result["receipt"] = receipt
    return result


STAGE_READS = {
    words.CONCEPT:"concept", words.SCHEME:"scheme", words.CHECK_SCHEME:"scheme", "review scheme":"scheme",
    words.VERIFY_STRUCTURE:"detail", words.REVIEW_STRUCTURE:"detail", words.CHECK_STRUCTURE:"detail", words.CORRECT:"detail",
    "review structure":"detail", words.PROCESS:"process", words.SHOW_DELIVERY:"delivery", words.CHECK_DELIVERY:"delivery",
    "review delivery":"delivery", words.INSPECTION:"inspection",
}


def request_args(operation, request):
    """Stage reads and annotations never enter the design edit, inspection or export paths."""
    reply = request.get("reply")
    if operation == "project_continue" and isinstance(reply, str):
        stage = STAGE_READS.get(reply.strip().lower().rstrip("。.!！?？"))
        if stage:
            require(set(request) <= {"project_id", "selection", "expected_revision", "request_id", "reply"},
                    "Read a stage separately from edits and approvals")
            return {k:v for k,v in request.items() if k not in ("request_id", "reply")}, stage, None
    if "review_stage" not in request and "host_review" not in request:
        return request, None, None
    stage = request.get("review_stage")
    write = "host_review" in request
    allowed = {"project_id", "selection", "expected_revision", "review_stage"}
    if write:
        allowed.update(("host_review", "request_id"))
    require(operation == "project_continue" and stage in STAGES and set(request) <= allowed,
            "Use a separate stage review with a project ID")
    submission = None
    if write:
        key = request.get("request_id")
        require(type(request.get("expected_revision")) is int and isinstance(key, str)
                and re.fullmatch(r"[a-zA-Z0-9._-]{1,96}", key), "Host review requires expected_revision and request_id")
        submission = key, request["host_review"]
    return {k:v for k,v in request.items() if k in ("project_id", "selection", "expected_revision")}, stage, submission


def pending_evidence(report):
    """Plan the work that could not produce a numerical verdict. Keep it outside check counts."""
    reasoning = report.get("structural_reasoning",{})
    for path in reasoning.get("paths",[]):
        if path["missing"]:
            yield dict(target=path["target"],missing=path["missing"],load_N=path["load_N"],
                       joints=[{k:b[k] for k in ("joint","sku","reaction_N","peak_N","status") if k in b} for b in path["branches"]],
                       action="Confirm the total bay load, bearing path and position stiffness. Match ratings to the actual joints and stock.",
                       acceptance="Recalculate with qualified supports. Resolve missing path evidence and check each demand against its rating.")
    floor = reasoning.get("stability",{})
    if floor.get("missing") and "geometry" not in floor["missing"]:
        yield dict(target="assembly",missing=floor["missing"],
                   action="Source the body case, contacts and applicable floor loads separately from bay loads.",
                   acceptance="Check each declared case against its required tipping margin and sliding capacity.")


def stage_of(row):
    if row["area"] == "evidence":
        return EVIDENCE_STAGE.get(row["metric"], "detail")
    if row["metric"] == "budget":
        return "scheme"
    return AREA_STAGE.get(row["area"], "detail")


def coverage(ir, delivery):
    """Only compare stored identifiers. Geometry and tolerances belong to the local engine."""
    parts = set(ir["parts"])
    connections = ir.get("connections", {})
    invalid = [key for key,row in connections.items()
               if not row.get("parts") or not set(row["parts"]) <= parts]
    drawings = set(ir.get("drawings", {}).get("parts", {}))
    routes = {op["id"] for op in ir.get("operations", [])}
    unresolved = [pid for pid,p in ir["parts"].items() if not set(p.get("operations", [])) <= routes]
    proposed = {name:f["basis"] for name,f in ir["facts"].items()
                if f["basis"] in ("HOST_PROPOSAL", "EXPERIENCE")}
    reported = {name:f["basis"] for name,f in ir["facts"].items()
                if name not in proposed}
    return dict(required=ir["required"], reported=reported, proposed=proposed, parts=len(parts), connections=len(connections),
                dangling_connections=invalid, dangling_operations=unresolved,
                drawing_mismatch=sorted(drawings ^ parts), delivery=delivery)


def overridden_suggestions(doc):
    """Compare this turn's scalar suggestions with the committed reported facts."""
    facts = doc["product_ir"]["facts"]
    conflicts = []
    for name,value in (doc.get("turn",{}).get("observations") or {}).items():
        record = facts.get(name,{})
        if (record.get("basis") == "HOST_REPORTED" and record.get("value") != value
                and isinstance(value,(int,float,str,bool)) and isinstance(record["value"],(int,float,str,bool))):
            conflicts.append(dict(field=name,suggested=value,applied=record["value"],basis=record["basis"]))
    return conflicts


def summary(doc, pin, report, journal, delivery):
    rows = report["checks"]
    facts = coverage(doc["product_ir"], delivery)
    facts["target"] = design_target.comparison(doc)
    if facts["target"].get("acceptance"):
        target = facts["target"]
        for link in target["feature_links"]:
            change = doc.get("feature_changes",{}).get(link["feature_id"])
            if change:
                link["changes"] = dict(change)
        archived = doc.get("reference_review")
        review = archived or design_target.scheme_review(journal["entries"],target)
        if review and design_target.covers_features(target,review["assessment"]):
            target["scheme_review"] = "ARCHIVED" if archived else "RECORDED"
            for link in target["feature_links"]:
                link["host_note"] = review["assessment"]["feature_notes"][link["feature_id"]]
        else:
            target["scheme_review"] = "PENDING"
    facts["origins"] = dict(Counter(r["basis"] for r in
                                    (doc["field_origins"]).values()))
    facts["overridden_suggestions"] = overridden_suggestions(doc)
    facts["correction_scope"] = doc.get("desktop_correction_scope")
    facts["proposal_mode"] = "host"
    gaps = [dict(target=x["target"], missing=x["missing"]) for x in pending_evidence(report)]
    current = "concept" if facts["required"] else "delivery" if doc["state"] == "REVIEWED" else "scheme"
    latest = {r["stage"]:r for r in journal["entries"]}
    # An additional favorable opinion cannot clear an earlier finding on this revision.
    concerns = open_entries(journal["entries"])
    facts["open_findings"] = [dict(stage=r["stage"],outcome=r["assessment"]["outcome"],
                                   request_id=r["request_id"],finding_sha256=r["sha256"],
                                   check_ids=r["assessment"]["check_ids"]) for r in concerns]
    checks = []
    for number,row in enumerate(rows, 1):
        checks.append(dict(id="V%03d" % number, stage=stage_of(row), area=row["area"],
                           target=row["target"], metric=row["metric"], status=row["status"],
                           missing=row.get("missing") or []))
    return dict(schema_version=SCHEMA, revision_sha256=pin, revision=doc["revision"],
                report_sha256=doc["review_sha256"], core_identity=calculation_identity(doc),
                default_stage=current, plugin=facts, host_available=journal["available"],
                assessments={k:dict(**v["assessment"],created=v["created"]) for k,v in latest.items()},
                checks=checks, pending_evidence=gaps,
                stages={s:stage_summary(s, checks, facts, latest, journal["available"], gaps) for s in STAGES},
                production_release="NONE", machine_execution="DISABLED")


def stage_summary(stage, checks, plugin, latest, available, gaps):
    # A numerical failure is displayed even in an earlier stage. Missing evidence has a due stage.
    now = STAGES.index(stage)
    active = [c for c in checks if c["status"] == "FAIL" or STAGES.index(c["stage"]) <= now]
    pending = ("INCOMPLETE", "REVIEW")
    later = sum(c["status"] in pending for c in checks) - sum(c["status"] in pending for c in active)
    outcome = latest[stage]["assessment"]["outcome"] if stage in latest else None
    if stage=="scheme" and outcome=="NO_CONCERN" and plugin["target"].get("scheme_review")=="PENDING":
        outcome = None
    issues = []
    if plugin["dangling_connections"] or plugin["dangling_operations"]:
        issues.append("BROKEN_REFERENCES")
    if now >= STAGES.index("delivery"):
        if plugin["drawing_mismatch"]:
            issues.append("DRAWING_COVERAGE")
        if plugin["delivery"] != "VERIFIED":
            issues.append("DELIVERY_" + plugin["delivery"])
    if plugin["delivery"] == "DAMAGED" and "DELIVERY_DAMAGED" not in issues:
        issues.append("DELIVERY_DAMAGED")
    if any(c["status"] == "FAIL" for c in active):
        action = "CORRECT_AND_RETEST"
    elif issues and issues != ["DELIVERY_PENDING"]:
        action = "CHECK_RECORDS"
    elif plugin["required"]:
        action = "COMPLETE_BRIEF"
    elif plugin["target"]["blockers"]:
        action = "RECONCILE_TARGET"
    elif not available:
        action = "CHECK_HOST_HISTORY"
    elif plugin["open_findings"]:
        action = ("REVISE_DESIGN" if any(r["outcome"] == "REVISE" for r in plugin["open_findings"])
                  else "DISCUSS_FINDINGS")
    elif not outcome:
        action = "HOST_REVIEW"
    elif (gaps and now >= STAGES.index("detail")) or any(c["status"] == "INCOMPLETE" for c in active):
        action = "SOURCE_EVIDENCE"
    elif any(c["status"] == "REVIEW" for c in active) or plugin["proposed"] or plugin["reported"] or plugin["target"]["draft_only"]:
        action = "CONFIRM_ASSUMPTIONS"
    elif issues:
        action = "CHECK_RECORDS"
    else:
        action = "USER_REVIEW"
    open_here = [r["request_id"] for r in plugin["open_findings"] if r["stage"]==stage]
    return dict(next_action=action, unresolved=open_here, host=outcome or ("PENDING" if available else "UNAVAILABLE"),
                issues=issues, counts=dict(Counter(c["status"] for c in active)), deferred=later)

def needs(view, stage):
    """Consolidate repeated check and evidence references without discarding their provenance."""
    groups = {}
    unscored = [dict(item, stage="detail", status="INCOMPLETE") for item in view["pending_evidence"]]
    for row in view["checks"] + unscored:
        if row["status"] == "FAIL" or STAGES.index(row["stage"]) <= STAGES.index(stage):
            for key in row["missing"]:
                if not isinstance(key, str):
                    continue
                item = groups.setdefault(key, dict(input=key, check_ids=[], targets=[]))
                if "id" in row:
                    item["check_ids"].append(row["id"])
                if row["target"] not in item["targets"]:
                    item["targets"].append(row["target"])
    return list(groups.values())


def attach_records(view, rows, damaged=False, mismatch=False):
    """One latest event per case, never summed into design checks or host opinions."""
    latest = {}
    if not damaged:
        for row in rows:
            if row.get("current", True):
                key = row.get("case_id", row.get("case"))
                if key not in latest or row["event"] > latest[key]["event"]:
                    latest[key] = row
    counts = Counter((r["mode"],r["status"]) for r in latest.values())
    view["plugin"]["specimens"] = [dict(mode=m,status=s,count=n) for (m,s),n in sorted(counts.items())]
    for stage, focus in view["stages"].items():
        if mismatch:
            focus["issues"].append("AUDIT_MISMATCH")
        if damaged:
            focus["issues"].append("DAMAGED_SPECIMENS")
        elif any(status == "FAIL" for _,status in counts):
            focus["issues"].append("FAILED_SPECIMENS")
        elif latest and stage == "inspection":
            focus["issues"].append("CHECK_SPECIMENS")
        if focus["next_action"] == "CORRECT_AND_RETEST":
            continue
        if damaged or mismatch:
            focus["next_action"] = "CHECK_RECORDS"
        elif ("FAILED_SPECIMENS" in focus["issues"] or "CHECK_SPECIMENS" in focus["issues"]):
            focus["next_action"] = "REVIEW_SPECIMENS"


def agent_step(doc, report, view, stage, missing, detail):
    """Bound the next host turn to the actual revision. Only propose read-only calls."""
    focus = view["stages"][stage]
    ir = doc["product_ir"]
    facts = ir["facts"]
    resume = dict(project_id=doc["project_id"], expected_revision=doc["revision"])
    if doc.get("selection"):
        resume["selection"] = doc["selection"]
    # Use the same ordinal IDs as the immutable report and the review journal.
    failures = [dict(id=row["id"], **{k:check[k] for k in
                ("target","metric","value","unit","operator","limit","margin") if check.get(k) is not None})
                for row,check in zip(view["checks"],report["checks"]) if row["status"] == "FAIL"]
    step = dict(action=focus["next_action"])
    if failures:
        step.update(failures=failures[:4], failure_count=len(failures))
        if ir.get("quality"):
            from calculation_view import trace
            step["locate"] = dict(resume,reply="production guide calculation "+failures[0]["id"])
            step["traces"] = []
            for failed in failures[:4]:
                row = report["checks"][int(failed["id"][1:])-1]
                basis = trace(ir,row,report["structural_reasoning"])
                if basis:
                    step["traces"].append(dict(id=failed["id"],target=row["target"],metric=row["metric"],
                                               report_sha256=report["report_sha256"],**basis))
    if focus["next_action"] in ("CHECK_RECORDS","CHECK_HOST_HISTORY"):
        step.update(instruction="Inspect the reported records before relying on this revision.")
    elif failures:
        step.update(instruction="Explain the failed comparison. Preserve fixed inputs. Ask before broadening the scope.")
        if doc.get("desktop_correction_scope"):
            step["instruction"] = "Check the bounded comparison once. Recalculate an authorized draft only if it improves the failed checks. Report an exhausted range."
            step["compare_once"] = dict(resume, optimization={"mode":"compare"})
    elif focus["next_action"]=="RECONCILE_TARGET":
        step.update(blockers=view["plugin"]["target"]["blockers"],
                    instruction="Check failed goal and feature IDs in plugin.target. Correct missing parts or counts. Report unsupported shapes and retain the draft. Never silently relax requirements.")
    elif ir["required"]:
        step.update(fields=ir["required"], instruction="Propose reversible layout choices in observations. Ask only for unresolved constraints.")
    elif focus["next_action"] in ("REVISE_DESIGN","DISCUSS_FINDINGS"):
        step.update(instruction="Address the recorded concern before progressing to another stage.")
    elif focus["host"] == "PENDING":
        step.update(instruction="Assess fit, usability and risks against the actual model. Cite relevant check IDs in an advisory host_review.")
        if not detail:
            step["read"] = dict(resume, review_stage=stage)
    elif missing:
        step["instruction"] = "Use available sourced evidence first. Ask one focused question for the unresolved input."
    else:
        step["instruction"] = "Present assumptions and unresolved checks. Obtain explicit user approval before export."
    if not failures and not ir["required"] and stage in ("concept","scheme","detail"):
        fields = ("width_mm","depth_mm","height_mm","thickness_mm","dividers","material","divider_mount")
        step["proposal"] = {k:facts[k]["value"] for k in fields if k in view["plugin"]["proposed"]}
        if (stage == "scheme" and focus["host"] == "NO_CONCERN" and not focus["issues"] and not view["plugin"]["open_findings"]
                and not view["plugin"]["target"]["blockers"]
                and view["stages"]["detail"]["host"] == "PENDING"):
            step["read"] = dict(resume, review_stage="detail")
            step["instruction"] = "Carry open assumptions forward. Review span loads, limits and support evidence before requesting design approval."
    if missing and not failures and not ir["required"]:
        # Group service inputs by one design question, even across identical shelves.
        service = [item for item in missing if item["input"] in ("total_load_N","load_N","payload_N","deflection_limit_mm")]
        chosen = service or missing[:1]
        step["evidence"] = dict(fields=[item["input"] for item in chosen],
                                check_ids=list(dict.fromkeys(k for item in chosen for k in item["check_ids"]))[:8],
                                targets=list(dict.fromkeys(k for item in chosen for k in item["targets"]))[:8])
        if service:
            step["evidence"]["basis"] = "Distinguish per-shelf payload from total load including self-weight. Use a sourced deflection limit."
    reference = view["plugin"]["target"]
    if reference.get("acceptance"):
        step["goal_checks"] = reference["acceptance"]["goals"]
        if reference["feature_links"]:
            step["required_features"] = {r["feature_id"]:r["status"] for r in reference["feature_links"]}
        if focus["next_action"]=="HOST_REVIEW" and stage=="scheme":
            step["instruction"] = ("Review the new product against its intended use and the original requirements. "
                                   "Explain changes from the reference, usability, assumptions and risks. "
                                   "Inspect the actual result. For NO_CONCERN supply host_review.feature_notes keyed by each required feature ID, citing its modeled parts. Omit when none are required.")
    if view["plugin"]["target"]["draft_only"]:
        step["instruction"] += " Keep this draft unapproved and unexported."
    return step


def assessment(store, pin, doc, report, audit, stage=None, submission=None, detail=False):
    from i2p_domain.engineering_review import quantitative_review
    numeric = quantitative_review(report, design_target.panel_inputs(doc["product_ir"]), expected_sha256=doc["review_sha256"])
    # Only a complete evidence audit can establish delivery integrity. Use its full, pre-compaction result.
    delivery = audit.get("delivery", "PENDING")
    if delivery in ("INVALID","FAILED"):
        delivery = "DAMAGED"
    cases, damaged = audit["cases"], audit.get("damaged_cases")
    if submission and isinstance(submission[1],dict) and "recheck" in submission[1] and submission[1]["outcome"]=="NO_CONCERN":
        require(not damaged and audit.get("consistency")!="MISMATCH" and delivery!="DAMAGED" and
                not any(r.get("current",True) and r["status"]=="FAIL" for r in cases),
                "Review conflicting specimen or audit evidence before reconsidering a discussion")
    if submission:
        item = submission[1]
        require(type(item) is dict, "Invalid host assessment")
        if stage=="scheme" and item.get("outcome")=="NO_CONCERN":
            target = design_target.comparison(doc)
            require(design_target.covers_features(target,item),
                    "Check feature_links. Resolve missing roles and counts, then supply feature_notes for every required ID.")
        else:
            require("feature_notes" not in item, "Feature notes belong to a favorable scheme assessment only")
    journal = history(store.folder, pin, report, stage, submission)
    view = summary(doc, pin, report, journal, delivery)
    attach_records(view, cases, damaged, audit.get("consistency") == "MISMATCH")
    stage = stage or view["default_stage"]
    focus = view["stages"][stage]
    missing = needs(view, stage)
    result = dict(schema_version=SCHEMA, scope="DESIGN_ONLY", stage=stage,
                  revision=doc["revision"], revision_sha256=pin, base_review_sha256=journal.get("base_review_sha256"),
                  next_action=focus["next_action"], active_counts=focus["counts"], deferred_count=focus["deferred"],
                  host=dict(outcome=focus["host"], authority="ADVISORY_ONLY", scope="DESIGN_ONLY"),
                  plugin=dict(view["plugin"], issues=focus["issues"]),
                  core=dict(identity=view["core_identity"], report_sha256=doc["review_sha256"],
                            archived_status=report["status"], counts=numeric["counts"]),
                  failed_checks=[c["id"] for c in view["checks"] if c["status"] == "FAIL"],
                  missing_inputs=[item["input"] for item in missing],
                  production_release="NONE", machine_execution="DISABLED")
    result["agent_step"] = agent_step(doc, report, view, stage, missing, detail)
    if not detail:
        # Keep large route lists in the explicit stage read and local workspace.
        for link in result["plugin"]["target"].get("feature_links",[]):
            for row in (link,link.get("changes")):
                if row:
                    row["connection_count"] = len(row.pop("connection_ids"))
                    row["operation_count"] = len(row.pop("operation_ids"))
    if "receipt" in journal:
        result["host"]["receipt"] = journal["receipt"]
    if detail:
        result["plugin"]["field_origins"] = doc["field_origins"]
        result["host"].update(assessments=view["assessments"], history_count=len(journal["entries"]),
                              unresolved=[dict(stage=r["stage"],request_id=r["request_id"],**r["assessment"])
                                          for r in open_entries(journal["entries"])],history=journal["entries"])
        result.update(stages=view["stages"], needs=missing, quantitative=numeric,
                      pending_evidence=view["pending_evidence"],
                      evidence=[c for c in view["checks"] if c["area"]=="evidence"])
    return result
