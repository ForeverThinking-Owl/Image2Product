"""Compare reference intent with measured geometry before accepting a local edit."""
import re
from math import hypot
from design_target import digest
from library import require

EPS = 1e-5


def cover_checks(parts, features, bounds, issue, interfaces=(), moving=(), bank=False):
    """A traced front establishes the XZ datum. Extents screen coverage, not likeness."""
    kinds = {f["id"]:f["kind"] for f in features}
    def linked(part, kind):
        return any(kinds.get(ref)==kind for ref in part["features"])
    bodies = [bounds[k] for k,p in parts.items() if linked(p,"body") or linked(p,"curved_profile")
              or (bank and k in ("Left","Right","Spine"))]
    covers = []
    for feature in features:
        if not feature.get("seams_mm"):
            continue
        seams = feature["seams_mm"]
        for key,face in parts.items():
            band = face.get("band",{})
            if band.get("feature")!=feature["id"] or band["index"]!=len(seams)-1:
                continue
            x,z,u,v = seams[-1]
            dx = face["origin_mm"][0]-min(x,u,seams[-2][0],seams[-2][2])
            dz = face["origin_mm"][2]-min(seams[-2][1],seams[-2][3])-band["gap_mm"]/2
            front = bounds[key][1]
            back = max([bounds[key][4]]+[b[4] for b in bodies])
            for k,p in parts.items():
                box = bounds[k]
                explicit = p.get("role")=="cover" or linked(p,"cover")
                # A high decorative profile spanning the top seam also needs comparison.
                candidate = linked(p,"decoration") and box[5]>max(z,v)+dz and box[0]<=x+dx+EPS and box[3]>=u+dx-EPS
                if not (explicit or candidate):
                    continue
                # Only a matching, static continuation with a measured face contact can
                # extend an existing cover. Disconnected bounding boxes are insufficient.
                extensions = []
                for joint in interfaces:
                    if k not in joint["parts"] or joint.get("contact_mm2",0)<=EPS or joint["gap_mm"]>EPS:
                        continue
                    peer = next((q for q in joint["parts"] if q!=k),None)
                    other = parts.get(peer,{})
                    if other.get("role")!="cover_extension" or peer in moving or k in moving:
                        continue
                    extra = bounds[peer]
                    if (not other.get("machining") and not p.get("machining") and
                            p["profile"]==other["profile"] and p["axes"]==other["axes"] and
                            p["size_mm"][:2]==other["size_mm"][:2] and
                            abs(abs(p["axes"][2][1])-1)<EPS and
                            (abs(bounds[k][4]-extra[1])<EPS or abs(bounds[k][1]-extra[4])<EPS) and
                            all(abs(box[i]-extra[i])<EPS for i in (0,2,3,5))):
                        box = list(box)
                        box[1],box[4] = min(box[1],extra[1]),max(box[4],extra[4])
                        extensions.append(peer)
                gaps = [max(0,box[1]-front),max(0,back-box[4]),max(0,box[0]-x-dx),max(0,u+dx-box[3])]
                missing = max(gaps)>EPS or box[5]<max(z,v)+dz-EPS
                covers.append(dict(part=k,front=key,extension=extensions[0] if extensions else None,extensions=extensions,required_y_mm=[front,back],actual_y_mm=[box[1],box[4]],
                                   uncovered_mm=dict(zip(("front","back","left","right"),gaps)),
                                   status="INCOMPLETE" if missing else "EXTENTS_ONLY"))
                if missing:
                    issue("COVER_SPAN" if explicit else "VERIFY_TOP_PROFILE",[k,key],feature=feature["id"])
    assessed = {row["part"] for row in covers}
    for k,p in parts.items():
        if k not in assessed and (p.get("role")=="cover" or linked(p,"cover")):
            issue("COVER_DATUM_REQUIRED",[k])
    return covers


def storage_checks(geometry, report, usable, values, issue):
    """Use the machined pocket and its moving guide, never guide length as clear depth."""
    parts = geometry["parts"]
    bounds = report["bounds_mm"]
    boxes = []
    for opening in report["openings"]:
        key = opening["part"]
        if "opening_mm" not in opening:
            continue
        moves = [m for m in report["motions"] if key in m["parts"]]
        if len(moves)!=1 or "delta_mm" not in moves[0]:
            continue
        move = moves[0]
        dx,dy,dz = move["delta_mm"]
        if dx or dz:
            continue
        guides = set()
        for j in report["interfaces"]:
            if key in j["parts"]:
                guides.update(set(j["parts"]).intersection(move["parts"])-{key})
        sliders = {k for j in report["interfaces"] if j["id"] in move.get("end_gaps_mm",{})
                   for k in j["parts"] if k in guides}
        box = bounds[key]
        def mount(k):
            b = bounds[k]
            if abs(b[5]-box[2])<=EPS:
                return "UNDER"
            if min(abs(b[3]-box[0]),abs(box[3]-b[0]))<=EPS:
                return "SIDE"
            return "OTHER"
        locations = {mount(k) for k in sliders}
        boxes.append(dict(part=key,opening_mm=opening["opening_mm"],clear_depth_mm=opening["opening_mm"][1],
                          clear_height_mm=opening["depth_mm"],travel_mm=abs(dy),usable=key in usable,
                          guide_parts=sorted(sliders),mount=next(iter(locations)) if len(locations)==1 else "UNVERIFIED",
                          construction="MILLED_POCKET" if parts[key].get("recess") else "UNVERIFIED"))
    if usable and len(usable)==sum(b["usable"] for b in boxes):
        for metric in ("clear_depth_mm","clear_height_mm","travel_mm"):
            values[metric] = min(b[metric] for b in boxes if b["usable"])
    # Only explicit construction claims are hints. Numerical targets come from structured goals.
    text = geometry["basis"]["acceptance"]["adaptation"]
    match = re.search(r"(?:净深|(?:clear|usable|internal)\s+depth)\s*(?:约|为|of|is|[:：≈])?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)",text,re.I)
    for b in boxes:
        if match and abs(float(match[1])-b["clear_depth_mm"])>EPS:
            issue("VERIFY_DEPTH_CLAIM",[b["part"]],claimed_mm=float(match[1]),actual_mm=b["clear_depth_mm"])
        if re.search(r"侧装(?:式)?滑轨|side[- ]mount(?:ed)? (?:guide|slide)",text,re.I) and b["mount"]=="UNDER":
            issue("VERIFY_GUIDE_CLAIM",[b["part"]],actual=b["mount"])
        if b["construction"]=="MILLED_POCKET" and re.search(r"底板.{0,12}侧板.{0,12}后板|assembled from (?:separate )?panels",text,re.I):
            issue("VERIFY_BOX_CLAIM",[b["part"]],actual=b["construction"])
    return boxes



def front_checks(geometry, report, supported, groups, attached, issue):
    """Independent of the recipe: count motions and usable cavities in the assembled model."""
    required = geometry["basis"]["acceptance"].get("front_use")
    plan = geometry.get("front_plan")
    banded = {k for k,p in geometry["parts"].items() if p.get("band")}
    rows = []
    for feature in geometry["feature_inventory"]:
        if "seams_mm" not in feature:
            continue
        ref = feature["id"]
        for index in range(1,feature["count"]+1):
            requested = required["modes"][index-1] if required and required["feature"]==ref else "PROPOSE"
            expected = plan["modes"][index-1] if plan and plan["feature"]==ref else requested
            ids = [k for k,p in geometry["parts"].items() if p.get("band",{}).get("feature")==ref
                   and p["band"]["index"]==index]
            moves = [m for m in report["motions"] if set(ids).intersection(m["parts"])]
            boxes = sorted({k for m in moves for k in m["parts"] if k in groups})
            actual = "UNVERIFIED"
            if len(ids)==1:
                face, = ids
                if not moves and {face,*attached[face]}<=supported:
                    actual = "FIXED"
                if (len(moves)==1 and "delta_mm" in moves[0] and len(boxes)==1
                        and banded.intersection(moves[0]["parts"])=={face}
                        and sum(boxes[0] in m["parts"] for m in report["motions"])==1):
                    actual = "SLIDE"
            if any(mode not in ("PROPOSE",actual) for mode in (requested,expected)):
                issue("FRONT_FUNCTION",ids,feature=ref,index=index,expected=expected,actual=actual)
            rows.append(dict(feature=ref,index=index,faces=ids,requested=requested,design=expected,
                             actual=actual,boxes=boxes,motions=[m["id"] for m in moves]))
    return rows


def retired_devices(before, after):
    """A functional edit can retire only the mechanisms of explicitly deactivated faces."""
    parts = set(before["bounds_mm"])-after["bounds_mm"].keys()
    faces = {pid for b in after["fronts"] if b["design"]==b["actual"]=="FIXED" for pid in b["faces"]}
    moves = {m["id"] for m in before["motions"] if faces.intersection(m["parts"])}
    joints = {j["id"] for j in before["interfaces"] if parts.intersection(j["parts"])}
    return dict(motions=moves,storage=parts,openings=parts,interfaces=joints)

def regressions(before, after, *, reconfigure=False, fitting=False, duplicates=()):
    """Protect each passing component, not just totals which can hide a swapped failure."""
    # A blocked tray has no prior support result. Once its failed duplicate
    # is removed, carry the same unresolved support finding on the retained tray.
    duplicate_support = {k for x in before["findings"] if x["code"]=="TRAY_SUPPORT"
                         for k in x["parts"] if k in duplicates}
    groups = [set(x["parts"]) for x in before["findings"] if x["code"]=="FEATURE_COUNT"]
    exposed = {k for x in before["findings"] if x["code"]=="CHECK_OPENING" for k in x["parts"]
               if any(k in g and duplicate_support.intersection(g,x.get("obstructions",[])) for g in groups)}
    def faults(r):
        errors = set()
        for f in r["findings"]:
            if f["code"]=="TRAY_SUPPORT" and r is after and len(f["parts"])==1 and f["parts"][0] in exposed:
                continue
            errors.add((f["code"],"/".join(f["parts"]),f.get("joint"),f.get("motion"),f.get("feature"),f.get("goal")))
        for pair in r["interference"]:
            errors.add(("INTERFERENCE","/".join(sorted(pair["parts"]))))
        for motion in r["motions"]:
            if motion["status"] not in ("SAMPLED_CLEAR","SWEPT_BOX_CLEAR"):
                errors.add(("MOTION",motion["id"]))
        return errors
    failed = {" ".join(str(s) for s in entry if s) for entry in faults(after)-faults(before)}
    # Compare the magnitude even when a failure already existed under the same ID.
    def gap(g):
        if g.get("actual") is None:
            return None
        delta = g["actual"]-g["value"]
        return {"eq":abs(delta),"min":max(0,-delta),"max":max(0,delta)}[g["operator"]]
    def goals(report):
        return report["goals"]+((report.get("lineage") or {}).get("prior_goals",[]))
    def identity(g):
        return tuple(g[k] for k in ("id","metric","operator","value"))
    current = {identity(g):g for g in goals(after)}
    for g in goals(before):
        if gap(g) is None:
            continue
        new = current.get(identity(g))
        if not new or gap(new) is None or gap(new)>gap(g)+EPS:
            failed.add("Worse goal "+g["id"]+" ("+str(g["actual"])+" -> "+str((new or {}).get("actual"))+")")
    overlaps = {tuple(sorted(row["parts"])):row["volume_mm3"] for row in before["interference"]}
    for row in after["interference"]:
        pair = tuple(sorted(row["parts"]))
        if pair in overlaps and row["volume_mm3"]>overlaps[pair]+max(EPS,overlaps[pair]*1e-7):
            failed.add("Increased interference "+"/".join(pair))
    prior = {j["id"]:j for j in before["interfaces"]}
    for j in after["interfaces"]:
        old = prior.get(j["id"])
        if old and (j.get("gap_mm") or 0)>max(old.get("gap_mm") or 0,before.get("gap_threshold_mm",0))+EPS:
            failed.add("Wider joint gap "+j["id"])
        if old and "fit" in old and "fit" in j and old["parts"]==j["parts"]:
            prev,now = old["fit"],j["fit"]
            if now["datum_error_mm"]>max(prev["datum_error_mm"],prev["tolerance_mm"])+EPS:
                failed.add("Worse datum mismatch "+j["id"])
    covers = {r["part"]:r["uncovered_mm"] for r in before["covers"]}
    for row in after["covers"]:
        if row["part"] in covers and any(v>covers[row["part"]][k]+EPS for k,v in row["uncovered_mm"].items()):
            failed.add("Increased uncovered span "+row["part"])
    def deviations(report):
        reference = report.get("reference",{})
        # Front landmarks and the external silhouette can refer to the same feature.
        return {(kind,r["feature"]):r for kind in ("checks","contours") for r in reference.get(kind,[])
                if (fitting or r.get("limit") is not None) and "max_error_ratio" in r}
    def covered(row):
        return {s["y"] for s in row.get("samples_px",[]) if s["observed_x"] and s["model_x"]}
    updated = deviations(after)
    for key,old in deviations(before).items():
        new = updated.get(key)
        ceiling = max(old.get("limit") or 0,old["max_error_ratio"])
        if (not new or new.get("matched_rows",0)<old.get("matched_rows",0) or
                (fitting and not covered(old)<=covered(new)) or new["max_error_ratio"]>ceiling+EPS):
            failed.add("Worse reference deviation "+key[1]+" ("+key[0]+")")
    retired = retired_devices(before,after) if reconfigure else {}
    if duplicates:
        for key in ("rimmed_tray_count","storage_count"):
            if after["function_counts"][key]<before["function_counts"][key]:
                failed.add("Lost usable function "+key)
        retired["openings"] = set(duplicates)
    before_moves = {m["id"]:m for m in before["motions"]}
    for move in after["motions"]:
        prior = before_moves.get(move["id"])
        if prior and prior["status"] in ("SAMPLED_CLEAR","SWEPT_BOX_CLEAR") and (
                not set(prior["parts"])<=set(move["parts"]) or move["steps"]<prior["steps"]):
            failed.add("Preserve motion group and sample coverage "+move["id"])
    for field,key,test in (
        ("motions","id",lambda m:m["status"] in ("SAMPLED_CLEAR","SWEPT_BOX_CLEAR")),
        ("openings","part",lambda o:o["status"]=="OPEN"),
        ("storage","part",lambda b:b["usable"]),
        ("covers","part",lambda c:c["status"]=="EXTENTS_ONLY"),
        ("interfaces","id",lambda j:j.get("contact_mm2",0)>EPS),
        ("goals","id",lambda goal:goal["status"]=="MET")):
        def passed(r):
            return {row[key] for row in r[field] if test(row)}
        failed.update(field+" "+k for k in passed(before)-passed(after)-retired.get(field,set()))
    for metric in ("storage_count","rimmed_tray_count"):
        loss = before["function_counts"][metric]-after["function_counts"][metric]
        allowed = sum(b["usable"] and b["part"] in retired.get("storage",()) for b in before["storage"])
        if loss>(allowed if metric=="storage_count" else 0):
            failed.add(metric)
    return sorted(failed)


def translation_baseline(old,doc,before,edit):
    """Freeze the comparison frame and locks before checking a new CAD result."""
    g = old["product_ir"]["geometry"]
    key = edit["part"]
    frame = edit.get("frame")
    if frame:
        require(frame in g["parts"] and frame!=key,"Choose a distinct assembly datum")
    source = g["parts"][key]
    linked = {k for j in g["connections"].values() if key in j["parts"] for k in j["parts"]}-{key}
    allowed = {row["id"] for row in edit.get("companions",[])}
    require(allowed<=linked and frame not in allowed,"Only attached companions may change during a translation")
    # Existing two-end members derive placement from both parents.
    route = next(r for r in old["construction"]["spec"]["routes"] if r["id"]==g["route"])
    for p in route["parts"]:
        if any(end["part"] in allowed|{key} for end in p["geometry"].get("ends",[])):
            allowed.add(p["id"])
    require(frame not in allowed,"The reference must stay fixed")
    return dict(baseline=doc["parent"],part=key,frame=frame,delta_mm=edit["delta_mm"],
                allowed=sorted(allowed),bounds_mm=before["bounds_mm"][key],
                axes=g["parts"][frame]["axes"] if frame else [[1,0,0],[0,1,0],[0,0,1]],
                frame_bounds_mm=before["bounds_mm"][frame] if frame else [0]*6,
                shape_sha256=digest({k:v for k,v in source.items() if k!="origin_mm"}),
                locked_sha256=locked_digest(g,key,allowed),tolerance_mm=EPS)


def locked_digest(g,key,allowed):
    return digest(dict(parts={k:v for k,v in g["parts"].items() if k!=key and k not in allowed},
                       features=g["feature_inventory"],target=g["target_sha256"],
                       motions=g["motions"],connections=g["connections"]))


def translation_check(contract,geometry,bounds):
    """Measure relative motion from the STEP-verified world bounds, independent of placement code."""
    key,frame = contract["part"],contract["frame"]
    a,b = contract["bounds_mm"],bounds[key]
    c = contract["frame_bounds_mm"]
    d = bounds[frame] if frame else c
    def center(box,i):
        return (box[i]+box[i+3])/2
    relative = [center(b,i)-center(d,i)-center(a,i)+center(c,i) for i in range(3)]
    local = [sum(x*y for x,y in zip(relative,row)) for row in contract["axes"]]
    requested = contract["delta_mm"]
    unit = [x/hypot(*requested) for x in requested]
    along = sum(x*y for x,y in zip(local,unit))
    cross = hypot(*(x-along*y for x,y in zip(local,unit)))
    part = geometry["parts"][key]
    shape = digest({k:v for k,v in part.items() if k!="origin_mm"})==contract["shape_sha256"]
    locked = locked_digest(geometry,key,contract["allowed"])==contract["locked_sha256"]
    size_error = max(abs(b[i+3]-b[i]-a[i+3]+a[i]) for i in range(3))
    tol = contract["tolerance_mm"]
    met = locked and shape and size_error<=tol and hypot(*(x-y for x,y in zip(local,requested)))<=tol
    return dict(part=key,frame=frame,baseline=contract["baseline"],requested_mm=requested,actual_mm=local,
                along_mm=along,drift_mm=cross,size_error_mm=size_error,shape_preserved=shape,
                locks_preserved=locked,companions=contract["allowed"],tolerance_mm=tol,met=met)


def protection_modes(acceptance):
    modes = {k:"EXACT" for k in acceptance.get("locked_features",[])}
    modes.update({r["feature"]:r["mode"] for r in acceptance.get("protect",[])})
    return modes


def feature_locks(geometry):
    """Lock actual local geometry, machining and placement, independent of display labels."""
    modes = protection_modes(geometry["basis"]["acceptance"])
    shape = ("size_mm","profile","machining","band","recess")
    pose = ("axes","origin_mm")
    locks = {}
    for ref,mode in modes.items():
        parts = {k:p for k,p in geometry["parts"].items() if ref in p["features"]}
        if mode=="COUNT":
            locks[ref] = {"count":len(parts)} if parts else {}
            continue
        if mode=="PROFILE":
            # Preserve the projected footprint in the two local axes, allow axial fit.
            from product_geometry import dot
            locks[ref] = {key:digest(dict(axes=p["axes"],size=p["size_mm"][:2],
                plane_position=[round(dot(p["origin_mm"],v),7) for v in p["axes"][:2]],
                contour={name:p[name] for name in shape[1:] if name in p})) for key,p in parts.items()}
            continue
        fields = {"EXACT":pose+shape,"SHAPE":shape,"PLACEMENT":pose}[mode]
        locks[ref] = {key:digest({name:p[name] for name in fields if name in p}) for key,p in parts.items()}
    return locks
