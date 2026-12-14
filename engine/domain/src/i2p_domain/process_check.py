"""Screen declared machine, tooling and setup combinations. Cost one listed product."""
from collections import Counter, defaultdict
from decimal import Decimal, localcontext

from i2p_math.contracts import finite, require
from .design import fingerprint
from .discovery import _fields, _items
from .manufacturing_process import decimal_value
from .material_plan import canonical_decimal as display, code, exact, known_text
from .process_plan import OPS, finding, positive, span, subset, verdict
from .supply import currency

RATE = ("setup_min", "minutes_per_unit", "rate_per_min", "extras_per_unit")
CATEGORIES = {"ASSEMBLE": "assembly", "INSTALL": "assembly", "INSPECT": "inspection"}


def profiles(rows):
    result = {}
    for row in _items(rows, 96, "profiles"):
        _fields(row, ("id", "kind", "machine", "tool", "setup", "source", "material_ids", "capacity_mm"),
                ("minimum_mm", "limits", "error_mm", "cutter_mm", "rate"), "capability profile")
        key, kind = code(row["id"]), row["kind"]
        require(key not in result and isinstance(kind, str) and kind in OPS, "Duplicate profile or invalid process")
        for name in ("machine", "tool", "setup", "source"):
            known_text(row[name])
        ids = _items(row["material_ids"], 256, "profile materials")
        require(ids and all(code(k) for k in ids) and len(ids) == len(set(ids)), "Expected unique material IDs")
        high = span(row["capacity_mm"])
        if "minimum_mm" in row:
            require(all(lo <= hi for lo, hi in zip(span(row["minimum_mm"]), high)), "Reversed work envelope")
        limits = row.get("limits", {})
        subset(limits, OPS[kind]["limits"], "capability")
        for name, pair in limits.items():
            require(isinstance(pair, list) and len(pair) == 2, "Expected minimum and maximum")
            require(finite(pair[0], name, 0, 1e6) <= positive(pair[1], name), "Reversed capability interval")
        if "cutter_mm" in row:
            require(kind == "MILL", "Cutter diameter only applies to milling")
            positive(row["cutter_mm"], "end mill diameter")
        if "error_mm" in row:
            positive(row["error_mm"], "maximum error")
        if "rate" in row:
            rate = row["rate"]
            exact(rate, (*RATE, "currency"), "operation rate")
            currency(rate["currency"])
            for k in RATE:
                decimal_value(rate[k], k)
        result[key] = row
    return result


def attempt(step, profile):
    failed, missing = [], []
    materials = set(step["material_ids"])
    if "accessory_id" in step:
        materials.add(step["accessory_id"])
    if not materials:
        missing.append("material_ids")
    elif not materials.issubset(profile["material_ids"]):
        failed.append("material_ids")
    if step["size_mm"] is None:
        missing.append("size_mm")
    else:
        low = profile.get("minimum_mm", [0, 0, 0])
        for i, size in enumerate(step["size_mm"]):
            if not low[i] <= size <= profile["capacity_mm"][i]:
                failed.append("size_mm["+str(i)+"]")
    for name in OPS[step["kind"]]["limits"]:
        interval = profile.get("limits", {}).get(name)
        if interval is None:
            missing.append(name)
        elif not interval[0] <= step["values"][name] <= interval[1]:
            failed.append(name)
    if step["kind"] == "MILL":
        if "cutter_mm" not in profile:
            missing.append("cutter_mm")
        elif profile["cutter_mm"] > 2*step["values"]["radius_mm"]:
            failed.append("cutter_mm")
    if "tolerance_mm" in step:
        if "error_mm" not in profile:
            missing.append("error_mm")
        elif profile["error_mm"] > step["tolerance_mm"]:
            failed.append("error_mm")
    return dict(profile_id=profile["id"], failed=failed, missing=missing,
                status="FAIL" if failed else "INCOMPLETE" if missing else "MATCH")


def cost_context(request, route):
    upstream = route["upstream"]
    market = upstream and upstream["market"]
    costing = request.get("costing")
    if costing is not None:
        _fields(costing, ("currency", "source", "waste_cost"), () if upstream else ("material_cost",), "costing")
        known_text(costing["source"])
        currency(costing["currency"])
        require(not market or costing["currency"] == market["currency"], "G17 currency mismatch")
        for key in ("waste_cost", "material_cost"):
            if key in costing:
                decimal_value(costing[key], key)
    else:
        require("costing" not in request, "Expected a costing declaration")
    return dict(currency=costing["currency"] if costing else market["currency"] if market else None,
                material=upstream["subtotal"] if upstream else (costing or {}).get("material_cost"),
                waste=(costing or {}).get("waste_cost"), source=(costing or {}).get("source"))


def estimate(step, profile, unit):
    rate = profile.get("rate")
    if not rate or rate["currency"] != unit:
        return None
    setup, cycle, price, extras = (Decimal(rate[k]) for k in RATE)
    duration = setup + cycle*step["quantity"]
    return dict(minutes=display(duration), cost=display(duration*price + extras*step["quantity"]))


def assign(step, options, pinned, unit):
    trials, matches = [], []
    for profile in options:
        test = attempt(step, profile)
        trials.append(test)
        if test["status"] == "MATCH":
            price = estimate(step, profile, unit)
            test["estimate"] = price
            if price is None:
                test["pricing_gap"] = ("MISSING_RATE" if "rate" not in profile else
                                       "MISSING_CURRENCY" if not unit else "CURRENCY_MISMATCH")
            matches.append((Decimal(price["cost"]) if price else Decimal("Infinity"), profile["id"], price))
    permitted = [m for m in matches if not pinned or m[1] == pinned]
    if permitted:
        _, selected, estimate_row = min(permitted)
        return dict(status="MATCH", selected=selected, estimate=estimate_row, trials=trials)
    relevant = [t for t in trials if not pinned or t["profile_id"] == pinned]
    failed = relevant and all(t["status"] == "FAIL" for t in relevant)
    return dict(status="FAIL" if failed else "INCOMPLETE", selected=None, estimate=None, trials=trials)


def evaluate(request, route):
    inventory = profiles(request["profiles"])
    by_kind = defaultdict(list)
    for row in inventory.values():
        by_kind[row["kind"]].append(row)
    steps = {s["id"]: s for s in route["operations"]}
    require(sum(len(by_kind[s["kind"]]) for s in steps.values()) <= 4096, "Narrow profile alternatives")
    pins = request.get("assignments", {})
    subset(pins, steps, "operation")
    for key, target in pins.items():
        require(code(target) in inventory and inventory[target]["kind"] == steps[key]["kind"],
                "Invalid operation profile assignment")
    money = cost_context(request, route)
    findings = list(route["issues"])
    checks, missing_rates = [], []
    totals = defaultdict(Decimal)
    minutes = Decimal(0)
    with localcontext() as ctx:
        ctx.prec = 64
        for key in route["order"] or steps:
            step = steps[key]
            result = assign(step, by_kind[step["kind"]], pins.get(key), money["currency"])
            checks.append(dict(result, operation_id=key))
            if result["status"] != "MATCH":
                action = ("Review the pinned setup or another matching profile." if key in pins else
                          "Review material, envelope and feature limits against the declared equipment."
                          if result["status"] == "FAIL" else "Supply the missing profile or capability evidence.")
                findings.append(finding(result["status"], "RESOURCE_"+result["status"], key, action))
            price = result["estimate"]
            if price is None:
                missing_rates.append(key)
            else:
                minutes += Decimal(price["minutes"])
                totals[CATEGORIES.get(step["kind"], "processing")] += Decimal(price["cost"])
        status = verdict(findings)
        complete = not missing_rates and status == "REVIEW"
        operations = sum(totals.values(), Decimal(0))
        total = None
        if complete and money["material"] is not None and money["waste"] is not None:
            total = display(operations+Decimal(money["material"])+Decimal(money["waste"]))
        gaps = [k for k in ("material", "waste", "currency") if money[k] is None]
        if missing_rates:
            gaps.append("operation_rates")
        if status != "REVIEW":
            gaps.append("route_review")
        money.update(missing=gaps, known_by_category={k: display(v) for k, v in totals.items()},
                     operation_cost=display(operations) if complete else None,
                     minutes=display(minutes) if complete else None, unpriced=missing_rates, total=total,
                     scope="Listed inputs only. One setup per operation. No overlap or currency conversion.")
    summary = dict(Counter(row["status"] for row in checks))
    suggestions = []
    for check in checks:
        key = check["operation_id"]
        if key in pins and check["status"] != "MATCH":
            alternatives = [t["profile_id"] for t in check["trials"] if t["status"] == "MATCH"]
            if alternatives:
                suggestions.append(dict(operation_id=key, pinned=pins[key], alternatives=alternatives,
                                        action="Review an alternative and update the assignment before rechecking."))
    pin = fingerprint(dict(request=request, checks=checks, findings=findings, costing=money))
    return dict(route, issues=findings, status=status, checks=checks, resource_counts=summary, profiles=inventory,
                assignment_review=suggestions,
                costing=money, check_sha256=pin,
                next_call=None if status == "REVIEW" else dict(tool="i2p_process_plan", executed=False)
                if route["issues"] else dict(tool="i2p_process_check", executed=False))
