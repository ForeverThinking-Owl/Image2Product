"""Host-authored projects. Capture outputs and opaque sources without executing either."""
from datetime import datetime, timezone
import os
from pathlib import Path, PureWindowsPath
import re
import tempfile
import uuid

from journal import identity, is_digest, project_lock
from library import atomic, decode, directory, encode, project_parent, read, require, sha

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


def capture(folder,meta,doc,args):
    from open_mesh import preview, MAX_BYTES
    spec = args["design_result"]
    require(set(spec)<={"source","model","tool","unit","include","assets","note"} and
            {"source","model"}<=spec.keys(),"SOURCE_AND_MODEL_REQUIRED")
    for field,limit in (("tool",80),("note",500)):
        value = spec.get(field,"")
        require(isinstance(value,str) and len(value)<=limit,"INVALID_DESIGN_LABEL")
    files = [("outputs",spec["model"]),("design",spec["source"])]
    for field,area in (("include","design"),("assets","assets")):
        names = spec.get(field,[])
        require(isinstance(names,list) and len(names)<=64,"INVALID_FILE_LIST")
        files.extend((area,name) for name in names)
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
            parent = directory(folder,area)
            for part in parts[:-1]:
                parent = directory(parent,part)
            raw = read(parent/parts[-1],limit=min(budget,MAX_BYTES if area=="outputs" else 64*1024*1024))
            require(raw,"EMPTY_INPUT")
            budget -= len(raw)
            target = stage/key
            target.parent.mkdir(parents=True,exist_ok=True)
            with target.open("xb") as f:
                f.write(raw)
            record["files"][key] = sha(raw)
            if area=="outputs":
                page,observed,thumb = preview(model,raw,unit,dict(model=model,tool=record["tool"],revision=number))
                record.update(observed=observed,thumbnail=thumb,preview_sha256=sha(page))
                atomic(stage/"preview.html",page)
        manifest = encode(record)
        require(len(manifest)<=512*1024,"MANIFEST_LIMIT")
        atomic(stage/"manifest.json",manifest)
        pin = sha(manifest)
        stage.rename(history/pin)
    # A failed capture never advances the project pointer.
    doc.update(head=pin,revision=number)
    atomic(meta/"project.json",encode(doc))


def summary(doc):
    return dict(project_id=doc["project_id"],project_mode="open",revision=doc["revision"],
                revision_sha256=doc["head"],created=doc["created"],selection=dict(label=doc["brief"][:80]),
                design_state="PREVIEW" if doc["head"] else "AWAITING_MODEL",
                engineering_status="NOT_EVALUATED",production_release="NONE")


def describe(folder,meta,doc,history=False):
    result = dict(summary(doc),ok=True,folder=str(folder),brief=doc["brief"],
                  guide=dict(resume=dict(project_id=doc["project_id"],expected_revision=doc["revision"])),
                  instruction="Author or edit in design with your own tools. Export a static GLB (metres), STL or triangulated OBJ (give unit) in outputs. Continue with guide.resume, a fresh request_id and design_result containing source and model relative to their folders. No code runs here.",
                  **{area:str(directory(folder,area)) for area in AREAS})
    for saved,row in versions(meta,doc):
        item = {key:row[key] for key in ("revision","tool","source","model","unit","observed","note","created")}
        item.update(revision_sha256=saved.name,preview=str(saved/"preview.html"),
                    source_sha256=row["files"]["design/"+row["source"]],
                    model_sha256=row["files"]["outputs/"+row["model"]],snapshot=str(saved))
        if saved.name==doc["head"]:
            result.update(item,inputs=list(row["files"]))
        if not history:
            break
        result.setdefault("history",[]).append(item)
    if history:
        result.setdefault("history",[])
    return result


def run(root,start,args):
    token = args.get("request_id")
    require(token is None or (isinstance(token,str) and 0<len(token.strip())<=96),"INVALID_REQUEST_ID")
    if start:
        require(set(args)<={"brief","request_id"} and args["brief"].strip(),"OPEN_START_REQUIRES_BRIEF_ONLY")
        key = sha(encode([FORMAT,token]))[:32] if token else uuid.uuid4().hex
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
                atomic(meta/"project.json",encode(doc))
                stage.rename(parent/key)
        folder,meta,doc = load(root,key)
        require(doc["start_sha256"]==sha(encode(args)),"REQUEST_ID_CONFLICT")
        return describe(folder,meta,doc)
    key = args["project_id"]
    folder,meta,doc = load(root,key)
    if "design_result" not in args:
        reply = args.get("reply","").strip().lower()
        require(set(args)<={"project_id","expected_revision","reply"} and reply in ("","resume","history"),
                "OPEN_PROJECT_USE_DESIGN_RESULT_RESUME_OR_HISTORY")
        require(args.get("expected_revision",doc["revision"])==doc["revision"],"STALE_REVISION")
        return describe(folder,meta,doc,reply=="history")
    require(set(args)<={"project_id","expected_revision","request_id","design_result"},"INVALID_OPEN_EDIT")
    with project_lock(meta/"lock"):
        folder,meta,doc = load(root,key)
        if token:
            for saved,row in versions(meta,doc):
                if row["request_id"]==token:
                    require(row["request_sha256"]==sha(encode(args)),"REQUEST_ID_CONFLICT")
                    return dict(describe(folder,meta,doc),replayed_revision=row["revision"])
        require(args.get("expected_revision")==doc["revision"],"STALE_REVISION")
        try:
            capture(folder,meta,doc,args)
        except (OverflowError,RecursionError,UnicodeError,ZeroDivisionError):
            raise ValueError("INVALID_DESIGN_INPUT") from None
        return describe(folder,meta,doc)


def workspace(root,key,labels):
    folder,meta,doc = load(root,key)
    project = dict(id=key,folder=str(folder),brief=doc["brief"],versions=[],meta=labels,
                   selection=summary(doc)["selection"],open_design=True)
    files = {}
    for saved,row in versions(meta,doc):
        prefix = key+"/"+saved.name+"/"
        files[prefix+"review/index.html"] = (saved/"preview.html",row["preview_sha256"])
        project["versions"].append(dict(number=row["revision"],key=prefix,created=row["created"],
            open_design=True,tool=row["tool"],model=row["model"],source=row["source"],note=row["note"],
            observed=row["observed"],thumbnail=row["thumbnail"],snapshot=str(saved),inputs=list(row["files"]),
            counts=dict(parts=0),files=[]))
    if not project["versions"]:
        project["versions"].append(dict(number=0,created=doc["created"],open_design=True,
                                        inputs=[],counts=dict(parts=0),files=[]))
    return project,files
