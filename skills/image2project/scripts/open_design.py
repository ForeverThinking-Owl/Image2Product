"""Host-authored projects. Capture outputs and opaque sources without executing either."""
from datetime import datetime, timezone
import os
from pathlib import Path, PureWindowsPath
import re
import tempfile
import uuid

import appearance
from design_checks import resume, guard, intent_at, amend, assess, scale_guard
from journal import identity, is_digest, project_lock
from library import atomic, publish_path, decode, directory, encode, project_parent, read, require, sha

FORMAT = "i2p-open/1"
AREAS = ("design","assets","outputs")
META = ".image2project"


def now():
    return datetime.now(timezone.utc).isoformat()


def is_open(root,key):
    return bool(isinstance(key,str) and re.fullmatch("[0-9a-f]{32}",key)
                and os.path.lexists(root/key/META))


def load(root,key):
    folder = directory(project_parent(root),identity(key))
    meta = directory(folder,META)
    doc = decode(read(meta/"project.json",limit=65536))
    rev = doc["revision"]
    require(doc["schema"]==FORMAT and doc["project_id"]==key and type(rev) is int and
            0<=rev<=1000 and (is_digest(doc["head"]) if rev else doc["head"] is None))
    return folder,meta,doc


def versions(meta,doc):
    pin = doc["head"]
    history = directory(meta,"history")
    for revision in range(doc["revision"],0,-1):
        require(is_digest(pin))
        saved = directory(history,pin)
        row = decode(read(saved/"manifest.json",pin,limit=512*1024))
        require(row["project_id"]==doc["project_id"] and row["revision"]==revision and
                is_digest(row["preview_sha256"]),"INVALID_OPEN_HISTORY")
        yield saved,row
        pin = row["previous"]
    require(pin is None)


def relative(name):
    require(isinstance(name,str) and 0<len(name)<=180 and not PureWindowsPath(name).drive,
            "USE_RELATIVE_FILE_NAMES")
    parts = name.split("/")
    require(len(parts)<=12 and all(part and not part.endswith(("."," ")) and
            not re.search(r'[\\:*?"<>|\x00-\x1f]',part) and
            not re.fullmatch(r"(?i)(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)",
                             part.split(".")[0].rstrip()) for part in parts),"UNSAFE_FILE_NAME")
    return parts


def capture_package(folder,meta,stage,row,budget):
    """Only attach a locally generated document package to its exact inputs and display mesh."""
    model = row["model"]
    if not re.fullmatch(r"cad-[0-9a-f]{24}/model[.]glb",model):
        return
    key = model.split("/")[0]
    if not (meta/"packages"/key).exists():
        return
    receipt = read(directory(meta,"packages")/key,limit=512*1024)
    require(sha(receipt)[:24]==key[4:],"INVALID_PACKAGE_ID")
    manifest = decode(receipt)
    hashes = manifest["artifacts"]
    if (manifest["revision"]!=row["revision"] or manifest["revision_sha256"]!=row["previous"] or manifest["project_id"]!=row["project_id"]
            or hashes["inputs.json"]!=row["files"]["design/"+row["source"]]
            or hashes["model.glb"]!=row["files"]["outputs/"+model]):
        return
    source = directory(directory(folder,"outputs"),key)
    dest = directory(stage,"documents",True)
    for name,pin in hashes.items():
        require(len(relative(name))==1 and is_digest(pin),"INVALID_PACKAGE_FILENAME")
        data = read(source/name,pin,limit=min(budget,64*1024*1024))
        budget -= len(data)
        atomic(dest/name,data)
    atomic(dest/"receipt.json",receipt)
    row["package_sha256"] = sha(receipt)
    if "parts.json" in hashes:
        row["method"] = manifest["method"]
        return decode(read(dest/"parts.json",hashes["parts.json"]))


def package_summary(saved,row,*,assets=None,prefix=""):
    if not row.get("package_sha256"):
        return None
    try:
        folder = directory(saved,"documents")
        manifest = decode(read(folder/"receipt.json",row["package_sha256"],limit=512*1024))
        checks = manifest["artifacts"]
        for name,pin in checks.items():
            require(len(relative(name))==1)
            read(folder/name,pin)
        status = decode(read(folder/"status.json",checks["status.json"]))["status"]
        require("index.html" in checks and status["production_release"]=="NONE","INVALID_DOCUMENT_PACKAGE")
        if assets is not None:
            assets.update({prefix+"files/"+k:(folder/k,pin) for k,pin in checks.items()})
        return dict(status=status,index=str(folder/"index.html"),files=len(checks),scope=manifest["scope"])
    except (ValueError,KeyError,TypeError,OSError):
        return dict(error="INVALID_DOCUMENT_PACKAGE")


def capture(folder,meta,doc,args):
    from open_mesh import preview, MAX_BYTES
    generated = None
    previous,prior = next(versions(meta,doc)) if doc["head"] else (None,{})
    basis,base_row = previous,prior
    if "restore_revision" in args:
        number = args["restore_revision"]
        require(type(number) is int and 1<=number<doc["revision"],"SELECT_PRIOR_REVISION")
        basis,base_row = next(pair for pair in versions(meta,doc) if pair[1]["revision"]==number)
    original = dict(intent_at(meta,basis,base_row))
    original.pop("visual_review",None)
    intent = amend(original,args.get("intent",{}))
    require("visual_review" not in args.get("intent",{}),"REVIEW_AFTER_CAPTURE")
    if "restore_revision" in args:
        from design_rebuild import restore
        spec,generated,package,receipt = restore(meta,doc,args["restore_revision"])
    elif "rebuild" in args:
        from design_rebuild import prepare
        spec,generated,package,receipt = prepare(folder,meta,doc,args)
    else:
        spec = args["design_result"]
    require(set(spec)<={"source","model","tool","unit","include","assets","note","parts"} and
            {"source","model"}<=spec.keys(),"SOURCE_AND_MODEL_REQUIRED")
    for field,limit in (("tool",80),("note",500)):
        value = spec.get(field,"")
        require(isinstance(value,str) and len(value)<=limit,"INVALID_DESIGN_LABEL")
    files = [("outputs",spec["model"]),("design",spec["source"])]
    for field,area in (("include","design"),("assets","assets")):
        names = spec.get(field,[])
        require(isinstance(names,list) and len(names)<=64,"INVALID_FILE_LIST")
        files.extend((area,name) for name in names)
    ref = intent.get("reference")
    inherited = None
    if ref and ("assets",ref) not in files and "assets/"+ref in prior.get("files",{}):
        inherited = "assets/"+ref
        files.append(("assets",ref))
    model = spec["model"]
    relative(model)
    unit = spec.get("unit","m" if model.lower().endswith(".glb") else None)
    require(isinstance(unit,str),"SPECIFY_MODEL_UNIT")
    number = doc["revision"]+1
    require(number<=1000,"REVISION_LIMIT")
    history = directory(meta,"history")
    record = dict(project_id=doc["project_id"],revision=number,previous=doc["head"],created=now(),
                  request_id=args.get("request_id"),request_sha256=sha(encode(args)),
                  tool=spec.get("tool") or "Host",note=spec.get("note",""),unit=unit,
                  source=spec["source"],model=model,files={})
    with tempfile.TemporaryDirectory(dir=history) as tmp:
        stage = Path(tmp)/"revision"
        stage.mkdir()
        budget = 96*1024*1024
        seen = set()
        for area,name in files:
            parts = relative(name)
            key = area+"/"+name
            require(key.casefold() not in seen,"DUPLICATE_FILE")
            seen.add(key.casefold())
            limit = min(budget,MAX_BYTES if area=="outputs" else 64*1024*1024)
            if key==inherited:
                raw = read(previous/key,prior["files"][key],limit=limit)
            elif generated is None:
                parent = directory(folder,area)
                for part in parts[:-1]:
                    parent = directory(parent,part)
                raw = read(parent/parts[-1],limit=limit)
            else:
                raw = generated[key]
                require(len(raw)<=limit,"GENERATED_FILE_LIMIT")
            require(raw,"EMPTY_INPUT")
            budget -= len(raw)
            target = stage/key
            target.parent.mkdir(parents=True,exist_ok=True)
            with target.open("xb") as f:
                f.write(raw)
            record["files"][key] = sha(raw)
            if area=="outputs":
                mesh_data = raw
        if generated is not None and package is not None:
            from design_rebuild import attach
            attach(stage,record,package,receipt,budget)
            linked = spec["parts"]
        elif generated is not None:
            linked = None
        else:
            linked = capture_package(folder,meta,stage,record,budget)
            require(linked is None or "parts" not in spec,"USE_GENERATED_PART_MAP")
        meta_parts = decode(encode(spec.get("parts",{}) if linked is None else linked))
        require(type(meta_parts) is dict,"INVALID_PART_MAP")
        page,observed,thumb = preview(model,mesh_data,unit,dict(model=model,tool=record["tool"],revision=number,
            frames=appearance.frames(stage,dict(record,parts=meta_parts,part_basis="CHECKED_CAD")) if linked is not None else {},
            project_id=doc["project_id"],engineering_status=(package_summary(stage,record) or {})
                .get("status",{}).get("engineering")),meta_parts,linked is not None)
        if meta_parts:
            record.update(parts=meta_parts,part_basis="CHECKED_CAD" if linked is not None else "HOST_DECLARED")
        record.update(observed=observed,thumbnail=thumb,preview_sha256=sha(page))
        scale_guard(record,prior,args,intent)
        if "restore_revision" in args:
            record.update(restored_from=args["restore_revision"],restored_sha256=basis.name)
            require(record["files"]["design/"+record["source"]]==base_row["files"]["design/"+base_row["source"]],
                    "RESTORE_SOURCE_MISMATCH")
            require(record["files"]["outputs/"+model]==base_row["files"]["outputs/"+base_row["model"]]
                    and record.get("parts")==base_row.get("parts"),"RESTORE_MODEL_OR_PART_DRIFT")
        if intent:
            from mesh_observation import snapshot
            record.update(intent=intent,acceptance=assess(intent,record,snapshot(stage,record)[0]))
        from revision_review import impact
        record["changes"] = impact(previous,prior,stage,record,args)
        if "restore_revision" in args:
            record["changes"]["restored_sha256"] = basis.name
        if record.get("acceptance",{}).get("status") in ("FAIL","REVIEW"):
            record["changes"]["review_only"] = True
            record["changes"]["fallback_revision_sha256"] = prior.get("changes",{}).get(
                "fallback_revision_sha256",doc["head"])
        atomic(stage/"preview.html",page)
        manifest = encode(record)
        require(len(manifest)<=512*1024,"MANIFEST_LIMIT")
        atomic(stage/"manifest.json",manifest)
        pin = sha(manifest)
        if basis:
            from engineering_tools import remeasure
            remeasure(meta,basis,base_row,stage,record,pin)
        updated = dict(doc,head=pin,revision=number)
        try:
            publish_path(stage,history/pin)
        except OSError as exc:
            exc.phase = "PUBLISH_REVISION"
            raise
        try:
            atomic(meta/"project.json",encode(updated))
        except OSError as exc:
            # The writer still owns the project lock. Only roll back the directory just published.
            exc.phase = "PUBLISH_HEAD"
            publish_path(history/pin,stage)
            raise
        doc.update(updated)


def summary(doc):
    return dict(project_id=doc["project_id"],revision=doc["revision"],
                revision_sha256=doc["head"],created=doc["created"],selection=dict(label=doc["brief"][:80]),
                review_state="PREVIEW_ONLY" if doc["head"] else "AWAITING_MODEL",
                design_state="PREVIEW" if doc["head"] else "AWAITING_MODEL",
                engineering_status="NOT_EVALUATED",production_release="NONE")


def describe(folder,meta,doc,history=False):
    result = dict(summary(doc),ok=True,folder=str(folder),brief=doc["brief"],
                  guide=dict(resume=resume(doc)),
                  instruction="Author or edit in design with your own tools. Export a static GLB (metres), STL or triangulated OBJ (give unit) in outputs. Continue with guide.resume, a fresh request_id and design_result containing source and model relative to their folders. For a production design send rebuild with method and inputs or changes to the previous recipe. Observe via guide.resume and observation {operation: view, summary, ray, measure, section, compare, selection or explicitly shared appearance}. After authorized changes regenerate, capture and remeasure. No code runs here.",
                  **{area:str(directory(folder,area)) for area in AREAS if os.path.lexists(folder/area)})
    for saved,row in versions(meta,doc):
        item = {key:row[key] for key in ("revision","tool","source","model","unit","observed","note","created")}
        item.update(revision_sha256=saved.name,preview=str(saved/"preview.html"),
                    source_sha256=row["files"]["design/"+row["source"]],
                    model_sha256=row["files"]["outputs/"+row["model"]],snapshot=str(saved))
        if row.get("restored_from"):
            item.update(restored_from=row["restored_from"],restored_sha256=row.get("restored_sha256"))
        if "changes" in row:
            item["changes"] = row["changes"]
        if row.get("parts"):
            item.update(parts=row["parts"],part_basis=row["part_basis"])
        if row.get("method"):
            item["method"] = row["method"]
        if row.get("package_sha256"):
            item["documents"] = package_summary(saved,row)
            if saved.name==doc["head"] and "status" in item["documents"]:
                result["completion"] = item["documents"]["status"]
                result["engineering_status"] = result["completion"]["engineering"]
        intent = intent_at(meta,saved,row)
        if intent:
            item["intent"] = intent
            if saved.name!=doc["head"]:
                item["acceptance"] = acceptance(saved,row,intent)
        if saved.name==doc["head"]:
            from handoff import review
            report,delivery = review(folder.parent,meta,doc,saved,row)
            if intent:
                item["acceptance"] = report["checks"]
            if report.get("changes"):
                item["changes"] = report["changes"]
            decision = report["verdict"]
            result.update(item,fits=report.get("fits"),inputs=list(row["files"]),recheck=report["recheck"],handoff=delivery,
                          verdict=decision,engineering_status=decision["engineering"],review_state=report["review_state"],
                          integrity={k:report[k] for k in ("damaged","missing_references","working_changes")})
            if report["damaged"]:
                result.pop("completion",None)
            elif "completion" in result:
                result["completion"] = dict(result["completion"],engineering=decision["engineering"])
        if not history:
            break
        result.setdefault("history",[]).append(item)
    if doc.get("imported_from"):
        result["imported_from"] = doc["imported_from"]
    if history:
        result.setdefault("history",[])
    return result


def acceptance(saved,row,intent,meshes=None):
    from mesh_observation import snapshot
    try:
        if meshes is None and intent.get("checks"):
            meshes = snapshot(saved,row)[0]
        return assess(intent,row,meshes or {},saved.name)
    except (OSError,ValueError,KeyError,TypeError):
        return dict(status="REVIEW",reason="UNREADABLE_MODEL_OR_CHECK")


def part_changes(old,new):
    shared = sorted(old.keys() & new.keys())
    return dict(added=sorted(new.keys()-old.keys()),removed=sorted(old.keys()-new.keys()),
                geometry=[k for k in shared if old[k]["mesh_sha256"]!=new[k]["mesh_sha256"]],
                reassigned=[k for k in shared if sorted(old[k]["meshes"])!=sorted(new[k]["meshes"])],
                metadata=[k for k in shared if any(old[k].get(f)!=new[k].get(f)
                          for f in ("material","material_id","finish","process","role","features","connections","definition_sha256"))])


def observe(meta,doc,args,share=False):
    from mesh_observation import query, snapshot
    guard(doc,args,share)
    require(set(args)-{"expected_revision_sha256"}=={"project_id","expected_revision","observation"} and
            type(args["expected_revision"]) is int and args["expected_revision"]==doc["revision"],
            "RESUME_FOR_CURRENT_REVISION")
    spec = args["observation"]
    require(type(spec) is dict,"INVALID_OBSERVATION")
    revision = spec.get("revision",doc["revision"])
    require(type(revision) is int and 1<=revision<=doc["revision"],"UNKNOWN_REVISION")
    base_number = spec.get("base_revision")
    if spec.get("operation")=="compare":
        require(type(base_number) is int and 1<=base_number<revision,"SELECT_EARLIER_BASE_REVISION")
    else:
        require(base_number is None,"BASE_ONLY_FOR_COMPARE")
    found = {}
    for saved,row in versions(meta,doc):
        if row["revision"] in (revision,base_number):
            found[row["revision"]] = (saved,row)
        if revision in found and (not base_number or base_number in found):
            break
    saved,row = found[revision]
    if spec.get("operation")=="appearance":
        require(not share,"SEPARATE_APPEARANCE_AUTHORIZATION")
        return appearance.authorized(meta,doc,saved,row,args)
    shared = meta/"selection.json"
    if spec.get("operation")=="selection":
        require(not share and set(spec)=={"operation"} and shared.exists(),"NO_CURRENT_SELECTION")
        selection = decode(read(shared,limit=8192))
        require(selection["pin"]==saved.name,"NO_CURRENT_SELECTION")
        spec = selection["observation"]
        require(spec["operation"] in ("measure","section"),"INVALID_SELECTION")
    if spec.get("operation")=="measure":
        require(all(type(p) is dict and p.get("revision_sha256") for p in spec.get("picks",[])),"MISSING_PICK_REVISION_SHA256")
        require(all(isinstance(pick,dict) and pick.get("revision_sha256")==saved.name
                    for pick in spec.get("picks",[])),"STALE_OR_INVALID_PICK")
    current = snapshot(saved,row)
    base = snapshot(*found[base_number]) if base_number else None
    images = []
    if spec.get("operation")=="view" and not share:
        from model_views import observe as view
        result,images = view(saved,row,current[0],intent_at(meta,saved,row),spec)
    else:
        result = query(current,spec,base)
    if spec["operation"] in ("summary","compare"):
        result["acceptance"] = assess(intent_at(meta,saved,row),row,current[0],saved.name)
    parts = row.get("parts",{})
    owners = {m:k for k,p in parts.items() for m in p["meshes"]}
    if parts and spec["operation"]=="summary":
        result.update(parts=parts,part_basis=row["part_basis"])
        for mesh in result["meshes"]:
            mesh["part"] = owners.get(mesh["id"])
    if parts:
        for hit in result.get("hits",[]):
            hit["part"] = owners.get(hit["pick"]["mesh"])
        for point in result.get("points",[]):
            point["part"] = owners.get(point["mesh"])
    if base_number:
        previous = found[base_number][1].get("parts",{})
        result["part_changes"] = part_changes(previous,parts)
        result["drawing_changes"] = {k:dict(before=previous[k].get("drawing"),after=parts[k].get("drawing"))
            for k in sorted(parts.keys() & previous.keys()) if previous[k].get("drawing")!=parts[k].get("drawing")}
    for hit in result.get("hits",[]):
        hit["pick"]["revision_sha256"] = saved.name
    if share:
        require(revision==doc["revision"] and spec["operation"] in ("measure","section"),
                "SHARE_CURRENT_MEASUREMENT_ONLY")
        with project_lock(meta/"lock"):
            require(decode(read(meta/"project.json",limit=65536))["head"]==saved.name,"STALE_REVISION")
            body = encode(dict(pin=saved.name,observation=spec))
            require(len(body)<=8192,"SELECTION_LIMIT")
            atomic(shared,body)
    if base_number:
        result.update(base_revision=base_number,base_sha256=found[base_number][0].name)
    package = package_summary(saved,row) or {}
    status = package.get("status",{}).get("engineering","NOT_EVALUATED")
    if saved.name==doc["head"] and not share:
        from handoff import review
        status = review(meta.parent.parent,meta,doc,saved,row,current[0])[0]["verdict"]["engineering"]
    return dict(ok=True,project_id=doc["project_id"],revision=doc["revision"],
                engineering_status=status,
                production_release="NONE",guide=dict(resume=resume(doc)),
                **({"images_png":images} if images else {}),
                observation=dict(revision=revision,revision_sha256=saved.name,model_sha256=row["files"]["outputs/"+row["model"]],
                                 operation=spec["operation"],frame="exported XYZ mm",**result),
                instruction="Use the current working source for authorized edits. Regenerate and capture with guide.resume and a new request_id. Compare against the original revision and repeat the measurement with new picks.")


def migrate(root,store,pin,doc):
    """Fork a verified panel snapshot without copying approvals or touching its history."""
    source = dict(project_id=doc["project_id"],revision=doc["revision"],revision_sha256=pin)
    files = {"design/panel.json":encode(doc["product_ir"]),"assets/origin.json":encode(source)}
    if doc["product_ir"].get("geometry"):
        from local_consent import geometry_report
        try:
            _,assets = geometry_report(store.folder,pin,doc,"files")
            files["outputs/model.glb"] = read(*assets["model.glb"])
        except FileNotFoundError:
            pass
    elif (store.folder/("delivery-"+pin)).exists():
        delivery = store.delivery(pin)
        inventory = decode(read(delivery/"manifest.json"))["files"]
        if "model.glb" in inventory:
            files["outputs/model.glb"] = read(delivery/"model.glb",inventory["model.glb"])
    return run(root,True,dict(brief=doc["brief"],request_id="import-"+pin),migration=(source,files))


def run(root,start,args,migration=None):
    token = args.get("request_id")
    require(token is None or (isinstance(token,str) and 0<len(token.strip())<=96),"INVALID_REQUEST_ID")
    if start:
        require(set(args)<={"brief","request_id"} and args["brief"].strip(),"START_REQUIRES_BRIEF_ONLY")
        key = sha(encode([FORMAT,"migration",token] if migration else [FORMAT,token]))[:32] if token else uuid.uuid4().hex
        parent = project_parent(root)
        if not os.path.lexists(parent/key):
            with tempfile.TemporaryDirectory(dir=parent) as tmp:
                stage = Path(tmp)/"project"
                stage.mkdir()
                for area in AREAS:
                    directory(stage,area,True)
                meta = directory(stage,META,True)
                directory(meta,"history",True)
                doc = dict(schema=FORMAT,project_id=key,brief=args["brief"],created=now(),
                           start_sha256=sha(encode(args)),revision=0,head=None)
                if migration:
                    source,files = migration
                    doc["imported_from"] = source
                    for name,body in files.items():
                        atomic(stage/name,body)
                    if "outputs/model.glb" in files:
                        capture(stage,meta,doc,dict(request_id=token,design_result=dict(
                            source="panel.json",model="model.glb",assets=["origin.json"],tool="Panel import")))
                atomic(meta/"project.json",encode(doc))
                stage.rename(parent/key)
        folder,meta,doc = load(root,key)
        require(doc["start_sha256"]==sha(encode(args)),"REQUEST_ID_CONFLICT")
        return describe(folder,meta,doc)
    key = args["project_id"]
    folder,meta,doc = load(root,key)
    if "observation" in args:
        return observe(meta,doc,args)
    edits = {"design_result","rebuild","restore_revision"} & args.keys()
    scope = {"project_id","expected_revision","expected_revision_sha256","request_id"}
    if "handoff" in args:
        from handoff import execute
        require(set(args)<=scope|{"handoff"},"HANDOFF_ONLY")
        with project_lock(meta/"lock"):
            folder,meta,doc = load(root,key)
            guard(doc,args)
            return execute(root,folder,meta,doc,args)
    if not edits and "intent" in args:
        from design_checks import revised
        require(token and set(args)<=scope|{"intent"},"REQUEST_ID_AND_INTENT_REQUIRED")
        with project_lock(meta/"lock"):
            folder,meta,doc = load(root,key)
            guard(doc,args)
            require(doc["head"],"CAPTURE_A_MODEL_FIRST")
            revised(meta,*next(versions(meta,doc)),args["intent"],token)
            return describe(folder,meta,doc)
    if not edits:
        reply = args.get("reply","").strip().lower()
        require(set(args)<=scope|{"reply"} and reply in ("","resume","history"),
                "OPEN_PROJECT_USE_DESIGN_RESULT_RESUME_OR_HISTORY")
        require(args.get("expected_revision",doc["revision"])==doc["revision"],"STALE_REVISION")
        if "expected_revision_sha256" in args:
            guard(doc,args,False)
        return describe(folder,meta,doc,reply=="history")
    require(len(edits)==1 and set(args)<=scope|edits|{"intent","confirm_scale_sha256"}
            and ("design_result" in args or token),"INVALID_OPEN_EDIT")
    with project_lock(meta/"lock"):
        folder,meta,doc = load(root,key)
        if token:
            for saved,row in versions(meta,doc):
                if row["request_id"]==token:
                    require(row["request_sha256"]==sha(encode(args)),"REQUEST_ID_CONFLICT")
                    return dict(describe(folder,meta,doc),replayed_revision=row["revision"])
        guard(doc,args)
        try:
            capture(folder,meta,doc,args)
        except (OverflowError,RecursionError,UnicodeError,ZeroDivisionError):
            raise ValueError("INVALID_DESIGN_INPUT") from None
        return describe(folder,meta,doc)


def restore_failure(root,args,exc):
    """Report observed state separately from a successful restore, including post-commit errors."""
    error = (str(exc) if isinstance(exc,ValueError) else type(exc).__name__) or "INVALID_LOCAL_RECORD"
    key = args["project_id"]
    result = dict(ok=False,error=error,project_id=key,phase=getattr(exc,"phase","RESTORE"),
                  restore_status="UNKNOWN",recovery=dict(project_id=key,reply="resume"))
    if isinstance(exc,OSError):
        result["os_code"] = getattr(exc,"winerror",None) or exc.errno
    try:
        _,meta,doc = load(root,key)
        result["observed_head"] = dict(revision=doc["revision"],revision_sha256=doc["head"])
        token = args.get("request_id")
        if token:
            for path,row in versions(meta,doc):
                if row.get("request_id")==token:
                    if row["request_sha256"]==sha(encode(args)):
                        result.update(restore_status="COMMITTED",committed_revision=row["revision"],
                                      committed_sha256=path.name)
                    else:
                        result["restore_status"] = "REQUEST_ID_CONFLICT"
                    return result
            result["restore_status"] = "NOT_IN_HISTORY"
    except (OSError,ValueError,KeyError,TypeError):
        pass
    return result


def live_preview(root,key):
    from open_mesh import MAX_BYTES, preview
    project,pin,_,_ = key.split("/")
    _,meta,doc = load(root,project)
    for saved,row in versions(meta,doc):
        if saved.name==pin:
            model = row["model"]
            raw = read((saved/"outputs").joinpath(*relative(model)),row["files"]["outputs/"+model],limit=MAX_BYTES)
            package = package_summary(saved,row) or {}
            status = package.get("status",{}).get("engineering")
            if pin==doc["head"]:
                from handoff import review
                report = review(root,meta,doc,saved,row)[0]
                status = "DAMAGED" if report["damaged"] else report["verdict"]["engineering"]
            historical = None
            if pin!=doc["head"]:
                try:
                    historical = appearance.state(meta,saved,row).get("draft",{}).get("items")
                except (OSError,ValueError,KeyError,TypeError):
                    pass
            return preview(model,raw,row["unit"],dict(project_id=project,model=model,archivedDraft=historical,
                           appearance_basis=appearance.basis(row),frames=appearance.frames(saved,row),
                           current=pin==doc["head"],
                           engineering_status="DAMAGED" if package.get("error") else status,
                           revision=row["revision"],revision_sha256=pin,tool=row["tool"]),row.get("parts"),True,live=True)[0]
    raise ValueError("UNKNOWN_REVISION")


def drawing_index(available,prefix,parts):
    import csv
    from io import StringIO

    def rows(name):
        asset = available.get(prefix+"files/"+name)
        if not asset:
            return []
        return list(csv.DictReader(StringIO(read(*asset).decode("utf-8-sig"))))

    result = {}
    try:
        for b in rows("bom.csv"):
            key = b["part"]
            if parts.get(key,{}).get("drawing")==b["drawing"]:
                result[key] = dict(code=b["drawing"],face=[b["local_x_mm"],b["local_y_mm"]],
                                   holes=[],supply="SETUP_ONLY")
        for st in rows("stock.csv"):
            item = result.get(st["part"])
            if item and item["code"]==st["setup"]:
                item.update(supply=st["supply"],blank=[st["blank_u_mm"],st["blank_v_mm"],st["thickness_mm"]])
        for op in rows("operations.csv"):
            item = result.get(op["part"])
            if item and item["code"]==op["drawing"] and op["operation"]=="hole":
                item["holes"].append([op["face"],op["depth_mm"]])
    except (KeyError,ValueError,TypeError,csv.Error,OSError):
        return {}
    return result


def workspace(root,key,labels):
    folder,meta,doc = load(root,key)
    project = dict(id=key,folder=str(folder),brief=doc["brief"],versions=[],meta=labels,
                   selection=summary(doc)["selection"],open_design=True)
    files = {}
    for saved,row in versions(meta,doc):
        prefix = key+"/"+saved.name+"/"
        files[prefix+"review/index.html"] = (saved/"preview.html",row["preview_sha256"])
        from engineering_tools import records
        try:
            evidence = records(meta,saved.name)
        except (ValueError,OSError):
            evidence = None
        from handoff import state, integrity, review
        decision = None
        if saved.name==doc["head"]:
            report,delivery = review(root,meta,doc,saved,row)
            decision = report["verdict"]
            issues = {k:report[k] for k in ("damaged","missing_references","working_changes")}
        else:
            issues = integrity(saved,row)
            try:
                delivery = state(meta,saved,row)
            except (ValueError,KeyError,OSError,TypeError):
                delivery = None
                issues["damaged"].append("handoff")
        damaged = issues["damaged"]
        intent = intent_at(meta,saved,row)
        ref = intent.get("reference")
        image = None
        if ref and "assets/"+ref in row["files"] and "assets/"+ref not in issues["missing_references"]:
            ext = Path(ref).suffix.lower()
            if ext in (".png",".jpg",".jpeg",".webp"):
                image = "reference"+ext
                files[prefix+"files/"+image] = (saved/"assets"/ref,row["files"]["assets/"+ref])
        available = {}
        package = package_summary(saved,row,assets=available,prefix=prefix)
        if package and package.get("error"):
            damaged.append("documents")
        if damaged:
            package = dict(error="INVALID_DOCUMENT_PACKAGE")
        else:
            files.update(available)
            if decision and delivery and delivery["status"]=="CONFIRMED":
                files[prefix+"files/design.zip"] = (Path(delivery["folder"])/"design.zip",delivery["zip_sha256"])
        from handoff import last_copy
        try:
            look = appearance.state(meta,saved,row)
        except (ValueError,OSError,KeyError,TypeError):
            look = {}
        copy = last_copy(meta,saved,row,delivery) if decision else None
        drawings = drawing_index(available,prefix,row.get("parts",{})) if not damaged else {}
        project["versions"].append(dict(draft="draft" in look,shared="shared" in look,
            restricted=bool(ref and not image),copy=copy,drawings=drawings,verdict=decision,evidence=evidence,documents=package,number=row["revision"],key=prefix,created=row["created"],
            open_design=True,parts=row.get("parts",{}),tool=row["tool"],model=row["model"],source=row["source"],note=row["note"],
            observed=row["observed"],thumbnail=row["thumbnail"],snapshot=str(saved),inputs=list(row["files"]),
            counts=dict(parts=len(row.get("parts",{}))),files=[] if damaged else
            [k[len(prefix+"files/"):] for k in available],damaged=bool(damaged),issues=issues,delivery=delivery,
            reference=image,subject=intent.get("subject"),folder=str(saved),revision_sha256=saved.name,
            acceptance=(report["checks"] if decision else acceptance(saved,row,intent)) if intent else None))
    if not project["versions"]:
        project["versions"].append(dict(number=0,created=doc["created"],open_design=True,
                                        inputs=[],counts=dict(parts=0),files=[]))
    current,*older = project["versions"]
    current["oldDraft"] = not current.get("draft") and any(v.get("draft") for v in older)
    return project,files
