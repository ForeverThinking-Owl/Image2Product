"""Replay a proposal, isolate changes and bind a reviewed correction to the exact G12 search."""
from i2p_domain import __version__
from i2p_domain.design import fingerprint
from i2p_domain.design_feedback import VERSION, lesson, search_summary, snapshot
from i2p_domain.design_knowledge import summarize
from i2p_math.contracts import require
from .design_experience import BASE, describe
from .design_optimize import evaluate, optimize, rank


def check(project, source, search, point, original, reference=None):
    observed = {}
    row = evaluate(project, source, search["variables"], point, original, observed)
    row["id"] = "Probe"
    rank([row], search)
    if reference is not None:
        expected = {k: v for k, v in reference.items() if k not in ("id", "iteration", "values")}
        require(dict(expected, id="Probe") == row, "Design check changed during replay")
    return snapshot(row, observed, project)


def revert_checks(project, source, search, original, selected):
    """Hold the other edits fixed and restore one original value for diagnostic checks only."""
    for i, (before, after) in enumerate(zip(original, selected)):
        if before == after:
            continue
        probe = selected.copy()
        probe[i] = before
        result = check(project, source, search, probe, original)
        control = search["variables"][i]
        yield dict(axis=i, field=control["field"], key=control.get("key"), restored=before,
                   status=result["status"], findings=result["findings"], warnings=result["warnings"],
                   required_in_this_combination=result["status"] != "FEASIBLE")


def needs_inputs(row):
    return bool(row.get("missing")) or row["status"] in (
        "COVER_NOT_EVALUATED", "NEED_PARAMETERS", "NEED_KIT_INPUTS", "CHOOSE_LAYOUT")


def feedback(request, source, capture=False):
    require("target_id" in request, "Select one design target")
    project = {k: v for k, v in request.items() if k not in ("search", "selection")}
    output = dict(BASE, schema_version=VERSION, engine=__version__, target_id=project["target_id"],
                  feedback_sha256=None, cad_status="NOT_RUN", capture_status="NOT_REQUESTED",
                  limitations=["Sampled nominal checks only. A failed rollback is local evidence, not physical causation.",
                               "Review role gaps and all changes. No revision, qualification or production release."])
    observed = {}
    result = optimize(request, source, observed)
    if "search" not in request:
        baseline = result["baseline"]
        before = snapshot(baseline, observed, project)
        status = "NEED_SEARCH" if before["findings"] else "NO_NOMINAL_FAILURE"
        return dict(output, status="NEED_INPUTS" if needs_inputs(baseline) else status,
                    before=before, variables=result["variables"], locked_parameters=result["locked_parameters"],
                    metrics=result["metrics"])
    records = {r["id"]: r for r in result["candidates"]}
    baseline = records[result["baseline"]]
    original = baseline["values"]
    search = result["search"]
    before = check(project, source, search, original, original, baseline)
    output.update(before=before, search_sha256=result["search_sha256"], trials=search_summary(result))
    if not before["findings"]:
        return dict(output, status="NO_NOMINAL_FAILURE")
    if needs_inputs(baseline) or result["outcomes"].get("COVER_NOT_EVALUATED"):
        return dict(output, status="NEED_INPUTS")
    if not result["selected"]:
        return dict(output, status="NO_FEASIBLE_CORRECTION")
    selected = records[result["selected"]]
    after = check(project, source, search, selected["values"], original, selected)
    require(not after["findings"] and after["status"] == "FEASIBLE" and result["changes"] and
            after["plan_sha256"] == result["plan_sha256"], "Unconfirmed correction")
    output.update(after=after, selected=selected["id"], changes=result["changes"],
                  plan_sha256=result["plan_sha256"], corrected_plan=result["next_call"],
                  revert_checks=list(revert_checks(project, source, search, original, selected["values"])))
    missing = list(result["missing_tools"])
    if "available_tools" in project and "i2p_design_correct" not in project["available_tools"]:
        missing.append("i2p_design_correct")
    if missing:
        return dict(output, status="NEED_TOOL", missing_tools=missing)
    output.update(status="REVIEW_CORRECTION", feedback_sha256=fingerprint(output),
                  next_call=dict(tool="i2p_design_correct", executed=False, repeat_original_inputs=True,
                                 fill=["reviewed_feedback_sha256"]))
    if capture:
        record = summarize(describe(request, source), result)
        output["record"] = dict(record, correction=lesson(output))
    return output
