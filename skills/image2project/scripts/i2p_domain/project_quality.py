"""Derive inspection characteristics from the drawing register and evaluate guarded readings."""
from collections import Counter
from decimal import Decimal, localcontext
from .design import fingerprint
from .contracts import _name
from panel_contract import fields as _fields, finite, require
from panel_contract import millimetres as mm
from workspace_input import ProjectQuality as words


def number(value):
    text = format(value,"f") if value else "0"
    return text.rstrip("0").rstrip(".") if "." in text else text


QUERIES = ("quality","inspection","first article",words.QUALITY,words.CONTROL,words.CHECK,words.FIRST,words.FIRST_ARTICLE,words.REJECT)
EXTRA = ("slot_pm_mm","radius_pm_mm","head_pm_mm","band_pm_mm","finished_pm_mm")


def limits(value):
    _fields(value,("source",),EXTRA,"supplementary inspection limits")
    _name(value["source"],"inspection limit source",240)
    require(len(value)>1,"Supply at least one inspection tolerance")
    for k in EXTRA:
        if k in value:
            finite(value[k],k,0,100)
    return value


def decimal(value):
    if type(value) in (float,int):
        finite(value,"millimetres",-1e9,1e9)
        value = format(Decimal(str(value)),"f")
    return mm(value)


def plan_for(ir):
    reg = ir["drawings"]
    rows = {}
    excluded = []
    steps = ir["installation"]["steps"]
    fittings = {h["id"]:h for h in ir["fabrication"]["hardware"]}
    rules = ir["facts"].get("inspection_limits",{}).get("value",{})
    fit = ir["facts"].get("pin_fit",{}).get("value",{})
    drawing = reg["tolerances"]
    def put(base,key,value,rule=None,*,interval=None,inputs=None):
        check = base["prefix"]+"/"+key
        require(check not in rows,"Duplicate characteristic")
        row = {k:v for k,v in base.items() if k!="prefix"}
        row.update(id=check,metric=key,inputs=inputs or [],basis=rule)
        if rule=="through":
            row.update(nominal=True,unit="flag",limits=None,source="Drawing through callout")
        else:
            nominal = decimal(value)
            source = fit if rule in ("hole_pm_mm","pin_pm_mm","clearance_mm") else rules if rule in EXTRA else drawing
            if interval is not None:
                interval = [decimal(v) for v in interval]
            elif rule in source:
                tol = decimal(source[rule])
                interval = [nominal-tol,nominal+tol]
            row.update(nominal=number(nominal),unit="mm",limits=list(map(number,interval)) if interval else None,
                       source=source["source"] if interval else None)
        rows[check] = row

    def context(pid,prefix,sheet,op,cut=None):
        connector = cut and cut["connector"]
        h = fittings.get(connector)
        joints = [h["joint"]] if h else sorted(k for k,j in ir["connections"].items() if pid in j["parts"])
        affected = sorted({pid}|{p for j in joints for p in ir["connections"][j]["parts"]})
        return dict(part=pid,prefix=prefix,sheet=sheet,operation=op,feature=cut and cut["id"],
                    mark=cut and cut["mark"],face=cut and cut["face"],connector=connector,
                    joints=joints,affected_parts=affected,assembly_steps=[s["number"] for s in steps
                    if s["part"]==pid or (connector in s["fittings"] if connector else set(joints).intersection(s["joints"]))])

    for pid,p in sorted(reg["parts"].items()):
        part = ir["parts"][pid]
        base = context(pid,pid,p["sheets"][0],"prepare:"+pid)
        for k,n in zip("uvn",part["core_mm"]):
            put(base,"core_"+k,n,"size_pm_mm")
        axes = set()
        for edge,record in part["edges"].items():
            if not record["band_mm"]:
                continue
            prefix = pid if edge=="vMin" else pid+"/"+edge
            put(dict(base,operation="band:"+pid+":"+edge,prefix=prefix),"band",record["band_mm"],"band_pm_mm")
            axes.add(edge[0])
        for axis in sorted(axes):
            put(dict(base,operation="inspect:"+pid),"finished_"+axis,
                part["finished_mm"]["uv".index(axis)],"finished_pm_mm")
    for sheet in reg["sheets"]:
        for cut in sheet.get("cuts",[]):
            if cut["review_envelope"]:
                excluded.append(cut["id"])
                continue
            pid = sheet["part"]
            row = context(pid,pid+"/"+cut["id"],sheet["id"],cut["operation"],cut)
            if "finished_point_mm" in cut:
                row.update(datum="FINISHED",core_point_mm=cut["point_mm"],setup_source=ir["facts"]["workshop"]["value"]["source"])
            for a,x in zip(cut["plane"],cut.get("finished_point_mm",cut["point_mm"])):
                put(row,"position_"+a,x,"position_pm_mm")
            if cut["kind"]=="SLOT":
                for a,n in zip(cut["plane"],cut["size_mm"]):
                    put(row,"slot_"+a,n,"slot_pm_mm")
                put(row,"radius",cut["radius_mm"],"radius_pm_mm")
            else:
                specific = cut.get("diameter_basis")=="pin_fit"
                put(row,"diameter",cut["diameter_mm"],"hole_pm_mm" if specific else "diameter_pm_mm")
                if cut.get("head_mm"):
                    put(row,"opening",cut["head_mm"],"head_pm_mm")
                if specific:
                    hid = cut["connector"]
                    prefix = "pin/"+hid
                    if prefix+"/diameter" not in rows:
                        pin = dict(row,prefix=prefix,operation="place:"+hid,feature=None,mark=None,face=None,sheet="A02",
                                   part=fittings[hid]["parts"][0],assembly_steps=[s["number"] for s in steps if hid in s["fittings"]])
                        put(pin,"diameter",fit["pin_mm"],"pin_pm_mm")
                    diff = decimal(cut["diameter_mm"])-decimal(fit["pin_mm"])
                    put(row,"clearance",number(diff),"clearance_mm",interval=fit["clearance_mm"],
                        inputs=[row["prefix"]+"/diameter",prefix+"/diameter"])
            if cut["through"]:
                put(row,"through",True,"through")
            else:
                put(row,"depth",cut["depth_mm"],"depth_pm_mm")
    missing = Counter(r["basis"] for r in rows.values() if r["source"] is None)
    plan = dict(schema_version="i2p-inspection-plan/1.0",status="BLOCKED" if not rows else "LIMITS_MISSING" if missing else "READY",
                characteristics=rows,excluded_threads=excluded,missing_limits=dict(sorted(missing.items())),
                design_fit_failures=sorted(t["target"] for t in ir["tolerances"] if t["status"]=="FAIL"),
                authority="DIMENSIONAL_CHECKS_ONLY",production_release="NONE")
    return dict(plan,plan_sha256=fingerprint(plan))


def summary(plan):
    rows = plan["characteristics"]
    return dict(status=plan["status"],checks=len(rows),readings=sum(not r["inputs"] for r in rows.values()),
                missing_limits=plan["missing_limits"],design_fit_failures=plan["design_fit_failures"],
                plan_sha256=plan["plan_sha256"])


def reading(row,value,error):
    if row["unit"]=="flag":
        require(type(value) is bool,"Record actual breakthrough as true or false")
        return dict(value=value,error_mm=None)
    if isinstance(value,dict):
        _fields(value,("value","error_mm"),(),"reading")
        value,error = value["value"],value["error_mm"]
    x,e = decimal(value),decimal(error)
    require(e>=0 and (x>=0 if row["metric"].startswith("position_") else x>0),"Invalid dimension or error bound")
    return dict(value=number(x),error_mm=number(e))


def decision(row,observed):
    if row["inputs"]:
        a,b = (observed.get(k) for k in row["inputs"])
        if not a or not b:
            return dict(status="MISSING")
        x = mm(a["value"])-mm(b["value"])
        e = mm(a["error_mm"])+mm(b["error_mm"])
    else:
        raw = observed.get(row["id"])
        if not raw:
            return dict(status="MISSING")
        if row["unit"]=="flag":
            return dict(value=raw["value"],status="PASS" if raw["value"] else "FAIL")
        x,e = mm(raw["value"]),mm(raw["error_mm"])
    result = dict(value=number(x),error_mm=number(e),interval_mm=[number(x-e),number(x+e)],
                  deviation_mm=number(x-mm(row["nominal"])))
    if row["limits"] is None:
        return dict(result,status="UNSPECIFIED")
    lo,hi = map(mm,row["limits"])
    # An entire measurement interval must fit. Touching a limit is not a failure.
    status = ("PASS" if lo<=x-e and x+e<=hi else
              "FAIL" if x+e<lo or x-e>hi else "INDETERMINATE")
    return dict(result,status=status,margin_mm=number(min(x-e-lo,hi-x-e)))


def advice(row,outcome):
    if outcome["status"]=="INDETERMINATE":
        return "Check the datum and remeasure with a smaller supported error bound."
    metric = row["metric"]
    if metric=="clearance":
        return "Segregate the pair. Verify both mating diameters and the specified clearance range."
    if metric.startswith("position_"):
        return "Check the setup face, datum origin and mating feature before reviewing rework or replacement."
    if metric=="through":
        return "Check breakthrough and inspect the exit face before approving any further work."
    if metric in ("finished_v","band"):
        return "Compare the substrate and band build with the finished dimension."
    high = mm(outcome["value"])>mm(row["limits"][1])
    removal = metric.startswith("core_") and high or metric in ("depth","diameter","opening","slot_u","slot_v","slot_n") and not high
    return ("Check remaining stock and mating geometry before considering controlled rework." if removal else
            "Isolate the part. Review replacement or a design change before further processing.")


def evaluate(plan,observed):
    with localcontext() as ctx:
        ctx.prec = 96
        results,findings = {},{}
        for key,row in sorted(plan["characteristics"].items()):
            value = results[key] = decision(row,observed)
            if value["status"] in ("FAIL","INDETERMINATE"):
                findings[key] = dict(row,**value,recommendation=advice(row,value))
    counts = Counter(x["status"] for x in results.values())
    status = next((k for k in ("FAIL","INDETERMINATE","UNSPECIFIED","MISSING") if counts[k]),"PASS")
    return dict(status=status if results else "BLOCKED",counts=dict(counts),results=results,findings=findings,
                affected_parts=sorted({p for f in findings.values() for p in f["affected_parts"]}),
                affected_steps=sorted({s for f in findings.values() for s in f["assembly_steps"]}))
