"""Read-only, offline comparison of the candidate geometry and checks returned by Core."""
from html import escape
from itertools import product
from math import isfinite, sqrt
from i2p_math.precision import format_number

STYLE = """
*{box-sizing:border-box}body{margin:0;background:#f2f5f2;color:#163a38;font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:1460px;margin:auto;padding:clamp(12px,3vw,42px)}
header,article{border:1px solid #d6e0db;border-radius:16px;padding:clamp(15px,2vw,25px);background:white}
header{background:#103c3b;color:white}header small{color:#b1e7d5;letter-spacing:.12em;font-weight:700}
h1,h2,p,dl{margin:0}h1{font-size:clamp(26px,4vw,42px);line-height:1.2;letter-spacing:-.035em;margin:.25em 0}
h2{font-size:1.15rem}header p{max-width:90ch;white-space:pre-wrap}
dl{display:grid;gap:10px 16px;grid-template-columns:repeat(auto-fit,minmax(min(135px,100%),1fr))}
header dl{border-top:1px solid #487271;margin-top:20px;padding-top:14px}header dt{color:#b1d6d2}
dt,small,footer{font-size:.84rem;color:#506c68}dd{font-weight:600;margin:0;font-variant-numeric:tabular-nums}
section{padding:18px 4px}section p{margin-top:14px;font-size:.9rem}
.board{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(380px,100%),1fr));gap:16px;align-items:start}
.lead{border:2px solid #12816c}.row{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
b{font-size:.8rem;border-radius:6px;padding:3px 7px;background:#fff0cc;color:#77511c}
.good{background:#dcf4e9;color:#115f4c}.bad,.failure{background:#fff0eb;color:#982e1c}
figure{margin:14px 0;background:#f1f6f4;border-radius:10px;padding:10px;text-align:center}
svg{display:block;width:100%;max-height:240px}figcaption{font-size:.85rem;color:#375c57}
article dl{grid-template-columns:repeat(auto-fit,minmax(min(113px,100%),1fr));gap:8px}
article p,details{margin-top:12px;font-size:.9rem}article p{padding:8px;border-left:3px solid #b37520;background:#fff8e8}
.failure{border-color:#bd492e}details{border-top:1px solid #dae4df;padding-top:10px}
summary{cursor:pointer;font-weight:650}ul{margin:6px 0;padding-left:18px}li{padding:2px}
footer{padding:20px 0}code{user-select:all}article{break-inside:avoid}
.matrix{overflow:auto;margin-bottom:22px}table{width:100%;border-collapse:collapse;background:white}
td,th{padding:7px;border-bottom:1px solid #dce7e4;white-space:nowrap;text-align:right}
a,.calc summary{color:#00675d;font-weight:bold}article:target{outline:3px solid #d47637}
@media print{body,header{background:white;color:#163a38}header dt,header small{color:#375c57}.board{grid-template-columns:1fr 1fr}}
"""

INPUTS = (("width_mm", "Width", "mm"), ("depth_mm", "Depth", "mm"), ("height_mm", "Height", "mm"),
          ("load_N", "Load", "N"), ("deflection_limit_mm", "Deflection limit", "mm"),
          ("elastic_modulus_MPa", "Elastic modulus", "MPa"), ("min_opening_mm", "Min. opening", "mm"),
          ("min_clear_width_mm", "All front bays", "mm"),
          ("min_clear_height_mm", "Min. clear height", "mm"), ("max_parts", "Max. parts", ""))
OUTPUTS = (("part_count", "Parts", ""), ("volume_mm3", "Volume", "mm³"),
           ("deflection_mm", "Deflection", "mm"), ("opening_mm", "Opening", "mm"),
           ("clear_height_mm", "Clear height", "mm"))


def text(value):
    return "—" if value is None else escape(str(value))


def number(value, unit=""):
    if value is None:
        return "—"
    value = format_number(value) if type(value) in (int, float) else text(value)
    return value + (" " + text(unit) if unit else "")


def label(value):
    return text(str(value).replace("_", " ").capitalize()) if value is not None else "—"


def entry(name, value):
    return f"<div><dt>{name}</dt><dd>{value}</dd></div>"


def projection(members, identity, highlight=None):
    # Look from +X, -Y, +Z. The low Y face is the front of the product.
    def project(x, y, z):
        return (x+y)*sqrt(3)/2, (x-y)/2-z

    boxes = []
    for member in members:
        origin, size = member.get("origin_mm"), member.get("size_mm")
        if not all(isinstance(v, (tuple, list)) and len(v) == 3 and
                   all(type(n) in (float, int) and isfinite(n) for n in v) for v in (origin, size)):
            return "Geometry unavailable"
        if min(size) <= 0:
            return "Geometry unavailable"
        x, y, z = origin
        a, b, c = size
        corners = [project(*p) for p in product((x,x+a), (y,y+b), (z,z+c))]
        boxes.append(((z, x+a/2-y-b/2), member, corners))
    if not boxes:
        return "Geometry unavailable"
    xs, ys = zip(*(point for _, _, corners in boxes for point in corners))
    cx, cy = (max(xs)+min(xs))/2, (max(ys)+min(ys))/2
    scale = min(280/(max(xs)-min(xs)), 186/(max(ys)-min(ys)))
    svg = [f'<svg viewBox="0 0 360 210" role="img" aria-label="Isometric layout of {identity}" '
           'xmlns="http://www.w3.org/2000/svg"><g stroke="#214e49" stroke-linejoin="round" stroke-width=".8">']
    # Deck, rails and supports are stacked in elevation. Paint the back of each level first.
    for _, member, corners in sorted(boxes, key=lambda box: box[0]):
        role = member.get("role") or member.get("kind")
        deck = "deck" in str(role).lower() or "deck" in str(member.get("kind")).lower()
        shades = ("#d7a562","#ad7539","#f8d597") if deck else ("#83bdb2","#48877e","#c7e4dc")
        if highlight:
            shades = ("#e97a38","#b8431d","#ffb269") if member["id"]==highlight else ("#bad2ce","#8db3af","#dce8e6")
        svg.append(f'<g><title>{text(member.get("id"))} · {text(role)}</title>')
        for face, tint in zip(((0,4,5,1), (4,6,7,5), (1,5,7,3)), shades):
            points = " ".join(f"{200+(x-cx)*scale:.2f},{104+(y-cy)*scale:.2f}"
                              for x,y in (corners[i] for i in face))
            svg.append(f'<polygon fill="{tint}" points="{points}"/>')
        svg.append("</g>")
    svg.append('''</g><g fill="#375c57" font-size="11" text-anchor="middle">
    <path d="M27 174v-19 M27 174l17 10 M27 174l17 -10" stroke="#375c57" fill="none"/>
    <text x="27" y="151">Z</text><text x="51" y="192">X</text><text x="51" y="163">Y</text></g></svg>''')
    return "".join(svg)


def check_line(check):
    target = " · " + text(check["target"]) if check.get("target") else ""
    unit = check.get("unit")
    return (f'{label(check.get("metric"))}{target} · {number(check.get("value"), unit)}'
            f' · limit {number(check.get("limit"), unit)}')


def calculation(row):
    checks = [c for c in row.get("checks",[]) if c["metric"]=="deflection_mm"]
    if not checks or not row.get("beam_cases"):
        return ""
    c,m = checks[0],row["metrics"]
    out = ['<details class="calc"><summary>Assembly deflection · '+label(c["status"])+
           ' · margin '+number(c["margin"],"mm")+'</summary>',
           '<p>Peak deck + peak rail = '+number(m["deck_deflection_mm"])+' + '+number(m["rail_deflection_mm"])+' = '+
           number(m["deflection_mm"],"mm")+' · limit '+number(c["limit"],"mm")+'</p>',
           '<p>δ = 5WL³ / (384EI) · I = bh³ / 12. Each span uses a uniform total load and simple supports. '+
           'Only peaks are combined. Joint strength, whole-body stability and a stress field are outside this estimate.</p>']
    for beam in row["beam_cases"]:
        q = beam["inputs"]
        out.append('<details><summary>'+text(beam["target"])+' · '+number(beam["deflection_mm"],"mm")+'</summary>'+
                   projection(row["members"],text(row["id"]),beam["target"])+'<small>W = '+number(q["total_load_N"],"N")+
                   ' · E = '+number(q["elastic_modulus_MPa"],"MPa")+' · L × b × h = '+
                   ' × '.join(number(q[k]) for k in ("span_mm","depth_mm","thickness_mm"))+' mm</small></details>')
    return "".join(out)+'</details>'


def comparison(study):
    grid = study.get("grid")
    if not grid:
        return ""
    by_id = {r["id"]:r for r in [*study["candidates"],*grid["supplement"]]}
    rows = [by_id[k] for k in grid["checked"]]
    out = ['<section><h2>Independent single-bay replay</h2><p>Combinations · '+str(grid["combinations"])+
           ' · excluded by opening / screen rules · '+str(len(grid["excluded"]))+' · checked · '+str(len(rows))+
           ' · covered by original search · '+str(len(rows)-len(grid["supplement"]))+
           '</p><p>G rows are supplemental checks only. Original ranking and stop reason are unchanged.</p></section>']
    if rows:
        base = min((r for r in study["candidates"] if r["id"] in grid["checked"]
                    and not set(r["failed_metrics"])-{"deflection_mm"}
                    and r["metrics"].get("deflection_mm") is not None),
                   key=lambda r:r["metrics"]["deflection_mm"],default=None)
        if base:
            out.append('<p>Changes in peak, height and opening are relative to the lowest original peak without another failed check · '+
                       text(base["id"])+'. Positive means larger. Verdict uses unrounded results.</p>')
        out.append('<div class="matrix"><table><thead><tr><th>Candidate</th><th>Deck / post / rail (mm)</th>'+
                   '<th>Peak (mm)</th><th>Height (mm)</th><th>Opening (mm)</th><th>Volume (mm³)</th><th>Verdict</th></tr></thead><tbody>')
        for r in rows:
            key = text(r["id"])
            spec = " / ".join(number(r["spec"].get(k)) for k in ("deck_mm","post_mm","rail_height_mm"))
            cells = ""
            for k in ("deflection_mm","clear_height_mm","opening_mm","volume_mm3"):
                current = r["metrics"].get(k)
                val = number(current)
                if base and r!=base and k!="volume_mm3" and current is not None and base["metrics"].get(k) is not None:
                    delta = current-base["metrics"][k]
                    val += "<small> Δ "+("+" if delta>0 else "")+number(delta)+"</small>"
                cells += "<td>"+val+"</td>"
            out.append('<tr><td><a href="#row-'+key+'">'+key+'</a></td><td>'+spec+'</td>'+cells+
                       '<td>'+label(r["status"])+'</td></tr>')
        out.append("</tbody></table></div>")
    return "".join(out)


def card(row, winner):
    identity, spec = text(row.get("id")), row.get("spec") or {}
    status = row.get("status")
    lead = winner is not None and row.get("id") == winner
    tone = {"FAIL":"bad", "WITHIN_ASSUMPTIONS":"good"}.get(status, "")
    parent = " ← " + text(row["parent"]) if row.get("parent") else ""
    support = {"web":"Web supports", "trestle":"Trestle frame", "hybrid":"Web and trestle"}.get(spec.get("support"), "Concept")
    span = text(str(spec.get("span_axis") or "—").upper())
    closed = " · Solid face " + text(spec["closed_face"]) if spec.get("closed_face") else ""
    sizes = " · ".join(name + " " + number(spec[key], "mm") for key, name in
                       (("deck_mm","Deck"), ("web_mm","Web"), ("post_mm","Post"), ("rail_height_mm","Rail height"))
                       if spec.get(key) is not None)
    members = row.get("members") or []
    metrics = row.get("metrics") or {}
    values = "".join(entry(name, number(metrics.get(key), unit)) for key,name,unit in OUTPUTS)
    content = [f'''<article id="row-{identity}" class="{"lead" if lead else ""}"><div class="row">
        <small>{"Leading concept · " if lead else ""}{"Supplemental" if row.get("method")=="GRID_ONLY" else "Round "+text(row.get("round"))}{parent}</small>
        <b class="{tone}">{label(status)}</b></div><h2>{identity} · {support}</h2>
        <small>Span {span} · Bays {text(spec.get("bays"))}{closed}</small>
        <figure>{projection(members, identity)}<figcaption>{sizes}</figcaption></figure><dl>{values}</dl>''']
    content.append(calculation(row))
    content.append("<small>Report SHA-256 · "+text(row.get("report_sha256"))+"</small>")
    passed = []
    for check in row.get("checks") or []:
        if check.get("status") == "PASS":
            passed.append(check_line(check))
        else:
            css = "failure" if check.get("status") == "FAIL" else ""
            content.append(f'<p class="{css}">{label(check.get("status"))} · {check_line(check)}</p>')
    if row.get("missing"):
        content.append('<p>Missing · ' + ", ".join(map(text, row["missing"])) + "</p>")
    if row.get("issue"):
        content.append("<p>" + text(row["issue"]) + "</p>")
    paths = [" → ".join(map(text, route)) for route in row.get("load_paths") or [] if route]
    links = [f'{text(c.get("from"))} → {text(c.get("to"))} · {label(c.get("relation"))}'
             for c in row.get("connections") or []]
    limits = [text(note) for note in row.get("limitations") or []]
    for title, items in (("Load paths", paths), ("Connections", links), ("Passed checks", passed), ("Limitations", limits)):
        if items:
            content.append(f'<details><summary>{title} ({len(items)})</summary><ul><li>' +
                           "</li><li>".join(items) + "</li></ul></details>")
    content.append("</article>")
    return "".join(content)


def render(study):
    """Return a standalone snapshot without changing the design or recalculating results."""
    rows = study.get("candidates") or []
    requirements = study.get("requirements") or {}
    convergence = study.get("convergence") or {}
    winner = study.get("winner")
    summary = (("Candidates", str(len(rows))), ("Objective", label(study.get("objective"))),
               ("Rounds", text(convergence.get("rounds"))), ("Stop condition", label(convergence.get("stop"))),
               ("Leading concept", text(winner) if winner is not None else "None"))
    inputs = [entry(name, number(requirements.get(key), unit)) for key, name, unit in INPUTS
              if key in requirements or key in ("width_mm", "depth_mm", "height_mm")]
    inputs.append(entry("Access", ", ".join(map(text, requirements.get("access") or [])) or "—"))
    if study.get("screen"):
        inputs.append(entry("Required solid face", text(study["screen"])))
    options = study.get("options") or {}
    inputs.append(entry("Deck", label(options.get("surface"))))
    inputs.append(entry("Service source", text(options.get("service", {}).get("source"))))
    excluded = study.get("outside_screen") or []
    if excluded:
        inputs.append(entry("Outside this screen", ", ".join(map(label, excluded))))
    intent = "<p><strong>Function</strong> · " + text(study["intent"]) + "</p>" if study.get("intent") else ""
    cards = "".join(card(row, winner) for row in rows)
    grid = study.get("grid") or {}
    if grid.get("supplement"):
        cards += "".join(card(row,None) for row in grid["supplement"])
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Structural concepts · Image2Project</title><style>{STYLE}</style></head>
    <body><main><header><small>IMAGE2PROJECT · REVISION {text(study.get("revision"))} · CONCEPT ONLY</small>
    <h1>Structural concepts</h1><p>{text(study.get("brief"))}</p>{intent}
    <dl>{"".join(entry(name, value) for name, value in summary)}</dl></header>
    <section aria-label="Requirements"><dl>{"".join(inputs)}</dl>
    <p>Ranked under the stated assumptions. These diagrams show proposed members only.
    A missing result remains open. This study grants no design approval or production release.</p></section>
    {comparison(study)}<div class="board">{cards or "<p>No candidates were returned.</p>"}</div>
    <footer>Study SHA-256 · <code>{text(study.get("study_sha256"))}</code></footer></main></body></html>'''
