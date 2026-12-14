"""Bounded bilingual intent intake. Only explicit facts and reversible proposals enter the design."""
import re
from copy import deepcopy
from decimal import Decimal
from i2p_math.contracts import finite, integer, require
from . import project_request
from .project_request import LINK, NUMBER, UNIT, millimetres
from . import project_appearance as appearance, project_stock
from .discovery import _fields, _name

DIMS = ("width", "height", "depth")
UNITS = {k+"_mm": "mm" for k in (*DIMS, "thickness", "band", "back", "deflection_limit")}
UNITS.update({k+"_limit_mm": "mm" for k in DIMS})
UNITS.update(dividers="count", sides="count", top="flag", bottom="flag", load_N="N", payload_N="N",
             material="description", outside="finish", inside="finish", future="note", holes="features", members="panels", pin_fit="joint_spec", construction="feature",purpose="use")
UNITS.update(drawing_tolerances="mm_pm",finishes="surface",joint_service="per_position",joint_rules="overrides", movements="motion", slots="features", front="hinged_overlay",
             divider_mount="mount",installation="scenario",inspection_limits="mm_pm")
UNITS["part_sizes"] = "mm_by_part"
UNITS.update(dict.fromkeys(project_stock.FIELDS,"planning"))
LIMITS = {k: (1, 10000) for k in UNITS if k.endswith("_mm")}
LIMITS.update(thickness_mm=(1, 150), back_mm=(0, 150), band_mm=(0, 20),
              load_N=(0.000001, 1e7), payload_N=(0.000001,1e7), deflection_limit_mm=(0.001, 1000))
DIM = dict(width=r"宽(?:度)?|\bwidth", height=r"高(?:度)?|\bheight", depth=r"深(?:度)?|\bdepth")
COUNT = r"(\d+|[零一二两三四五六七八九十])"
COLORS = {"暖白": "Warm white", "哑光白": "Matte white", "浅木纹": "Light wood", "原木色": "Natural wood",
          "深木纹": "Dark wood", "白色": "White", "黑色": "Black", "灰色": "Grey",
          "warm white": "Warm white", "light wood": "Light wood", "black": "Black", "white": "White"}


def count(v):
    return int(v) if v.isdigit() else "零一二三四五六七八九十".index(v.replace("两", "二"))


def validate(key, value):
    if key=="inspection_limits":
        from .project_quality import limits
        return limits(value)
    if key=="installation":
        from .project_installation import validate as installation
        return installation(value)
    if key in project_stock.FIELDS:
        return project_stock.validate(key,value)
    if key=="drawing_tolerances":
        from .project_drawings import tolerances
        return tolerances(value)
    if key=="finishes":
        return appearance.validate(value)
    if key in ("joint_service","joint_rules","movements","slots","front","divider_mount"):
        from .project_fittings import validate as feature
        return feature(key,value)
    if key in LIMITS:
        return finite(value, key, *LIMITS[key])
    if key in ("top", "bottom"):
        require(isinstance(value, bool), "Expected a flag")
    elif key in ("dividers", "sides"):
        return integer(value, key, 0, 10 if key == "dividers" else 2)
    elif key == "construction":
        require(value in ("spans", "sheet"), "Expected spans or sheet")
    elif key == "pin_fit":
        _fields(value, ("source","hole_mm","pin_mm","hole_pm_mm","pin_pm_mm","clearance_mm"), (), "pin limits")
        _name(value["source"], "fit source", 240)
        for k in ("hole_mm","pin_mm","hole_pm_mm","pin_pm_mm"):
            finite(value[k],k,0,1000)
        limits = value["clearance_mm"]
        require(isinstance(limits,list) and len(limits)==2 and
                finite(limits[0]) <= finite(limits[1]), "Invalid fit limits")
    elif key == "members":
        from .project_structure import custom
        custom(value)
        return sorted(value, key=lambda x:x["id"])
    elif key == "holes":
        require(isinstance(value, list) and len(value) <= 64, "Expected up to 64 hole declarations")
        ids = set()
        for h in value:
            _fields(h, ("id", "part", "u_mm", "v_mm", "diameter_mm", "depth_mm", "source"), (), "bore")
            for name in ("id", "part"):
                require(isinstance(h[name], str) and re.fullmatch("[A-Za-z][A-Za-z0-9_]{0,38}", h[name]),
                        "Invalid part or feature identifier")
            require(h["id"] not in ids, "Duplicate bore ID")
            ids.add(h["id"])
            _name(h["source"], "hole source", 240)
            for name in ("u_mm", "v_mm", "diameter_mm", "depth_mm"):
                finite(h[name], name, 0 if name in ("u_mm", "v_mm") else 1e-6, 10000)
    else:
        _name(value, key, 180)
    return value


def extract(text):
    """Standalone extraction cannot resolve named parts without a project."""
    active,_,_ = project_request.prepare(text,{}, {}, {})
    return global_values(active)


def global_values(text):
    data = {}

    def put(key, value):
        require(key not in data or data[key] == value, "Conflicting values for "+key)
        data[key] = value

    line = text.lower().strip()
    future = re.search(r"(?:以后|将来|未来|后续可能|later\b|in future\b)[^，,。;；\n]*", line)
    if future:
        put("future", future.group())
        line = line[:future.start()]+" "+line[future.end():]
    line = re.sub(r"(封边|板厚|宽度?|高度?|深度?)\s*(?:由|从)\s*\d+(?:\.\d+)?\s*(?:mm|毫米)?\s*(?=改为|改成|调整为)",r"\1",line)
    line = re.sub(COUNT+r"块(?:固定)?(层板|隔板)(?=改为|改成|调整为)",r"\2",line)
    for dim, word in DIM.items():
        pattern = r"(空间|墙边|可用|最大|限制|上限|最多|不超过|maximum\s*|max\s*)?\s*(?:"+word+r")\s*(最多|不能超过|不超过|限制|上限|≤|<=|至多|最大|at most)?"+LINK+NUMBER+UNIT
        for m in re.finditer(pattern, line):
            before, after, n, unit = m.groups()
            put(dim+("_limit_mm" if before or after else "_mm"), millimetres(n, unit))
    for key, word in (("back_mm",r"背板|back panel"), ("band_mm", r"封边(?:带)?|edge band(?:ing)?"),
                      ("thickness_mm", r"(?:^|[，,。；; ])厚度|(?<!背)(?<!门)板厚(?:度)?|(?:侧板|层板|顶底板|板材)(?:均|都)?厚|thickness"),
                      ("deflection_limit_mm",r"(?:允许|最大)挠度|挠度(?:上限|限值|不超过)|deflection limit")):
        for m in re.finditer("(?:"+word+")"+LINK+NUMBER+UNIT, line):
            put(key, millimetres(*m.groups()))
    for m in re.finditer(NUMBER+UNIT+r"\s*(?:厚的?)?(背板|封边(?:带)?|厚板|厚层板)", line):
        n, unit, kind = m.groups()
        put("back_mm" if kind == "背板" else "band_mm" if "封边" in kind else "thickness_mm", millimetres(n, unit))
    for m in re.finditer(COUNT+r"\s*(?:块|个)?(?:固定|活动|可调|可拆)?(层板|隔板|格|shelves\b|openings\b)", line):
        put("dividers", count(m[1])-(m[2] in ("格", "openings")))
    for m in re.finditer(r"(?:层板|隔板|shelves)"+LINK+COUNT+r"\s*块", line):
        put("dividers", count(m[1]))
    for m in re.finditer(r"(?:每层(?:板)?|均布|总载荷|total load|load)\s*(?:均布|总|载荷|承重|荷载|负载|放|重量|载重|load)*"+LINK+NUMBER+r"\s*(kg|公斤|千克|牛顿|n(?![a-z]))", line):
        field = "load_N" if "总" in m[0] or "total" in m[0] else "payload_N"
        put(field, float(Decimal(m[1])*(Decimal("9.80665") if m[2] in ("kg","公斤","千克") else 1)))
    for word, value in ((r"活动层板|可调层板|可拆层板|层板托|removable shelves|adjustable shelves","REMOVABLE"),
                        (r"固定层板|fixed shelves","FIXED")):
        if re.search(word,line):
            put("divider_mount",value)
    for word,value in ((r"左开门|左铰链|左侧铰接|left hinged|left-hinged","LEFT"),
                       (r"右开门|右铰链|右侧铰接|right hinged|right-hinged","RIGHT"),
                       (r"去掉门板|去掉前板|不要门板|remove front","NONE")):
        if re.search(word,line):
            put("front",value)
    if re.search(r"层板(?:改为|改成|换成|采用)(?:活动|可拆|可调)",line):
        put("divider_mount","REMOVABLE")
    if re.search(r"层板(?:改为|改成|换成|采用)固定",line):
        put("divider_mount","FIXED")
    if re.search(r"取消层板|去掉层板|不要层板|无层板",line):
        put("dividers",0)
    if re.search(r"无背板|不要背板|去掉背板|no back", line):
        put("back_mm", 0)
    if re.search(r"不封边|去掉封边|no band", line):
        put("band_mm", 0)
    use = re.search(r"主要放书|收纳|储物|放置书|store books|storage",line)
    if use:
        put("purpose", use.group())
    if re.search(r"板式|panel construction|span layout",line):
        put("construction","spans")
    if re.search(r"单块板|一块平板|single panel", line):
        put("construction","sheet")
        put("sides", 0)
        put("top", True)
        put("bottom", False)
        put("dividers", 0)
    if re.search(r"两侧板|左右侧板|通高侧板|两块侧板|side panels", line):
        put("sides", 2)
    for key, word in (("top", "顶板|顶底板|工作面|台面|worktop"), ("bottom", "底板|顶底板|bottom panel")):
        if re.search(r"(?:无|去掉|不要)(?:"+word+")", line):
            put(key, False)
        elif re.search(word, line):
            put(key, True)
    if re.search("工作面|台面|worktop",line) and "bottom" not in data:
        put("bottom",False)
    for token, kind in (("刨花板|particleboard","particleboard"), ("密度板|mdf","MDF"), ("胶合板|plywood","plywood")):
        if re.search(token, line):
            put("material", kind)
    data.update(appearance.extract(line,COLORS,text))
    cutting = project_stock.policy_text(line)
    if cutting:
        data["cutting"] = cutting
    return data


def merge(previous, text, changes, observations, revision, experience=None, *, parts=None, intent=None):
    text,changes,protected = project_request.prepare(text,changes,observations,parts or {})
    facts = deepcopy(previous)
    relative = re.search(r"(增加|加上|减少|减去|去掉)"+COUNT+r"块(?:固定)?(?:层板|隔板)",text)
    if relative:
        require("dividers" in facts,"Specify the resulting divider count")
        step = count(relative[2])*(1 if relative[1] in ("增加","加上") else -1)
        text = text[:relative.start()]+" "+text[relative.end():]
    parsed = global_values(text)
    if relative:
        require("dividers" not in parsed,"Use one divider count")
        parsed["dividers"] = facts["dividers"]["value"]+step
    require(not protected.intersection(parsed),"Conflicting change and preservation request")
    if "unchanged" in protected and parsed:
        raise ValueError("Separate the requested change from the values to preserve.")
    if intent is not None:
        intent.update(requested={**parsed,**changes},protected=sorted(protected))
    _fields(changes, (), UNITS, "project changes")
    _fields(observations, (), set(UNITS)-set(project_stock.FIELDS)-{"part_sizes","inspection_limits","installation","drawing_tolerances","finishes","holes","slots","joint_rules","joint_service","movements", "load_N","payload_N", "deflection_limit_mm","pin_fit"}, "host observations")
    for kind, values in (("HOST_PROPOSAL", observations), ("USER", parsed), ("USER", changes)):
        # A scope label resets earlier overrides. Apply an accompanying patch last, independent of JSON order.
        for key in sorted(values,key=lambda k:k=="finishes"):
            value = values[key]
            if kind == "HOST_PROPOSAL" and key in facts and facts[key]["basis"] == "USER":
                continue
            if values is changes and key in parsed:
                require(value == parsed[key], "Clarify the conflicting "+key)
            if value is None and values is changes:
                facts.pop(key, None)
                continue
            if key=="part_sizes":
                existing = facts.get(key,{}).get("value",{})
                value = project_request.patch(existing,value)
                for pid,fields in list(value.items()):
                    for name in list(fields):
                        if name not in existing.get(pid,{}) and fields[name]==parts[pid]["size_mm"][project_request.axis(parts[pid],name)]:
                            del fields[name]
                    if not fields:
                        del value[pid]
                if not value:
                    facts.pop(key,None)
                    continue
            else:
                value = validate(key, value)
            if key=="cutting":
                value = dict(facts.get(key,{}).get("value",{}),**value)
            if key in ("inside","outside") and kind=="USER" and "finishes" in facts:
                facts["finishes"]["value"].pop(key,None)
                if not facts["finishes"]["value"]:
                    del facts["finishes"]
            if key=="finishes":
                merged = dict(facts.get(key,{}).get("value",{}))
                for target,patch in value.items():
                    if patch is None:
                        merged.pop(target,None)
                    else:
                        base = {} if "preset" in patch else merged.get(target,{})
                        merged[target] = dict(base,**patch)
                value = validate(key,merged)
            if key in ("load_N","payload_N"):
                other = "load_N" if key=="payload_N" else "payload_N"
                require(other not in parsed and changes.get(other) is None, "Choose one service load basis")
                facts.pop(other,None)
            if key in facts and facts[key]["value"] == value and facts[key]["basis"] == kind:
                continue
            facts[key] = dict(value=value, unit=UNITS[key], basis=kind, source="Turn "+str(revision), revision=revision)
    # Refresh proposals whenever a controlling input changes. Experience never transfers physical evidence.
    facts = {k:v for k,v in facts.items() if v["basis"] in ("HOST_PROPOSAL","USER","EXPERIENCE")}
    if experience and "members" not in facts:
        for k in ("material", "outside", "inside", "thickness_mm", "band_mm"):
            if k in experience["facts"] and k not in facts and k not in changes:
                facts[k] = dict(experience["facts"][k], basis="EXPERIENCE", revision=revision,
                                source=experience["identity"])
    def propose(k,v,why):
        if k not in facts:
            if k in previous and previous[k]["basis"]=="PROPOSAL" and previous[k]["value"]==v:
                facts[k] = previous[k]
                return
            facts[k] = dict(value=v, unit=UNITS[k], basis="PROPOSAL", source=why, revision=revision)
    for dim in DIMS:
        limit = facts.get(dim+"_limit_mm",{}).get("value")
        if limit is not None and "members" not in facts:
            propose(dim+"_mm",limit, "Use the available envelope provisionally. No installation allowance deducted.")
            require(facts[dim+"_mm"]["value"] <= limit, dim+" exceeds the recorded space limit")
    if "members" in facts:
        require("front" not in facts and "divider_mount" not in facts,"Declare movement on explicit members")
        require(not set(facts).intersection(("sides","dividers","top","bottom","back_mm","thickness_mm")),
                "Edit explicit panel dimensions in members")
        propose("band_mm",0,"No edge compensation until selected.")
        return facts
    if "purpose" in facts and facts["purpose"]["value"] in ("主要放书","收纳","储物","放置书","store books","storage"):
        propose("construction","spans","Trial horizontal spans for the requested storage use.")
    if not any(k in facts for k in ("construction","dividers","sides","top","bottom","back_mm","divider_mount","front")):
        return facts
    propose("thickness_mm",18,"Initial stock candidate. Match against the local material catalog.")
    sheet = facts.get("construction",{}).get("value")=="sheet"
    propose("sides",0 if sheet else 2,"Flat sheet." if sheet else "Paired lateral supports proposed for review.")
    single = facts["sides"]["value"] == 0
    propose("top",True,"Proposed upper span.")
    propose("bottom",not single,"Proposed lower span.")
    propose("back_mm",0,"No rear sheet in the current estimate.")
    propose("band_mm",0,"No edge compensation until selected.")
    propose("depth_mm",350,"Initial working depth only. Check available space.")
    if single:
        propose("height_mm",facts["thickness_mm"]["value"],"Flat stock thickness controls height.")
    if "height_mm" in facts and "width_mm" in facts:
        h = facts["height_mm"]["value"]
        propose("dividers", max(0, min(10, round(h/420)-1)) if facts["bottom"]["value"] else 0,
                "Trial subdivision near 420 mm pitch. No service or ergonomic rating.")
    return facts
