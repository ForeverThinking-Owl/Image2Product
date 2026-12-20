"""Offline stock review shared by the editable project and sealed delivery."""
from html import escape
from display import format_number as fmt
from .structure_sheets import table

STYLE = """
.stock31{color:#173c3d;font:15px/1.55 system-ui;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.stock31 h2,.stock31 h3{line-height:1.2;margin:1em 0 .65em}
.stock31 section,.stock31 details{background:#fff;border:1px solid #d8e2df;margin:15px 0;padding:18px;border-radius:12px}
.stock31 details>summary{cursor:pointer;font-weight:650}
.stock31 .grid{overflow:auto}.stock31 table{border-collapse:collapse;white-space:nowrap;width:100%;font-size:13px}
.stock31 th,.stock31 td{text-align:left;padding:8px;border-bottom:1px solid #d7e1dd}
.stock31 th{background:#edf4f1}.stock31 .kpis{display:flex;gap:16px;flex-wrap:wrap}
.stock31 .kpis div{flex:1;min-width:120px}.stock31 b{display:block;font-size:22px;color:#116556}
.stock31 svg{height:auto;max-height:460px;width:100%;display:block;margin:14px auto}
.stock31 .warn{color:#a24916}.stock31 .best{background:#edfaf5}
.stock31 figure{break-inside:avoid;margin:18px 0 30px}.stock31 small{color:#3d625d}
@media print{.stock31 details>summary{display:none}.stock31 .grid{overflow:visible}.stock31 table{font-size:10px;white-space:normal}}
"""


def layout(plan,sheet,stock):
    sid = sheet["sheet_id"]
    w,h,t = (stock[k] for k in ("u_mm","v_mm","trim_mm"))
    stroke = max(w,h)/1200
    parts = [r for r in plan["placements"].values() if r["sheet_id"]==sid]
    out = [f'<figure><h3>S{sid} &nbsp; {escape(stock["id"])} &middot; {escape(stock["material"])}</h3>',
           f'{fmt(w)} x {fmt(h)} x {fmt(stock["thickness_mm"])} mm &nbsp; / &nbsp; Grain {stock["grain_axis"]} &nbsp; / &nbsp; '
           f'Trim {fmt(t)} mm &nbsp; / &nbsp; Kerf {fmt(stock["kerf_mm"])} mm',
           f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" aria-label="Sheet {sid}">',
           f'<rect width="{w}" height="{h}" fill="#c4cfc9"/>',
           f'<rect x="{t}" y="{t}" width="{w-2*t}" height="{h-2*t}" fill="#f7f4ec"/>']
    def block(p,name,fill,color):
        x,y,a,b = (p[k] for k in ("x_mm","y_mm","u_mm","v_mm"))
        size = min(w/40,h/15,b*.26,a/(len(name)+1))
        sub = fmt(a,3)+" x "+fmt(b,3)
        subsize = min(size*.7,a/(len(sub)+1))
        out.extend([f'<rect x="{x}" y="{h-y-b}" width="{a}" height="{b}" fill="{fill}" stroke="{color}" stroke-width="{stroke}"/>',
                    f'<text x="{x+a/2}" y="{h-y-b/2}" text-anchor="middle" fill="{color}" font-size="{size}" font-weight="600">{escape(name)}</text>',
                    f'<text x="{x+a/2}" y="{h-y-b/2+size}" text-anchor="middle" fill="{color}" font-size="{subsize}">{sub}</text>'])
    for r in parts:
        block(r,r["piece_id"]+(" / 90" if r["rotated"] else ""),"#c1e3d7","#12483d")
    for r in plan["remnants"]:
        if r["sheet_id"]==sid:
            block(r,r["remnant_id"],"#d9e7f6","#355677")
    for c in plan["cuts"]:
        if c["sheet_id"]!=sid:
            continue
        lo,hi = c["span_start_mm"],c["span_end_mm"]
        start,end = c["kerf_start_mm"],c["kerf_end_mm"]
        mid = (start+end)/2
        x,y,a,b = (mid,h-lo,mid,h-hi) if c["axis"]=="U" else (lo,h-mid,hi,h-mid)
        out.append(f'<line x1="{x}" y1="{y}" x2="{a}" y2="{b}" stroke="#ba5821" stroke-width="{max(end-start,stroke)}"/>')
    out.append('</svg>')
    out.append(table("Panel|U start|V start|Span U|Span V|Rotation",
                     ([r["piece_id"],r["x_mm"],r["y_mm"],r["u_mm"],r["v_mm"],"90 deg" if r["rotated"] else "0 deg"]
                      for r in parts)))
    return "".join(out)+"</figure>"


def percent(v):
    return fmt(v*100,2)+"%"


def body(plan,delta):
    metrics = plan["metrics"]
    cost = plan["cost"]
    unit = cost["currency"] or ""
    priced = cost["status"]!="NOT_REQUESTED"
    result = ['<div class="stock31"><section><h2>Sheet plan</h2>']
    if plan["basis"]=="TRIAL":
        result.append('<p class="warn">Trial formats only. Specify sheet size, substrate and grain for the final layout.</p>')
    if metrics:
        result.append('<div class="kpis">')
        kpis = [("New sheets",metrics["new_sheets"]),("Net core yield",percent(metrics["net_yield"])),
                            ("Blank yield",percent(metrics["blank_yield"])),("Saw length",fmt(float(metrics["saw_m"]),3)+" m")]
        if priced:
            kpis.append(("Direct cost" if cost["total"] else "Known subtotal",unit+" "+(cost["known_subtotal"] or "Unpriced")))
        for label,value in kpis:
            result.append(f'<div>{label}<b>{value}</b></div>')
        if delta and delta.get("direct_cost_delta") is not None:
            result.append(f'<p>Direct cost change &nbsp; {unit} {delta["direct_cost_delta"]}</p>')
        result.append('<p>Area balance in square metres. Recoverable rectangles need inspection before reuse.</p>')
        result.append(table("Gross|Net cores|Sizing|Trim|Kerf|Scrap|Candidate remnants",
                            [[fmt(x/1e6,5) for x in [metrics["raw_stock_area_mm2"],plan["net_area_mm2"],
                              metrics["sizing_area_mm2"],metrics["trim_area_mm2"],metrics["kerf_area_mm2"],
                              metrics["nonrecoverable_free_area_mm2"],metrics["candidate_remnant_area_mm2"]]]]))
    else:
        for issue in plan["issues"]:
            result.append('<p class="warn">'+escape(" / ".join(str(v) for v in issue.values()))+'</p>')
    result.append('<h3>Stock and availability</h3>')
    result.append(table("ID|Material|U x V x T (mm)|Grain|Available|Used|Balance"+("|Unit price" if priced else ""),
        ([r["id"],r["material"]," x ".join(fmt(r[k]) for k in ("u_mm","v_mm","thickness_mm")),r["grain_axis"],
          r["available"],r["used"],r["remaining"]]+([r.get("unit_cost") or "Unpriced"] if priced else []) for r in plan["stock"])))
    p = plan["policy"]
    result.append(f'<p>Per-side sizing allowance {fmt(p["allowance_mm"])} mm. U and V refer to the sheet. '
                  'See the drawing register for the separate machining datums.</p></section>')
    result.append('<section><h3>Cut layouts</h3><p>Green panels &nbsp; / &nbsp; Blue candidate remnants &nbsp; / &nbsp; Orange cuts. '
                  'Origin at lower left. U right, V up. Dimensions in mm.</p>')
    options = {r["id"]:r for r in plan["stock"]}
    for s in plan["sheets"]:
        result.append(layout(plan,s,options[s["stock_id"]]))
    if not metrics:
        result.append('<p>No complete, verified layout for this revision.</p>')
    result.append('</section><section><h3>Format comparison</h3><p>Bounded trials. Global optimality is unproven.</p>')
    for g in plan["groups"]:
        result.append(f'<h4>{escape(g["material"])} / {fmt(g["thickness_mm"])} mm / {g["objective"]}</h4>')
        result.append(table("Formats allowed|First axis|Strategy|Sheets|Gross m2|Selection",
            ([", ".join(r["options"]),r["primary_axis"],r.get("strategy","No layout"),r.get("sheets","-"),
              fmt(r["raw_area_mm2"]/1e6,5) if "raw_area_mm2" in r else "-",
              "Selected" if r.get("selected") else ""] for r in g["alternatives"])))
    if not priced:
        return "".join(result)+"</section></div>"
    result.append('</section><section><h3>Cost details &nbsp; '+unit+'</h3>')
    if cost["missing"]:
        result.append('<p class="warn">Partial estimate. Open items &middot; '+escape(", ".join(cost["missing"]))+'</p>')
    result.append(table("Category|Item|Quantity|Unit|Rate|Amount",([r["category"],r["item"],r["quantity"],r["unit"],
                         r["unit_cost"] or "-",r["amount"] or "Unpriced"] for r in cost["lines"])))
    result.append('<p>'+cost["scope"]+'</p></section></div>')
    return "".join(result)


def page(doc):
    plan = doc["product_ir"]["materials"]
    head = """<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Materials and cutting</title><style>body{max-width:1080px;margin:auto;padding:3vw;background:#f3f6f4;color:#173c3d;font:16px system-ui}
nav{display:flex;flex-wrap:wrap;gap:18px}a{color:#066b5b}"""+STYLE+'</style><body>'
    links = [("index.html","Project"),("drawings.html","Drawings"),("bom.csv","BOM"),("stock.csv","Stock"),
             ("blanks.csv","Blanks"),("cuts.csv","Cuts"),("remnants.csv","Remnants"),("cost.csv","Costs"),("materials.json","Evidence")]
    if plan["cost"]["status"]=="NOT_REQUESTED":
        links = [link for link in links if link[0]!="cost.csv"]
    nav = "".join(f'<a href="{name}">{label}</a>' for name,label in links)
    return (head+f'<h1>Materials &nbsp; / &nbsp; R{doc["revision"]}</h1><nav>'+nav+'</nav>'+
            body(plan,doc["delta"].get("material_plan"))+'</body></html>').encode()
