"""Printable sectional review of a registered three-washer pivot calculation."""
from html import escape

from i2p_math.precision import format_number as num
from .rotating_shelf_sheet import _facts, _status


def _span(values):
    return " … ".join(map(num, values))


def _section(p, parts, play, upper):
    """Diagrammatic axial slice. Expand thin layers and gaps without changing their order."""
    shaft, cap = parts["C-01"], parts["C-03" if upper else "C-02"]
    washer, sleeve = parts["W-01"], parts["S-L-A0"]
    bore = p["bore_diameter_mm"]
    right = "R-A" + str(p["opening_count"])
    order = (["C-03", "Play", "W-03", right] if upper else
             ["R-A0", "W-02", "L-A0", "W-01", "C-02"])

    # Give adjacent diameters distinct positions, keeping coincident boundaries together.
    diameters = sorted({0, shaft["od_mm"], sleeve["id_mm"], sleeve["od_mm"], bore,
                        washer["id_mm"], washer["od_mm"], cap["od_mm"]})
    scale = (80 - 4 * (len(diameters) - 1)) / diameters[-1]
    radii = {d: d * scale + 4 * i for i, d in enumerate(diameters)}
    lengths = {name: parts[name]["length_mm"] if name in parts else
               play if name == "Play" else p["panel_mm"] for name in order}
    axial = (212 - len(order) * 22) / sum(lengths.values())
    title = "Upper stop" if upper else "Lower support"
    hatch = "grain-upper" if upper else "grain-lower"
    svg = [f'<svg viewBox="0 0 360 260" role="img" aria-label="{title}, seated axial section">',
           f'<defs><pattern id="{hatch}" width="6" height="6" patternUnits="userSpaceOnUse">'
           '<rect width="6" height="6" fill="#f4ede0"/>'
           '<path stroke="#dac8ab" d="M0 6L6 0"/></pattern></defs>']

    def band(inner, outer, y, height, color):
        for x in (100-outer, 100+inner) if inner else (100-outer,):
            width = outer-inner if inner else 2*outer
            svg.append(f'<rect x="{x:.4f}" y="{y:.4f}" width="{width:.4f}" height="{height:.4f}" '
                       f'stroke="#294e53" stroke-width=".8" fill="{color}"/>')

    y = 24
    r = radii[shaft["od_mm"]]
    cap_height = 22 + lengths[cap["id"]] * axial
    band(0, r, y + cap_height if upper else y, 212-cap_height, "#d9e3e6")
    for name in order:
        length = lengths[name]
        h = 22 + axial * length
        mid = y + h/2
        if name in parts:
            c = parts[name]
            outer = radii[c["od_mm"]]
            band(radii[c["id_mm"]], outer, y, h, "#edac54" if name.startswith("W") else "#a1b7bf")
        elif name == "Play":
            outer = radii[washer["od_mm"]]
            svg.append(f'<path d="M{100+outer} {y}v{h}" stroke="#ab5027" stroke-dasharray="3 2"/>')
        else:
            outer = 94
            band(radii[bore], outer, y, h, f'url(#{hatch})')
            # Preserve contact while making even a small recess visible.
            recess = 0 if sleeve["length_mm"] == length else 3 + (h-6) * (1-sleeve["length_mm"]/length)
            band(radii[sleeve["id_mm"]], radii[sleeve["od_mm"]], y+recess, h-recess, "#198979")
        svg.append(f'<path d="M{100+outer} {mid}H213" stroke="#597576"/>'
                   f'<text x="219" y="{mid+4}">{escape(name)}</text>'
                   f'<text x="355" y="{mid+4}" text-anchor="end">{num(length)}</text>')
        y += h
    svg.append('<path d="M100 12V247" stroke="#824524" stroke-dasharray="8 3 2 3"/>'
               '<text x="109" y="15">+Z</text><text x="219" y="15">Layer</text>'
               '<text x="355" y="15" text-anchor="end">mm</text></svg>')
    datum = f'Z {num(cap["z_mm"])}' if upper else 'Z 0'
    face = 'C-03 underside' if upper else 'C-02 underside'
    return (f'<figure><h3>{title}</h3>{"".join(svg)}'
            f'<figcaption>{face} · {datum} mm</figcaption></figure>')


def _geometry(model, stack):
    p = model["nominal_inputs"]
    parts = {v["id"]: v for v in stack["components"]}
    drawings = "".join(_section(p, parts, stack["nominal_end_play_mm"], top) for top in (False, True))
    rows = []
    for ident, label, qty in (("C-01", "Shaft", 1), ("C-02", "Lower cap", 1), ("C-03", "Upper cap", 1),
                              ("W-01", "Lower washer", 1), ("W-02", "Thrust washer", 1),
                              ("W-03", "Upper washer", 1),
                              ("S-L-A0", "Sleeves", sum(v["role"] == "SLEEVE" for v in parts.values()))):
        part = parts[ident]
        name = "S-…" if part["role"] == "SLEEVE" else ident
        bore = num(part["id_mm"]) if part["id_mm"] else "—"
        rows.append(f'<tr><th>{name} · {label}</th><td>{qty}</td><td>{num(part["od_mm"])}</td>'
                    f'<td>{bore}</td><td>{num(part["length_mm"])}</td></tr>')
    return f'''<div class="pair">{drawings}</div>
<p>Local seated sections in mm. Thin layers and clearances are enlarged. Hatched arms have a
Ø{num(p["bore_diameter_mm"])} bore. Green sleeves sit flush underneath. The shaft runs between the caps.</p>
<h2>Representative installed sizes</h2>
<table><thead><tr><th>Component</th><th>Qty</th><th>OD</th><th>ID</th><th>Length</th></tr></thead>
<tbody>{"".join(rows)}</tbody></table>
<p><a href="pivot-stack.step">Pivot STEP</a> &nbsp; / &nbsp;
<a href="pivot-components.csv">Component list</a> · Use these sizes only for design review.</p>'''


def _table(stack):
    rows = []
    for check in stack["checks"]:
        lower, upper = check["limits_mm"]
        limit = ("&gt; " if check["strict_minimum"] else "≥ ") + num(lower)
        if upper is not None:
            limit += " · ≤ " + num(upper)
        rows.append(f'<tr><th>{escape(check["label"])}</th><td>{_span(check["interval_mm"])}</td>'
                    f'<td>{limit}</td><td>{num(check["margin_mm"])}</td>'
                    f'<td>{_status(check["status"])}</td></tr>')
    return ('<table><thead><tr><th>Check</th><th>Range</th><th>Limits</th><th>Margin</th>'
            f'<th>Result</th></tr></thead><tbody>{"".join(rows)}</tbody></table>')


def _source(label, spec):
    source = spec["source"]
    return (f'<h3>{label} · {escape(spec["candidate_id"])}</h3>'
            f'<p>{escape(source["locator"])}<br>{escape(source["applicability"])}</p>')


def sheet(model, stack, revision, job_id):
    """Build a static review. Failed dimensional checks suppress the candidate geometry."""
    status = stack["status"]
    facts = _facts([("Nominal play", num(stack["nominal_end_play_mm"])),
                    ("Possible play", _span(stack["end_play_mm"])),
                    ("Allowed play", _span(stack["candidate"]["end_play_mm"])),
                    ("Overall height", _span(stack["overall_height_mm"]))])
    baseline = _status(stack["baseline_status"])
    if stack["baseline_failures"]:
        baseline += " · " + escape(", ".join(stack["baseline_failures"]).replace("_", " "))
    geometry = (_geometry(model, stack) if status == "PASS" else
                '<aside>Dimensions outside the permitted range. No candidate geometry or parts list. '
                'Review the failed checks below.</aside>')
    notes = "".join(f'<li>{escape(note)}</li>' for note in stack["assumptions"] + stack["unresolved"])
    sources = _source("Washer stack", stack["candidate"]) + _source("Sleeve", stack["pivot_spec"])
    head = ('<header>Image2Project &nbsp; / &nbsp; Rotating corner shelf'
            '<span>Engineering draft · mm</span></header>')
    foot = (f'<footer>Revision &nbsp;{escape(revision)}<br>Job &nbsp;{escape(job_id)}'
            ' · Hardware unverified · Production release NONE</footer>')
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rotating shelf · Pivot review</title><style>{_STYLE}</style></head>
<body><section>{head}<h1>Three-washer pivot</h1>
<h2>Dimensional check &nbsp; {_status(status)}</h2>{facts}
<p>Seated end play is the gap from W-03 to the underside of C-03.
The right wing sits {_span(stack["arm_offset_mm"])} mm above the left wing.</p>
<p><a href="shelf-review.html">Original fixed caps</a> &nbsp; {baseline}.
This proposal keeps the nominal panel positions and replaces the axial placeholders only in the pivot study.</p>
{geometry}{foot}</section>
<section>{head}<h1>Dimensional limits</h1>
<p>All values in mm. Margins use unrounded limits. See the
<a href="../reports/pivot-stack.json">calculation report</a> for affected parts and source dimensions.</p>
{_table(stack)}<h2>Declared sources</h2>{sources}
<h2>Assumptions and open checks</h2><ul>{notes}</ul>{foot}</section></body></html>'''.encode('utf-8')


_STYLE = """
* {box-sizing:border-box}
body {margin:0; background:#e9edec; color:#16373a; font:14px/1.42 Arial,sans-serif; font-variant-numeric:tabular-nums}
section {margin:24px auto; max-width:940px; padding:4%; background:white; overflow-wrap:anywhere}
header {display:flex; flex-wrap:wrap; justify-content:space-between; border-top:3px solid; padding:9px 0}
header,small {font-size:11px; text-transform:uppercase; letter-spacing:.07em}
header span,aside {color:#914425; font-weight:bold}
h1 {margin:.3em 0; font-size:2.3em; line-height:1.1; letter-spacing:-.04em}
h2 {font-size:1.28em; margin:1em 0 .5em}
h3 {font-size:1em; margin:.65em 0 0}
p,ul,figcaption {margin:.45em 0; color:#385656}
ul {padding-left:1.2em}
aside {margin:1.4em 0; padding:1em; background:#fcf6ec; border-left:3px solid}
.facts,.pair {display:grid; grid-template-columns:repeat(4,minmax(0,1fr))}
.facts {background:#eef5f3; border-block:1px solid #a4bdbb; margin-bottom:.8em}
.facts div {padding:.55em .65em; font-size:1.16em; font-weight:bold}
small {display:block; font-weight:normal}
.pair {grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin-top:1em}
figure {margin:0; padding:9px 12px; border:1px solid #bfd0ce}
figure h3 {margin:0 0 5px}
svg {display:block; width:100%}
text {fill:#16373a; font:bold 12px Arial,sans-serif}
figcaption {font-size:.92em; margin:0}
table {width:100%; border-collapse:collapse; font-size:.94em}
th,td {padding:.4em; border-bottom:1px solid #d7e2df; text-align:right}
th:first-child {text-align:left; width:35%}
thead {background:#eef5f3}
a {color:#09665b; text-underline-offset:2px}
.pass {color:#106454}
.fail {color:#ad251f}
footer {border-top:1px solid #79918d; margin-top:16px; padding-top:9px; font:11px/1.6 monospace}
@media screen and (max-width:640px) {
 section {margin:12px auto}
 .facts {grid-template-columns:1fr 1fr}
 .pair {grid-template-columns:1fr}
 table {font-size:12px; table-layout:fixed}
 th:first-child {width:29%}
 th,td {padding:.4em .15em}
}
@page {size:A4 portrait; margin:10mm}
@media print {
 body {background:white; font-size:9pt; print-color-adjust:exact; -webkit-print-color-adjust:exact}
 section {margin:0; padding:0}
 section+section {break-before:page}
 h1,h2,h3 {break-after:avoid}
 tr,figure,.pair {break-inside:avoid}
 th,td {padding:.24em .3em}
 header,small,footer {font-size:8pt}
}
"""
