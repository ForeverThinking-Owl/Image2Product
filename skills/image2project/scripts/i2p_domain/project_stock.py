"""Turn panel cores into stock demand and compare independently replayed cutting plans."""
from collections import defaultdict
from itertools import combinations
from decimal import Decimal
import re

from panel_contract import fields as _fields, name_text, finite, integer, require
from model_calculations import PanelCalculations
from calculations import NEST, REPLAY, CalculationError
from .material_plan import code
from .design import fingerprint
from . import project_cost as cost
from workspace_input import ProjectStock as words

DEFAULT = dict(kerf_mm=3.2,trim_mm=5,allowance_mm=0,minimum_mm=[200,100],objective="YIELD",estimate=False,
               grain={},lock_rotation=[],materials={})
QUERIES = {"stock","materials","cost",words.NESTING,words.MATERIALS,words.COST,words.OFFCUTS}
FIELDS = ("stock","cutting","rates","remnants")


def validate(key,v):
    if key=="rates":
        return cost.validate(v)
    if key=="stock":
        _fields(v,("source","options"),("currency",),"sheet inventory")
        if "currency" in v:
            cost.currency(v["currency"])
        name_text(v["source"],"stock source",240)
        rows = v["options"]
        require(isinstance(rows,list) and len(rows)<=12,"Expected at most 12 sheet formats")
        ids = set()
        for r in rows:
            _fields(r,("id","material","thickness_mm","u_mm","v_mm","available","grain_axis"),
                    ("unit_cost","kerf_mm","trim_mm"),"sheet option")
            ident = code(r["id"])
            require(ident not in ids and not ident.startswith("REM_"),"Duplicate or reserved stock ID")
            ids.add(ident)
            require(code(r["material"])!="PENDING","Identify stock material")
            integer(r["available"],"availability",0,1000)
            require(r["grain_axis"] in ("U","V","NONE"),"Invalid stock grain")
            if r.get("unit_cost") is not None:
                require("currency" in v,"Priced stock requires a currency")
                require(cost.price(r["unit_cost"])>0,"New sheet prices must be positive")
            for k in ("thickness_mm","u_mm","v_mm"):
                finite(r[k],k,.1,100000)
            for k in ("kerf_mm","trim_mm"):
                if k in r:
                    finite(r[k],k,0,100)
    elif key=="cutting":
        _fields(v,(),DEFAULT,"cutting policy")
        for k in ("kerf_mm","trim_mm","allowance_mm"):
            if k in v:
                finite(v[k],k,0,100)
        if "minimum_mm" in v:
            minimum = v["minimum_mm"]
            require(isinstance(minimum,list) and len(minimum)==2,"Expected minimum U,V")
            for x in minimum:
                finite(x,"minimum",.1,100000)
        require(type(v.get("estimate",False)) is bool,"Invalid estimate flag")
        require(v.get("objective","YIELD") in ("COST","YIELD"),"Choose COST or YIELD")
        for name in ("grain","materials"):
            data = v.get(name,{})
            require(isinstance(data,dict) and len(data)<=16,"Expected part overrides")
            for k,value in data.items():
                code(k)
                if name=="grain":
                    require(value in ("U","V","NONE"),"Use U, V or NONE")
                else:
                    require(code(value)!="PENDING","Supply a material ID")
        locked = v.get("lock_rotation",[])
        require(isinstance(locked,list) and len(locked)<=16,"Expected rotation locks")
        for k in locked:
            code(k)
    elif key=="remnants":
        require(isinstance(v,list) and len(v)<=8,"Expected up to eight inspected remnants")
        for row in v:
            _fields(row,("project_id","revision","id","u_mm","v_mm","source"),(),"remnant intake")
            require(isinstance(row["project_id"],str) and re.fullmatch("[a-f0-9]{32}",row["project_id"]),"Invalid project")
            integer(row["revision"],"origin revision",1,10**9)
            name_text(row["id"],"remnant ID",160)
            name_text(row["source"],"inspection evidence",240)
            for k in ("u_mm","v_mm"):
                finite(row[k],k,.1,100000)
    return v


def demand(ir,policy):
    blanks,issues = [],[]
    parts = ir["parts"]
    keys = set(policy["materials"])|set(policy["grain"])|set(policy["lock_rotation"])
    require(keys<=parts.keys(),"Remove obsolete cutting overrides")
    for pid,p in sorted(parts.items()):
        if not p["core_mm"]:
            issues.append(dict(part=pid,reason="NO_CORE"))
            continue
        u,v,t = p["core_mm"]
        sku = p["material"]["id"]
        if pid in policy["materials"]:
            require(sku in ("PENDING",policy["materials"][pid]),"Cannot replace an assigned substrate in the cutting plan")
            sku = policy["materials"][pid]
        grain = policy["grain"].get(pid)
        if grain is None:
            axes = {f["appearance"]["axis"] for f in p["surfaces"].values() if f["appearance"]["texture"]=="wood"}
            if len(axes)>1:
                issues.append(dict(part=pid,reason="CONFLICTING_FACE_GRAIN"))
            grain = "UV"[p["axes"].index(next(iter(axes)))] if len(axes)==1 else "NONE"
        margin = 2*policy["allowance_mm"]
        blanks.append(dict(id=pid,material_id=sku,u_mm=u+margin,v_mm=v+margin,thickness_mm=t,
                           allow_rotate=pid not in policy["lock_rotation"],grain_axis=grain))
    return blanks,issues


def stocks(blanks,values,policy,remnants):
    data = values.get("stock")
    rows = []
    if data is None:
        groups = sorted({(b["material_id"],b["thickness_mm"]) for b in blanks})
        for i,(sku,t) in enumerate(groups,1):
            for j,(u,v) in enumerate([(2440,1220),(2800,2070)],1):
                rows.append(dict(id=f"Trial{i}_{j}",material=sku,thickness_mm=t,u_mm=u,v_mm=v,available=len(blanks),
                                 grain_axis="U",source="Provisional sheet size and orientation",kind="TRIAL"))
    else:
        rows = [dict(r,available=int(r["available"]),source=data["source"],kind="NEW_STOCK") for r in data["options"]]
    rows.extend(remnants)
    for r in rows:
        r.setdefault("trim_mm",policy["trim_mm"])
        r.setdefault("kerf_mm",policy["kerf_mm"])
        r["used"] = 0
    require(len(set(r["id"] for r in rows))==len(rows),"Repeated remnant or stock ID")
    return sorted(rows,key=lambda r:r["id"])


def option(row,policy,priced):
    trim = dict.fromkeys(("uMin","uMax","vMin","vMax"),row["trim_mm"])
    shape = dict(u_mm=row["u_mm"],v_mm=row["v_mm"],thickness_mm=row["thickness_mm"],
                 material_id=row["material"],kerf_mm=row["kerf_mm"],trim_mm=trim,max_sheets=row["available"])
    rem = row["kind"]=="REMNANT"
    # Equal internal weights let the registered solver rank formats by area when price is unavailable.
    return dict(stock_id=row["id"],stock=shape,available_sheets=row["available"],
                kind="REMNANT" if rem else "NEW_STOCK",grain_axis=row["grain_axis"],
                minimum_remnant_mm=dict(zip(("u_mm","v_mm"),policy["minimum_mm"])),
                cost_per_sheet="0" if rem else row["unit_cost"] if priced else "1")


def scenarios(rows):
    """Test mixed supply and restricted formats so the cheapest first sheet cannot dominate all trials."""
    ids = sorted(r["id"] for r in rows)
    offcuts = [r["id"] for r in rows if r["kind"]=="REMNANT"]
    fresh = [k for k in ids if k not in offcuts]
    tried = set()
    def emit(selection):
        key = tuple(sorted(selection))
        if key and key not in tried and len(key)<=12:
            tried.add(key)
            yield key
    yield from emit(ids)
    yield from emit(offcuts)
    yield from emit(fresh)
    for k in fresh:
        yield from emit([k]+offcuts)
        yield from emit([k])
    for pair in combinations(fresh,2):
        if len(tried)>=36:
            break
        yield from emit(list(pair)+offcuts)


def transpose(inputs):
    """Exchange axes on both blanks and stock for a second guillotine split direction."""
    def flip(row):
        return dict(row,u_mm=row["v_mm"],v_mm=row["u_mm"])
    def direction(row):
        return {"U":"V","V":"U","NONE":"NONE"}[row["grain_axis"]]
    options = []
    for row in inputs["stock_options"]:
        stock = flip(row["stock"])
        trim = stock["trim_mm"]
        stock["trim_mm"] = {a+b:trim[c+b] for a,c in (("u","v"),("v","u")) for b in ("Min","Max")}
        options.append(dict(row,stock=stock,grain_axis=direction(row),minimum_remnant_mm=flip(row["minimum_remnant_mm"])))
    return dict(inputs,stock_options=options,pieces=[dict(flip(p),grain_axis=direction(p)) for p in inputs["pieces"]])


def restore(tree):
    node = dict(tree,x=tree["y"],y=tree["x"],w=tree["h"],h=tree["w"])
    if node["kind"]=="cut":
        node.update(axis="v" if tree["axis"]=="u" else "u",children=[restore(n) for n in tree["children"]])
    return node


def prepare(method, inputs):
    # Stable ordinal aliases preserve solver tie-breaks and keep inventory identities local.
    stock = {v:f"S{i:02d}" for i,v in enumerate(sorted(o["stock_id"] for o in inputs["stock_options"]))}
    pieces = {v:f"P{i:02d}" for i,v in enumerate(sorted(p["id"] for p in inputs["pieces"]))}
    materials = {v:f"M{i:02d}" for i,v in enumerate(sorted({p["material_id"] for p in inputs["pieces"]}))}
    def translate(value, blanks, sheets, groups, field=None):
        if isinstance(value, list):
            return [translate(row,blanks,sheets,groups) for row in value]
        if isinstance(value,dict):
            names = {"piece_placements":blanks,"stock_option_usage":sheets}.get(field)
            return {(names[k] if names is not None else k):translate(v,blanks,sheets,groups,k)
                    for k,v in value.items()}
        if field in ("piece_id","id"):
            return blanks[value]
        if field=="stock_id":
            return sheets[value]
        if field=="material_id":
            return groups[value]
        if field=="remnant_id":
            prefix, suffix = value.split("-",1)
            return sheets[prefix]+"-"+suffix
        return value

    payload = translate(inputs,pieces,stock,materials)
    def inverse(table):
        return {v:k for k,v in table.items()}

    def restore_labels(raw):
        try:
            return translate(raw,inverse(pieces),inverse(stock),inverse(materials))
        except (TypeError,KeyError,ValueError,AttributeError):
            raise CalculationError("INVALID_CALCULATION_RESULT",algorithm=method) from None
    return ("stock",method,payload),restore_labels


def batch(calculations, method, rows):
    if not rows:
        return []
    jobs,decoders = zip(*(prepare(method,inputs) for inputs in rows))
    results = calculations.run(jobs)
    return [decode(result) for decode,result in zip(decoders,results,strict=True)]


def trials(rows,stock,policy,priced,currency,pieces,calculations):
    trials = []
    jobs = []
    for ids in scenarios(rows):
        inputs = dict(stock_options=[option(stock[k],policy,priced) for k in ids],
                      currency_code=currency if priced and currency else "XXX",pieces=pieces)
        for direction in ("U","V"):
            data = inputs if direction=="U" else transpose(inputs)
            jobs.append(dict(data,max_search_evaluations=100000))
            trials.append((ids,direction,inputs))
    results = batch(calculations,NEST,jobs)
    replay = {}
    for i,(_,direction,inputs) in enumerate(trials):
        if results[i]["status"]=="PASS" and direction=="V":
            sheets = [dict(r,tree=restore(r["tree"])) for r in results[i]["sheets"]]
            replay[i] = dict(inputs,sheets=sheets)
    for i,verified in zip(replay,batch(calculations,REPLAY,list(replay.values())),strict=True):
        require(verified["ok"],"Transposed cutting plan failed replay")
        results[i].update(verified,sheets=replay[i]["sheets"])
    for trial,result in zip(trials,results,strict=True):
        yield (*trial,result)


def solve(pieces,rows,policy,rates,currency,calculations):
    stock = {r["id"]:r for r in rows}
    priced = policy["objective"]=="COST" and all(r.get("unit_cost") is not None for r in rows)
    objective = policy["objective"] if priced else "YIELD"
    candidates = []
    best = score = None
    for ids,direction,inputs,plan in trials(rows,stock,policy,priced,currency,pieces,calculations):
        if plan["status"]!="PASS":
            candidates.append(dict(options=list(ids),primary_axis=direction,blocked=plan["blocking"]))
            continue
        report = plan["report"]
        variable = cost.variable(plan,stock,rates) if priced else None
        area = report["raw_stock_area_mm2"]
        scrap = area-report["candidate_remnant_area_mm2"]-report["part_area_mm2"]
        physical = (report["new_stock_sheets"],area,report["cut_count"],cost.cut_length(plan,stock),scrap,ids,direction)
        rank = (variable,*physical) if priced else physical
        row = dict(options=list(ids),primary_axis=direction,strategy=plan["strategy"],sheets=report["sheets"],raw_area_mm2=area,
                   variable_cost=cost.money(variable) if variable is not None else None,selected=False)
        candidates.append(row)
        if best is None or rank<score:
            best,score = (inputs,plan,row),rank
    results = dict(material=pieces[0]["material_id"],thickness_mm=pieces[0]["thickness_mm"],
                   objective=objective,options_priced=priced,alternatives=candidates)
    if best is not None:
        inputs,plan,winner = best
        winner["selected"] = True
        checked, = batch(calculations,REPLAY,[dict(inputs,sheets=plan["sheets"])])
        if not checked["ok"] or any(checked[k]!=plan[k] for k in ("report","cut_sequence","candidate_remnants")):
            raise CalculationError("CALCULATION_RESULT_MISMATCH",algorithm=REPLAY,field="stock_replay")
        for sid,usage in checked["report"]["stock_option_usage"].items():
            stock[sid]["used"] = usage["sheets_used"]
        results.update(sheets=plan["sheets"],strategy=plan["strategy"],primary_axis=winner["primary_axis"],
                       verified_sha256=fingerprint(checked),optimization=plan["optimization"])
        return results,checked
    return results,None


def combine(plan,results,stock):
    layouts,cuts,placed,recovered = [],[],{},[]
    report_keys = ("raw_stock_area_mm2","usable_stock_area_mm2","part_area_mm2","kerf_area_mm2",
                   "free_area_mm2","trim_area_mm2","candidate_remnant_area_mm2","nonrecoverable_free_area_mm2")
    metrics = dict.fromkeys(report_keys,0)
    for group,checked in results:
        report = checked["report"]
        for k in report_keys:
            metrics[k] += report[k]
        offset = len(layouts)
        def locate(row):
            return dict(row,sheet_id=row["sheet_id"]+offset)
        layouts.extend(locate(row) for row in group["sheets"])
        for c in checked["cut_sequence"]:
            cuts.append(dict(locate(c),sequence_no=len(cuts)+1))
        for pid,row in report["piece_placements"].items():
            placed[pid] = locate(row)
        for row in checked["candidate_remnants"]:
            item = locate(row)
            item["remnant_id"] = f'R{len(recovered)+1:03}'
            item["reusable"] = stock[row["stock_id"]]["kind"]!="TRIAL" and row["material_id"]!="PENDING"
            recovered.append(item)
    require(set(placed)=={b["id"] for b in plan["blanks"]},"Blank coverage mismatch")
    plan.update(sheets=layouts,cuts=cuts,placements=placed,remnants=recovered)
    raw = metrics["raw_stock_area_mm2"]
    gross = metrics["part_area_mm2"]
    net = plan["net_area_mm2"]
    waste = metrics["nonrecoverable_free_area_mm2"]+metrics["kerf_area_mm2"]+metrics["trim_area_mm2"]+gross-net
    require(abs(raw-(net+waste+metrics["candidate_remnant_area_mm2"]))<=max(.0001,raw*1e-8),"Sheet area balance mismatch")
    metrics.update(net_yield=net/raw,blank_yield=gross/raw,usable_yield=gross/metrics["usable_stock_area_mm2"],
                   sizing_area_mm2=gross-net,loss_mm2=waste,sheets=len(layouts),cuts=len(cuts),
                   new_sheets=sum(r["used"] for r in stock.values() if r["kind"]!="REMNANT"),
                   saw_m=cost.text(cost.cut_length(dict(sheets=layouts,cut_sequence=cuts),stock)))
    plan["metrics"] = metrics


def plan_for(ir,calculations=None):
    calculations = calculations or PanelCalculations()
    values = {k:v["value"] for k,v in ir["facts"].items()}
    policy = dict(DEFAULT,**values.get("cutting",{}))
    constraints = values.get("design_constraints",{})
    estimate = (policy["estimate"] or policy["objective"]=="COST" or "budget" in constraints
                or constraints.get("objective")=="cost")
    rates = values.get("rates",{}) if estimate else {}
    stock = values.get("stock",{})
    currency = rates.get("currency",stock.get("currency")) if estimate else None
    if estimate:
        require(stock.get("currency",currency)==currency,"Stock and rate currencies differ")
    blanks,issues = demand(ir,policy)
    intake = ir["facts"].get("remnants",{})
    verified = intake.get("verified",[])
    require(len(verified)==len(intake.get("value",[])),"Unverified offcut intake")
    rows = stocks(blanks,values,policy,[dict(o) for o in verified])
    if not estimate:
        for row in rows:
            row.pop("unit_cost",None)
    if not ir["fabrication"]["exportable"]:
        issues.append(dict(reason="REVIEW_FEATURES"))
    groups = defaultdict(list)
    for b in blanks:
        groups[b["material_id"],b["thickness_mm"]].append(b)
    total = sum(p["core_mm"][0]*p["core_mm"][1] for p in ir["parts"].values() if p["core_mm"])
    plan = dict(schema_version="i2p-stock/1.0",policy=policy,stock=rows,blanks=blanks,issues=issues,groups=[],
                basis="DECLARED" if "stock" in values else "TRIAL",currency=currency,net_area_mm2=total,
                optimality_proven=False,remnants=[],placements={},cuts=[],sheets=[],metrics=None,
                production_release="NONE",authority="PLANNING_ONLY")
    results = []
    if not issues:
        for (sku,gauge),pieces in sorted(groups.items()):
            directional = any(p["grain_axis"]!="NONE" for p in pieces)
            matched = [r for r in rows if r["material"]==sku and r["thickness_mm"]==gauge and r["available"]
                       and min(r["u_mm"],r["v_mm"])>2*r["trim_mm"] and (not directional or r["grain_axis"]!="NONE")]
            group,checked = solve(pieces,matched,policy,rates,currency,calculations)
            plan["groups"].append(group)
            if checked is None:
                issues.append(dict(reason="NO_LAYOUT_FOUND" if matched else "NO_MATCHING_STOCK",material=sku,
                                   thickness_mm=gauge,parts=[p["id"] for p in pieces]))
            else:
                results.append((group,checked))
    if issues:
        for row in rows:
            row["used"]=0
        for g in plan["groups"]:
            for c in g["alternatives"]:
                c["selected"]=False
            g.pop("sheets",None)
    else:
        combine(plan,results,{r["id"]:r for r in rows})
    for row in rows:
        row["remaining"] = row["available"]-row["used"]
    plan["status"] = "BLOCKED" if issues else "PLANNED"
    plan["cost"] = cost.estimate(ir,plan,rates) if estimate else dict(
        status="NOT_REQUESTED",currency=None,missing=[],known_subtotal=None,total=None,lines=[])
    return dict(plan,plan_sha256=fingerprint(plan))


def summary(plan):
    m = plan["metrics"] or {}
    out = dict(status=plan["status"],basis=plan["basis"],issues=plan["issues"],candidates=len(plan["remnants"]),
               trials=sum(len(g["alternatives"]) for g in plan["groups"]),
               usage={r["id"]:r["used"] for r in plan["stock"] if r["used"]})
    for key in ("sheets","new_sheets","cuts","net_yield","blank_yield","saw_m"):
        out[key] = m.get(key)
    out["cost"] = {k:plan["cost"][k] for k in ("currency","total","known_subtotal","missing","status")}
    return out


def difference(before,after):
    a,b = before.get("materials"),after.get("materials")
    if not a or not b or a==b:
        return {}
    row = dict(status=[a["status"],b["status"]],basis=[a["basis"],b["basis"]])
    for key in ("sheets","new_sheets","net_yield","saw_m"):
        row[key] = [(r["metrics"] or {}).get(key) for r in (a,b)]
    if a["currency"]==b["currency"] and all(p["cost"]["total"] is not None for p in (a,b)):
        row.update(currency=b["currency"],direct_cost_delta=cost.money(Decimal(b["cost"]["total"])-Decimal(a["cost"]["total"])))
    return row
