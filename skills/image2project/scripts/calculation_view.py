"""Read-only cross-references for the archived calculation, the review journal and specimen events."""
import hashlib
import json
from library import calculation_identity
from collections import Counter
from fractions import Fraction

import collaborative_review as joint
from inspection import for_review
from library import review_file, require


def digest(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,allow_nan=False,separators=(",",":")).encode()).hexdigest()


def verified(folder,doc):
    _,report = review_file(folder,doc)
    from design_target import panel_inputs
    ir = panel_inputs(doc["product_ir"])
    require(report["model_sha256"]==digest(ir) and report["facts_sha256"]==digest(ir["facts"]) and
            report["report_sha256"]==digest({k:v for k,v in report.items() if k!="report_sha256"}))
    return report


def floor_view(floor,name):
    case = floor.get("load_cases",{}).get(name)
    if not case:
        return None
    def point(p):
        return [float(Fraction(x)) for x in p] if p else None
    return dict(case=case,polygon=[point(p) for p in floor["support_polygon_mm"]],
                center=point(case["center_of_pressure_mm"]),edge=[point(p) for p in case.get("critical_edge_mm") or []])


def span_profile(load,check):
    """Unitless drawing ordinates only. The archived calculated peak remains the sole dimensional result."""
    if (load.get("algorithm")!="engineering.shelf_beam" or load.get("missing") or
            load.get("load_basis")!="TOTAL_WITH_SELF_WEIGHT" or check["status"] not in ("FAIL","WITHIN_ASSUMPTIONS")
            or not load.get("span_mm") or not load.get("limit") or not load.get("result_mm")
            or check["value"]!=load["result_mm"] or check["limit"]!=load["limit"]):
        return None
    # NCEES FE Reference Handbook, Simply Supported Beam Slopes and Deflections, full uniform load.
    # Normalize x(L^3-2Lx^2+x^3) by its midspan value. Positive SVG y points down.
    return [16*t*(1-2*t*t+t**3)/5 for t in (i/64 for i in range(65))]


def trace(ir,check,study):
    """Explain the model inputs. Do not turn a numerical failure into a diagnosed physical cause."""
    target,metric = check["target"],check["metric"]
    fields,inputs,gaps,options = [],{},[],[]
    if metric=="max_deflection":
        load = next((x for x in ir.get("loads",[]) if x["target"]==target),None)
        if not load:
            return None
        fields = ["load_N","payload_N","deflection_limit_mm","material","thickness_mm","width_mm","depth_mm","members"]
        inputs = {k:load[k] for k in ("load_N","load_basis","span_mm","modulus_MPa","material","supports","boundary","limit")}
        inputs["depth_mm"],inputs["thickness_mm"] = ir["parts"][target]["finished_mm"][1:]
        gaps = list(load["missing"])
        path = next((p for p in study["paths"] if p["target"]==target),None)
        if path:
            gaps.extend(path["missing"])
        options = load.get("alternatives",[])
        action = "Verify total load, effective span and material direction. Compare allowed thickness, support spacing and modulus. Recheck openings, weight and connections."
    elif metric in ("tipping","sliding"):
        fields = ["stability","floor_contacts_mm"]
        spec = ir["facts"].get("stability",{}).get("value",{})
        inputs = {k:spec.get(k) for k in ("mass_kg","center_of_mass_mm","gravity_m_s2","friction_coefficient","min_tipping_margin_mm")}
        inputs["point_loads"] = next((x["point_loads"] for x in spec.get("load_cases",[]) if x["id"]==target),[])
        inputs["floor_contacts_mm"] = ir["facts"].get("floor_contacts_mm",{}).get("value")
        gaps = study["stability"]["missing"]
        action = ("Verify horizontal forces, contact surface and friction evidence. Recheck tipping separately." if metric=="sliding"
                  else "Verify contact polygon, center of mass, applied force and its height. Recalculate sliding independently.")
    elif metric=="distributed_joint_force":
        fields = ["joint_service","joint_rules","load_N","material"]
        inputs = dict(joint=target,parts=ir["connections"][target]["parts"],
                      sku=ir["connections"][target].get("sku"),demand_N=check["value"],capacity_N=check["limit"])
        action = "Match the hardware and both stock records. Check position reactions and rating source before changing a joint."
    else:
        return None
    return dict(scope="MODEL_INPUTS_ONLY",inputs=inputs,source=check.get("source"),
                origins={k:ir["facts"][k].get("basis") for k in fields if k in ir["facts"]},
                missing=sorted(set(gaps)),verify=action,material_trials=options)


def compare_inputs(current,prior):
    if not current or not prior:
        return None
    a,b = prior["inputs"],current["inputs"]
    changes = {k:dict(before=a.get(k),after=b.get(k)) for k in sorted(a.keys()|b.keys()) if a.get(k)!=b.get(k)}
    conditions = {"load_N","load_basis","limit","boundary","mass_kg","center_of_mass_mm","gravity_m_s2",
                  "friction_coefficient","min_tipping_margin_mm","point_loads"}
    return dict(changed=changes,conditions_changed=bool(changes.keys()&conditions),
                source_changed=prior["source"]!=current["source"],scope="HISTORICAL_ONLY")


def packet(store,pin,doc,prior,delivery):
    ir = doc["product_ir"]
    report = verified(store.folder,doc)
    journal = joint.history(store.folder,pin,report)
    view = joint.summary(doc,pin,report,journal,delivery)
    events,damaged = for_review(store,pin,doc)
    joint.attach_records(view,events,damaged)
    prior_rows,previous = {},None
    if prior and prior.get("review_sha256"):
        try:
            parent = verified(store.folder,prior)
            old = joint.history(store.folder,doc["parent"],parent)
            previous = dict(revision=prior["revision"],pin=doc["parent"],report=parent["report_sha256"],
                            facts_changed=parent["facts_sha256"]!=report["facts_sha256"],
                            history_available=old["available"],open_findings=joint.summary(prior,doc["parent"],parent,old,
                                "PENDING")["plugin"]["open_findings"])
            for n,r in enumerate(parent["checks"],1):
                prior_rows.setdefault((r["area"],r["target"],r["metric"]),[]).append(
                    dict(id="V%03d"%n,trace=trace(prior["product_ir"],r,parent["structural_reasoning"]),
                         **{k:r[k] for k in ("status","unit","value","limit","margin","operator")}))
        except (ValueError,KeyError,TypeError,OSError):
            prior_rows.clear()
            previous = dict(pin=doc["parent"],unavailable=True)
    study = report["structural_reasoning"]
    paths = {r["target"]:r for r in study["paths"]}
    loads = {r["target"]:r for r in ir.get("loads",[])}
    ids = {key:i for i,key in enumerate(ir["sequence"],1)}
    stations = {}
    for sheet in ir["drawings"]["sheets"]:
        for c in sheet.get("cuts",[]):
            stations[c["id"]] = dict(part=sheet["part"],sheet=sheet["id"],mark=c["mark"],face=c["face"],
                step=ids[c["operation"]],connector=c["connector"],quality=[])
    for key,r in ir["quality"]["characteristics"].items():
        if r["feature"] in stations:
            stations[r["feature"]]["quality"].append(key)
    checks = []
    count = Counter((r["area"],r["target"],r["metric"]) for r in report["checks"])
    for ref,r in zip(view["checks"],report["checks"]):
        target,metric = r["target"],r["metric"]
        key = r["area"],target,metric
        old = prior_rows.get(key,[])
        before = old[0] if count[key]==len(old)==1 and old[0]["unit"]==r["unit"] and old[0]["operator"]==r["operator"] else None
        load = loads.get(target) if metric=="max_deflection" else None
        path = paths.get(target) if load else None
        focus = []
        if load:
            focus = [target,*load["supports"]]
        elif metric not in ("sliding","tipping"):
            if target in ir["parts"]:
                focus = [target]
            elif target in ir.get("connections",{}):
                focus = ir["connections"][target]["parts"]
                path = next((p for p in paths.values() if any(b["joint"]==target for b in p["branches"])),None)
        linked = [k for k,c in stations.items() if c["part"] in focus or
                  (c["connector"] and c["connector"] in ir.get("connections",{}).get(target,{}).get("fittings",[]))]
        if load:
            load = {k:v for k,v in load.items() if k not in ("alternatives",)}
            load["dimensions_mm"] = ir["parts"][target]["finished_mm"]
            load["profile"] = span_profile(load,r)
        floor = floor_view(study["stability"],target) if metric in ("tipping","sliding") else None
        cause = trace(ir,r,study)
        comparison = compare_inputs(cause,before.get("trace")) if before else None
        checks.append(dict(r,trace=cause,comparison=comparison,id=ref["id"],stage=ref["stage"],parts=focus,features=linked,load=load,
            path=path,floor=floor,before=before,notes=[x["request_id"] for x in journal["entries"]
                if ref["id"] in x["assessment"]["check_ids"]]))
    context = digest([pin,report["report_sha256"],journal.get("base_review_sha256"),journal["available"],
                      delivery,damaged,[x["digest"] for x in events],previous])
    return dict(project_id=doc["project_id"],revision=doc["revision"],revision_sha256=pin,context=context,
                report_sha256=report["report_sha256"],core_identity=calculation_identity(doc),
                base_review_sha256=journal.get("base_review_sha256"),journal_available=journal["available"],
                history=journal["entries"],open_findings=view["plugin"]["open_findings"],
                checks=checks,features=stations,events=events,damaged=damaged,previous=previous,
                stages=view["stages"],delivery=delivery,load_scope=study["scope"],
                stability_missing=study["stability"]["missing"],release="NONE")


REVIEW_TOPICS = {"calculation","curve","path","compare"}


def handoff(data,full,lesson):
    if full:
        return data
    focus = "V%03d"%lesson["step"] if lesson and lesson["topic"] in REVIEW_TOPICS else None
    result = {k:v for k,v in data.items() if k not in ("checks","events","features","history","stages")}
    result["checks"] = [r if r["id"]==focus else {k:r[k] for k in
                        ("id","stage","target","metric","status","value","limit","margin","unit","missing","notes")}
                        for r in data["checks"]]
    result["events"] = [{k:v for k,v in row.items() if k not in ("readings","findings")} for row in data["events"]]
    result["detail"] = "Use view full for the complete journal, linked features and readings."
    return result

def appendix(data,tr,e,jump,table):
    def show(x):
        if x is None:
            return "—"
        if isinstance(x,(list,dict)):
            return e(json.dumps(x,ensure_ascii=False))
        return e(x)
    out = ['<section class="proof"><p>'+tr("Calculation report","计算报告")+' · '+e(data["report_sha256"])+'</p>',
           '<small>Engine · '+e(data["core_identity"])+'　'+tr("Host journal","Agent 意见链")+' · '+show(data["base_review_sha256"])+'</small>']
    if not data["journal_available"] or data["damaged"]:
        out.append('<p class="warn">'+tr("Damaged journal or specimen evidence. Hold for recovery.",
                                        "意见链或试件记录损坏，暂停并恢复原始记录。")+'</p>')
    prior = data["previous"]
    if prior:
        out.append('<p>'+tr("Previous revision · reference only","上一版 · 仅供追溯")+' · '+e(prior["pin"])+'</p>')
        if prior.get("unavailable") or not prior.get("history_available"):
            out.append('<p class="warn">'+tr("Prior review unavailable","上版审阅资料待恢复")+'</p>')
        if prior.get("facts_changed"):
            out.append('<p class="warn">'+tr("Design inputs changed. Check the load case and assumptions again.",
                         "设计输入有变化，须重新核对工况与适用条件。")+'</p>')
        for x in prior.get("open_findings",[]):
            out.append('<p>'+tr("Prior finding · reassess separately","上一版异议 · 须另行复核")+' · '+e(x["request_id"])+' · '+e(x["outcome"])+'</p>')
    rows = []
    for i,c in enumerate(data["checks"],1):
        ident = c["id"]
        focus = '<a class="scene-link" data-calc="'+str(i)+'" href="#station">'+tr("Locate","定位")+'</a>'
        before = c["before"]
        value = show(c["value"])+' '+show(c["unit"] or "")
        if before and (before["value"],before["limit"],before["status"])!=(c["value"],c["limit"],c["status"]):
            value+='<small>'+tr("Prior result / limit","上版结果 / 限值")+' · '+show(before["value"])+' / '+show(before["limit"])+' · '+e(before["status"])+'</small>'
        info = [e(c["algorithm"] or c["area"]),show(c["source"]),show(c["assumptions"]),show(c["missing"]),show(c["action"])]
        if c["trace"]:
            info += [tr("Model inputs · physical cause unconfirmed","计算输入 · 实物原因仍待验证"),
                     show(c["trace"]["inputs"]),show(c["trace"]["origins"]),show(c["trace"]["verify"])]
        if c["comparison"]:
            info += [tr("Changes from prior inputs","与上一版的输入差异"),show(c["comparison"]["changed"])]
            if c["comparison"]["conditions_changed"]:
                info.append(tr("Conditions changed. Do not attribute the difference to geometry alone.",
                               "工况或限值已变化，不能把差异单独归因于结构。"))
        if c["load"]:
            b = c["load"]
            info += ['δ = 5WL³ / (384EI)　I = bh³ / 12',
                     'W = '+show(b["load_N"])+' N · L × b × h = '+show(b["dimensions_mm"])+' mm · E = '+show(b["modulus_MPa"])+' MPa',
                     tr("Peak estimate only. Verify load basis, joint strength and long-term behavior separately.",
                        "仅为均布载荷下简支梁峰值试算，须另核载荷依据、节点强度和长期变形。")]
        if c["path"]:
            for b in c["path"]["branches"]:
                info.append(e(" → ".join(b["route"]))+' · '+show(b["reaction_N"])+' N · '+e(b["status"]))
            info.extend([show(c["path"]["missing"]),e(data["load_scope"])])
        if c["floor"]:
            info.append(show(c["floor"]["case"]))
        for key in c["features"]:
            f = data["features"][key]
            info.append(jump("op"+str(f["step"]),e(f["part"]+' · '+f["sheet"]+' / '+f["mark"]+' · '+f["face"]))+
                        '　'+jump("q"+str(f["step"]),tr("Inspection","检验")) if f["quality"] else e(key))
        rows.append(['<b id="calc'+ident+'">'+ident+'</b> '+focus+'<small>'+e(c["stage"])+'</small>',
                     e(c["target"])+' · '+e(c["metric"])+'<details><summary>'+tr("Evidence","依据与工序")+'</summary>'+
                     '<br>'.join(x for x in info if x not in ("—","[]","{}"))+'</details>',value,
                     show(c["operator"] or "")+' '+show(c["limit"])+'<small>'+tr("Margin","余量")+' '+show(c["margin"])+'</small>',
                     '<b class="'+('hold' if c["status"]=="FAIL" else '')+'">'+e(c["status"])+'</b><small>'+
                     ' · '.join(jump("note"+str(i),e(x["request_id"])) for i,x in enumerate(data["history"]) if ident in x["assessment"]["check_ids"])+'</small>'])
    out.append(table([tr("Check","检查项"),tr("Object / evidence","对象与依据"),tr("Result","结果"),tr("Limit","限值"),tr("Check / Agent","计算 / Agent")],rows))
    out.append('<h3>'+tr("Plugin · stage actions","插件 · 各阶段处理建议")+'</h3>')
    out.append(table([tr("Stage","阶段"),tr("Action","下一步"),tr("Host","Agent 意见"),tr("Issues","未决")],
                     [[e(stage),e(row["next_action"]),show(row["host"]),show(row["issues"]+row["unresolved"])] for stage,row in data["stages"].items()]))
    out.append('<h3>'+tr("Agent · advisory history","Agent · 意见与复议历史")+'</h3>')
    if not data["history"]:
        out.append('<p>'+tr("No verified opinion available","暂无可核实的意见")+'</p>')
    unresolved = {x["finding_sha256"] for x in data["open_findings"]}
    for i,row in enumerate(data["history"]):
        a = row["assessment"]
        refs = ' '.join(jump('calc'+k,e(k)) for k in a["check_ids"])
        if row["sha256"] in unresolved:
            refs += ' <b class="hold">'+tr("Open · owner to confirm","未结 · 待确认责任人")+'</b>'
        elif a["outcome"]=="DISCUSS":
            refs += ' '+tr("Rechecked","已复核")
        out.append('<article id="note'+str(i)+'"><b>'+e(row["request_id"]+' · '+row["stage"]+' · '+a["outcome"])+'</b> '+refs+
                   '<p>'+e(a["requirements"])+' · '+e(a["usability"])+' · '+e(a["risks"])+'</p>'+
                   ('<p>'+tr("Rechecked by","复核人")+' · '+e(a["recheck"]["owner"])+' · '+e(a["recheck"]["basis"])+'<small>↳ '+e(a["recheck"]["finding_sha256"])+'</small></p>' if a.get("recheck") else '')+
                   '<small>'+e(row["created"]+' · '+row["sha256"])+'</small></article>')
    out.append('<h3>'+tr("Specimens · recorded events","试件 · 同版记录")+'</h3>')
    if not data["events"]:
        out.append('<p class="warn">'+tr("No verified readings. Do not infer completion.","无可核实读数，不能据此认定已检或完工。")+'</p>')
    steps = {k:f["step"] for f in data["features"].values() for k in f["quality"]}
    for event in data["events"]:
        out.append('<p>'+e(event["case"]+' · '+event["specimen"]+' · '+event["mode"]+' · #'+str(event["event"])+' · '+event["status"])+'</p>')
        out.append(table([tr("Characteristic","检验项"),tr("Reading","读数"),tr("Error bound","误差界 mm"),tr("Result","判定")],
            [[jump("q"+str(steps[key]),e(key)) if key in steps else e(key),show(r.get("value")),show(r.get("error_mm")),show(r["status"])] for key,r in event["readings"].items()]))
        out.append('<small>'+e(event["digest"])+'</small>')
    return ''.join(out)+'</section>'
