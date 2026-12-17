"""Preference ranking after engineering gates. No inference of capacities or prices."""
from decimal import Decimal, localcontext
from .contracts import require

MAXIMIZE = {"net_yield","reserve_N","clearance_mm","stability_margin_mm"}
METRICS = MAXIMIZE | {"deflection","cost","parts","hardware","features"}
DEFAULT = {"deflection":4,"net_yield":2,"features":2,"parts":1,"hardware":1}


def preferences(objective,weights):
    require(isinstance(objective,str) and objective in METRICS|{"balanced"},"Invalid optimization objective")
    if objective!="balanced":
        require(weights is None,"Weights require balanced optimization")
        return {objective:1}
    if weights is None:
        return DEFAULT.copy()
    require(isinstance(weights,dict) and len(weights)>=2 and set(weights)<=METRICS-{"stability_margin_mm","clearance_mm"} and
            all(type(v) is int and 1<=v<=100 for v in weights.values()),"Use at least two integer weights from 1 to 100")
    return dict(sorted(weights.items()))


def score(before,after,weights):
    """Symmetric baseline comparison, independent of unrelated alternatives."""
    with localcontext() as ctx:
        ctx.prec = 40
        components = {}
        total = Decimal(0)
        for key,weight in weights.items():
            a,b = Decimal(str(before[key])),Decimal(str(after[key]))
            require(min(a,b)>=0,"Invalid metric for comparison")
            benefit = b if key in MAXIMIZE else a
            points = 100*benefit/(a+b) if a+b else Decimal(50)
            components[key] = float(round(points,8))
            total += weight*points
        return dict(points=float(round(total/sum(weights.values()),8)),components=components)


def gain(before,after,objective,weights):
    if objective=="balanced":
        return Decimal(str(after["score"]["points"]))-50
    change = Decimal(str(after[objective]))-Decimal(str(before[objective]))
    return change if objective in MAXIMIZE else -change


def frontier(baseline,candidates,weights):
    """Only feasible designs participate. Equal vectors do not dominate each other."""
    rows = [r for r in candidates if r["status"]!="REJECTED"]
    def vector(m):
        return [Decimal(str(m[k]))*(1 if k in MAXIMIZE else -1) for k in weights]
    vectors = [vector(r["metrics"]) for r in rows]
    reference = vector(baseline)
    if not baseline["failed"]:
        vectors.append(reference)
    def dominated(x):
        return any(y!=x and all(a>=b for a,b in zip(y,x)) for y in vectors)
    for row,v in zip(rows,vectors):
        row["pareto"] = not dominated(v)
    return not baseline["failed"] and not dominated(reference)
