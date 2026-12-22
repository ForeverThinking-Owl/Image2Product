"""Bounded project edits. Resolve scope before extracting any global design values."""
import re
from decimal import Decimal

from library import require
from panel_contract import AXES
from i2p_domain.project_appearance import describe
from workspace_input import EditScope as words

NUMBER = r"(-?\d+(?:\.\d+)?)"
UNIT = words.UNIT
LINK = words.LINK
FIELDS = {"thickness_mm":words.THICKNESS, "depth_mm":words.DEPTH_PATTERN,
          "width_mm":words.WIDTH_PATTERN, "height_mm":words.HEIGHT_PATTERN}
DIMENSIONS = {**FIELDS, "back_mm":words.BACK, "band_mm":words.EDGE}
NEGATIVE = re.compile(words.NEGATIVE, re.I)
KEEP = re.compile(words.KEEP,re.I)
# A negative presence request explicitly removes a component. A negated
# action such as 'do not remove' must never reach the removal parser.
REMOVE = re.compile(words.REMOVE)
GUARD = re.compile(words.GUARD, re.I)
# Scope retention to its own clause. Do not split decimal points or part
# face names such as H03.z_max.
CLAUSES = re.compile(words.SEPARATOR,re.I)
KEEP_REST = re.compile(words.KEEP_OTHERS,re.I)
PART_CODE = re.compile(r"(?<![a-z0-9_])[a-z][a-z0-9_]*\d+(?![a-z0-9_])",re.I)
SCOPE = re.compile(words.ONLY,re.I)


def millimetres(n, unit):
    unit = (unit or "").lower()
    scale = 1000 if unit in ("m", words.METRE) else 10 if unit in ("cm", words.CENTIMETRE, words.CM) else 1
    return float(Decimal(n)*scale)


# Both the scope guard and the finish parser must resolve the same face.
FACE_NAMES = {words.TOP:"z_max",words.BOTTOM:"z_min",words.FRONT:"y_min",words.REAR:"y_max",words.BAND:"band"}
FACE = re.compile(r"(?<![a-z0-9_])([a-z][a-z0-9_]*)\s*(?:[.]([xyz]_(?:min|max)|band)|("
                  +"|".join(FACE_NAMES)+r"))(?![a-z0-9_]|\s*\d)",re.I)
LOCAL_PREFIX = (words.PREFIX)
LOCAL_SIZE = words.POSSESSIVE+"|".join(FIELDS.values())+")"+LINK+NUMBER+UNIT
METRIC = {"mm","cm","m"}
NEXT_WORD = {"height","depth","width","thickness","back","edge","with","and","by","x",
             "max","maximum","shelves","panel","fixed","outside","inside"}


def check_units(text):
    require(not re.search(words.INVALID_UNIT,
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
TRANSITION = re.compile("("+LABEL+words.FROM+NUMBER+UNIT+
                        words.TO+
                        NUMBER+UNIT+r"(?![\d.a-z])",re.I)
EDIT = re.compile("("+LABEL+words.CHANGE,re.I)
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


def prepare(text, changes, observations, parts, previous=None):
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
        if parts and re.fullmatch(words.EXISTING,clause):
            # Routing instruction for an existing project, not a size guard.
            continue
        if GUARD.fullmatch(clause):
            if re.search(words.DEPTH,clause,re.I):
                protected.add("depth_mm")
            elif re.search(words.WIDTH,clause,re.I):
                protected.add("width_mm")
            elif re.search(words.HEIGHT,clause,re.I):
                protected.add("height_mm")
            elif re.search(words.ENVELOPE,clause,re.I):
                protected.update(AXES)
            else:
                protected.add("other_parts")
            continue
        negative = NEGATIVE.search(clause)
        if (negative and not REMOVE.fullmatch(clause)) or KEEP.search(clause):
            # Ignore a pure instruction to retain a value. Do not apply part of a mixed edit.
            require(not re.search(words.CONTRAST,clause,re.I),"Separate changes from retained values")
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
            if re.search(words.DIVIDERS,clause,re.I):
                matches.add("dividers")
            if not matches and re.search(words.APPROVAL,clause,re.I):
                matches.add("no_approval")
            protected.update(matches or {"unchanged"})
            continue
        # Ordinals describe identity, never a new quantity. The ID order is not a spatial order.
        panel = re.search(words.PART,clause,re.I)
        ordinal = re.search(words.ORDINAL,clause,re.I)
        if ordinal and (panel or re.search(words.MEASURE,clause)):
            choices = sorted(k for k,v in parts.items() if v["role"]=="divider") if re.search(
                words.SHELF,clause,re.I) else sorted(parts)
            raise ValueError("Which part ID and, for a finish, which face? Candidates: "+", ".join(choices[:24]))
        codes = [k for k in PART_CODE.findall(clause) if not re.fullmatch(r"(?:width|height|depth|thickness)\d+",k,re.I)]
        face = FACE.search(clause)
        known = [k for k in parts if re.search(r"(?<![a-z0-9_])"+re.escape(k)+r"(?![a-z0-9_])",clause,re.I)]
        dimension = re.search(words.SIZE,clause,re.I)
        finish = describe(clause)
        if parts and finish and (panel or known or codes):
            require(len(known)==1 and face and face[1].lower()==known[0].lower() and len(codes)<=1
                    and not changes and not observations,
                    "Specify one part ID and face for the finish, e.g. H03.z_max black. Candidates: "+
                    ", ".join(sorted(parts)[:24]))
        if (codes or known) and (dimension or not face and (changes or observations or
                re.search(words.EDIT,clause,re.I))):
            require(len(known)==1 and not local,"Specify one existing part ID per size edit.")
            local = local_size(clause,known[0])
            continue
        if parts and SCOPE.search(clause) and not re.search(words.UNIFORM,clause):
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
