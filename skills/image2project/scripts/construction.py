"""Host construction studies bound to an immutable desktop design revision."""
from copy import deepcopy
import re

from panel_contract import exact, require, finite, vector
from design_target import digest, label, part_links, design_count
from candidate_geometry import point, resolve
from design_target import panel_inputs
from product_geometry import compile_geometry, solid, unit, transform, dot
from desktop_command import select_candidate
from library import history, encode


def rows(items, fields, minimum, maximum, optional=()):
    require(type(items) is list and minimum <= len(items) <= maximum, "Invalid construction list length")
    result = {}
    for item in items:
        require(type(item) is dict,"Expected a construction record")
        exact(item, set(fields)|set(optional).intersection(item), "construction row")
        key = item["id"]
        require(type(key) is str and re.fullmatch("[A-Za-z][A-Za-z0-9_-]{0,31}", key)
                and key not in result, "Invalid or duplicate construction ID")
        result[key] = item
    return result


def validate_detail(route, parts, model):
    for key,part in parts.items():
        if "role" in part:
            require((part["role"]=="cover" and part["features"]) or
                    (part["role"]=="cover_extension" and not part["features"]),
                    "Bind the main cover to a feature and leave extensions untagged")
        if "color" in part:
            require(type(part["color"]) is str and re.fullmatch("#[0-9a-fA-F]{6}",part["color"]),"Invalid display colour")
        cuts = part.get("machining",[])
        require(type(cuts) is list and len(cuts)<=16,"Limit machining to 16 features per part")
        if not cuts:
            continue
        shape = model["shapes"][key]
        require("panel_id" not in shape,"Edit panel machining at its source")
        w,d,h = solid(shape)["size_mm"]
        for op in cuts:
            require(type(op) is dict and op.get("kind") in ("hole","slot","mortise","tenon"),"Invalid machining feature")
            hole = op["kind"]=="hole"
            exact(op,("kind","face","center_mm","depth_mm","diameter_mm" if hole else "size_mm"))
            require(op["face"] in ("z_min","z_max"),"Machine from a local Z face")
            finite(op["depth_mm"],"machining depth",0.1,10000 if op["kind"]=="tenon" else min(h,10000))
            x,y = vector(op["center_mm"],2,"local feature center",0,100000)
            a,b = ([finite(op["diameter_mm"],"bore diameter",0.1,10000)]*2 if hole else
                   vector(op["size_mm"],2,"feature size",0.1,10000))
            require(a/2<=x<=w-a/2 and b/2<=y<=d-b/2,"Machining exceeds local stock bounds")
    for joint in route["joints"]:
        if "fit" in joint:
            fit = joint["fit"]
            require(type(fit) is dict,"Provide mating datums")
            from assembly_fit import normalize_joint
            normalize_joint(joint,model["shapes"])
            exact(fit,("points_mm","tolerance_mm")+(("frames","angle_deg") if "frames" in fit else ()))
            if "frames" in fit:
                finite(fit["angle_deg"],"angular tolerance",0,89)
                require(type(fit["frames"]) is list and len(fit["frames"])==2,"Provide two mating frames")
                for frame in fit["frames"]:
                    exact(frame,("normal","tangent"))
                    n,t = point(frame["normal"]),point(frame["tangent"])
                    require(max(abs(dot(n,n)-1),abs(dot(t,t)-1),abs(dot(n,t)))<1e-8,
                            "Use perpendicular unit vectors for the normal and tangent")
            finite(fit["tolerance_mm"],"joint tolerance",0,100)
            points = fit["points_mm"]
            require(type(points) is list and len(points)==2,"Provide two local mating points")
            for v in points:
                point(v)
    moves = rows(route.get("motions",[]),("id","parts","steps"),0,16,("delta_mm","axis","pivot_mm","angle_deg"))
    cost = 0
    for move in moves.values():
        group,n = move["parts"],move["steps"]
        require(type(group) is list and 1<=len(group)<=32 and all(type(k) is str and k in parts for k in group)
                and len(set(group))==len(group)<len(parts),"Use a unique moving group and a stationary reference")
        require(type(n) is int and 2<=n<=36,"Use 2 to 36 motion intervals")
        cost += n*len(group)*(len(parts)-len(group))
        if "delta_mm" in move:
            exact(move,("id","parts","steps","delta_mm"))
            unit(point(move["delta_mm"]))
        else:
            exact(move,("id","parts","steps","axis","pivot_mm","angle_deg"))
            unit(point(move["axis"]))
            point(move["pivot_mm"])
            require(finite(move["angle_deg"],"hinge angle",-180,180)!=0,"Specify a nonzero angle")
    require(cost<=100000,"Reduce the number of motion samples or moving parts")


def route_model(route, features, ir, topology=None):
    require(label(route["strategy"]) and label(route["tradeoff"]), "Explain the route and trade-off")
    parts = rows(route["parts"], ("id","features","function","material","process","fixed","geometry"), 1, 64, ("machining","color","role"))
    joints = rows(route["joints"], ("id","parts","method"), 0, 128, ("fit",))
    links = part_links(features.values(),parts,proposed=True)
    for part in parts.values():
        require(all(label(part[k]) for k in ("function","material","process"))
                and type(part["fixed"]) is bool, "Describe function, candidate material, process and locks")
    missing = [k for k,f in features.items() if f["critical"] and not links[k]]
    require(not missing,"Preserve all mandatory features in each candidate: "+", ".join(missing))
    require(all(label(j["method"]) for j in joints.values()), "Explain the proposed joint")
    order = list(parts)
    assembly = [dict(part=k, process=parts[k]["process"],
                     joints=[j for j,p in joints.items() if k in p["parts"]
                             and set(p["parts"]) <= set(order[:i+1])]) for i,k in enumerate(order)]
    counts = {k:dict(observed=f["count"], proposed_parts=len(links[k]))
              for k,f in features.items() if f["kind"] not in ("body","curved_profile","finish") and design_count(f) and design_count(f)!=len(links[k])}
    model = resolve(parts,joints,ir,features,topology)
    validate_detail(route,parts,model)
    return dict(model, feature_parts=links, review_counts=counts, assembly=assembly)


def repair_interface(spec,edit,report):
    """A repair keeps all prior members. New contacts must be measured before commit."""
    require(report and edit.get("route")==spec["selected"] and label(edit.get("reason"),480),
            "Repair the reviewed route and explain the correction")
    route = select_candidate(spec["routes"],spec["selected"])
    parts,joints = route["parts"],route["joints"]
    if "extend_cover" in edit:
        exact(edit,("route","extend_cover","reason","id","method"))
        key = edit["extend_cover"]
        require(type(edit["id"]) is str and re.fullmatch("[A-Za-z][A-Za-z0-9_-]{0,28}",edit["id"]),
                "Use a new extension ID up to 29 characters")
        cover = select_candidate(parts,key)
        row = next((c for c in report["covers"] if c["part"]==key),None)
        require(row and any(row["uncovered_mm"][k]>1e-5 for k in ("front","back")),"No measured depth shortfall")
        require(not row.get("extension"),"Resize the existing extension instead of stacking covers")
        shape = deepcopy(cover["geometry"])
        require(shape.get("plane")=="xz" and "quaternion_wxyz" not in shape and
                not cover.get("machining") and ("outline_mm" in shape or "bezier_mm" in shape),
                "An extension requires a plain XZ extrusion")
        for side in ("back","front"):
            length = row["uncovered_mm"][side]
            if length<=1e-5:
                continue
            name = edit["id"]+("_F" if side=="front" and row["uncovered_mm"]["back"]>1e-5 else "")
            require(len(name)<=29,"Use up to 27 characters to allow a front extension suffix")
            piece = deepcopy(shape)
            piece["thickness_mm"] = round(length,5)
            piece["origin_mm"][1] += shape["thickness_mm"] if side=="back" else -piece["thickness_mm"]
            parts.append(dict(cover,id=name,features=[],function=side.title()+" cover extension",
                              geometry=piece,fixed=False,role="cover_extension"))
            joints.append(dict(id="J_"+name,parts=[key,name],method=edit["method"]))
    else:
        key = edit["repair_joint"]
        require(any(t.get("joint")==key and t["code"] in ("JOINT_REVIEW","CONTACT_UNVERIFIED")
                    for t in report["findings"]),"Select a failed contact in the current solid review")
        joint = select_candidate(joints,key)
        fit = joint.get("fit")
        if fit:
            require("frames" not in fit and "bridge" in edit and "contact_points_mm" in edit,
                    "Keep declared datums. Use refit, or give two world contact_points_mm for an unframed fitted bridge.")
        else:
            require("contact_points_mm" not in edit,"Use contact_points_mm only on a declared point fit")
        a,b = joint["parts"]
        moving = {k for m in route.get("motions",[]) for k in m["parts"]}
        require(not {a,b}.intersection(moving),"Use linked replacements for moving interfaces")
        if "bridge" in edit:
            exact(edit,("route","reason","repair_joint","bridge","methods","new_joint")+(("contact_points_mm",) if fit else ()))
            part,methods = edit["bridge"],edit["methods"]
            if type(part) is dict and "fixed" not in part:
                part = dict(part,fixed=False)
            require(type(part) is dict and type(part.get("id")) is str and part.get("features")==[] and part.get("fixed") is False
                    and type(methods) is list and len(methods)==2,
                    "Supply one free, untagged joining member and two methods")
            parts.append(part)
            joint.update(parts=[a,part["id"]],method=methods[0])
            joints.append(dict(id=edit["new_joint"],parts=[part["id"],b],method=methods[1]))
            if fit:
                points = edit["contact_points_mm"]
                require(type(points) is list and len(points)==2 and points[0]!=points[1],
                        "Give two distinct world points in original endpoint order")
                for link,world in zip((joint,joints[-1]),points):
                    link["fit"] = dict(world_point_mm=point(world),tolerance_mm=fit["tolerance_mm"])
        else:
            exact(edit,("route","reason","repair_joint","replace_endpoint","anchor","method"))
            anchor = edit["anchor"]
            require(edit["replace_endpoint"] in (a,b) and type(anchor) is str and anchor not in moving|{a,b}
                    and any(p["id"]==anchor for p in parts),"Select an existing fixed-side anchor")
            joint.update(parts=[anchor if k==edit["replace_endpoint"] else k for k in (a,b)],method=edit["method"])
    return spec


def redundant_accessories(spec,route,target):
    """Only generated, unbound duplicates may be withdrawn from an unpromoted bank."""
    from design_integrity import protection_modes
    if "bank" not in spec:
        return {}
    locks = protection_modes(target["acceptance"])
    candidates = {}
    for feature in target["features"]:
        kind,ref = feature["kind"],feature["id"]
        if kind not in ("arm","tray") or locks.get(ref) in ("EXACT","PLACEMENT","PROFILE"):
            continue
        owners = [p for p in route["parts"] if ref in p["features"]]
        pattern,purpose = (("Mount","Rear profile extension") if kind=="arm" else ("Tray","Rimmed platform"))
        generated = [p for p in owners if re.fullmatch(pattern+r"[1-9][0-9]*",p["id"])
                     and p["function"]==purpose and p["features"]==[ref] and not p["fixed"] and "machining" not in p]
        if not generated or len(owners)-len(generated)!=design_count(feature):
            continue
        for p in generated:
            key = p["id"]
            if any(key in m["parts"] for m in route.get("motions",[])):
                continue
            parent = "Spine" if kind=="arm" else "Mount"+key[4:]
            if any(j["id"]=="J_"+key and j["parts"]==[parent,key] and "fit" not in j for j in route["joints"]):
                candidates[key] = ref
    # Do not orphan a retained part, a custom attachment or a fit.
    while True:
        count = len(candidates)
        for j in route["joints"]:
            a,b = j["parts"]
            if "fit" in j or j["id"]!="J_"+b or b not in candidates:
                candidates.pop(a,None)
                candidates.pop(b,None)
        if len(candidates)==count:
            break
    return candidates


def remove_duplicates(spec,edit,old,report):
    exact(edit,("route","reason","remove_generated"))
    require(edit["route"]==spec["selected"] and label(edit["reason"],480),"Explain the duplicate correction")
    route = select_candidate(spec["routes"],spec["selected"])
    allowed = redundant_accessories(spec,route,old["design_target"])
    keys = edit["remove_generated"]
    require(type(keys) is list and keys and all(type(k) is str for k in keys)
            and set(keys)==allowed.keys() and len(keys)==len(allowed),
            "Use only the complete remove_generated list from geometry preflight")
    duplicates = {x["feature"] for x in report["findings"] if x["code"]=="FEATURE_COUNT"}
    require(set(allowed.values())<=duplicates,"Only resolve measured feature overcounts")
    require(all(j["parts"][0] not in allowed or j["parts"][1] in allowed for j in route["joints"]),
            "Keep supports for retained members")
    route["parts"] = [p for p in route["parts"] if p["id"] not in allowed]
    route["joints"] = [j for j in route["joints"] if not allowed.keys() & set(j["parts"])]
    return spec


def apply_edit(spec, edit, store, pin, old, report=None):
    require(type(edit) is dict, "Use one construction edit")
    if "remount" in edit:
        exact(edit,("route","reason","remount"))
        require(edit["route"]==spec["selected"] and label(edit["reason"],480),
                "Explain the linked mounting adjustment on the selected candidate")
        shifts = rows(edit["remount"],("id","delta_mm"),1,64)
        for key,row in shifts.items():
            apply_edit(spec,dict(route=edit["route"],part=key,delta_mm=row["delta_mm"]),store,pin,old)
        return spec
    if "remove_generated" in edit:
        return remove_duplicates(spec,edit,old,report)
    if "refit" in edit:
        exact(edit,("route","reason","refit")+(("replacements",) if "replacements" in edit else ()))
        require(edit["route"]==spec["selected"] and label(edit["reason"],480),"Explain corrections to the selected route")
        route = select_candidate(spec["routes"],spec["selected"])
        if "replacements" in edit:
            apply_edit(spec,dict(route=edit["route"],replacements=edit["replacements"]),store,pin,old)
        for key,row in rows(edit["refit"],("id","world_point_mm"),1,128).items():
            matches = [j["id"] for j in route["joints"] if key in j["parts"]]
            require(any(j["id"]==key for j in route["joints"]),
                    f"refit.id needs a joint ID, received {key}. Connected joints: {matches[:10]}. "
                    "Read geometry preflight for refit_joint_ids. Use repair_joint for a gap without fit.")
            joint = select_candidate(route["joints"],key)
            require("fit" in joint,"Select a declared fit. Use repair_joint for an unbound contact")
            fit = joint["fit"]
            fit.pop("points_mm")
            fit["world_point_mm"] = point(row["world_point_mm"])
        return spec
    if "repair_joint" in edit or "extend_cover" in edit:
        return repair_interface(spec,edit,report)
    if "front_modes" in edit or "box_depth_mm" in edit:
        from storage_layout import change_functions
        return change_functions(spec,edit,old["design_target"])
    if "restore_revision" in edit:
        exact(edit, ["restore_revision"])
        revision = edit["restore_revision"]
        require(type(revision) is int and 1 <= revision < old["revision"], "Choose a previous revision")
        prior = next((d for _,d in history(store,pin,old) if d["revision"]==revision), None)
        require(prior and panel_inputs(prior["product_ir"])==panel_inputs(old["product_ir"])
                and prior["design_target"]==old["design_target"], "Restore only within the same target and panel model")
        # A study added to an existing panel design can be withdrawn. The new
        # revision inherits neither the approval nor the old delivery artifacts.
        return prior.get("construction",{}).get("spec")
    if "select" in edit:
        exact(edit, ["select","reason"])
        select_candidate(spec["routes"],edit["select"])
        spec.update(selected=edit["select"], reason=edit["reason"])
        return spec
    if "promote" in edit:
        exact(edit, ["promote"]+(["visual_review"] if "visual_review" in edit else []))
        require(edit["promote"]==spec["selected"] and "geometry" not in old["product_ir"],
                "Promote the selected route once on this revision")
        return spec
    if "replacements" in edit:
        exact(edit,("route","replacements","motions") if "motions" in edit else ("route","replacements"))
        route = select_candidate(spec["routes"],edit["route"])
        require(route["id"]==spec["selected"], "Edit the selected route")
        updates = rows(edit["replacements"],("id","geometry"),1,64)
        for key,change in updates.items():
            part = select_candidate(route["parts"],key)
            shape = change["geometry"]
            require(type(shape) is dict and not part["fixed"] and "panel_id" not in part["geometry"]
                    and "panel_id" not in shape, "Preserve fixed parts and bound panels")
            part["geometry"] = shape
        if "motions" in edit:
            route["motions"] = edit["motions"]
        return spec
    if "motions" in edit or "machining" in edit:
        route = select_candidate(spec["routes"],edit.get("route"))
        require(route["id"]==spec["selected"], "Edit the selected route")
        if "motions" in edit:
            exact(edit,("route","motions"))
            route["motions"] = edit["motions"]
        else:
            exact(edit,("route","part","machining"))
            part = select_candidate(route["parts"],edit["part"])
            require(not part["fixed"],"Preserve fixed machining")
            part["machining"] = edit["machining"]
        return spec
    recipe = "material" in edit or "process" in edit
    pose = "quaternion_wxyz" in edit
    fields = ["material","process"] if recipe else ["quaternion_wxyz"] if pose else (
        ["delta_mm"]+[k for k in ("frame","companions") if k in edit])
    exact(edit, ["route","part"]+fields)
    route = select_candidate(spec["routes"],edit["route"])
    require(route["id"]==spec["selected"], "Edit the selected route")
    part = select_candidate(route["parts"],edit["part"])
    if recipe:
        require(not part["fixed"] and label(edit["material"]) and label(edit["process"]),
                "Supply a free part with candidate material and process")
        part.update(material=edit["material"],process=edit["process"])
        return spec
    require(not part["fixed"] and "origin_mm" in part["geometry"],
            "Move a free profile. Edit bound panels and anchors at their source")
    if pose:
        part["geometry"]["quaternion_wxyz"] = edit["quaternion_wxyz"]
        return spec
    delta = point(edit["delta_mm"])
    require(any(delta),"Specify a nonzero translation")
    prior = old["product_ir"].get("geometry")
    if "frame" in edit:
        ref = edit["frame"]
        require(prior and type(ref) is str and ref in prior["parts"] and ref!=part["id"],
                "Move relative to a distinct promoted part")
        delta = transform(prior["parts"][ref]["axes"],delta)
    if "companions" in edit:
        require(prior,"Promote the route before moving an assembly")
        apply_edit(spec,dict(route=route["id"],replacements=edit["companions"]),store,pin,old)
    shape = part["geometry"]
    shape["origin_mm"] = [a+b for a,b in zip(shape["origin_mm"],delta)]
    return spec


def affected_chain(changed, joints):
    """Undirected interfaces bound the conservative review scope, not the actual edits."""
    adjacency = {}
    for joint in joints:
        a,b = joint["parts"]
        adjacency.setdefault(a,set()).add(b)
        adjacency.setdefault(b,set()).add(a)
    seen,frontier,layers = set(changed),set(changed),[]
    while frontier:
        frontier = {b for a in frontier for b in adjacency.get(a,())} - seen
        if frontier:
            layers.append(sorted(frontier))
            seen.update(frontier)
    return layers


def impact(route, model, previous):
    key = route["id"]
    before = previous.get("models",{}).get(key,{})
    switched = previous.get("spec",{}).get("selected") != key
    prior_shapes = before.get("shapes",{})
    changed = {k for k,v in model["shapes"].items() if switched or prior_shapes.get(k)!=v}
    if not switched:
        prior = select_candidate(previous["spec"]["routes"],key)
        prior_moves,current_moves = ({m["id"]:m for m in r.get("motions",[])} for r in (prior,route))
        for mid in prior_moves.keys()|current_moves.keys():
            if prior_moves.get(mid)!=current_moves.get(mid):
                changed.update(k for moves in (prior_moves,current_moves) for k in moves.get(mid,{}).get("parts",[]))
        by_id = {p["id"]:p for p in prior["parts"]}
        changed.update(p["id"] for p in route["parts"] if p!=by_id.get(p["id"]))
    removed = set(prior_shapes)-model["shapes"].keys()
    lost_joints = [] if switched else sorted({j["id"] for j in prior["joints"]}-{j["id"] for j in route["joints"]})
    changed.update(removed)
    prior_links = {} if switched else {j["id"]:j for j in prior["joints"]}
    joints = [j for j in route["joints"] if changed.intersection(j["parts"]) or prior_links.get(j["id"])!=j]
    changed_ends = {k for j in joints if prior_links.get(j["id"])!=j for k in j["parts"]}
    layers = affected_chain(changed|changed_ends,route["joints"])
    related = changed.union(changed_ends,*layers)
    spans = {k:dict(before_mm=prior_shapes.get(k,{}).get("axis_length_mm"),
                    after_mm=model["shapes"][k]["axis_length_mm"])
             for k in sorted(changed-removed) if "axis_length_mm" in model["shapes"][k]}
    panels = {k:model["shapes"][k] for k in sorted(changed-removed) if "panel_id" in model["shapes"][k]}
    return dict(changed_parts=sorted(changed),removed_parts=sorted(removed),removed_joints=lost_joints,span_changes=spans, joints=[j["id"] for j in joints],
                panel_dependencies={k:{name:v[name] for name in ("panel_id","connections","operations","stock_id")}
                                    for k,v in panels.items()},
                review_layers=layers, review_parts=sorted(related), processes=[s for s in model["assembly"] if s["part"] in related],
                features=[k for k,ids in model["feature_parts"].items() if changed.intersection(ids)])


def project(spec, doc, topology=None):
    features = {r["id"]:r for r in doc["design_target"]["features"]}
    return {r["id"]:route_model(r,features,doc["product_ir"],topology[r["id"]] if topology is not None else None) for r in spec["routes"]}


def expand(doc):
    """Rebuild derived views only from the immutable input and its own Product IR."""
    study = doc["construction"]
    if "models" in study:
        return study
    require(study["panel_model_sha256"]==digest(panel_inputs(doc["product_ir"])), "Construction model changed")
    models = project(study["spec"],doc,study.get("topology"))
    require(digest(models)==study["projection_sha256"], "Construction projection changed. Recheck this revision")
    return dict(study,models=models)


def stored_view(doc):
    """Only old revisions may need live graph reconstruction. Edits still call expand."""
    from calculations import CalculationError
    try:
        return expand(doc)
    except CalculationError:
        return None


def record(doc, old, request, store, pin, *, workspace=None):
    previous = expand(old) if old and "construction" in old else {}
    edit = request.get("construction_edit",{})
    promoted = bool(old and old["product_ir"].get("geometry"))
    baseline = None
    if "reframe" in edit:
        from visual_review import reframe
        require(workspace and old,"Use a local draft with a verified original")
        reframe(doc,old,edit,workspace)
        if not previous:
            return
        spec = deepcopy(previous["spec"])
    elif "retrace" in edit:
        from visual_review import retrace
        retrace(doc,old,edit)
        if "sliding_storage" in edit:
            require(not previous or ("bank" in previous["spec"] and
                    not any(p["fixed"] for route in previous["spec"]["routes"] for p in route["parts"])),
                    "Keep fixed geometry on a retrace")
            spec = {"sliding_storage":edit["sliding_storage"]}
        elif previous:
            require(not any("seams_mm" in change for change in edit["retrace"].values()),
                    "Rebuild the bank with sliding_storage when changing design seams")
            spec = deepcopy(previous["spec"])
        else:
            return
    elif "construction" in request:
        require(not previous, "Edit the existing construction separately")
        spec = deepcopy(request["construction"])
    elif "construction_edit" in request:
        require(previous, "Propose construction before editing it")
        require(type(edit) is dict,"Use one construction edit")
        if "remove_generated" in edit:
            require(not promoted and not old.get("geometry_locks") and not old.get("design_lineage")
                    and old["state"]!="REVIEWED","Only remove measured duplicates before formal locks")
        if "remount" in edit:
            require(not promoted and old["state"]!="REVIEWED",
                    "Use remount on candidates only. Use linked replacements and geometry review after promotion.")
        if {"repair_joint","extend_cover","remove_generated","remount"} & edit.keys() or ("refit" in edit and not promoted):
            if promoted:
                import local_consent
                baseline,_ = local_consent.geometry_report(store.folder,pin,old)
            else:
                from geometry_review import candidate_report
                prior = previous["spec"]
                route = select_candidate(prior["routes"],prior["selected"])
                geometry = compile_geometry(route,previous["models"][route["id"]],old["design_target"],old["selection"],prior)
                if "refit" in edit:
                    eligible = [j["id"] for j in route["joints"] if "fit" in j]
                    for key in rows(edit["refit"],("id","world_point_mm"),1,128):
                        require(key in eligible,f"refit.id needs a fitted joint ID, received {key}. "
                                f"Eligible: {eligible[:16]}. Use repair_joint for static gaps or remount for placement.")
                if "remount" in edit:
                    from assembly_fit import freedoms
                    freedom = freedoms(geometry)
                    for key in rows(edit["remount"],("id","delta_mm"),1,64):
                        require(freedom.get(key) in ("REMOUNT","AXIAL_FIT","EDITABLE"),
                                f"Cannot remount {key}: {freedom.get(key,'UNKNOWN_PART')}. Preserve anchors and placement locks.")
                baseline = candidate_report(old,pin,geometry)
        spec = apply_edit(deepcopy(previous["spec"]), edit, store, pin, old, baseline)
        if spec is None:
            return
        if "restore_revision" in edit:
            restored = next(d for _,d in history(store,pin,old) if d["revision"]==edit["restore_revision"])
            promoted = bool(restored["product_ir"].get("geometry"))
        else:
            promoted = "promote" in edit or (promoted and "select" not in edit)
        require(spec!=previous["spec"] or promoted!=bool(old["product_ir"].get("geometry")), "No construction change")
    elif previous:
        spec = previous["spec"]
    else:
        return
    require("design_target" in doc, "Bind construction to the reference design")
    if type(spec) is dict and "sliding_storage" in spec:
        from storage_layout import compile_storage
        exact(spec,["sliding_storage"])
        target = doc["design_target"]
        spec = compile_storage(spec["sliding_storage"],target["features"],target["acceptance"].get("front_use"))
    elif "construction" in request:
        require(type(spec) is dict and "bank" not in spec,"Use sliding_storage to generate a bank")
    if type(spec) is dict and "construction" in request and type(spec.get("routes")) is list:
        for route in spec["routes"]:
            if type(route) is dict and type(route.get("parts")) is list:
                for part in route["parts"]:
                    if type(part) is dict:
                        part.setdefault("fixed",False)
    exact(spec, ("scale_basis","selected","reason","routes")+(("bank",) if "bank" in spec else ()), "construction")
    routes = rows(spec["routes"], ("id","strategy","tradeoff","parts","joints"), 1, 3, ("motions",))
    selected = spec["selected"]
    require(label(spec["scale_basis"]) and label(spec["reason"]) and type(selected) is str and selected in routes,
            "Explain scale, selected route and recommendation")
    features = doc["design_target"]["features"]
    models = project(spec,doc)
    if "refit" in edit:
        require(spec!=previous["spec"],"No construction change")
    for ref in doc["design_target"]["acceptance"].get("locked_features",[]):
        require(all(m["feature_parts"][ref] for m in models.values()),"Missing locked feature "+ref)
    for k,route in routes.items():
        prior = previous.get("models",{}).get(k)
        if prior and "sliding_storage" in edit:
            require(prior["shapes"].keys()<=models[k]["shapes"].keys(),
                    "Rebuild would discard existing parts. Restore the pre-repair candidate first.")
        # A regenerated bank is a new candidate. Require solid preflight in its visual review.
        if prior and "sliding_storage" not in edit and not baseline and not (promoted and old["product_ir"].get("geometry")):
            old_pairs = {tuple(pair) for pair in prior["screen"]["potential_overlaps"]}
            for pair in models[k]["screen"]["potential_overlaps"]:
                require(tuple(pair) in old_pairs,
                        "Possible new envelope overlap. Review clearance before moving: "+" / ".join(pair))
        if prior:
            for p in route["parts"]:
                if p["fixed"]:
                    pid = p["id"]
                    require(prior["shapes"][pid]==models[k]["shapes"][pid],
                            "Edit conflicts with fixed geometry: "+pid)
    model = models[selected]
    if not promoted and not baseline and {"delta_mm","replacements","quaternion_wxyz","machining"} & edit.keys():
        from design_integrity import feature_locks
        prior = previous["spec"]
        before = select_candidate(prior["routes"],selected)
        def locks(route,projection,study):
            return feature_locks(compile_geometry(route,projection,doc["design_target"],doc["selection"],study))
        original = locks(before,previous["models"][selected],prior)
        current = locks(routes[selected],model,spec)
        conflicts = [ref for ref,value in original.items() if current.get(ref)!=value]
        require(not conflicts,"Candidate edit violates protected features: "+", ".join(conflicts))
    pending = ["ENGINEERING_BINDING","MATERIAL_PROPERTIES","PROCESS_FEASIBILITY"]
    if model["review_counts"]:
        pending.append("FEATURE_QUANTITIES")
    if routes[selected]["joints"]:
        pending.extend(["JOINT_FIT","ASSEMBLY_CLEARANCE"])
    if any("outline_mm" in v for v in model["shapes"].values()):
        pending.append("PROFILE_VALIDITY")
    if any(f["kind"] in ("tray","arm","foot","support") and model["feature_parts"][f["id"]] for f in features):
        pending.extend(["LOAD_PATH","ECCENTRIC_LOAD","STABILITY"])
    if any(f["kind"] in ("front","drawer","front_zone") and model["feature_parts"][f["id"]] for f in features):
        pending.append("OPENING_REQUIREMENTS")
    # A full start request was already bound by command digest. Keep the spec once.
    if "construction" in doc["turn"]:
        doc["turn"] = dict(doc["turn"])
        doc["turn"].pop("construction")
        doc["turn"]["construction_sha256"] = digest(spec)
    doc["construction"] = dict(spec=spec,projection_sha256=digest(models),
        topology={key:model["topology"] for key,model in models.items()},
        status="ENGINEERING_DRAFT" if promoted else "PROPOSAL_ONLY",
        revision=doc["revision"], panel_model_sha256=digest(doc["product_ir"]),
        impact=impact(routes[selected],models[selected],previous),
        pending=pending)
    if promoted or baseline:
        geometry = compile_geometry(routes[selected],model,doc["design_target"],doc["selection"],spec)
    if baseline and not promoted:
        from geometry_review import candidate_report, check_repair
        require(old["design_target"]==doc["design_target"] and
                panel_inputs(old["product_ir"])==panel_inputs(doc["product_ir"]),
                "Fit one unchanged design target and panel study at a time")
        # Both alternatives use the same signed panel review. No new revision exists yet.
        after = candidate_report(dict(old,construction=doc["construction"]),pin,geometry)
        locks = deepcopy(baseline["locked_features"])
        if "remove_generated" in edit:
            removed = edit["remove_generated"]
            prior_route = select_candidate(previous["spec"]["routes"],selected)
            for ref in set(redundant_accessories(previous["spec"],prior_route,old["design_target"]).values()):
                if ref in locks:
                    if "count" in locks[ref]:
                        locks[ref] = {"count":sum(ref in p["features"] for p in routes[selected]["parts"])}
                    else:
                        for key in removed:
                            locks[ref].pop(key,None)
            require(len(after["findings"])<len(baseline["findings"]),"Removal must improve measured findings")
        require(after["locked_features"]==locks,"Preserve reference protections during fitting")
        check_repair(baseline,after,edit)
        from assembly_views import difference
        doc["construction"]["impact"]["preflight"] = dict(
            before_findings=len(baseline["findings"]),after_findings=len(after["findings"]),
            before_interference=len(baseline["interference"]),after_interference=len(after["interference"]),
            silhouettes=difference(baseline["assembly_views"],after["assembly_views"]),
            visual_acceptance="PENDING_HOST_COMPARISON")
    if promoted:
        if "promote" in edit:
            from assembly_fit import blocked_pairs, datum_issues, freedoms
            invalid = datum_issues(geometry)
            require(not invalid,"Resolve local datum conflicts before promotion: "+", ".join(j["id"] for j in invalid[:12])+
                    ". Use geometry preflight then refit with world_point_mm, or bridge a measured gap.")
            from visual_review import confirm, marked
            if marked(doc["design_target"]) or "visual_review" in edit:
                confirm(store,pin,doc["design_target"],geometry,edit.get("visual_review"),workspace)
            freedom = freedoms(geometry)
            if "visual_review" not in edit and any(all(freedom[k]=="FIXED" for k in pair) for pair in model["screen"]["potential_overlaps"]):
                # Envelopes alone cannot establish interference on a traced or curved member.
                from geometry_review import candidate_report
                report = candidate_report(old,pin,geometry)
                blocked = blocked_pairs(report["interference"],freedom)
                require(not blocked,"Fixed members intersect: "+", ".join("/".join(pair) for pair in blocked[:8])+
                        ". Inspect geometry preflight and revise the candidate before locking.")
        doc["product_ir"]["geometry"] = geometry
        doc["state"] = "DRAFT"
        doc["intent"] = dict(status="ENGINEERING_DRAFT",route=selected)
        pending[0] = "SOLID_REVIEW"
        doc["delta"]["geometry"] = dict(sha256=geometry["sha256"],parts=doc["construction"]["impact"]["changed_parts"])


GUIDANCE = ("Use guide.resume with reply geometry preflight before promotion. Resolve failed datums and clashes before locking. Use geometry inspect PART_ID for shape, fit and locks. Recheck the original independently and request geometry visual with visual_check. "
            "Use construction_edit to revise or promote the selected route before geometry review.")


def handoff(response, study, *, guide):
    if not response.get("guide"):
        return
    if guide and response["ok"] and not response.get("notice"):
        response["guide"].update(actor="HOST", instruction=GUIDANCE)
    if len(encode(study)) <= 24000:
        response["construction"] = study
        return
    spec = study["spec"]
    response["construction"] = dict(status=study["status"],revision=study["revision"],
        selected=spec["selected"], reason=spec["reason"], pending=study["pending"],
        routes=[dict(id=r["id"],strategy=r["strategy"],tradeoff=r["tradeoff"]) for r in spec["routes"]],
        changed_parts=study["impact"]["changed_parts"], review_parts=study["impact"]["review_parts"],
        detail="Read view full on this revision for geometry, interfaces, stock and process details.")
