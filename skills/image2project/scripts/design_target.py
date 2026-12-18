"""Separate host targets, model inventory and evidence of user intent."""
import hashlib
from library import encode
import re

KINDS = ("body","curved_profile","front_zone","front","drawer","handle","tray","arm","foot",
         "decoration","cover","finish","support","divider","other")
DRAFT = re.compile(r"不批准|不导出|仅(?:做)?草案|只做草案|draft.only|do not (?:approve|export)|no (?:approval|export)",re.I)
IMAGE = re.compile(r"图中|按图|图片|照片|参考图|如图|看图|原图|\b(?:photos?|images?|pictured)\b",re.I)


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(value):
    return hashlib.sha256(encode(value)).hexdigest()


AXES = {"width_mm":"x","depth_mm":"y","height_mm":"z"}
PANEL_ROLES = {"front":"moving_overlay", "support":"support", "divider":"divider"}
COUNTS = {kind+"_count":role for kind,role in PANEL_ROLES.items()}


def label(value, limit=120):
    return (type(value) is str and value.strip() and len(value)<=limit and value.isprintable()
            and not re.search(r"(?:[a-z]+://|data:image/|[a-z]:[\\/]|^[/\\])",value,re.I))


def validate_visual(row):
    """All coordinates are host observations in the unchanged original frame."""
    from panel_contract import vector, exact
    visual = row["visual"]
    require(type(visual) is dict,"Use original pixel paths")
    exact(visual, {"size_px","paths"}|({"max_error_ratio"} & visual.keys()), "visual")
    w,h = vector(visual["size_px"],2,"original image size",1,100000)
    require(all(type(x) is int for x in visual["size_px"]), "Expected integer image dimensions")
    paths = visual["paths"]
    require(type(paths) is list and 1<=len(paths)<=16,"Supply one to sixteen observed paths")
    for path in paths:
        exact(path,("kind","points_px"),"visual path")
        kind = path["kind"]
        points = path["points_px"]
        minimum = {"OUTER":3,"INNER":3,"EDGE":2,"CENTERLINE":2,"DIRECTION":2,"POINT":1}
        require(type(kind) is str and kind in minimum and type(points) is list and
                minimum[kind]<=len(points)<=dict(POINT=1,DIRECTION=2).get(kind,128),"Invalid visual path")
        for point in points:
            x,y = vector(point,2,"photo landmark",0,max(w,h))
            require(x<w and y<h,"Landmark outside original image")
        require(len(set(map(tuple,points)))==len(points),"Use distinct points without a closing duplicate")
    if "max_error_ratio" in visual:
        from panel_contract import finite
        finite(visual["max_error_ratio"],"outer contour tolerance",0,.25)
        require(any(p["kind"]=="OUTER" for p in paths),"A contour limit requires a full outer outline")


def validate(target):
    from panel_contract import vector
    keys = {"subject","features","draft_only","acceptance"}
    require(type(target) is dict and keys<=set(target)<=keys|{"source_sha256","prior"}
            and type(target["draft_only"]) is bool,
            "For a new design supply the observed features, acceptance and draft_only")
    if "prior" in target:
        from design_lineage import validate_parent
        validate_parent(target["prior"])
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
        require(set(row)<= {"id","kind","label","count","critical","basis","seams_mm","handle_counts","smooth_edges","photo_trace",
                            "visual","relations","proposal"}
                and row.get("kind") in KINDS and type(row.get("critical")) is bool
                and row.get("basis")=="HOST_OBSERVATION"
                and type(row.get("count",1)) is int and 1<=row.get("count",1)<=1000,
                "Reference features are host observations only. Put proposed construction in acceptance.adaptation.")
        if "smooth_edges" in row or "handle_counts" in row:
            require("seams_mm" in row and type(row.get("smooth_edges",False)) is bool,
                    "Specify the front seams before edge style or handle distribution")
        if "handle_counts" in row:
            counts = row["handle_counts"]
            require(type(counts) is list and len(counts)==row.get("count")
                    and all(type(n) is int and 0<=n<=64 for n in counts),
                    "Give a visible handle count per band from bottom to top")
        if "seams_mm" in row:
            seams = row["seams_mm"]
            require(row["kind"]=="front_zone" and type(seams) is list and
                    2<=len(seams)<=65 and len(seams)==row.get("count",0)+1,
                    "Trace one more seam than visible zones, bottom to top")
            previous = None
            for seam in seams:
                x,z,u,v = vector(seam,4,"host front landmarks",-100000,100000)
                require(x<u and (previous is None or (z>previous[1] and v>previous[3])),
                        "Use [left X,left Z,right X,right Z] with increasing heights on both sides")
                previous = seam
        if "photo_trace" in row:
            from reference_review import validate_trace
            validate_trace(row)
    frames = set()
    for row in rows:
        if "proposal" in row:
            proposal = row["proposal"]
            require("count" in row and row["kind"] in ("foot","arm","support","tray","decoration") and
                    type(proposal) is dict and set(proposal)=={"count","reason"} and
                    type(proposal["count"]) is int and 1<=proposal["count"]<=64 and label(proposal["reason"]),
                    "Keep the observed count. Explain proposed additions separately")
        if "relations" in row:
            links = row["relations"]
            require(type(links) is list and 1<=len(links)<=32 and all(
                type(link) is dict and set(link)=={"feature","relation"} and
                type(link["feature"]) is str and link["feature"] in used and link["feature"]!=row["id"] and
                link["relation"] in ("LEFT_OF","RIGHT_OF","ABOVE","BELOW","INSIDE","TOUCHES","SUPPORTS","ALIGNED")
                for link in links), "Specify a visual relation to another observed feature")
        if "visual" in row:
            validate_visual(row)
        frames.update(tuple(row[key]["size_px"]) for key in ("visual","photo_trace") if key in row)
    require(len(frames)<=1, "Trace all features in the original image frame")
    distributions = [r["handle_counts"] for r in rows if "handle_counts" in r]
    if distributions:
        require(sum(map(sum,distributions))==sum(r.get("count",1) for r in rows if r["kind"]=="handle"),
                "Recount the handles per front against the total visible handle inventory")
    groups = [r["kind"] for r in rows if r["critical"] and r["kind"] in PANEL_ROLES]
    require(len(groups)==len(set(groups)), "Use one required group per panel role with its total count")
    acceptance = target["acceptance"]
    require(type(acceptance) is dict and {"use","adaptation","goals"}<=acceptance.keys()<={"use","adaptation","goals","front_use","locked_features","protect","requirements"}
            and label(acceptance["use"],480) and label(acceptance["adaptation"],480)
            and type(acceptance["goals"]) is list and 1<=len(acceptance["goals"])<=16,
            "Specify the new use, intended adaptations and measurable design goals")
    requirements = acceptance.get("requirements",[])
    require(type(requirements) is list and len(requirements)<=32,"Invalid user requirements")
    for requirement in requirements:
        require(type(requirement) is dict and set(requirement)=={"text","features"} and label(requirement["text"],480),
                "Keep the user's requirement together with the applicable feature IDs")
        refs = requirement["features"]
        require(type(refs) is list and 1<=len(refs)<=32 and all(type(ref) is str and ref in used for ref in refs)
                and len(set(refs))==len(refs),"Link each requirement to distinct observed features")
        require(all(row["critical"] for row in rows if row["id"] in refs),"Required features must be critical")
    locks = acceptance.get("locked_features",[])
    require(type(locks) is list and all(type(k) is str and k in used for k in locks)
            and len(locks)==len(set(locks)), "Lock only distinct observed features")
    rules = acceptance.get("protect",[])
    require(type(rules) is list and len(rules)<=32 and all(
        type(rule) is dict and set(rule)=={"feature","mode"} and type(rule["feature"]) is str and
        rule["feature"] in used and rule["feature"] not in locks and rule["mode"] in ("SHAPE","PLACEMENT","COUNT","PROFILE")
        for rule in rules) and len({r["feature"] for r in rules})==len(rules),
        "Use each feature once. Remove duplicates between acceptance.protect and locked_features. Use SHAPE for adjustable mounting, PROFILE for axial fitting, exact locks only for immutable parts.")
    if "front_use" in acceptance:
        use = acceptance["front_use"]
        require(type(use) is dict and set(use)=={"feature","modes"},"Bind the requested uses to a front zone")
        zone = next((r for r in rows if r["id"]==use["feature"] and "seams_mm" in r),None)
        require(zone and type(use["modes"]) is list and len(use["modes"])==zone["count"]
                and all(m in ("SLIDE","FIXED","PROPOSE") for m in use["modes"]),
                "Use SLIDE, FIXED or PROPOSE for each visible band, bottom to top")
    for goal in acceptance["goals"]:
        identify(goal)
        metric, value = goal.get("metric"),goal.get("value")
        require({"id","label","metric","operator","value"}<=goal.keys()<={"id","label","metric","operator","value","basis"}
                and goal.get("basis","HOST_PROPOSAL") in ("HOST_PROPOSAL","USER_REQUIREMENT")
                and type(metric) is str and metric in (*AXES,*COUNTS,"part_count","clear_height_mm","storage_count","rimmed_tray_count","clear_depth_mm","travel_mm")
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


def design_count(feature):
    return feature.get("proposal",{}).get("count",feature.get("count"))


def solid_counts(geometry,features):
    """Count distinct linked solids, never inferred bays or the requested inventory."""
    mapping = {"front_count":{"front","front_zone"},"support_count":{"support","foot"},"divider_count":{"divider"}}
    values = {"part_count":len(geometry["parts"])}
    for metric,kinds in mapping.items():
        refs = {f["id"] for f in features if f["kind"] in kinds}
        values[metric] = sum(bool(refs.intersection(p["features"])) for p in geometry["parts"].values())
    return values


def evaluate_goal(goal, values, *, epsilon_mm=0):
    actual, expected = values.get(goal["metric"]),goal["value"]
    status = "UNKNOWN"
    if actual is not None:
        epsilon = epsilon_mm if goal["metric"].endswith("_mm") else 0
        passed = {"eq":abs(actual-expected)<=epsilon,"min":actual>=expected-epsilon,"max":actual<=expected+epsilon}
        status = "MET" if passed[goal["operator"]] else "NOT_MET"
    return dict(goal,actual=actual,status=status)


def panel_inputs(ir):
    """Core's panel solver consumes only the panel portion of a desktop revision."""
    return {k:v for k,v in ir.items() if k!="geometry"} if "geometry" in ir else ir


def dependencies(ir, ids):
    """Resolve engineering dependencies by actual Product IR identity in either direction."""
    keys = set(ids)
    require(keys <= ir["parts"].keys(), "Missing Product IR panel")
    attached = {op for key in keys for op in ir["parts"][key].get("operations", [])}
    joints = {k:v for k,v in ir.get("connections",{}).items() if keys.intersection(v["parts"])}
    operations = {op["id"]:op for op in ir.get("operations",[])
                  if op["id"] in attached or keys.intersection(op.get("part_ids",[]))}
    return joints,operations


def part_links(features, parts, *, proposed=False):
    """Index a feature once per part. A proposed reference never proves engineering coverage."""
    links = {f["id"]:[] for f in features}
    for key,part in parts.items():
        if proposed:
            refs = part["features"]
            require(type(refs) is list and all(type(f) is str and f in links for f in refs)
                    and len(set(refs)) == len(refs), "Invalid feature references")
        else:
            refs = [f["id"] for f in features if PANEL_ROLES.get(f["kind"])==part["role"]]
        for ref in refs:
            links[ref].append(key)
    return links


def geometry_links(features, geometry):
    resolved = part_links(features,geometry["parts"],proposed=True)
    for feature in features:
        if not feature["critical"]:
            continue
        ids = sorted(resolved[feature["id"]])
        joints,operations = dependencies(geometry,ids)
        yield dict(feature_id=feature["id"],kind=feature["kind"],expected=design_count(feature),observed=feature.get("count"),
                   status="GEOMETRY_BOUND" if ids else "MISSING",part_ids=ids,
                   connection_ids=sorted(joints),operation_ids=sorted(operations))


def feature_links(features, ir, route=None):
    """Map engineering roles and declared proposal links without mixing their evidence."""
    if ir.get("geometry"):
        return list(geometry_links(features,ir["geometry"]))
    parts = ir["parts"]
    realized = part_links(features,parts)
    if route:
        candidates = {part["id"]:part for part in route["parts"]}
        proposed = part_links(features,candidates,proposed=True)
    links = []
    for feature in features:
        if not feature["critical"]:
            continue
        kind = feature["kind"]
        role = PANEL_ROLES.get(kind)
        ids = sorted(realized[feature["id"]])
        expected = feature.get("count")
        if ir["required"]:
            status = "MODEL_PENDING"
        elif not role or any(p["role"]=="explicit" for p in parts.values()):
            status = "UNSUPPORTED"
        elif not ids:
            status = "MISSING"
        elif expected is not None and len(ids)!=expected:
            status = "COUNT_MISMATCH"
        else:
            status = "LINKED"
        joints,operations = dependencies(ir,ids)
        link = dict(feature_id=feature["id"],kind=kind,status=status,expected=expected,
                    part_ids=ids,connection_ids=sorted(joints),operation_ids=sorted(operations))
        if route:
            refs = proposed[feature["id"]]
            bound = [candidates[k]["geometry"]["panel_id"] for k in refs if "panel_id" in candidates[k]["geometry"]]
            link["proposal"] = dict(route=route["id"],part_ids=refs,panel_ids=bound)
        links.append(link)
    return links


def feature_changes(features, old, current):
    """Compare the actual linked records, including deleted parts and routes."""
    before = {r["feature_id"]:r for r in feature_links(features,old)}
    old_parts = old.get("geometry",old)
    new_parts = current.get("geometry",current)
    ops = [{op["id"]:op for op in ir.get("operations",[])} for ir in (old_parts,new_parts)]
    changes = {}
    for link in feature_links(features,current):
        key = link["feature_id"]
        prior = before[key]
        if not (link["part_ids"] or prior["part_ids"]):
            continue
        a,b = set(prior["part_ids"]),set(link["part_ids"])
        delta = dict(added=sorted(b-a), removed=sorted(a-b),
                     modified=sorted(pid for pid in a&b if old_parts["parts"][pid]!=new_parts["parts"][pid]))
        for field,left,right in (("connection_ids",old_parts.get("connections",{}),new_parts.get("connections",{})),
                                 ("operation_ids",*ops)):
            x,y = set(prior[field]),set(link[field])
            delta[field] = sorted((x^y) | {k for k in x&y if left[k]!=right[k]})
        changes[key] = delta
    return changes


def valid_notes(notes):
    return (type(notes) is dict and 1<=len(notes)<=32 and
            all(type(key) is str and re.fullmatch("[A-Za-z][A-Za-z0-9_-]{0,31}",key)
                and label(value) for key,value in notes.items()))


def covers_features(target, assessment):
    links = target.get("feature_links",[])
    if not links:
        return "feature_notes" not in assessment
    notes = assessment.get("feature_notes")
    return (valid_notes(notes) and set(notes)=={r["feature_id"] for r in links}
            and all(r["status"]=="LINKED" for r in links))


def scheme_review(entries, target):
    return next((r for r in reversed(entries) if r["stage"]=="scheme"
                 and r["assessment"]["outcome"]=="NO_CONCERN"
                 and covers_features(target,r["assessment"])),None)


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
        doc["turn"] = dict(doc["turn"],design_target_sha256=digest(target))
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
    # Only designated requirements constrain the new product. Keep the observations intact.
    result["features"] = target["features"]
    acceptance = target.get("acceptance")
    selection = doc.get("selection") or {}
    if not acceptance or not selection.get("source_id") or not selection.get("target_id"):
        result["blockers"].append("MISSING_REFERENCE_BRIEF")
        return result
    source = dict(source_id=selection["source_id"],target_id=selection["target_id"],authority="HOST_AGENT")
    if target.get("source_sha256"):
        source["reported_sha256"] = target["source_sha256"]
    geom = doc["product_ir"].get("geometry")
    values = solid_counts(geom,target["features"]) if geom else measures(doc["product_ir"])
    goals = [evaluate_goal(g,values) for g in acceptance["goals"]]
    result.update(mode="REFERENCE_DESIGN",reference=source,
                  acceptance=dict(acceptance,goals=goals),
                  scope="NEW_PRODUCT_ONLY")
    spec = doc.get("construction",{}).get("spec")
    route = next(r for r in spec["routes"] if r["id"]==spec["selected"]) if spec else None
    result["feature_links"] = feature_links(target["features"],doc["product_ir"],route)
    result["blockers"] = [g["id"] for g in goals if g["status"]!="MET"]
    if "construction" in doc:
        result["blockers"].append("GEOMETRY_REVIEW_ONLY" if doc["product_ir"].get("geometry")
                                  else "CONSTRUCTION_PENDING_ENGINEERING_BINDING")
    result["blockers"].extend(r["feature_id"] for r in result["feature_links"] if r["status"] not in ("LINKED","GEOMETRY_BOUND"))
    return result


def apply_solid_goals(collaboration, goals, findings=()):
    """Use the same measured goals in the host and the local workspace."""
    target = collaboration.get("plugin",{}).get("target",{})
    if target.get("acceptance"):
        target["acceptance"]["goals"] = goals
        passed = {g["id"] for g in goals if g["status"]=="MET"}
        target["blockers"] = [k for k in target["blockers"] if k not in passed]
        if findings:
            target["solid_findings"] = findings
            target["blockers"].extend(sorted({r["code"] for r in findings}))
