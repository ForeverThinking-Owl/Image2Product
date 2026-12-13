"""Self-contained review of paired shelf dowels in the 90-degree assembly frame."""
from html import escape

from i2p_math.precision import format_number as num
from .rotating_shelf_sheet import _facts, _outline, _status

_SEAMS = {
    "ARM_DIVIDER": ("A", "Arm to divider", "#12675e"),
    "SECTOR_DIVIDER": ("B", "Sector to divider", "#a14722"),
    "SECTOR_BACK": ("C", "Sector to back", "#425c96"),
}
_DIRECTIONS = {(1, 0, 0): "+U", (-1, 0, 0): "−U", (0, 1, 0): "+V", (0, -1, 0): "−V"}


def _plan(model, joints, holes):
    """Reflect wing-local paths and bore centres together. The screen Y axis points down."""
    p = model["nominal_inputs"]
    r = p["wing_depth_mm"] / 2
    s = 292 / (p["pivot_to_divider_mm"] + 3*r)
    x, y = 14 + r*s, 306 - r*s
    outlines = model["footprints_mm"]
    svg = ['<svg viewBox="0 0 320 320" role="img" aria-label="Top view of level zero at 90 degrees">']
    for wing, matrix in (("L", "1 0 0 1"), ("R", "0 -1 -1 0")):
        svg.append(f'<g transform="matrix({matrix} {x} {y})" stroke="#476667" stroke-width="1">')
        for name, color in (("arm", "#dcece8"), ("sector", "#f6ebd7"),
                            ("divider", "#acc7c6"), ("back", "#b8cadd")):
            svg.append(f'<g fill="{color}">{_outline(outlines[name], 0, 0, s)}</g>')
        for joint in joints:
            if joint["wing"] != wing or joint["level"] != 0:
                continue
            color = _SEAMS[joint["contact"]][2]
            hole = holes[joint["face_hole"]]
            u, v, _ = hole["entry_uvz_mm"]
            du, dv, _ = hole["direction_uvz"]
            a, b = hole["depth_mm"], holes[joint["edge_hole"]]["depth_mm"]
            svg.append(f'<path d="M{(u-du*b)*s} {-(v-dv*b)*s}L{(u+du*a)*s} {-(v+dv*a)*s}" '
                       f'stroke="{color}" stroke-width="3"/>'
                       f'<circle cx="{u*s}" cy="{-v*s}" r="2.5" fill="{color}" stroke="white" stroke-width=".6"/>')
        svg.append('</g>')
    svg.append(f'<circle cx="{x}" cy="{y}" r="{p["bore_diameter_mm"]*s/2}" stroke="#476667" fill="white"/>'
               f'<path d="M{x-10} {y}h20M{x} {y-10}v20" stroke="#476667"/>'
               '<text x="173" y="42">R · U = +Y, V = +X</text>'
               '<text x="173" y="63">L · U = +X, V = +Y</text>'
               '<path d="M184 82v34h44m-6 -5 6 5 -6 5M179 88l5 -6 5 6" stroke="#476667" fill="none"/>'
               '<text x="195" y="94">+Y</text><text x="235" y="120">+X</text></svg>')
    return "".join(svg)


def _faces(p, joints, holes):
    """Show both sides against a common datum so opposing holes stay visibly staggered."""
    width, t = p["wing_depth_mm"], p["panel_mm"]
    start = 18 + 280*t/width
    svg = ['<svg viewBox="0 0 320 320" role="img" aria-label="Opposite divider bores and back bores in section">',
           '<text x="18" y="21">Divider · rear edge at left</text>',
           '<rect x="18" y="64" width="280" height="64" fill="#e5f0ee" stroke="#476667"/>',
           '<text x="18" y="196">Back · divider end at left</text>',
           f'<rect x="{start}" y="238" width="{298-start}" height="58" fill="#e5ebf4" stroke="#476667"/>',
           '<path d="M18 218v84" stroke="#476667" stroke-dasharray="4 3"/>',
           f'<path d="M18 289H{start}" stroke="#476667"/>',
           '<text x="18" y="316">0</text><text x="298" y="316" text-anchor="end">+U</text>',
           '<text x="18" y="148">0</text><text x="298" y="148" text-anchor="end">+V</text>']
    for seam, y, h, label_y, axis in (("ARM_DIVIDER", 64, 64, 49, "+U"),
                                      ("SECTOR_DIVIDER", 128, -64, 165, "−U"),
                                      ("SECTOR_BACK", 238, 58, 223, "−V")):
        key, _, color = _SEAMS[seam]
        svg.append(f'<text x="298" y="{label_y}" text-anchor="end" style="fill:{color}">{key} · {axis}</text>')
        for j in joints:
            if j["level"] != 0 or j["wing"] != "L" or j["contact"] != seam:
                continue
            face = holes[j["face_hole"]]
            pos = 18 + 280*j["station_mm"]/width
            span = 280*face["diameter_mm"]/width
            depth = h*face["depth_mm"]/t
            svg.append(f'<rect x="{pos-span/2}" y="{min(y, y+depth)}" width="{span}" '
                       f'height="{abs(depth)}" fill="{color}"/>')
    svg.append('</svg>')
    return "".join(svg)


def _layout(model, joints, holes):
    p = model["nominal_inputs"]
    rows = []
    for seam, (key, label, color) in _SEAMS.items():
        stations = sorted(j["station_mm"] for j in joints if j["wing"] == "L"
                          and j["level"] == 0 and j["contact"] == seam)
        rows.append(f'<tr><th style="color:{color}">{key} · {label}</th>'
                    f'<td>{num(stations[0])}</td><td>{num(stations[1])}</td></tr>')
    return f'''<div class="pair"><figure><h3>Wing orientation · 90°</h3>{_plan(model, joints, holes)}
<figcaption>Viewed from above. The right wing sits higher and swaps X and Y.
Markers show the joint centres at level 0.</figcaption></figure>
<figure><h3>Blind bores in the uprights</h3>{_faces(p, joints, holes)}
<figcaption>Both wings use these stations. Thickness is enlarged.
A and B enter opposite divider faces. C enters the back from the sector.</figcaption></figure></div>
<h2>Stations along each joint</h2>
<table><thead><tr><th>Contact</th><th>First centre</th><th>Second centre</th></tr></thead>
<tbody>{"".join(rows)}</tbody></table>
<p>For A and B measure from the rear edge of the divider in +V.
For C measure in +U from the arm side of the divider. The back starts {num(p["panel_mm"])} mm
from this datum. No dowel joins the divider directly to the back.</p>
<nav><a href="joinery-panels.step">Bored panels · STEP</a>
<a href="joinery-holes.csv">Blind bores · CSV</a>
<a href="joinery-connectors.csv">Dowels · CSV</a></nav>'''


def _schedule(wing, levels, joints, holes, spec):
    rows = []
    for joint in joints:
        if joint["wing"] != wing or joint["level"] not in levels:
            continue
        face, edge = (holes[joint[key]] for key in ("face_hole", "edge_hole"))
        key, _, color = _SEAMS[joint["contact"]]
        values = [num(joint["station_mm"]), *map(num, face["entry_uvz_mm"])]
        for hole in (face, edge):
            axis = _DIRECTIONS[tuple(hole["direction_uvz"])]
            values.append(escape(hole["part_id"]) + " " + axis)
        cells = "".join(f'<td>{v}</td>' for v in values)
        rows.append(f'<tr><th>{escape(joint["id"])}</th><td style="color:{color}">{key}</td>{cells}</tr>')
    name, frame = ("Left", "U = X, V = Y") if wing == "L" else ("Right", "U = Y, V = X")
    return f'''<h1>{name} wing · levels {levels[0]}–{levels[-1]}</h1>
<p>One row per dowel and two opposing blind bores. U and V start at the pivot axis.
At 90° use {frame}. Z increases from the base. All three coordinates locate the common entry centre.</p>
<p>Each part ID is followed by the inward direction. Append <code>-F</code> or <code>-E</code> to the dowel ID for
the face or edge bore. All bores are Ø{num(spec["hole_diameter_mm"])} mm.
Depths are {num(spec["face_depth_mm"])} mm into faces and {num(spec["edge_depth_mm"])} mm into edges.</p>
<div class="scroll"><table class="schedule"><thead><tr>
<th>Dowel</th><th>Joint</th><th>Station</th><th>U</th><th>V</th><th>Z</th>
<th>Face</th><th>Edge</th></tr></thead><tbody>{"".join(rows)}</tbody></table></div>'''


def _tolerances(checks):
    if checks is None:
        return ""

    def span(key):
        return " … ".join(map(num, checks[key]))

    ranges = _facts([("Diametral gap", span("diametral_clearance_mm")),
                     ("Face end gap", span("face_end_gap_mm")),
                     ("Edge end gap", span("edge_end_gap_mm")),
                     ("Contact possible", "Yes" if checks["contact_possible"] else "No")])
    return (f'<h2>Worst-case clearances in mm</h2>{ranges}'
            '<p>The diametral gap is the bore diameter minus the dowel diameter. '
            'Zero allows line contact. A negative value indicates interference. '
            'Glue gap and pull-out resistance remain unverified.</p>')


def sheet(model, joinery, revision, job_id):
    """Render the proposal with traceable station pairs. Suppress unqualified geometry."""
    spec, status = joinery["candidate"], joinery["status"]
    source = spec["source"]
    pages = []
    intro = f'''<h1>Paired blind dowels</h1><h2>Layout check &nbsp; {_status(status)}</h2>'''
    if status == "PASS":
        joints = joinery["connectors"]
        holes = {h["id"]: h for h in joinery["holes"]}
        summary = _facts([("Dowels", len(joints)), ("Blind bores", len(holes)),
                          ("Dowel size", f'Ø{num(spec["dowel_diameter_mm"])} × {num(spec["dowel_length_mm"])}'),
                          ("Bore diameter", "Ø" + num(spec["hole_diameter_mm"]))])
        pages.append(intro + summary + _layout(model, joints, holes))
        for wing in ("L", "R"):
            levels = sorted({j["level"] for j in joints if j["wing"] == wing})
            for index in range(0, len(levels), 5):
                pages.append(_schedule(wing, levels[index:index+5], joints, holes, spec))
    else:
        failures = "".join(f'<li>{escape(f)}</li>' for f in joinery["failures"])
        intro += f'<aside>No bored assembly or schedules. Review these failed limits.</aside><ul>{failures}</ul>'
    limits = _facts([("Face embedment", num(spec["face_embed_mm"])),
                     ("Min. cover", num(spec["min_cover_mm"])),
                     ("Min. web", num(spec["min_web_mm"])),
                     ("Min. end gap", num(spec["min_end_clearance_mm"]))])
    details = ''.join(f'<li>{escape(x)}</li>' for x in joinery["assumptions"] + joinery["unresolved"])
    pages.append(('<h1>Design basis</h1>' if pages else intro) + f'''<h2>Candidate · {escape(spec["candidate_id"])}</h2>
<p>{escape(source["locator"])}<br>{escape(source["applicability"])}</p>
<h2>Declared limits in mm</h2>{limits}
<p>The face embedment sets the dowel position. The remaining length enters the horizontal board.
Leave the specified end gap at both blind ends.</p>{_tolerances(joinery.get("tolerance_checks"))}
<h2>Assembly assumptions and open checks</h2><ul>{details}</ul>
<p>The original panel drawings show the nominal outlines and pivot holes.
The separate joinery study covers the proposed dowel holes. Do not scale the diagrams.</p>
<nav><a href="shelf-review.html">Original panel review</a>
<a href="../reports/shelf-joinery.json">Calculation report</a></nav>''')
    sections = []
    for i, page in enumerate(pages, 1):
        sections.append(f'''<section><header>Image2Project &nbsp; / &nbsp; Rotating shelf · joinery
<span>Engineering draft · mm &nbsp; {i} / {len(pages)}</span></header>{page}
<footer>Revision &nbsp;{escape(revision)}<br>Job &nbsp;{escape(job_id)}
 · Hardware unverified · Production release NONE</footer></section>''')
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rotating shelf · Joinery review</title><style>{_STYLE}</style></head>
<body>{"".join(sections)}</body></html>'''.encode("utf-8")


_STYLE = """
* {box-sizing:border-box}
body {margin:0; background:#e9edec; color:#16373a; font:14px/1.42 Arial,sans-serif; font-variant-numeric:tabular-nums}
section {margin:24px auto; max-width:940px; padding:4%; background:white; overflow-wrap:anywhere}
header,nav {display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; border-top:2px solid; padding:9px 0}
header,small {font-size:11px; text-transform:uppercase; letter-spacing:.07em}
header span,aside {color:#914425; font-weight:bold}
h1 {margin:.3em 0; font-size:2.2em; line-height:1.1; letter-spacing:-.04em}
h2 {font-size:1.25em; margin:.75em 0 .5em}
h3 {font-size:1em; margin:0}
p,ul,figcaption {margin:.55em 0; color:#385656}
ul {padding-left:1.2em}
aside {margin:1.4em 0; padding:1em; background:#fcf6ec; border-left:3px solid}
.facts,.pair {display:grid; grid-template-columns:repeat(4,minmax(0,1fr))}
.facts {background:#eef5f3; border-block:1px solid #a4bdbb; margin-bottom:.8em}
.facts div {padding:.55em .65em; font-size:1.16em; font-weight:bold}
small {display:block; font-weight:normal}
.pair {grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin-top:1em}
figure {margin:0; padding:9px 12px; border:1px solid #bfd0ce}
svg {display:block; width:100%}
text {fill:#16373a; font:bold 12px Arial,sans-serif}
figcaption {font-size:.92em; margin:0}
table {width:100%; border-collapse:collapse; font-size:.94em}
th,td {padding:.4em; border-bottom:1px solid #d7e2df; text-align:right}
th:first-child {text-align:left}
thead {background:#eef5f3}
tbody tr:nth-child(even) {background:#f6f8f8}
.schedule tr:nth-child(6n+1) {border-top:1px solid #567c7e}
.schedule td:nth-child(2) {font-weight:bold}
.scroll {overflow-x:auto}
nav {border-color:#bfd0ce; border-width:1px; margin-top:16px}
a {color:#09665b; text-underline-offset:2px}
.pass {color:#106454}
.fail {color:#ad251f}
footer {border-top:1px solid #79918d; margin-top:16px; padding-top:9px; font:11px/1.6 monospace}
@media screen and (max-width:640px) {
 section {margin:12px auto}
 .facts {grid-template-columns:1fr 1fr}
 .pair {grid-template-columns:1fr}
 table {font-size:12px}
 th,td {padding:.4em .25em}
 .schedule {min-width:520px; white-space:nowrap}
}
@page {size:A4 portrait; margin:10mm}
@media print {
 body {background:white; font-size:9pt; print-color-adjust:exact; -webkit-print-color-adjust:exact}
 section {margin:0; padding:0}
 section+section {break-before:page}
 h1,h2,h3 {break-after:avoid}
 tr,figure,.pair {break-inside:avoid}
 th,td {padding:.21em .3em}
 .scroll {overflow:visible}
 header,small,footer {font-size:8pt}
}
"""
