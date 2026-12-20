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
import open_design
from calculations import CalculationError, implementation_id
from library import CALCULATION_FORMAT, packaged_scripts, require, Projects as Journal, read, project_parent, directory, atomic

ROOT, WORKSPACE = (Path(s).resolve(strict=True) for s in sys.argv[1:3])
SPEC = json.loads(read(HERE/"desktop.lock.json"))
require(SPEC["calculations"] == {"format": CALCULATION_FORMAT, "mode": "local"}, "Invalid desktop calculation format")


def summary(folder, pin, doc):
    ir = doc["product_ir"]
    geometry = ir.get("geometry")
    if geometry:
        from local_consent import geometry_report
        ir = dict(parts=geometry["parts"])
        try:
            report,_ = geometry_report(folder,pin,doc)
            ir["envelope_mm"] = dict(zip("xyz",report["envelope_mm"]))
        except FileNotFoundError:
            pass  # Never substitute the panel envelope while the solid review is pending.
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
            if open_design.is_open(ROOT,entry.name):
                _,meta,doc = open_design.load(ROOT,entry.name)
                row = open_design.summary(doc)
                stamp = meta/"project.json"
            else:
                store = Journal(ROOT,entry.name)
                pin, doc = store.load()
                row = summary(entry,pin,doc)
                stamp = entry/"HEAD"
            meta = labels.get(entry.name,{})
            label = row["selection"].get("label","")
            name = meta.get("name") or label or doc["brief"][:80]
            if query and not any(query in text.casefold() for text in (name,label,entry.name)):
                continue
            row.update(name=name,archived=bool(meta.get("archived")))
            rows.append((stamp.stat().st_mtime_ns,entry.name,row))
        except (OSError,ValueError,TypeError,KeyError,AttributeError):
            skipped += 1
    return dict(ok=True,projects=[r for _,_,r in sorted(rows,reverse=True)[:50]],
                total=len(rows),unavailable=skipped,next="SELECT_PROJECT")


def candidate(store,task,configuration,runtime):
    """Create one revision-bound, checked CAD candidate in the local journal."""
    import panel_cad as component_cad
    import desktop_delivery as app
    doc = store.fetch(task["pin"])
    parent = directory(directory(ROOT,".concepts",True),"component-candidates",True)
    key = uuid.uuid4().hex
    stage = parent/(".pending-"+key)
    stage.mkdir()
    try:
        from geometry_contract import Placement
        ir = doc["product_ir"]
        require(task["recipe"]==ir["recipe"] and task["fabrication"]==ir["fabrication"]
                and "geometry" not in ir, "CAD request does not match the reviewed panel design")
        placement = Placement(doc)
        files = component_cad.process(ir["recipe"],str(stage),configuration,ir["fabrication"],placement)["files"]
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
        app.verified_report(doc,task["pin"],store.candidate(key,digest,app.CAD))
        return dict(component_id=key,component_sha256=digest)
    finally:
        if stage.exists():
            shutil.rmtree(stage)


def run(start,args,node):
    guided = args.pop("view","guided")
    require(guided in ("guided","full"),"INVALID_VIEW")
    if not start and args.get("project_id")=="recent":
        return recent(args)
    if (start and args.get("project_mode")=="open") or (not start and open_design.is_open(ROOT,args.get("project_id"))):
        args.pop("project_mode",None)
        return open_design.run(ROOT,start,args)
    require("project_mode" not in args and "design_result" not in args and "observation" not in args,"OPEN_PROJECT_REQUIRED")
    require(args.get("expected_revision",1)>0,"INVALID_REVISION")
    check = not start and args.get("project_id")=="environment"
    from session import Session
    from journal import Desktop
    import panel_cad as component_cad
    from model_calculations import probe

    configuration = dict(pythonPath=sys.executable,cadPythonPath=os.environ.get("I2P_CAD_PYTHON",""))
    env = dict(schema_version="i2p-project-environment/1.0",node=node,storage="local",cad="unchecked")
    reply = str(args.get("reply","")).strip().lower()
    if check and (query:=re.fullmatch(r"reference sources(?: ([0-9]{1,7}))?",reply)):
        from visual_review import sources
        require(set(args)=={"project_id","reply"},"Query registered sources separately")
        return sources(WORKSPACE,int(query[1] or 0))
    if not start and not check and reply=="resume":
        from visual_review import recovery
        require(set(args)=={"project_id","reply"},"Resume using project_id and reply resume only")
        store = Desktop(ROOT,args["project_id"])
        with store.locked():
            pin,doc = store.load()
            require(doc,"No saved revision")
            return recovery(store,WORKSPACE,pin,doc)
    if check and "source_sha256" in args:
        from visual_review import source_info
        if reply=="reference original" and set(args)=={"project_id","source_sha256","reply"}:
            info = source_info(WORKSPACE,args["source_sha256"],original=True)
            return dict(ok=True,source_sha256=args["source_sha256"],frame=info["frame"],images_png=info["panels"],
                        instruction="Confirm this clean image matches the attachment. Use original_px, never thumbnail pixels.")
        require(set(args)=={"project_id","source_sha256"},"Query reference dimensions separately")
        info = source_info(WORKSPACE,args["source_sha256"])
        return dict(ok=True,frame=info["frame"],source_sha256=args["source_sha256"],
                    instruction="Use original_px for every full-frame observation. If unavailable, inspect the native attachment. Never use shell tools.")
    if check:
        require(set(args)=={"project_id"},"CHECK_ENVIRONMENT_SEPARATELY")
        with tempfile.TemporaryFile(dir=ROOT) as f:
            f.write(b"ok")
            f.flush()
        env.update(ok=True, workspace_writable=True, engineering="local", calculation=probe())
        env["cad"] = component_cad.probe(configuration)
        return env
    if start:
        args.pop("host",None)
        if args.get("design_target"):
            from design_target import validate
            from visual_review import source_info, size_of
            target = validate(args["design_target"])
            size = size_of(target)
            if size and target.get("source_sha256"):
                frame = source_info(WORKSPACE,target["source_sha256"],size)["frame"]
                if frame.get("original_px") and frame["original_px"]!=size:
                    frame["status"]="FRAME_MISMATCH"
                if frame["status"] in ("FRAME_MISMATCH","INVALID_REFERENCE"):
                    return dict(ok=False,error=frame["status"],frame=frame,
                                instruction="No project saved. Reobserve the uncropped original at original_px before starting.")
    elif "source_sha256" in args:
        raise ValueError("Use project_id environment for source_sha256")
    elif "inspection" in args:
        require("expected_revision" in args,"REVISION_REQUIRED")
        if "csv" in args["inspection"].get("acquisition",{}):
            from inspection import prepare_csv
            args = prepare_csv(ROOT,args)
    runtime = json.loads(read(packaged_scripts()/"viewer.json",SPEC["resources"]["viewer.json"]))
    dispatch = Session(Desktop,ROOT,WORKSPACE,dict(format=CALCULATION_FORMAT, implementation_sha256=implementation_id()),
                       env,runtime,configuration,guided=="guided").dispatch
    import geometry_review as geometry
    action = geometry.ACTIONS.get(str(args.get("reply","")).strip().lower())
    if not start and str(args.get("reply","")).strip().lower() in ("reference original","reference visual","geometry visual"):
        from visual_review import view, observation_id
        require("recheck_notes" not in args or args.get("visual_check"),"Include the independent marks with recheck_notes")
        require("observation_id" not in args or args.get("visual_check"),"Use observation_id with visual_check")
        require(set(args)-{"visual_check","recheck_notes","observation_id"}=={"project_id","expected_revision","selection","reply"}
                and type(args["expected_revision"]) is int,"Use guide.resume, visual reply and optional visual_check only")
        store = Desktop(ROOT,args["project_id"])
        with store.locked():
            pin,doc = store.load()
            require(doc and doc.get("selection") and doc["selection"]==args["selection"]
                    and doc["revision"]==args["expected_revision"],"Refresh the selected revision")
            if args["reply"].strip().lower()=="reference original":
                from visual_review import source_info, size_of, compare
                target = doc.get("design_target")
                require(target and "visual_check" not in args,"Read an unmarked original before submitting observations")
                info = source_info(WORKSPACE,target.get("source_sha256"),size_of(target),True)
                return dict(ok=True,revision=doc["revision"],revision_sha256=pin,
                            guide=dict(resume={k:args[k] for k in ("project_id","selection","expected_revision")}),
                            observation_id=observation_id(pin,target.get("source_sha256"),info["frame"]),
                            frame=info["frame"],images_png=info["panels"],required=compare(target,None)[0]["required"],
                            instruction="Reobserve each required field from this clean original. Include observation_id with visual_check and specific recheck_notes. Do not reuse coordinates from a previous reply. Use original_px for new observations, never display_px. For FRAME_MISMATCH correct the uncropped frame via construction_edit {reframe:true,reason} first.")
            return view(store,WORKSPACE,pin,doc,args.get("visual_check"),args["reply"].strip().lower()=="geometry visual",args.get("recheck_notes"),args.get("observation_id"))
    require("visual_check" not in args and "recheck_notes" not in args and "observation_id" not in args,"Use visual_check only with reference visual or geometry visual")
    query = re.fullmatch(r"geometry (inspect|preflight)(?: ([A-Za-z][A-Za-z0-9_-]{0,31}))?",
                         str(args.get("reply","")).strip(),re.I)
    if query:
        require(not start and set(args)=={"project_id","expected_revision","selection","reply"} and
                type(args["expected_revision"]) is int,"Use guide.resume with only reply geometry inspect or geometry preflight")
        store = Desktop(ROOT,args["project_id"])
        with store.locked():
            pin,doc = store.load()
            require(doc and doc.get("selection") and args["selection"]==doc["selection"]
                    and doc["revision"]==args["expected_revision"],"Refresh the selected revision")
            return geometry.inspect_design(store,pin,doc,query[2],preflight=query[1].lower()=="preflight")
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
        primary = doc["product_ir"]["geometry"]
        # The panel calculation remains available as a submodel, never as the promoted product.
        panel_fields = ("known","assumptions","loads","load_scope","installation","materials","appearance","estimate",
                        "machining","motion","drawings","coverage","openings_mm","clear_height_mm","evaluated",
                        "quality","open_items","priority_actions","failed","arrangement","steps","assembly_steps",
                        "assembly_diagnostics","inventory","remnants","characteristics","inspection_plan","part_coverage")
        panel_fields += ("optimization","fittings","blockers","required","constraints","delivery","priority","criteria")
        result["panel_submodel"] = {k:result.pop(k) for k in panel_fields if k in result}
        result["counts"] = {k:len(primary[k]) for k in ("parts","connections","operations")}
        result["geometry_model"]["unit"] = primary["unit"]
        result["geometry_model"]["materials"] = sorted({p["material"] for p in primary["parts"].values()})
        result["geometry_model"]["acceptance_scope"] = "Solid inventory only. Do not substitute panel dimensions, stock, divider counts or review status."
        result["geometry_model"]["inventory"] = [
            dict(id=k,profile=p["profile"]["type"],stock_mm=p["size_mm"],material=p["material"],process=p["process"])
            for k,p in sorted(primary["parts"].items())]
        # Keep specialist panel evidence out of the primary handoff and its file links.
        for field in ("engineering_review","audit","decision","calculations"):
            if field in result:
                result["panel_submodel"][field] = result.pop(field)
        if guided=="guided":
            result.pop("panel_submodel")
        result["files"] = {k:v for k,v in result["files"].items() if k in ("project","folder")}
        result["review_scope"] = dict(primary="PRODUCT_IR_GEOMETRY",geometry_sha256=primary["sha256"],
                                      panel_submodel="PANEL_SUBMODEL_ONLY")
        if "guide" in result:
            result["guide"].pop("strategy",None)
            result["guide"].pop("optimization_step",None)
            result["guide"].pop("missing",None)
            result["guide"].pop("production_query",None)
            result["guide"].pop("decision_step",None)
        result["next"] = "SOLID_REVIEW_PENDING"
        result["questions"] = []
        result["engineering_status"] = "SOLID_REVIEW_PENDING"
        result["review_scope"].update(engineering_review="PRODUCT_IR_GEOMETRY",audit="PRODUCT_IR_GEOMETRY")
        if action:
            current = geometry.generate(store,doc,pin,action)
        else:
            try:
                report,assets = geometry.local_consent.geometry_report(store.folder,pin,doc)
                current = geometry.summary(report,{k:str(path) for k,(path,_) in assets.items()})
            except FileNotFoundError:
                pass
            except (ValueError,KeyError,TypeError,OSError):
                result["geometry_warning"] = "Review snapshot failed verification. Rebuild geometry review."
        if current:
            if not current.get("revision_changes") and doc.get("parent"):
                current["revision_changes"] = geometry.revision_changes(doc,store.fetch(doc["parent"]))
            result["geometry_review"] = current
            result["engineering_review"] = geometry.assessment(current)
            result["audit"] = result["engineering_review"]
            result["next"] = "REVISE" if current["findings"] or current["status"]!="REVIEW_REQUIRED" else "REVIEW"
            result["files"]["engineering_review"] = current["files"]["checks.json"]
            result["review_scope"].update(visual_acceptance=current["reference"]["visual_acceptance"],
                measured_functions=current["function_counts"],lineage=current.get("lineage"),
                trace_status=[c["status"] for c in (current.get("reference") or {}).get("checks",[])])
            result["counts"].update(solids=current["step_solids"],goals=len(current["goals"]),
                                    findings=len(current["findings"]))
            if action=="files":
                files = current["files"]
                result["files"].update(bom=files["bom.csv"],step=files["assembly.step"],
                                       model=files["model.glb"],drawings=files["views.svg"])
            result["files"].update(review=current["files"]["index.html"],
                                   geometry_review=current["files"]["index.html"])
            result["envelope_mm"] = dict(zip("xyz",current["envelope_mm"]))
            result["engineering_status"] = current["status"]
            joint = result.get("collaborative_review",{})
            from design_target import apply_solid_goals
            apply_solid_goals(joint,current["goals"],current["findings"])
            if current["findings"] or current["status"]!="REVIEW_REQUIRED":
                result["repair"] = dict(action="REVISE",issues=current["findings"],revision=doc["revision"],
                    instruction="Read geometry inspect or geometry inspect PART_ID with guide.resume. Repair failed contacts with repair_joint, cover gaps with extend_cover, datum conflicts with refit and optional linked replacements. Use replacements for unlocked shapes. Keep goals, locks and source. Review again, report remaining gaps. Never inspect installed code.")
        if result.get("guide"):
            result["guide"].update(actor="HOST",instruction=(
                result["repair"]["instruction"] if result.get("repair") else
                "Compare the original with the actual mesh. Trace alignment checks authored seams only. Check reference, previous goals and pending evidence. Report only solid materials and counts. A review copy requires workspace consent."
                if current else "Use guide.resume with reply geometry review to build CAD, views, BOM and checks."))
            from desktop_guide import solid_overview
            solid_overview(store,result,doc)
        if "collaborative_review" in result:
            joint = result["collaborative_review"]
            if "panel_submodel" in result:
                result["panel_submodel"]["collaboration"] = joint
            primary_review = {k:joint[k] for k in ("revision","revision_sha256","host","production_release",
                                                   "machine_execution") if k in joint}
            primary_review.update(scope="PRODUCT_IR_GEOMETRY",next_action=result["next"],
                agent_step=dict(action=result["next"],instruction=result.get("guide",{}).get("instruction") or
                                "Use geometry inspect on this revision and check the solid review."))
            target = joint.get("plugin",{}).get("target",{})
            primary_review["plugin"] = dict(target=dict(feature_links=target.get("feature_links",[])),
                                            detail="Use geometry inspect for part IDs and locks.")
            if current:
                primary_review["agent_step"].update(goal_checks=current["goals"],findings=current["findings"])
            result["collaborative_review"] = primary_review
        if guided=="guided" and not args.get("review_stage") and not args.get("host_review"):
            geometry.compact_guidance(result)
    elif action and result.get("ok"):
        raise ValueError("Promote the selected construction first")
    elif result.get("ok") and guided=="guided" and not args.get("review_stage") and not args.get("host_review"):
        geometry.guide_candidate(result)
        if start and args.get("design_target") and size and not target.get("source_sha256"):
            result["reference_binding"] = dict(status="UNBOUND_DRAFT",read=dict(project_id="environment",reply="reference sources"),
                instruction="Confirm a registered image and bind the full-frame draft with construction_edit {reframe:true,source_sha256,reason} before promotion.")
    task = result.pop("export_task",None)
    if task:
        store = Desktop(ROOT,result["project_id"])
        publish = dict(project_id=store.key,pin=task["pin"],job=task["job"])
        try:
            cad = candidate(store,task,configuration,runtime)
            result = dispatch("project_publish",dict(publish,**cad))
        except Exception as exc:
            reason = str(exc)[:400] if isinstance(exc,(CalculationError,ValueError)) else "Check the local CAD and drawing dependencies."
            result = dispatch("project_publish",dict(publish,error=reason))
            result.update(ok=False,error=reason,exported=False)
    return result


if __name__=="__main__":
    os.umask(0o077)
    try:
        result = run(**json.loads(sys.stdin.buffer.read()))
    except CalculationError as exc:
        cad = str(exc).startswith("CAD_")
        result = dict(ok=False, error=str(exc), next="CHECK_CAD" if cad else "CHECK_CALCULATION",
                      **({"cad": dict(available=False, details=exc.context)} if cad else
                         {"calculation": dict(status="PENDING", details=exc.context)}),
                      instruction=("Check the local CAD input, worker files and I2P_CAD_PYTHON." if cad else
                                   "Review the local calculation inputs and constraints before retrying."))
    except (ValueError,KeyError,TypeError,AttributeError,OSError,ImportError,IndexError) as exc:
        result = dict(ok=False,error=(str(exc) if isinstance(exc,ValueError) else type(exc).__name__) or "INVALID_LOCAL_RECORD")
    sys.stdout.buffer.write(json.dumps(result,ensure_ascii=False,allow_nan=False).encode())
