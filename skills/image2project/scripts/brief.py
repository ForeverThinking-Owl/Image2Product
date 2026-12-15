"""Interpret user intent before any calculation or journal mutation."""
import re
from decimal import Decimal
from i2p_math.contracts import require
import edit_scope as project_request
import brief_constraints as project_constraints
from edit_scope import LINK, NUMBER, UNIT, millimetres
from i2p_domain import project_appearance as appearance
from i2p_domain.design_facts import apply_facts

DIM = dict(width=r"宽(?:度)?|\bwidth", height=r"高(?:度)?|\bheight", depth=r"深(?:度)?|\bdepth")
COUNT = r"(\d+|[零一二两三四五六七八九十])"
COLORS = {"暖白": "Warm white", "哑光白": "Matte white", "浅木纹": "Light wood", "原木色": "Natural wood",
          "深木纹": "Dark wood", "白色": "White", "黑色": "Black", "灰色": "Grey",
          "warm white": "Warm white", "light wood": "Light wood", "black": "Black", "white": "White"}


# Require axis order and unit for compact triples. Expand before resolving
# scope so existing negation, unit, part and preservation checks still apply.
JOIN = r"\s*[×x*]\s*"
TRIPLE = re.compile(r"(?:(宽深高|宽" + JOIN + "深" + JOIN + "高|w" + JOIN + "d" + JOIN + r"h)\s*[:：=]?\s*)?"
                    + NUMBER + JOIN + NUMBER + JOIN + NUMBER +
                    r"\s*(mm|cm|毫米|厘米|公分|米|m)?(?![\d.a-z])", re.I)
STORAGE = re.compile(r"书柜|书架|储物柜|置物架|\b(?:bookcase|bookshelf|shelving)\b", re.I)


def expand_size(text):
    def expand(match):
        order, width, depth, height, unit = match.groups()
        require(order and unit, "Specify the dimension order and unit, e.g. W x D x H 900 x 350 x 1260 mm.")
        return " ".join(k+v+unit for k,v in zip(("宽","深","高"),(width,depth,height)))
    text = TRIPLE.sub(expand,text)
    # Reject leftover triples and intervals before the scalar parser can take
    # their first endpoint as the requested dimension.
    unit = r"(?:mm|cm|毫米|厘米|公分|米|m)"
    require(not re.search(r"\d\s*"+unit+r"?\s*[×x*]\s*\d",text,re.I),
            "Specify axis labels and one shared unit, e.g. W x D x H 900 x 350 x 1260 mm.")
    require(not re.search(r"\d\s*"+unit+r"?\s*[-~～–至]\s*\d",text,re.I),
            "Specify one nominal dimension. Supply authorized test intervals separately in correction_scope.")
    require(not re.search(r"(?:[零〇一二两三四五六七八九十百千万半]\s*(?:毫米|厘米|公分|米)|\d米[\d零一二两三四五六七八九半])",text),
            "Use decimal dimensions with units, e.g. 1.2 m.")
    # Postfix axes such as 1.2米宽. Ignore the next label in 宽900mm高1800mm.
    postfix = re.compile(r"(?<![\d.])"+NUMBER+r"\s*("+unit+r")\s*([宽深高])(?!度|"+LINK+r"-?\d)",re.I)
    return postfix.sub(lambda m: m[3]+m[1]+m[2],text)


def count(v):
    return int(v) if v.isdigit() else "零一二三四五六七八九十".index(v.replace("两", "二"))


def extract(text):
    """Standalone extraction cannot resolve named parts without a project."""
    active,_,_ = project_request.prepare(expand_size(text),{}, {}, {})
    return global_values(active)


# A load is accepted only when the entire quantity has an explicit per-shelf basis.
WEIGHT = r"(?:kg|公斤|千克|牛顿|n(?![a-z])|磅|斤|克|吨|lbs?\b|g\b|kn\b)"
PER_SHELF = re.compile(
    r"(?:每(?:一)?(?:层(?:板)?|块(?:层板|隔板))|(?:each|per)\s+shelf\b)\s*"
    r"(?:均布|均匀|承受|承重|总载荷|总荷载|总负载|载荷|荷载|负载|放置|放|书籍|重量|载重|"
    r"装|书|含自重|包括自重|total load|payload|load|holds?|books|\s)*"
    +LINK+NUMBER+r"\s*(kg\b|kg(?=[\u4e00-\u9fff])|公斤|千克|牛顿|n(?![a-z]))",re.I)


def loads(line,put):
    uncovered = PER_SHELF.sub(" ",line)
    for clause in re.split(r"[，,。;；\n]",uncovered):
        if re.search(r"(?:[\d零一二两三四五六七八九十百半]+)\s*"+WEIGHT,clause,re.I) or re.search(
                r"自重|总载荷|总荷载|整柜(?:承重|负载)|total load",clause,re.I):
            raise ValueError("Unresolved load: "+clause.strip()[:120]+
                             ". Specify each shelf's payload or total load including self weight. No automatic allocation.")
    for m in PER_SHELF.finditer(line):
        field = "load_N" if re.search(r"总|含自重|包括自重|total",m[0],re.I) else "payload_N"
        put(field,float(Decimal(m[1])*(Decimal("9.80665") if m[2].lower() in ("kg","公斤","千克") else 1)))


def extract_finishes(line, colors, original=""):
    """Keep the original scope labels for compatible projects. Scope a finish to one face when named."""
    records,labels = {},{}
    last = None
    for section in re.split(r"[，,。;；\n]|(?=里面|内部|内侧|外面|外部|外侧|inside|outside)",line):
        section = section.strip()
        if not section:
            continue
        patch = appearance.describe(section)
        match = re.search(r"([a-z][a-z0-9_]*)\s*(?:[.]([xyz]_(?:min|max)|band)|(上表面|下表面|正面|背面|封边))",section)
        if match:
            suffix = match[2] or {"上表面":"z_max","下表面":"z_min","正面":"y_min","背面":"y_max","封边":"band"}[match[3]]
            ident = re.search(r"(?<![a-z0-9_])"+match[1]+r"(?=\s*(?:[.]|上表面|下表面|正面|背面|封边))",original,re.I)
            name = ident[0] if ident else match[1]
            target = (name.upper() if re.fullmatch("[ahbs][0-9]{2}",match[1]) else name)+"."+suffix
        elif re.search("封边|edge band",section):
            target = "edge"
        elif re.search("五金|hardware",section):
            target = "hardware"
        elif re.search("里面|内部|内侧|inside",section):
            target = "inside"
        elif re.search("外面|外部|外侧|outside",section):
            target = "outside"
        else:
            target = last if last and "preset" not in patch and "color" not in patch else "outside"
        if patch:
            last = target
            if target in ("inside","outside") and "preset" in patch:
                label = next((v for k,v in colors.items() if k in section and appearance.describe(v).get("preset")==patch["preset"]),
                             appearance.PALETTE[patch["preset"]]["name"])
                if patch.get("roughness")==.8 and "matte" not in label.lower():
                    label += " matte"
                require(target not in labels or labels[target]==label,"Conflicting finish scope")
                labels[target] = label
                patch.pop("preset")
                if patch.get("roughness")==.8:
                    patch.pop("roughness")
            if patch:
                records.setdefault(target,{}).update(patch)
    if records:
        labels["finishes"] = records
    return labels


def policy_text(line):
    changes = {}
    for key,pattern in (("kerf_mm","锯缝|kerf"),("trim_mm","修边|trim"),("allowance_mm","单边加工余量|allowance per side")):
        for m in re.finditer(r"(?:"+pattern+r")\s*(?:改为|改成|为|=|to)?\s*(\d+(?:\.\d+)?)\s*(?:毫米|mm)",line):
            require(key not in changes or changes[key]==float(m[1]),"Conflicting cutting inputs")
            changes[key] = float(m[1])
    if re.search("利用率优先|优先利用率|yield first",line):
        changes["objective"]="YIELD"
    if re.search("成本优先|优先成本|cost first",line):
        require("objective" not in changes,"Conflicting stock objectives")
        changes["objective"]="COST"
    return changes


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
                      ("deflection_limit_mm",r"(?:最大允许|允许最大|允许|最大)挠度(?:不超过|≤|<=)?|挠度(?:上限|限值|不超过|≤|<=)|deflection limit")):
        for m in re.finditer("(?:"+word+")"+LINK+NUMBER+UNIT, line):
            put(key, millimetres(*m.groups()))
    for m in re.finditer(NUMBER+UNIT+r"\s*(?:厚的?)?(背板|封边(?:带)?|厚板|厚层板)", line):
        n, unit, kind = m.groups()
        put("back_mm" if kind == "背板" else "band_mm" if "封边" in kind else "thickness_mm", millimetres(n, unit))
    for m in re.finditer(COUNT+r"\s*(?:块|个)?(?:固定|活动|可调|可拆)?(层板|隔板|格|shelves\b|openings\b)", line):
        put("dividers", count(m[1])-(m[2] in ("格", "openings")))
    for m in re.finditer(r"(?:层板|隔板|shelves)"+LINK+COUNT+r"\s*块", line):
        put("dividers", count(m[1]))
    loads(line,put)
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
    data.update(extract_finishes(line,COLORS,text))
    cutting = policy_text(line)
    if cutting:
        data["cutting"] = cutting
    return data


def merge(previous, text, changes, observations, revision, experience=None, *, parts=None, intent=None,
          proposal_policy):
    supplied = set(changes) if isinstance(changes,dict) else set()
    text,changes = project_constraints.extract(expand_size(text),changes,previous,parts or {})
    text,changes,protected = project_request.prepare(text,changes,observations,parts or {})
    facts = previous
    pattern = r"(增加|新增|添加|加上|多加|加|减少|减去|去掉|移除|删掉|删除|拿掉|减)\s*"+COUNT+r"\s*(?:块|个|片)?\s*(?:固定|活动|可调)?(?:层板|隔板|搁板)"
    matches = list(re.finditer(pattern,text))
    require(len(matches)<=1,"Specify one resulting shelf count.")
    relative = matches[0] if matches else None
    if relative:
        require("dividers" in facts,"Specify the resulting divider count")
        require(not re.search(r"不|勿|禁止|别", text[:relative.start()].split("，")[-1]),"Confirm the shelf count.")
        step = count(relative[2])*(1 if relative[1] in ("增加","新增","添加","加上","多加","加") else -1)
        text = text[:relative.start()]+" "+text[relative.end():]
    require(not re.search(r"[一二两三四五六七八九十百]{2,}\s*(?:块|个|片)?(?:固定|活动|可调)?(?:层板|隔板|搁板)",text),
            "Use digits for multi-character shelf counts.")
    parsed = global_values(text)
    if not previous and "purpose" not in changes and "purpose" not in observations and "members" not in changes:
        product = STORAGE.search(text)
        if product and parsed.get("construction") != "sheet":
            if parsed.get("purpose") in (None, "储物"):
                parsed["purpose"] = product[0].lower()
    if "finishes" in parsed and parts and any("." in k for k in parsed["finishes"]):
        require(set(parsed)=={"finishes"} and not changes and not observations,
                "Keep face edits separate from other edits.")
        protected.update(("dividers","outside","inside",*project_request.AXES))
    if ("payload_N" in parsed or "load_N" in parsed) and "dividers" in facts:
        require(parsed.get("dividers",changes.get("dividers",facts["dividers"]["value"])) and
                not (relative and facts["dividers"]["value"]+step<=0), "Specify the shelf receiving the load.")
    if relative:
        require("dividers" not in parsed,"Use one divider count")
        parsed["dividers"] = facts["dividers"]["value"]+step
    if "other_values" in protected and "part_sizes" not in changes:
        # Only explicitly requested dimensions may change. Do not let a host
        # patch or an observation extend "keep everything else unchanged".
        require(not observations and supplied<=parsed.keys() and parsed.keys()<=project_request.AXES.keys(),
                "Specify the dimensions to change separately from other edits.")
        protected.update(project_request.AXES.keys()-parsed.keys())
    require(not protected.intersection(parsed),"Conflicting change and preservation request")
    if "unchanged" in protected and parsed:
        raise ValueError("Separate the requested change from the values to preserve.")
    if intent is not None:
        intent.update(requested={**parsed,**changes},protected=sorted(protected))
        intent["text_fields"] = sorted(parsed.keys() | (changes.keys()-supplied))
    previous = {k: dict(v, basis="LEGACY_UNVERIFIED") if v["basis"] == "USER" else v
                for k,v in previous.items()}
    return apply_facts(previous,parsed,changes,observations,revision,experience,
                       reported_basis="HOST_REPORTED",
                       parts=parts,proposal_policy=proposal_policy)
