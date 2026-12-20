"""Bounded host design loop. Only the local validator may score or qualify a proposed patch."""
from collections import Counter
from decimal import Decimal
from itertools import zip_longest
from math import prod

from i2p_domain import design_optimization as core, design_scoring
from library import require
from i2p_domain.design import fingerprint
from i2p_domain.engineering_review import CHECK_INPUTS

ROUNDS = 3


def proposals(trials, expand, seen, limit):
    """Interleave distinct next moves so one structural family cannot consume a round."""
    pending = {}
    for group in zip_longest(*(expand(row) for row in trials)):
        for row, item in zip(trials, group):
            if item is None:
                continue
            changes, method = item
            key = fingerprint(changes)
            if key not in seen and key not in pending:
                pending[key] = (changes, row["id"], method)
            if len(pending) == limit:
                return list(pending.values())
    return list(pending.values())


def round_summary(turn, candidates, best=None):
    causes = Counter(c.get("reason", c["status"]) for c in candidates
                     if c["status"] in ("FAIL","INCOMPLETE","REJECTED"))
    log = dict(round=turn,evaluated=len(candidates),eligible=len(candidates)-sum(causes.values()),
               rejected=dict(causes),trials=[c["id"] for c in candidates],
               strategies=sorted({c["method"] for c in candidates}),
               failed_metrics=sorted({k for c in candidates for k in c.get("failed_metrics",[])}))
    if best:
        log["candidate"] = best
    return log


def alternatives(axes,current):
    """Materialize joint alternatives against the same immutable baseline."""
    return {key:[{**current[key],**v} for v in values] if key=="joint_rules" else values
            for key,values in axes.items()}


def next_batch(rows,winner,current,allowed,seen):
    """A failed model can suggest a change but never serve as the next baseline."""
    locked = current.get("design_constraints",{}).get("locked",[])
    pending = {}
    def propose(parent,changes,method):
        patch = {**parent["changes"],**changes}
        patch = {k:v for k,v in patch.items() if v!=current.get(k)}
        if not patch or set(patch).intersection(locked):
            return
        if allowed and any(v not in allowed.get(k,[]) for k,v in patch.items()):
            return
        key,patch = next(iter(core.validate_batch([patch],current).items()))
        if key not in seen and key not in pending and len(pending)<core.LIMIT-1:
            pending[key] = (patch,parent["id"],method)

    if winner:
        parents = [winner]
    else:
        # Work first on near-feasible trials. Never use missing evidence as a passing value.
        parents = sorted((r for r in rows if r.get("failed_metrics") and r.get("report_sha256")),
                         key=lambda r:(len(r["failed_metrics"]),r["failed_count"],len(r["changes"]),r["id"]))[:6]
    for parent in parents:
        sizes = parent.get("repair_dimensions",{})
        if sizes:
            propose(parent,sizes,"RESIZE")
            for k,v in sizes.items():
                propose(parent,{k:v},"RESIZE")

    for parent in parents:
        relevant = {k for metric in parent.get("failed_metrics",[]) for k in CHECK_INPUTS.get(metric,())}
        for row in rows:
            other = row["changes"]
            if not winner and relevant and not relevant.intersection(other):
                continue
            if row.get("missing") or not row.get("report_sha256"):
                continue
            if any(k in parent["changes"] and parent["changes"][k]!=v for k,v in other.items()):
                continue
            propose(parent,other,"COMBINE")
        # Explicit domains may contain interacting axes that cannot pass in isolation.
        for key,values in allowed.items():
            if not winner and relevant and key not in relevant:
                continue
            for value in values:
                propose(parent,{key:value},"RETEST")
    return list(pending.values())


def run(ir,report,rules,revision,objective,choices,weights,hints,rounds,min_gain,visited):
    """Recalculate each round on the original facts, once per unique alternative."""
    require(type(rounds) is int and 1<=rounds<=4,"Use one to four search rounds")
    current = {**core.DEFAULTS,**{k:v["value"] for k,v in ir["facts"].items()}}
    axes = core.domain(choices,rounds) if choices else {}
    allowed = alternatives(axes,current)
    # A complete explicit grid fits in the same first-round allowance as a neighborhood.
    # Keep the baseline as one option on every axis. The plugin revalidates locks and joint maps.
    exhaustive = bool(axes) and prod(len(v)+1 for v in axes.values()) <= core.LIMIT
    baseline_failures = core.findings(report,{})
    history,rows,seen = [],[],set()
    winner,score = None,Decimal(0)
    result = None
    stop = "ROUND_LIMIT"
    for turn in range(1,rounds+1):
        proposals = None
        links = {}
        if turn>1:
            if objective=="stability_margin_mm":
                # The supplied contact patterns are complete sets, never mix individual feet.
                stop = "EXHAUSTED"
                break
            batch = next_batch(rows,winner,current,allowed,seen)
            if not batch:
                stop = "EXHAUSTED"
                break
            proposals = [patch for patch,_,_ in batch]
            links = {fingerprint(patch):(parent,method) for patch,parent,method in batch}
        elif axes and rounds>1 and not exhaustive:
            proposals = list(core.neighbors(axes,current,{}))
            if not proposals:
                # All supplied choices equal the current values.
                return core.study(ir,report,rules,revision,objective,choices,weights,
                                  max_rounds=rounds,min_gain=min_gain,visited=visited)
        trial = core.study(ir,report,rules,revision,objective,choices if proposals is None else None,
                           weights,hints if proposals is None else (),min_gain=min_gain,
                           visited=visited,proposals=proposals)
        if result is None:
            if not trial["candidates"]:
                return trial
            result = dict(trial,generated=not bool(axes),candidates=rows)
            result.pop("study_sha256")
        require(trial["baseline_sha256"]==result["baseline_sha256"],"Review changed during comparison")
        candidates = trial["candidates"]
        for row in candidates:
            key = fingerprint(row["changes"])
            require(key not in seen,"Repeated candidate")
            seen.add(key)
            parent,method = links.get(key,("BASELINE",row["origin"]))
            row.update(id="C%02d"%(len(rows)+1),round=turn,parent=parent,method=method)
            rows.append(row)
            for k,v in row["changes"].items():
                var = result["variables"].setdefault(k,dict(current=current.get(k),
                          basis=ir["facts"].get(k,{}).get("basis"),options=[]))
                if v not in var["options"]:
                    var["options"].append(v)
        log = round_summary(turn, candidates)
        history.append(log)
        best = trial["winner"]
        if best:
            gain = Decimal(best["improvement"])
            delta = gain-score
            log.update(best=best["changes"],candidate=best["id"],increment=str(delta))
            if delta<=0 or delta<Decimal(str(min_gain)):
                stop = "NO_GAIN" if delta<=0 else "BELOW_MIN_GAIN"
                break
            winner,score = best,gain
            log["accepted"] = True
            if baseline_failures:
                stop = "CONSTRAINTS_MET"
                break
        elif winner or trial["convergence"]["stop"] in ("NO_GAIN","BELOW_MIN_GAIN","REPEATED_DESIGN"):
            stop = trial["convergence"]["stop"]
            if winner and stop=="NO_FEASIBLE_CHANGE":
                stop = "NO_FURTHER_IMPROVEMENT"
            break
        elif not any(c.get("failed_metrics") for c in candidates):
            stop = "NO_FEASIBLE_CHANGE"
            break
        if exhaustive or rounds==1:
            stop = trial["convergence"]["stop"]
            break
    if objective=="balanced":
        result["baseline_pareto"] = design_scoring.frontier(result["baseline"],rows,result["weights"])
    result.update(winner=winner,status="RECOMMENDED" if winner else "NO_IMPROVEMENT",
                  next="CHECK_AUTHORIZED_CHOICES" if winner else "STOP",
                  baseline_failures=baseline_failures[:12],
                  convergence=dict(method="ADAPTIVE" if rounds>1 and not exhaustive else trial["convergence"]["method"],
                      max_rounds=rounds,min_gain=min_gain,history=history,evaluations=len(rows),stop=stop))
    if winner:
        result["remaining"] = dict(status=winner["metrics"]["status"],
                                   blockers=winner["metrics"]["blocking"],production_release="NONE")
    return dict(result,study_sha256=fingerprint(result))


def outside_scope(report,objective,rounds):
    result = dict(schema_version=core.SCHEMA,scope="DESIGN_ONLY",status="NEEDS_CHOICES",
                  baseline_sha256=report["report_sha256"],strategy=report["structural_reasoning"]["strategy"],
                  generated=False,objective=objective,next="DEFINE_CHOICES",missing=[],winner=None,candidates=[],
                  convergence=dict(method="ADAPTIVE",max_rounds=rounds,history=[],evaluations=0,stop="OUTSIDE_SCOPE"))
    return dict(result,study_sha256=fingerprint(result))


def lineage(study):
    """Retain the winning path, or the closest rejected trial for a stopped study."""
    rows = {c["id"]:c for c in study.get("candidates",[]) if "id" in c}
    trial = study.get("winner") or min(rows.values(),key=lambda c:(
        c.get("failed_count",10**6),-c["round"],c["id"]),default=None)
    path = []
    while trial and len(path)<4:
        item = {k:trial[k] for k in ("id","round","method","parent","changes","report_sha256",
                "status","reason","diagnosis","failed_count","failed_metrics","missing") if k in trial}
        item["checks"] = trial.get("failed_checks",[])[:3]
        if "rechecked" in trial:
            item["rechecked"] = trial["rechecked"]
        path.append(item)
        trial = rows.get(trial.get("parent"))
    return list(reversed(path))
