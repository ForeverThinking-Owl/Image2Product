"""Immutable specimen history. Inspection records never alter design facts or approvals."""
import csv
from io import StringIO
from .discovery import _fields
from .design import fingerprint
from .project_quality import evaluate, reading, decimal
from .quality_control import validate_action, identifier, text, MAX_EVENTS
from i2p_math.contracts import require

COLUMNS = "revision_sha256 id sheet mark face nominal unit value error_mm".split()


def template(row,pin):
    return [pin,row["id"],row["sheet"],row["mark"] or "",row["face"] or "",str(row["nominal"]),row["unit"]]


def csv_values(content,rows,pin):
    require(isinstance(content,str) and len(content)<=1024*1024,"Expected measurement CSV text")
    values,seen = {},set()
    try:
        reader = csv.reader(StringIO(content.removeprefix("\ufeff")),strict=True)
        require(next(reader,None)==COLUMNS,"Use the exported measurement template")
        for line in reader:
            require(len(line)==len(COLUMNS),"Invalid measurement row")
            key = line[1]
            require(key in rows and key not in seen and not rows[key]["inputs"],"Unknown or duplicate characteristic")
            seen.add(key)
            row = rows[key]
            require(line[:-2]==template(row,pin),"Changed template or stale drawing reference")
            value,error = line[-2:]
            if not value:
                require(not error,"Missing value")
                continue
            if row["unit"]=="flag":
                require(not error and value.lower() in ("true","false"),"Use true or false for breakthrough")
                values[key] = value.lower()=="true"
            else:
                values[key] = dict(value=value,error_mm=error) if error else value
    except csv.Error as e:
        raise ValueError("Invalid measurement CSV") from e
    return values


def acquisition(data,plan,pin):
    _fields(data,("id","operator","instrument","source","error_source","error_mm"),("readings","csv"),"acquisition")
    identifier(data["id"])
    for k in ("operator","instrument","source","error_source"):
        text(data[k],240)
    require(decimal(data["error_mm"])>=0,"Negative error bound")
    require(("csv" in data)!=("readings" in data),"Provide either readings or CSV")
    rows = plan["characteristics"]
    raw = csv_values(data["csv"],rows,pin) if "csv" in data else data["readings"]
    require(isinstance(raw,dict) and 0<len(raw)<=len(rows),"Provide at least one measured characteristic")
    require(all(k in rows and not rows[k]["inputs"] for k in raw),"Unknown or calculated characteristic")
    return {k:reading(rows[k],v,data["error_mm"]) for k,v in raw.items()}


def findings(plan,outcome):
    ids = list(outcome["findings"])
    ids.extend("design/"+j for j in plan["design_fit_failures"])
    ids.extend("limit/"+k for k in plan["missing_limits"])
    return sorted(ids)


def advance(prior,event,plan,pin):
    """Replay one event. A new design is eligible only at a reviewed redesign execution."""
    op = event["operation"]
    _fields(event,("case_id","operation"),{"measure":("specimen","mode","stage","acquisition"),
            "append":("acquisition",),"review":("action",),"execute":("execution",),
            "reinspect":("acquisition","after_execution")}.get(op,()),"inspection event")
    require(op in ("measure","append","review","execute","reinspect"),"Unknown inspection operation")
    require(plan["characteristics"],"Resolve drawing blockers before inspecting")
    if not prior:
        require(op=="measure","Begin with a measurement")
        require(event.get("mode") in ("REPORTED","SIMULATED"),"Identify reported or simulated evidence")
        require(event.get("stage") in ("FIRST_ARTICLE","IN_PROCESS","FINAL"),"Identify the inspection stage")
        state = dict(case_id=identifier(event["case_id"]),specimen=identifier(event.get("specimen")),
                     mode=event["mode"],stage=event["stage"],observed={},sources={},acquisitions=[],cycle=1,
                     samples=[],plan_sha256=plan["plan_sha256"],revision_sha256=pin,phase="NEW",event=0,production_release="NONE")
    else:
        state = dict(prior)
        require(op!="measure" and state["case_id"]==event["case_id"],"Case already exists or mismatched")
        require(state["phase"] not in ("ACCEPTED_DIMENSIONS","CLOSED_DIMENSIONS"),"Completed case is immutable")
        redesign = op=="execute" and state.get("action",{}).get("kind")=="DESIGN_CHANGE"
        require((pin!=state["revision_sha256"])==redesign,"Stale evidence or missing reviewed design change")
    state["event"] += 1
    require(state["event"]<=MAX_EVENTS,"Inspection history limit")
    if op=="review":
        require(state["phase"] in ("OPEN","ACTION_REVIEWED"),"No open findings")
        action = event.get("action")
        require(isinstance(action,dict),"Supply the reviewed action")
        ids = findings(plan,state["outcome"])
        action = dict(dict(finding_ids=ids,cause_category="UNKNOWN",cause_status="UNDETERMINED",
                           cause_detail="Investigation pending",cause_source_locator=None),**action)
        require(isinstance(action["finding_ids"],list) and all(isinstance(x,str) for x in action["finding_ids"]),
                "Invalid reviewed finding references")
        validate_action(action,ids)
        if plan["design_fit_failures"] or plan["missing_limits"]:
            require(action["kind"]=="DESIGN_CHANGE","Resolve design limits in a new reviewed revision")
        state.update(action=action,phase="ACTION_REVIEWED")
    elif op=="execute":
        require(state["phase"]=="ACTION_REVIEWED","Review the corrective action first")
        ex = event.get("execution")
        _fields(ex,("actor","source","detail","completed"),(),"execution")
        for key in ("actor","source","detail"):
            text(ex[key])
        require(type(ex["completed"]) is bool,"Specify completion")
        if ex["completed"]:
            if redesign:
                require(plan["plan_sha256"]!=state["plan_sha256"],"The inspection plan did not change")
                require(not plan["missing_limits"] and not plan["design_fit_failures"],"New design criteria unresolved")
            state.update(phase="AWAITING_REINSPECTION",execution_event=state["event"],revision_sha256=pin)
            if redesign:
                state.update(plan_sha256=plan["plan_sha256"],observed={},sources={},outcome=evaluate(plan,{}))
    else:
        if op=="append":
            require(state["phase"] in ("COLLECTING","OPEN"),"Cannot append at this stage")
        if op=="reinspect":
            require(state["phase"]=="AWAITING_REINSPECTION" and event.get("after_execution") is True,
                    "New evidence must follow a completed action")
        data = event.get("acquisition")
        actual = acquisition(data,plan,pin)
        require(data["id"] not in state["acquisitions"],"Repeated acquisition")
        if op=="reinspect":
            if state["action"]["kind"]=="DESIGN_CHANGE":
                require(all(r["inputs"] or k in actual for k,r in plan["characteristics"].items()),
                        "Provide a full new set after a design change")
            require(state["observed"].keys()<=actual.keys(),"Reinspect every previously measured item")
            require(fingerprint(actual) not in state["samples"],"Replayed readings")
            state.update(observed={},sources={},cycle=state["cycle"]+1)
            state.pop("action")
        require(not state["observed"].keys() & actual.keys(),"Do not replace existing measurements")
        observed = {**state["observed"],**actual}
        outcome = evaluate(plan,observed)
        if findings(plan,outcome):
            phase = "OPEN"
        elif outcome["status"]!="PASS":
            phase = "COLLECTING"
        else:
            phase = "ACCEPTED_DIMENSIONS" if state["cycle"]==1 else "CLOSED_DIMENSIONS"
        state.update(observed=observed,outcome=outcome,phase=phase,
                     sources={**state["sources"],**dict.fromkeys(actual,data["id"])},
                     acquisitions=state["acquisitions"]+[data["id"]],samples=state["samples"]+[fingerprint(observed)])
    state["review_items"] = findings(plan,state["outcome"])
    return state
