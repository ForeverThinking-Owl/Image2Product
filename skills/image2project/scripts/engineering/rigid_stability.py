"""Exact floor resultant and edge-margin check independent of reaction sharing."""
from fractions import Fraction as F
from math import sqrt
from .contracts import exact, require
from .assembly_pose import ident, vec, ZERO, rational
from .structural_load import scalar, sums, hull, tipping, wire, aggregate


def index(rows, fields, low, high, label):
    require(isinstance(rows, list) and low <= len(rows) <= high, "Invalid " + label + " count")
    result = {}
    for row in rows:
        exact(row, ("id", *fields), label)
        key = ident(row["id"])
        require(key not in result, "Duplicate " + label)
        result[key] = row
    return result


def solve(bodies, gravity_m_s2, min_tipping_margin_mm, supports, load_cases):
    parts = index(bodies, ("mass_kg", "center_of_mass_mm"), 1, 64, "body")
    g = scalar(gravity_m_s2, positive=True, high=100)
    margin = scalar(min_tipping_margin_mm, positive=True, high=100000)
    masses = []
    for row in parts.values():
        c = vec(row["center_of_mass_mm"])
        require(c[2] >= 0, "Mass center below floor")
        masses.append((c, scalar(row["mass_kg"], positive=True, high=1000000)))
    total = sum(m for _, m in masses)
    centroid = tuple(sum(c[i]*m for c, m in masses)/total for i in range(3))
    points = []
    for row in index(supports, ("part_id", "point_mm"), 3, 64, "support").values():
        pt = vec(row["point_mm"])
        require(ident(row["part_id"]) in parts and pt[2] == 0 and pt[:2] not in points,
                "Distinct supports on Z zero required")
        points.append(pt[:2])
    polygon = hull(points)
    results = {}
    for cid, case in index(load_cases, ("point_loads",), 1, 8, "case").items():
        loads = [(centroid, (F(0), F(0), -total*g))]
        for row in index(case["point_loads"], ("part_id", "point_mm", "force_N"), 0, 32, "load").values():
            p = vec(row["point_mm"])
            require(ident(row["part_id"]) in parts and p[2] >= 0, "Invalid load location")
            force = row["force_N"]
            require(isinstance(force, list) and len(force) == 3, "Expected XYZ force")
            loads.append((p, tuple(scalar(v, -10**9, 10**9) for v in force)))
        force, moment = sums(loads, ZERO)
        status, center, edges = tipping(force, moment, polygon, margin)
        for edge in edges:
            # Signed distances are display values only. Decisions use exact squared distances.
            d = sqrt(F(edge["distance_squared_mm2"]))
            edge["signed_distance_mm"] = d if edge["inside"] else -d
        critical = min(edges, key=lambda e: e["signed_distance_mm"], default=None)
        results[cid] = {"status": status, "resultant_N": wire(force), "moment_N_mm": wire(moment),
                        "center_of_pressure_mm": wire(center) if center else None,
                        "minimum_edge_distance_mm": critical["signed_distance_mm"] if critical else None,
                        "critical_edge_mm": critical["edge"] if critical else None,
                        "reason": ("NO_DOWNWARD_RESULTANT" if center is None else
                                   "OUTSIDE_SUPPORT" if not critical["inside"] else
                                   "INSUFFICIENT_MARGIN" if status == "FAIL" else "MARGIN_MET")}
    return {"status": aggregate([v["status"] for v in results.values()]), "load_cases": results,
            "total_mass_kg": rational(total), "center_of_mass_mm": wire(centroid),
            "support_polygon_mm": [wire(p) for p in polygon], "min_tipping_margin_mm": min_tipping_margin_mm,
            "scope": "STATIC_TIPPING_ONLY"}


def floor_equilibrium(bodies, gravity_m_s2, min_tipping_margin_mm, supports, load_cases, friction_coefficient):
    """Combine the exact edge test with an independent horizontal translation screen."""
    from math import hypot
    result = solve(bodies,gravity_m_s2,min_tipping_margin_mm,supports,load_cases)
    mu = None if friction_coefficient is None else scalar(friction_coefficient, high=10)
    for row in result["load_cases"].values():
        row["tipping"] = row["status"]
        row["sliding"] = "INCOMPLETE"
        if mu is not None:
            x,y,z = map(F,row["resultant_N"])
            capacity = mu*max(0,-z)
            row.update(sliding="PASS" if z<0 and x*x+y*y<=capacity*capacity else "FAIL",
                       sliding_reserve_N=float(capacity)-hypot(x,y))
        row["status"] = "FAIL" if "FAIL" in (row["tipping"],row["sliding"]) else (
            "INCOMPLETE" if mu is None else "WITHIN_ASSUMPTIONS")
    rows = result["load_cases"].values()
    result["status"] = "FAIL" if any(c["status"]=="FAIL" for c in rows) else (
        "INCOMPLETE" if mu is None else "WITHIN_ASSUMPTIONS")
    result["scope"] = "STATIC_TIPPING_AND_TRANSLATION"
    return result
