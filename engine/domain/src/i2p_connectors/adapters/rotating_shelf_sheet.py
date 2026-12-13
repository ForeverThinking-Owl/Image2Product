"""Print review from the same local profiles as the panel DXFs. No CAD runtime."""
from html import escape
from math import sqrt

from i2p_math.precision import format_number as num
from .rotating_shelf_drawings import panel_info


def _outline(path, x, y, scale):
    """Map an entire UV profile to the screen, including its reversed Y direction."""
    def point(pair):
        return f'{x+pair[0]*scale:.6f} {y-pair[1]*scale:.6f}'

    data = 'M' + point(path['start'])
    for edge in path['segments']:
        if edge['kind'] == 'LINE':
            data += 'L'
        else:
            r = edge['radius'] * scale
            sweep = int(edge['kind'] == 'ARC_CW')
            data += f'A{r:.6f} {r:.6f} 0 0 {sweep} '
        data += point(edge['to'])
    return f'<path class="board" d="{data}Z"/>'


def _dim(x, y, span, value, vertical=False):
    angle = -90 if vertical else 0
    return (f'<g transform="translate({x} {y}) rotate({angle})">'
            f'<path d="M0 -4V4 M0 0H{span} M{span} -4V4"/>'
            f'<text x="{span/2}" y="-5">{num(value)}</text></g>')


def _drawing(title, content):
    return f'<svg viewBox="0 0 330 200" role="img" aria-label="{title}">{content}</svg>'


def _flat(info):
    width, height = info['width_mm'], info['height_mm']
    s = min(248 / width, 129 / height)
    w, h = width*s, height*s
    x, y = 174 - w/2, 99 + h/2
    drawing = _outline(info['outline'], x, y, s)
    drawing += _dim(x, y+25, w, width) + _dim(x-13, y, h, height, True)
    if info['bore_center_mm']:
        u, v = info['bore_center_mm']
        a, b = x+u*s, y-v*s
        r = info['bore_diameter_mm']*s/2
        drawing += (f'<circle cx="{a}" cy="{b}" r="{r}"/>'
                    f'<path class="axis" d="M{x-4} {b}H{a+r+8} M{a} {y+4}V{b-r-8}"/>'
                    f'<path d="M{a} {b-r}L{a+28} 18H274"/>'
                    f'<text x="224" y="14">Ø{num(info["bore_diameter_mm"])} THRU</text>')
        return _drawing('Left arm with through bore', drawing)
    arc, = (e for e in info['outline']['segments'] if e['kind'] == 'ARC_CCW')
    # The sector is symmetric about the 45-degree radius in its local frame.
    mid = (arc['center'][0]+arc['radius']/sqrt(2))*s
    drawing += (f'<path d="M{x+mid} {y-mid}L235 32H313"/>'
                f'<text x="274" y="27">R{num(arc["radius"])}</text>')
    return _drawing('Left sector and outside radius', drawing)


def _uprights(left, right):
    width = left['width_mm']
    s = min(84/width, 142/max(left['height_mm'], right['height_mm']))
    w = width*s
    drawing = ''
    for side, x, info in [('L', 145-w, left), ('R', 185, right)]:
        height = info['height_mm']
        drawing += _outline(info['outline'], x, 168, s)
        drawing += _dim(x-16 if side == 'L' else x+w+32, 168, height*s, height, True)
        drawing += _dim(x, 168-height*s-8, w, width)
        drawing += f'<text x="{x+w/2}" y="188">{side}</text>'
    return _drawing('Left and right panel elevations at a common scale', drawing)


def _corner(section):
    arc, = (e for e in section['segments'] if e['kind'] == 'ARC_CCW')
    r = arc['radius']
    x, y = arc['to']
    # Clip a magnified view of the real end section. The DXF retains its full span.
    scale = 31/r
    shape = _outline(section, 112-x*scale, 77+(y-r)*scale, scale)
    return (f'<svg viewBox="0 0 225 96" role="img" aria-label="Back corner section">'
            '<clipPath id="detail"><rect x="12" y="9" width="110" height="78"/></clipPath>'
            f'<g clip-path="url(#detail)">{shape}</g>'
            '<path d="M103 68L136 35H212"/><text x="174" y="29">R'+num(r)+'</text></svg>')


def _link(part):
    name = escape(part['id'])
    return f'<a href="panels/{name}.dxf">{name}</a>'


def _card(title, qty, drawing, note):
    return (f'<div class="card"><h2>{title}<small>{qty//2} per wing · {qty} total</small></h2>{drawing}'
            f'<p>{note}</p></div>')


def _profiles(model, panels):
    def info(name):
        return panel_info(model, panels[name])

    arm, sector, back = info('L-A0'), info('L-E0'), info('L-02')
    count = model['nominal_inputs']['opening_count']+1
    u, v = arm['bore_center_mm']
    nose, = (e for e in arm['outline']['segments'] if e['kind'] == 'ARC_CCW')
    result = _card('Arm', 2*count, _flat(arm), f'Nose R{num(nose["radius"])} · Bore centre X {num(u)}, Y {num(v)}')
    result += _card('Sector', 2*count, _flat(sector), 'The arc runs between the two straight returns.')
    for suffix, name in [('01', 'Divider'), ('02', 'Back blank')]:
        l, r = [panels[w+'-'+suffix] for w in 'LR']
        result += _card(name, 2, _uprights(info(l['id']), info(r['id'])),
                        f'{_link(l)} &nbsp; {_link(r)} · {info(l["id"])["basis"]} elevation')
    return (f'<div class="profiles">{result}</div><div class="corner">{_corner(back["section"])}'
            '<div><h2>Back edge · enlarged end section</h2>'
            '<p>Carry the round along the full height at the outer, rear corner of each back. '
            'The face outline shows the rectangular blank. Refer to the separate section in its DXF.</p></div></div>')


def _status(value):
    color = {'FAIL': 'fail', 'PASS': 'pass'}.get(value, 'open')
    return f'<b class="{color}">{escape(value.replace("_", " "))}</b>'


def _facts(items):
    return '<div class="facts">'+''.join(f'<div><small>{label}</small>{v}</div>' for label, v in items)+'</div>'


def _levels(model, panels):
    levels = model['derived']['level_bases_mm']
    rows = ''
    for k, (zl, zr) in enumerate(zip(levels['L'], levels['R'])):
        row = f'<th>{k:02d}</th>'
        for wing, base in [('L', zl), ('R', zr)]:
            row += (f'<td>{num(base)}</td><td>{_link(panels[wing+"-A"+str(k)])} &nbsp; '
                    f'{_link(panels[wing+"-E"+str(k)])}</td>')
        rows += f'<tr>{row}</tr>'
    return ('<table><thead><tr><th>Level</th><th>Left Z</th><th>Left DXF</th>'
            f'<th>Right Z</th><th>Right DXF</th></tr></thead><tbody>{rows}</tbody></table>')


def _pivot(pivot):
    if pivot['status'] == 'NEED_DATA':
        return ('<div class="notice"><h3>Sleeve selection pending</h3>'
                '<p>Provide a candidate ID and applicable source for a plain, unflanged sleeve. '
                'Record bounds for the shaft, finished hole, installed inside diameter, sleeve outside '
                'diameter and length, and panel thickness. Specify running and housing clearance limits '
                'and the minimum wall. Nominal radial space alone cannot establish fit.</p></div>')
    rows = ''
    for check in pivot['checks']:
        a, b = check['interval_mm']
        low, high = check['limits_mm']
        limit = ('&gt; ' if check['strict_minimum'] else '≥ ')+num(low)
        if high is not None:
            limit += ' · ≤ '+num(high)
        rows += (f'<tr><th>{escape(check["label"])}</th><td>{num(a)} … {num(b)}</td>'
                 f'<td>{limit}</td><td>{num(check["margin_mm"])}</td><td>{_status(check["status"])}</td></tr>')
    name = escape(pivot['candidate']['candidate_id'])
    return (f'<p>Candidate <strong>{name}</strong> · One sleeve per arm, flush with the lower face. '
            'Clearances are diametral. Negative housing clearance indicates interference.</p>'
            '<table><thead><tr><th>Check</th><th>Worst case range</th><th>Limits</th>'
            f'<th>Margin</th><th>Result</th></tr></thead><tbody>{rows}</tbody></table>')


def sheet(model, pivot, revision, job_id, wall_status):
    """Return a standalone review. All links resolve beside the engineering index."""
    d = model['derived']
    p = model['nominal_inputs']
    panels = {part['id']: part for part in model['parts'] if part['kind'] == 'PANEL'}
    n = pivot['nominal']
    facts = _facts([('Height', num(p['height_mm'])), ('Panels', len(panels)),
                    ('Thickness', num(p['panel_mm'])), ('Openings per wing', p['opening_count'])])
    stack = _facts([('Level pitch', num(d['pitch_mm'])), ('Right lift', num(p['level_offset_mm'])),
                    ('Paired gap', num(d['overlap_gap_mm'])), ('To next pair', num(d['adjacent_pair_gap_mm']))])
    axis = _facts([('Shaft', 'Ø'+num(n['shaft_od_mm'])), ('Bore', 'Ø'+num(n['finished_bore_mm'])),
                   ('Radial space', num(n['radial_space_mm'])), ('Arm bores', len(n['arm_ids']))])

    def page(number, title, body):
        return f'''<section><header><strong>Image2Project &nbsp; / &nbsp; Rotating corner shelf</strong>
<span>Engineering draft &nbsp; {number} / 2</span></header><h1>{title}</h1>{body}
<footer>Revision &nbsp;{escape(revision)}<br>Job &nbsp;{escape(job_id)} · Production release NONE</footer></section>'''

    first = page(1, 'Panel profiles', f'''{facts}
<p>Nominal dimensions in mm · Each view is fitted to its frame. Do not scale the print.</p>
<p>Horizontal views show the left wing at 90°. The right wing swaps X and Y.
Measure from the lower left of each bounding box with Y up.</p>{_profiles(model, panels)}
<p>Part IDs link to the individual DXFs. See <a href="panel-register.csv">panel register</a>
for each drawing frame. No allowance for tooling, finishing or edge banding is included.</p>''')
    second = page(2, 'Levels &amp; pivot', f'''{stack}
<p>Bottom faces in mm above Z&nbsp;=&nbsp;0. At each level, A is the arm and E is the sector.</p>
{_levels(model, panels)}<h2>Pivot dimensions <span>{_status(pivot['status'])}</span></h2>{axis}
{_pivot(pivot)}
<h3>Wall path &nbsp; {_status(wall_status)} &emsp; Hardware &nbsp; {_status('NOT_RUN')}</h3>
<p>The wall check covers only the selected symmetric motion in an ideal corner. A failed path rules out
that placement. The shaft and caps remain placeholders. Confirm materials, joints, load capacity, retention,
stops and stability before fabrication.</p>''')
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rotating corner shelf · Engineering draft</title><style>{_STYLE}</style></head>
<body>{first}{second}</body></html>'''.encode('utf-8')


_STYLE = """
* {box-sizing:border-box}
body {margin:0; background:#e9edec; color:#16373a; font:14px/1.35 Arial,sans-serif; font-variant-numeric:tabular-nums}
section {margin:24px auto; padding:4%; background:white; max-width:900px}
header, h2 {display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between}
header, small {text-transform:uppercase; letter-spacing:.08em; font-size:11px; color:#446364}
header {border-top:3px solid #17383c; padding-top:9px}
header span {color:#914425; font-weight:bold}
h1 {margin:.45em 0; font-size:2.4em; letter-spacing:-.04em; line-height:1.1}
h2 {font-size:1.28em; margin:1em 0 .6em; letter-spacing:-.02em}
h3 {font-size:1em; margin:1.1em 0 .5em}
p {margin:.6em 0; color:#385656; overflow-wrap:anywhere}
.facts, .profiles {display:grid; grid-template-columns:repeat(4,1fr)}
.facts {background:#eef5f3; border-block:1px solid #a4bdbb; margin-bottom:.8em}
.facts div {padding:.48em .72em; font-size:1.35em; font-weight:bold; overflow-wrap:anywhere}
small {display:block; font-weight:normal}
.profiles {grid-template-columns:1fr 1fr; gap:12px; margin:14px 0}
.card {padding:12px 14px; border:1px solid #bfd0ce}
.card h2, .corner h2, .notice h3 {margin:0}
.card p, .corner p {font-size:.93em; margin:4px 0 0}
.corner {display:flex; align-items:center; gap:14px; padding:4px 0; margin-bottom:10px; border-block:1px solid #bfd0ce}
.corner svg {width:30%; flex:none}
svg {display:block; width:100%}
svg path, circle {fill:none; stroke:#597576; stroke-width:1}
.board, circle {stroke:#155753; stroke-width:1.5; fill:#dfefec}
circle {fill:white}
.axis {stroke:#aa522b; stroke-dasharray:6 3 1 3}
text {fill:#143538; font:bold 13px Arial,sans-serif; text-anchor:middle}
a {color:#09665b; text-underline-offset:2px}
b {font-size:.87em; letter-spacing:.04em}
.pass {color:#106454}
.fail {color:#b22620}
.open {color:#8d461a}
.notice {padding:14px; background:#fcf6ec; border-left:3px solid #ad612c; margin:1.5em 0}
table {width:100%; border-collapse:collapse; font-size:.94em}
tr {break-inside:avoid}
th, td {padding:.42em; border-bottom:1px solid #d7e2df; text-align:right; overflow-wrap:anywhere}
th:first-child {text-align:left}
thead {color:#466361; background:#eef5f3}
footer {border-top:1px solid #79918d; margin-top:16px; padding-top:9px; font:11px/1.6 monospace; overflow-wrap:anywhere}
@media screen and (max-width:640px) {
  section {margin:12px auto}
  .profiles {grid-template-columns:1fr}
  .facts {grid-template-columns:1fr 1fr}
  .corner {display:block; padding-bottom:12px}
  .corner svg {width:200px}
  table {font-size:12px; table-layout:fixed}
  th, td {padding:.35em .2em}
}
@page {size:A4 portrait; margin:10mm}
@media print {
  body {background:white; font-size:9.5pt; print-color-adjust:exact; -webkit-print-color-adjust:exact}
  section {padding:0; margin:0}
  section+section {break-before:page}
  header, small, footer {font-size:8pt}
  .profiles {gap:9px; margin:10px 0}
  .card {padding:9px 12px; break-inside:avoid}
  .corner, .notice {break-inside:avoid}
  th, td {padding:.2em .38em}
}
"""
