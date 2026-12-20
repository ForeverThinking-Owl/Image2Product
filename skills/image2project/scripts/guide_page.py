"""A portable, script-free project overview. Links stay inside the local project."""
from html import escape
import construction_view
from display import format_number

STYLE = """
*{box-sizing:border-box}body{margin:0;background:#f2f4f1;color:#163a38;font:16px/1.55 system-ui,sans-serif}
main{max-width:1120px;margin:auto;padding:clamp(14px,4vw,54px)}header,section,article{border-radius:16px;padding:clamp(16px,3vw,30px)}
header{background:#103c3b;color:white;display:flex;align-items:center;justify-content:space-between;gap:12px}
svg{width:27%;height:180px}g{fill:#e4cfaa;stroke:#5f584a}polygon:first-of-type{fill:#c0a47c}polygon:last-child{fill:#fff0d1}
@media(max-width:620px){header{display:block}svg{width:100%;height:140px}}
header small{color:#a7dec9;letter-spacing:.1em}h1{font-size:clamp(26px,4vw,42px);line-height:1.1}
section,article{background:white;border:1px solid #dbe5de;margin-top:16px}h1,h2,p{margin:.35em 0}h2{font-size:1.1rem}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(205px,100%),1fr));gap:0 16px}
nav{display:flex;flex-wrap:wrap;gap:9px;margin:16px 0 0}a{color:#145144;background:#eaf3ed;border-radius:8px;text-decoration:none;padding:9px 14px;font-weight:600}
a:first-child, a:hover{color:white;background:#0e6c57}strong{font-size:22px}small,footer{color:#4d6762}
label{display:block;padding:9px 0;border-bottom:1px solid #eee}label:last-child{border:0}
.BLOCK,.INVALID,.FAILED{color:#a13520}.VERIFY,.REVIEW{color:#94540f}.VERIFIED,.CLEAR{color:#12674e}
code{user-select:all}footer{padding:20px 0}span{font-weight:600}body{overflow-wrap:anywhere}
@media print{header{background:white;color:#103c3b}nav{display:none}section,article{break-inside:avoid}}
"""


def text(v):
    if isinstance(v,list):
        return ", ".join(map(text,v)) or "None"
    if type(v) in (int,float):
        return format_number(v)
    return escape(str(v)) if v is not None else "Pending"


def display_value(v):
    return text(round(v,4) if type(v) is float else v)


def review_label(code):
    labels = {"REVIEW_REQUIRED":"需要复核 · Review required",
              "DESIGN_REVISION_REQUIRED":"需要修改设计 · Design revision required",
              "PRIOR_GOAL_REVIEW":"原方案目标待复核 · Review prior goal",
              "CHECK_OPENING":"开口需检查 · Check opening",
              "COVER_SPAN":"顶罩覆盖不足 · Incomplete cover",
              "JOINT_REVIEW":"连接待修正 · Check joint",
              "CONTOUR_DEVIATION":"外轮廓偏差 · Contour deviation",
              "GOAL_NOT_MET":"未满足目标 · Goal not met",
              "MET":"已满足 · Met","NOT_MET":"未满足 · Not met"}
    return '<span title="'+text(code)+'">'+labels.get(code,text(code))+'</span>'


def solid_review(review):
    if not review:
        return "<p>设计版本快照，请在本地工作区查看本版实体审核。 · Design snapshot. Open this revision in the workspace for solid review.</p>"
    lines = ["<h2>实体审核 · Solid review</h2><b>"+review_label(review["status"])+"</b>",
             ("<p>宿主已提交对照说明 · Host comparison recorded</p>" if review.get("visual")=="HOST_COMPARED"
              else "<p>造型待宿主对照 · Host comparison pending</p>")]
    if review.get("visual_risks"):
        lines.append("<p>造型差异待核验 · Check shape differences · "+escape(", ".join(sorted(review["visual_risks"])))+"</p>")
    if not review["source_bound"]:
        lines.append("<p>原图摘要未绑定 · No source digest</p>")
    for issue in review["findings"]:
        ids = [issue[k] for k in ("joint","goal","feature") if issue.get(k)]+issue.get("parts",[])
        detail = " · "+display_value(issue["gap_mm"])+" mm" if "gap_mm" in issue else ""
        lines.append('<p class="BLOCK">'+review_label(issue["code"])+" "+text(" / ".join(ids))+detail+"</p>")
    if review.get("incomplete_contours"):
        lines.append("<p>外轮廓采样不完整，需对照原图 · Incomplete contour samples · "+
                     text(", ".join(review["incomplete_contours"]))+"</p>")
    if review.get("capacity"):
        capacity = review["capacity"]
        lines.append("<p>抽箱名义容积（不含托盘） · Boxes only · "+display_value(capacity["storage_only_litres"])+" L</p>")
        if "change_litres" in capacity:
            lines.append("<p>抽箱容积变化 · Box volume change · "+display_value(capacity["change_litres"])+" L</p>")
    for g in review["prior_goals"]:
        lines.append("<p>原目标 · Prior goal "+text(g["id"])+" · "+text(g["label"])+" · "+display_value(g["value"])+" → "+
                     display_value(g["actual"])+" · "+review_label(g["status"])+"</p>")
    lines.append("<p>待核验 · Pending · "+text(len(review["pending"]))+"</p>")
    if review["changes"]:
        lines.append("<p>实际变更零件 · Changed parts · "+text(", ".join(review["changes"]["changed_parts"]))+"</p>")
    return "".join(lines)


def page(r,links,arrangement,target=None,construction=None):
    g = r["guide"]
    audit = r.get("audit",{})
    counts = r["counts"]
    size = r.get("envelope_mm")
    dims = " × ".join(display_value(size[k]) for k in "xyz")+" mm" if size else "Geometry pending"
    out = ['<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
           '<title>项目概览 · Project overview · R'+text(r["revision"])+'</title><style>'+STYLE+'</style><body><main>',
           '<header><div><small>IMAGE2PROJECT &nbsp; / &nbsp; R'+text(r["revision"])+' &nbsp; / &nbsp; '+text(r["state"])+'</small>',
           '<h1>'+dims+'</h1><p>宽 × 深 × 高 · Width × depth × height</p><p>'+text(counts["parts"])+' parts · '+text(counts["connections"])+
           ' connections · '+text(counts["operations"])+' operations</p></div>'+arrangement+'</header>',
           '<section>'+(solid_review(r.get("solid_review")) if "solid_review" in r else
                        '<h2>'+text(r["next"].replace("_"," ").title())+'</h2><p>'+text(g["instruction"])+'</p>')]
    if target and "GEOMETRY_REVIEW_ONLY" in target["blockers"]:
        if links:
            out.append('<p>工程草案，实体审核请打开本版三维评议 · Engineering draft. See this revision’s 3D review for measured results.</p>')
        else:
            out.append('<p>本版尚无可核验的三维实体，请执行几何审核。 · Run geometry review for this revision.</p>')
    elif target and (target["draft_only"] or target["blockers"]):
        out.append('<h2>仅限草案 · Draft only</h2><p>不可批准或导出 · Approval and export blocked</p>')
    if target and target.get("acceptance"):
        ref,design = target["reference"],target["acceptance"]
        out.append('<h2>新产品验收 · New product acceptance</h2><p>'+text(design["use"])+'</p><p>'+text(design["adaptation"])+'</p>')
        for item in design.get("requirements",[]):
            out.append("<p>用户要求 · User requirement · "+text(item["text"])+" → "+text(item["features"])+"</p>")
        for goal in design["goals"]:
            out.append('<p>'+text(goal["id"])+' · '+text(goal["label"])+' · '+text(goal["metric"])+' '+
                       text(goal["operator"])+' '+text(goal["value"])+' → '+display_value(goal["actual"])+' · '+review_label(goal["status"])+'</p>')
        out.append('<h2>宿主图片参考 · Host reference</h2><p>'+text(ref["source_id"])+' / '+text(ref["target_id"])+' · '+text(target["subject"])+'</p>')
    if target and target["features"]:
        for row in target["features"]:
            out.append('<p>'+text(row["id"])+' · '+text(row["label"])+(' × '+text(row["count"]) if "count" in row else '')+'</p>')
            if row.get("proposal"):
                out.append("<p>设计数量 · Proposed count · "+text(row["proposal"]["count"])+" · "+text(row["proposal"]["reason"])+"</p>")
        states = {"GEOMETRY_BOUND":"已绑定工程几何 · Geometry bound","LINKED":"已关联零件 · Parts linked", "UNSUPPORTED":"当前模型无法表达 · Unsupported geometry or role",
                  "MISSING":"缺少对应零件 · Parts missing", "COUNT_MISMATCH":"零件数量不符 · Part count differs",
                  "MODEL_PENDING":"待完成建模 · Awaiting model"}
        for link in target.get("feature_links",[]):
            out.append('<p>必须保留 · Required · '+text(link["feature_id"])+' · '+states[link["status"]]+' · '+
                       text(", ".join(link["part_ids"]))+'</p>')
    for msg in (g.get("missing"),r.get("notice"),r.get("last_error"),audit.get("detail")):
        if msg:
            out.append('<p class="BLOCK">'+text(msg)+'</p>')
    out.append('<nav>'+''.join('<a href="'+escape(url)+'">'+text(label)+'</a>' for label,url in links.items())+'</nav></section>')
    if "solid_review" in r:
        out.append("<footer>仅供设计评议，未放行生产。 · Design review only. No production release.<br><code>"+
                   text(r["project_id"])+"</code></footer></main></body></html>")
        return "".join(out).encode()
    out.append(construction_view.section(construction))
    intent = r.get("intent",{})
    if intent:
        out.append('<section><h2>Requested changes · '+text(intent.get("status"))+'</h2>')
        for key,values in intent.get("direct_mm",{}).items():
            out.append('<p>'+text(key)+' · '+text(values[0])+' → '+text(values[1])+' mm</p>')
        for key,title in (("fields","Requested fields"),("protected","Preserve"),("linked_parts","Linked parts"),
                          ("changed_outputs","Recomputed records")):
            if intent.get(key):
                out.append('<p>'+title+' · '+text(intent[key])+'</p>')
        if r.get("openings_mm"):
            out.append('<p>Openings from bottom · '+text(r["openings_mm"])+' mm</p>')
        out.append('<small>Checks cover recognized fields only. Review the design against the original request.</small></section>')
    if r.get("coverage"):
        out.append('<section><h2>Evidence by part</h2>')
        for group,counts in r["coverage"].items():
            values = [str(n)+" "+state.replace("_"," ").lower() for state,n in counts.items()]
            out.append('<p><b>'+text(group.title())+'</b> · '+text(values)+'</p>')
        out.append('<small>Nominal records and inspection plans do not establish physical performance.</small></section>')
    if (r.get("environment") or {}).get("route"):
        route = r["environment"]["route"]
        out.append('<section><h2>Local workflow</h2><p>'+text(route["mode"])+' · '+text(route["reason"])+'</p></section>')
    if "materials" in r:
        m = r["materials"]
        cost = m["cost"]
        price = text(cost["total"])+' '+text(cost["currency"]) if cost["total"] else "Incomplete"
        out.append('<div class="grid">')
        for name,v,info in (("Direct cost",price,str(m["missing_rates"])+" missing rates"),("Layout",m["status"],m["basis"]),
                            ("Assembly",r["assembly"]["status"],"Nominal path"),("Inspection",r["quality"]["status"],
                             str(r["quality"]["checks"])+" checks")):
            if name=="Direct cost" and cost["status"]=="NOT_REQUESTED":
                continue
            out.append('<article><small>'+text(name)+'</small><h2>'+text(v)+'</h2>'+text(info)+'</article>')
        out.append('</div>')
    if r.get("motion"):
        out.append('<section><h2>Motion study</h2>')
        for motion in r["motion"]:
            out.append('<p>'+text(motion.get("target"))+' · '+text(motion.get("metric"))+' · '+
                       text(motion.get("status"))+'</p>')
        out.append('<small>Ideal movement only. Check physical fittings and access separately.</small></section>')
    if audit:
        out.append('<section><h2>Engineering review</h2>')
        out.append('<p>Engineering · '+text(r.get("engineering_status"))+' &nbsp; Records · '+
                   text(audit.get("consistency"))+' &nbsp; Delivery · '+text(audit.get("delivery"))+'</p>')
        for key,value in audit.get("stages",{}).items():
            out.append('<span class="'+text(value)+'">'+text(key.title())+' · '+text(value)+'</span> &nbsp; ')
        for item in audit["priority"]:
            out.append('<label><span class="'+text(item["level"])+'">'+text(item["level"])+' · '+text(item["code"])+'</span> &nbsp; '+
                       text(item["owner"])+'<br>'+text(item["action"])+'</label>')
        if r.get("cases"):
            for case in r["cases"]["current"]:
                out.append('<p>'+text(case["case_id"])+' · '+text(case["mode"])+' · '+text(case["phase"])+'</p>')
        impact = audit.get("impact",{})
        if impact:
            out.append('<p>Changed since R'+text(impact["revision"])+' · '+text(impact["parameters"])+'<br>Outputs · '+text(impact["outputs"])+'</p>')
        out.append('</section>')
    out.append('<div class="grid">')
    for label,field in (("User inputs","known"),("Proposals to review","assumptions")):
        out.append('<article><h2>'+label+'</h2>')
        for key,value in sorted(r[field].items()):
            out.append('<label>'+text(key)+' &nbsp; <b>'+text(value)+'</b></label>')
        out.append('</article>')
    out.append('</div><footer>Resume project &nbsp; <code>'+text(r["project_id"])+'</code><p>This local summary is a snapshot. '
               'Resume to check the latest revision. Review physical samples, moving hardware and service conditions separately. '
               'No production authorization.</p></footer></main></body></html>')
    return "".join(out).encode()
