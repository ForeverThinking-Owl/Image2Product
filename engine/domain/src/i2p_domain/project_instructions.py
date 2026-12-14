"""Printable instructions and a numbered, illustrative separation of the reviewed panels."""
from html import escape
from .assembly_guide import projection
from i2p_math.precision import format_number as fmt

SCOPE = ("Nominal panels, one straight insertion at a time. Hold the base and support every loose panel. "
         "Verify stability, actual connectors, tool handling, fits and retention separately. No production release.")


def view(ir):
    plan = ir["installation"]
    keys = [s["part"] for s in plan["steps"]]+plan["pending"]
    parts = [dict(id=k,**{name:[ir["parts"][k][name][a] for a in "xyz"] for name in ("origin_mm","size_mm")}) for k in keys]
    svg = projection(parts,plan["exploded_mm"],{k:i for i,k in enumerate(keys,1)})
    return svg.replace("STAGED PARTS / NOMINAL ENVELOPES","EXPLODED VIEW / PANEL KEY").replace(
        "Staged assembly envelopes","Numbered panel view").replace("NOT TO SCALE","DISPLAY ONLY / SEE STEP LIST FOR ENTRY SIDES")


def overview(plan):
    rows = [f'<details><summary>Installation · {plan["status"]} · {len(plan["steps"])} steps</summary>']
    rows.append('<p>'+SCOPE+'</p><ol>')
    for s in plan["steps"]:
        rows.append(f'<li>{escape(s["part"])} · {s["side"]} · {len(s["fittings"])} positions</li>')
    rows.append('</ol>')
    for key,title in (("pending","Unplaced"),("open_interfaces","Unresolved mounting"),("blocked_motion","Motion obstruction")):
        if plan[key]:
            rows.append(f'<p><strong>{title}</strong> '+escape(", ".join(plan[key]))+'</p>')
    for d in plan["diagnostics"]:
        why = d.get("requires",[])+d.get("blockers",[])
        for p in d.get("paths",[]):
            if p["blockers"]:
                why.append(p["side"]+" "+", ".join(p["blockers"]))
        for c in d.get("access",[]):
            why.append(c["id"]+" "+c["kind"]+" "+", ".join(c["blockers"]))
        rows.append('<p>'+escape(d.get("part","")+" · "+" / ".join(why))+'</p>')
    return "".join(rows)+"</details>"


def page(doc):
    ir = doc["product_ir"]
    plan = ir["installation"]
    policy = plan["policy"]
    hardware = {h["id"]:h for h in ir["fabrication"]["hardware"]}
    out = ['''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Panel installation</title><style>*{box-sizing:border-box}body{margin:auto;max-width:1120px;background:#eff3f0;color:#173b36;font:16px/1.55 system-ui;padding:3vw}
header,article,details{background:white;border-radius:16px;padding:22px;margin:16px 0;overflow-wrap:anywhere}h1,h2{line-height:1.2;margin:10px 0}
nav{display:flex;gap:18px;flex-wrap:wrap}a{color:#076751}small{font-weight:650;color:#38786e}img{width:100%;max-height:520px}
table{border-collapse:collapse;font-size:13px;width:100%}td,th{padding:7px;text-align:left;border-bottom:1px solid #d5dfda}strong{color:#9b4716}
@media print{body{padding:0;font-size:11pt}nav{display:none}article,tr{break-inside:avoid}td,th{padding:4px}a{text-decoration:none}}
</style><body><header><small>IMAGE2PROJECT　 /　 INSTALLATION　 ·　 R'''+str(doc["revision"])+'''</small>
<h1>Assembly sequence</h1><nav><a href="index.html#assembly">Interactive replay</a><a href="drawings.html">Drawings</a>
<a href="bom.csv">BOM</a><a href="placements.csv">Placements</a><a href="assembly-steps.csv">Step list</a>
<a href="assembly-checks.csv">Access checks</a><a href="assembly.json">Evidence</a></nav>''']
    out.append('<p>'+SCOPE+'</p><img src="assembly-order.svg" alt="Numbered exploded view"><p>Numbers follow the step list. '
               'Any remaining numbers are unplaced panels. The illustration is separate from the tested paths.</p></header>')
    out.append(overview(plan).replace("<details>","<details open>"))
    out.append('<article><h2>Before fitting</h2><p>Match each finished part to the drawings. Check markings, entry faces, '
               'edge bands, bore alignment and stock thickness. Use independent fixtures where needed. Entry denotes the starting '
               'side in the drawing frame. Move toward the seated position. Lengths in mm.</p>')
    out.append(f'<p>Driver envelope Ø{fmt(policy["driver_diameter_mm"])} × {fmt(policy["driver_length_mm"])}. '
               f'Lead {fmt(policy["lead_mm"])}. Fixtures {len(policy["fixtures"])}. '
               +('Declared workspace.' if 'workspace' in policy else 'Workspace unrestricted.')+' '
               +escape(policy.get("source","Trial assumptions."))+' Values omitted by the source use trial defaults.</p></article>')
    for s in plan["steps"]:
        key = s["part"]
        p = ir["parts"][key]
        out.append(f'<article id="step-{s["number"]}"><small>STEP {s["number"]:02d}　 /　 '+escape(p["role"])+
                   '</small><h2>'+escape(key)+'　·　'+' × '.join(fmt(x) for x in p["finished_mm"])+' mm</h2>')
        out.append('<nav><a href="index.html#assembly-'+str(s["number"])+'">Replay this step</a>'+
                   ''.join(f'<a href="drawings.html#{v}">{v}</a>' for v in s["sheets"])+'</nav>')
        out.append('<p>'+escape(s["instruction"])+'</p>')
        other = [r["side"] for r in s["paths"] if not r["blockers"] and r["side"]!=s["side"]]
        if other:
            out.append('<p>Other clear sides at this step · '+", ".join(other)+'</p>')
        if s["fittings"]:
            out.append('<table><tr><th>Position</th><th>SKU</th><th>Parts</th><th>Joint centre XYZ</th><th>Access</th></tr>')
            for c in s["checks"]:
                h = hardware[c["id"]]
                fields = [h["id"],h["sku"]," / ".join(h["parts"]),", ".join(fmt(h["center_mm"][a]) for a in "xyz"),
                          c["kind"]+" / "+c["status"]]
                out.append('<tr>'+''.join('<td>'+escape(v)+'</td>' for v in fields)+'</tr>')
            out.append('</table>')
        out.append('<p>□ Verify seating and alignment　 □ Check retention and clearance</p></article>')
    return "".join(out+['</body></html>']).encode()
