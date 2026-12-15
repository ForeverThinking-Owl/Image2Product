"""Desktop layout decisions. Host values stay provisional until explicitly confirmed."""
from i2p_domain.contracts import require

STORAGE_PRODUCTS = {"书柜","书架","储物柜","置物架","bookcase","bookshelf","shelving"}
STORAGE_USES = STORAGE_PRODUCTS | {"主要放书","收纳","储物","放置书","store books","storage"}
LAYOUT_FIELDS = {"construction","dividers","sides","top","bottom","back_mm","divider_mount","front"}


def proposal_policy(facts, propose, host_mode=False):
    """Resolve incompatible host instructions before a partial layout can become geometry."""
    layout = ("construction", "sides", "top", "bottom", "dividers", "back_mm", "interior_supports", "front")
    if host_mode or any(facts.get(k, {}).get("basis") == "HOST_PROPOSAL" for k in layout):
        v = {k: f["value"] for k, f in facts.items()}
        if v.get("construction") == "sheet":
            flat = dict(sides=0, top=True, bottom=False, dividers=0, back_mm=0, interior_supports=0, front="NONE")
            for key, value in flat.items():
                require(key not in v or v[key] == value, "Single sheet conflicts with " + key)
            require("height_mm" not in v or "thickness_mm" not in v or v["height_mm"] == v["thickness_mm"],
                    "Single sheet height must equal thickness")
        elif v.get("construction") == "spans":
            require(v.get("sides") != 0, "Spans require side supports")
    if host_mode:
        return
    for axis in ("width","height","depth"):
        limit = facts.get(axis+"_limit_mm",{}).get("value")
        if limit is not None:
            propose(axis+"_mm",limit,"Use the available envelope provisionally. No installation allowance deducted.")
    required = {"sides","top","bottom","dividers","thickness_mm","back_mm","band_mm","width_mm","depth_mm","height_mm"}
    if required.issubset(facts):
        return
    if facts.get("purpose",{}).get("value") in STORAGE_USES:
        propose("construction","spans","Trial horizontal spans for the requested storage use.")
    if not LAYOUT_FIELDS.intersection(facts):
        return
    sheet = facts.get("construction",{}).get("value") == "sheet"
    if not sheet and facts.get("purpose",{}).get("value") in STORAGE_PRODUCTS:
        propose("width_mm",800,"Concept width only. Confirm available width and installation clearance.")
        propose("height_mm",1680,"Concept height only. Confirm reach, clearance and anchoring conditions.")
    propose("thickness_mm",18,"Initial stock candidate. Match against the local material catalog.")
    propose("sides",0 if sheet else 2,"Flat sheet." if sheet else "Paired lateral supports proposed for review.")
    flat = facts["sides"]["value"] == 0
    for key,value,source in (
        ("top", True, "Proposed upper span."),
        ("bottom", not flat, "Proposed lower span."),
        ("back_mm", 0, "No rear sheet in the current estimate."),
        ("band_mm", 0, "No edge compensation until selected."),
        ("depth_mm", 350, "Initial working depth only. Check available space."),
    ):
        propose(key,value,source)
    if flat:
        propose("height_mm",facts["thickness_mm"]["value"],"Flat stock thickness controls height.")
    if "width_mm" in facts and "height_mm" in facts:
        count = round(facts["height_mm"]["value"]/420)-1 if facts["bottom"]["value"] else 0
        propose("dividers",max(0,min(10,count)),
                "Trial subdivision near 420 mm pitch. No service or ergonomic rating.")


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


def comparison_choices(scope, supplied, objective):
    """Pick reversible trials only. The quantitative engine checks and ranks them."""
    if not scope or objective == "stability_margin_mm":
        return supplied
    if supplied:
        for key,values in supplied.items():
            require(key in scope, "Alternative outside the recorded correction scope: "+key)
            low, high = scope[key]
            require(all(low <= v <= high for v in values), "Alternative outside the authorized range: "+key)
        return supplied
    # Two endpoints plus the unchanged option on each axis stay inside the 16-case limit.
    # Additional axes require explicit choices. A partial sample is never an infeasibility proof.
    axes = sorted(scope)[:2]
    return {key: list(dict.fromkeys(scope[key])) for key in axes}


def protect_revision(old, report, proposal, scope):
    """Check the resolved candidate before publishing a page, review or HEAD."""
    before = old["product_ir"]["facts"]
    after = proposal.design["product_ir"]["facts"]
    changed = {k for k in before.keys() | after.keys()
               if before.get(k,{}).get("value") != after.get(k,{}).get("value")}
    design = changed & (LAYOUT_FIELDS | {"material","width_mm","height_mm","depth_mm","thickness_mm",
                        "band_mm","interior_supports","members","part_sizes","holes","slots","finishes",
                        "outside","inside","movements","joint_rules","pin_fit"})
    if scope:
        for key in sorted(changed):
            if key not in design and key not in before:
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
