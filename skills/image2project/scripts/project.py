"""Local project owner. Never import a workspace module or retry a failed write remotely."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
import uuid

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from library import Projects as Mirror, read, project_parent, directory, atomic, is_local

ROOT, WORKSPACE = (Path(s).resolve(strict=True) for s in sys.argv[1:3])
LOCK = json.loads(read(HERE/"core.lock.json"))
MARKER = ".local-core"


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def kernel():
    spec = json.loads(read(HERE/"desktop.lock.json"))
    require(spec["commit"]==LOCK["commit"],"KERNEL_VERSION_MISMATCH")
    try:
        base = directory(HERE,"kernel")
    except FileNotFoundError:
        root = HERE.parents[2]
        require((root/"scripts/package.mjs").is_file(),"REINSTALL_DESKTOP_PACKAGE")
        built = root/"dist/image2project-plugin/skills/image2project/scripts"
        require((built/"kernel").is_dir(),"BUILD_DESKTOP_PACKAGE_FIRST")
        base = directory(built,"kernel")
    files = spec["files"]
    # Reject extra modules, stale bytecode and links as well as modified dependencies.
    found = set()
    for path in base.rglob("*"):
        require(not path.is_symlink() and path.resolve()==path,"INVALID_KERNEL_PATH")
        if path.is_dir():
            continue
        name = path.relative_to(base).as_posix()
        require(name in files,"UNEXPECTED_KERNEL_FILE")
        try:
            read(path,files[name])
        except ValueError as exc:
            raise ValueError("KERNEL_INTEGRITY_FAILED") from exc
        found.add(name)
    require(found==set(files),"INCOMPLETE_KERNEL")
    sys.path.insert(0,str(base))
    return base


def summary(store, pin, doc):
    ir = doc["product_ir"]
    return dict(project_id=doc["project_id"],revision=doc["revision"],design_state=doc["state"],
                created=doc["created"],selection=doc.get("selection",{}),parts=len(ir["parts"]),
                envelope_mm=ir.get("envelope_mm"),revision_sha256=pin,
                owner="local" if is_local(store.folder) else "remote")


def recent(args):
    require(set(args)<={"project_id","search"},"INVALID_SEARCH")
    query = args.get("search","").strip().casefold()
    catalog = WORKSPACE/"catalog.json"
    labels = json.loads(read(catalog,limit=4*1024*1024)) if catalog.exists() else {}
    rows, skipped = [], 0
    try:
        parent = project_parent(ROOT)
    except FileNotFoundError:
        return dict(ok=True,projects=[],next="SELECT_PROJECT")
    for entry in parent.iterdir():
        if not re.fullmatch("[a-f0-9]{32}",entry.name):
            continue
        try:
            store = Mirror(ROOT,entry.name)
            pin, doc = store.load()
            row = summary(store,pin,doc)
            meta = labels.get(entry.name,{})
            label = row["selection"].get("label","")
            name = meta.get("name") or label or doc["brief"][:80]
            if query and not any(query in text.casefold() for text in (name,label,entry.name)):
                continue
            row.update(name=name,archived=bool(meta.get("archived")))
            rows.append(((entry/"HEAD").stat().st_mtime_ns,entry.name,row))
        except (OSError,ValueError,TypeError,KeyError,AttributeError):
            skipped += 1
    return dict(ok=True,projects=[r for _,_,r in sorted(rows,reverse=True)[:50]],
                total=len(rows),unavailable=skipped,next="SELECT_PROJECT")


def snapshot(store, args):
    pin, doc = store.load()
    row = summary(store,pin,doc)
    resume = dict(project_id=row["project_id"],expected_revision=row["revision"])
    if row["selection"]:
        resume["selection"] = row["selection"]
    result = dict(row,ok=True,state=row["design_state"],read_only=True,
                  notice="Verified local copy. The service may have newer revisions.",
                  guide=dict(resume=resume),files=dict(review=str(store.folder/pin/"index.html")))
    if args.get("reply","").strip().lower() in ("history","历史"):
        history = []
        while True:
            require(doc["revision"]==row["revision"]-len(history) and doc["revision"]>=1,"INVALID_HISTORY")
            history.append(dict(revision=doc["revision"],state=doc["state"],created=doc["created"]))
            if not doc["parent"]:
                require(doc["revision"]==1,"INVALID_HISTORY")
                break
            doc = store.fetch(doc["parent"])
        result.update(history=history)
    return result


def target(args,start):
    if not start:
        return args["project_id"]
    if "selection" in args:
        selection = args["selection"]
        pair = [selection[k] for k in ("source_id","target_id")]
        text = "i2p-selection:"+json.dumps(pair,ensure_ascii=False,separators=(",",":"))
    elif "request_id" in args:
        text = "i2p-project:"+args["request_id"]
    else:
        return None
    return hashlib.sha256(text.encode()).hexdigest()[:32]


def route(args,start,remote,offline):
    key = target(args,start)
    if key is None:
        return dict(route="v1") if remote else None
    require(re.fullmatch("[a-f0-9]{32}",key),"INVALID_PROJECT_ID")
    try:
        folder = directory(project_parent(ROOT),key)
    except FileNotFoundError:
        if remote:
            return dict(route="v1")
        require(start,"PROJECT_NOT_FOUND")
        return None
    if is_local(folder):
        return None
    store = Mirror(ROOT,key)
    _, doc = store.load()
    require("desktop_core" not in doc,"MISSING_PROJECT_OWNER")
    # An unidentified pre-service journal is never uploaded automatically.
    service = (folder/"remote-expiry").is_file() or remote
    action = args.get("reply","").strip().lower()
    query = not start and not {"changes","observations","inspection"}.intersection(args)
    if query and (offline or not service or action in ("history","历史")):
        if action in ("","status","resume","history","查看","恢复","历史","状态"):
            return snapshot(store,args)
    if offline or not service:
        return dict(ok=False,error="LEGACY_REMOTE_REQUIRED" if service else "UNVERIFIED_OWNER",owner="remote")
    return dict(route="v1")


def candidate(store,task,configuration,runtime):
    """Create one revision-bound, checked CAD candidate in the local journal."""
    from i2p_connectors.adapters import component_cad
    from i2p_application import projects as app
    from i2p_storage.projects import directory as child
    from i2p_application.project_delivery import verified_report
    doc = store.fetch(task["pin"])
    parent = child(child(ROOT,".concepts",True),"component-candidates",True)
    key = uuid.uuid4().hex
    stage = parent/(".pending-"+key)
    stage.mkdir()
    try:
        files = component_cad.process(None,None,task["recipe"],str(stage),configuration,task["fabrication"])["files"]
        request = dict(recipe=task["recipe"],fabrication=task["fabrication"],
                       design_context=dict(schema_version="i2p-design/1.0",plan_sha256=task["pin"],
                                           source_binding_sha256=None,target_id=store.key))
        atomic(stage/"request.json",app.encode(request))
        geometry = json.loads(read(stage/"geometry.json",files["geometry.json"]))
        atomic(stage/"index.html",app.studio_page(doc,runtime,app.page,geometry,read(stage/"model.glb",files["model.glb"])))
        for name in ("request.json","index.html"):
            files[name] = app.sha(read(stage/name))
        require(set(files)==app.CAD and set(p.name for p in stage.iterdir())==app.CAD,"INVALID_CAD_INVENTORY")
        receipt = app.encode(dict(schema_version="i2p-component-candidate/1.0",preview_id=key,
                                  files=files,run_id=None,manufacturing_status="HOLD"))
        atomic(stage/"receipt.json",receipt)
        stage.rename(parent/key)
        digest = app.sha(receipt)
        verified_report(doc,task["pin"],store.candidate(key,digest,app.CAD))
        return dict(component_id=key,component_sha256=digest)
    finally:
        if stage.exists():
            shutil.rmtree(stage)


def run(start,args,node,offline,remote):
    if not start and args.get("project_id")=="recent":
        return recent(args)
    check = not start and args.get("project_id")=="environment"
    if not check:
        chosen = route(args,start,remote,offline)
        if chosen is not None:
            return chosen
    base = kernel()
    from i2p_application import projects as app
    from i2p_storage.projects import Projects
    from i2p_connectors.adapters import component_cad
    from i2p_math.execution import execute_standard

    class Desktop(Projects):
        def __init__(self,root,key,create=False):
            if create:
                from i2p_storage.projects import project_parent as parent, identity
                dest = parent(ROOT,True)/identity(key)
                try:
                    dest.mkdir()
                except FileExistsError:
                    pass
                else:
                    atomic(dest/MARKER,b"Image2Project/local/1\n")
            super().__init__(root,key)
            require(is_local(self.folder),"LOCAL_OWNER_REQUIRED")

        def fetch(self,pin):
            doc = super().fetch(pin)
            require("desktop_core" in doc,"LOCAL_OWNER_REQUIRED")
            return doc

        def commit(self,data,page,claims=()):
            doc = json.loads(data)
            doc["desktop_core"] = LOCK
            return super().commit(app.encode(doc),page,claims)

    configuration = dict(pythonPath=sys.executable,cadPythonPath=os.environ.get("I2P_CAD_PYTHON",""))
    env = dict(schema_version="i2p-project-environment/1.0",node=node,storage="local",cad="unchecked")
    if check:
        require(set(args)=={"project_id"},"CHECK_ENVIRONMENT_SEPARATELY")
        with tempfile.TemporaryFile(dir=ROOT) as f:
            f.write(b"ok")
            f.flush()
        test = execute_standard("engineering.shelf_beam",dict(span_mm=500,depth_mm=300,thickness_mm=18,
                                total_load_N=20,elastic_modulus_MPa=3000))["result"]
        require(test["max_deflection_mm"]>0,"COMPUTE_PROBE_FAILED")
        env.update(ok=True,core=LOCK,workspace_writable=True,engineering="local",cad=component_cad.probe(configuration),
                   cloud="offline" if offline else "not_checked",new_projects="remote" if remote else "local")
        return env
    guided = args.pop("view","guided")
    require(guided in ("guided","full"),"INVALID_VIEW")
    if start:
        args.pop("host",None)
    elif "inspection" in args:
        require("expected_revision" in args,"REVISION_REQUIRED")
    runtime = json.loads(read(base/"viewer.json"))
    def dispatch(operation,request):
        return app.dispatch(Desktop,operation,ROOT,request,runtime=runtime,configuration=configuration,
                            environment=env,guarded=True,guided=guided=="guided")
    result = dispatch("project_start" if start else "project_continue",args)
    task = result.pop("export_task",None)
    if task:
        store = Desktop(ROOT,result["project_id"])
        publish = dict(project_id=store.key,pin=task["pin"],job=task["job"])
        try:
            cad = candidate(store,task,configuration,runtime)
            result = dispatch("project_publish",dict(publish,**cad))
        except Exception as exc:
            reason = str(exc)[:400] if isinstance(exc,ValueError) else "Check the local CAD and drawing dependencies."
            result = dispatch("project_publish",dict(publish,error=reason))
            result.update(ok=False,error=reason,exported=False)
    # Read only the revision that produced this handoff, even under concurrent hosts.
    if result.get("ok") and "project_id" in result:
        try:
            pin, doc = Desktop(ROOT,result["project_id"]).load()
            if doc["revision"]==result.get("revision"):
                ir = doc["product_ir"]
                loads = ir.get("loads",[])
                keys = ("target","metric","algorithm","unit","basis","boundary","load_basis",
                        "load_N","span_mm","result_mm","limit","margin_mm","status","missing")
                result["calculation"] = dict(revision_sha256=pin,core=doc["desktop_core"]["commit"],
                    status=ir["engineering_status"],blockers=ir.get("blockers",[]),
                    load_count=len(loads),loads=[{k:r[k] for k in keys if k in r} for r in loads[:12]])
        except (ValueError,OSError,KeyError):
            result["calculation_unavailable"] = True
    return result


if __name__=="__main__":
    os.umask(0o077)
    try:
        result = run(**json.loads(sys.stdin.buffer.read()))
    except (ValueError,KeyError,TypeError,AttributeError,OSError,ImportError,IndexError) as exc:
        result = dict(ok=False,error=(str(exc) if isinstance(exc,ValueError) else type(exc).__name__) or "INVALID_LOCAL_RECORD")
    sys.stdout.buffer.write(json.dumps(result,ensure_ascii=False,allow_nan=False).encode())
