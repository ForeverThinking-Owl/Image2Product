"""Desktop request lifecycle, review and project read models. Session owns the write lock."""
from dataclasses import dataclass

from panel_contract import require, integer
from core_checks import PanelCalculations
from i2p_domain.project_engineering import differences
from i2p_domain import engineering_review, experience_rules, panel_axes, project_coverage
from i2p_domain.project_page import drawing
from i2p_domain import project_stock, project_installation
from i2p_domain import project_audit as audit
from i2p_domain.project_quality import QUERIES as QUALITY
import remnants as project_remnants
from delivery import project_materials, project_instructions, project_quality
from delivery import audit as project_audit
from library import encode, history
from desktop_command import APPROVE, EXPORT, REPORT, REFRESH_RULES, RESUME
import desktop_guide as project_guide
from desktop_delivery import now, inventory, schedule, SCHEDULES
from brief import merge
from design_target import comparison
import construction
from design_target import panel_inputs

QUERIES = (REPORT | RESUME | project_guide.LINKS | set(audit.QUERIES) | set(QUALITY)
           | set(project_installation.QUERIES) | project_stock.QUERIES)


def history_entry(folder,pin,doc):
    row = dict(revision=doc["revision"],state=doc["state"],created=doc["created"],
               changed=doc["delta"]["parameters"])
    panel = str(folder/pin/"index.html")
    if not doc["product_ir"].get("geometry"):
        return dict(row,review=panel)
    from local_consent import geometry_report
    row["panel_review"] = panel
    try:
        _,assets = geometry_report(folder,pin,doc)
        row["review"] = str(assets["index.html"][0])
    except (ValueError,KeyError,TypeError,OSError):
        row["review"] = None
    return row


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
            failure = dict(error="Delivery integrity check failed. "+str(error)+". Retry CAD.")
    files = dict(review=str(folder/"index.html"),project=str(folder/"project.json"))
    if delivery:
        files["folder"] = str(delivery)
        files.update(report=str(delivery/"index.html"),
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
                  known={},
                  assumptions={k:f["value"] if k!="members" else len(f["value"]) for k,f in facts.items()},
                  changes={k:v for k,v in doc["delta"].items() if k!="design_sha256"},questions=[])
    if "payload_N" in facts or "load_N" in facts:
        result["load_scope"] = dict(targets=[row["target"] for row in ir.get("loads",[])],
                                    basis="EACH",includes_self_weight="load_N" in facts)
    if "selection" in doc:
        result["selection"] = doc["selection"]
    result["intent"] = doc["intent"]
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
            solids=sum(h["solid"] for h in plan["hardware"]),bands=sum(op["kind"]=="EDGE_BAND" for op in ir["operations"]),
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
                      "Provide the listed missing geometry and layout fields. Keep confirmed inputs unchanged.")])
    elif plan and plan.get("workshop_preview"):
        result.update(next="REVISE",notice="Workshop preview only. Review setup and fixture evidence. No export.")
    elif plan and not plan["exportable"]:
        result.update(next="CORRECT_FEATURES",notice="Resolve the feature conflicts before export.")
    elif not reviewed:
        result.update(next="REVIEW",questions=[dict(prompt="Review the assumptions and open items. Approval and export require separate workspace confirmations.")])
    elif delivery:
        result.update(next="OPEN_OR_EDIT")
    else:
        schedule(store,pin,ir,plan,result,failure,execute)
    if notice:
        result["notice"] = notice
    if action in ("history","历史"):
        result["history"] = [history_entry(store.folder,p,d) for p,d in history(store,pin,doc)]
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
    target = comparison(doc)
    if target["draft_only"] or target["blockers"]:
        result["questions"] = [q for q in result["questions"] if "fields" in q]
        result["authorization"] = "DRAFT_ONLY"
        if result.get("next") in ("REVIEW","EXPORT_OR_EDIT"):
            result["next"] = "REVISE"
    if "construction" in doc:
        result["construction"] = construction.stored_view(doc)
        if result["construction"] is None:
            result["construction_warning"] = "Reconnect Core to rebuild this archived route view."
        if result["next"]=="COMPLETE_BRIEF":
            result.update(next="REVISE",questions=[])
    if ir.get("geometry"):
        g = ir["geometry"]
        files["panel_review"] = files.pop("review")
        result["counts"].update(parts=len(g["parts"]),connections=len(g["connections"]),operations=len(g["operations"]))
        result["engineering_status"] = "GEOMETRY_REVIEW"
        result["envelope_mm"] = None
    result["audit"] = dict(doc["audit"],scope="PANEL_ONLY" if ir.get("geometry") else "DESIGN_ONLY")
    if delivery:
        files.update({k:str(delivery/v) for k,v in project_quality.PATHS.items()})
        files.update({k:str(delivery/v) for k,v in project_audit.PATHS.items()})
    if check and "export_task" not in result:
        project_audit.inspect(store,pin,doc,result,delivery,names,encode,live=action in audit.QUERIES)
        if guided:
            result["arrangement"] = drawing(ir)
            result["target_review"] = target
    return result


def present(store,result,action,guided):
    if "export_task" in result:
        return result
    report = result.pop("_design_report",None)
    response = project_guide.present(store,result,action) if guided else result
    if report:
        response["engineering_review"] = report if action in REPORT or not guided else engineering_review.summary(report)
    return response


@dataclass(frozen=True)
class Proposal:
    """No timestamp, pointer, page or side effects. The owner commits or rejects it."""
    design: dict
    claims: list
    report: dict
    rules: dict

    def record(self,created,image,environment):
        return dict(self.design,created=created,image=image,initial_environment=environment)


def plan_locked(repository,root,store,pin,old,cmd,show,guided,policy,*,trial=False,upgrade=False):
    """Validate a command against one locked desktop revision and stage its effects."""
    request,project_id,start = cmd.request,cmd.project_id,cmd.start
    action,text,command = cmd.action,cmd.text,cmd.digest
    selection,key = request.get("selection"),request.get("request_id")
    edits,observations = request.get("changes",{}),request.get("observations",{})
    if action in audit.QUERIES or action in project_guide.LINKS or action in REPORT | REFRESH_RULES:
        require(not edits and not observations,"Request the project audit separately from changes")
    require(store.key==project_id,"Wrong project transaction")
    if old and (selection or old.get("selection")):
        bound = old.get("selection")
        if selection:
            require(bound and all(bound[k]==selection[k] for k in ("source_id","target_id")),
                    "Product binding mismatch")
        if not selection:
            require(not edits and not observations and "inspection" not in request and
                    (action in QUERIES or
                     any(action in (k.lower(),"查看"+k.lower()) for k in old["product_ir"]["parts"])),
                    "Resume this product and forward its selection before changing it.")
    if "inspection" in request:
        require(old,"Inspection requires an existing project")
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
    if start and old and selection:
        require(not old.get("image"),"Source changed. Use a new source identifier.")
        return show(store,pin,old,notice="Existing product. Review before editing.")
    require(start==(old is None),"Project already exists or unavailable")
    if "expected_revision" in request:
        if integer(request["expected_revision"],"revision",1,10**9)!=old["revision"]:
            if guided:
                return dict(show(store,pin,old),ok=False,error="Stale revision. Resume and recheck the requested change.",next="REFRESH")
            raise ValueError("Stale revision. Resume first.")
    if old and not key and action not in EXPORT and old["command"]==command:
        return show(store,pin,old,notice="This change is already recorded. Use a new request id to repeat it.")
    previous = panel_inputs(old["product_ir"]) if old else {}
    review = not start and action in APPROVE
    if not start and (review or action in EXPORT or edits or observations) and "expected_revision" not in request:
        return dict(show(store,pin,old),ok=False,error="Use the displayed expected_revision for changes or approval.",next="REFRESH")
    if not start and (review or action in EXPORT):
        require(not edits and not observations,"Apply edits before approving or exporting")
        if not previous.get("fabrication",{}).get("exportable",True):
            return dict(show(store,pin,old),ok=False,error="Resolve feature conflicts before approval")
        if old["state"]=="REVIEWED" or not review or previous["required"]:
            notice = None if old["state"]=="REVIEWED" else "Complete and review this design before exporting."
            return show(store,pin,old,notice=notice,execute=action in EXPORT)
    construction_change = not start and bool({"construction","construction_edit"} & request.keys())
    if not start and not construction_change and not edits and not observations and (action in QUERIES or
            any(action in (k.lower(),"查看"+k.lower()) for k in previous["parts"])):
        return show(store,pin,old,action)
    if not start and "expected_revision" not in request:
        return dict(show(store,pin,old),ok=False,error="Resume before editing and send expected_revision.",next="REFRESH")
    refresh = not start and action in REFRESH_RULES
    if refresh:
        require("expected_revision" in request,"Rule refresh needs a desktop revision")
        require(not construction_change,"Refresh the calculation protocol separately from construction edits")
    rules = experience_rules.validate(policy())
    revision = old["revision"]+1 if old else 1
    experience = None
    if "reuse_project_id" in request:
        other = repository(root,request["reuse_project_id"])
        ref,prior = other.load()
        require(prior and prior["state"]=="REVIEWED", "Reuse needs a reviewed project")
        experience = dict(facts=prior["product_ir"]["facts"],identity=other.key+"/"+ref)
    # Reads, retries and stale requests have already returned.
    calculations = PanelCalculations()

    def evaluate(facts, look=None):
        return engineering_review.calculate(facts, rules, look, calculations=calculations)

    intent = {}
    if construction_change:
        require(not old.get("desktop_correction_scope"),"Construction changes exceed the recorded parameter scope")
        ir,report = evaluate(previous["facts"],previous.get("appearance"))
        require(ir==previous and report["report_sha256"]==old["review_sha256"],
                "Refresh engineering inputs before editing construction")
        checked = dict(status="PROPOSAL_ONLY")
    elif review or refresh:
        checked = old["intent"]
        ir,report = evaluate(previous["facts"],previous.get("appearance") if refresh and upgrade else None)
        saved = old["review_sha256"]
        if review and saved!=report["report_sha256"]:
            return dict(show(store,pin,old),ok=False,next="REFRESH",
                        error="Review inputs changed. Use refresh rules and review the new draft before approval.")
        # Identical panel numbers cannot migrate an archived calculation receipt.
        # An explicit refresh must bind the full design to a new draft.
        if refresh and not upgrade and saved==report["report_sha256"]:
            return show(store,pin,old,notice="The engineering review is already current.")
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
            if trial:
                from i2p_domain.design_optimization import mark_trial
                require(old and not text and not observations,"Use a separate trial edit")
                mark_trial(facts,edits)
            project_remnants.resolve(repository,root,project_id,facts)
            ir,report = evaluate(facts,previous.get("appearance"))
            checked = panel_axes.verify(previous,ir,intent)
        except ValueError as error:
            if not old:
                raise
            return dict(show(store,pin,old,notice=str(error)),ok=False,next="CORRECT_EDIT",
                        intent=dict(schema_version=panel_axes.SCHEMA,status="REJECTED",reason=str(error)))
        if old and ir==previous:
            return dict(show(store,pin,old,notice="No design change. Keep the current revision."),
                        intent=dict(checked,status="UNCHANGED"))
    state = "REVIEWED" if review else "NEEDS_INPUT" if ir["required"] else "DRAFT"
    doc = dict(schema_version="i2p-project/1.0",project_id=project_id,revision=revision,parent=pin,
               state=state,intent=checked,brief=text if start else old["brief"],turn=request,command=command,
               request_id=key,product_ir=ir,delta=differences(previous,ir),reviewed_revision=pin if review else None)
    if "text_fields" in intent:
        doc["text_fields"] = intent["text_fields"]
    if selection:
        doc["selection"] = selection if start else old["selection"]
    if not review and checked.get("scope")=="PART":
        targets = {key.split(".")[0] for key in checked["direct_mm"]}
        checked.update(linked_parts=sorted(set(doc["delta"]["parts"])-targets),
                       changed_outputs=doc["delta"]["affected"])
    doc["audit"] = dict(counts=report["risk_counts"],priority=report["risks"][:3],
                        impact=project_audit.baseline(history(store,pin,old),ir))
    claims = [r["claim"] for r in ir.get("materials",{}).get("stock",[]) if review and r["used"] and "claim" in r]
    if claims:
        project_remnants.check_sources(repository,root,ir)
    calculations.bind(doc, report)
    return Proposal(doc,claims,report,rules)
