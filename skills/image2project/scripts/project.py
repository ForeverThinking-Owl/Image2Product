"""Local project owner. Never import a workspace module."""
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
from core_client import CalculationError
from library import require, Projects as Journal, read, project_parent, directory, atomic, is_local, validate_record

ROOT, WORKSPACE = (Path(s).resolve(strict=True) for s in sys.argv[1:3])
SPEC = json.loads(read(HERE/"desktop.lock.json"))
LOCK = SPEC["core"]
MARKER = ".local-core"


def kernel():
    spec = SPEC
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


def summary(pin, doc):
    ir = doc["product_ir"]
    return dict(project_id=doc["project_id"],revision=doc["revision"],design_state=doc["state"],
                created=doc["created"],selection=doc.get("selection",{}),parts=len(ir["parts"]),
                envelope_mm=ir.get("envelope_mm"),revision_sha256=pin)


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
            store = Journal(ROOT,entry.name)
            pin, doc = store.load()
            row = summary(pin,doc)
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


def candidate(store,task,configuration,runtime):
    """Create one revision-bound, checked CAD candidate in the local journal."""
    from i2p_connectors.adapters import component_cad
    import desktop_delivery as app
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


def embedded(name, inputs):
    # The only compatibility adapter for the desktop's numerical service calls.
    from i2p_math.execution import execute_standard
    return execute_standard(name, inputs)["result"]


def run(start,args,node):
    if not start and args.get("project_id")=="recent":
        return recent(args)
    check = not start and args.get("project_id")=="environment"
    base = kernel()
    from session import Session
    from i2p_storage.projects import Projects
    from i2p_connectors.adapters import component_cad
    from core_checks import probe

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
            try:
                super().__init__(root,key)
            except FileNotFoundError:
                raise ValueError("PROJECT_NOT_FOUND") from None
            require(is_local(self.folder),"INVALID_LOCAL_PROJECT")

        def fetch(self,pin):
            doc = super().fetch(pin)
            validate_record(doc)
            return doc

    configuration = dict(pythonPath=sys.executable,cadPythonPath=os.environ.get("I2P_CAD_PYTHON",""))
    env = dict(schema_version="i2p-project-environment/1.0",node=node,storage="local",cad="unchecked")
    if check:
        require(set(args)=={"project_id"},"CHECK_ENVIRONMENT_SEPARATELY")
        with tempfile.TemporaryFile(dir=ROOT) as f:
            f.write(b"ok")
            f.flush()
        env["calculation"] = probe(embedded)
        env.update(ok=True,core=LOCK,workspace_writable=True,engineering="local",cad=component_cad.probe(configuration))
        return env
    guided = args.pop("view","guided")
    require(guided in ("guided","full"),"INVALID_VIEW")
    if start:
        args.pop("host",None)
    elif "inspection" in args:
        require("expected_revision" in args,"REVISION_REQUIRED")
        if "csv" in args["inspection"].get("acquisition",{}):
            from inspection import prepare_csv
            args = prepare_csv(ROOT,args)
    runtime = json.loads(read(base/"viewer.json"))
    dispatch = Session(Desktop,ROOT,WORKSPACE,LOCK,env,runtime,configuration,guided=="guided",embedded).dispatch
    import geometry_review as geometry
    action = geometry.ACTIONS.get(str(args.get("reply","")).strip().lower())
    if action:
        require(not start and set(args)=={"project_id","selection","expected_revision","reply"}
                and type(args["expected_revision"]) is int and args["selection"],
                "Use the current guide.resume and a separate geometry action")
        args = {k:v for k,v in args.items() if k!="reply"}
    result = dispatch("project_start" if start else "project_continue",args)
    if result.get("ok") and "geometry_model" in result:
        store = Desktop(ROOT,result["project_id"])
        pin,doc = store.load()
        require(pin==result["review_binding"]["revision_sha256"],"Resume the current geometry revision")
        current = None
        result["review_scope"] = dict(primary="PRODUCT_IR_GEOMETRY",geometry_sha256=doc["product_ir"]["geometry"]["sha256"],
                                      engineering_review="PANEL_SUBMODEL_ONLY",audit="PANEL_SUBMODEL_ONLY")
        result["engineering_status"] = "SOLID_REVIEW_PENDING"
        if action:
            require(doc["desktop_core"]==LOCK,"Review with the pinned Core runtime")
            current = geometry.generate(store,doc,pin,base,configuration,action)
        else:
            try:
                report,assets = geometry.local_consent.geometry_report(store.folder,pin,doc)
                current = geometry.summary(report,{k:str(path) for k,(path,_) in assets.items()})
            except FileNotFoundError:
                pass
            except (ValueError,KeyError,TypeError,OSError):
                result["geometry_warning"] = "Review snapshot failed verification. Rebuild geometry review."
        if current:
            result["geometry_review"] = current
            result["files"].update(review=current["files"]["index.html"],
                                   geometry_review=current["files"]["index.html"])
            result["envelope_mm"] = dict(zip("xyz",current["envelope_mm"]))
            result["engineering_status"] = current["status"]
            joint = result.get("collaborative_review",{})
            joint["geometry"] = {k:v for k,v in current.items() if k!="files"}
            from design_target import apply_solid_goals
            apply_solid_goals(joint,current["goals"],current["findings"])
            if current["findings"] or current["status"]!="REVIEW_REQUIRED":
                result["repair"] = dict(action="REVISE",issues=current["findings"],revision=doc["revision"],
                    instruction="Repair the affected parts using construction_edit.replacements and update motions separately. Retain the original target and the seam datum. Rebuild geometry review. If the trace itself is wrong, report it and correct the reference in a fresh draft.")
        if result.get("guide"):
            result["guide"].update(actor="HOST",instruction=(
                result["repair"]["instruction"] if result.get("repair") else
                "Compare the actual silhouette, seam slopes and count against the original. Inspect openings, fit and pending evidence. Report mismatches. A review copy requires workspace consent."
                if current else "Use guide.resume with reply geometry review to build CAD, views, BOM and checks."))
            from desktop_guide import solid_overview
            solid_overview(store,result,doc)
    elif action and result.get("ok"):
        raise ValueError("Promote the selected construction first")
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
    return result


if __name__=="__main__":
    os.umask(0o077)
    try:
        result = run(**json.loads(sys.stdin.buffer.read()))
    except CalculationError as exc:
        result = dict(ok=False, error=str(exc), next="CHECK_CORE", calculation=dict(status="PENDING", **exc.context))
    except (ValueError,KeyError,TypeError,AttributeError,OSError,ImportError,IndexError) as exc:
        result = dict(ok=False,error=(str(exc) if isinstance(exc,ValueError) else type(exc).__name__) or "INVALID_LOCAL_RECORD")
    sys.stdout.buffer.write(json.dumps(result,ensure_ascii=False,allow_nan=False).encode())
