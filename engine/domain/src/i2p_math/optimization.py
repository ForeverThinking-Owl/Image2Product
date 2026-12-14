"""Exact comparisons on finite, explicitly supplied alternatives."""
import re

from .contracts import exact, finite, require

ALGORITHM = "optimization.discrete_frontier"


def identifier(key):
    require(isinstance(key, str) and re.fullmatch("[A-Za-z][A-Za-z0-9_]{0,63}", key),
            "Expected a short metric or candidate identifier")
    return key


def criteria(bounds, objectives):
    require(isinstance(bounds, list) and len(bounds) <= 32, "Expected up to 32 bounds")
    require(isinstance(objectives, list) and 1 <= len(objectives) <= 8, "Expected 1 to 8 priorities")
    limits, order = {}, {}
    for b in bounds:
        require(isinstance(b, dict) and "metric" in b and 2 <= len(b) and
                b.keys() <= {"metric", "min", "max"}, "Supply a metric and at least one limit")
        key = identifier(b["metric"])
        require(key not in limits, "Duplicate bound")
        for side in ("min", "max"):
            if side in b:
                finite(b[side], side)
        require("min" not in b or "max" not in b or b["min"] <= b["max"], "Inverted interval")
        limits[key] = b
    for obj in objectives:
        exact(obj, ("metric", "direction"), "objective")
        key = identifier(obj["metric"])
        require(key not in order and obj["direction"] in ("min", "max"), "Invalid or repeated objective")
        order[key] = 1 if obj["direction"] == "min" else -1
    return limits, order


def solve(rows, bounds, objectives):
    limits, order = criteria(bounds, objectives)
    require(isinstance(rows, list) and 1 <= len(rows) <= 256, "Expected 1 to 256 alternatives")
    eligible, rejected, seen = {}, {}, set()
    for row in rows:
        exact(row, ("id", "metrics"), "alternative")
        key, metrics = identifier(row["id"]), row["metrics"]
        require(key not in seen, "Duplicate alternative")
        seen.add(key)
        require(isinstance(metrics, dict) and len(metrics) <= 64 and
                limits.keys() | order.keys() <= metrics.keys(), "Missing metric or excessive row width")
        for name, value in metrics.items():
            finite(value, identifier(name))
        failures = []
        for name, limit in limits.items():
            value = metrics[name]
            if ("min" in limit and value < limit["min"]) or ("max" in limit and value > limit["max"]):
                failures.append(dict(limit, actual=value))
        if failures:
            rejected[key] = failures
        else:
            eligible[key] = tuple(sign*metrics[name] for name, sign in order.items())
    # Lexicographic order places every possible dominator before its dominated rows.
    ranked = sorted(eligible, key=eligible.get)
    frontier = []
    for key in ranked:
        values = eligible[key]
        if not any(eligible[k] != values and all(a <= b for a, b in zip(eligible[k], values))
                   for k in frontier):
            frontier.append(key)
    return dict(ranked=ranked, pareto=frontier, rejected=rejected, best=ranked[0] if ranked else None)
