"""Offline revision view. All project content enters HTML via escaped text or finite numbers."""
from html import escape
from .project_coverage import coverage
from display import format_number


def label(v):
    if v is None:
        return "Pending"
    if type(v) in (float,int):
        return format_number(v)
    if isinstance(v,list):
        return ", ".join(label(x) for x in v)
    return escape(str(v))


def sizes(values):
    if values is None:
        return "No remaining substrate"
    return " × ".join(label(v) for v in values)


def drawing(ir):
    if not ir["parts"]:
        return "<p>Waiting for "+label(ir["required"])+"</p>"
    e = ir["envelope_mm"]
    w,d,h = (e[k] for k in "xyz")
    off = {a:min(p["origin_mm"][a] for p in ir["parts"].values()) for a in "xyz"}
    result = ['<svg aria-label="Panel arrangement" viewBox="%s">'%(" ".join(map(str,[-10,-10,w+.44*d+20,h+.26*d+20])))]
    def order(p):
        r = p["origin_mm"]
        return (-r["y"],r["z"],-r["x"])
    for p in sorted(ir["parts"].values(),key=order):
        key = label(p["id"])
        points = []
        for i in range(8):
            x,y,z = [p["origin_mm"][a]-off[a]+p["size_mm"][a]*((i>>j)&1) for j,a in enumerate("xyz")]
            points.append(label(x+.44*y)+","+label(h-z+.26*(d-y)))
        result.append('<g data-key="'+key+'"><title>'+key+'</title>')
        for ids in ((1,3,7,5),(0,1,5,4),(4,5,7,6)):
            result.append('<polygon vector-effect="non-scaling-stroke" points="'+" ".join(points[i] for i in ids)+'"/>')
        result.append("</g>")
    return "".join(result)+"</svg>"


STYLE = """
*{box-sizing:border-box}body{margin:auto;max-width:1110px;padding:4vw;font:16px/1.5 system-ui;color:#183836;background:#f5f5ef}
header,main{display:flex;gap:20px;align-items:center;justify-content:space-between}article,aside{flex:1;min-width:0}
aside{position:sticky;top:1rem;align-self:flex-start}svg{width:100%;height:55vh}g{fill:#d5b58c;stroke:#594935;cursor:pointer}
polygon:first-of-type{fill:#baa27c}polygon:last-child{fill:#efdec3}g.active polygon,g:hover polygon{fill:#51c5b5;stroke:#05463c}
h1{font-size:clamp(25px,4vw,45px);margin:.25em 0}small,b{color:#136e60}a{color:#065e53;font-weight:600}
details,section{background:white;border-radius:12px;padding:15px;margin:9px 0;overflow-wrap:anywhere}
details[open]{box-shadow:inset 4px 0 #129580}summary{cursor:pointer;font-weight:650}p{margin:.55em 0}
nav{display:flex;gap:14px;flex-wrap:wrap}strong{color:#a34e18}li{padding:3px 0}
@media(max-width:670px){main,header{display:block}aside{position:static}svg{height:32vh}}
"""
SCRIPT = """
const rows=[...document.querySelectorAll('article details')],shapes=[...document.querySelectorAll('g')];
function show(key){for(const item of shapes)item.classList.toggle('active',item.dataset.key===key)}
for(const row of rows)row.ontoggle=()=>{if(row.open){for(const other of rows)if(other!==row)other.open=false;show(row.dataset.part)}};
for(const item of shapes)item.onclick=()=>{let row=rows.find(x=>x.dataset.part===item.dataset.key);row.open=true;row.scrollIntoView({block:'nearest'})};
const selected=rows.find(x=>'#'+x.dataset.part===location.hash||'#'+x.id===location.hash)||rows[0];if(selected)selected.open=true;
"""


def page(doc, exported=False, studio=None):
    ir = doc["product_ir"]
    links = '<a href="project.json">Project data</a>'
    if exported:
        links += ' <a href="model.html">3D viewer</a> <a href="assembly.step">STEP</a> <a href="report.json">CAD checks</a>'
    plan = ir.get("fabrication")
    if exported and plan:
        links += ' <a href="hardware.csv">Hardware</a> <a href="placements.csv">Placements</a> <a href="features.csv">Features</a>'
    if exported and "appearance" in ir:
        links += ' <a href="appearance.glb">Appearance GLB</a> <a href="surfaces.csv">Surfaces</a> <a href="appearance.json">Visual data</a>'
    if exported and "materials" in ir:
        links += ' <a href="materials.html">Materials and costs</a>'
    if exported and "installation" in ir:
        links += ' <a href="assembly.html">Installation guide</a> <a href="assembly-order.svg">Numbered view</a>'
    if exported and "quality" in ir:
        links += ' <a href="quality.html">Inspection plan</a> <a href="measurements.csv">Measurement form</a>'
    register = ir.get("drawings")
    if exported and register:
        links += ' <a href="drawings.html">Drawings</a> <a href="drawings.pdf">PDF</a> <a href="bom.csv">BOM</a>'
        links += ' <a href="datums.csv">Datums</a> <a href="operations.csv">Process order</a>'
    summary = 'Engineering '+ir["engineering_status"]+' · '+label(ir["blockers"])
    if "audit" in doc:
        if exported:
            links += ' <a href="audit.html">Project audit</a>'
        review = doc["audit"]
        summary = "Design risks · "+" · ".join(label(v)+" "+k.lower() for k,v in review["counts"].items())
        summary += "".join("<br>"+label(r["code"])+" · "+label(r["action"]) for r in review["priority"])
    lines = ['<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
             '<title>Image2Project · Design review</title><style>'+STYLE+'</style><body>',
             '<header><b>IMAGE2PROJECT &nbsp; / &nbsp; REVISION '+str(doc["revision"])+'</b><nav>'+links+'</nav></header>',
             '<h1>'+("CAD delivery" if exported else "Design review")+'</h1>',
             '<p>'+label(doc["brief"])+'</p><small>'+label(doc["project_id"])+' · '+doc["state"]+'</small>',
             '<section>'+summary+'</section>',
             '<main><aside>'+drawing(ir)]
    if studio:
        from .studio_page import workspace
        policy = ("default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; "
                  "img-src data: blob:; connect-src blob: data:; base-uri 'none'; form-action 'none'")
        lines.insert(1,'<meta http-equiv="Content-Security-Policy" content="'+policy+'">')
        lines.insert(3,'<style>'+studio["style"]+'</style>'+workspace(studio,doc,exported)+'<div id="record">')
    if "quality" in ir:
        from .project_quality import summary
        info = summary(ir["quality"])
        lines.insert(-1,'<details><summary>Dimensional inspection · '+str(info["checks"])+' checks · '+info["status"]+
                     '</summary><p>Direct observations · '+str(info["readings"])+'</p><p>Missing tolerance groups · '+
                     label(info["missing_limits"] or "None")+'</p><p>Plan only. Specimen results are separate records.</p></details>')
    if "installation" in ir:
        from .project_instructions import overview
        lines.insert(-1,overview(ir["installation"]))
    if "materials" in ir:
        from . import project_stock_page
        mat = ir["materials"]
        status = mat["basis"]+" / "+mat["status"]+(" / "+mat["cost"]["status"] if mat["cost"]["status"]!="NOT_REQUESTED" else "")
        info = project_stock_page.body(mat,doc["delta"].get("material_plan"))
        lines.insert(-1,'<style>'+project_stock_page.STYLE+'</style><div class="stock31"><details><summary>Sheet plan and costs &nbsp; '+status+'</summary>'+info+'</details></div>')
    if ir["parts"]:
        lines.append('<p>Width × depth × height &nbsp; '+sizes([ir["envelope_mm"][a] for a in "xyz"])+' mm</p>')
    if ir.get("clear_height_mm") is not None:
        lines.append('<p>Clear opening &nbsp; '+label(ir["clear_height_mm"])+' mm</p>')
    if ir.get("openings_mm"):
        lines.append('<p>Openings from bottom · '+label(ir["openings_mm"])+' mm</p>')
    intent = doc.get("intent",{})
    for target,values in intent.get("direct_mm",{}).items():
        lines.append('<p>'+label(target)+' · '+label(values[0])+' → '+label(values[1])+' mm</p>')
    lines.append('</aside><article><h2>Parts · mm</h2>')
    evidence = coverage(ir)
    for k,p in sorted(ir["parts"].items()):
        m = p["material"]
        lines.extend(['<details data-part="'+label(k)+'" id="'+('part-' if studio else '')+label(k)+'"><summary>'+label(k)+' &nbsp; '+sizes(p["finished_mm"])+'</summary>',
                      '<p>Net core &nbsp; <b>'+sizes(p["core_mm"])+'</b> · Edges '+label(" / ".join(e+" "+str(r["band_mm"]) for e,r in p["edges"].items() if r["band_mm"]) or "—")+'</p>',
                      '<p>'+label(m["label"])+' · Density '+label(m.get("density_kg_m3"))+'</p><small>'+label(m["locator"])+'</small>',
                      '<p>'+" / ".join(label(f["id"])+" · "+label(f["finish"]) for f in p["surfaces"].values())+'</p>',
                      '<p>'+str(len(p["operations"]))+' process steps</p>'])
        for group,record in evidence.get(k,{}).items():
            gaps = record.get("missing") or record.get("pending")
            detail = " · "+label(gaps) if gaps else ""
            lines.append('<p><b>'+label(group.title())+'</b> · '+label(record["status"])+' ('+
                         label(record["count"])+')'+detail+'</p>')
        if register and k in register["parts"]:
            pages = register["parts"][k]["sheets"]
            marks = [f'<a href="drawings.html#{key}">{key}</a>' if exported else key for key in pages]
            lines.append('<p>Drawing sheets &nbsp; '+" &middot; ".join(marks)+'</p>')
        if plan:
            for feature in plan["features"]:
                if feature["part_id"]==k:
                    pos = [feature["local_entry_mm"][a] for a in "uvn"]
                    lines.append('<p><b>'+label(feature["kind"])+'</b> · '+label(feature["entry_face"])+' · '+
                                 'Substrate U/V/N · '+label(pos)+' · depth '+label(feature["depth_mm"])+'</p>')
        lines.append('</details>')
    lines.append('</article></main><section><h2>Engineering records</h2>')
    if plan:
        lines.append('<h3>Trial fittings · '+str(len(plan["hardware"]))+' positions · '+str(len(plan["features"]))+' cuts</h3>')
        for card in plan["bom"]:
            if "url" not in card["source"]:
                lines.append('<p><b>'+label(card["article"])+'</b> × '+str(card["quantity"])+
                             ' · Trial declaration · '+label(card["source"]["locator"])+'</p>')
                continue
            lines.append('<p><b>'+label(card["brand"])+' '+label(card["article"])+'</b> · '+card["method"]+
                         ' × '+str(card["quantity"])+' · <a href="'+label(card["source"]["url"])+'">Specification</a></p>')
        for note in plan["policy"]["assumptions"]:
            lines.append('<p>'+label(note)+'</p>')
        for check in plan["motion_checks"]:
            lines.append('<p>'+label(check["target"])+' · '+check["metric"]+' · '+check["status"]+'</p>')
        for issue in plan["issues"]:
            lines.append('<p><strong>'+label(issue["target"])+' · '+label(issue["code"])+'</strong> '+label(issue["action"])+'</p>')
    for key in ("connections","loads","tolerances","operations","criteria"):
        values = ir.get(key,[])
        lines.append('<details><summary>'+key.title()+' · '+str(len(values))+'</summary><ul>')
        for entry in values.values() if isinstance(values,dict) else values:
            lines.append('<li>'+" · ".join(label(k)+" "+label(v) for k,v in entry.items() if type(v)!=dict)+'</li>')
        if not values:
            lines.append('<li>No applicable record or insufficient evidence. See the open items above.</li>')
        lines.append('</ul></details>')
    if ir.get("evidence_needed"):
        lines.append('<details><summary>Who can resolve the open items?</summary><ul>')
        for row in ir["evidence_needed"]:
            lines.append('<li><b>'+label(row["owner"])+'</b> · '+label(row["action"])+'</li>')
        lines.append('</ul></details>')
    lines.append('</section><section><h2>Design basis</h2><p>Changed inputs · '+label(doc["delta"]["parameters"])+'</p>')
    for key,title in (("added_parts","Added parts"),("removed_parts","Removed parts")):
        if doc["delta"].get(key):
            lines.append("<p>"+title+" · "+label(doc["delta"][key])+"</p>")
    for surface,(old,new) in doc["delta"].get("colors",{}).items():
        lines.append("<p>"+label(surface)+" · "+label(old)+" → "+label(new)+"</p>")
    for pid,changes in doc["delta"]["sizes"].items():
        for feature,(old,new) in changes.items():
            lines.append('<p>'+label(pid)+" · "+label(feature)+" &nbsp; "+sizes(old)+" → "+sizes(new)+'</p>')
    for k,f in ir["facts"].items():
        val = f["value"]
        lines.append('<p><b>'+label(k)+'</b> '+label(len(val) if type(val)==list else val)+' · '+label(f["basis"])+' · '+label(f["source"])+'</p>')
    lines.append('</section><p>'+label(ir["limitations"])+'</p><script>'+SCRIPT+'</script></body></html>')
    if studio:
        lines[-1]=lines[-1].replace("</body>","</div></body>")
    return "".join(lines).encode()
