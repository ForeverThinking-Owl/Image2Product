"""Link the reviewed panel register, verified solids, drawing files and process order."""
import json
from html import escape
from xml.etree import ElementTree
from i2p_domain.project_drawings import near
from i2p_domain.project_features import substrate
from i2p_domain.project_sheets import cut_label, dims, num, plot, svg
from library import require, sha
from .fitting_schedules import table

FILES = {"drawings.pdf","drawings.html","drawing-index.json","bom.csv","operations.csv","datums.csv"}


def names(register):
    return (FILES | {s["id"]+".svg" for s in register["sheets"]} |
            {s["setup"]+".dxf" for s in register["sheets"] if "setup" in s})


def verify_stock(ir,geometry):
    panels = {m["instance"]:m for m in geometry["members"] if not m.get("role")}
    edges = {m["instance"]:m for m in geometry["members"] if m.get("role")=="EDGE"}
    require(panels.keys()==ir["parts"].keys() and edges.keys()==ir["fabrication"]["bands"].keys(),
            "Unlinked CAD blank or band")
    for pid,p in ir["parts"].items():
        core = substrate(p)
        for k in "xyz":
            origin = ir["origin_mm"][k]
            require(near(panels[pid]["size_mm"][k],core["size_mm"][k]) and
                    near(panels[pid]["origin_mm"][k]+origin,core["origin_mm"][k]),"CAD blank datum mismatch")
            if pid in edges:
                size = p["edges"]["vMin"]["band_mm"] if k==p["axes"][1] else p["size_mm"][k]
                require(near(edges[pid]["origin_mm"][k]+origin,p["origin_mm"][k]) and
                        near(edges[pid]["size_mm"][k],size),"CAD edge mismatch")


def inventory(ir,pin):
    rows = []
    for pid,rec in ir["drawings"]["parts"].items():
        p = ir["parts"][pid]
        item = rec["item"]
        sheets = " ".join(rec["sheets"])
        rows.append([item,"PANEL",pid,1,"pc",p["material"]["id"],*p["core_mm"],*p["finished_mm"],
                     p["surfaces"]["min"]["appearance"]["name"],p["surfaces"]["max"]["appearance"]["name"],
                     sheets,pin])
        edge = p["edges"]["vMin"]
        if edge["band_mm"]:
            rows.append(["E"+item[1:],"BAND_V_MIN",pid,p["core_mm"][0],"net_mm",edge["appearance"]["name"],
                         "",p["core_mm"][2],edge["band_mm"],"","","","","",sheets,pin])
    for i,h in enumerate(ir["fabrication"]["bom"],1):
        rows.append([f"K{i:02}","FITTING","",h["quantity"],"pc",h["sku"],*([""]*8),"A02",pin])
    return table("item category part quantity unit stock_or_finish core_u_mm core_v_or_band_width_mm "
                 "core_n_or_band_build_mm finished_u_mm finished_v_mm finished_n_mm n_min n_max sheets revision_sha256",rows)


def links(ir,pin):
    reg = ir["drawings"]
    marks,datums,steps = {},[],[]
    for sheet in reg["sheets"]:
        for cut in sheet.get("cuts",[]):
            ref = sheet["id"]+"."+cut["mark"]
            marks[cut["operation"]] = (ref,cut["id"])
            datums.append([ref,sheet["part"],sheet["setup"]+".dxf",cut["id"],cut["connector"],cut["kind"],
                cut["reference_face"],cut["face"],cut["direction"],*sheet["plane"],*sheet["axes"],*cut["point_mm"],
                cut.get("diameter_mm"),cut.get("head_mm"),*cut.get("size_mm",["",""]),cut.get("radius_mm"),
                cut["depth_mm"],cut["through"],cut.get("diameter_pm_mm"),cut.get("diameter_basis"),cut["step"],
                cut["operation"],pin])
    require(len(marks)==len(datums)==len(ir["fabrication"]["features"]),"Feature cross-reference mismatch")
    seen = set()
    for step,r in enumerate(ir["operations"],1):
        require(r["id"]==ir["sequence"][step-1] and set(r["predecessors"])<=seen,"Process precedence mismatch")
        seen.add(r["id"])
        refs = " ".join(reg["parts"][k]["item"] for k in r["part_ids"])
        steps.append([step,r["id"],r["kind"]," ".join(r["part_ids"]),refs,*marks.get(r["id"],("","")),
                      r.get("sku")," ".join(r["predecessors"]),pin])
    return {"bom.csv":inventory(ir,pin),
            "operations.csv":table("step operation kind parts items drawing_ref feature sku predecessors revision_sha256",steps),
            "datums.csv":table("drawing_ref part file feature fitting kind reference_face setup_face inward_global "
                               "axis_a axis_b global_a global_b a_mm b_mm diameter_mm head_mm slot_a_mm slot_b_mm "
                               "radius_mm depth_mm through diameter_pm_mm diameter_basis step operation revision_sha256",datums)}


def prepare(doc,pin,geometry):
    ir = doc["product_ir"]
    register = ir["drawings"]
    views,pages,files = {},[],{}
    for sheet,items in zip(register["sheets"],plot(doc,pin,geometry),strict=True):
        sid = sheet["id"]
        label = sheet["kind"]
        if "setup" in sheet:
            label = sheet["part"]+" / "+sheet["face"].upper()
            key = sheet["setup"]
            a,b = sheet["plane"].upper()
            notes = [f'{key}   {label}   R{doc["revision"]}   {pin[:16]}',
                     f'CORE 1:1 MM   +{a} RIGHT   +{b} UP   NO MIRROR   REVIEW ONLY',
                     "CENTERS / SLOT LOWER LEFT    ENVELOPE IS NOT A PILOT DRILL"]
            view = views.setdefault(key,dict(setup=key,notes=notes,span_mm=sheet["span_mm"],cuts=[]))
            for cut in sheet["cuts"]:
                view["cuts"].append(cut)
                x,y = cut["point_mm"]
                view["notes"].append(f'{cut["mark"]}  {cut["kind"]}  {a} {num(x)}  {b} {num(y)}  '
                                     f'{cut_label(cut)}  DEPTH {num(cut["depth_mm"])}  STEP {cut["step"]}')
        pages.append(dict(id=sid,label=label,items=items))
        data = svg(items)
        require(ElementTree.fromstring(data).get("viewBox")=="0 0 420 297","Invalid drawing page")
        files[sid+".svg"] = data
    return views,pages,files


def gallery(doc):
    register = doc["product_ir"]["drawings"]
    out = ['''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Drawing register</title><style>
*{box-sizing:border-box}body{margin:0;background:#edf2f1;color:#17363d;font:15px/1.55 system-ui}
header{background:#153b41;color:white;padding:20px 4vw}h1,h2{margin:0}h1{font-size:24px}h2{font-size:17px}
a{color:#006954;font-weight:600;text-underline-offset:3px}header a{color:#bceedf}nav,section{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
main{display:grid;grid-template-columns:220px minmax(0,1fr);gap:22px;padding:24px 4vw}
aside{position:sticky;top:12px;max-height:90vh;overflow:auto;align-self:start}aside a{display:block;margin:8px 0}
article{margin-bottom:28px;padding:14px;background:white;box-shadow:0 3px 12px #163c4212;border-radius:8px}
article:target{outline:2px solid #00826c}img{width:100%;display:block}section{padding:4px 10px 12px;border-bottom:1px solid #ddd}
@media(max-width:780px){main{display:block}aside{position:static;max-height:175px;margin-bottom:16px}}
@media print{@page{size:A3 landscape;margin:0}header,aside,section{display:none}main,article{display:block;padding:0;margin:0;box-shadow:none}
article{break-after:page}article:target{outline:none}img{width:420mm;height:297mm}}
</style><body><header>''',f'<h1>Drawing register   /   R{doc["revision"]}</h1><nav>']
    for name,title in [("index.html","3D review"),("drawings.pdf","PDF set"),("bom.csv","BOM"),
                       ("datums.csv","Datums"),("operations.csv","Process order"),("drawing-index.json","Register")]:
        out.append(f'<a href="{name}">{title}</a>')
    out.append('</nav><p>Paper dimensions in mm. One DXF per setup includes all pages of that face. Use the positive local axes and check the setup side.</p>')
    if register["tolerances"]:
        out.append("<p>Tolerance source · "+escape(register["tolerances"]["source"])+"</p>")
    out.append('</header><main><aside>')
    articles = []
    for s in register["sheets"]:
        key = s["id"]
        title = key+"   "+(s["part"]+" / "+s["face"].upper() if "part" in s else s["kind"].title())
        out.append(f'<a href="#{key}">{title}</a>')
        link = f'<a href="{s["setup"]}.dxf">DXF 1:1</a>' if "setup" in s else ""
        articles.append(f'<article id="{key}"><section><h2>{title}</h2><a href="{key}.svg">SVG</a>{link}</section>'
                        f'<img src="{key}.svg" alt="{title}"></article>')
    return ("".join(out)+"</aside><div>"+"".join(articles)+"</div></main></body></html>").encode()


def documents(doc,pin,geometry,configuration):
    from .project_plot import export
    ir = doc["product_ir"]
    reg = ir["drawings"]
    require(reg["status"]=="PLANNED","Review blocked drawings")
    verify_stock(ir,geometry)
    views,pages,files = prepare(doc,pin,geometry)
    plotted,report = export(pages,list(views.values()),configuration)
    files.update(plotted)
    files.update(links(ir,pin))
    files["drawings.html"] = gallery(doc)
    binding = {"geometry_contract":doc["geometry_contract"]} if "geometry_contract" in doc else {}
    files["drawing-index.json"] = json.dumps(dict(**binding,register=reg,revision=doc["revision"],
        revision_sha256=pin,project_id=doc["project_id"],process_sha256=ir["process_sha256"],
        pin_fit=ir["facts"].get("pin_fit",{}).get("value"),verification=report,
        files={k:sha(v) for k,v in files.items()}),sort_keys=True,allow_nan=False,ensure_ascii=False).encode()
    require(set(files)==names(reg),"Missing sheet, drawing or schedule")
    return files
