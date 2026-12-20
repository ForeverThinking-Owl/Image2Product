"""Offline project review. All variable values are text."""
from html import escape

STYLE = """
*{box-sizing:border-box}body{font:15px/1.55 system-ui;color:#15364a;background:#f1f5f6;margin:4% auto;padding:0 4%;max-width:1240px}
header,section{background:white;padding:1.4rem;margin:1rem 0;border-radius:12px;overflow:auto}
header{background:#11354a;color:white;border-top:5px solid #21b4a0}h1,h2,p{margin:.3em 0 .7em}h2{font-size:1.2rem}
small{overflow-wrap:anywhere}a{color:#076768;margin-right:1em}nav{margin:1.5rem 0}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:8px}
article{background:white;padding:.8em;border-radius:10px}strong{display:block}
.BLOCK{color:#ab3024}.REVIEW,.VERIFY{color:#865307}.CLEAR,.VERIFIED,.SEALED{color:#016b60}
table{border-collapse:collapse;width:100%;font-size:.91rem}td,th{text-align:left;padding:.6em;border-bottom:1px solid #dde7ec;vertical-align:top;overflow-wrap:anywhere}
th{background:#ecf2f4}summary{cursor:pointer}details{margin:.6em 0}
@media print{body{margin:0;padding:0;font-size:9pt}article,header,section{padding:.6em}tr,article{break-inside:avoid}nav{display:none}section{overflow:visible}}
"""


def text(v):
    if isinstance(v,list):
        return ", ".join(map(text,v)) or "—"
    return "—" if v is None else escape(str(v))


def page(d):
    snapshot = d["scope"]=="DESIGN_SNAPSHOT"
    title = "Design snapshot" if snapshot else "Project audit"
    if d["scope"]=="PANEL_SUBMODEL_ONLY":
        title = "Panel submodel audit"
    out = ['<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
           '<title>'+title+'</title><style>'+STYLE+'</style><body>',
           '<header>IMAGE2PROJECT &nbsp; / &nbsp; R'+text(d["revision"])+'<h1>'+title+'</h1>',
           '<p>Design consistency · '+text(d["consistency"])+' &nbsp; / &nbsp; Package · '+text(d["delivery"])+'</p>',
           '<small>'+text(d["project_id"])+' · '+text(d["revision_sha256"])+'</small></header><main>']
    for k,v in d["stages"].items():
        out.append('<article>'+text(k.title())+'<strong class="'+text(v)+'">'+text(v)+'</strong></article>')
    out.append('</main><nav><a href="risks.csv">Risk register</a><a href="traceability.csv">Part trace</a><a href="audit.json">Full record</a>')
    if snapshot:
        out.append('<a href="index.html">Project</a><a href="drawings.html">Drawings</a><a href="materials.html">Materials</a>'
                   '<a href="assembly.html">Assembly</a><a href="quality.html">Inspection plan</a>')
    out.append('</nav><p>Block applies only to the named stage. Review missing inputs and verify outstanding evidence. '
               'Clear means no flagged issue within this scope. No production authorization.</p>')
    if d["detail"]:
        out.append('<section>'+text(d["detail"])+'</section>')
    if d["verification"]:
        fields = dict(d["verification"])
        contract = fields.pop("geometry_contract",None)
        if contract:
            fields["geometry_sha256"] = contract["geometry_sha256"]
        out.append('<p>'+' &nbsp; · &nbsp; '.join(text(k.replace("_"," "))+' '+text(v) for k,v in fields.items())+'</p>')
    out.append('<p>'+' &nbsp; · &nbsp; '.join(k.title()+' '+", ".join(text(s)+' '+str(n) for s,n in v.items())
                                            for k,v in d["coverage"].items() if v)+'</p>')
    change = d["impact"]
    if change:
        out.append('<section><h2>Changes since R'+text(change["revision"])+' · '+text(change["state"])+'</h2>')
        for k in ("parameters","parts","connections","outputs"):
            out.append('<p><b>'+k.title()+'</b> &nbsp; '+text(change[k])+'</p>')
        out.append('</section>')
    out.append('<section><h2>Risk register</h2><p>Proposed inputs · '+text(d["assumptions"])+'</p>'
               '<table><thead><tr><th>Priority</th><th>Finding and targets</th><th>Stage</th><th>Owner and next action</th></tr></thead><tbody>')
    for r in d["risks"]:
        proof = "".join("<br><small>"+" · ".join(k+" "+text(v) for k,v in item.items())+"</small>" for item in r.get("evidence",[]))
        out.append('<tr><td class="'+r["level"]+'">'+r["level"]+'</td><td><b>'+text(r["code"])+'</b><br>'+text(r["targets"])+proof+
                   '</td><td>'+text(r["stages"])+'</td><td><b>'+text(r["owner"])+'</b><br>'+text(r["action"])+'</td></tr>')
    out.append('</tbody></table></section><section><h2>Inspection evidence</h2>')
    if snapshot:
        out.append('This export includes the plan only. Run audit in the project for subsequent specimen records.')
    elif not d["cases"]:
        out.append('No verified specimen records available.')
    for c in d["cases"]:
        out.append('<p><b>'+text(c["case_id"])+' · '+text(c["mode"])+'</b> · R'+text(c["revision"])+
                   (' · current' if c["current"] else ' · historical')+' · '+text(c["phase"])+' · '+text(c["status"])+
                   '<br>Parts · '+text(c["affected_parts"])+' &nbsp; Steps · '+text(c["affected_steps"])+'</p>')
    out.append('</section><section><h2>Part trace</h2>')
    for k,row in d["trace"].items():
        out.append('<details><summary><b>'+text(k)+'</b> &nbsp; '+text(row["material"])+' · '+text(row["sheets"])+
                   ' · '+str(len(row["checks"]))+' checks</summary>')
        for key,v in row.items():
            out.append('<p><b>'+text(key)+'</b> &nbsp; '+text(v)+'</p>')
        out.append('</details>')
    return ("".join(out)+'</section></body></html>').encode()
