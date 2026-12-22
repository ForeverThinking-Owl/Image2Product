"""Interpret user intent before any calculation or journal mutation."""
import re
from decimal import Decimal
from library import require
import edit_scope
import brief_constraints
from edit_scope import LINK, NUMBER, UNIT, millimetres
from i2p_domain import project_appearance as appearance
from i2p_domain.design_facts import apply_facts
from workspace_input import Brief as words

DIM = dict(width=words.WIDTH_PATTERN, height=words.HEIGHT_PATTERN, depth=words.DEPTH_PATTERN)
COUNT = words.COUNT
COLORS = {words.WARM_WHITE: "Warm white", words.MATTE_WHITE: "Matte white", words.LIGHT_WOOD: "Light wood", words.NATURAL_WOOD: "Natural wood",
          words.DARK_WOOD: "Dark wood", words.WHITE: "White", words.BLACK: "Black", words.GREY: "Grey",
          "warm white": "Warm white", "light wood": "Light wood", "black": "Black", "white": "White"}


# Require axis order and unit for compact triples. Expand before resolving
# scope so existing negation, unit, part and preservation checks still apply.
JOIN = r"\s*[×x*]\s*"
TRIPLE = re.compile(words.TRIPLE_START + JOIN + words.DEPTH + JOIN + words.TRIPLE_MIDDLE + JOIN + "d" + JOIN + r"h)\s*[:：=]?\s*)?"
                    + NUMBER + JOIN + NUMBER + JOIN + NUMBER +
                    words.TRIPLE_END, re.I)
STORAGE = re.compile(words.STORAGE_PRODUCTS, re.I)


def expand_size(text):
    def expand(match):
        order, width, depth, height, unit = match.groups()
        require(order and unit, "Specify the dimension order and unit, e.g. W x D x H 900 x 350 x 1260 mm.")
        return " ".join(k+v+unit for k,v in zip((words.WIDTH,words.DEPTH,words.HEIGHT),(width,depth,height)))
    text = TRIPLE.sub(expand,text)
    # Reject leftover triples and intervals before the scalar parser can take
    # their first endpoint as the requested dimension.
    unit = words.LENGTH_UNIT
    require(not re.search(r"\d\s*"+unit+r"?\s*[×x*]\s*\d",text,re.I),
            "Specify axis labels and one shared unit, e.g. W x D x H 900 x 350 x 1260 mm.")
    require(not re.search(r"\d\s*"+unit+words.RANGE_END,text,re.I),
            "Specify one nominal dimension. Supply authorized test intervals separately in correction_scope.")
    require(not re.search(words.TEXT_LENGTH,text),
            "Use decimal dimensions with units, e.g. 1.2 m.")
    # Match a trailing axis label unless it starts the next dimension.
    postfix = re.compile(r"(?<![\d.])"+NUMBER+r"\s*("+unit+words.DIMENSION_SUFFIX+LINK+r"-?\d)",re.I)
    return postfix.sub(lambda m: m[3]+m[1]+m[2],text)


def count(v):
    return int(v) if v.isdigit() else words.NUMERALS.index(v.replace(words.PAIR, words.TWO))


# A load is accepted only when the entire quantity has an explicit per-shelf basis.
WEIGHT = words.LOAD_UNIT
PER_SHELF = re.compile(
    words.PER_SHELF
    +LINK+NUMBER+words.LOAD_SUFFIX,re.I)


UNASSIGNED_LOAD = re.compile(
    words.LOAD_START+WEIGHT+words.SELF_WEIGHT,re.I)


def shelf_loads(line):
    """Report a payload or a total. Never distribute an unassigned cabinet load."""
    for clause in re.split(r"[，,。;；\n]",line):
        remainder = PER_SHELF.sub(" ",clause)
        require(not UNASSIGNED_LOAD.search(remainder),
                "Unresolved load: "+remainder.strip()[:120]+
                ". Specify each shelf's payload or total load including self weight. No automatic allocation.")
        for match in PER_SHELF.finditer(clause):
            field = "load_N" if re.search(words.TOTAL_WEIGHT,match[0],re.I) else "payload_N"
            scale = Decimal("9.80665") if match[2].lower() in ("kg",words.KG,words.KILOGRAM) else 1
            yield field,float(Decimal(match[1])*scale)


def extract_finishes(line, parts):
    """Use actual part IDs, preserving case even when the user types a lowercase name."""
    records,labels = {},{}
    last = None
    for section in re.split(words.COLOR_BOUNDARY,line):
        section = section.strip()
        patch = appearance.describe(section)
        if not patch:
            continue
        match = edit_scope.FACE.search(section)
        if match:
            suffix = match[2] or edit_scope.FACE_NAMES[match[3]]
            ids = [key for key in parts if key.lower()==match[1]]
            require(len(ids)==1,"Specify one existing part ID for the finish")
            target = ids[0]+"."+suffix
        elif re.search(words.EDGE_PATTERN,section):
            target = "edge"
        elif re.search(words.HARDWARE,section):
            target = "hardware"
        elif re.search(words.INSIDE,section):
            target = "inside"
        elif re.search(words.OUTSIDE,section):
            target = "outside"
        else:
            target = last if last and "preset" not in patch and "color" not in patch else "outside"
        last = target
        if target in ("inside","outside") and "preset" in patch:
            label = next((v for k,v in COLORS.items() if k in section and appearance.describe(v).get("preset")==patch["preset"]),
                         appearance.PALETTE[patch["preset"]]["name"])
            if patch.get("roughness")==.8 and "matte" not in label.lower():
                label += " matte"
            require(target not in labels or labels[target]==label,"Conflicting finish scope")
            labels[target] = label
            patch.pop("preset")
            if patch.get("roughness")==.8:
                patch.pop("roughness")
        if patch:
            prior = records.setdefault(target,{})
            require(all(k not in prior or prior[k]==v for k,v in patch.items()), "Conflicting finish scope")
            prior.update(patch)
    if records:
        labels["finishes"] = records
    return labels


def global_values(text, parts):
    data = {}

    def put(key, value):
        require(key not in data or data[key] == value, "Conflicting values for "+key)
        data[key] = value

    line = text.lower().strip()
    future = re.search(words.FUTURE, line)
    if future:
        put("future", future.group())
        line = line[:future.start()]+" "+line[future.end():]
    line = re.sub(COUNT+words.FIXED_COUNT,r"\2",line)
    for dim, word in DIM.items():
        pattern = words.LIMIT_START+word+words.LIMIT_END+LINK+NUMBER+UNIT
        for m in re.finditer(pattern, line):
            before, after, n, unit = m.groups()
            put(dim+("_limit_mm" if before or after else "_mm"), millimetres(n, unit))
    for key, word in (("back_mm",words.BACK_PATTERN), ("band_mm", words.BAND_PATTERN),
                      ("thickness_mm", words.BOARD_THICKNESS),
                      ("deflection_limit_mm",words.MAX_DEFLECTION)):
        for m in re.finditer("(?:"+word+")"+LINK+NUMBER+UNIT, line):
            put(key, millimetres(*m.groups()))
    for m in re.finditer(NUMBER+UNIT+words.THICKNESS_SUFFIX, line):
        n, unit, kind = m.groups()
        put("back_mm" if kind == words.BACK else "band_mm" if words.BAND in kind else "thickness_mm", millimetres(n, unit))
    for m in re.finditer(COUNT+words.SHELF_COUNT, line):
        put("dividers", count(m[1])-(m[2] in (words.CELL, "openings")))
    for m in re.finditer(words.SHELVES+LINK+COUNT+words.BOARD_COUNT, line):
        put("dividers", count(m[1]))
    for field,value in shelf_loads(line):
        put(field,value)
    for word, value in ((words.ADJUSTABLE,"REMOVABLE"),
                        (words.FIXED,"FIXED")):
        if re.search(word,line):
            put("divider_mount",value)
    for word,value in ((words.LEFT,"LEFT"),
                       (words.RIGHT,"RIGHT"),
                       (words.REMOVE_FRONT,"NONE")):
        if re.search(word,line):
            put("front",value)
    if re.search(words.SET_ADJUSTABLE,line):
        put("divider_mount","REMOVABLE")
    if re.search(words.SET_FIXED,line):
        put("divider_mount","FIXED")
    if re.search(words.REMOVE_SHELVES,line):
        put("dividers",0)
    if re.search(words.REMOVE_BACK, line):
        put("back_mm", 0)
    if re.search(words.REMOVE_BAND, line):
        put("band_mm", 0)
    use = re.search(words.STORAGE_USE,line)
    if use:
        put("purpose", use.group())
    if re.search(words.PANEL,line):
        put("construction","spans")
    if re.search(words.SINGLE_PANEL, line):
        put("construction","sheet")
        put("sides", 0)
        put("top", True)
        put("bottom", False)
        put("dividers", 0)
    if re.search(words.SIDES, line):
        put("sides", 2)
    for key, word in (("top", words.TOP_PANEL), ("bottom", words.BOTTOM_PANEL)):
        if re.search(words.EXCLUDE+word+")", line):
            put(key, False)
        elif re.search(word, line):
            put(key, True)
    if re.search(words.WORKTOP,line) and "bottom" not in data:
        put("bottom",False)
    for token, kind in ((words.PARTICLEBOARD,"particleboard"), (words.MDF,"MDF"), (words.PLYWOOD,"plywood")):
        if re.search(token, line):
            put("material", kind)
    data.update(extract_finishes(line,parts))
    cutting = brief_constraints.cutting_policy(line)
    if cutting:
        data["cutting"] = cutting
    return data


def interpret(previous, text, changes, observations, parts):
    """Resolve language and edit permissions before handing structured inputs to the local engine."""
    supplied = set(changes) if isinstance(changes,dict) else set()
    text,changes = brief_constraints.extract(expand_size(text),changes,previous,parts)
    text,changes,protected = edit_scope.prepare(text,changes,observations,parts,previous)
    facts = previous
    pattern = words.DELTA_START+COUNT+words.DELTA_END
    matches = list(re.finditer(pattern,text))
    require(len(matches)<=1,"Specify one resulting shelf count.")
    relative = matches[0] if matches else None
    if relative:
        require("dividers" in facts,"Specify the resulting divider count")
        require(not re.search(words.PROHIBITION, text[:relative.start()].split("，")[-1]),"Confirm the shelf count.")
        step = count(relative[2])*(1 if relative[1] in (words.INCREASE,words.INSERT,words.APPEND,words.ADD_ON,words.MORE,words.ADD) else -1)
        text = text[:relative.start()]+" "+text[relative.end():]
    require(not re.search(words.MULTI_DIGIT,text),
            "Use digits for multi-character shelf counts.")
    parsed = global_values(text,parts)
    if not previous and "purpose" not in changes and "purpose" not in observations and "members" not in changes:
        product = STORAGE.search(text)
        if product and parsed.get("construction") != "sheet":
            if parsed.get("purpose") in (None, words.STORAGE):
                parsed["purpose"] = product[0].lower()
    if "finishes" in parsed and parts and any("." in k for k in parsed["finishes"]):
        require(set(parsed)=={"finishes"} and not changes and not observations,
                "Keep face edits separate from other edits.")
        protected.update(("dividers","outside","inside",*edit_scope.AXES))
    if ("payload_N" in parsed or "load_N" in parsed) and "dividers" in facts:
        require(parsed.get("dividers",changes.get("dividers",facts["dividers"]["value"])) and
                not (relative and facts["dividers"]["value"]+step<=0), "Specify the shelf receiving the load.")
    if relative:
        require("dividers" not in parsed,"Use one divider count")
        parsed["dividers"] = facts["dividers"]["value"]+step
    if "other_values" in protected and "part_sizes" not in changes:
        # Only explicitly requested dimensions may change. Do not let a host
        # patch or an observation extend "keep everything else unchanged".
        require(not observations and supplied<=parsed.keys() and parsed.keys()<=edit_scope.AXES.keys(),
                "Specify the dimensions to change separately from other edits.")
        protected.update(edit_scope.AXES.keys()-parsed.keys())
    require(not protected.intersection(parsed),"Conflicting change and preservation request")
    if "unchanged" in protected and parsed:
        raise ValueError("Separate the requested change from the values to preserve.")
    scope = dict(requested={**parsed,**changes},protected=sorted(protected),
                 text_fields=sorted(parsed.keys() | (changes.keys()-supplied)))
    return parsed,changes,scope


def merge(previous, text, changes, observations, revision, experience=None, *, parts=None, intent=None):
    parsed,changes,scope = interpret(previous,text,changes,observations,parts or {})
    facts = apply_facts(previous,parsed,changes,observations,revision,experience,parts=parts)
    if intent is not None:
        intent.update(scope)
    return facts
