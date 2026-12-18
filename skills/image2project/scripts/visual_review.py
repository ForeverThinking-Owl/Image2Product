"""Host observations, independent remeasurement and revision-bound visual review."""
from base64 import b64encode
from copy import deepcopy
from hashlib import sha256
from math import dist
from pathlib import Path
import json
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
                if error>0:
                    rows.append(dict(feature=key,kind=kind,index=i+1,delta_px=round(error,2),
                                     conflict=error>.02*h))
    missing = [k for k,fields in needed.items() if not set(fields)<=patch.get(k,{}).keys()]
    rows.sort(key=lambda r:-r["delta_px"])
    status = ("REVISE_MARKS" if any(r["conflict"] for r in rows) else
              "RETRACE_REQUIRED" if missing or not needed else "HOST_RECHECK")
    return dict(status=status,required=needed,missing=missing,largest_deltas=rows[:16],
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
    import re
    if source is not None:
        require(type(source) is str and re.fullmatch("[0-9a-f]{64}",source),"Expected attachment SHA-256")
    data = reference(workspace,source)
    if not data:
        return dict(panels=[],frame=dict(status="HOST_ATTACHMENT_ONLY",size_px=size))
    return render(dict(source=data,size=size,original=original))


def reframe(doc,old,edit,workspace):
    """Migrate a full-frame drawing, never infer that the source was cropped or reobserved."""
    target = old.get("design_target")
    editable(old,target)
    require(set(edit)=={"reframe","reason"} and edit["reframe"] is True and label(edit["reason"],480),
            "Explain why the old coordinates span the entire uncropped image")
    size = size_of(target)
    frame = source_info(workspace,target.get("source_sha256"),size)["frame"]
    require(size and frame.get("original_px") and size!=frame["original_px"],
            "Reframe requires a verified original with a different pixel size")
    new = deepcopy(target)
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


def view(store,workspace,pin,doc,patch,model,recheck_notes=None):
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
        require(type(recheck_notes) is dict and set(recheck_notes)==set(check["required"]) and
                all(label(v,480) and len(v.strip())>=6 for v in recheck_notes.values()) and
                len({v.strip() for v in recheck_notes.values()})==len(recheck_notes),
                "Describe a distinct observed landmark for every required feature")
        check["host_landmarks"] = recheck_notes
    repeated = check.get("identical") and not recheck_notes and check["status"]=="HOST_RECHECK"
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
        attention = [c["feature"] for c in reply["contours"] if not c.get("sample_rows") or
                     c.get("matched_rows")!=c["sample_rows"] or (c.get("max_error_ratio") or 0)>.02]
        reply["visual_attention"] = dict(features=attention,added_parts=added,
            reason="Incomplete samples or front discrepancy over 2% of trace height. Check perspective and occlusion. Inspect every addition.")
        if candidate and check["status"]=="HOST_RECHECK" and not blocked and not bad_frame and not repeated:
            notes = [f["id"] for f in target["features"] if f["critical"] or f["id"] in attention]
            notes += ["assembly"]+["part_"+k for k in added]
            evidence = dict(pin=pin,geometry=geometry["sha256"],target=digest(target),check=check,
                            recheck=patch,reference_frame=reply["reference_frame"],required_notes=notes,
                            images=[sha256(img.encode()).hexdigest() for img in visual["panels"]])
            body = json.dumps(evidence,sort_keys=True,separators=(",",":")).encode()
            view_id = sha256(body).hexdigest()
            atomic(store.folder/("visual-"+view_id+".json"),body)
            reply.update(view_id=view_id,next="HOST_COMPARE",
                required_notes=notes,
                instruction="Compare the original with every view. Orange marks untagged members. Compare red additions below against the assembly without them above. Revise discrepancies. Only after host comparison send promote with visual_review {view_id,notes} for every required key.")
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
        reply["instruction"] += " Identical traces cannot establish a second reading. Request reference original. Inspect independently. Do not jitter points. For a genuine exact match send visual_check and recheck_notes keyed by every required feature describing distinct observed landmarks."
    if check["status"]=="INVALID_RECHECK":
        reply.update(next="RETRACE_REQUIRED",instruction="Correct visual_check using check.required and frame.size_px. Model views remain available.")
    if check["status"]=="REVISE_MARKS" and candidate:
        reply["next"] = "REVISE_MARKS"
        reply["instruction"] += " Correct the observation with construction_edit.retrace and reason before locking."

    if bad_frame:
        reply.update(next=frame["status"],instruction="No registered overlay or visual approval. Inspect standalone images. Check the verified original.")
        if candidate and frame["status"]=="FRAME_MISMATCH":
            reply["instruction"] += " If the original was not cropped, submit construction_edit {reframe:true,reason} with a fresh request_id. Then independently reobserve in original_px."
    return reply


def confirm(store,pin,target,geometry,review):
    require(isinstance(review,dict) and set(review)=={"view_id","notes"},
            "Use geometry visual with visual_check and review the images before promotion")
    key = review["view_id"]
    import re
    require(type(key) is str and re.fullmatch("[0-9a-f]{64}",key),"Invalid visual review ID")
    try:
        receipt = json.loads(read(store.folder/("visual-"+key+".json"),key))
    except FileNotFoundError:
        raise ValueError("Request geometry visual on this revision before promotion") from None
    require(receipt["check"].get("status")=="HOST_RECHECK" and
            (not receipt["check"].get("identical") or receipt["check"].get("host_landmarks")),
            "Recheck recorded observations independently on this revision")
    require(receipt["pin"]==pin and receipt["target"]==digest(target) and receipt["geometry"]==geometry["sha256"],
            "Visual review is stale. Recheck the current candidate")
    notes = review["notes"]
    required = set(receipt["required_notes"])
    require(type(notes) is dict and set(notes)==required and all(label(note,480) and len(note.strip())>=6 for note in notes.values())
            and len({v.strip() for v in notes.values()})==len(required),
            "Supply a specific comparison for every required key, including the assembly and added parts")
