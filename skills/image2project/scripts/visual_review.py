"""Host observations, independent remeasurement and revision-bound visual review."""
from base64 import b64encode
from copy import deepcopy
from hashlib import sha256
from math import dist
from pathlib import Path
import json
import re
import subprocess
import sys

from design_target import digest, label, validate
from library import atomic, directory, read, require
from assembly_views import VIEWS, raster


def marked(target):
    return any("photo_trace" in f or "visual" in f for f in target["features"])


def features(target):
    return {f["id"]:f for f in target["features"]}


def paths(feature):
    for path in feature.get("visual",{}).get("paths",[]):
        yield path["kind"],path["points_px"]
    obs = feature.get("photo_trace",{})
    for seam in obs.get("seams_px",[]):
        yield "SEAM",[seam[:2],seam[2:]]
    for row in obs.get("handles_px",[]):
        for p in row:
            yield "POINT",[p]


def changed(target,patch,design=False):
    require(type(patch) is dict and 1<=len(patch)<=32,"Supply feature IDs and fresh marks")
    new = deepcopy(target)
    by_id = features(new)
    for key,update in patch.items():
        require(key in by_id and type(update) is dict and update and
                update.keys()<=({"visual","photo_trace","seams_mm"} if design else {"visual","photo_trace"}),
                "Recheck marks on existing features only")
        feature = by_id[key]
        for field,v in update.items():
            require(field in feature,"Keep the original feature inventory")
            if field=="seams_mm":
                continue
            old = feature[field]
            require(type(v) is dict and v.get("size_px")==old["size_px"] and
                    v.get("max_error_ratio")==old.get("max_error_ratio"),
                    "Use the same uncropped pixel frame and tolerance")
            if field=="visual":
                require([p["kind"] for p in v["paths"]]==[p["kind"] for p in old["paths"]],
                        "Preserve each path including negative space")
        feature.update(update)
    return validate(new)


def compare(target,patch):
    """Only compare independent host inputs. Never use the model as a second observation."""
    base = features(target)
    needed = {k:[field for field in ("photo_trace","visual") if field in f]
              for k,f in base.items() if "photo_trace" in f or ("visual" in f and f["critical"])}
    if not needed:
        needed = {k:["visual"] for k,f in base.items() if "visual" in f}
    if not patch:
        return dict(status="RETRACE_REQUIRED" if needed else "UNMARKED",required=needed),[]
    revised = features(changed(target,patch))
    repeat,rows = [],[]
    for key,update in patch.items():
        for field in update:
            old,new = base[key][field],revised[key][field]
            w,h = old["size_px"]
            a,b = (list(paths({field:v})) for v in (old,new))
            repeat.extend(b)
            require(len(a)==len(b),"Recheck the same set of marks")
            for i,((kind,left),(_,right)) in enumerate(zip(a,b)):
                # Outlines can have different vertex densities. Compare to segments in both directions.
                if kind in ("POINT","SEAM","DIRECTION"):
                    error = max(dist(p,q) for p,q in zip(left,right,strict=True))
                else:
                    error = max(deviation(left,right,kind),deviation(right,left,kind))
                reversed_seam = False
                if kind=="SEAM":
                    from reference_review import slope
                    first,second = slope(*left),slope(*right)
                    reversed_seam = first!=second and "LEVEL" not in (first,second)
                if error>0:
                    rows.append(dict(feature=key,kind=kind,index=i+1,delta_px=round(error,2),
                                     reversed_seam=reversed_seam,conflict=reversed_seam or error>.02*h))
    missing = [k for k,fields in needed.items() if not set(fields)<=patch.get(k,{}).keys()]
    rows.sort(key=lambda r:(not r["conflict"],-r["delta_px"]))
    status = ("REVISE_MARKS" if any(r["conflict"] for r in rows) else
              "RETRACE_REQUIRED" if missing or not needed else "HOST_RECHECK")
    changed_keys = {r["feature"] for r in rows if r["delta_px"]>max(1,.003*size_of(target)[1])}
    return dict(status=status,required=needed,missing=missing,largest_deltas=rows[:16],
                landmark_notes=sorted(set(needed)-changed_keys),
                identical=not rows,scope="TWO_HOST_MARK_SETS_ONLY",screen_ratio=.02),repeat


def deviation(points,line,kind):
    def gap(p,a,b):
        x,y = b[0]-a[0],b[1]-a[1]
        t = max(0,min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y)))
        return dist(p,(a[0]+t*x,a[1]+t*y))
    line = line+line[:1] if kind in ("OUTER","INNER") else line
    return max(min(gap(p,a,b) for a,b in zip(line,line[1:])) for p in points)


def editable(old,target):
    require(target and not old["product_ir"].get("geometry") and not old.get("geometry_locks")
            and not old.get("design_lineage") and not old.get("state")=="REVIEWED",
            "Correct host marks before locking or approving the design")


def retrace(doc,old,edit):
    target = old.get("design_target")
    editable(old,target)
    require(set(edit) in ({"retrace","reason"},{"retrace","reason","sliding_storage"}) and
            label(edit["reason"],480),"Explain the new observation")
    new = changed(target,edit["retrace"],True)
    require(new!=target,"No change to reference marks")
    doc["design_target"] = new
    doc["turn"] = dict(doc["turn"],previous_target_sha256=digest(target),design_target_sha256=digest(new))
    return new


def reference(workspace,source):
    if source:
        for suffix in (".jpg",".jpeg",".png"):
            try:
                return b64encode(read(directory(workspace,"References")/(source+suffix),source,12*1024*1024)).decode()
            except FileNotFoundError:
                continue
    return None


def render(data):
    proc = subprocess.run([sys.executable,"-IB",str(Path(__file__).with_name("visual_raster.py"))],
                          input=json.dumps(data).encode(),capture_output=True,timeout=40,
                          creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    require(proc.returncode==0,"PNG visualization requires Pillow in the configured desktop Python")
    result = json.loads(proc.stdout)
    require("error" not in result,result.get("error"))
    return result


def size_of(target):
    return next((f[k]["size_px"] for f in target["features"] for k in ("visual","photo_trace") if k in f),None)


def source_info(workspace,source,size=None,original=False):
    if source is not None:
        require(type(source) is str and re.fullmatch("[0-9a-f]{64}",source),"Expected attachment SHA-256")
    try:
        data = reference(workspace,source)
    except (OSError,ValueError):
        return dict(panels=[],frame=dict(status="INVALID_REFERENCE",size_px=size))
    if not data:
        return dict(panels=[],frame=dict(status="HOST_ATTACHMENT_ONLY",size_px=size))
    return render(dict(source=data,size=size,original=original))


def sources(workspace,offset):
    """Only discover explicitly registered workspace digests, never arbitrary paths or host history."""
    try:
        root = directory(workspace,"References")
    except FileNotFoundError:
        names = []
    else:
        names = sorted({p.stem for p in root.iterdir() if re.fullmatch(r"[0-9a-f]{64}\.(?:jpg|jpeg|png)",p.name)})
    page = []
    for key in names[offset:offset+8]:
        try:
            frame = source_info(workspace,key)["frame"]
        except (OSError,ValueError):
            continue
        if frame["status"]=="DIGEST_VERIFIED":
            page.append(dict(source_sha256=key,original_px=frame["original_px"]))
    return dict(ok=True,sources=page,more="reference sources "+str(offset+8) if offset+8<len(names) else None,
                instruction="Compare the attachment with reply reference original on project_id environment plus source_sha256. "
                "Use the confirmed digest in design_target and original_px. Never infer identity from size or list order. "
                "If absent, keep a draft and request a registered original.")


def reframe(doc,old,edit,workspace):
    """Migrate a full-frame drawing, never infer that the source was cropped or reobserved."""
    target = old.get("design_target")
    editable(old,target)
    require(set(edit) in ({"reframe","reason"},{"reframe","reason","source_sha256"}) and
            edit["reframe"] is True and label(edit["reason"],480),"Explain why the old coordinates span the entire uncropped image")
    source = edit.get("source_sha256",target.get("source_sha256"))
    require(source and target.get("source_sha256",source)==source,"Never replace an existing reference")
    size = size_of(target)
    frame = source_info(workspace,source,size)["frame"]
    require(size and frame.get("original_px") and (size!=frame["original_px"] or not target.get("source_sha256")),
            "Use a verified original to bind an unbound draft or correct a different full-frame size")
    new = dict(deepcopy(target),source_sha256=source)
    def point(p):
        return [v*frame["original_px"][i%2]/size[i%2] for i,v in enumerate(p)]
    for f in new["features"]:
        if "visual" in f:
            f["visual"]["size_px"] = frame["original_px"]
            for path in f["visual"]["paths"]:
                path["points_px"] = [point(p) for p in path["points_px"]]
        if "photo_trace" in f:
            trace = f["photo_trace"]
            trace["size_px"] = frame["original_px"]
            trace["seams_px"] = [point(p) for p in trace["seams_px"]]
            trace["handles_px"] = [[point(p) for p in row] for row in trace["handles_px"]]
    doc["design_target"] = validate(new)
    doc["turn"].update(previous_target_sha256=digest(target),design_target_sha256=digest(new),
                       frame_change=dict(before=size,after=frame["original_px"],observation=False))


def recovery(store,workspace,pin,doc):
    """Return enough to resume a design without guessing identity, reading files or changing state."""
    target = doc.get("design_target")
    require(target and doc.get("selection"),"Use resume for an image design")
    resume = dict(project_id=store.key,selection=doc["selection"],expected_revision=doc["revision"])
    source = target.get("source_sha256")
    frame = source_info(workspace,source,size_of(target))["frame"]
    spec = doc.get("construction",{}).get("spec",{})
    geometry = doc["product_ir"].get("geometry")
    actual = frame.get("original_px")
    next_read = "geometry review" if geometry else "geometry preflight" if spec else "geometry inspect"
    answer = dict(ok=True,revision_sha256=pin,revision=doc["revision"],project_id=store.key,
                  guide=dict(resume=resume),subject=target["subject"],source_sha256=source,
                  frame=frame,route=spec.get("selected"),goals=target["acceptance"]["goals"],
                  features=[dict(id=f["id"],kind=f["kind"],critical=f["critical"]) for f in target["features"]],
                  required=compare(target,None)[0]["required"],production_release="NONE",
                  stage="ENGINEERING" if geometry else "CANDIDATE" if spec else "DESIGN",
                  next_read=dict(resume,reply=next_read),
                  instruction="Only use MCP. Send next_read unchanged. Query input TOPIC on project_id environment for fields. "
                  "Read geometry inspect PART_ID for part details. Use a fresh request_id for an edit, then resume again.")
    if geometry:
        from collections import Counter
        from geometry_review import assessment,local_consent
        try:
            report,assets = local_consent.geometry_report(store.folder,pin,doc)
        except FileNotFoundError:
            pass
        except (OSError,ValueError,KeyError):
            answer["warning"] = "The stored geometry report could not be verified. Run next_read to rebuild it."
        else:
            if "risks" not in report["reference"]:
                answer["warning"] = "Refresh this revision with next_read for shape checks and current visual status."
                return answer
            answer.update(audit=assessment(report),functions=report["function_counts"],
                          envelope_mm=report["envelope_mm"],capacity=report.get("capacity"),
                          review_page=str(assets["index.html"][0]),motion_checks=report["motions"],
                          joints=Counter(j["status"] for j in report["interfaces"]),
                          openings=report["openings"],material_counts=Counter(p["material"] for p in geometry["parts"].values()),
                          parts=list(geometry["parts"]),operations=len(geometry["operations"]),
                          visual_comparison=report["reference"].get("host_comparison"))
            answer["instruction"] = ("Use these measured facts for the engineering draft. Read geometry inspect PART_ID "
                "for geometry, machining and connections. Report pending items. Never parse workspace files.")
            answer["next_read"] = dict(resume,reply="geometry inspect")
    elif marked(target):
        if not source:
            answer.update(next_read=dict(project_id="environment",reply="reference sources"),
                          instruction="Confirm the original by image before binding. Use construction_edit {reframe:true,source_sha256,reason} only for a full uncropped draft.")
        elif not actual or frame["size_px"]!=actual:
            answer.update(next_read=dict(resume,reply="reference original"),
                          instruction="Restore the registered original or reframe this full-image draft. Do not guess a digest.")
        else:
            answer["clean_read"] = dict(resume,reply="reference original")
    return answer


def images(workspace,target,pin,repeat,report,meshes,highlight,added):
    size = size_of(target)
    data = dict(marks=[v for f in target["features"] for v in paths(f)],size=size,pin=pin,repeat=repeat,
                pixels=440,source=reference(workspace,target.get("source_sha256")))
    if report:
        frames = [r["frame"] for r in report["reference"]["checks"] if "frame" in r]
        data["model_marks"] = []
        for row in report["reference"]["checks"]:
            if "projected_px" in row:
                points = row["projected_px"]
                count = len(features(target)[row["feature"]]["photo_trace"]["seams_px"])-1
                data["model_marks"].extend(("OUTER",points[i:i+4]) for i in range(0,count*4,4))
                data["model_marks"].extend(("POINT",[p]) for p in points[count*4:])
        colors = {m["id"]:list(bytes.fromhex("E06338" if m["id"] in highlight else
                  (m.get("color") or "#AB8960")[1:])) for m in report["members"]}
        colors.update({k:[255,58,28] for k in added})
        views = {v:raster(meshes,v,data["pixels"],colors) for v in VIEWS}
        data.update(views=views,alignment=frames[0] if len(frames)==1 else None)
        if added:
            before = {k:m for k,m in meshes.items() if k not in added}
            data["before"] = {v:raster(before,v,data["pixels"],colors,frame=views[v]["frame"]) for v in VIEWS}
    return render(data)


def observation_id(pin,source,frame):
    """Bind the clean-image read to this immutable draft. No inference of visual agreement."""
    if frame["status"]=="DIGEST_VERIFIED" and frame.get("original_px")==frame.get("size_px"):
        return digest(dict(revision=pin,source=source,frame=frame["size_px"],purpose="CLEAN_ORIGINAL"))


def check_notes(notes,required,allowed):
    require(type(notes) is dict,"Supply an object keyed by feature ID")
    missing,extra = sorted(set(required)-notes.keys()),sorted(notes.keys()-set(allowed))
    require(not missing and not extra,f"Missing notes: {missing}. Unknown keys: {extra}. Required: {sorted(required)}")
    invalid = [k for k,v in notes.items() if not label(v,480) or len(v.strip())<6]
    require(not invalid,"Give a concrete observation (6–480 characters) for "+", ".join(invalid))
    require(len({v.strip() for v in notes.values()})==len(notes),"Describe each landmark separately. Repeated text is not evidence.")


def view(store,workspace,pin,doc,patch,model,recheck_notes=None,observation=None):
    import construction
    from geometry_review import candidate_report, build
    from product_geometry import compile_geometry
    target = doc.get("design_target")
    require(target and (marked(target) or model),"Supply host reference marks first")
    try:
        check,repeat = compare(target,patch)
    except (KeyError,TypeError,ValueError,IndexError) as exc:
        check,repeat = compare(target,None)
        check.update(status="INVALID_RECHECK",error=str(exc)[:240])
    # Equal pixel coordinates are possible. Never reward invented displacement.
    if recheck_notes is not None:
        check_notes(recheck_notes,check.get("landmark_notes",[]),features(target))
        check["host_landmarks"] = recheck_notes
    repeated = bool(check.get("landmark_notes")) and not recheck_notes and check["status"]=="HOST_RECHECK"
    report,meshes = None,None
    extra,added = [],[]
    geometry = doc["product_ir"].get("geometry")
    candidate = not geometry
    if model:
        from assembly_fit import datum_issues, conflict_map
        require(doc.get("construction"),"Propose a route before requesting a model view")
        study = construction.expand(doc)
        spec = study["spec"]
        route = next(r for r in spec["routes"] if r["id"]==spec["selected"])
        if candidate:
            geometry = compile_geometry(route,study["models"][route["id"]],target,doc["selection"],spec)
            report,meshes = candidate_report(doc,pin,geometry,preview=True)
        else:
            report,meshes = build(doc,pin,trial=True,preview=True)
        extra = [k for k,p in geometry["parts"].items() if not p["features"]]
        from library import history
        from assembly_views import silhouettes, difference
        additions = set()
        for _,past in history(store,pin,doc):
            if "construction" not in past:
                break
            edit = past["turn"].get("construction_edit",{})
            if "bridge" in edit:
                additions.add(edit["bridge"]["id"])
            if "extend_cover" in edit:
                additions.add(edit["id"])
        added = sorted(additions.intersection(meshes))
    try:
        visual = images(workspace,target,pin,repeat,report,meshes,extra,added)
    except (OSError,ValueError) as exc:
        if not target.get("source_sha256"):
            raise
        visual = images(workspace,dict(target,source_sha256=None),pin,repeat,report,meshes,extra,added)
        visual["frame"].update(status="INVALID_REFERENCE",error=str(exc)[:160])
    frame = visual["frame"]
    bad_frame = frame["status"] in ("FRAME_MISMATCH","INVALID_REFERENCE")
    reply = dict(ok=True,project_id=store.key,revision=doc["revision"],revision_sha256=pin,
                 selection=doc["selection"],source_sha256=target.get("source_sha256"),check=check,
                 reference_frame=frame["status"],frame=frame,
                 guide=dict(resume=dict(project_id=store.key,expected_revision=doc["revision"],selection=doc["selection"])),
                 images_png=visual["panels"],production_release="NONE",next=check["status"],
                 instruction="Compare original and marks. Green recorded, red recheck, blue assembly. Orange untagged members. Red additions in the lower row. The upper row excludes those additions for comparison only. Never infer visual acceptance from numbers.")
    expected = observation_id(pin,target.get("source_sha256"),frame)
    fresh = expected is not None and observation==expected
    if marked(target):
        reply["clean_read"] = dict(reply["guide"]["resume"],reply="reference original")
        reply["source_verified"] = bool(expected)
    if report:
        from geometry_review import contour_summary
        reply.update(geometry_sha256=geometry["sha256"],views=list(VIEWS),untagged=extra,
                     contours=contour_summary(report["reference"]),functions=report["function_counts"],
                     status=report["status"],findings=report["findings"][:16])
        impact = doc["construction"].get("impact",{}).get("preflight")
        if impact:
            reply["last_repair"] = impact
        if added and len(added)<len(meshes):
            base = silhouettes({k:v for k,v in meshes.items() if k not in added})
            reply["assembly_impact"] = dict(added_parts=added,views=difference(base,report["assembly_views"]))
        reply["failed_joints"] = conflict_map(geometry,report)["failed_joints"]
        blocked = (reply["failed_joints"] or report["findings"] or report["interference"] or datum_issues(geometry)
                   or report["status"]!="REVIEW_REQUIRED")
        ref = report["reference"]
        attention = sorted(ref["risks"])
        reply["visual_attention"] = dict(features=attention,reasons=ref["risks"],added_parts=added,
            coverage=ref["coverage"],fronts=[{k:c[k] for k in ("feature","directions","max_error_ratio","max_distance_px","limit") if k in c} for c in ref["checks"]],
            reason="Image Y increases downwards. Review each mismatch against the actual photo. Projected coverage cannot establish a visual match.")
        if candidate and fresh and check["status"]=="HOST_RECHECK" and not blocked and not bad_frame and not repeated:
            notes = [f["id"] for f in target["features"] if f["critical"] or f["id"] in attention]
            notes += ["assembly"]+["part_"+k for k in added]
            evidence = dict(pin=pin,geometry=geometry["sha256"],target=digest(target),check=check,
                            observation_id=observation,risks=ref["risks"],recheck=patch,reference_frame=reply["reference_frame"],required_notes=notes,
                            images=[sha256(img.encode()).hexdigest() for img in visual["panels"]])
            body = json.dumps(evidence,sort_keys=True,separators=(",",":")).encode()
            view_id = sha256(body).hexdigest()
            atomic(store.folder/("visual-"+view_id+".json"),body)
            reply.update(view_id=view_id,next="HOST_COMPARE",
                required_notes=notes,required_differences=attention,
                instruction="Compare the original with every view. Orange marks untagged members. Compare red additions below against the assembly without them above. Revise discrepancies. Only after host comparison send promote with visual_review {view_id,notes,differences}. Explain each required_notes key. Classify each required_differences ID as PERSPECTIVE, OCCLUSION, DESIGN_CHANGE or UNRESOLVED. These remain review items.")
        elif blocked:
            reply["next"] = "REVISE"
            reply["instruction"] += " Inspect geometry preflight on candidates or geometry review after promotion."
        elif not candidate:
            reply["next"] = "HOST_COMPARE" if not patch else check["status"]
    if check["status"]=="RETRACE_REQUIRED":
        reply["instruction"] += " Reobserve the original and submit visual_check for all fields in check.required."
    if report and attention:
        reply["instruction"] += " Resolve visual_attention in the design or explain perspective differences per feature."
    if repeated:
        reply["next"] = "INDEPENDENT_CHECK_REQUIRED"
        reply["instruction"] += " Coincident or near-identical marks require landmark_notes evidence. Request reference original. Inspect independently. Do not jitter points. For a genuine exact match send visual_check and recheck_notes keyed by every required feature describing distinct observed landmarks."
    if check["status"]=="INVALID_RECHECK":
        reply.update(next="RETRACE_REQUIRED",instruction="Correct visual_check using check.required and frame.size_px. Model views remain available.")
    if check["status"]=="REVISE_MARKS" and candidate:
        reply["next"] = "REVISE_MARKS"
        reply["instruction"] += " Correct the observation with construction_edit.retrace and reason before locking."

    if candidate and marked(target) and not expected:
        reply.update(next="SOURCE_REQUIRED",source_query=dict(project_id="environment",reply="reference sources"),
                     instruction="Model views are provisional. Confirm the matching original by digest. Bind a full-frame draft via construction_edit {reframe:true,source_sha256,reason}. Never infer a match.")
    elif candidate and patch and not fresh and check["status"]=="HOST_RECHECK" and not repeated:
        reply.update(next="ORIGINAL_REQUIRED",instruction="Use clean_read on this revision. Reobserve independently. Send observation_id with visual_check.")
    if candidate and frame["status"]=="HOST_ATTACHMENT_ONLY" and target.get("source_sha256"):
        reply.update(next="SOURCE_REQUIRED",instruction="Restore this exact registered original. Never replace its digest.")
    if bad_frame:
        reply.update(next=frame["status"],instruction="No registered overlay or visual approval. Inspect standalone images. Check the verified original.")
        if candidate and frame["status"]=="FRAME_MISMATCH":
            reply["instruction"] += " If the original was not cropped, submit construction_edit {reframe:true,reason} with a fresh request_id. Then independently reobserve in original_px."
    return reply


def confirm(store,pin,target,geometry,review,workspace):
    require(isinstance(review,dict) and set(review) in ({"view_id","notes"},{"view_id","notes","differences"}),
            "Use geometry visual with visual_check and review the images before promotion")
    key = review["view_id"]
    require(type(key) is str and re.fullmatch("[0-9a-f]{64}",key),"Invalid visual review ID")
    try:
        receipt = json.loads(read(store.folder/("visual-"+key+".json"),key))
    except FileNotFoundError:
        raise ValueError("Request geometry visual on this revision before promotion") from None
    require(receipt["pin"]==pin and receipt["target"]==digest(target) and receipt["geometry"]==geometry["sha256"],
            "Visual review is stale. Recheck the current candidate")
    frame = source_info(workspace,target.get("source_sha256"),size_of(target))["frame"]
    expected = observation_id(pin,target.get("source_sha256"),frame)
    require(expected and receipt.get("observation_id")==expected and receipt.get("reference_frame")=="DIGEST_VERIFIED",
            "Recheck the verified original on the current revision before promotion")
    check = receipt["check"]
    require(check.get("status")=="HOST_RECHECK" and set(check.get("landmark_notes",[]))<=check.get("host_landmarks",{}).keys(),
            "Recheck recorded observations independently on this revision")
    required = set(receipt["required_notes"])
    check_notes(review["notes"],required,required|features(target).keys())
    risks = set(receipt["risks"])
    choices = review.get("differences",{})
    require(type(choices) is dict and choices.keys()==risks and
            all(v in ("PERSPECTIVE","OCCLUSION","DESIGN_CHANGE","UNRESOLVED") for v in choices.values()),
            f"Classify visual_review.differences for {sorted(risks)}. Use PERSPECTIVE, OCCLUSION, DESIGN_CHANGE or UNRESOLVED.")
