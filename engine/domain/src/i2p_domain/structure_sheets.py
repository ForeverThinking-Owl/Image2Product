"""Self-contained printable stock layouts and positive-axis drawing register."""
from html import escape

from i2p_math.precision import format_number as fmt


STYLE = """
*{box-sizing:border-box}body{margin:auto;max-width:1100px;background:#f2f3ee;color:#163e40;
font:15px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:18px}
header,article{padding:clamp(16px,4vw,36px);margin-bottom:18px;background:white;border-radius:12px}
header{color:white;background:#143e40}header a{color:#bfeee0;margin-right:16px}
h1,h2,p{margin:0 0 10px}h3{margin-bottom:6px}small{letter-spacing:.09em}
.warn{font-weight:700;color:#9e381b}.grid{overflow:auto}table{border-collapse:collapse;width:100%;
white-space:nowrap;font-size:13px}th,td{padding:7px 10px;text-align:left;border-bottom:1px solid #cbdcd7}
th{background:#e2eee9}svg{display:block;width:100%;max-height:340px;margin:14px auto}
figure{break-inside:avoid;margin:18px 0;padding:14px;border:1px solid #ccdcd5}
code{overflow-wrap:anywhere}figcaption{font-size:13px}tr{break-inside:avoid}
@media print{body,header,article{background:white;color:black;margin:0;padding:0}
nav{display:none}article{break-before:page}.grid{overflow:visible}table{font-size:9px;white-space:normal}
td,th{overflow-wrap:anywhere;padding:4px}svg{max-height:220px}}
"""


def table(head, rows):
    def line(tag, values):
        return "<tr>" + "".join(f"<{tag}>{escape(fmt(v) if isinstance(v, float) else str(v))}</{tag}>"
                                for v in values) + "</tr>"
    return ('<div class="grid"><table><thead>' + line("th", head.split("|")) + "</thead><tbody>" +
            "".join(line("td", row) for row in rows) + "</tbody></table></div>")


def svg(w, h, marks):
    pad = max(w, h)*0.04
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-pad} {-pad} {w+2*pad} {h+2*pad}">'
            f'<g transform="translate(0 {h}) scale(1 -1)" stroke="#205a59" fill="#d3e9df" '
            f'stroke-width="{max(w,h)/600}">{marks}</g></svg>')


def stock_sheet(sheet, result, option, form):
    sid = sheet["sheet_id"]
    w, h = option["u_mm"], option["v_mm"]
    rows = [p for p in result["report"]["piece_placements"].values() if p["sheet_id"] == sid]
    marks = f'<rect width="{w}" height="{h}" fill="#f5f1e9"/>'
    for p in rows:
        x, y, u, v = (p[k] for k in ("x_mm", "y_mm", "u_mm", "v_mm"))
        name = escape(p["piece_id"])
        size = min(w/32, v*0.48, u/(len(name)+1))
        marks += (f'<rect x="{x}" y="{y}" width="{u}" height="{v}"/>'
                  f'<text transform="translate({x+u/2} {y+v/2}) scale(1 -1)" text-anchor="middle" '
                  f'dy=".32em" stroke="none" fill="#103f3e" font-size="{size}">{name}</text>')
    for cut in result["cut_sequence"]:
        if cut["sheet_id"] != sid:
            continue
        a, b = cut["kerf_start_mm"], cut["kerf_end_mm"]
        lo, hi = cut["span_start_mm"], cut["span_end_mm"]
        x, y, u, v = (a, lo, b-a, hi-lo) if cut["axis"] == "U" else (lo, a, hi-lo, b-a)
        marks += f'<rect x="{x}" y="{y}" width="{u}" height="{v}" fill="#ac5227" stroke="none"/>'
    dims = f"{fmt(w)} x {fmt(h)} mm" if form == "PANEL" else f"L {fmt(w)} / DIA {fmt(h)} mm"
    return (f'<article><small>HOLD / STOCK S{sid}</small><h2>{escape(option["id"])} &middot; {dims}</h2>'
            f'<p>{form} / Grain {option["grain_axis"]} / Kerf {fmt(option["kerf_mm"])} mm / '
            f'Trim {fmt(option["trim_mm"])} mm. Origin lower left. U right, V up.</p>' + svg(w, h, marks) +
            table("Part|U start|V start|U span|V span|Rotated 90 deg",
                  ([p["piece_id"], p["x_mm"], p["y_mm"], p["u_mm"], p["v_mm"], p["rotated"]] for p in rows)) +
            '<p>Green shows rough stock, orange shows kerf. A bar uses a full-diameter strip along U.</p></article>')


def figure(view):
    w, h = view["span_mm"]
    kind = view["profile"]["type"]
    if kind == "polygon":
        points = " ".join(f"{x},{y}" for x, y in view["profile"]["points_mm"])
        marks = f'<polygon points="{points}"/>'
    elif kind == "cylinder":
        marks = f'<circle cx="{w/2}" cy="{h/2}" r="{w/2}"/>'
    else:
        r = view["profile"].get("radius_mm", 0)
        marks = f'<rect width="{w}" height="{h}" rx="{r}"/>'
    for hole in view["holes"]:
        x, y = hole["point_mm"]
        marks += (f'<circle fill="#ae401b" stroke="none" cx="{x}" cy="{y}" r="{float(hole["diameter_mm"])/2}">'
                  f'<title>{escape(hole["label"])}</title></circle>')
    text = (f'<figure><b>{escape(view["label"])}</b><br>{escape(view["dimensions"])}'
            + svg(w, h, marks) + '<figcaption><code>' + escape(view["file"]) + '</code></figcaption>')
    if view["holes"]:
        a, b = (k.upper() for k in view["axes"])
        text += table(f"Hole|{a} mm|{b} mm|Diameter mm|Blind depth mm|Joint reference",
                      ([h["id"], *h["point_mm"], h["diameter_mm"], h["depth_mm"], h["hole_id"]]
                       for h in view["holes"]))
    return text + "</figure>"


def page(summary, study, result, stock, views, operations, verification):
    usage = result["report"]["stock_option_usage"]
    options = {o["id"]: o for o in stock["options"]}
    forms = {p["material"]: p["form"] for p in study["members"]}
    body = [f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>G5 / Review only</title>
<style>{STYLE}</style></head><body><header><small>IMAGE2PROJECT / G5 / HOLD</small>
<h1>Manufacturing review</h1><p>{summary["member_count"]} parts &middot; {summary["hole_count"]} blind holes
 &middot; {summary["drawing_count"]} drawings &middot; {summary["cut_count"]} rough cuts</p>
<nav><a href="#stock">Stock</a><a href="#parts">Parts</a><a href="#route">Operations</a></nav></header>
<article><h2 class="warn">Review only / No release or machine instructions</h2><ul>''']
    body.extend(f"<li>{escape(s)}</li>" for s in summary["holds"])
    body.append("</ul><p>Mass excludes bands, connectors and accessories. Limits and support points are declarations.</p>")
    body.append(table("Case|Tipping|Edge distance mm|Load path",
                      ([k, c["status"], c["minimum_edge_distance_mm"] if c["minimum_edge_distance_mm"] is not None else "-",
                        verification["load_path"].get("load_cases", {}).get(k, {}).get("status", "INCOMPLETE")]
                       for k, c in verification["stability"]["load_cases"].items())))
    assembly = verification["assembly"]
    body.append("<p>Staged assembly / " + escape(assembly["search_status"]) + " / " +
                escape(" > ".join(assembly["order"] or [])) + "</p></article>")
    body.append(f'''<article id="stock"><h2>Stock estimate / {summary["currency_code"]} {summary["stock_cost"]}</h2>
<p>Declared sheet and bar cost only. Excludes hardware, bands, labour and finishing. See bom.csv for quantities.
Layouts use verified rectangular cuts. Remeasure all offcuts before reuse.</p>''')
    body.append(table("Stock|Material|Gauge mm|Used|Available|Cost|Source",
                      ([k, options[k]["material"], options[k]["gauge_mm"], v["sheets_used"], v["available_sheets"], v["total_cost"],
                        options[k]["source"]] for k, v in usage.items())))
    body.append("</article>")
    for sheet in result["sheets"]:
        option = options[sheet["stock_id"]]
        body.append(stock_sheet(sheet, result, option, forms[option["material"]]))
    body.append('<article id="parts"><h2>Part register</h2><p>Overall XYZ spans in mm. Bars use X and Y for diameter.</p>')
    def dims(s):
        return " x ".join(fmt(s[k]) for k in "xyz")
    body.append(table("Part|Material|Finished|Core|Rough",
                      ([p["part_id"], p["material"], dims(p["finished_mm"]), dims(p["core"]["size_mm"]),
                        dims(p["rough_size_mm"])] for p in study["members"])))
    body.append("</article>")
    for p in study["members"]:
        body.append(f'<article><small>HOLD / DIMENSIONS IN MM</small><h2>{escape(p["part_id"])}</h2>'
                    '<p>Origin at the core minimum corner. MIN enters toward positive, MAX toward negative. '
                    'Opposite faces keep the same positive axes. Views are scaled for display. DXFs use 1:1 mm.</p>')
        body.extend(figure(v) for v in views if v["part_id"] == p["part_id"])
        body.append("</article>")
    body.append('<article id="route"><h2>Proposed feature order</h2><p>Machine, fixture and tool access unchecked. '
                'See cuts.csv for sheet splits and drawing-index.csv for hole references.</p>')
    body.append(table("ID|Part|Operation|Feature|After",
                      ([t["id"], t["part_id"], t["operation"], t["feature"], " ".join(t["predecessors"])]
                       for t in operations)))
    return "".join(body) + "</article></body></html>"
