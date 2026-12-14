"""Two public project actions. Keep local CAD publication conditional on the reviewed head."""
import json
from functools import partial
import re
import uuid
import time
from datetime import datetime, timezone
from i2p_domain.discovery import _fields
from i2p_domain.project_engineering import build, differences
from i2p_domain.project_intent import merge
from i2p_domain import project_request, project_coverage
from i2p_domain.project_page import page, drawing
from i2p_math.contracts import require, integer
from .revisions import decode, sha
from .fitting_schedules import schedules
from . import project_documents, project_remnants, project_materials, project_instructions
from i2p_domain import project_stock, project_installation
from . import project_quality, project_audit, project_guide
from i2p_domain import project_audit as audit
from i2p_domain.project_quality import QUERIES as QUALITY
from .project_delivery import CAD, DELIVERY, verified_report
from .project_visual import ARTIFACTS, presentation, studio_page

SCHEDULES = {"hardware.csv","placements.csv","features.csv"}

APPROVE = {"确认","确认方案","确认设计","approve","confirm","确认并导出","approve and export"}
EXPORT = {"导出","export","重试","retry","确认并导出","approve and export"}
RESUME = {"","恢复","继续","查看","状态","resume","status","history","历史","按你的建议继续"}
QUERIES = (RESUME | project_guide.LINKS | set(audit.QUERIES) | set(QUALITY)
           | set(project_installation.QUERIES) | project_stock.QUERIES)


def encode(value):
    return json.dumps(value,sort_keys=True,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode()


def now():
    return datetime.now(timezone.utc).isoformat()


def history(store, pin, doc):
    while doc:
        yield pin,doc
        if not doc["parent"]:
            require(doc["revision"]==1,"Missing project parent")
            break
        pin = doc["parent"]
        parent = store.fetch(pin)
        require(parent["revision"]+1==doc["revision"], "Broken revision chain")
        doc = parent


def inventory(doc):
    ir = doc["product_ir"]
    names = DELIVERY | SCHEDULES if "fabrication" in ir else DELIVERY
    if "appearance" in ir:
        names = names | ARTIFACTS
    if "drawings" in ir:
        names = names | project_documents.names(ir["drawings"])
    if "materials" in ir:
        names = names | project_materials.FILES
    if "installation" in ir:
        names = names | project_instructions.FILES
    if "quality" in ir:
        names = names | project_quality.FILES
    if "audit" in doc:
        names = names | project_audit.FILES
    return names


def output(store, pin, doc, action="", notice=None, execute=False, guided=False):
    ir = doc["product_ir"]
    reviewed = doc["state"]=="REVIEWED"
    folder = store.folder/pin
    delivery = None
    failure = None
    names = set()
    if reviewed:
        try:
            names = inventory(doc)
            delivery = store.delivery(pin,names)
            if not delivery:
                failure = store.record_failure(pin)
        except (ValueError,OSError,KeyError,TypeError) as error:
            failure = dict(error="Delivery integrity check failed. "+str(error)+". Retry local CAD.")
    files = dict(review=str(folder/"index.html"),project=str(folder/"project.json"))
    if delivery:
        files.update(package=str(delivery/"project.zip"),report=str(delivery/"index.html"),
                     model=str(delivery/"model.html"),step=str(delivery/"assembly.step"))
    plan = ir.get("fabrication")
    if delivery and plan:
        files.update({k[:-4]:str(delivery/k) for k in SCHEDULES})
    facts = ir["facts"]
    parts = ir["parts"]
    result = dict(ok=True,project_id=store.key,revision=doc["revision"],
                  state="EXPORTED" if delivery else doc["state"],engineering_status=ir["engineering_status"],
                  manufacturing_status="HOLD",production_release="NONE",machine_execution="DISABLED",
                  counts={k:len(ir.get(k,[])) for k in ("parts","connections","loads","tolerances","operations","criteria")},
                  envelope_mm=ir.get("envelope_mm"),clear_height_mm=ir.get("clear_height_mm"),
                  failed=ir.get("failed",0),open_items=ir["blockers"],files=files,
                  known={k:f["value"] for k,f in facts.items() if f["basis"]=="USER" and k not in (*project_stock.FIELDS,"installation","members","holes","slots","pin_fit","joint_rules","joint_service","movements")},
                  assumptions={k:f["value"] if k!="members" else len(f["value"]) for k,f in facts.items() if f["basis"]!="USER"},
                  changes={k:v for k,v in doc["delta"].items() if k!="design_sha256"},questions=[])
    result["intent"] = doc.get("intent",dict(status="UNASSESSED"))
    if "openings_mm" in ir:
        result["openings_mm"] = ir["openings_mm"]
    if "materials" in ir:
        materials = ir["materials"]
        result["materials"] = project_stock.summary(materials)
        if delivery:
            files.update({k:str(delivery/v) for k,v in project_materials.PATHS.items()})
        if action in project_stock.QUERIES:
            result["inventory"] = materials["stock"]
            result["remnants"] = materials["remnants"]
            result["estimate"] = materials["cost"]
    installation = ir.get("installation")
    if installation:
        result["installation"] = project_installation.summary(installation)
        if action in project_installation.QUERIES:
            result["assembly_steps"] = [{k:v for k,v in row.items() if k not in ("paths","checks","operations")}
                                        for row in installation["steps"]]
            result["assembly_diagnostics"] = installation["diagnostics"]
        if delivery:
            files.update({k:str(delivery/v) for k,v in project_instructions.PATHS.items()})
    register = ir.get("drawings")
    if register:
        sheets = register["sheets"]
        result["drawings"] = dict(status="EXPORTED" if delivery else register["status"],pages=len(sheets),
            setups=len({s["setup"] for s in sheets if "setup" in s}),features=register.get("feature_count",0))
        if delivery:
            for key,name in (("drawings","drawings.html"),("pdf","drawings.pdf"),("drawing_index","drawing-index.json"),
                             ("bom","bom.csv"),("datums","datums.csv"),("operations","operations.csv")):
                files[key] = str(delivery/name)
    if "appearance" in ir:
        result["appearance"] = dict(surfaces=len(ir["appearance"]["faces"]),scope="ILLUSTRATIVE",
                                    mode="FEATURED" if delivery else "ENVELOPE")
        if delivery:
            files.update(geometry_viewer=files["model"],model=files["report"],
                         appearance=str(delivery/"appearance.glb"),surfaces=str(delivery/"surfaces.csv"),
                         appearance_report=str(delivery/"appearance.json"))
    if plan:
        result["fittings"] = {r["sku"]:r["quantity"] for r in plan["bom"]}
        result["machining"] = dict(features=len(plan["features"]),placements=len(plan["hardware"]),
            solids=sum(h["solid"] for h in plan["hardware"]),bands=len(plan["bands"]),
            unresolved=[k for k,j in ir["connections"].items() if j["status"]=="UNRESOLVED"],
            motion=plan["motion_checks"],exportable=plan["exportable"])
        result["changes"]["fabrication"] = {k:{metric:len(ids) for metric,ids in v.items()}
                                               for k,v in doc["delta"]["fabrication"].items()}
    result["evaluated"] = {k:sum(row["status"]!="INCOMPLETE" for row in ir.get(k,[]))
                           for k in ("loads","tolerances","criteria")}
    if ir.get("actions"):
        result["priority_actions"] = ir["actions"][:3]
    if doc["image"]:
        result["image"] = dict(doc["image"],interpretation="HOST_OBSERVATIONS_ONLY")
    if ir["required"]:
        result.update(next="COMPLETE_BRIEF",questions=[dict(fields=ir["required"],prompt=
                      "Provide only the missing overall dimensions or support arrangement. A span layout or single sheet can be proposed.")])
    elif plan and not plan["exportable"]:
        result.update(next="CORRECT_FEATURES",notice="Resolve the feature conflicts before export.")
    elif not reviewed:
        result.update(next="REVIEW",questions=[dict(prompt="Review dimensions, assumptions and open items together. Approve, approve and export local CAD, or edit.")])
    elif delivery:
        result.update(next="OPEN_OR_EDIT")
    else:
        result.update(next="RETRY" if failure else "EXPORT_OR_EDIT")
        if failure:
            result.update(last_error=failure["error"])
        lease = store.lease(pin)
        if lease.get("expires",0)>time.time():
            result.update(next="RESUME",state="EXPORTING",retry_after=lease["expires"])
        elif execute:
            job = uuid.uuid4().hex
            store.lease(pin,encode(dict(job=job,expires=time.time()+480)))
            result.update(export_task=dict(pin=pin,recipe=ir["recipe"],fabrication=plan,job=job))
    if notice:
        result["notice"] = notice
    if action in ("history","历史"):
        result["history"] = [dict(revision=d["revision"],state=d["state"],created=d["created"],
                                  changed=d["delta"]["parameters"],review=str(store.folder/p/"index.html"))
                             for p,d in history(store,pin,doc)]
    selected = next((k for k in parts if action==k.lower() or action=="查看"+k.lower()),None)
    coverage = project_coverage.coverage(ir)
    if coverage:
        result["coverage"] = project_coverage.summary(coverage)
        if action in audit.QUERIES:
            result["part_coverage"] = coverage
        if selected:
            result["part_coverage"] = {selected:coverage[selected]}
    if selected:
        if installation:
            result["installation_step"] = next((s for s in installation["steps"] if s["part"]==selected),None)
        if "materials" in ir:
            result["blank_placement"] = ir["materials"]["placements"].get(selected)
        if delivery and register:
            result["part_drawings"] = [dict(sheet=s["id"],face=s["face"],svg=str(delivery/(s["id"]+".svg")),
                                            dxf=str(delivery/(s["setup"]+".dxf")))
                                       for s in register["sheets"] if s.get("part")==selected]
        if plan:
            result.update(features=[f for f in plan["features"] if f["part_id"]==selected],
                          placements=[h for h in plan["hardware"] if selected in h["parts"]])
        result.update(part=parts[selected],related=[c for c in ir["connections"].values() if selected in c["parts"]])
    check = guided or action in audit.QUERIES
    try:
        project_quality.describe(result,store,ir,pin,action,selected)
    except project_audit.INVALID:
        if not check:
            raise
    if delivery and "quality" in ir:
        files.update({k:str(delivery/v) for k,v in project_quality.PATHS.items()})
    if "audit" in doc:
        result["audit"] = dict(doc["audit"],scope="DESIGN_ONLY")
        if delivery:
            files.update({k:str(delivery/v) for k,v in project_audit.PATHS.items()})
    if check and "export_task" not in result:
        project_audit.inspect(store,pin,doc,result,delivery,names,encode)
        if guided:
            result["arrangement"] = drawing(ir)
    return result


def publish(store, pin, doc, task, runtime, configuration, show):
    require(pin==task["pin"] and doc["state"]=="REVIEWED", "Design changed. Discard stale export and resume.")
    require(store.lease(pin).get("job")==task.get("job") and task.get("job"), "Superseded export")
    if "error" in task:
        store.lease(pin,encode({}))
        store.record_failure(pin,encode(dict(error=task["error"][:800],created=now())))
        return show(store,pin,doc)
    assets = store.candidate(task["component_id"],task["component_sha256"],CAD)
    require(store.key==doc["project_id"], "Wrong project")
    report = verified_report(doc, pin, assets)
    ir = doc["product_ir"]
    plan = ir.get("fabrication")
    if plan:
        assets.update(schedules(plan,report))
    assets["model.html"] = assets.pop("index.html")
    geometry = decode(assets["geometry.json"])
    if "appearance" in ir:
        assets.update(presentation(ir,geometry,assets["model.glb"],pin,encode))
    if "drawings" in ir:
        assets.update(project_documents.documents(doc,pin,geometry,configuration))
    if "materials" in ir:
        assets.update(project_materials.package(doc,pin,assets,encode))
    if "installation" in ir:
        assets.update(project_instructions.package(doc,pin,assets,encode))
    if "quality" in ir:
        assets.update(project_quality.package(doc,pin,assets,encode))
    assets["index.html"] = studio_page(doc,runtime,page,geometry,assets.get("appearance.glb"))
    assets["project.json"] = encode(doc)
    require(sha(assets["project.json"])==pin,"Revision serialization changed")
    if "audit" in doc:
        assets.update(project_audit.package(doc,pin,assets,encode))
    require(set(assets)==inventory(doc),"Incomplete project delivery")
    assets["manifest.json"] = encode(dict(schema_version="i2p-project-delivery/1.0",revision_sha256=pin,
            created=now(),files={k:sha(v) for k,v in assets.items()},production_release="NONE"))
    store.publish(pin,assets)
    store.lease(pin,encode({}))
    return show(store,pin,doc)


def dispatch(repository, operation, root, request, image=None, environment=None, runtime=None, configuration=None,
             guided=False,guarded=False):
    require(type(guided) is bool and type(guarded) is bool,"Invalid project view")
    if operation=="project_continue" and request.get("project_id")=="recent":
        _fields(request,("project_id",),(),"project listing")
        return dict(ok=True,projects=repository.recent(root),next="SELECT_PROJECT")
    result = run_project(repository,operation,root,request,image,environment,runtime,configuration,guided,guided or guarded)
    if not guided or "export_task" in result:
        return result
    action = request.get("reply","").strip().lower().rstrip("。.!！")
    return project_guide.present(repository(root,result["project_id"]),result,action)


def run_project(repository,operation,root,request,image,environment,runtime,configuration,guided,guarded):
    show = partial(output,guided=guided)
    if operation=="project_publish":
        store = repository(root,request["project_id"])
        with store.locked():
            return publish(store,*store.load(),request,runtime,configuration or {},show)
    start = operation=="project_start"
    _fields(request, ("brief",) if start else ("project_id",),
            ("request_id","changes","observations")+(("reuse_project_id",) if start else ("reply","expected_revision","inspection")),
            "project request")
    text = request["brief"] if start else request.get("reply","")
    require(isinstance(text,str) and len(text)<=4000 and (not start or text.strip() or image), "Enter a short brief or image")
    if not start and text.startswith("I2P_EDIT "):
        patch = decode(text[9:].encode())
        _fields(patch,("project_id","expected_revision","changes"),(),"review edit")
        changes = patch["changes"]
        _fields(changes,(),("finishes","width_mm","height_mm","depth_mm"),"review values")
        require(patch["project_id"]==request["project_id"] and changes and
                "changes" not in request and "observations" not in request and
                request.get("expected_revision",patch["expected_revision"])==patch["expected_revision"],
                "Conflicting project or review edit")
        request = dict(request,**patch)
        text = ""
    key = request.get("request_id")
    if "request_id" in request:
        require(isinstance(key,str) and re.fullmatch("[A-Za-z0-9_.-]{1,96}",key),"Invalid request id")
    project_id = (sha(("i2p-project:"+key).encode())[:32] if key else uuid.uuid4().hex) if start else request["project_id"]
    store = repository(root,project_id,start)
    command = sha(encode([request,image and image["sha256"]]))
    action = "" if start else text.strip().lower().rstrip("。.!！")
    edits = request.get("changes",{})
    observations = request.get("observations",{})
    if action in audit.QUERIES or action in project_guide.LINKS:
        require(not edits and not observations,"Request the project audit separately from changes")
    with store.locked():
        pin,old = store.load()
        if "inspection" in request:
            require(old and not {"reply","changes","observations"}.intersection(request),
                    "Submit inspection evidence separately from edits or approval")
            if "expected_revision" in request and integer(request["expected_revision"],"revision",1,10**9)!=old["revision"]:
                if guided:
                    return dict(show(store,pin,old),ok=False,error="Stale inspection revision. Resume first.",next="REFRESH")
                raise ValueError("Stale inspection revision")
            inspection,files = project_quality.process(store,pin,old,request,encode,now)
            result = show(store,pin,old)
            result["inspection"] = inspection
            result["files"].update(files)
            return result
        if old and key:
            for prev,d in history(store,pin,old):
                if d["request_id"]==key:
                    require(command==d["command"],"Request id already used with different inputs")
                    return show(store,pin,old,notice="Already recorded at revision "+str(d["revision"]),
                                  execute=prev==pin and action in EXPORT)
        require(start==(old is None),"Project already exists or unavailable")
        if "expected_revision" in request:
            if integer(request["expected_revision"],"revision",1,10**9)!=old["revision"]:
                if guided:
                    return dict(show(store,pin,old),ok=False,error="Stale revision. Resume and recheck the requested change.",next="REFRESH")
                raise ValueError("Stale revision. Resume first.")
        if old and not key and action not in EXPORT and old["command"]==command:
            return show(store,pin,old,notice="This change is already recorded. Use a new request id to repeat it.")
        previous = old["product_ir"] if old else {}
        review = not start and action in APPROVE
        if guarded and not start and (review or action in EXPORT or edits or observations) and "expected_revision" not in request:
            return dict(show(store,pin,old),ok=False,error="Use the displayed expected_revision for changes or approval.",next="REFRESH")
        if not start and (review or action in EXPORT):
            require(not edits and not observations,"Apply edits before approving or exporting")
            if not previous.get("fabrication",{}).get("exportable",True):
                return dict(show(store,pin,old),ok=False,error="Resolve feature conflicts before approval")
            if old["state"]=="REVIEWED" or not review or previous["required"]:
                notice = None if old["state"]=="REVIEWED" else "Complete and review this design before exporting."
                return show(store,pin,old,notice=notice,execute=action in EXPORT)
        if not start and not edits and not observations and (action in QUERIES or
                any(action in (k.lower(),"查看"+k.lower()) for k in previous["parts"])):
            return show(store,pin,old,action)
        if guarded and not start and "expected_revision" not in request:
            return dict(show(store,pin,old),ok=False,error="Resume before editing and send expected_revision.",next="REFRESH")
        revision = old["revision"]+1 if old else 1
        experience = None
        if "reuse_project_id" in request:
            other = repository(root,request["reuse_project_id"])
            ref,prior = other.load()
            require(prior and prior["state"]=="REVIEWED", "Reuse needs a reviewed project")
            experience = dict(facts=prior["product_ir"]["facts"],identity=other.key+"/"+ref)
        intent = {}
        if review:
            checked = old.get("intent",dict(status="UNASSESSED"))
            ir = build(previous["facts"])
            if ir!=previous:
                checked = dict(status="UNASSESSED")
                review = False
        else:
            try:
                facts = merge(previous.get("facts",{}),text,edits,observations,revision,experience,
                              parts=previous.get("parts",{}),intent=intent)
                if "part_sizes" in intent["requested"] and "expected_revision" not in request:
                    return dict(show(store,pin,old),ok=False,next="REFRESH",
                                error="Resume before changing part sizes. Supply expected_revision.")
                project_remnants.resolve(repository,root,project_id,facts)
                ir = build(facts,previous.get("appearance"))
                checked = project_request.verify(previous,ir,intent)
            except ValueError as error:
                if not old:
                    raise
                return dict(show(store,pin,old,notice=str(error)),ok=False,next="CORRECT_EDIT",
                            intent=dict(schema_version=project_request.SCHEMA,status="REJECTED",reason=str(error)))
            if old and ir==previous:
                return dict(show(store,pin,old,notice="No design change. Keep the current revision."),
                            intent=dict(checked,status="UNCHANGED"))
        state = "REVIEWED" if review else "NEEDS_INPUT" if ir["required"] else "DRAFT"
        doc = dict(schema_version="i2p-project/1.0",project_id=project_id,revision=revision,parent=pin,
                   state=state,intent=checked,brief=text if start else old["brief"],turn=request,created=now(),command=command,
                   request_id=key,product_ir=ir,delta=differences(previous,ir),reviewed_revision=pin if review else None,
                   image=store.archive(image) if start else old["image"],
                   initial_environment=project_guide.public_environment(environment) if start else old["initial_environment"])
        if not review and checked.get("scope")=="PART":
            targets = {key.split(".")[0] for key in checked["direct_mm"]}
            checked.update(linked_parts=sorted(set(doc["delta"]["parts"])-targets),
                           changed_outputs=doc["delta"]["affected"])
        assessment = audit.review(ir,"PENDING",audit.conflicts(ir,audit.trace(ir)))
        doc["audit"] = dict(counts=assessment["counts"],priority=assessment["risks"][:3],
                            impact=project_audit.baseline(history(store,pin,old),ir))
        html = studio_page(doc,runtime,page)
        doc["page_sha256"] = sha(html)
        claims = [r["claim"] for r in ir.get("materials",{}).get("stock",[]) if review and r["used"] and "claim" in r]
        if claims:
            project_remnants.check_sources(repository,root,ir)
        pin = store.commit(encode(doc),html,claims)
        result = show(store,pin,doc,execute=action in EXPORT)
        if not review and action in APPROVE:
            result["notice"] = "Engineering inputs changed. Review the refreshed design."
        if start:
            result["environment"] = environment
        return result
