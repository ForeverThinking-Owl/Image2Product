"""Separate host targets, model inventory and evidence of user intent."""
import hashlib
import json
import re

KINDS = ("body","curved_profile","front","drawer","handle","tray","arm","foot",
         "decoration","finish","support","divider","other")
DRAFT = re.compile(r"不批准|不导出|仅(?:做)?草案|只做草案|draft.only|do not (?:approve|export)|no (?:approval|export)",re.I)
IMAGE = re.compile(r"图中|按图|图片|照片|参考图|如图|看图|原图|\b(?:photos?|images?|pictured)\b",re.I)


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,
                                     allow_nan=False,separators=(",",":")).encode()).hexdigest()


AXES = {"width_mm":"x","depth_mm":"y","height_mm":"z"}
COUNTS = {"divider_count":"divider","support_count":"support","front_count":"moving_overlay"}


def label(value):
    return (type(value) is str and value.strip() and len(value)<=120 and value.isprintable()
            and not re.search(r"(?:[a-z]+://|data:image/|[a-z]:[\\/]|^[/\\])",value,re.I))


def validate(target):
    keys = {"subject","features","draft_only","acceptance"}
    require(type(target) is dict and keys<=set(target)<=keys|{"source_sha256"}
            and type(target["draft_only"]) is bool,
            "For a new design supply the observed features, acceptance and draft_only")
    if "source_sha256" in target:
        require(type(target["source_sha256"]) is str and re.fullmatch("[0-9a-f]{64}",target["source_sha256"]),
                "Only include a real SHA-256 supplied by the host")
    rows = target["features"]
    require(label(target["subject"]) and type(rows) is list and 1<=len(rows)<=32, "Invalid target inventory")
    used = set()
    def identify(row):
        require(type(row) is dict and type(row.get("id")) is str
                and re.fullmatch("[A-Za-z][A-Za-z0-9_-]{0,31}",row["id"])
                and row["id"] not in used and label(row.get("label")), "Supply unique feature and goal IDs and labels")
        used.add(row["id"])
    for row in rows:
        identify(row)
        require(set(row)<= {"id","kind","label","count","critical","basis"}
                and row.get("kind") in KINDS and type(row.get("critical")) is bool
                and row.get("basis")=="HOST_OBSERVATION"
                and type(row.get("count",1)) is int and 1<=row.get("count",1)<=1000,
                "Reference features are host observations only. Put proposed construction in acceptance.adaptation.")
    acceptance = target["acceptance"]
    require(type(acceptance) is dict and set(acceptance)=={"use","adaptation","goals"}
            and label(acceptance["use"]) and label(acceptance["adaptation"])
            and type(acceptance["goals"]) is list and 1<=len(acceptance["goals"])<=16,
            "Specify the new use, intended adaptations and measurable design goals")
    for goal in acceptance["goals"]:
        identify(goal)
        metric, value = goal.get("metric"),goal.get("value")
        require(set(goal)=={"id","label","metric","operator","value"}
                and type(metric) is str and metric in (*AXES,*COUNTS,"part_count","clear_height_mm")
                and goal["operator"] in ("eq","min","max") and type(value) in (float,int)
                and 0<value<=100000 and (metric.endswith("_mm") or type(value) is int),
                "Invalid acceptance metric, operator or value")
    return target


def measures(ir):
    if ir["required"] or not ir["parts"]:
        return {}
    parts = ir["parts"].values()
    values = {key:ir["envelope_mm"][axis] for key,axis in AXES.items()}
    values["part_count"] = len(parts)
    if not any(p["role"]=="explicit" for p in parts):
        for key,role in COUNTS.items():
            values[key] = sum(p["role"]==role for p in parts)
        values["clear_height_mm"] = min(ir["openings_mm"]) if ir.get("openings_mm") else ir.get("clear_height_mm")
    return values


def evaluate_goal(goal, values):
    actual, expected = values.get(goal["metric"]),goal["value"]
    status = "UNKNOWN"
    if actual is not None:
        passed = {"eq":actual==expected,"min":actual>=expected,"max":actual<=expected}
        status = "MET" if passed[goal["operator"]] else "NOT_MET"
    return dict(goal,actual=actual,status=status)


def scheme_review(entries):
    return next((r for r in reversed(entries) if r["stage"]=="scheme"
                 and r["assessment"]["outcome"]=="NO_CONCERN"),None)


def leaves(value, prefix=""):
    if isinstance(value,(dict,list)) and value:
        children = value.items() if isinstance(value,dict) else enumerate(value)
        for key,child in children:
            token = str(key).replace("~","~0").replace("/","~1")
            yield from leaves(child,prefix+"/"+token)
    else:
        yield prefix,value


def source_type(request, target):
    """Product selection identifies the object independently of its input medium."""
    visual = bool(target or request.get("image") or IMAGE.search(str(request.get("brief",""))))
    source = request.get("source_type", "image" if visual else "text")
    require(source in ("text","image","mixed"), "Invalid source type")
    require(source != "text" or not visual, "A visual reference requires an image or mixed source")
    require(source == "text" or request.get("selection"),
            "Preserve selection.source_id and target_id for the host attachment and subject")
    require(source == "text" or target, "Supply design_target before starting an image or mixed project")
    return source


def origins(doc, old=None):
    prior = old or {}
    before = prior.get("product_ir",{}).get("facts",{})
    saved = prior.get("field_origins",{})
    result = {}
    turn = doc.get("turn",{})
    for name,fact in doc["product_ir"]["facts"].items():
        previous = dict(leaves(before[name]["value"],"/"+name)) if name in before else {}
        source = fact["basis"]
        channel = {"EXPERIENCE":"reuse","HOST_PROPOSAL":"observations"}.get(source,"derived")
        if source=="HOST_REPORTED":
            channel = "changes" if name in (turn.get("changes") or {}) else "brief" if doc["revision"]==1 else "reply"
        if channel=="changes" and turn.get("reply","").startswith("I2P_EDIT "):
            channel = "I2P_EDIT"
        channels = []
        if name in doc.get("text_fields",[]):
            channels.append("brief" if doc["revision"]==1 else "reply")
        if name in (turn.get("observations") or {}):
            channels.append("observations")
        if name in (turn.get("changes") or {}):
            channels.append("I2P_EDIT" if turn.get("reply","").startswith("I2P_EDIT ") else "changes")
        if name=="members" and "concept_origin" in doc:
            channel = "concept_draft"
        if name in doc.get("optimization",{}).get("changes",{}):
            channel = "optimization"
        for path,value in leaves(fact["value"],"/"+name):
            if path in previous and previous[path]==value and path in saved:
                result[path] = saved[path]
            else:
                result[path] = dict(basis=source,channel=channel,revision=fact.get("revision",doc["revision"]))
                if len(channels)>1:
                    result[path]["also_received_via"] = [v for v in channels if v!=channel]
    return result


def record(doc,old,target,request):
    previous = old or {}
    if not old:
        doc["turn"] = dict(doc["turn"], source_type=doc["source_type"])
    if target:
        doc["design_target"] = target
        doc["turn"] = dict(doc["turn"],design_target=target)
    elif "design_target" in previous:
        doc["design_target"] = previous["design_target"]
    doc["draft_only"] = bool(previous.get("draft_only") or (target and target["draft_only"])
                             or DRAFT.search(doc["brief"]) or DRAFT.search(request.get("reply","")))
    doc["field_origins"] = origins(doc,old)


def comparison(doc):
    target = doc.get("design_target")
    result = dict(source_type=doc["source_type"],source="HOST_ONLY" if target else "NO_TARGET",visual="REFERENCE_ONLY" if target else "NOT_APPLICABLE",
                  draft_only=bool(doc.get("draft_only") or DRAFT.search(doc["brief"])),
                  features=[],blockers=[])
    if not target:
        if doc["source_type"] != "text":
            result["blockers"].append("MISSING_TARGET")
        return result
    result.update(subject=target["subject"],target_sha256=digest([doc["project_id"],doc.get("selection"),target]))
    # Source features describe inspiration, never additional requirements on the product.
    result["features"] = target["features"]
    acceptance = target.get("acceptance")
    selection = doc.get("selection") or {}
    if not acceptance or not selection.get("source_id") or not selection.get("target_id"):
        result["blockers"].append("MISSING_REFERENCE_BRIEF")
        return result
    source = dict(source_id=selection["source_id"],target_id=selection["target_id"],authority="HOST_AGENT")
    if target.get("source_sha256"):
        source["reported_sha256"] = target["source_sha256"]
    values = measures(doc["product_ir"])
    goals = [evaluate_goal(g,values) for g in acceptance["goals"]]
    result.update(mode="REFERENCE_DESIGN",reference=source,
                  acceptance=dict(acceptance,goals=goals),
                  scope="NEW_PRODUCT_ONLY")
    result["blockers"] = [g["id"] for g in goals if g["status"]!="MET"]
    return result
