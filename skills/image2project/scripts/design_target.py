"""Separate host targets, model inventory and evidence of user intent."""
from collections import Counter
import hashlib
import json
import re

KINDS = ("body","curved_profile","front","drawer","handle","tray","arm","foot",
         "decoration","finish","support","divider","other")
ROLES = {"front":"moving_overlay","support":"support","divider":"divider"}
DRAFT = re.compile(r"不批准|不导出|仅(?:做)?草案|只做草案|draft.only|do not (?:approve|export)|no (?:approval|export)",re.I)
IMAGE = re.compile(r"图中|按图|图片|照片|参考图|如图|看图|原图|\b(?:photos?|images?|pictured)\b",re.I)


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,
                                     allow_nan=False,separators=(",",":")).encode()).hexdigest()


def validate(target):
    require(type(target) is dict and set(target)=={"subject","features","draft_only"}
            and type(target["draft_only"]) is bool, "Declare a subject, features and draft_only")
    def label(value):
        return type(value) is str and value.strip() and len(value)<=120 and value.isprintable()
    rows = target["features"]
    require(label(target["subject"]) and type(rows) is list and 1<=len(rows)<=32, "Invalid target inventory")
    used = set()
    for row in rows:
        require(type(row) is dict and set(row)<= {"id","kind","label","count","critical","basis"}
                and re.fullmatch("[A-Za-z][A-Za-z0-9_-]{0,31}",str(row.get("id","")))
                and type(row["id"]) is str and row["id"] not in used and label(row.get("label"))
                and row.get("kind") in KINDS and type(row.get("critical")) is bool
                and row.get("basis") in ("HOST_OBSERVATION","HYPOTHESIS")
                and type(row.get("count",1)) is int and 1<=row.get("count",1)<=1000,
                "Invalid or duplicate design feature. Keep observations separate from hypotheses.")
        used.add(row["id"])
    return target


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
    parts = doc["product_ir"]["parts"]
    result = dict(source_type=doc["source_type"],source="HOST_ONLY" if target else "NO_TARGET",visual="NOT_VERIFIED",
                  draft_only=bool(doc.get("draft_only") or DRAFT.search(doc["brief"])),
                  features=[],blockers=[])
    if not target:
        if doc["source_type"] != "text":
            result["blockers"].append("MISSING_TARGET")
        return result
    result.update(subject=target["subject"],target_sha256=digest([doc["project_id"],doc.get("selection"),target]))
    # Count only named model roles. A back, a shelf or a finish is never a drawer front.
    for feature in target["features"]:
        kind = feature["kind"]
        ids = sorted(k for k,p in parts.items() if kind in ROLES and p["role"]==ROLES[kind])
        if kind=="body":
            ids = sorted(k for k,p in parts.items() if p["role"] in ("support","upper_span","lower_span"))
        if kind in ("finish","other") or (not ids and any(p["role"]=="explicit" for p in parts.values())):
            status = "UNKNOWN"
        elif not ids:
            status = "MISSING"
        elif kind=="body":
            status = "PARTIAL"
        elif "count" in feature and len(ids)!=feature["count"]:
            status = "COUNT_CONFLICT"
        elif sum(f["kind"]==kind for f in target["features"])>1:
            status = "UNKNOWN"
        else:
            status = "COUNT_ONLY"
        result["features"].append(dict(feature,parts=ids,status=status))
        if feature["critical"] and status!="COUNT_ONLY":
            result["blockers"].append(feature["id"])
    # No pixel correspondence or independent sign-off in the host-only path.
    requirements = {
        "drawer":["BOX","GUIDES","STROKE_CLEARANCE"],"tray":["ATTACHMENT","OFFSET_LOAD","STABILITY"],
        "arm":["CONNECTION","CLEARANCE"],"foot":["GROUND_CONTACT","STABILITY"],
        "handle":["FRONT_ATTACHMENT","POSITION"],"curved_profile":["PROFILE_GEOMETRY","MANUFACTURABILITY"]}
    result["pending_checks"] = {row["id"]:requirements[row["kind"]] for row in result["features"]
                                if row["kind"] in requirements}
    result["blockers"].append("VISUAL_UNVERIFIED")
    return result
