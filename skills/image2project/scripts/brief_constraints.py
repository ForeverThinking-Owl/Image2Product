"""Explicit, persistent requirements for a panel study. No permissions inferred from text."""
import re
from library import require
import edit_scope
from i2p_domain.project_constraints import KEY, validate
from workspace_input import BriefConstraints as words

LOCKS = {
    "width_mm":words.WIDTH_PATTERN, "height_mm":words.HEIGHT_PATTERN,"depth_mm":words.DEPTH_PATTERN,
    "material":words.MATERIAL,"thickness_mm":words.THICKNESS,
    "dividers":words.DIVIDERS,"interior_supports":words.SUPPORTS,
    "divider_mount":words.MOUNT
}
PRIORITIES = {words.REDUCE_DEFLECTION:"deflection",words.LESS_DEFLECTION:"deflection",words.DEFLECTION:"deflection","deflection":"deflection",
              words.COST:"cost",words.LOWER_COST:"cost","cost":"cost",words.YIELD:"net_yield","yield":"net_yield",
              words.LESS_PROCESS:"features",words.PROCESS:"features",words.HARDWARE:"hardware",words.BALANCED:"balanced","balanced":"balanced"}
MINIMUM = re.compile(words.CLEARANCE,re.I)
BUDGET = re.compile(words.BUDGET,re.I)


LOCK_DIRECTIVE = re.compile(
    words.LOCK,re.I)
ENVELOPE = re.compile(words.ENVELOPE,re.I)
PRIORITY = re.compile(words.PRIORITY,re.I)
STOCK_PRIORITIES = {
    "YIELD": re.compile(words.YIELD_FIRST,re.I),
    "COST": re.compile(words.COST_FIRST,re.I),
}


def lock_fields(clause):
    """Resolve the entire list or leave it for turn-scoped protection."""
    match = LOCK_DIRECTIVE.fullmatch(clause)
    if not match:
        return set()
    keys = set()
    for token in re.split(words.SEPARATOR,match[1] or match[2],flags=re.I):
        if ENVELOPE.fullmatch(token):
            keys.update(edit_scope.AXES)
            continue
        field = next((k for k,word in LOCKS.items() if re.fullmatch(word,token,re.I)),None)
        if field is None:
            return set()
        keys.add(field)
    return keys


def cutting_policy(line):
    """Recognize stock settings independently of the general design objective."""
    changes = {}
    for key,word in (("kerf_mm",words.KERF),("trim_mm",words.TRIM),("allowance_mm",words.ALLOWANCE)):
        pattern = r"(?:"+word+words.SET_VALUE
        values = {float(m[1]) for m in re.finditer(pattern,line)}
        require(len(values)<=1,"Conflicting cutting inputs")
        if values:
            changes[key] = values.pop()
    for objective,pattern in STOCK_PRIORITIES.items():
        if pattern.search(line):
            require("objective" not in changes,"Conflicting stock objectives")
            changes["objective"] = objective
    return changes


def extract(text,changes,previous,parts):
    """Consume only standalone directives. Ordinary part-edit guards remain turn-scoped."""
    require(isinstance(changes,dict),"Expected project changes")
    active,found,locks = [],{},set()
    def put(key,value):
        require(key not in found or found[key]==value,"Conflicting requirement "+key)
        found[key] = value
    local = "part_sizes" in changes or any(k.upper() in parts for k in edit_scope.PART_CODE.findall(text))
    for raw in re.split(r"[，,。;；\n!！]+",text):
        clause = raw.strip().rstrip(".")
        if not clause:
            continue
        size = MINIMUM.fullmatch(clause)
        cost = BUDGET.fullmatch(clause)
        priority = PRIORITY.fullmatch(clause)
        objective = PRIORITIES.get((priority[1] or priority[2]).strip().lower()) if priority else None
        fields = lock_fields(clause) if not local else set()
        if size:
            width = any(v and v.lower() in (words.WIDTH,"width") for v in size.groups()[:4])
            put("min_clear_width_mm" if width else "min_clear_height_mm",
                edit_scope.millimetres(size[5],size[6].lower()))
        elif cost:
            put("budget",dict(amount=cost[1],currency="CNY" if cost[2] in (words.YUAN,words.CNY) else cost[2].upper()))
        elif fields:
            locks.update(fields)
        elif objective:
            put("objective",objective)
            if any(pattern.fullmatch(clause) for pattern in STOCK_PRIORITIES.values()):
                active.append(clause)
        else:
            require(not re.search(words.CLEAR_DIMENSION,clause,re.I),
                    "Separate minimum clear dimensions with units and budget with currency into individual clauses")
            active.append(clause)
    if not (locks or found or KEY in changes):
        return text,changes
    if KEY in changes and changes[KEY] is None:
        require(not locks and not found,"Conflicting reset and requirements")
        return text,changes
    prior = previous.get(KEY,{}).get("value",{})
    patch = validate(changes[KEY]) if KEY in changes else {}
    for k,v in found.items():
        require(k not in patch or patch[k]==v,"Conflicting requirement "+k)
    if locks:
        require("locked" not in patch or locks<=set(patch["locked"]),"Conflicting locks")
        patch["locked"] = sorted(locks.union(patch.get("locked",prior.get("locked",[]))))
    return "，".join(active),dict(changes,design_constraints=validate({**prior,**patch,**found}))
