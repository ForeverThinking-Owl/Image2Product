"""Read-only engineering comparisons. This renderer never runs a solver or authorizes an edit."""
import hashlib
import json
import os
from library import calculation_identity
from html import escape

from calculation_view import digest, verified, trace
from library import atomic, read, require


def geometry(ir,report):
    loads = ir.get("loads",[])
    stresses = [r["stress_MPa"] for r in loads if r.get("stress_MPa") is not None]
    return dict(report_sha256=report["report_sha256"],envelope=ir.get("envelope_mm"),
                clear_height_mm=ir.get("clear_height_mm"),
                bending_MPa=max(stresses) if stresses and len(stresses)==len(loads) else None,
                load_scope=sorted({x.get("boundary","") for x in loads}),
                missing=report["structural_reasoning"]["missing"],
                parts=[dict(id=k,origin=p["origin_mm"],size=p["size_mm"],material=p["material"]["id"])
                       for k,p in ir["parts"].items()] if len(ir.get("parts",{}))<=96 else [])


CSS = """
*{box-sizing:border-box}body{margin:0;background:#f1f5f4;color:#153c40;font:15px/1.6 system-ui,'Microsoft YaHei',sans-serif;overflow-wrap:anywhere}
main{max-width:1140px;margin:auto;padding:clamp(12px,3vw,36px)}header,section{border-radius:16px;margin:0 0 16px;padding:clamp(16px,3vw,28px)}
section{background:#fff;border:1px solid #d7e3df}header{background:#103f41;color:white}
header a,header small{color:#a6e9d2}header h1{font-size:clamp(24px,3vw,36px);letter-spacing:-.025em;margin:.3em 0}
h2,h3,p,figure{margin:0 0 10px}h2{font-size:21px}h3{font-size:17px}
small{display:block;color:#536865}a{color:#086c62;text-underline-offset:3px;font-weight:650}
nav{display:flex;flex-wrap:wrap;gap:15px;padding-top:10px}b{font-weight:680}summary{cursor:pointer;font-weight:650}
.warn,.ok{background:#fff1e4;border-left:4px solid #b85326;padding:12px 14px;margin:10px 0;color:#7b3115}
.ok{background:#e6f5ee;border-color:#0b7764;color:#10584c}article{border-top:1px solid #d3e0dd;padding:16px 0}
details{padding:9px 0}code{font-size:12px;white-space:normal;user-select:all}
.scroll{overflow:auto;margin:10px 0}table{border-collapse:collapse;width:100%;text-align:right;font-variant-numeric:tabular-nums}
td,th{padding:8px;border-bottom:1px solid #e0eae7;vertical-align:top;min-width:76px}td:first-child,th:first-child{text-align:left}
th{font-size:13px;background:#eef4f2;color:#496662}td:last-child{max-width:360px}
.tabs{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.tabs>input{position:absolute;opacity:0;width:1px;height:1px}
label{padding:9px 16px;border-radius:8px;border:1px solid #95bab1;font-weight:650;cursor:pointer}
input:checked+label{color:white;background:#096659}input:focus-visible+label{outline:3px solid #cd6124}
.option{order:2;flex:1 0 100%;min-width:0;display:none}input:checked+label+.option{display:block}
.plans{display:grid;grid-template-columns:1fr 1fr;gap:10px}figure{background:#f2f7f5;border-radius:12px;padding:12px;text-align:center}
svg{display:block;width:100%;max-height:220px}figcaption{font-size:14px}
.tag{color:#096659;font-weight:680}.risk{color:#a1401c}
@media(max-width:610px){.plans{grid-template-columns:1fr}td,th{font-size:13px}main{padding:8px}}
@media print{body,header{color:#143a3b;background:white}nav,label{display:none}header small{color:inherit}
section,header{padding:9px}.option{display:block;break-before:page}.scroll{overflow:visible}table{table-layout:fixed;font-size:11px}}
"""


def e(value):
    if value is None:
        return "—"
    if isinstance(value,float):
        value = f"{value:.8f}".rstrip("0").rstrip(".")
    elif isinstance(value,(list,dict)):
        value = json.dumps(value,ensure_ascii=False,sort_keys=True)
    return escape(str(value))


def table(head,rows):
    return ('<div class="scroll"><table><thead><tr>'+''.join('<th>'+e(h)+'</th>' for h in head)+
            '</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+val+'</td>' for val in r)+'</tr>' for r in rows)+
            '</tbody></table></div>')


def elevation(record,span,caption,t):
    """Project the replayed boxes on XZ at one scale, without creating manufacturing geometry."""
    out = ['<figure><b>'+caption+'</b><svg viewBox="0 0 400 220" role="img" aria-label="'+caption+'">']
    box = record["envelope"]
    scale = min(365/span[0],190/span[1])
    left = 200-box["x"]*scale/2
    for p in sorted(record["parts"],key=lambda r:-r["origin"]["y"]):
        o,d = p["origin"],p["size"]
        color = '#d78a4b' if d["z"]<d["x"] else '#4a9a90'
        x,y = left+o["x"]*scale,207-(o["z"]+d["z"])*scale
        out.append(f'<rect x="{x:.3f}" y="{y:.3f}" width="{d["x"]*scale:.3f}" height="{d["z"]*scale:.3f}" '+
                   f'fill="{color}" stroke="#284c4a" stroke-width="1"><title>'+e(p["id"])+' · '+e(p["material"])+'</title></rect>')
    return ''.join(out)+'</svg><figcaption>'+t('Front · envelope','正视 · 外形')+'　'+' × '.join(e(box[k]) for k in 'xyz')+' mm</figcaption></figure>'


def difference(key, before, after):
    if key == "cost":
        from decimal import Decimal
        return Decimal(str(after)) - Decimal(str(before))
    return after - before


def rationale(data):
    """Explain the existing Core decision without making a second selection."""
    from decimal import Decimal
    rows = data["candidates"]
    winner = next((c for c in rows if c["id"]==data["selected"]),None)
    if not winner:
        return dict(reason=data["convergence"]["stop"],missing=data.get("missing",[]),
                    locked=sorted({k for r in rows if r.get("reason","").startswith("Locked field ")
                                   for k in r["reason"][13:].split(", ")}))
    metrics = winner["metrics"]
    points = metrics.get("score",{}).get("components",{})
    a = data["baseline"]
    result = dict(reason="WEIGHTED_GAIN" if points else "OBJECTIVE_GAIN",
                  favorable=[k for k in points if points[k]>50],
                  adverse=[k for k in points if points[k]<50],
                  unmeasured=[k for k in ("cost","net_yield","reserve_N","stability_margin_mm","clearance_mm")
                              if metrics.get(k) is None or a.get(k) is None],
                  rechecked=[x["check"] for x in winner.get("rechecked",[])],
                  needs_confirmation=sorted(winner["changes"]))
    other = max((c for c in rows if c["id"]!=winner["id"] and c["status"] in ("IMPROVED","NO_GAIN")),
                key=lambda r:Decimal(r["improvement"]),default=None)
    if other:
        result["alternative"] = dict(id=other["id"],report_sha256=other["report_sha256"],
                                    gain=other["improvement"],gap=str(Decimal(winner["improvement"])-Decimal(other["improvement"])))
    return result


def inverse_view(data,t,patch):
    inv = data.get("inverse")
    if not inv or not (inv["panels"] or inv["joints"] or inv["checked_options"]):
        return ""
    method = {"GRID":t("Full grid","离散穷举"),"ADAPTIVE":t("Adaptive rounds","分轮搜索"),
              "AUTOMATIC":t("Automatic trials","自动试算")}.get(inv["method"],e(inv["method"]))
    out = ['<section><h2>'+t("Sizing from constraints","由约束反推尺寸")+' · '+method+'</h2>']
    if inv["panels"]:
        out.append('<p>'+t("Change one variable at a time. Hold total load per span, modulus and the remaining dimensions fixed. "
                          "Recheck stock, self-weight and all interfaces after sizing.",
                          "每次只变一个参数，固定每跨总载荷、弹性模量及其余尺寸。选材或改尺后须重核自重、实际规格和全部接口。")+'</p>')
        out.append(table([t("Part","板件"),t("Total N","总载荷 N"),t("E MPa","模量 MPa"),t("Limit mm","挠度限值 mm"),
                          t("Min thickness mm","理论最小厚度 mm"),t("Max span mm","理论最大跨度 mm")],
                         [[e(p[k]) for k in ("target","load_N","modulus_MPa","allowance_mm","min_thickness_mm","max_span_mm")]
                          for p in inv["panels"]]))
    layout = inv["layout"]
    if layout:
        out.append('<p>'+t("Equal bays · minimum interior supports for bending","等跨试算 · 仅按挠度所需中撑至少")+
                   ' '+e(layout["min_interior_by_bending"])+t(" · trial span (mm) "," 道 · 试算净跨 (mm) ")+e(layout.get("bay_mm"))+
                   t(" · upright start X (mm) "," · 中撑起始 X (mm) ")+e(layout.get("upright_start_x_mm"))+'</p>')
        out.append('<small>'+t("Unverified layout. Confirm access, bearings and installation in the checked alternatives.",
                               "布置为推算值。须对照下方实际验算组合，核对净空、支承及安装路径。")+'</small>')
    if inv["joints"]:
        out.append('<h3>'+t("Reaction bounds","连接反力下界")+'</h3>')
        out.append(table([t("Joint","节点"),t("Reaction N","反力 N"),t("Rating N","单件额定 N"),
                          t("Min count by force","仅按合力的数量下界"),t("Balanced pair Y (mm)","等反力点对 Y (mm)")],
                         [[e(j["joint"]),e(j["reaction_N"]),e(j["capacity_N"]),e(j["min_count_by_force"]),
                           e((j["reaction_only"] or {}).get("balanced_y_mm"))] for j in inv["joints"]]))
        out.append('<small>'+t("Fixed pitch, vertical reactions only. Check external demands, edge distances and bore conflicts. "
                               "These coordinates are not drilling instructions.",
                               "仅按固定孔距分配竖向反力，另核外部需求、边距和孔位冲突。不得按此坐标制孔。")+'</small>')
    if "matched_joint_rating" in inv["missing"]:
        out.append('<p class="warn">'+t("Some joints lack a matching stock and fitting rating. No count bound for those joints.",
                   "部分连接缺少与板材和五金匹配的额定承载依据，无法据此反推数量。")+'</p>')
    if inv["checked_options"]:
        rows = {r["id"]:r for r in data["candidates"]}
        out.append('<h3>'+t("Rechecked combinations","已复算组合")+'</h3>')
        out.append(table([t("Trial","方案"),t("Changes","联动参数"),t("Bays","跨数"),t("Span mm","最大净跨 mm"),t("Peak mm","挠度 mm"),
                          t("Clearance margin mm","净空余量 mm"),t("Cost","成本")],
                         [[e(r["id"]),patch(rows[r["id"]])]+[e(r[k]) for k in ("bays","max_span_mm","deflection","clearance_mm")]+
                           [e(r["cost"])+' '+e(r.get("currency") or "")] for r in inv["checked_options"]]))
        out.append('<small>'+t("Use each row as a set. A dash indicates missing or inapplicable data. Open checks still apply.",
                               "每行是完整组合，不能跨行拼接。横线表示无数据或不适用，未决检查仍需处理。")+'</small>')
    return ''.join(out)+'</section>'


def render(doc,pin,report,data):
    zh = any("\u4e00"<=c<="\u9fff" for c in doc["brief"])
    def t(en,cn):
        return cn if zh else en
    terms = {
        "deflection":"最大挠度 mm","max_deflection":"挠度","bending_MPa":"弯曲应力估计 MPa",
        "max_span_mm":"最大跨度 mm","margin_mm":"挠度余量 mm","parts":"板件数","features":"加工特征数",
        "hardware":"五金数","cost":"成本","net_yield":"净出材率","reserve_N":"节点承载余量 N",
        "clearance_mm":"净空约束余量 mm","clear_height_mm":"净高 mm","stability_margin_mm":"抗倾覆余量 mm",
        "bays":"分跨数","open_fit_count":"未决配合数","balanced":"综合评分","post_mm":"立柱",
        "width_mm":"宽度 mm","depth_mm":"深度 mm","height_mm":"高度 mm","thickness_mm":"板厚 mm",
        "interior_supports":"内部支撑数","divider_mount":"层板连接方式","joint_rules":"连接五金",
        "floor_contacts_mm":"支承点 mm","material":"材料","missing_prices":"缺少价格","inspection_limits":"缺少检验限值",
        "stability":"稳定性工况","matched_joint_rating":"配套五金额定承载","tipping":"抗倾覆","sliding":"抗滑移",
        "distributed_joint_force":"节点受力","stability_margin":"稳定性余量","min_clear_width_mm":"最小净宽",
        "min_clear_height_mm":"最小净高","budget":"预算","complete_prices":"完整报价","load_N":"总载 N",
        "span_mm":"跨度 mm","modulus_MPa":"弹性模量 MPa","supports":"支承","mass_kg":"质量 kg",
        "REVIEW_CONTACTS":"复核支承点","REDUCE_DEFLECTION":"降低挠度","CHANGE_FITTINGS":"复核连接",
        "REVIEW_SLIDING":"复核抗滑条件","RESTORE_CLEARANCE":"恢复净空","REDUCE_COST":"控制成本",
        "COMPARE_TRADEOFFS":"比较综合取舍","COMPLETE_SERVICE_INPUTS":"补充载荷依据",
        "CONSTRAINTS_MET":"已复核原失败项","NO_GAIN":"未获得进一步改善","ROUND_LIMIT":"达到轮次上限",
        "NEEDS_INPUT":"缺少依据","NEEDS_CHOICES":"缺少可比较的选项","EXHAUSTED":"已试完当前范围",
        "BELOW_MIN_GAIN":"增益低于门槛","NO_FEASIBLE_CHANGE":"未找到可行修改","OUTSIDE_SCOPE":"超出授权范围",
        "Failed engineering check":"复算仍有失败项","Design requirement unmet":"未满足设计约束",
        "Missing structural evidence":"缺少结构计算依据","Repeated optimized design":"重复已尝试的方案",
        "Lost a failed check during recalculation":"未覆盖原失败项","Missing objective":"目标缺少可比数据",
        "verified_base_path":"通往支承面的路径","review_friction_and_horizontal_loads":"接触摩擦和水平载荷",
        "total_load_N":"含自重总载","deflection_limit_mm":"挠度限值 mm","service_model":"载荷模型",
        "joint_service":"节点受力依据"}
    def name(key):
        return e(terms.get(key,key) if zh else str(key).replace("_"," "))
    def labels(keys):
        return " · ".join(name(k) for k in keys)
    def patch(row):
        return "　".join(name(k)+' '+e(row["from"].get(k))+' → '+e(v) for k,v in sorted(row["changes"].items()))
    def fmt(k,v):
        return e(100*v)+'%' if k=="net_yield" and v is not None else e(v)
    def delta(k,a,b):
        if a is None or b is None:
            return '—'
        d=difference(k,a,b)
        return ('+' if d>0 else '')+(e(100*d)+t(" pp"," 个百分点") if k=="net_yield" else e(d))
    def verdict(c):
        if c["id"]==selected:
            return t("Review first","优先复核")
        if c["status"]=="REJECTED":
            if c["reason"].startswith("Locked field "):
                return t("Locked · ","已锁定 · ")+labels(c["reason"][13:].split(", "))
            return name(c["reason"])
        if c["status"]=="NO_GAIN":
            return t("No positive gain","目标未改善")
        if c.get("pareto") is False:
            return t("Dominated on weighted criteria","加权指标中存在更优组合")
        if selected:
            if c["improvement"]==winner["improvement"]:
                return t("Equal gain · tie break","同等增益 · 按改动数及固定顺序择一")
            if float(c["improvement"])>float(winner["improvement"]):
                return t("Increment below threshold","新增收益未达门槛")
            return t("Smaller objective gain","目标增益较小")
        return name(data["convergence"]["stop"])

    base = data.get("baseline",{})
    rows = data["candidates"]
    selected = data["selected"]
    winner = next((r for r in rows if r["id"]==selected),None)
    replay = data.get("replay",{})
    ir = doc["product_ir"]
    before = geometry(ir,report)
    why = rationale(data)
    weights = data.get("weights",{})
    failed = [(i,r) for i,r in enumerate(report["checks"],1) if r["status"]=="FAIL"]
    title = t("Engineering alternatives","修正方案审阅")
    body = ['<!doctype html><html lang="'+('zh-CN' if zh else 'en')+'"><head><meta charset="utf-8">'+
            '<meta name="viewport" content="width=device-width, initial-scale=1">'+
            """<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">"""+
            '<title>'+title+'</title><style>'+CSS+'</style></head><body><main><header><small>IMAGE2PROJECT　 /　 R'+
            e(doc["revision"])+'　 /　 '+e(doc["project_id"])+'</small><h1>'+title+'</h1><p>'+e(doc["brief"])+'</p>'+
            '<p>'+name(data["strategy"])+'　 · 　'+name(data["objective"])+'　 · 　'+t("Trials","候选")+' '+str(len(rows))+
            '　 · 　'+t("Rejected","淘汰")+' '+str(sum(r["status"]=="REJECTED" for r in rows))+'</p>'+
            '<nav><a href="#why">'+t("Diagnosis","失败追溯")+'</a><a href="#options">'+t("Comparison","复算对比")+
            '</a><a href="#ledger">'+t("All trials","全部试算")+'</a></nav></header><section id="why">']
    if winner:
        body.append('<h2>'+t("Review first · ","建议优先复核 · ")+e(selected)+'</h2><div class="ok">'+patch(winner)+'</div>')
        m=winner["metrics"]
        if m.get("score"):
            body.append('<p>'+t("Relative score","相对综合分")+'　50 → <b>'+e(m["score"]["points"])+'</b>　'+
                        t("Higher is preferred under these weights.","分数越高，越符合本次权重偏好。")+'</p>')
        else:
            body.append('<p>'+name(data["objective"])+'　'+fmt(data["objective"],base[data["objective"]])+
                        ' → '+fmt(data["objective"],m[data["objective"]])+'</p>')
        if why["favorable"]:
            body.append('<p><b>'+t("Improves","改善项")+'</b>　'+labels(why["favorable"])+'</p>')
        if why["adverse"]:
            body.append('<p><b>'+t("Trade-offs","付出的代价")+'</b>　'+labels(why["adverse"])+'</p>')
        if why["unmeasured"]:
            body.append('<p>'+t("No comparable evidence","缺少可比依据")+'　'+labels(why["unmeasured"])+'</p>')
        if "alternative" in why:
            alt = why["alternative"]
            row = next(x for x in rows if x["id"]==alt["id"])
            if float(alt["gap"])>0 and m.get("score"):
                body.append('<p>'+t("Compared with ","对比 ")+e(alt["id"])+'（'+patch(row)+'）'+
                            t(" · score lead ","，综合分高出 ")+e(float(alt["gap"]))+t(" points."," 分。")+'</p>')
            elif not float(alt["gap"]):
                body.append('<p>'+t("Equal gain · confirm preference with ","与以下方案增益相同，请确认偏好 · ")+e(alt["id"])+'</p>')
        for proof in winner.get("rechecked",[]):
            body.append('<p>'+e(proof["check"])+' · '+e(proof["target"])+' · '+name(proof["metric"])+'　'+
                        e(proof["before"])+' → <b>'+e(proof["after"])+'</b> '+e(proof["unit"] or '')+
                        '　'+t("Limit","限值")+' '+e(proof["limit"])+'</p>')
        body.append('<small>'+t("Review the impact on access, weight and interfaces. Confirm authority before any change.",
                    "须复核通道、载荷及接口影响。改变外形或增加支撑均需确认使用要求与修改权限。")+'</small>')
    else:
        body.append('<h2>'+t("Keep this revision","保留现版，暂无推荐")+'</h2><p>'+name(data["convergence"]["stop"])+
                    (' · '+labels(data["missing"]) if data["missing"] else '')+'</p>')
        if why["locked"]:
            body.append('<p>'+t("Locked inputs","锁定输入")+'　'+labels(why["locked"])+'</p>')
        if data["strategy"]=="REVIEW_CONTACTS" and not rows:
            body.append('<p>'+t("Obtain verified contact alternatives and recheck every load case. Preserve other failures.",
                        "请取得真实支承点备选组合，逐个复核全部工况。其他超限仍须独立处理。")+'</p>')
    body.append('<div class="warn">'+t("Independent study only. No manufacturing release. Check the live journal and actual specimens separately.",
                "本页为独立试算快照，未放行生产。须另核当前异议、试件记录和未决依据。")+'</div>')
    for i,r in failed:
        cause = trace(ir,r,report["structural_reasoning"])
        body.append('<article><h3>V%03d · '%i+e(r["target"])+' · '+name(r["metric"])+'</h3><p class="risk">'+
                    t("Failed","未通过")+'　'+e(r["value"])+' '+e(r["unit"] or '')+
                    '　'+t("Required","要求")+' '+e(r["operator"] or '')+' '+e(r["limit"])+
                    '　'+t("Margin","余量")+' '+e(r["margin"])+'</p>')
        if cause:
            inputs = cause["inputs"]
            body.append('<p>'+'　'.join(name(k)+' '+e(v) for k,v in inputs.items() if k not in ("boundary","limit") and v is not None)+'</p>')
            hints = {"max_deflection":"先核对跨度、厚度和材料方向。可比较分跨或调整截面，注意内部净空和连接数量。",
                     "tipping":"核对重心、外力高度和真实接触多边形。仅比较有依据的支承点组合。",
                     "sliding":"先核对摩擦系数和水平载荷。扩大支承范围不能单独解决滑移。",
                     "distributed_joint_force":"核对额定承载、两侧板材和各点反力。仅试算有匹配依据的五金。"}
            body.append('<p>'+e(t(cause["verify"],hints.get(r["metric"],cause["verify"])))+'</p>')
        body.append('<small>'+t("Source","依据")+'　'+e(r.get("source"))+'　'+e(r.get("action") or '')+'</small></article>')
    body.append('</section>'+inverse_view(data,t,patch)+'<section id="options"><h2>'+t("Core replay","Core 独立复算")+'</h2>')
    if weights:
        body.append('<p>'+t("Weights","权重")+'　'+'　'.join(name(k)+' × '+str(v) for k,v in sorted(weights.items()))+'</p>')
    if data["objective"]=="balanced" and rows:
        body.append('<small>'+t("After hard checks, Core takes the weighted mean of component scores relative to 50. Missing costs or ratings are not savings or strength evidence.",
                    "先检查硬约束，再按权重汇总 Core 分项分，原方案为 50 分。缺少报价或额定值时不能推断节约成本或强度满足。")+'</small>')
    if not replay:
        body.append('<p>'+t("No eligible alternatives to replay. Do not invent limits, prices or ratings.",
                    "没有可进入复核的方案。请补齐必要数据或调整允许范围，不能假设限值、价格或承载。")+'</p>')
    else:
        body.append('<p>'+t("Check the highlighted result against the same baseline. Unknown data are shown as a dash.",
                    "切换候选，对照同一个原方案。横线表示缺少数据，不计作零。")+'</p>')
    body.append('<div class="tabs">')
    choices = sorted((r for r in rows if r["id"] in replay),key=lambda r:r["id"]!=selected)
    for j,c in enumerate(choices):
        key = c["id"]
        fresh = replay[key]
        m = c["metrics"]
        body.append(f'<input type="radio" name="trial" id="opt{j}"'+(' checked' if not j else '')+
                    f'><label for="opt{j}">'+e(key)+' · '+verdict(c)+'</label><article class="option"><h3>'+e(key)+'　'+patch(c)+'</h3>')
        if before["parts"] and fresh["parts"]:
            span = [max(x["envelope"][k] for x in (before,fresh)) for k in "xz"]
            body.append('<div class="plans">'+elevation(before,span,t("Current","原方案"),t)+elevation(fresh,span,e(key),t)+'</div>')
        a,b = dict(base,**before),dict(m,**fresh)
        a["parts"],b["parts"] = base["parts"],m["parts"]
        keys = ("deflection","margin_mm","max_span_mm","bays","clear_height_mm","clearance_mm","bending_MPa",
                "stability_margin_mm","reserve_N","net_yield","parts","features","hardware","open_fit_count","cost")
        body.append(table([t("Metric","指标"),t("Original","原方案"),key,t("Change","变化"),t("Points","分项分")],
                     [[name(k)+(' '+e(m.get("currency") or '') if k=="cost" else ''),fmt(k,a.get(k)),fmt(k,b.get(k)),
                       delta(k,a.get(k),b.get(k)),e(m.get("score",{}).get("components",{}).get(k))] for k in keys]))
        if b.get("bays",1)>1:
            body.append('<p>'+t("Each bay carries the full specified load independently. Check uprights, actual weight and floor contact.",
                        "按每跨分别承受全部指定载荷试算。仍须核对立板、实际自重和地面接触。")+'</p>')
        body.append('<small>'+t("Bending stress is an estimate. Strength requires allowables. Stock basis","应力为估计值，强度核验另需许用值。排料依据")+' · '+e(m["stock_basis"])+'</small>')
        gaps = sorted(set(fresh["missing"]+m["blocking"]))
        if gaps:
            body.append('<div class="warn">'+t("Still open","仍待核实")+'　'+labels(gaps)+'</div>')
        body.append('<small>'+t("Reproduced report","复算报告")+' <code>'+e(c["report_sha256"])+'</code></small></article>')
    body.append('</div></section><section id="ledger"><h2>'+t("All alternatives","全部试算与淘汰依据")+'</h2>')
    for c in rows:
        outcome = verdict(c)
        body.append('<details><summary>'+e(c["id"])+' · '+outcome+'　'+patch(c)+'</summary>')
        m=c.get("metrics",{})
        if c.get("rechecked"):
            body.append('<small>'+t("Rechecked","已复核")+'　'+
                        ' · '.join(e(x["check"])+' '+e(x["before"])+' → '+e(x["after"])+' '+e(x["unit"] or '')
                                   for x in c["rechecked"])+'</small>')
        if m:
            body.append('<p>'+'　'.join(name(k)+' '+fmt(k,m.get(k)) for k in dict.fromkeys([*weights,"deflection","cost","reserve_N","stability_margin_mm"]))+'</p>')
            if m.get("score"):
                body.append('<p>'+name("balanced")+' '+e(m["score"]["points"])+'</p>')
        for x in c.get("failed_checks",[]):
            body.append('<p class="risk">'+e(x["id"])+' · '+e(x["target"])+'　'+name(x["metric"])+'　'+e(x.get("value"))+
                        '　'+t("Required","要求")+' '+e(x.get("operator",""))+' '+e(x.get("limit"))+' '+e(x.get("unit",""))+'</p>')
        if c.get("missing"):
            body.append('<p>'+labels(c["missing"])+'</p>')
        body.append('<small>R'+e(c["round"])+' · '+e(c["method"])+' · '+e(c["parent"])+'　<code>'+
                    e(c.get("report_sha256") or t("No retained report","未留存可核对的报告"))+'</code></small></details>')
    body.append('<p>'+t("Stop","停止原因")+'　'+name(data["convergence"]["stop"])+'</p></section>')
    for key,val in (("Revision",pin),("Core",calculation_identity(doc)),("Report",report["report_sha256"]),("Study",data["study_sha256"])):
        body.append('<small>'+key+'　<code>'+e(val)+'</code></small>')
    return (''.join(body)+'</main></body></html>').encode()


def snapshot(store,pin,doc,data):
    archived = json.loads(read(store.folder/pin/"project.json",pin))
    require(archived["project_id"]==doc["project_id"]==store.folder.name and
            archived["revision"]==doc["revision"] and archived["review_sha256"]==doc["review_sha256"])
    doc = archived
    data = json.loads(json.dumps(data,sort_keys=True,allow_nan=False))
    require(digest({k:v for k,v in data.items() if k!="comparison_sha256"})==data["comparison_sha256"])
    report = verified(store.folder,doc)
    require(report["report_sha256"]==data["baseline_sha256"])
    rows = {r["id"]:r for r in data["candidates"]}
    require(len(rows)==len(data["candidates"]))
    replay = data.get("replay",{})
    for key,proof in replay.items():
        row = rows[key]
        require(row["status"] in ("IMPROVED","NO_GAIN") and proof["report_sha256"]==row["report_sha256"]==row["metrics"]["report_sha256"])
    if data["selected"]:
        require(data["selected"] in replay and rows[data["selected"]]["status"]=="IMPROVED")
    page = render(doc,pin,report,data)
    sha = hashlib.sha256(page).hexdigest()
    path = store.folder/("decision-"+sha+".html")
    if not os.path.lexists(path):
        atomic(path,page)
    read(path,sha)
    return path,sha
