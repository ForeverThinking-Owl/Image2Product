"""Bounded project edits. Resolve scope before extracting any global design values."""
import re
from decimal import Decimal

from i2p_math.contracts import finite, require

SCHEMA = "i2p-project-intent/1.0"
NUMBER = r"(-?\d+(?:\.\d+)?)"
UNIT = r"\s*(mm|cm|毫米|厘米|公分|米|m(?![a-z]))?"
LINK = r"\s*(?:(?:[为是约取到:=：]|调整为|改成|改为|改到|设为|设置为|厚度?|仍为|is\b|to\b|of\b)\s*){0,3}"
FIELDS = {"thickness_mm":r"板厚(?:度)?|厚度?|thickness", "depth_mm":r"深度?|depth",
          "width_mm":r"宽度?|width", "height_mm":r"高度?|height"}
DIMENSIONS = {**FIELDS, "back_mm":r"背板|back panel", "band_mm":r"封边|edge band"}
AXES = {"width_mm":"x","depth_mm":"y","height_mm":"z"}
NEGATIVE = re.compile(r"不要|不用|别|不得|禁止|不许|无需|不再|不改|不去掉|不删除|不取消|不增加|不减少|"
                      r"\b(?:do not|don't|never|not)\b", re.I)
KEEP = re.compile(r"不动|不变|保持原|维持原|不调整|不修改|保留原|\b(?:unchanged|keep|preserve)\b",re.I)
# A negative presence request explicitly removes a component. A negated
# action such as 'do not remove' must never reach the removal parser.
REMOVE = re.compile(r"^不要(?:背板|层板|顶板|底板|门板|顶底板)$")
GUARD = re.compile(r"^(?:其他|其余|其它|柜体|整体|外形|总尺寸|其他尺寸|其余尺寸|其他板件|其余板件|"
                   r"总深度?|总高度?|总宽度?)(?:保持)?(?:不变|不动|不改)$|^(?:keep )?(?:everything else|"
                   r"other parts|overall (?:depth|width|height)|envelope) unchanged$", re.I)
PART_CODE = re.compile(r"(?<![a-z0-9_])[a-z][a-z0-9_]*\d+(?![a-z0-9_])",re.I)
SCOPE = re.compile(r"(?:只|仅|单独)(?:改|调整|修改|把|将|对)?\s*(?:第|这块|该|层板|侧板|顶板|底板|隔板)|"
                   r"(?:层板|侧板|顶板|底板|隔板|门板)的?(?:板厚|厚度|宽度?|深度?|高度?)|"
                   r"\b(?:shelf|divider|side panel|shelves)\s+(?:depth|thickness|width|height)\b",re.I)


def millimetres(n, unit):
    unit = (unit or "").lower()
    scale = 1000 if unit in ("m", "米") else 10 if unit in ("cm", "厘米", "公分") else 1
    return float(Decimal(n)*scale)


def check_units(text):
    require(not re.search(r"\d\s*(?:英寸|英尺|寸|尺|公厘|分米|微米|公里|公尺|厘米米|公分米|inches|inch|in\b|ft\b|feet|dm\b|km\b|[″\"])",
                          text,re.I), "Use mm, cm or m for dimensions")
    # Do not let a partial decimal or a unit typo turn into an implicit mm value.
    for word in DIMENSIONS.values():
        for m in re.finditer("(?:"+word+")"+LINK+NUMBER,text,re.I):
            suffix = text[m.end():].lstrip()
            unit = re.match(r"[a-z]+",suffix,re.I)
            if unit:
                token = unit[0].lower()
                next_label = (text[m.end():].startswith(" ") and token in
                              {"height","depth","width","thickness","back","edge","with","and","by","x",
                               "max","maximum","shelves","mm","cm","m","panel","fixed","outside","inside"})
                require(next_label or token in ("mm","cm","m"),"Unsupported dimension unit. Use mm, cm or m.")
            require(not re.match(r"[./,]\d|[eE][+-]?\d|[%′']",suffix),"Ambiguous dimension. Use one decimal value.")


def axis(part, field):
    if field=="thickness_mm":
        return part["normal"]
    return AXES[field]


def patch(existing, updates):
    require(isinstance(updates,dict) and 0 < len(updates)<=16,"Supply part sizes keyed by part ID")
    result = {k:dict(v) for k,v in existing.items()}
    for pid,values in updates.items():
        require(isinstance(pid,str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,38}",pid),"Invalid part ID")
        if values is None:
            require(pid in result,"No local size override for "+pid)
            del result[pid]
            continue
        require(isinstance(values,dict) and values and set(values)<=FIELDS.keys(),"Unsupported part dimension")
        row = result.setdefault(pid,{})
        for key,value in values.items():
            if value is None:
                require(key in row,"No override for "+pid+"."+key)
                del row[key]
            else:
                row[key] = finite(value,key,1,150 if key=="thickness_mm" else 10000)
        if not row:
            del result[pid]
    return result


def local_size(clause, pid):
    """Accept a complete single-part dimension clause or reject the whole turn."""
    prefix = (r"(?:(?:请|只|仅|单独|把|将|修改|改|调整|设置|板件|部件|"
              r"please\b|only\b|change\b|set\b|part\b|panel\b)\s*)*")
    for field,word in FIELDS.items():
        pattern = prefix+re.escape(pid)+r"\s*(?:的|'s)?\s*(?:"+word+")"+LINK+NUMBER+UNIT
        match = re.fullmatch(pattern,clause,re.I)
        if match:
            return {pid:{field:millimetres(*match.groups())}}
    raise ValueError("Use one explicit part ID and a supported dimension, e.g. H03 depth 330 mm.")


def prepare(text, changes, observations, parts):
    require(isinstance(changes,dict) and isinstance(observations,dict),"Expected project changes and observations")
    check_units(text)
    active,protected,local = [],set(),{}
    for clause in re.split(r"[，,。;；、\n!！]+",text.strip()):
        clause = clause.strip().rstrip(".")
        if not clause:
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
        negative = NEGATIVE.search(clause)
        if (negative and not REMOVE.fullmatch(clause)) or KEEP.search(clause):
            # Ignore a pure instruction to retain a value. Do not apply part of a mixed edit.
            require(not re.search(r"但是|但要|改为.*改为|\bbut\b",clause,re.I),"Separate changes from retained values")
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
        codes = [k for k in PART_CODE.findall(clause) if not re.fullmatch(r"(?:width|height|depth|thickness)\d+",k,re.I)]
        face = re.search(r"(?:[.](?:[xyz]_(?:min|max)|band)|上表面|下表面|正面|背面|封边)(?!\s*\d)",clause,re.I)
        known = [k for k in parts if re.search(r"(?<![a-z0-9_])"+re.escape(k)+r"(?![a-z0-9_])",clause,re.I)]
        dimension = re.search(r"厚|宽|高(?:度|\s*\d)|深(?:度|\s*\d)|封边.+\d|thick|depth|width|height",clause,re.I)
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
        protected.update(AXES)
    require(not protected.intersection(set(edits)|set(observations)),"Requested edit changes a protected field")
    if protected-{"no_approval"} and not active and not local and "part_sizes" not in edits:
        require(not edits and not observations,"Do not translate a preservation request into edits.")
    if "unchanged" in protected:
        require(not changes and not observations,"Retained values conflict with host edits")
    if "other_parts" in protected:
        require(local or "part_sizes" in edits or not active and not edits and not observations,
                "Specify the part whose size may change.")
    return "，".join(active),edits,protected


def verify(previous, current, intent):
    """Check the staged result against the turn, independently of record consistency."""
    requested = intent["requested"]
    protected = intent["protected"]
    before,after = previous.get("parts",{}),current["parts"]
    old = previous.get("facts",{})
    new = current["facts"]
    for key in protected:
        if key in AXES:
            a = AXES[key]
            require(previous.get("envelope_mm",{}).get(a)==current.get("envelope_mm",{}).get(a),
                    "Protected envelope changed: "+key)
        elif key in old:
            require(new.get(key,{}).get("value")==old[key]["value"],"Protected value changed: "+key)
    for key,value in requested.items():
        if value is not None and isinstance(value,(str,int,float,bool)):
            require(new.get(key,{}).get("value")==value,"Input lost during design: "+key)
    direct = {}
    if "part_sizes" in requested:
        changes = requested["part_sizes"]
        existing = old.get("part_sizes",{}).get("value",{})
        require(before.keys()==after.keys(),"Part inventory changed during local edit")
        for pid,part in before.items():
            fields = existing.get(pid,{}) if changes is None or changes.get(pid,{}) is None else changes.get(pid,{})
            allowed = set()
            for name in fields:
                a = axis(part,name)
                require(a not in allowed,"Conflicting dimensions for "+pid)
                allowed.add(a)
                measured = after[pid]["size_mm"][a]
                if changes and changes[pid] and fields[name] is not None:
                    require(measured==fields[name],"Requested part size was not achieved")
                direct[pid+"."+name] = [part["size_mm"][a],measured]
            require(part["origin_mm"]==after[pid]["origin_mm"],"Unexpected part movement: "+pid)
            for a in set("xyz")-allowed:
                require(part["size_mm"][a]==after[pid]["size_mm"][a],"Unexpected size change: "+pid)
    return dict(schema_version=SCHEMA,status="CHECKED" if requested else "UNASSESSED",
                scope="PART" if direct else "PROJECT",
                fields=sorted(requested),protected=protected,direct_mm=direct)
