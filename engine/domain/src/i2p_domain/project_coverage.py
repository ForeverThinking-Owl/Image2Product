"""Expose the scope of existing engineering evidence without changing its authority."""
from collections import Counter
from .project_audit import trace


def coverage(ir):
    if not ir.get("quality"):
        return {}
    result = {}
    checks = ir["quality"]["characteristics"]
    tolerances = {r["target"]:r for r in ir["tolerances"]}
    operations = {r["id"]:r for r in ir["operations"]}
    for pid,row in trace(ir).items():
        joints = [ir["connections"][k] for k in row["joints"]]
        pending = [j["id"] for j in joints if j["status"] in ("UNRESOLVED","PROPOSED")]
        fits = [tolerances[k] for k in row["joints"] if k in tolerances]
        missing = [k for k in row["joints"] if not tolerances.get(k,{}).get("limits")]
        loads = [r for r in ir["loads"] if r["target"]==pid]
        limits = [checks[k] for k in row["checks"]]
        rules = sorted({c["basis"] for c in limits if not c["source"]})
        ops = [operations[k] for k in row["operations"] if k in operations]
        cuts = [op for op in ops if op["kind"]=="PANEL_CUT"]
        result[pid] = dict(
            connections=dict(status="NO_INTERFACE" if not joints else "UNRESOLVED" if pending else "NOMINAL",
                             count=len(joints),pending=pending),
            loads=dict(status="NOT_MODELLED" if not loads else loads[0]["status"],count=len(loads),
                       missing=sorted({k for r in loads for k in r["missing"]}),
                       supports=[k for r in loads for k in r["supports"]]),
            tolerances=dict(status="NO_INTERFACE" if not joints else "FAIL" if any(r["status"]=="FAIL" for r in fits)
                            else "LIMITS_MISSING" if missing else "LIMITS_DECLARED",
                            count=len(fits),missing=missing),
            operations=dict(status="PLANNED" if cuts and "inspect:"+pid in row["operations"] else "INCOMPLETE",
                            count=len(ops),first=ops[0]["id"] if ops else None),
            criteria=dict(status="NO_CHECKS" if not limits else "LIMITS_MISSING" if rules else "PLAN_ONLY",
                          count=len(limits),missing=rules))
    return result


def summary(rows):
    return {group:dict(Counter(row[group]["status"] for row in rows.values()))
            for group in next(iter(rows.values()),{})}
