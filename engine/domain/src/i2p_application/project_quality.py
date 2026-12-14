"""Seal the drawing-based plan. Journal inspection evidence outside the immutable design."""
import csv
from io import StringIO
from i2p_domain import project_quality as quality
from i2p_domain.project_inspection import advance, COLUMNS, template
from i2p_domain.project_quality_page import page
from i2p_domain.quality_control import identifier, MAX_EVENTS
from i2p_domain.discovery import _fields
from i2p_math.contracts import require, integer
from .fitting_schedules import table
from .project_materials import safe
from .revisions import decode, sha

PATHS = dict(quality="quality.html",quality_plan="quality-plan.json",inspection_plan="inspection-plan.csv",
             measurements="measurements.csv")
FILES = set(PATHS.values())
RECORDS = dict(inspection_report="inspection.html",inspection_results="inspection-results.csv",
               findings="findings.csv",inspection_record="inspection-record.json")


def joined(values):
    return " ".join(map(str,values))


def package(doc,pin,assets,encode):
    ir = doc["product_ir"]
    plan = ir["quality"]
    require(plan==quality.plan_for(ir),"Quality plan replay mismatch")
    def load(key):
        return list(csv.DictReader(StringIO(assets[key].decode("utf-8-sig"))))
    ops = {r["operation"] for r in load("operations.csv") if r["revision_sha256"]==pin}
    datums = {r["feature"]:r["drawing_ref"] for r in load("datums.csv") if r["revision_sha256"]==pin}
    parts = {r["part"] for r in load("blanks.csv") if r["revision_sha256"]==pin}
    assembly = {int(r["step"]) for r in load("assembly-steps.csv") if r["revision_sha256"]==pin}
    rows = plan["characteristics"]
    require({r["feature"] for r in rows.values() if r["feature"]}|set(plan["excluded_threads"])==datums.keys(),
            "Quality feature inventory differs from drawings")
    data,form = [],[]
    for k,r in sorted(rows.items()):
        require(r["part"] in parts and r["operation"] in ops and set(r["assembly_steps"])<=assembly and
                (not r["feature"] or datums[r["feature"]]==r["sheet"]+"."+r["mark"]),"Stale quality reference")
        data.append([k,r["part"],r["sheet"],r["mark"],r["face"],r["operation"],r["nominal"],r["unit"],
                     *(r["limits"] or ["",""]),r["basis"],safe(r["source"]),joined(r["inputs"]),joined(r["joints"]),
                     joined(r["assembly_steps"]),pin])
        if not r["inputs"]:
            form.append([*template(r,pin),"",""])
    out = {"quality.html":page(doc),"measurements.csv":table(" ".join(COLUMNS),form),
           "inspection-plan.csv":table("id part sheet mark face operation nominal unit lower_mm upper_mm basis source "
                                      "derived_from joints assembly_steps revision_sha256",data)}
    out["quality-plan.json"] = encode(dict(plan=plan,revision_sha256=pin,project_id=doc["project_id"],revision=doc["revision"],
        inputs={k:sha(assets[k]) for k in ("drawing-index.json","datums.csv","operations.csv","blanks.csv","assembly-steps.csv")},
        files={k:sha(v) for k,v in out.items()}))
    return out


def report(doc,state,events,encode):
    pin = state["revision_sha256"]
    results = state["outcome"]["results"]
    rows = doc["product_ir"]["quality"]["characteristics"]
    data = []
    for k,x in sorted(results.items()):
        r = rows[k]
        sources = joined(state["sources"][a] for a in (r["inputs"] or [k]) if a in state["sources"])
        data.append([k,r["nominal"],*(r["limits"] or ["",""]),x.get("value"),x.get("error_mm"),
                     x.get("deviation_mm"),x.get("margin_mm"),x["status"],sources,state["specimen"],state["mode"],pin])
    issues = state["outcome"]["findings"]
    return {"inspection.html":page(doc,state,events),
            "inspection-results.csv":table("id nominal lower_mm upper_mm value error_mm deviation_mm margin_mm status "
                                           "acquisitions specimen mode revision_sha256",data),
            "findings.csv":table("id status operation sheet mark affected_parts joints assembly_steps recommendation revision_sha256",
                ([k,r["status"],r["operation"],r["sheet"],r["mark"],joined(r["affected_parts"]),joined(r["joints"]),
                  joined(r["assembly_steps"]),r["recommendation"],pin] for k,r in issues.items())),
            "inspection-record.json":encode(dict(schema_version="i2p-inspection/1.0",project_id=doc["project_id"],
                revision=doc["revision"],plan_sha256=doc["product_ir"]["quality"]["plan_sha256"],state=state,history=events))}


def load_case(store,index,case,encode):
    digest = index[case]["digest"]
    records = []
    latest = folder = None
    while digest:
        require(len(records)<MAX_EVENTS,"Inspection event limit")
        path,manifest,assets = store.quality_snapshot(digest)
        require(set(assets)==set(RECORDS.values())|{"event.json"},"Inspection files missing")
        if latest is None:
            latest,folder = assets["inspection-record.json"],path
        records.append(decode(assets["event.json"]))
        digest = manifest["parent"]
    records.reverse()
    state = None
    docs = {}
    for record in records:
        pin = record["pin"]
        if pin not in docs:
            docs[pin] = store.fetch(pin)
        doc = docs[pin]
        require(doc["state"]=="REVIEWED" and doc["revision"]==record["revision"] and
                record["event"]["case_id"]==case,"Inspection revision mismatch")
        state = advance(state,record["event"],doc["product_ir"]["quality"],pin)
    proof = decode(latest)
    require(proof["project_id"]==store.key and encode(proof["state"])==encode(state) and proof["history"]==records
            and index[case]==dict(brief(state,records[-1]["revision"]),digest=index[case]["digest"]),
            "Inspection replay mismatch")
    return state,records,folder


def brief(state,revision):
    fields = ("case_id","phase","specimen","mode","cycle","stage","event","revision_sha256")
    return dict({k:state[k] for k in fields},revision=revision,status=state["outcome"]["status"],
                counts=state["outcome"]["counts"],acquisitions=state["acquisitions"])


def process(store,pin,doc,request,encode,now):
    payload = request["inspection"]
    require(isinstance(payload,dict) and isinstance(payload.get("operation"),str),"Invalid inspection operation")
    case = identifier(payload.get("case_id"))
    index = store.quality_index()
    state,events,folder = load_case(store,index,case,encode) if case in index else (None,[],None)
    key = request.get("request_id")
    event = {k:v for k,v in payload.items() if k!="expected_event"}
    if event["operation"]=="get":
        _fields(payload,("case_id","operation"),(),"case query")
        require(state,"Unknown inspection case")
    else:
        require(doc["state"]=="REVIEWED" and "quality" in doc["product_ir"] and
                request.get("expected_revision")==doc["revision"],"Inspection requires the current reviewed revision")
        require(len(encode(event))<=1500000,"Inspection event too large")
        old = next((r for r in events if key and r["request_id"]==key),None)
        if old:
            require(old["pin"]==pin and encode(old["event"])==encode(event),"Inspection request id conflict")
        else:
            expected = integer(payload.get("expected_event",0),"expected inspection event",0,MAX_EVENTS)
            require(expected==len(events),"Stale inspection event. Read the case first.")
            plan = doc["product_ir"]["quality"]
            state = advance(state,event,plan,pin)
            for other,saved in index.items():
                if other==case:
                    continue
                require(not set(state["acquisitions"]).intersection(saved["acquisitions"]),"Acquisition already used")
                require((saved["specimen"],saved["stage"],saved["mode"],saved["revision_sha256"])!=
                        (state["specimen"],state["stage"],state["mode"],pin),"Continue the existing specimen case")
            record = dict(event=event,pin=pin,revision=doc["revision"],time=now(),request_id=key)
            events.append(record)
            assets = report(doc,state,events,encode)
            assets["event.json"] = encode(record)
            folder = store.save_quality(index,case,brief(state,doc["revision"]),assets,encode)
    outcome = state["outcome"]
    info = dict(brief(state,events[-1]["revision"]),current=state["revision_sha256"]==pin,
                affected_parts=outcome["affected_parts"],affected_steps=outcome["affected_steps"],
                review_items=state["review_items"],finding_count=len(outcome["findings"]),findings=list(outcome["findings"].values())[:12],
                production_release="NONE")
    return info,{k:str(folder/v) for k,v in RECORDS.items()}


def describe(result,store,ir,pin,action,selected):
    plan = ir.get("quality")
    if plan:
        result["quality"] = quality.summary(plan)
        if selected:
            result["inspection_items"] = [k for k,r in plan["characteristics"].items() if r["part"]==selected]
        if action in quality.QUERIES:
            result["characteristics"] = list(plan["characteristics"].values())[:24]
    index = store.quality_index()
    if index:
        if action in quality.QUERIES:
            for case in index:
                store.quality_snapshot(index[case]["digest"])
        result["quality_cases"] = [dict({k:v for k,v in row.items() if k not in ("digest","acquisitions")},
                                        current=row["revision_sha256"]==pin) for row in index.values()]
