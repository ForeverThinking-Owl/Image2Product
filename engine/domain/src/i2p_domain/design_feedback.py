"""Explain nominal findings using solver evidence. Keep residual review separate from repair."""
from collections import Counter

from .design_knowledge import failure_type

VERSION = "i2p-design-feedback/1.0"
ACTIONS = {
    "INTERFERENCE": "Check clearance and mating dimensions of the named members.",
    "OUTSIDE_ENVELOPE": "Check the indicated member span and alignment against the fixed envelope.",
    "MISSING_MATE": "Review contact faces and placement before changing member dimensions.",
    "EXCESSIVE_RADIUS": "Check the profile radius against the available section.",
    "SUBDIVISION_BUDGET": "Review the subdivision policy and nominal span. Do not skip cells.",
    "COMPRESSION_DOMAIN": "Check free thickness against prescribed indentation and the supplied material curve.",
    "COVER_NOT_EVALUATED": "Obtain applicable cover limits. Do not infer them from a successful geometry check.",
    "COVER_EXCEEDS_LIMIT": "Review the relief and cover controls for the failing strips and states.",
    "OUT_OF_BOUNDS": "Compare calculated metrics to each declared bound.",
}


def diagnose(row, observed, project):
    status = row["status"]
    issues = []
    if status not in ("EVALUATED", "FEASIBLE", "OUT_OF_BOUNDS"):
        code = failure_type(row)
        cover = status.startswith("COVER_")
        finding = dict(code=code, stage="cover" if cover else observed.get("stage", "planning"),
                       action=ACTIONS.get(code, "Review the failed check and missing inputs in the current plan."))
        if "reason" in row:
            finding["reason"] = row["reason"]
        if row.get("missing"):
            finding["missing"] = row["missing"]
        issues.append(finding)
    for violation in row.get("violations", []):
        issues.append(dict(code="OUT_OF_BOUNDS", stage="search", action=ACTIONS["OUT_OF_BOUNDS"], **violation))
    # Use the solver's own failure flags, including its tolerance and sampled configurations.
    if "surface" in observed:
        limits = project["study"]["cover"].get("limits")
        for strip in observed["surface"]["pattern"]["strips"]:
            for state, check in strip["checks"].items():
                for metric in check["exceeded"] or []:
                    issues.append(dict(code="STRIP_LIMIT", stage="cover", strip=strip["id"], state=state,
                                       metric=metric, actual=check["peaks"][metric], max=limits[metric]))
    return issues


def snapshot(row, observed, project):
    return dict(status=row["status"], metrics=row.get("metrics"), plan_sha256=row.get("plan_sha256"),
                findings=diagnose(row, observed, project), warnings=row.get("warnings", []),
                role_review=observed.get("roles"))


def search_summary(result):
    records = result["candidates"]
    return dict(evaluated=result["evaluated"], history=result["history"], feasible=len(result["ranked"]),
                outcomes=result["outcomes"], ranked=result["ranked"],
                failure_counts=dict(Counter(failure_type(r) for r in records if r["status"] != "FEASIBLE")),
                bound_counts=dict(Counter(v["metric"] for r in records for v in r.get("violations", []))),
                cover_counts=dict(Counter(k for r in records for k in r.get("exceeded", []))))


def lesson(report):
    """Only numeric, enumerated and hashed correction evidence may enter G13."""
    return dict(schema_version=VERSION, feedback_sha256=report["feedback_sha256"],
                findings=sorted({f["code"] for f in report["before"]["findings"]}),
                revert_checks=[dict(axis=test["axis"], status=test["status"],
                                    findings=sorted({f["code"] for f in test["findings"]}))
                               for test in report["revert_checks"]])
