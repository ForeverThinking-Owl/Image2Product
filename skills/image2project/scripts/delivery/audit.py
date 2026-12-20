"""Compare engineering records, delivered bytes and independent specimen history."""
from collections import Counter
from calculations import CalculationError
from library import decode, require, sha
from geometry_contract import Placement
from calculations import digest
from i2p_domain import project_audit as audit
from i2p_domain.project_engineering import build
from i2p_domain.project_audit_page import page
from . import project_documents, project_materials, project_instructions, project_quality
from .project_materials import safe
from .fitting_schedules import schedules, table
from .project_visual import surface_table
from .appearance_glb import motion_frames

PATHS = dict(audit_report="audit.html",audit_data="audit.json",risks="risks.csv",traceability="traceability.csv")
FILES = set(PATHS.values())
INVALID = (ValueError,TypeError,KeyError,OSError,IndexError,AttributeError)


CAD = {"request.json","geometry.json","assembly.step","model.glb","exploded.svg","report.json",
       "layers.csv","materials.csv","index.html"}
DELIVERY = CAD | {"model.html","receipt.json","project.json"}


def validate_cad(ir,report):
    plan = ir.get("fabrication")
    instances = list(ir["parts"])
    if plan:
        instances.extend(plan["bands"])
        instances.extend(h["id"] for h in plan["hardware"] if h["solid"])
    contacts = {tuple(sorted((c["from"],c["to"])))+(c["normal_axis"],) for c in report["contacts"]}
    expected = {tuple(c["parts"])+(c["axis"],) for c in ir["connections"].values()}
    require(report["ok"] is True and not report["unconfirmed_box_contacts"] and contacts==expected
            and report["step_solids"]==len(instances)
            and sorted(p["instance"] for p in report["members"])==sorted(instances), "CAD assembly mismatch")


def verified_report(doc, pin, assets):
    """Bind the actual worker inputs and assembly report to the same project revision."""
    ir = doc["product_ir"]
    request = decode(assets["request.json"])
    context = request["design_context"]
    require(context["plan_sha256"]==pin and context["target_id"]==doc["project_id"]
            and request["recipe"]==ir["recipe"], "CAD revision mismatch")
    require(request.get("fabrication")==ir.get("fabrication"), "Wrong fitting revision")
    report = decode(assets["report.json"])
    validate_cad(ir, report)
    require("geometry" not in ir, "Promoted geometry cannot use the panel export")
    if "geometry_contract" in doc:
        from panel_cad import assembly, payload, PRODUCTS
        from solid_cad import PANEL, EVIDENCE, check_step, evidence_for
        model,_ = assembly(ir["recipe"],ir["fabrication"],Placement(doc))
        require(digest(decode(assets["geometry.json"]))==digest(model), "CAD differs from reviewed placement")
        service = evidence_for(report)
        if "solid_evidence" in report:
            require(service["workers"]==dict(component=report["worker_sha256"],
                    structure=report["geometry_worker_sha256"],fitting=report["fitting_worker_sha256"]),
                    "CAD worker evidence mismatch")
        require(service["protocol"]==PANEL and service["evidence"]==EVIDENCE and service["input_sha256"]==digest(payload(model))
                and service["files"]=={k:sha(assets[k]) for k in PRODUCTS}, "Wrong CAD artifact set")
        check_step(report,service["measurements"],model["members"])
        for item,row in zip(model["members"],report["members"],strict=True):
            require(all(item[k]==row[k] for k in ("instance","material","layer")), "CAD material mismatch")
    return report


def baseline(history,ir):
    first = None
    for pin,doc in history:
        if not first and doc["product_ir"]!=ir:
            first = pin,doc
        if doc["state"]=="REVIEWED":
            first = pin,doc
            break
    if first:
        pin,doc = first
        return dict(revision_sha256=pin,revision=doc["revision"],state=doc["state"],
                    **audit.impact(doc["product_ir"],ir))


def replay(ir):
    from design_target import panel_inputs
    ir = panel_inputs(ir)
    try:
        rebuilt = build(ir["facts"])
    except ValueError as error:
        return [str(error)]
    return sorted(k for k in rebuilt.keys()|ir.keys() if rebuilt.get(k)!=ir.get(k))


def verify(doc,pin,assets):
    """Reconcile the CAD receipt and drawing worker records with regenerated schedules."""
    ir = doc["product_ir"]
    require(sha(assets["project.json"])==pin,"Different project.json")
    report = verified_report(doc, pin, assets)
    receipt = decode(assets["receipt.json"])
    require(set(receipt["files"])==CAD,"CAD receipt incomplete")
    for name,digest in receipt["files"].items():
        require(sha(assets["model.html" if name=="index.html" else name])==digest,"CAD receipt mismatch in "+name)
    project_documents.verify_stock(ir,decode(assets["geometry.json"]))
    index = decode(assets["drawing-index.json"])
    check = index["verification"]
    reg = ir["drawings"]
    require(index["revision_sha256"]==pin and index["project_id"]==doc["project_id"] and
            index["revision"]==doc["revision"] and index["process_sha256"]==ir["process_sha256"] and
            index["register"]==reg and index["pin_fit"]==ir["facts"].get("pin_fit",{}).get("value") and
            check["ok"] is True and check["pages"]==len(reg["sheets"]) and
            check["features"]==reg["feature_count"] and check["setups"]==len({s["setup"] for s in reg["sheets"] if "setup" in s}),
            "Drawing verification mismatch")
    require(set(index["files"])==project_documents.names(reg)-{"drawing-index.json"},"Drawing inventory mismatch")
    for name,digest in index["files"].items():
        require(sha(assets[name])==digest,"Drawing digest mismatch in "+name)
    visual = decode(assets["appearance.json"])
    proof = visual["verification"]
    require(visual["appearance"]==ir["appearance"] and proof["revision_sha256"]==pin and
            visual["motions"]==motion_frames(ir) and assets["surfaces.csv"]==surface_table(ir["appearance"]) and
            proof["appearance_glb_sha256"]==sha(assets["appearance.glb"]) and
            proof["model_sha256"]==sha(assets["model.glb"]),"Appearance mismatch")
    if "geometry_contract" in doc:
        from .project_visual import presentation
        from library import encode
        contract = doc["geometry_contract"]
        require(index.get("geometry_contract")==contract, "Drawing geometry mismatch")
        geometry = decode(assets["geometry.json"])
        compare(project_documents.prepare(doc,pin,geometry)[2],assets)
        compare(presentation(ir,geometry,assets["model.glb"],pin,encode,contract),assets)
    for files in (project_documents.links(ir,pin),schedules(ir["fabrication"],report)):
        compare(files,assets)
    return dict(**({"geometry_contract":doc["geometry_contract"]} if "geometry_contract" in doc else {}),
                step_solids=report["step_solids"],drawing_pages=check["pages"],setups=check["setups"],
                features=check["features"],files=len(assets))


def compare(expected,assets):
    for name,data in expected.items():
        require(assets.get(name)==data,"Revision replay mismatch in "+name)


def evidence(store,pin,encode):
    cases,damaged = [],[]
    try:
        index = store.quality_index()
    except INVALID:
        return [],["inspection index"]
    for key in sorted(index):
        try:
            state,_,_ = project_quality.load_case(store,index,key,encode)
            outcome = state["outcome"]
            cases.append(dict({k:v for k,v in index[key].items() if k!="acquisitions"},
                              current=state["revision_sha256"]==pin,affected_parts=outcome["affected_parts"],
                              affected_steps=outcome["affected_steps"]))
        except INVALID:
            damaged.append(key)
    return cases,damaged


def report(doc,pin,status,proof,errors,scope,cases=(),damaged=(),detail=None):
    ir = doc["product_ir"]
    trace = {} if ir["required"] else audit.trace(ir)
    errors = sorted(set(errors)|set(audit.conflicts(ir,trace)))
    result = audit.review(ir,status,errors,cases,damaged)
    return dict(result,schema_version="i2p-project-audit/1.0",revision_sha256=pin,project_id=doc["project_id"],
                revision=doc["revision"],scope=scope,delivery=status,verification=proof,detail=detail,
                impact=doc["audit"].get("impact"),cases=cases,damaged_cases=damaged,trace=trace,
                coverage={k:dict(Counter(r["status"] for r in ir.get(k,[]))) for k in ("loads","tolerances","criteria")},
                assumptions=sorted(k for k,f in ir["facts"].items() if f["basis"]!="HOST_REPORTED"),
                consistency="MISMATCH" if errors else "INCOMPLETE" if ir["required"] else "MATCH")


def render(data,encode):
    def csv(keys,rows):
        def cell(v):
            return safe(" ".join(map(str,v)) if isinstance(v,list) else v)
        return table(keys+" revision_sha256",([*(cell(r[k]) for k in keys.split()),data["revision_sha256"]] for r in rows))
    return {"audit.json":encode(data),"audit.html":page(data),
            "risks.csv":csv("level code stages targets owner action",data["risks"]),
            "traceability.csv":csv("part item material core_mm finished_mm sheets stock sheet joints fittings "
                                   "features operations assembly checks",data["trace"].values())}


def package(doc,pin,assets,encode):
    return snapshot(doc,pin,verify(doc,pin,assets),replay(doc["product_ir"]),encode)


def snapshot(doc,pin,proof,errors,encode):
    data = report(doc,pin,"SEALED",proof,errors,"DESIGN_SNAPSHOT")
    require(data["consistency"]=="MATCH","Project records disagree. Refresh the design before sealing.")
    return render(data,encode)


def inspect(store,pin,doc,result,delivery,names,encode,*,live=True):
    ir = doc["product_ir"]
    status = "FAILED" if result.get("last_error") else "PENDING"
    if result.get("last_error","").startswith("Delivery integrity check failed."):
        status = "INVALID"
    detail = result.get("last_error")
    proof = {}
    # A history read must not depend on a running service or initiate a new calculation.
    live = live or bool(delivery)
    try:
        errors = replay(ir) if live else []
    except CalculationError as exc:
        live,errors,detail = False,[],str(exc)
        if delivery:
            status = "UNVERIFIED"
    if delivery and live:
        try:
            assets = store.audit_assets(delivery,pin,names)
            for module in (project_materials,project_instructions,project_quality):
                compare(module.package(doc,pin,assets,encode),assets)
            proof = verify(doc,pin,assets)
            sealed = dict(proof,files=len(assets)-len(FILES))
            compare(snapshot(doc,pin,sealed,errors,encode),assets)
            status = "VERIFIED"
        except INVALID + (CalculationError,) as error:
            status,detail = "INVALID",str(error)
            result.update(next="RETRY",last_error=detail)
            result["files"] = {k:v for k,v in result["files"].items() if k in ("review","project")}
            result["state"] = doc["state"]
            if "drawings" in result:
                result["drawings"]["status"] = ir["drawings"]["status"]
            if "appearance" in result:
                result["appearance"]["mode"] = "ENVELOPE"
    cases,damaged = evidence(store,pin,encode)
    data = report(doc,pin,status,proof,errors,"LIVE_REVIEW",cases,damaged,detail)
    if not live:
        data["scope"] = "STORED_REVISION"
        if data["consistency"]=="MATCH":
            data["consistency"] = "NOT_RECALCULATED"
    if "geometry" in ir:
        data.update(scope="PANEL_SUBMODEL_ONLY",primary_geometry_sha256=ir["geometry"]["sha256"])
    folder = store.save_audit(render(data,encode))
    result["files"].update({k:str(folder/name) for k,name in PATHS.items()})
    result["audit"] = {k:v for k,v in data.items() if k!="trace"}
    result["quality_cases"] = cases
