"""Revision-local production preview. Never infer completion, tolerance or release."""
import base64
import gzip
import io
import hashlib
import json
from functools import lru_cache
import os
import re
import time
import secrets
from html import escape
from pathlib import Path

from library import atomic, read, require
import calculation_view

QUERIES = {"production guide", "生产交底"}
TEMPLATE = Path(__file__).with_name("production-guide.html").read_text(encoding="utf-8")


def e(value):
    return escape(str(value if value is not None else "—"))


def tr(en, zh):
    return '<span lang="en">'+e(en)+'</span><span lang="zh-CN">'+e(zh)+'</span>'


def dims(values):
    return " × ".join(e(v) for v in values) if values else "—"


def table(headers, rows):
    return ('<div class="scroll"><table><thead><tr>'+''.join('<th>'+x+'</th>' for x in headers)+
            '</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+x+'</td>' for x in row)+'</tr>'
                                          for row in rows)+'</tbody></table></div>')


def jump(key, text):
    return '<a href="#'+e(key)+'">'+text+'</a>'


def point(cut):
    return cut.get("finished_point_mm",cut["point_mm"])


def review(doc):
    ir = doc["product_ir"]
    ops = {x["id"]:x for x in ir["operations"]}
    order = ir["sequence"]
    require(len(set(order))==len(order)==len(ops)==len(ir["operations"]) and set(order)==set(ops))
    def verify(valid,ref):
        if not valid:
            raise ValueError("Drawing / operation conflict · "+ref)
    refs = {c["operation"]:sheet["id"] for sheet in ir["drawings"]["sheets"] for c in sheet.get("cuts",[])}
    seen = set()
    for key in order:
        op = ops[key]
        verify(set(op["predecessors"])<=seen and set(op["part_ids"])<=ir["parts"].keys(),
               refs.get(key,"sequence")+" / "+key+" · "+", ".join(sorted(set(op["predecessors"])-seen)))
        seen.add(key)
    features = {f["hole_id"]:f for f in ir["fabrication"]["features"]}
    cuts = {}
    for sheet in ir["drawings"]["sheets"]:
        if sheet.get("cuts"):
            part = ir["parts"][sheet["part"]]
            plane = "uvn".replace(sheet["face"][0],"")
            ref = sheet["id"]+" / "+", ".join(c["operation"] for c in sheet["cuts"])
            verify(plane==sheet["plane"] and sheet["axes"]=="".join(part["axes"]["uvn".index(a)] for a in plane),ref)
        for cut in sheet.get("cuts",[]):
            key = cut["operation"]
            ref = sheet["id"]+" / "+key
            verify(key not in cuts and key in ops and order[cut["step"]-1]==key
                    and ops[key]["part_ids"]==[sheet["part"]] and sheet["face"]==cut["face"] and plane==cut["plane"],ref)
            verify((ops[key].get("datum")=="FINISHED")==("finished_point_mm" in cut),ref)
            if cut["kind"]=="SUPPORT_BORE":
                original = features[cut["id"]]
                if not (original["part_id"]==sheet["part"] and original["entry_face"]==cut["face"] and
                        cut["point_mm"]==[original["local_entry_mm"][a] for a in plane] and
                        original["depth_mm"]==cut["depth_mm"] and original["diameter_mm"]==cut["diameter_mm"]):
                    raise ValueError("Drawing mismatch "+sheet["id"]+" / "+key)
                axis = part["axes"]["uvn".index(sheet["face"][0])]
                verify(cut["direction"]==("-" if sheet["face"].endswith("_max") else "+")+axis,ref)
                require(ops[key]["entry_face"]==cut["face"] and ops[key]["feature"]==cut["id"])
            bands = ["band:"+sheet["part"]+":"+edge for edge,row in part["edges"].items() if row["band_mm"]]
            if "finished_point_mm" in cut:
                expected = [x+part["edges"][edge]["band_mm"] for x,edge in zip(cut["point_mm"],("uMin","vMin"))]
                verify(plane=="uv" and bands and cut["finished_point_mm"]==expected and
                        all(band in seen and order.index(band)<order.index(key) for band in bands),ref)
            else:
                verify(all(band in seen and order.index(key)<order.index(band) for band in bands),ref)
            cuts[key] = cut
    quality = ir["quality"]
    for check in quality["characteristics"].values():
        require(check["part"] in ir["parts"] and check["operation"] in ops)
        if check["feature"]:
            cut = cuts[check["operation"]]
            require(check["feature"]==cut["id"] and check["face"]==cut["face"])
            if check["metric"].startswith("position_"):
                index = cut["plane"].index(check["metric"][-1])
                require(float(check["nominal"])==float(point(cut)[index]))
    return dict(revision=doc["revision"],parts=len(ir["parts"]),operations=len(order),
                drawing=ir["drawings"]["status"],installation=ir["installation"]["status"],
                quality=quality["status"],missing_limits=quality["missing_limits"],
                failures=ir["failed"],blockers=ir["blockers"],production_release="NONE",
                machine_execution="DISABLED",manufacturing_status="HOLD")


def dimension_chain(ir,sheet,cut):
    """Return the nominal spans in the drawing frame. Never infer a fit tolerance."""
    p = ir["parts"][sheet["part"]]
    axis = "uvn".index(cut["face"][0])
    chain = dict(thickness_mm=p["core_mm"][axis],depth_mm=cut["depth_mm"],
                 wall_mm=p["core_mm"][axis]-cut["depth_mm"],through=cut["through"])
    chain["axes"] = []
    for i,a in enumerate(cut["plane"]):
        j = "uvn".index(a)
        offset = p["edges"].get(a+"Min",{}).get("band_mm",0)
        far = p["edges"].get(a+"Max",{}).get("band_mm",0)
        width = cut.get("size_mm",[0,0])[i]
        start = cut["point_mm"][i]
        end = p["core_mm"][j]-start-width
        require(abs(p["finished_mm"][j]-offset-start-width-end-far)<1e-6)
        chain["axes"].append(dict(axis=a,near_band_mm=offset,core_position_mm=start,
            feature_span_mm=width,remainder_mm=end,far_band_mm=far,finished_mm=p["finished_mm"][j]))
    if cut["kind"]=="COUNTERSINK":
        chain["cone_mm"] = (cut["head_mm"]-cut["diameter_mm"])/2
    return chain


def assembly_lessons(ir):
    """Bind each rehearsal to one selected Core approach and its receiving features."""
    plan = ir["installation"]
    parts = ir["parts"]
    hardware = {h["id"]:h for h in ir["fabrication"]["hardware"]}
    order = {key:i for i,key in enumerate(ir["sequence"],1)}
    cuts = {(c["connector"],sheet["part"]):(c,sheet) for sheet in ir["drawings"]["sheets"]
            for c in sheet.get("cuts",[]) if c["connector"] and not c["review_envelope"]}
    placed,rows = [],[]
    for s in plan["steps"]:
        part,side,delta = s["part"],s["side"],s["offset_mm"]
        row = dict(step=s["number"],part=part,entry=side,requires=s["requires"],placed=placed.copy(),
                   fittings=s["fittings"],sheets=s["sheets"],offset=delta,travel_mm=max(map(abs,delta)),
                   operations=[order[key] for key in s["operations"] if key in order],
                   prefit=[],after_seating=[],holds=[],phases=["pick"])
        require(s["number"]==len(rows)+1 and part in parts and part not in placed)
        base = side=="BASE"
        path_ok = base and not placed and not any(delta)
        if not base and placed and side in ("+x","-x","+y","-y","-z","+z"):
            i = "xyz".index(side[1])
            path_ok = (delta[i]*(1 if side[0]=="+" else -1)>0 and sum(bool(x) for x in delta)==1 and
                       any(p["side"]==side and p["offset_mm"]==delta and not p["blockers"] for p in s["paths"]))
        if not path_ok or not set(s["requires"])<=set(placed):
            row["holds"].append("PATH_OR_PREDECESSOR")
        if {c["id"] for c in s["checks"]}!=set(s["fittings"]):
            row["holds"].append("MISSING_ACCESS_CHECK")
        for check in s["checks"]:
            ident = check["id"]
            h = hardware.get(ident)
            if not h or check["status"]!="CLEAR" or check.get("blockers"):
                row["holds"].append(ident+" · "+check["status"])
                continue
            if h["method"]=="SCREW" and check["kind"]=="DRIVER":
                row["after_seating"].append(dict(id=ident,sku=h["sku"],axis=h["axis"],
                    diameter_mm=check["diameter_mm"],length_mm=check["length_mm"],approach_mm=check["approach_mm"]))
                continue
            receiver = next((p for p in h["parts"] if p in placed),None)
            pair = cuts.get((ident,receiver))
            if not pair or check["kind"]!="PREFIT" or h["method"] not in ("SUPPORT","DOWEL") or part not in h["parts"]:
                row["holds"].append(ident+" · UNVERIFIED_RECEIVER")
                continue
            c,sheet = pair
            axis,sign = check["axis"],-check["outward"]
            ref = check["origin_mm"]["xyz".index(axis)]
            begin = (h["start_mm"][axis]-ref)*sign
            end = begin+h["sign"]*sign*h["length_mm"]
            embed = max(begin,end)
            if (h["axis"]!=axis or c["direction"]!=("+" if sign>0 else "-")+axis or
                    min(begin,end)>=0 or not 0<embed<=c["depth_mm"]):
                row["holds"].append(ident+" · CHECK_AXIS")
                continue
            # Only draw the mating section when both datums can be recovered.
            local = None
            if h["method"]=="DOWEL" and (ident,part) in cuts and side[1:]==axis:
                mate = cuts[ident,part][0]
                if mate["direction"]==side and c["direction"]!=side:
                    local = dict(operation=order[mate["operation"]],face=mate["face"])
            if h["method"]=="SUPPORT" and side=="+z" and axis=="x" and "bearing_height_mm" in h:
                p = parts[part]
                boundary = p["origin_mm"][axis]+(p["size_mm"][axis] if sign>0 else 0)
                gap = (ref-boundary)*sign
                rise = h["bearing_height_mm"]-h["center_mm"]["z"]
                if gap>=0 and abs(p["origin_mm"]["z"]-h["bearing_height_mm"])<1e-6:
                    local = dict(gap_mm=gap,rise_mm=rise,thickness_mm=p["size_mm"]["z"])
            row["prefit"].append(dict(id=ident,receiver=receiver,sku=h["sku"],method=h["method"],local=local,
                operation=order[c["operation"]],mark=c["mark"],sheet=sheet["id"],direction=c["direction"],
                embed_mm=embed,remaining_mm=c["depth_mm"]-embed))
        if rows and rows[-1]["holds"]:
            row["holds"].append("EARLIER_HOLD")
        if part in plan["blocked_motion"]:
            row["holds"].append("BLOCKED_MOTION")
        if row["holds"]:
            row["phases"].append("hold")
        else:
            if row["prefit"]:
                row["phases"].append("prefit")
            row["phases"].extend(["anchor"] if base else ["align","insert"])
            if row["after_seating"]:
                row["phases"].append("driver")
            row["phases"].append("verify")
        row["seating_view"] = "insert" in row["phases"] and any(p["local"] for p in row["prefit"])
        rows.append(row)
        placed.append(part)
    return rows


def handoff(ir,full):
    """The host may not be able to read local HTML. Supply the same actionable data in MCP."""
    order = {k:i for i,k in enumerate(ir["sequence"],1)}
    ops = {r["id"]:r for r in ir["operations"]}
    blanks = {r["id"]:r for r in ir["materials"]["blanks"]}
    steps,materials,features = [],[],[]
    for pid,p in ir["parts"].items():
        stock = blanks.get(pid)
        materials.append(dict(part=pid,axes=p["axes"],material=p["material"]["id"],label=p["material"]["label"],basis=p["material"]["basis"],
                              rough_mm=[stock[k] for k in ("u_mm","v_mm","thickness_mm")] if stock else None,
                              grain=stock.get("grain_axis") if stock else None,core_mm=p["core_mm"],
                              finished_mm=p["finished_mm"]))
    for key,n in order.items():
        op = ops[key]
        row = dict(step=n,task=op["kind"],parts=op["part_ids"],after=[order[k] for k in op["predecessors"]])
        if key.startswith("band:"):
            row.update(edge=key.split(":")[-1],**op["values"])
        if key.startswith("place:"):
            row.update(sku=op["sku"],fitting=key[6:])
        steps.append(row)
    for sheet in ir["drawings"]["sheets"]:
        for c in sheet.get("cuts",[]):
            features.append(dict(step=order[c["operation"]],sheet=sheet["id"],mark=c["mark"],part=sheet["part"],
                face=c["face"],plane=c["plane"],direction=c["direction"],kind=c["kind"],
                datum="FINISHED" if "finished_point_mm" in c else "SUBSTRATE",point_mm=point(c),
                depth_mm=c["depth_mm"],diameter_mm=c.get("diameter_mm"),review_only=c["review_envelope"],
                size_mm=c.get("size_mm"),radius_mm=c.get("radius_mm"),head_mm=c.get("head_mm"),
                connector=c["connector"],chain=dimension_chain(ir,sheet,c) if not c["review_envelope"] else None))
    assembly = assembly_lessons(ir)
    checks = ir["quality"]["characteristics"]
    setup = ir["facts"].get("workshop",{}).get("value",{})
    result = dict(materials=materials,sequence=steps if full else steps[:64],features=features if full else features[:24],
                  truncated=not full and (len(steps)>64 or len(features)>24),trial_assembly=assembly,
                  hardware=ir["fabrication"]["bom"],setup=setup,inspection_items=len(checks),
                  required_evidence=ir.get("evidence_needed",[]),completion="UNVERIFIED")
    install = ir["installation"]
    result["access"] = dict(conflicts=conflicts(install),status=install["status"],pending=install["pending"],diagnostics=install["diagnostics"],
                            motion=install["blocked_motion"],interfaces=install["open_interfaces"])
    if full:
        result["connections"] = ir["fabrication"]["hardware"]
        result["inspection"] = [dict(id=key,step=order[c["operation"]],part=c["part"],metric=c["metric"],
                                   nominal=c["nominal"],limits=c["limits"],source=c["source"]) for key,c in checks.items()]
    return result


EDGE = {"uMin":"U−","uMax":"U+","vMin":"V−","vMax":"V+"}


def face_view(p, sheet):
    # Project local drawing coordinates. Keep the positive orthogonal axes explicit.
    plane, axes = sheet["plane"],sheet["axes"]
    swap = axes=="zy"
    finished = any("finished_point_mm" in c for c in sheet["cuts"])
    require(all(("finished_point_mm" in c)==finished for c in sheet["cuts"]))
    spans = [p["finished_mm"]["uvn".index(k)] for k in plane] if finished else sheet["span_mm"]
    w,h = spans[::-1] if swap else spans
    flip = swap and sheet["face"]=="n_min"
    scale = min(415/w,252/h)
    width,height = scale*w,scale*h
    x,y = 257-width/2,157-height/2
    zero = x+width if flip else x
    u,v = (plane[::-1] if swap else plane).upper()
    svg = [f'<svg viewBox="0 0 520 328" role="img" aria-label="{e(sheet["id"])}">',
           f'<rect x="{x}" y="{y}" width="{width}" height="{height}" fill="#d1e9e3" stroke="#315860" stroke-width="2"/>',
           f'<circle cx="{zero}" cy="{y+height}" r="4" fill="#ad530c"/>',
           f'<text x="{zero}" y="{y+height+19}" text-anchor="middle">0</text>',
           f'<text x="260" y="22" text-anchor="middle">{u}  {w} mm  {"←" if flip else "→"}</text>',
           f'<text transform="translate(31 157) rotate(-90)" text-anchor="middle">{v}  {h} mm →</text>']
    for c in sheet["cuts"]:
        a,b = point(c)[::-1] if swap else point(c)
        X,Y = zero+(-1 if flip else 1)*scale*a,y+height-scale*b
        start = X<257
        svg.append(f'<circle cx="{X}" cy="{Y}" r="5" stroke="white" stroke-width="2" fill="#9d4606"/>'
                   f'<text x="{X+(8 if start else -8)}" y="{Y-6}" text-anchor="{"start" if start else "end"}">{e(c["mark"])}</text>')
    return ''.join(svg)+'</svg>'


def assembly(parts,active=None,placed=None):
    boxes = []
    for key,p in parts.items():
        x,y,z = [p["origin_mm"][k] for k in "xyz"]
        a,b,c = [p["size_mm"][k] for k in "xyz"]
        pts = [(X+.52*Y,.27*X-.42*Y-Z) for Z in (z,z+c) for Y in (y,y+b) for X in (x,x+a)]
        boxes.append((x-y+z+(a-b+c)/2,key,pts))
    xx,yy = zip(*(pt for _,_,pts in boxes for pt in pts))
    scale = min(438/(max(xx)-min(xx)),260/(max(yy)-min(yy)))
    result = ['<svg viewBox="0 0 520 328" role="img" aria-label="ISO">']
    labels = []
    for _,key,pts in sorted(boxes):
        if placed is not None and key not in placed:
            continue
        points = [(260+(x-(max(xx)+min(xx))/2)*scale,164+(y-(max(yy)+min(yy))/2)*scale) for x,y in pts]
        colors = ("#ef973e","#fbd492","#ffe3ad") if active==key else ("#6faeab","#9bccc3","#cce7df")
        for order,color in zip(((1,3,7,5),(0,1,5,4),(4,5,7,6)),colors):
            coords = ' '.join('%.2f,%.2f'%points[i] for i in order)
            result.append(f'<polygon points="{coords}" stroke="#315860" fill="{color}"/>')
        if active in (None,key):
            X,Y = [(a+b)/2 for a,b in zip(points[0],points[5])]
            labels.append(f'<text x="{X}" y="{Y}" text-anchor="middle">{e(key)}</text>')
    return ''.join(result+labels)+'</svg>'


def machining(p,sheet,numbers,hardware,subset=False):
    rows = []
    for c in sheet["cuts"]:
        feature = c["kind"]
        if c["review_envelope"]:
            feature = tr("Envelope only · no drilling instruction","轮廓示意 · 不可作底孔指令")
        elif feature=="SLOT":
            feature = tr("Slot · minimum coordinates","槽 · 坐标最小角")+" "+dims(c["size_mm"])+" R"+e(c["radius_mm"])
        else:
            name = {"SUPPORT_BORE":("Support pin","托销孔"),"DOWEL_BORE":("Dowel","圆榫孔"),
                    "COUNTERSINK":("Countersink","沉头孔"),"BORE":("Bore","孔")}.get(feature,(feature,feature))
            feature = tr(*name)+" Ø"+e(c["diameter_mm"])+(" / Ø"+e(c["head_mm"]) if c.get("head_mm") else "")
        h = hardware.get(c["connector"],{})
        n = numbers[c["operation"]]
        rows.append([jump("op"+str(n),e(c["mark"])),feature+"<small>"+e(h.get("sku",""))+"</small>",
                     " / ".join(map(e,point(c))),e(c["depth_mm"])+" "+e(c["direction"]),
                     jump("q"+str(n),tr("Inspect","检验")) if not c["review_envelope"] else "—"])
    finished = "finished_point_mm" in sheet["cuts"][0]
    caption = tr("Finished datum · after banding","成品基准 · 封边后") if finished else tr("Substrate datum","净板基准")
    if sheet["axes"]=="zy":
        caption += " · "+tr("U from bottom / V from front","U 距底 / V 距前")
        if sheet["face"] in ("n_min","n_max"):
            caption += " · "+(tr("Front at right","前边在右") if sheet["face"]=="n_min"
                              else tr("Front at left","前边在左"))
    details = ""
    if finished:
        details = ('<details><summary>'+tr("Verify substrate coordinates","工艺复核 · 净板坐标")+'</summary>'+
                   "　".join(e(c["mark"])+" "+' / '.join(map(e,c["point_mm"])) for c in sheet["cuts"])+'</details>')
    suffix = "-pins" if subset else ""
    if subset:
        caption += ' · '+tr("Support bores only","仅显示托销孔")
    return ('<article id="sheet-'+e(sheet["id"]+suffix)+'"><h3>'+e(sheet["part"])+"　"+e(sheet["id"])+" · "+
            e(sheet["face"])+"　"+caption+'</h3><div class="split"><figure>'+face_view(p,sheet)+
            '<figcaption>'+tr("Marker size illustrative. Verify side before work.","标记大小仅作定位，作业前核对面别。")+
            '</figcaption></figure><div>'+table([tr("Mark","标记"),tr("Feature","特征"),
            e(" / ".join(sheet["plane"].upper())),tr("Depth / inward","深度 / 进刀"),tr("Check","核查")],rows)+
            details+'</div></div></article>')

@lru_cache(maxsize=1)
def viewer():
    """Reuse the exact offline Three.js core already pinned by the desktop distribution."""
    here = Path(__file__).resolve().parent
    base = here/"kernel"
    if not base.exists() and (here.parents[2]/"scripts/package.mjs").is_file():
        base = here.parents[2]/"dist/image2project-plugin/skills/image2project/scripts/kernel"
    lock = json.loads(read(here/"desktop.lock.json"))
    assets = json.loads(read(base/"viewer.json",lock["files"]["viewer.json"]))["assets"]
    source = "\n".join(read(here/name).decode().replace("\r\n","\n")
                       for name in ("production-detail.js","production-assembly.js","production-scene.js"))
    require("</script" not in source.lower())
    policy = base64.b64encode(hashlib.sha256(source.encode()).digest()).decode()
    # Compress the locked module once per process. Omit timestamps for repeatable guide hashes.
    buffer = io.BytesIO()
    with gzip.GzipFile(fileobj=buffer, mode="wb",mtime=0,compresslevel=6) as stream:
        stream.write(base64.b64decode(assets["three.core.js"],validate=True))
    return base64.b64encode(buffer.getvalue()).decode(),source,policy


def scene_data(ir):
    """Keep machining points, feature identifiers and route offsets in the engineering frame."""
    frames = handoff(ir,True)
    for row in frames["materials"]:
        part = ir["parts"][row["part"]]
        row.update(origin=part["origin_mm"],size=part["size_mm"],
                   bands={k:v["band_mm"] for k,v in part["edges"].items()})
    ids = ir["sequence"]
    cuts = {c["operation"]:c for sheet in ir["drawings"]["sheets"] for c in sheet.get("cuts",[])}
    geometry = {f["hole_id"]:f for f in ir["fabrication"]["features"]}
    for row in frames["features"]:
        cut = cuts[ids[row["step"]-1]]
        feature = geometry[cut["id"]]
        require(feature["part_id"]==row["part"])
        entry = feature["end_mm"] if cut["kind"]=="COUNTERSINK" else feature["entry_mm"]
        row.update(entry=entry,sheet_point=cut["point_mm"],
                   size=row.pop("size_mm"),head=row.pop("head_mm"),radius=row.pop("radius_mm"))
    for op,key in zip(frames["sequence"],ids):
        op["id"] = key
    frames.update(route=ir["installation"]["status"],quality=ir["quality"]["status"],
                  fixtures=ir["installation"]["policy"]["fixtures"],
                  supports=[{k:h[k] for k in ("id","parts","sku","start_mm","length_mm","diameter_mm","axis","sign")}
                            for h in ir["fabrication"]["hardware"] if h["method"]=="SUPPORT"])
    return frames


def render(doc,pin,summary):
    ir = doc["product_ir"]
    parts,quality,plan = ir["parts"],ir["quality"],ir["fabrication"]
    setup = ir["facts"].get("workshop",{}).get("value",{})
    ids = {key:i for i,key in enumerate(ir["sequence"],1)}
    blanks = {r["id"]:r for r in ir["materials"]["blanks"]}
    hardware = {r["id"]:r for r in plan["hardware"]}
    checks = quality["characteristics"]
    screens,marks,faces = [],{},[]
    for sheet in ir["drawings"]["sheets"]:
        if sheet.get("cuts"):
            p = parts[sheet["part"]]
            ref = "sheet-"+sheet["id"]
            title = e(sheet["part"]+" · "+sheet["face"]+" · "+sheet["id"])
            pins = [c for c in sheet["cuts"] if c["kind"]=="SUPPORT_BORE"]
            if pins:
                subset = len(pins)<len(sheet["cuts"])
                if subset:
                    screens.append(machining(p,dict(sheet,cuts=pins),ids,hardware,True))
                faces.append(jump(ref+("-pins" if subset else ""),title+" · "+tr("Support bores","托销孔")+" × "+str(len(pins))))
            screens.append(machining(p,sheet,ids,hardware))
            for cut in sheet["cuts"]:
                marks[cut["operation"]] = jump("sheet-"+sheet["id"],e(sheet["id"]+" / "+cut["mark"]))
    rows = []
    for key,p in parts.items():
        b = blanks.get(key,{})
        piece = [b[k] for k in ("u_mm","v_mm","thickness_mm")] if b else []
        start = ids.get("prepare:"+key)
        label = jump("op"+str(start),e(key)) if start else e(key)
        rows.append([label+"<small>"+e(p["axes"].upper())+"</small>",e(p["material"]["id"])+
                     "<small>"+e(p["material"]["label"])+"</small>"+
                     "<small>"+e(b.get("grain_axis"))+"</small>",dims(piece),dims(p.get("core_mm")),
                     "<br>".join(EDGE[k]+" "+e(r["band_mm"]) for k,r in p["edges"].items()
                                 if r["band_mm"]) or "—",dims(p["finished_mm"])])
    stock = table([tr("Part · axes","件号 · 轴向"),tr("Stock · grain","材料 · 纹向"),tr("Rough","毛坯"),
                   tr("Substrate","净板"),tr("Edge · thickness","封边 · 厚度"),tr("Finished","成品")],rows)
    fittings = "　".join(e(x["sku"])+" × "+e(x["quantity"]) for x in plan["bom"])
    stages = [tr("Identify","核图领料"),tr("Sequence","加工顺序"),tr("Setups","加工定位"),
              tr("Trial fit","装配预演"),tr("Inspection","首检交接"),tr("Calculations","计算审阅")]
    nav = ''.join(jump("s"+str(i),str(i)+"　"+title) for i,title in enumerate(stages,1))
    def heading(i,desc):
        return '<h2 id="s'+str(i)+'">0'+str(i)+'　'+stages[i-1]+'</h2><p>'+tr(*desc)+'</p>'
    missing = sum(1 for r in checks.values() if not r["source"])
    status = tr("HOLD · verify limits with quality","暂停 · 请质检员补齐检验标准") if missing else tr(
        "HOLD · check plans and actual specimens","暂停 · 核对计划与实际试件")
    body = [f'<header>Image2Project　 /　 V{doc["revision"]}　 ·　 mm <b>{tr("Planning only · no release","仅供工艺预演 · 未放行")}</b></header>',
            '<div id="station" hidden></div><div id="scene-note" hidden></div>',
            '<div class="hero"><div><small>'+e(doc["project_id"])+'</small><h1>'+tr("Production guide","生产交底")+
            '</h1><p>'+e(doc["brief"])+'</p><p>'+tr("Revision created","版本创建于")+' '+e(doc["created"])+
            '</p><small>SHA256　'+e(pin)+'</small><p class="warn">'+status+' · '+e(missing)+
            tr(" without limits"," 项缺限值")+'<br>'+tr("Core checks failed","Core 未通过项")+' '+e(len(summary["failed_checks"]))+' · '+
            e(summary["quality"])+'</p></div><figure>'+assembly(parts)+'</figure></div><nav>'+nav+'</nav>',
            '<p>'+tr("Frozen plan. Confirm currency, released drawings and shop instructions. No work or inspection has been logged here.",
                      "本页是版本快照。先核对现行版次、签发图纸和工艺规程。本页不记录完工、实测或签字。")+'</p>']
    evidence = (tr("Manifest only, no audit here","仅核对交付清单及文件，未执行完整审计")
                if summary["delivery"]=="MANIFEST_ONLY" else tr("Plan only, delivery unavailable","仅有计划，未见交付包"))
    body.append('<p>'+evidence+' · '+tr("No signed work order here. Confirm with quality and process engineering.",
                 "本页无签发工单。请质检和工艺人员核对放行依据。")+'</p>')
    # Keep a printable, spoken sequence even when the 3D module cannot start.
    cards = []
    for pid,p in parts.items():
        cards.append(e(pid)+" · "+e(p["material"]["label"])+" · "+tr("Net panel","净板")+" "+dims(p["core_mm"]))
    for sheet in ir["drawings"]["sheets"]:
        holes = [c for c in sheet.get("cuts",[]) if c["kind"]=="SUPPORT_BORE"]
        if not holes:
            continue
        c = holes[0]
        ref = tr("from finished edges","按成品边量") if "finished_point_mm" in c else tr("from substrate","按净板边量")
        points = "　".join(e(x["mark"])+" "+e(" / ".join(map(str,point(x)))) for x in holes)
        cards.append(e(sheet["part"])+" · "+tr("Support bores","托销孔")+" "+e(sheet["face"])+" · "+ref+
                     " "+e(sheet["plane"].upper())+" · "+points+" · "+tr("Inward","进刀")+" "+e(c["direction"]))
    if setup.get("supports"):
        cards.append(tr("Keep the fixture engaged. Fit the pins before seating the panel.",
                        "工装保持固定，先核对托销，再试放层板。")+" "+
                     "　".join(e(x["receiver"])+" / "+e(x["shelf"])+" "+tr("gap","间隙")+" "+e(x["gap_mm"])
                                for x in setup["supports"]))
    if ir["installation"]["steps"]:
        cards.append(tr("Trial sequence · verify clearance at every step","试装顺序 · 每步核对进入空间")+"　"+
                     " → ".join(e(x["part"]) for x in ir["installation"]["steps"]))
    cards.append(status+" · "+tr("Isolate mismatched parts. Never substitute these targets for measurements.",
                 "错版、受阻或翘动时暂停并隔离在制件，不得把标称值当作实测。"))
    body.append('<details id="briefing" open><summary>'+tr("Shift briefing · read aloud in mm","班前交底 · 请按毫米复述")+
                '</summary><ol>'+''.join('<li>'+card+'</li>' for card in cards)+'</ol></details>')
    if summary["changes"]:
        body.append('<section class="warn"><b>'+tr("Stop and isolate work in progress. Check against the prior revision.",
                    "改版复核 · 暂停流转，隔离在制件，核对原版与现版。")+'</b>')
        rows = []
        affected = [x["id"][5:] for x in summary["changes"] if x["id"].startswith("Part ")]
        if affected:
            body.append('<p>'+tr("Check cut stock, drilled parts and fitted assemblies containing these parts",
                                "核查已下料、已制孔的零件及含以下零件的在装总成")+' · '+e(" / ".join(affected))+'</p>')
        for change in summary["changes"]:
            key = change["id"]
            if key.startswith("Part "):
                name = tr("Recheck drawing","重核图纸")+' · '+e(key[5:])
                old,new = tr("Previous sheet","旧图待隔离"),tr("Verify revision","核对新版")
            elif key.startswith("band:"):
                _,pid,edge = key.split(":")
                name = tr("Edge · order / thickness / length","封边 · 顺序 / 厚度 / 净长")+' · '+e(pid)+' '+EDGE[edge]
                old,new = ((" / ".join(map(e,v)) if v else "—") for v in (change["before"],change["after"]))
            elif key.endswith(" · Z"):
                name = tr("Bearing height","承托面高度")+' · '+e(key)
                old,new = e(change["before"]),e(change["after"])
            elif "/" in key:
                name = tr("Inspect","检验")+' · '+e(key)
                def value(pair):
                    if pair is None:
                        return "—"
                    limits = pair[1]
                    return e(pair[0])+' · '+(" ～ ".join(map(e,limits)) if limits else tr("Check limits","核对限值"))
                old,new = value(change["before"]),value(change["after"])
            else:
                name = tr("Feature","加工特征")+' · '+e(key)
                old,new = e(change["before"]),e(change["after"])
            rows.append([name,old,new])
        body.append(table([tr("Affected item","受影响项目"),tr("Prior revision","上一版"),
                           tr("This revision","本版")],rows)+'</section>')
    if setup:
        body.append('<p class="warn">'+tr("Workshop study. Automatic export disabled. Check the fixture and hardware.",
                      "工艺试算，已禁用自动导出。请工艺人员核实工装及五金依据。")+'</p>')
        body.append('<p class="warn">'+tr("Study source","试算来源")+" · "+e(setup["source"]))
        if setup.get("fixture"):
            body.append('<br>'+tr("Keep receivers secured in fixture","保持侧板固定在工装上")+' '+e(setup["fixture"])+
                        ' · '+tr("Temporary support only. Fixture restraint is unverified.","仅临时支承，工装约束未验证，不得解除。"))
        body.append('</p>')
    if parts:
        body.append('<p class="warn">'+tr("Material IDs are planning references. Confirm grade, thickness and batch before issue.",
                    "料号仅供备料核对。发料前请确认板材等级、实际厚度和批次。")+'</p>')
    if faces:
        body.append('<p>'+'　'.join(faces)+'</p>')
    body += [heading(1,("Check one of each part, grain and thickness. Stop on a revision or stock mismatch.",
                         "每件各一块，先核件号、方向、厚度和批次。料签或版次不符时暂停领料。")),
             '<article>'+stock+'<p>'+tr("Trial hardware","试选五金")+'　'+fittings+'</p><small>'+
             tr("Read U × V × N in the stated axes. Minus is the low end, plus the high end. Check stock and allowances.",
                "尺寸按局部 U × V × N 排列。− 表示坐标小的一端，+ 表示大的一端。复核毛坯余量及实际库存。")+
             '　'+e(ir["materials"]["basis"])+'</small></article>',
             heading(2,("Follow prerequisites by part. Check actual completion before proceeding.",
                        "按件号逐步查看。核实前序实际完成情况，缺记录时暂停交接。点击图号查看对应孔位。"))]
    rows = []
    captions = {"prepare":("Size substrate","按净板定尺"),"band":("Band","封边"),
                "place":("Trial fitting","试配五金"),"inspect":("Inspect panel","检验板件"),"assembly":("Assembly","预装"),
                "final":("Final checks","总检"),"cut":("Machining","加工"),"feature":("Feature","加工特征")}
    inspection_ops = {c["operation"] for c in checks.values()}
    route = {step["part"]:step["number"] for step in ir["installation"]["steps"]}
    operations = {op["id"]:op for op in ir["operations"]}
    for k in ir["sequence"]:
        op = operations[k]
        tag = k.split(":")[0]
        title = tr(*captions.get(tag,(op["kind"],op["kind"])))
        if tag=="band":
            title += ' '+EDGE[k.split(":")[-1]]+' · '+tr("Thickness / length","厚度 / 净长")+' '+e(
                op["values"]["band_mm"])+' / '+e(op["values"]["length_mm"])
        if tag=="place":
            title += ' '+e(op.get("sku"))
        role = ("Quality","质检") if tag in ("inspect","final") else (
               ("Assembly","装配") if tag in ("place","assembly") else ("Fabrication","加工"))
        links = [marks[k]] if k in marks else []
        links.append('<a class="scene-link" href="#station" data-op="'+str(ids[k])+'">3D</a>')
        if k in inspection_ops:
            links.append(jump("q"+str(ids[k]),tr("Inspect","检验")))
        if tag=="assembly":
            links.append(jump("s4",tr("Trial fit","装配预演")))
        if tag=="final":
            links.append(jump("s5",tr("Inspection plan","检验计划")))
        if tag=="inspect" and op["part_ids"][0] in route:
            links.append(jump("fit"+str(route[op["part_ids"][0]]),tr("Placement","就位")))
        rows.append([f'<b id="op{ids[k]}">{ids[k]:02}</b>',e(" · ".join(op["part_ids"])),title+'<small>'+tr(*role)+'</small>',
                     " / ".join(jump("op"+str(ids[a]),str(ids[a])) for a in op["predecessors"]) or "—",
                     " · ".join(links) or "—",'<small>'+e(k)+'</small>'])
    body += [table(["#",tr("Part","件号"),tr("Task","动作"),tr("After","前序"),tr("References","图纸与核查"),"ID"],rows),
             heading(3,("Confirm the entry face and zero. Do not mirror or transfer this preview to a machine.",
                        "先确认面别与零点。孔按中心定位，槽按正轴最小角定位。基准不清时停下核图，禁止将预览直接用作机床输入。")),
             '<p>'+e(summary["drawing"])+' · '+tr('Planned sheets only','计划图纸，未签发')+'</p>',*screens,
             heading(4,("Check prior parts, fixtures, approach and access. Stop on obstruction or rocking.",
                        "核对前序、工装和操作空间。橙色为当前件就位示意。遇到受阻、翘动或支承不全时退回核查。")),
             '<p>'+e(summary["installation"])+' · '+tr("Nominal motion screen only","仅名义路径筛查")+'</p>']
    assembly_plan = ir["installation"]
    placed = set()
    for step,trial in zip(assembly_plan["steps"],assembly_lessons(ir)):
        current,side = step["part"],step["side"]
        placed.add(current)
        direction = tr("Secure at datum","固定基准件") if side=="BASE" else (
            tr("Enter from","从这侧进入")+' '+e(side)+'　'+tr("move toward","移动方向")+' '+
            e(("-" if side[0]=="+" else "+")+side[1:]))
        if side=="+z":
            direction += ' · '+tr("Lower from above","从上方往下放入")
        if step["methods"].get("SUPPORT"):
            direction = tr("Seat the pins on the receiving faces first. Check all bearing points after placement.",
                           "先在接收板指定内面装好托销，再放入层板。就位后逐点检查贴合，翘动时暂停。")+'<br>'+direction
        instructions = []
        for fitting in trial["prefit"]:
            instructions.append(tr("Before entry, verify","装入前核对")+" "+e(fitting["receiver"])+" · "+
                e(fitting["sheet"])+" / "+e(fitting["mark"])+" · "+e(fitting["sku"])+" · "+tr("Engagement","埋入")+
                " "+e(fitting["embed_mm"])+" mm")
        if side!="BASE":
            instructions.append(tr("Nominal travel","名义行程")+" "+e(trial["travel_mm"])+" mm")
        if trial["after_seating"]:
            instructions.append(tr("After seating, check driver access and pilot details separately.",
                                    "就位后再核对起子空间及导孔依据。"))
        if trial["holds"]:
            direction = tr("Hold and review","暂停并复核")+" · "+e(" / ".join(trial["holds"]))
            instructions = []
        direction += "".join("<br>"+r for r in instructions)
        step_refs = [jump("op"+str(ids[key]),str(ids[key])) for key in step["operations"] if key in ids]
        step_refs.append('<a class="scene-link" href="#station" data-fit="'+str(step["number"])+'">3D</a>')
        body.append('<article id="fit'+str(step["number"])+'" class="split"><figure>'+assembly(parts,current,placed)+'</figure><div><h3>'+
                    str(step["number"])+" · "+e(current)+'</h3><p>'+direction+'</p><p>'+
                    tr("Verify prior operations","核对前序工序号")+'　'+(" · ".join(step_refs) or "—")+'</p><p>'+
                    tr("Related fittings","关联五金")+'　'+e(", ".join(step["fittings"]) or "—")+'</p><small>'+
                    e(", ".join(step["sheets"]))+'</small></div></article>')
    if assembly_plan["pending"] or assembly_plan["open_interfaces"]:
        body.append('<p class="warn">'+tr("Open parts or interfaces","待处理板件或接口")+'　'+
                    e(" · ".join(assembly_plan["pending"]+assembly_plan["open_interfaces"]))+'</p>')
    if assembly_plan["status"]!="ROUTE_FOUND":
        rejected = conflicts(assembly_plan)
        body.append('<p class="warn">'+tr("Stop. No complete route. Check the rejected approaches before trial fit.",
                                         "暂停。装配路线不完整，试装前复核受阻方向及工装。")+'</p>')
        if rejected:
            body.append(table([tr("Part","板件"),tr("Rejected approach","受阻方向"),tr("Blocker or restriction","阻挡物或限装规则")],
                              [[e(r["part"]),e(r["side"]),e(" · ".join(r["blockers"]))] for r in rejected]))
    if setup.get("supports"):
        body.append(table([tr("Receiver","接收件"),tr("Supported part","承托件"),tr("Gap","间隙"),
                           tr("Pin axis Z","销轴 Z"),tr("Bearing Z","承托面 Z"),tr("Panel top Z","板顶 Z")],
                          [[e(h["parts"][0]),e(h["parts"][1]),e(ir["connections"][h["joint"]]["gap_mm"]),
                            e(h["center_mm"]["z"]),e(h["bearing_height_mm"]),e(parts[h["parts"][1]]["origin_mm"]["z"]+
                            parts[h["parts"][1]]["size_mm"]["z"])] for h in hardware.values() if "bearing_height_mm" in h]))
    body.append(heading(5,("Record specimen, gauge and error separately. Hold missing limits, remeasure uncertain readings and isolate failures.",
                          "按件号记录试件、量具、读数和误差界。缺限值先补证，跨界待判先复测，超差件单独标识并交质检。")))
    labels = dict(position_u="U 向位置",position_v="V 向位置",position_n="厚度方向位置",
                  diameter="直径",depth="深度",core_u="净板 U",core_v="净板 V",core_n="净板厚度",
                  band="封边厚度",finished_v="成品 V",finished_u="成品 U",through="贯通")
    rows,done = [],set()
    for check in sorted(checks.values(),key=lambda c:ids[c["operation"]]):
        op = ids[check["operation"]]
        ref = '' if op in done else f'<i id="q{op}"></i>'
        done.add(op)
        bounds = check["limits"]
        limit = (" ～ ".join(map(e,bounds)) if bounds else tr("Through","贯通") if check["unit"]=="flag"
                 else '<b class="hold">'+tr("Limit missing","缺限值")+'</b>')
        label = tr(check["metric"],labels.get(check["metric"],check["metric"]))
        if check["metric"]=="band":
            label += ' '+EDGE[check["operation"].split(":")[-1]]
        rows.append([ref+jump("op"+str(op),str(op)),e(check["part"]),label+'<small>'+
                     e(check["id"])+'</small>',e(check["nominal"]),limit,e(check["source"])])
    body += [table(["#",tr("Part","件号"),tr("Characteristic","检验项"),tr("Nominal","标称"),tr("Limits","允许范围"),
                    tr("Basis","依据")],rows),'<p class="warn">'+status+'</p>',
             '<h3>'+tr("Engineering review · open items","工程审阅 · 待处理")+'</h3><p>'+
             e(" · ".join(summary["blockers"]))+'</p>']
    body.append('<p>'+tr("Failed Core checks","Core 未通过项")+' · '+
                e(", ".join(summary["failed_checks"]) or "—")+'　'+tr("Agent process review","Agent 工艺审阅")+
                ' · '+e(summary["process_review"])+'</p>')
    owners = {"Inspector":"质检","Hardware supplier":"五金供应方","Material supplier":"材料供应方",
              "Process planner":"工艺员","Workshop":"生产班组","Assembly planner":"装配工艺员","Engineer":"工程师"}
    tasks = {"assembly_path":"复核工装和装配空间","deflection_limit_mm":"明确允许挠度",
             "density_for_mass":"核实板材密度","fit_limits":"补齐配合限值","fitting_qualification":"核对五金规格及适用性",
             "fixture_restraint":"验证工装约束，未确认前不得撤除","material_confirmation":"核对板材等级、厚度与批次",
             "paired_supports":"核实实际支承条件","physical_inspection":"核对实物检验记录",
             "process_capability":"核对加工能力和检验限值","stability":"核实整体稳定性",
             "total_load_N":"明确载荷大小及工况","workshop_validation":"确认封边顺序、加工基准和试装条件"}
    pending = ir.get("evidence_needed",[])
    if pending:
        body.append(table([tr("Responsible","负责岗位"),tr("Verify before proceeding","恢复前应核实")],
            [[tr(r["owner"],owners.get(r["owner"],r["owner"])),tr(r["action"],tasks.get(r["item"],r["action"]))+
              '<small>'+e(r["item"])+'</small>'] for r in pending]))
    for item in summary["open_findings"]:
        body.append('<p class="warn">'+tr("Unresolved finding","未解决意见")+' · '+
                    e(item["stage"])+' · '+e(item["outcome"])+' · '+e(item["request_id"])+'</p>')
    for item in ir.get("actions",[]):
        body.append('<p>'+e(item["target"])+' · '+e(item["reason"])+'　'+e(item["recommendation"])+'</p>')
    body.append('<small>'+tr("Review digest","审阅摘要")+'　'+e(doc["review_sha256"])+'</small>')
    calc = summary["calculation"]
    body.append(heading(6,("Read each result with its assumptions. Specimen events and advisory notes are separate.",
                            "逐项核对计算结果与适用条件。试件记录、Agent 意见与 Core 结论分别保留。")))
    body.append(calculation_view.appendix(calc,tr,e,jump,table))
    template = TEMPLATE
    if any("\u4e00"<=ch<="\u9fff" for ch in doc["brief"]):
        template = template.replace('id="zh"','id="zh" checked')
    try:
        module,script,policy = viewer()
        model = scene_data(ir)
        require(isinstance(pin,str) and re.fullmatch(r"[a-f0-9]{64}",pin))
        model.update(calculation=calc,revision=doc["revision"],pin=pin,lesson=summary.get("lesson"),
                     failed=summary["failed_checks"],missing=missing,
                     brief=doc["brief"],modified=len(summary["changes"]))
        payload = json.dumps(model,separators=(",",":"),ensure_ascii=True,allow_nan=False).replace("<","\\u003c")
    except (ValueError,KeyError,TypeError,IndexError,OSError,AttributeError):
        summary["interactive"] = False
        template = template.replace('<div id="scene-note" hidden></div>',
                    '<div id="scene-note">'+tr("3D unavailable. Check the drawings below.","三维视图不可用，请核对下方图纸。")+'</div>')
        page = template.split('<script type="application/json"')[0].replace("<!--CONTENT-->",''.join(body))
        return (page+"</body></html>").encode()
    summary["interactive"] = True
    template = template.replace("<!--SCENE-CSP-->",policy).replace("<!--SCENE-DATA-->",payload).replace(
        "<!--SCENE-LIB-->",module).replace("<!--SCENE-SCRIPT-->",script)
    return template.replace("<!--CONTENT-->","".join(body)).encode()


def changes(before,after):
    """Flag changed panel sheets, bore coordinates, bearing heights and inspection targets."""
    def items(ir):
        result = {}
        operations = {op["id"]:op for op in ir.get("operations",[])}
        by_part = {}
        for key in ir.get("sequence",[]):
            if key.startswith("band:"):
                pid = key.split(":")[1]
                by_part[pid] = by_part.get(pid,0)+1
                values = operations[key]["values"]
                result[key] = [by_part[pid],values["band_mm"],values["length_mm"]]
        for key,part in ir.get("drawings",{}).get("parts",{}).items():
            result["Part "+key] = part["content_sha256"]
        for sheet in ir.get("drawings",{}).get("sheets",[]):
            for cut in sheet.get("cuts",[]):
                datum = "FINISHED" if "finished_point_mm" in cut else "CORE"
                result[cut["id"]] = " ".join([sheet["face"],datum,cut["plane"].upper(),str(point(cut))])
        for h in ir.get("fabrication",{}).get("hardware",[]):
            if "bearing_height_mm" in h:
                result[h["id"]+" · Z"] = h["bearing_height_mm"]
        for key,c in ir.get("quality",{}).get("characteristics",{}).items():
            result[key] = [c["nominal"],c["limits"]]
        return result
    old,new = items(before),items(after)
    return [dict(id=k,before=old.get(k),after=new.get(k)) for k in sorted(old.keys()|new.keys())
            if old.get(k)!=new.get(k)]


ASSEMBLY_TOPICS = {"assembly","pick","prefit","align","insert","seating","verify","anchor","driver","hold"}
TOPICS = {**{key:key for key in ASSEMBLY_TOPICS},
          "就位放大":"seating","取件":"pick","预装":"prefit","对位":"align","装入":"insert","复核":"verify",
          "固定":"anchor","工具空间":"driver","暂停":"hold","face":"face","面别":"face","datum":"datum","基准":"datum","section":"section","剖视":"section",
          "joint":"joint","连接":"joint","装配":"assembly",
          "interference":"interference","干涉":"interference","inspect":"inspect","检验":"inspect"}


def lesson_request(text):
    raw = text.lower().strip().rstrip("。.!！")
    for key in QUERIES:
        if raw==key:
            return {}
        if raw.startswith(key+" "):
            args = raw[len(key):].split()
            topic = {"计算":"calculation","挠度":"curve","传力":"path","对比":"compare"}.get(args[0],args[0])
            if len(args)==2 and topic in calculation_view.REVIEW_TOPICS and re.fullmatch(r"v[0-9]{3,6}",args[1]):
                n = int(args[1][1:])
                if n>0 and args[1]=="v%03d"%n:
                    return dict(topic=topic,step=n)
            if len(args)!=2 or args[0] not in TOPICS or not re.fullmatch(r"[1-9][0-9]{0,3}",args[1]):
                raise ValueError("Use production guide and a topic with the exact step number")
            return dict(topic=TOPICS[args[0]],step=int(args[1]))
    return None


def lesson_for(ir,request):
    topic,n = request["topic"],request["step"]
    if topic in ASSEMBLY_TOPICS:
        steps = assembly_lessons(ir)
        if n>len(steps):
            raise ValueError("Unknown assembly step")
        if topic=="seating" and not steps[n-1]["seating_view"]:
            raise ValueError("No local seating view for this step")
        if topic not in ("assembly","seating") and topic not in steps[n-1]["phases"]:
            raise ValueError("Choose an available phase from the current trial_assembly step")
        return dict(request,part=steps[n-1]["part"])
    if topic=="interference":
        issues = conflicts(ir["installation"])
        if n>len(issues):
            raise ValueError("Unknown access issue")
        return dict(request,part=issues[n-1].get("part"))
    if n>len(ir["sequence"]):
        raise ValueError("Unknown operation")
    key = ir["sequence"][n-1]
    if topic=="inspect":
        row = next((c for c in ir["quality"]["characteristics"].values() if c["operation"]==key),None)
        if not row:
            raise ValueError("No inspection item on this operation")
        return dict(request,part=row["part"])
    for sheet in ir["drawings"]["sheets"]:
        for c in sheet.get("cuts",[]):
            if c["operation"]!=key:
                continue
            if c["review_envelope"] or (topic=="joint" and not c["connector"]):
                raise ValueError("This operation has no applicable cut or connection")
            return dict(request,part=sheet["part"],sheet=sheet["id"],mark=c["mark"])
    raise ValueError("Choose the feature operation number for this topic")


def conflicts(install):
    """Use original Core rejections, including failed alternatives on a partial route."""
    rows = []
    for step in install["diagnostics"]+install["steps"]:
        for path in step.get("paths",[]):
            if path["blockers"]:
                rows.append(dict(part=step["part"],side=path["side"],blockers=path["blockers"],offset=path["offset_mm"]))
        for check in step.get("access",[]):
            if check.get("blockers"):
                rows.append(dict(part=step.get("part"),side=check["kind"],blockers=check["blockers"],fitting=check["id"]))
        if step.get("blockers"):
            rows.append(dict(part=step.get("part"),side="ENDPOINT",blockers=step["blockers"]))
    # Prefer occupied space to a directional policy in the first view.
    return sorted(rows,key=lambda r:not any(b.startswith("fixture:") or b=="workspace" for b in r["blockers"]))


def signal(workspace,pin,lesson,context):
    notice = dict(pin=pin,context=context,topic=lesson["topic"],step=lesson["step"],id=secrets.token_hex(8),created=time.time())
    atomic(workspace/".presentation-focus",json.dumps(notice).encode())


def snapshot(store,pin,doc,plugin,failures,host,lesson=None):
    folder = store.folder
    require(doc["project_id"]==folder.name)
    summary = review(doc)
    prior = store.fetch(doc["parent"]) if doc.get("parent") else None
    calc = calculation_view.packet(store,pin,doc,prior,plugin["delivery"])
    summary["calculation"] = calc
    if lesson and lesson["topic"] in calculation_view.REVIEW_TOPICS:
        require(1<=lesson["step"]<=len(calc["checks"]))
        r = calc["checks"][lesson["step"]-1]
        if lesson["topic"]=="curve":
            require(r["load"] and r["load"]["profile"])
        elif lesson["topic"]=="path":
            require(r["path"] and r["path"]["branches"])
        elif lesson["topic"]=="compare":
            require(r["comparison"])
        summary["lesson"] = dict(lesson,check_id=r["id"],target=r["target"])
    elif lesson:
        summary["lesson"] = lesson_for(doc["product_ir"],lesson)
    delta = changes(prior["product_ir"],doc["product_ir"]) if prior else []
    summary.update(open_findings=plugin["open_findings"],failed_checks=failures,process_review=host,
                   delivery=plugin["delivery"],changes=delta,responsible=["QUALITY","PROCESS_ENGINEERING"])
    data = render(doc,pin,summary)
    digest = hashlib.sha256(data).hexdigest()
    target = folder/("guide-"+digest+".html")
    if not os.path.lexists(target):
        atomic(target,data)
    read(target,digest)
    return summary,target,digest
