"""Numerical comparison adapters for operations added after the embedded pin."""


def reference(name, inputs):
    from i2p_math.execution import execute_standard
    return execute_standard(name,inputs)["result"]


def floor(inputs):
    from fractions import Fraction as F
    from math import hypot
    from i2p_math import rigid_stability
    params = dict(inputs)
    mu = params.pop("friction_coefficient")
    solved = rigid_stability.solve(**params)
    for case in solved["load_cases"].values():
        x,y,z = map(F,case["resultant_N"])
        case["tipping"] = case["status"]
        case["sliding"] = "INCOMPLETE"
        if mu is not None:
            capacity = F(mu)*max(0,-z)
            case.update(sliding="PASS" if z<0 and x*x+y*y<=capacity*capacity else "FAIL",
                        sliding_reserve_N=float(capacity)-hypot(x,y))
        case["status"] = "FAIL" if "FAIL" in (case["tipping"],case["sliding"]) else (
            "INCOMPLETE" if mu is None else "WITHIN_ASSUMPTIONS")
    failed = any(c["status"]=="FAIL" for c in solved["load_cases"].values())
    solved.update(status="FAIL" if failed else "INCOMPLETE" if mu is None else "WITHIN_ASSUMPTIONS",
                  scope="STATIC_TIPPING_AND_TRANSLATION")
    return solved


def sweep(inputs):
    from fractions import Fraction
    from i2p_math.geometry.assembly_motion import swept_overlap, shifted
    def pair(rows):
        return tuple(tuple(map(Fraction,row)) for row in rows)
    box = pair(inputs["mover"])
    obstacles = list(map(pair,inputs["obstacles"]))
    room = inputs["workspace"]
    hits, outside = [], []
    for offset in inputs["offsets"]:
        delta = tuple(map(Fraction,offset))
        hits.append([i for i,other in enumerate(obstacles) if swept_overlap(box,other,delta) is not None])
        outside.append(room is not None and any(any(l<a or h>b for l,h,a,b in zip(*pose,*room))
                                               for pose in (box,shifted(box,delta))))
    return dict(hits=hits,outside=outside)
