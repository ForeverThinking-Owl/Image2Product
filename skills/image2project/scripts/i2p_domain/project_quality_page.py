"""Printable local dimensional inspection plan and traceable specimen report."""
from html import escape


def val(value):
    return "—" if value is None else escape(str(value))


def line(values,tag="td",style=""):
    return '<tr class="'+style+'">'+''.join(f'<{tag}>{val(v)}</{tag}>' for v in values)+'</tr>'


def page(doc,state=None,events=()):
    plan = doc["product_ir"]["quality"]
    report = state is not None
    title = "Inspection record" if report else "Dimensional inspection plan"
    out = ['''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>'''+title+'''</title><style>
*{box-sizing:border-box}body{margin:auto;max-width:1360px;padding:3vw;background:#f0f4f2;color:#173c3b;font:15px/1.55 system-ui;font-variant-numeric:tabular-nums}
header,article,section{margin:14px 0;background:white;border-radius:15px;padding:20px;overflow-wrap:anywhere}
h1,h2,p{margin:.5em 0}nav{display:flex;flex-wrap:wrap;gap:18px}a{color:#04624e}small{font-weight:650}section{overflow:auto}
table{width:100%;border-collapse:collapse;font-size:13px;text-align:left}td,th{padding:8px;border-bottom:1px solid #e0e8e6;min-width:70px}
th{background:#e7f3ed}strong,.FAIL{color:#9b341b}.FAIL{background:#fff0e8}.INDETERMINATE,.UNSPECIFIED{background:#fff6d9}
.PASS td:last-child{color:#06704b;font-weight:650}
@media print{nav{display:none}article,tr{break-inside:avoid}body{padding:0}section{padding:0;overflow:visible}td,th{font-size:9px;min-width:0;padding:4px;overflow-wrap:anywhere}table{table-layout:fixed}}
</style><body><header><small>IMAGE2PROJECT　 /　 R'''+str(doc["revision"])+'　 ·　 '+doc["project_id"]+'</small><h1>'+title+'</h1>']
    links = [("inspection-record.json","Evidence"),("inspection-results.csv","Results"),("findings.csv","Findings")] if report else [
        ("index.html","Project"),("drawings.html","Drawings"),("assembly.html","Installation"),("inspection-plan.csv","Plan CSV"),
        ("measurements.csv","Blank measurement form"),("quality-plan.json","Evidence")]
    out.append('<nav>'+''.join(f'<a href="{f}">{t}</a>' for f,t in links)+'</nav>')
    if report:
        out.append('<h2>'+val(state["mode"])+' · '+val(state["phase"])+'</h2>')
        out.append('<p>Case '+val(state["case_id"])+'　 /　 Specimen '+val(state["specimen"])+'　 /　 '+val(state["stage"])+
                   '　 /　 Cycle '+str(state["cycle"])+'</p>')
        out.append('<p>'+'　 ·　 '.join(f'{k} {v}' for k,v in sorted(state["outcome"]["counts"].items()))+'</p>')
    else:
        out.append(f'<h2>{len(plan["characteristics"])} characteristics　 /　 {plan["status"]}</h2>')
    out.append('<p>Millimetres in positive local core axes. Hole centre or slot lower corner. True means breakthrough. '
               'Use the stated measurement error bound. An interval touching a limit from outside is indeterminate. '
               'Includes no certification, equipment control or production release.</p></header>')
    links = {k:v["sheets"] for k,v in doc["product_ir"]["drawings"]["parts"].items()}
    out.append('<article><nav>'+''.join(f'<a href="#part-{key}">{key}</a>' for key in sorted(links))+'</nav>')
    sources = sorted({r["source"] for r in plan["characteristics"].values() if r["source"]})
    out.append('<p>Limit sources · '+val(" / ".join(sources) or "Unspecified")+'</p>')
    if not report:
        out.append('<p>In the CSV form enter only value and, if different from the acquisition bound, error_mm. '
                   'Leave unmeasured rows empty. Use true or false for breakthrough. Clearance is calculated.</p>')
    out.append('</article>')
    if plan["missing_limits"]:
        out.append('<article><strong>Missing limits</strong>　'+val(plan["missing_limits"])+'</article>')
    if plan["design_fit_failures"]:
        out.append('<article><strong>Design fit outside limits</strong>　'+val(plan["design_fit_failures"])+'</article>')
    if report:
        for r in state["outcome"]["findings"].values():
            out.append('<article><strong>'+val(r["status"])+'　'+val(r["id"])+'</strong><p>'+val(r["recommendation"])+
                '</p>Review '+val(", ".join(r["affected_parts"]))+'　 /　 '+val(r["operation"])+'　 /　 Installation steps '+val(r["assembly_steps"])+'</article>')
        out.append('<article><h2>History</h2>')
        for record in events:
            e = record["event"]
            action = e.get("action",{})
            acq = e.get("acquisition",{})
            if acq:
                detail = " / ".join(acq[k] for k in ("id","operator","instrument","source","error_source"))
            elif action:
                detail = " / ".join(action[k] for k in ("kind","owner","containment","corrective_action"))
            else:
                ex = e["execution"]
                detail = " / ".join(ex[k] for k in ("actor","source","detail"))+(" · completed" if ex["completed"] else " · incomplete")
            out.append('<p>R'+str(record["revision"])+'　'+val(e["operation"])+'　'+val(detail)+'　 /　 '+val(record["time"])+'</p>')
        out.append('</article>')
    current = None
    for key,r in sorted(plan["characteristics"].items(),key=lambda x:(x[1]["part"],x[0])):
        if r["part"]!=current:
            if current:
                out.append('</table></section>')
            current = r["part"]
            sheets = "" if report else '<nav>'+''.join(f'<a href="drawings.html#{k}">{k}</a>' for k in links[current])+'</nav>'
            out.append(f'<section id="part-{current}"><h2>'+val(current)+'</h2>'+sheets+'<table>'+line(["Characteristic","Sheet / mark","Setup","Nominal",
                "Limits","Value","Error ±","Deviation","Decision" if report else "Basis"],"th"))
        result = state["outcome"]["results"][key] if report else {}
        out.append(line([key,r["sheet"]+" "+(r["mark"] or ""),r["face"],r["nominal"],
                         " … ".join(r["limits"]) if r["limits"] else None,result.get("value"),result.get("error_mm"),
                         result.get("deviation_mm"),result.get("status",r["basis"])],style=result.get("status","")))
    if current:
        out.append('</table></section>')
    return "".join(out+["</body></html>"]).encode()
