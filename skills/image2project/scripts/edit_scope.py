"""Bounded project edits. Resolve scope before extracting any global design values."""
import re
from decimal import Decimal

from library import require
from panel_contract import AXES
from i2p_domain.project_appearance import describe

NUMBER = r"(-?\d+(?:\.\d+)?)"
UNIT = r"\s*(mm|cm|毫米|厘米|公分|米|m(?![a-z]))?"
LINK = r"\s*(?:(?:[为是约取到:=：]|调整为|调整到|调到|调为|改成|改为|改到|设为|设置为|厚度?|仍为|is\b|to\b|of\b)\s*){0,3}"
FIELDS = {"thickness_mm":r"加厚|减薄|板厚(?:度)?|厚度?|thickness", "depth_mm":r"深度?|depth",
          "width_mm":r"宽度?|width", "height_mm":r"高度?|height"}
DIMENSIONS = {**FIELDS, "back_mm":r"背板|back panel", "band_mm":r"封边|edge band"}
NEGATIVE = re.compile(r"不要|不用|(?<![识分区特类])别|不得|禁止|不许|无需|不再|不改|不去掉|不删除|不取消|不增加|不减少|"
                      r"\b(?:do not|don't|never|not)\b", re.I)
KEEP = re.compile(r"不动|不变|保持|维持|不调整|不修改|保留原|\b(?:unchanged|keep|preserve)\b",re.I)
# A negative presence request explicitly removes a component. A negated
# action such as 'do not remove' must never reach the removal parser.
REMOVE = re.compile(r"^不要(?:背板|层板|顶板|底板|门板|顶底板)$")
GUARD = re.compile(r"^(?:其他|其余|其它|柜体|整体|外形|总尺寸|其他尺寸|其余尺寸|其他板件|其余板件|"
                   r"总深度?|总高度?|总宽度?)(?:保持)?(?:不变|不动|不改)$|^(?:keep )?(?:everything else|"
                   r"other parts|overall (?:depth|width|height)|envelope) unchanged$", re.I)
# Scope retention to its own clause. Do not split decimal points or part
# face names such as H03.z_max.
CLAUSES = re.compile(r"[，,。;；、\n!！]+|\.(?=\s|$)|"
                     r"\band\s+(?=(?:keep|preserve)\b)|(?:并且|并|同时)(?=保持|维持)",re.I)
KEEP_REST = re.compile(r"(?:do not|don't) change anything else|(?:keep )?(?:everything else|"
                       r"(?:all )?other dimensions) unchanged|(?:其他|其余|其它)(?:尺寸)?(?:保持)?(?:不变|不动|不改)",re.I)
PART_CODE = re.compile(r"(?<![a-z0-9_])[a-z][a-z0-9_]*\d+(?![a-z0-9_])",re.I)
SCOPE = re.compile(r"(?:只|仅|单独)(?:改|调整|修改|把|将|对)?\s*(?:第|这块|该|层板|侧板|顶板|底板|隔板)|"
                   r"(?:层板|侧板|顶板|底板|隔板|门板)的?(?:板厚|厚度|宽度?|深度?|高度?)|"
                   r"\b(?:shelf|divider|side panel|shelves)\s+(?:depth|thickness|width|height)\b",re.I)


def millimetres(n, unit):
    unit = (unit or "").lower()
    scale = 1000 if unit in ("m", "米") else 10 if unit in ("cm", "厘米", "公分") else 1
    return float(Decimal(n)*scale)


# Both the scope guard and the finish parser must resolve the same face.
FACE_NAMES = {"上表面":"z_max","下表面":"z_min","正面":"y_min","背面":"y_max","封边":"band"}
FACE = re.compile(r"(?<![a-z0-9_])([a-z][a-z0-9_]*)\s*(?:[.]([xyz]_(?:min|max)|band)|("
                  +"|".join(FACE_NAMES)+r"))(?![a-z0-9_]|\s*\d)",re.I)
LOCAL_PREFIX = (r"(?:(?:请|只|仅|单独|把|将|修改|改|调整|设置|板件|部件|"
                r"please\b|only\b|change\b|set\b|part\b|panel\b)\s*)*")
LOCAL_SIZE = r"\s*(?:的|'s)?\s*("+"|".join(FIELDS.values())+")"+LINK+NUMBER+UNIT
METRIC = {"mm","cm","m"}
NEXT_WORD = {"height","depth","width","thickness","back","edge","with","and","by","x",
             "max","maximum","shelves","panel","fixed","outside","inside"}


def check_units(text):
    require(not re.search(r"\d\s*(?:英寸|英尺|寸|尺|公厘|分米|微米|公里|公尺|厘米米|公分米|inches|inch|in\b|ft\b|feet|dm\b|km\b|[″\"])",
                          text,re.I), "Use mm, cm or m for dimensions")
    for match in MEASURE.finditer(text):
        tail = text[match.end():]
        suffix = tail.lstrip()
        unit = re.match(r"[a-z]+",suffix,re.I)
        if unit:
            token = unit[0].lower()
            require(token in METRIC or (tail!=suffix and token in NEXT_WORD),
                    "Unsupported dimension unit. Use mm, cm or m.")
        require(not re.match(r"[./,]\d|[eE][+-]?\d|[%′']",suffix),"Ambiguous dimension. Use one decimal value.")


def local_size(clause, pid):
    match = re.fullmatch(LOCAL_PREFIX+re.escape(pid)+LOCAL_SIZE,clause,re.I)
    require(match,"Use one explicit part ID and a supported dimension, e.g. H03 depth 330 mm.")
    label,number,unit = match.groups()
    return {pid:{field_name(label):millimetres(number,unit)}}


LABEL = "(?:"+"|".join(DIMENSIONS.values())+")"
MEASURE = re.compile(LABEL+LINK+NUMBER,re.I)
TRANSITION = re.compile("("+LABEL+r")\s*(?:由|从|from\b)\s*"+NUMBER+UNIT+
                        r"\s*(?:改为|改成|改到|调整为|调整到|调到|调为|变为|变成|到|至|to\b)\s*"+
                        NUMBER+UNIT+r"(?![\d.a-z])",re.I)
EDIT = re.compile("("+LABEL+r")\s*(?:由|从|from\b|改|变为|设为|设置为|调|to\b)",re.I)
RETAINED = re.compile("("+LABEL+")"+LINK+NUMBER+UNIT,re.I)


def field_name(label):
    return next(k for k,w in DIMENSIONS.items() if re.fullmatch(w,label,re.I))


def normalize_edits(text, previous):
    """Validate both endpoints before the scalar parser sees the destination."""
    def replace(match):
        label,old,old_unit,new,unit = match.groups()
        field = field_name(label)
        require(field in previous and previous[field]["value"] == millimetres(old,old_unit or unit),
                "Starting value does not match the current revision: "+field)
        return label+" "+new+(unit or old_unit or "mm")
    text = TRANSITION.sub(replace,text)
    for match in EDIT.finditer(text):
        require(re.match(LINK+NUMBER,text[match.end(1):],re.I),
                "Unresolved dimension edit: "+match[1])
    check_units(text)
    return text


def prepare(text, changes, observations, parts, previous=None, *, reference_start=False):
    require(isinstance(changes,dict) and isinstance(observations,dict),"Expected project changes and observations")
    # Some hosts use the exact schema field names as labels in prose.
    text = re.sub(r"\b(width|depth|height)_mm\b",r"\1",text,flags=re.I)
    check_units(text)
    active,protected,local = [],set(),{}
    # Keep a coordinated list of retained dimensions in the same clause.
    def retain_group(match):
        group = match[0]
        return group.replace("、"," ") if KEEP.search(group) else group
    text = re.sub(r"[^，,。;；\n!！]+",retain_group,text)
    for clause in CLAUSES.split(text.strip()):
        clause = clause.strip().rstrip(".")
        if not clause:
            continue
        if KEEP_REST.fullmatch(clause):
            protected.add("other_values")
            continue
        if parts and re.fullmatch(r"(?:请)?(?:不要|不用|无需|不必)新建项目",clause):
            # Routing instruction for an existing project, not a size guard.
            continue
        if GUARD.fullmatch(clause):
            if re.search("深|depth",clause,re.I):
                protected.add("depth_mm")
            elif re.search("宽|width",clause,re.I):
                protected.add("width_mm")
            elif re.search("高|height",clause,re.I):
                protected.add("height_mm")
            elif re.search("柜体|整体|外形|总尺寸|envelope",clause,re.I):
                protected.update(AXES)
            else:
                protected.add("other_parts")
            continue
        # Preserving the reference on initial intake does not freeze a prior panel model.
        if reference_start and not previous and KEEP.search(clause) and not NEGATIVE.search(clause) and not EDIT.search(clause):
            # A first brief may give an explicit design dimension alongside retained styling.
            initial = KEEP.sub(" ",clause)
            if not MEASURE.search(initial):
                continue
            clause = initial
        negative = NEGATIVE.search(clause)
        if (negative and not REMOVE.fullmatch(clause)) or KEEP.search(clause):
            # Ignore a pure instruction to retain a value. Do not apply part of a mixed edit.
            require(not re.search(r"但是|但要|改为.*改为|\bbut\b",clause,re.I),"Separate changes from retained values")
            if not negative and not PART_CODE.search(clause):
                require(not EDIT.search(clause),"Separate changes from retained values")
                for m in RETAINED.finditer(clause):
                    key = field_name(m[1])
                    require(previous and key in previous and previous[key]["value"] == millimetres(m[2],m[3]),
                            "Retained value does not match the current revision: "+key)
            # A negated part instruction cannot authorize any accompanying patch.
            if PART_CODE.search(clause):
                protected.add("unchanged")
            matches = {k for k,w in DIMENSIONS.items() if re.search(w,clause,re.I)}
            if re.search(r"层板|隔板|dividers?|shelves",clause,re.I):
                matches.add("dividers")
            if not matches and re.search(r"导出|批准|确认|export|approve",clause,re.I):
                matches.add("no_approval")
            protected.update(matches or {"unchanged"})
            continue
        # Ordinals describe identity, never a new quantity. The ID order is not a spatial order.
        panel = re.search(r"层板|隔板|搁板|侧板|顶板|底板|门板|背板|shel(?:f|ves)|divider",clause,re.I)
        ordinal = re.search(r"第\s*[零〇一二两三四五六七八九十百\d]+|倒数|最上|最下|中间|上数|下数|"
                            r"(?:上面|下面|顶部|底部|左边|右边|这|那|该)\s*(?:的|一)?(?:块|层)|"
                            r"\b(?:first|second|third|last|middle|\d+(?:st|nd|rd|th))\b",clause,re.I)
        if ordinal and (panel or re.search(r"块|层|板|厚|色|深度|宽度",clause)):
            choices = sorted(k for k,v in parts.items() if v["role"]=="divider") if re.search(
                r"层板|隔板|搁板|shelf|divider",clause,re.I) else sorted(parts)
            raise ValueError("Which part ID and, for a finish, which face? Candidates: "+", ".join(choices[:24]))
        codes = [k for k in PART_CODE.findall(clause) if not re.fullmatch(r"(?:width|height|depth|thickness)\d+",k,re.I)]
        face = FACE.search(clause)
        known = [k for k in parts if re.search(r"(?<![a-z0-9_])"+re.escape(k)+r"(?![a-z0-9_])",clause,re.I)]
        dimension = re.search(r"厚|宽|高(?:度|\s*\d)|深(?:度|\s*\d)|封边.+\d|thick|depth|width|height",clause,re.I)
        finish = describe(clause)
        if parts and finish and (panel or known or codes):
            require(len(known)==1 and face and face[1].lower()==known[0].lower() and len(codes)<=1
                    and not changes and not observations,
                    "Specify one part ID and face for the finish, e.g. H03.z_max black. Candidates: "+
                    ", ".join(sorted(parts)[:24]))
        if (codes or known) and (dimension or not face and (changes or observations or
                re.search(r"改|调整|只|仅|change|only",clause,re.I))):
            require(len(known)==1 and not local,"Specify one existing part ID per size edit.")
            local = local_size(clause,known[0])
            continue
        if parts and SCOPE.search(clause) and not re.search(r"均厚|都厚|所有板|全部板",clause):
            raise ValueError("Specify a part ID for a local edit or explicitly set the overall dimensions.")
        active.append(clause)
    edits = dict(changes)
    if local:
        require("part_sizes" not in edits or edits["part_sizes"]==local,"Conflicting part edit and host patch")
        edits["part_sizes"] = local
    if "part_sizes" in edits:
        require(parts and not observations and not active and len(edits)==1,
                "Keep part dimensions separate from whole-project edits and observations.")
        updates = edits["part_sizes"]
        if updates is not None:
            require(isinstance(updates,dict) and set(updates)<=parts.keys(),"Unknown part ID")
        require(local or not protected,"Do not translate a preservation request into part edits.")
        protected.update((*AXES,"dividers","outside","inside","finishes"))
    require(not protected.intersection(set(edits)|set(observations)),"Requested edit changes a protected field")
    if protected-{"no_approval"} and not active and not local and "part_sizes" not in edits:
        require(not edits and not observations,"Do not translate a preservation request into edits.")
    if "unchanged" in protected:
        require(not changes and not observations,"Retained values conflict with host edits")
    if "other_parts" in protected:
        require(local or "part_sizes" in edits or not active and not edits and not observations,
                "Specify the part whose size may change.")
    return normalize_edits("，".join(active),previous or {}),edits,protected
