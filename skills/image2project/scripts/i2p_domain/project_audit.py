"""Project-level evidence, cross-record invariants and scoped engineering decisions."""
from collections import Counter, defaultdict
from decimal import Decimal
from .project_engineering import differences
from .panel_axes import axis as part_axis
from workspace_input import ProjectAudit as words

QUERIES = {"audit","project review","delivery check",words.ENGINEERING,words.AUDIT,words.PROJECT,words.DELIVERY,words.RISK}
STAGES = ("design","cad","cutting","cost","assembly","inspection","delivery")
FINAL = {"ACCEPTED_DIMENSIONS","CLOSED_DIMENSIONS"}


def impact(old, new):
    delta = differences(old,new)
    def outputs(ir):
        fab = ir.get("fabrication",{})
        materials = ir.get("materials",{})
        return dict(cad=[ir.get("recipe"),*[fab.get(k) for k in ("bands","hardware","features","edge_bands_mm") if k in fab]],
                    bom=[fab.get("bom"),{k:[p["material"],p["core_mm"],p["finished_mm"],p["surfaces"],p["edges"]]
                                         for k,p in ir["parts"].items()}],
                    layout=[materials.get(k) for k in ("placements","blanks","cuts")],cost=materials.get("cost"),
                    **{k:ir.get(k) for k in ("connections","loads","tolerances","operations","drawings",
                                             "appearance","installation","quality")})
    a,b = outputs(old),outputs(new)
    # A bore change can affect a joint without changing its SKU or contact.
    touched = set(delta["connections"])
    before,after = [{r["target"]:r for r in ir.get("tolerances",[])} for ir in (old,new)]
    touched.update(k for k in before.keys()|after.keys() if before.get(k)!=after.get(k))
    for ir in (old,new):
        changed = delta["fabrication"]["features"]
        ids = set(changed["added"]+changed["removed"]+changed["modified"])
        touched.update(h["joint"] for h in ir.get("fabrication",{}).get("hardware",[]) if ids.intersection(h["features"]))
    delta["connections"] = sorted(touched)
    return dict(outputs=[k for k in a if a[k]!=b[k]],**{k:delta[k] for k in
                ("parameters","parts","connections","sizes","drawing_parts","material_plan")})


def trace(ir):
    rows = {}
    for pid,p in sorted(ir["parts"].items()):
        sheet = ir.get("drawings",{}).get("parts",{}).get(pid,{})
        pos = ir.get("materials",{}).get("placements",{}).get(pid,{})
        rows[pid] = dict(part=pid,item=sheet.get("item"),material=p["material"]["id"],
                         core_mm=p["core_mm"],finished_mm=p["finished_mm"],sheets=sheet.get("sheets",[]),
                         stock=pos.get("stock_id"),sheet=pos.get("sheet_id"),joints=[],fittings=[],
                         features=[],operations=[],assembly=[],checks=[])
    def link(pid,key,value):
        if pid in rows:
            rows[pid][key].append(value)
    for jid,j in sorted(ir.get("connections",{}).items()):
        for pid in j["parts"]:
            link(pid,"joints",jid)
    for h in ir.get("fabrication",{}).get("hardware",[]):
        for pid in h["parts"]:
            link(pid,"fittings",h["id"])
    for f in ir.get("fabrication",{}).get("features",[]):
        link(f["part_id"],"features",f["hole_id"])
    for op in ir.get("operations",[]):
        for pid in op["part_ids"]:
            link(pid,"operations",op["id"])
    for step in ir.get("installation",{}).get("steps",[]):
        link(step["part"],"assembly",step["number"])
    for key,c in sorted(ir.get("quality",{}).get("characteristics",{}).items()):
        link(c["part"],"checks",key)
    return rows


def conflicts(ir, rows):
    """Compare independent quantities and references even if producers agree on a hash."""
    if ir["required"]:
        return []
    errors = set()
    parts,joints,fab = ir["parts"],ir["connections"],ir["fabrication"]
    facts = {k:r["value"] for k,r in ir["facts"].items()}
    for axis,key in zip("xyz",("width","depth","height")):
        length = ir["envelope_mm"][axis]
        if abs(facts.get(key+"_mm",length)-length)>1e-6 or length>facts.get(key+"_limit_mm",length):
            errors.add("envelope/"+key)
    for pid,row in facts.get("part_sizes",{}).items():
        part = parts.get(pid)
        for key,value in row.items():
            if not part or part["size_mm"][part_axis(part,key)]!=value:
                errors.add("part_size/"+pid+"/"+key)
    hardware = {h["id"]:h for h in fab["hardware"]}
    if len(hardware)!=len(fab["hardware"]) or Counter(h["sku"] for h in hardware.values())!={
            b["sku"]:b["quantity"] for b in fab["bom"]}:
        errors.add("hardware/bom")
    for k,j in joints.items():
        if len(set(j["parts"]))!=2 or not set(j["parts"])<=parts.keys() or any(
                hardware.get(i,{}).get("joint")!=k for i in j.get("fittings",[])):
            errors.add("joint/"+k)
    features = defaultdict(list)
    for f in fab["features"]:
        if f["part_id"] not in parts or f["connector_id"] and f["connector_id"] not in hardware:
            errors.add("feature/"+f["hole_id"])
        if f["connector_id"]:
            features[f["connector_id"]].append(f["hole_id"])
    for k,h in hardware.items():
        j = joints.get(h["joint"],{})
        if (k not in j.get("fittings",[]) or set(h["parts"])!=set(j.get("parts",[]))
                or sorted(features[k])!=sorted(h["features"])):
            errors.add("fitting/"+k)
    seen = set()
    for op in ir["operations"]:
        if op["id"] in seen or not set(op["predecessors"])<=seen or not set(op["part_ids"])<=parts.keys():
            errors.add("operation/"+op["id"])
        seen.add(op["id"])
    if [op["id"] for op in ir["operations"]]!=ir["sequence"]:
        errors.add("sequence")
    materials = ir["materials"]
    if materials["status"]=="PLANNED":
        if set(materials["placements"])!=parts.keys() or Counter(b["id"] for b in materials["blanks"])!=Counter(parts.keys()):
            errors.add("layout/coverage")
        for s in materials["stock"]:
            if s["remaining"]<0 or s["remaining"]+s["used"]!=s["available"]:
                errors.add("stock/"+s["id"])
    cost = materials["cost"]
    amounts = [Decimal(l["amount"]) for l in cost["lines"] if l["amount"] is not None]
    subtotal = Decimal(cost["known_subtotal"]) if cost["known_subtotal"] is not None else None
    if cost["status"]!="NOT_REQUESTED" and ((sum(amounts) if amounts else None)!=subtotal or
            (cost["total"] is None)!=bool(cost["missing"]) or
            cost["total"] is not None and Decimal(cost["total"])!=subtotal):
        errors.add("cost/total")
    for pid,row in rows.items():
        p = parts[pid]
        if p["core_mm"] and any(abs(d+sum(r["band_mm"] for e,r in p["edges"].items() if e[0]==axis)-v)>1e-6
                                for d,axis,v in zip(p["core_mm"],"uvn",p["finished_mm"])):
            errors.add("core/"+pid)
        if ir["drawings"]["status"]=="PLANNED" and (not row["item"] or not row["sheets"]):
            errors.add("drawings/"+pid)
        if ir["installation"]["status"]=="ROUTE_FOUND" and len(row["assembly"])!=1:
            errors.add("assembly/"+pid)
        if ir["quality"]["status"]=="READY" and not row["checks"]:
            errors.add("inspection/"+pid)
    return sorted(errors)


def review(ir, delivery, errors=(), cases=(), damaged=()):
    groups = {}
    def add(level,code,stages,targets,owner,action):
        row = groups.setdefault(code,dict(level=level,code=code,stages=stages.split(),targets=[],owner=owner,action=action))
        row["targets"] = sorted(set(row["targets"]).union(str(x) for x in targets if x is not None))
    if errors:
        add("BLOCK","inconsistent_records"," ".join(STAGES),errors,"Designer","Rebuild from the source facts and review the affected records.")
    if delivery in ("INVALID","FAILED"):
        add("BLOCK","delivery_integrity","delivery",[delivery],"Project owner","Retry CAD on the current reviewed revision and audit again.")
    if damaged:
        add("BLOCK","inspection_integrity","inspection",damaged,"Inspector","Recover the original inspection chain before relying on results.")
    if ir["required"]:
        add("BLOCK","missing_geometry"," ".join(STAGES[:-1]),ir["required"],"Designer","Complete only the missing geometry inputs.")
    else:
        engineering(ir,add)
    for case in cases:
        if case["current"] and case["phase"] not in FINAL:
            simulated = case["mode"]=="SIMULATED"
            add("REVIEW" if simulated else "BLOCK","simulation_open" if simulated else "inspection_open",
                "inspection",[case["case_id"],*case["affected_parts"]],"Inspector",
                "Review findings and complete the recorded disposition and reinspection.")
    for c in ir.get("criteria",[]):
        code = c.get("metric",c.get("code"))
        if c["status"]=="FAIL" and code in groups:
            keys = ("target","id","result_mm","limit","interval","limits","margin","unit","source")
            groups[code].setdefault("evidence",[]).append({k:c[k] for k in keys if k in c})
    rank = {"BLOCK":0,"REVIEW":1,"VERIFY":2}
    risks = sorted(groups.values(),key=lambda r:(rank[r["level"]],r["code"]))
    gates = {s:next((r["level"] for r in risks if s in r["stages"]),"CLEAR") for s in STAGES}
    if ir.get("materials",{}).get("cost",{}).get("status","NOT_REQUESTED")=="NOT_REQUESTED":
        gates["cost"] = "NOT_REQUESTED"
    if gates["delivery"]=="CLEAR":
        gates["delivery"] = delivery
    return dict(stages=gates,risks=risks,counts={k:sum(r["level"]==k for r in risks) for k in rank},
                production_release="NONE",machine_execution="DISABLED")


def engineering(ir,add):
    fab,install,stock,plan = (ir[k] for k in ("fabrication","installation","materials","quality"))
    if not fab["exportable"] and not fab.get("workshop_preview"):
        add("BLOCK","machining_conflict","cad cutting",["fabrication"],"Designer","Resolve machining conflicts before CAD export.")
    for a in ir["actions"]:
        if a["target"]=="installation":
            continue
        code = a["reason"] or "engineering_check"
        stages = {"diametral_clearance":"design cutting assembly inspection","max_deflection":"design",
                  "SWEPT_BOX":"design assembly","SAMPLED_REAR_EDGE_PIVOT_0_TO_90_DEG":"design assembly"}
        add("BLOCK",code,stages.get(code,"design cutting"),[a["target"]],"Engineer",a["recommendation"])
    unresolved = [k for k,j in ir["connections"].items() if j["status"] in ("UNRESOLVED","PROPOSED")]
    if unresolved:
        add("BLOCK","connection_selection","design assembly",unresolved,"Designer","Resolve the named interfaces and verify the selected fittings.")
    if install["status"]!="ROUTE_FOUND":
        blocked = [v for d in install["diagnostics"] for v in d.get("access",[]) if v.get("blockers")]
        targets = install["pending"]+[v["id"] for v in blocked]+[x for v in blocked for x in v["blockers"]]
        add("BLOCK","installation_route","assembly",targets,"Assembly planner","Review pending parts, blocked approaches and tool clearances.")
    if install["open_interfaces"]:
        add("REVIEW","open_interfaces","assembly",install["open_interfaces"],"Assembly planner",
            "Verify the unspecified interface or moving hardware separately.")
    if stock["status"]!="PLANNED":
        add("BLOCK","stock_layout","cutting",[x for r in stock["issues"] for x in r.get("parts",[r["reason"]])],
            "Planner","Resolve stock compatibility and availability before cutting.")
    elif stock["basis"]=="TRIAL":
        add("REVIEW","trial_stock","cutting",[s["id"] for s in stock["stock"] if s["used"]],"Design","Specify stock dimensions, grain and quantities for this design.")
    missing = [m for m in stock["cost"]["missing"] if m!="verified_layout"]
    if missing:
        add("BLOCK","missing_prices","cost",missing,"Estimator","Obtain the missing rates before quoting a total.")
    if plan["missing_limits"]:
        add("BLOCK","inspection_limits","inspection",plan["missing_limits"],"Design","Derive inspection limits from the fit and drawing requirements.")
    for e in ir["evidence_needed"]:
        k = e["item"]
        if k=="connection_selection" and unresolved:
            continue
        stage = {"process_capability":"cutting","physical_inspection":"inspection","material_confirmation":"design cutting",
                 "assembly_path":"assembly","mechanism":"assembly","fitting_qualification":"assembly","fit_limits":"assembly inspection"}
        targets = [l["target"] for l in ir["loads"] if k in l["missing"]]
        add("REVIEW" if targets else "VERIFY",k,stage.get(k,"design"),targets,e["owner"],e["action"])
