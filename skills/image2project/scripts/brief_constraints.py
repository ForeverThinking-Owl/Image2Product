"""Explicit, persistent requirements for a panel study. No permissions inferred from text."""
import re
from i2p_math.contracts import require
import edit_scope
from i2p_domain.project_constraints import KEY, validate

LOCKS = {
    "width_mm":r"宽度?|width", "height_mm":r"高度?|height","depth_mm":r"深度?|depth",
    "material":r"材料|材质|板材|material","thickness_mm":r"板厚|thickness",
    "dividers":r"层板数量|层数|shelf count","interior_supports":r"中撑|竖隔板|interior supports",
    "divider_mount":r"层板安装方式|shelf mounting"
}
PRIORITIES = {"降低挠度":"deflection","减少挠度":"deflection","挠度":"deflection","deflection":"deflection",
              "成本":"cost","降低成本":"cost","cost":"cost","板材利用率":"net_yield","yield":"net_yield",
              "减少加工":"features","加工量":"features","五金数量":"hardware","均衡":"balanced","balanced":"balanced"}
MINIMUM = re.compile(r"(?:(?:每格|单格)?净(宽|高)(?:度)?\s*(?:至少|不少于|不小于|不低于|不得小于|≥|>=)|"
                     r"最小净(宽|高)|minimum clear (width|height)|clear (width|height)\s*(?:at least|>=|≥))"
                     r"\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|公分|米)",re.I)
BUDGET = re.compile(r"(?:直接成本|成本预算|预算|direct cost|budget)\s*(?:上限|不超过|不得超过|最多|at most|<=|≤)?"
                    r"\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(元|人民币|[A-Z]{3})",re.I)


LOCK_DIRECTIVE = re.compile(
    r"(?:(?:请)?(?:保持|维持|锁定|不改变|不要改变|keep |preserve |lock )(.+?)"
    r"(?:不变|不动| unchanged)?|(.+?)(?:保持不变|不变|不动| unchanged))",re.I)
ENVELOPE = re.compile(r"外形尺寸|外部尺寸|整体尺寸|尺寸|外形|envelope|(?:overall )?dimensions",re.I)
PRIORITY = re.compile(r"(?:优先|prioritize )(.+)|(.+?)(?:优先| first)",re.I)
STOCK_PRIORITIES = {
    "YIELD": re.compile(r"利用率优先|优先利用率|yield first",re.I),
    "COST": re.compile(r"成本优先|优先成本|cost first",re.I),
}


def lock_fields(clause):
    """Resolve the entire list or leave it for turn-scoped protection."""
    match = LOCK_DIRECTIVE.fullmatch(clause)
    if not match:
        return set()
    keys = set()
    for token in re.split(r"\s*(?:和|及|与|、| and )\s*",match[1] or match[2],flags=re.I):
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
    for key,word in (("kerf_mm","锯缝|kerf"),("trim_mm","修边|trim"),("allowance_mm","单边加工余量|allowance per side")):
        pattern = r"(?:"+word+r")\s*(?:改为|改成|为|=|to)?\s*(\d+(?:\.\d+)?)\s*(?:毫米|mm)"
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
            width = any(v and v.lower() in ("宽","width") for v in size.groups()[:4])
            put("min_clear_width_mm" if width else "min_clear_height_mm",
                edit_scope.millimetres(size[5],size[6].lower()))
        elif cost:
            put("budget",dict(amount=cost[1],currency="CNY" if cost[2] in ("元","人民币") else cost[2].upper()))
        elif fields:
            locks.update(fields)
        elif objective:
            put("objective",objective)
            if any(pattern.fullmatch(clause) for pattern in STOCK_PRIORITIES.values()):
                active.append(clause)
        else:
            require(not re.search(r"净[宽高]|clear (?:width|height)|预算|budget",clause,re.I),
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
