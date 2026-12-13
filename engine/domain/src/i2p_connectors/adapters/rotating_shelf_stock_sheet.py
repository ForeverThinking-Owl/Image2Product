"""Print review for the independent substrate and steel hub proposals."""
from html import escape

from i2p_math.precision import format_number as num
from .rotating_shelf_drawings import panel_info
from .rotating_shelf_sheet import _STYLE, _facts, _outline, _status


def _list(items):
    return '<ul>' + ''.join(f'<li>{escape(item)}</li>' for item in items) + '</ul>'


def _source(label, item):
    source = item["source"]
    return (f'<h3>{label}</h3><p>{escape(source["locator"])}<br>'
            f'{escape(source["applicability"])}</p>')


def _size(values):
    return " × ".join(num(v, 3) for v in values)


def _overlay(model, stock, ident):
    """Align the finished outline and its substrate at the same physical stations."""
    part = next(p for p in model["parts"] if p["id"] == ident)
    panel = next(p for p in stock["panels"] if p["id"] == ident)
    full = panel_info(model, part)
    core = panel_info({**model, "footprints_mm": stock["substrate_footprints_mm"]}, part)
    trim = stock["candidate"]["trim_mm"]
    dx, dy = (a-b for a, b in zip(core["origin_mm"], full["origin_mm"]))
    w, h = panel["rough_mm"]
    left, bottom = min(0, dx-trim), min(0, dy-trim)
    width = max(full["width_mm"], dx-trim+w) - left
    height = max(full["height_mm"], dy-trim+h) - bottom
    s = min(292/width, 146/height)
    x, y = 160 - s*(width/2 + left), 86 + s*(height/2 + bottom)
    u, v = x+dx*s, y-dy*s
    r0, r1 = (next(e["radius"] for e in info["outline"]["segments"] if e["kind"] == "ARC_CCW")
              for info in (full, core))
    svg = [f'<svg viewBox="0 0 320 172" role="img" aria-label="{ident} finished, substrate and rough profiles">',
           f'<g class="finish">{_outline(full["outline"], x, y, s)}</g>',
           _outline(core["outline"], u, v, s),
           f'<rect x="{u-trim*s}" y="{v+trim*s-h*s}" width="{w*s}" height="{h*s}" '
           'fill="none" stroke="#485c8c" stroke-dasharray="5 3"/>']
    if core["bore_center_mm"]:
        a, b = core["bore_center_mm"]
        cx, cy = u+a*s, v-b*s
        svg.append(f'<circle cx="{cx}" cy="{cy}" r="{core["bore_diameter_mm"]*s/2}"/>'
                   f'<path class="axis" d="M{cx} {v+4}V{cy-12}M{u-4} {cy}H{cx+12}"/>')
        label = "Arm"
        detail = (f'Both long edges and nose. The pivot centre moves from '
                  f'{num(r0)} to {num(r1)} on both drawing axes as the origin moves.')
    else:
        label = "Sector"
        detail = "Outer arc only. Both ends meet the original straight seams at new positions."
    return f'''<div class="card"><h2>{label}<small>{ident} · R{num(r0)} → R{num(r1)}</small></h2>
{"".join(svg)}</svg><p>{detail}</p></div>'''


def _stock_pages(model, stock):
    spec, material = stock["candidate"], stock["material"]
    form = _facts([("Sheet", _size([material["sheet_length_mm"], material["sheet_width_mm"]])),
                   ("Installed band", num(spec["band_mm"])), ("Trim per side", num(spec["trim_mm"])),
                   ("Trim per band end", num(spec["band_trim_mm"]))])
    intro = f'''<h1>Board stock &amp; edge bands</h1>
<h2>Individual blank fit {_status(stock["status"])}</h2>
<p><strong>{escape(material["label"])}</strong> · {escape(material["id"])}
 · {escape(material["basis"].replace("_", " ").lower())}</p>{form}'''
    if stock["status"] != "PASS":
        return [intro + '<aside>Substrate drawings and cut list withheld.</aside>' + _list(stock["failures"])]
    totals = stock["totals"]
    summary = _facts([("Blank area · m²", num(totals["rough_area_m2"], 4)),
                      ("Band runs", totals["band_runs"]), ("Net band", num(totals["band_net_mm"], 3)),
                      ("Band with trim", num(totals["band_blank_mm"], 3))])
    rows = []
    for key in ("L-A0", "L-E0", "L-01", "L-02"):
        part = next(p for p in stock["panels"] if p["id"] == key)
        rows.append(f'<tr><th>{escape(part["footprint"].title())}</th><td>{_size(part["finished_mm"])}</td>'
                    f'<td>{_size(part["substrate_mm"])}</td><td>{_size(part["rough_mm"])}</td>'
                    f'<td>{num(part["band_net_mm"], 3)}</td><td>{num(part["band_blank_mm"], 3)}</td></tr>')
    pages = [intro + f'''<h2>Left wing · finished to rough</h2>
<p>The amber outline includes the installed band. Green shows the substrate.
The dashed rectangle includes trim. Each view has its own scale.</p>
<div class="profiles">{_overlay(model, stock, "L-A0")}{_overlay(model, stock, "L-E0")}</div>
<div class="scroll"><table><thead><tr><th>Profile</th><th>Finished</th><th>Substrate</th><th>Rough</th>
<th>Net band</th><th>With trim</th></tr></thead><tbody>{"".join(rows)}</tbody></table></div>
<p>Band the front edge of each divider. Leave the backs unbanded and retain the corner round
shown in the DXF end section. The substrate DXFs keep the original Ø{num(model["nominal_inputs"]["bore_diameter_mm"])}
pivot bore and omit joinery.</p>
<h2>Both wings · {totals["panels"]} boards</h2>{summary}
<p>Band length follows the substrate contact path. The area sums rough rectangles before nesting.
Sheet count, kerf and waste remain open.</p>
<nav><a href="stock-cutlist.csv">Draft cut list · CSV</a></nav>''']
    panels = stock["panels"]
    groups = [panels] if len(panels) <= 24 else [[p for p in panels if p["wing"] == wing] for wing in "LR"]
    return pages + [_schedule(group) for group in groups]


def _schedule(panels):
    rows = []
    for p in panels:
        key = escape(p["id"])
        cols = [p["basis"], _size(p["finished_mm"]), _size(p["substrate_mm"]), _size(p["rough_mm"]),
                p["grain_on_drawing"], str(p["sheet_rotation_deg"]) + "°", p["face_a"] + " / " + p["face_b"],
                num(p["band_blank_mm"], 3)]
        cells = "".join(f'<td>{escape(value)}</td>' for value in cols)
        rows.append(f'<tr><th><a href="substrates/{key}.dxf">{key}</a></th>{cells}</tr>')
    return f'''<h1>Substrate register</h1>
<p>Each ID opens its DXF. A denotes an arm, E a sector, 01 a divider and 02 a back.
Size pairs follow the drawing axes. Grain uses those axes. Turn gives the in-plane rotation
to place the blank on the sheet with its length horizontal.</p>
<div class="scroll"><table class="schedule"><thead><tr><th>DXF</th><th>Axes</th><th>Finished</th>
<th>Substrate</th><th>Rough</th><th>Grain</th><th>Turn</th><th>Face A / B</th><th>Band</th>
</tr></thead><tbody>{"".join(rows)}</tbody></table></div>
<p>Face A and B show outward normals in the wing frame. At 90°, U and V follow X and Y on the left
and Y and X on the right. Z points up. Band lengths include both end trims.
Values shown to 0.001 mm for comparison. Use the calculation report for full precision.</p>'''


def _plan(g):
    """Underside looking into the sleeve. The dashed circle passes through screw axes."""
    s = 184/g["pocket_od_mm"]
    svg = ['<svg class="hub" viewBox="0 0 256 212" role="img" aria-label="Hub underside and cutting plane">',
           f'<g transform="translate(128 106) scale({s})">']
    for key, color in (("pocket_od_mm", "void"), ("flange_od_mm", "steel"), ("seat_id_mm", "sleeve"),
                       ("sleeve_id_mm", "void"), ("pcd_mm", "pitch")):
        svg.append(f'<circle class="{color}" cx="0" cy="0" r="{g[key]/2}"/>')
    for u, v in g["fastener_centers_mm"]:
        svg.append(f'<circle class="void" cx="{u}" cy="{v}" r="{g["countersink_od_mm"]/2}"/>'
                   f'<circle class="screw" cx="{u}" cy="{v}" r="{g["head_od_mm"]/2}"/>')
    return "".join(svg) + '''</g><path class="axis" d="M22 106H234"/>
<text x="12" y="110">A</text><text x="244" y="110">A</text></svg>'''


def _section(g):
    """Mirror one half of the through-axis slice, with the underside at Z = 0."""
    width = min(2*g["arm_radius_mm"], 1.3*g["pocket_od_mm"])
    t, f = g["panel_mm"], g["flange_mm"]
    s = min(384/width, 126/t)
    at = g["pcd_mm"]/2
    floor = f + g["pilot_depth_mm"]
    counter, recess = g["countersink_depth_mm"], g["head_recess_mm"]
    shoulder, tip = recess + g["head_depth_mm"], recess + g["screw_length_mm"]
    seat, sleeve = g["seat_id_mm"]/2, g["sleeve_id_mm"]/2
    body, flange = g["body_od_mm"]/2, g["flange_od_mm"]/2
    pocket, bore = g["pocket_od_mm"]/2, g["panel_bore_mm"]/2
    pilot, core = g["pilot_od_mm"]/2, g["core_od_mm"]/2
    sink, clear = g["countersink_od_mm"]/2, g["clearance_od_mm"]/2
    head, shank = g["head_od_mm"]/2, g["screw_od_mm"]/2

    def polygon(color, *points):
        coords = " ".join(f"{x},{z}" for x, z in points)
        return f'<polygon class="{color}" points="{coords}"/>'

    right = (
        polygon("timber", (width/2, 0), (width/2, t), (bore, t), (bore, f), (at-pilot, f), (at-pilot, floor),
                (at+pilot, floor), (at+pilot, f), (pocket, f), (pocket, 0))
        + polygon("steel", (seat, 0), (at-sink, 0), (at-clear, counter), (at-clear, f), (body, f),
                  (body, g["body_length_mm"]), (seat, g["body_length_mm"]))
        + polygon("steel", (at+sink, 0), (flange, 0), (flange, f), (at+clear, f), (at+clear, counter))
        + polygon("sleeve", (sleeve, 0), (seat, 0), (seat, g["sleeve_length_mm"]), (sleeve, g["sleeve_length_mm"]))
        + polygon("screw", (at-head, recess), (at+head, recess), (at+shank, shoulder), (at+shank, f),
                  (at+core, f), (at+core, tip), (at-core, tip), (at-core, f), (at-shank, f), (at-shank, shoulder)))
    return f'''<svg class="hub" viewBox="0 0 404 212" role="img" aria-label="Section through two fasteners">
<text x="202" y="23">Top face</text><g transform="translate(202 {106+t*s/2}) scale({s} {-s})">
{right}<g transform="scale(-1 1)">{right}</g></g><path class="axis" d="M202 34V178"/>
<text x="202" y="198">Underside · Z = 0</text></svg>'''


def _hub_detail(hub):
    g = hub["geometry"]
    summary = _facts([("Panel thickness", num(g["panel_mm"])), ("Shaft", "Ø"+num(g["shaft_od_mm"])),
                      ("Through bore", "Ø"+num(g["panel_bore_mm"])),
                      ("Pocket · Ø × depth", _size([g["pocket_od_mm"], g["pocket_depth_mm"]]))])
    rows = []
    for part in hub["components"]:
        dims = ["—" if part[key] is None else num(part[key]) for key in ("od_mm", "id_mm", "length_mm")]
        cells = "".join(f'<td>{d}</td>' for d in dims)
        rows.append(f'<tr><th>{escape(part["role"].replace("_", " ").capitalize())}</th>'
                    f'<td>{part["quantity"]}</td>{cells}<td>{escape(part["note"])}</td></tr>')
    return f'''<aside>New reviewed revision required. The arm bore changes from Ø{num(hub["original_bore_mm"])}
to Ø{num(g["panel_bore_mm"])} and gains an underside pocket. All original drawings remain unchanged.</aside>
{summary}<div class="profiles detail"><div class="card"><h2>Underside</h2>{_plan(g)}
<p>4 screws on a Ø{num(g["pcd_mm"])} pitch circle. The steel flange is
Ø{num(g["flange_od_mm"])} × {num(g["flange_mm"])}.</p></div>
<div class="card"><h2>Section A–A</h2>{_section(g)}
<p>Blue steel and gold sleeve sit flush with the panel underside.
The dark screws end inside the blind pilot holes.</p></div></div>
<h2>Fastener seats</h2>
<p>Each Ø{num(g["clearance_od_mm"])} clearance hole has a 90° countersink to Ø{num(g["countersink_od_mm"])}.
The Ø{num(g["head_od_mm"])} head sits {num(g["head_recess_mm"])} below the surface.
Each Ø{num(g["pilot_od_mm"])} pilot extends {num(g["pilot_depth_mm"])} into the board from the pocket floor.</p>
<h2>Proposed parts · {len(hub["arm_ids"])} arms</h2>
<div class="scroll"><table class="components"><thead><tr><th>Part</th><th>Qty</th><th>OD</th><th>ID</th>
<th>Length</th><th>Scope</th></tr></thead><tbody>{"".join(rows)}</tbody></table></div>
<p>The STEP shows one modified L-A0 arm, one seat, one sleeve and four simplified screws.
It omits the shaft, washers, dowels, drive recesses and threads.</p>
<nav><a href="hub-detail.step">Local hub detail · STEP</a>
<a href="hub-components.csv">Proposed components · CSV</a></nav>'''


def _hub_pages(hub):
    spec = hub["candidate"]
    title = f'''<h1>Steel pivot housing</h1><h2>Dimensional check {_status(hub["status"])}</h2>
<p>{escape(spec["candidate_id"])}</p>'''
    if hub["status"] == "PASS":
        pages = [title + _hub_detail(hub)]
        title = '<h1>Housing limits</h1>'
    else:
        pages = []
        title += '<aside>Hub detail and parts list withheld. Review all failed limits below.</aside>'
    rows = []
    for check in hub["checks"]:
        lo, hi = check["interval_mm"]
        value = num(lo) if lo == hi else f'{num(lo)} … {num(hi)}'
        lower, upper = check["limits_mm"]
        limit = ("&gt; " if check["strict_minimum"] else "≥ ") + num(lower)
        if upper is not None:
            limit += " · ≤ " + num(upper)
        rows.append(f'<tr><th>{escape(check["label"])}</th><td>{value}</td><td>{limit}</td>'
                    f'<td>{num(check["margin_mm"])}</td><td>{_status(check["status"])}</td></tr>')
    pages.append(title + f'''<p>Dimensions in mm. Ranges combine the declared independent limits.
Single values use the proposed dimensions or fixed limits. Margins use unrounded values.</p>
<div class="scroll"><table class="checks"><thead><tr><th>Check</th><th>Value or interval</th>
<th>Required</th><th>Margin</th><th>Result</th></tr></thead><tbody>{"".join(rows)}</tbody></table></div>
<p>Dimensional checks leave the actual fit, retention, bearing loads and support unverified.</p>''')
    return pages


def _basis(stock, hub):
    page = ['<h1>Design basis</h1>']
    for proposal, field, caption in ((stock, "joinery_web", "Dowel cover after banding"),
                                     (hub, "substrate_web", "Hub clearance after banding")):
        if proposal and field in proposal:
            check = proposal[field]
            page.append(f'<h2>{caption} {_status(check["status"])}</h2>')
            if check["failures"]:
                page.append(_list(check["failures"]))
    page.append('<aside>Review each study separately. No combined drilling file or production approval. '
                'Confirm any change to the nominal bore or board in a new revision.</aside>')
    if stock:
        page.append(_source("Sheet material", stock["material"]))
        page.append(_source("Grain and allowances", stock["candidate"]))
        page.append(_list(stock["assumptions"] + stock["unresolved"]))
    if hub:
        page.append(_source("Housing and fasteners", hub["candidate"]))
        page.append(_list(hub["assumptions"] + hub["unresolved"]))
    page.append('<nav><a href="shelf-review.html">Original panels</a>'
                '<a href="../reports/shelf-production-study.json">Calculation report · JSON</a></nav>')
    return "".join(page)


def sheet(model, stock, hub, revision, job_id):
    """Retain the evidence for each requested study and link only passing outputs."""
    pages = _stock_pages(model, stock) if stock else []
    if hub:
        pages.extend(_hub_pages(hub))
    pages.append(_basis(stock, hub))
    sections = []
    for i, page in enumerate(pages, 1):
        sections.append(f'''<section><header>Image2Project &nbsp; / &nbsp; Rotating shelf
<span>Engineering draft · mm &nbsp; {i} / {len(pages)}</span></header>{page}
<footer>Revision &nbsp;{escape(revision)}<br>Job &nbsp;{escape(job_id)}
 · Do not scale · Hardware unverified · Production release NONE</footer></section>''')
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rotating shelf · Stock and pivot housing</title><style>{_STYLE}{_EXTRA}</style></head>
<body>{"".join(sections)}</body></html>'''.encode("utf-8")


_EXTRA = """
section {overflow-wrap:anywhere; max-width:1000px}
aside {margin:1em 0; padding:.8em 1em; background:#fcf6ec; border-left:3px solid #a64e23; color:#803815}
ul {color:#385656; margin:.5em 0; padding-left:1.25em}
nav {display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; margin-top:1em}
.detail {grid-template-columns:256fr 404fr}
.finish .board {fill:#eea553; stroke:#ae531b; stroke-width:3}
.hub polygon,.hub circle {stroke:#214047; stroke-width:.7; vector-effect:non-scaling-stroke}
.hub .void {fill:white}
.hub .timber {fill:#eddac0}
.hub .steel {fill:#92baca}
.hub .sleeve {fill:#edac54}
.hub .screw {fill:#263949}
.hub .pitch {stroke-dasharray:5 3; fill:none}
.scroll {overflow-x:auto}
.schedule, .checks {font-size:.88em}
.schedule {white-space:nowrap}
.components td:last-child,.components th:last-child {text-align:left; width:48%}
tbody tr:nth-child(even) {background:#f6f8f8}
@media screen and (max-width:640px) {
 .detail {grid-template-columns:1fr}
 table {min-width:560px; table-layout:auto}
}
@media print {
 body {font-size:9pt}
 section {max-width:none}
 .scroll {overflow:visible}
 th,td {padding:.26em .34em}
 h1,h2,h3 {break-after:avoid}
 aside,nav {break-inside:avoid}
}
"""
