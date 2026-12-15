"""Desktop layout decisions. Host values stay provisional until explicitly confirmed."""
from i2p_domain.contracts import require

LAYOUT_FIELDS = {"construction","dividers","sides","top","bottom","back_mm","divider_mount","front"}


def correction_scope(scope):
    """Only the desktop owns requested search ranges. All dimensions are in millimetres."""
    require(type(scope) is dict and bool(scope) and
            scope.keys() <= {"width_mm","height_mm","depth_mm","thickness_mm"},
            "Set explicit correction ranges for width, height, depth or thickness")
    for key,pair in scope.items():
        limit = 150 if key == "thickness_mm" else 10000
        require(type(pair) is list and len(pair) == 2 and all(type(v) in (int,float) for v in pair)
                and 1 <= pair[0] <= pair[1] <= limit, "Invalid correction range for " + key)
    return scope


def comparison_choices(scope, supplied, objective, rounds):
    """Pick reversible trials only. The quantitative engine checks and ranks them."""
    if not scope:
        return supplied
    if supplied:
        require(objective != "stability_margin_mm","Contact alternatives outside the correction scope")
        for key,values in supplied.items():
            require(key in scope, "Alternative outside the recorded correction scope: "+key)
            low, high = scope[key]
            require(all(low <= v <= high for v in values), "Alternative outside the authorized range: "+key)
        return supplied
    if rounds==1:
        return {key:list(dict.fromkeys(scope[key])) for key in sorted(scope)[:2]}
    # Three samples on each of at most four axes fit the neighbor budget.
    return {key:sorted({low,(low+high)/2,high}) for key,(low,high) in sorted(scope.items())}


def protect_revision(old, report, proposal, scope):
    """Check the resolved candidate before publishing a page, review or HEAD."""
    before = old["product_ir"]["facts"]
    after = proposal.design["product_ir"]["facts"]
    changed = {k for k in before.keys() | after.keys()
               if before.get(k,{}).get("value") != after.get(k,{}).get("value")}
    design = changed & (LAYOUT_FIELDS | {"material","width_mm","height_mm","depth_mm","thickness_mm",
                        "workshop","band_mm","interior_supports","members","part_sizes","holes","slots","finishes",
                        "outside","inside","movements","joint_rules","pin_fit","floor_contacts_mm"})
    if scope:
        for key in sorted(changed):
            # Initial completion may bind a missing choice, never replace a locked one.
            # A scoped field is range-checked even on its first assignment.
            if key not in before and key not in scope and (
                    key not in design or old["state"] == "NEEDS_INPUT"):
                continue
            require(key in scope, "Outside the recorded correction scope: " + key)
            low, high = scope[key]
            value = after.get(key,{}).get("value")
            require(value is not None and low <= value <= high, "Outside the authorized range: " + key)
    for key in ("load_N","payload_N","deflection_limit_mm"):
        if key in before and key in changed:
            prior = before[key]["value"]
            candidate = after.get(key,{}).get("value")
            require(candidate is not None and (candidate <= prior if key=="deflection_limit_mm" else candidate >= prior),
                    "Cannot relax a service requirement: "+key)
    if not changed:
        return
    checks = {(row["area"],row["target"],row["metric"]):row for row in proposal.report["checks"]}
    for prior in report["checks"]:
        if prior["status"] != "FAIL" or prior["area"] == "evidence":
            continue
        row = checks.get((prior["area"],prior["target"],prior["metric"]))
        require(row,"Retained failed revision. Candidate dropped a failed check: "+prior["metric"])
        if row["status"] == "INCOMPLETE":
            missing = ", ".join(str(v) for v in row.get("missing",[]))
            raise ValueError("Retained failed revision. Candidate cannot recheck "+row["target"]+
                             " "+row["metric"]+". Supply evidence or compare another design. Missing: "+missing)
