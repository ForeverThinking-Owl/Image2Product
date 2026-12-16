"""Orthographic proposal sketches. Only the declared geometry is drawn."""
from html import escape
from math import cos, sin, tau, radians
from product_geometry import frame, transform
from i2p_math.precision import format_number as fmt


def projected_profile(shape, u, v):
    origin,axes,h = frame(shape)
    if "bezier_mm" in shape:
        path = shape["bezier_mm"]
        points = [path[0]]
        for i in range(0,len(path)-1,3):
            for step in range(1,17):
                t = step/16
                weights = ((1-t)**3,3*(1-t)**2*t,3*(1-t)*t*t,t**3)
                points.append([sum(a*b for a,b in zip(seq,weights)) for seq in zip(*path[i:i+4])])
    elif "shell" in shape:
        arc = shape["shell"]
        outer = arc["outer_radius_mm"]
        angles = [i*radians(arc["sweep_deg"])/64 for i in range(65)]
        points = [(r*cos(a),r*sin(a)) for r,path in ((outer,angles),(outer-arc["wall_mm"],reversed(angles))) for a in path]
    elif "diameter_mm" in shape:
        r = shape["diameter_mm"]/2
        points = [(r*cos(i*tau/64),r*sin(i*tau/64)) for i in range(64)]
    else:
        points = shape["outline_mm"]
    def point(p,z):
        d = transform(axes,(*p,z))
        return f"{origin[u]+d[u]},{-origin[v]-d[v]}"
    ends = ["M"+" L".join(point(p,z) for p in points)+" Z" for z in (0,h)]
    return 'path d="'+" ".join(ends+[f"M{point(p,0)} L{point(p,h)}" for p in points[::max(1,len(points)//8)]])+'"'


def projection(model, axes, changed):
    u,v = ["xyz".index(a) for a in axes]
    boxes = model["screen"]["bounds_mm"]
    shapes = model["shapes"]
    points = [point for box in boxes.values() for point in box]
    points.extend(p for shape in shapes.values() for p in shape.get("anchors_mm",[]))
    left,right = min(p[u] for p in points),max(p[u] for p in points)
    low,high = min(p[v] for p in points),max(p[v] for p in points)
    pad = max(right-left,high-low)*0.05
    frame = (left-pad,-high-pad,right-left+2*pad,high-low+2*pad)
    out = ['<svg style="width:100%;height:230px" viewBox="'+' '.join(map(str,frame))+'">']
    for k,shape in shapes.items():
        color = "#b7501c" if k in changed else "#14695c"
        if "anchors_mm" in shape:
            a,b = shape["anchors_mm"]
            tag = f'line x1="{a[u]}" y1="{-a[v]}" x2="{b[u]}" y2="{-b[v]}"'
        elif "bezier_mm" in shape or "quaternion_wxyz" in shape or "shell" in shape:
            tag = projected_profile(shape,u,v)
        elif shape.get("plane")==axes and "outline_mm" in shape:
            origin = shape["origin_mm"]
            path = " ".join(f"{origin[u]+x},{-origin[v]-y}" for x,y in shape["outline_mm"])
            tag = f'polygon points="{path}"'
        elif shape.get("plane")==axes:
            o = shape["origin_mm"]
            tag = f'circle cx="{o[u]}" cy="{-o[v]}" r="{shape["diameter_mm"]/2}"'
        else:
            a,b = boxes[k]
            tag = f'rect x="{a[u]}" y="{-b[v]}" width="{b[u]-a[u]}" height="{b[v]-a[v]}"'
        out.append(f'<{tag} fill="{color}" fill-opacity=".12" stroke="{color}" stroke-width="2" '
                   f'vector-effect="non-scaling-stroke"><title>{escape(k)}</title></{tag.split()[0]}>')
    out.append('</svg>')
    return "".join(out)


def section(study):
    if not study:
        return ""
    spec,delta = study["spec"],study["impact"]
    out = ['''<section class="i2p-routes" translate="no" style="max-width:1100px;margin:1rem auto;padding:1rem;background:white;color:#173d33;overflow-wrap:anywhere">
    <style>.i2p-routes .cn,html:lang(zh) .i2p-routes .en{display:none}html:lang(zh) .i2p-routes .cn{display:inline}</style>''']

    def title(cn,en):
        return f'<span class="cn">{cn}</span><span class="en">{en}</span>'

    out.append('<h2>'+title("制造方案草案","Construction study")+f' · R{study["revision"]}</h2>')
    if study["status"]=="ENGINEERING_DRAFT":
        out.append('<p>'+title("已生成工程草案。请在三维评议中核对实体。",
                               "Engineering draft created. Inspect the solids in the 3D review.")+'</p>')
    else:
        out.append('<p>'+title("仅用于方案比较。下方板件计算不能验证这些造型和连接。",
                               "Proposal only. Panel calculations do not verify these shapes or joints.")+'</p>')
    out.append('<p>'+escape(spec["scale_basis"])+' · '+escape(spec["selected"])+' · '+escape(spec["reason"])+'</p>')
    out.append('<p>'+title("待工程验证","Pending engineering checks")+' · '+escape(", ".join(study["pending"]))+'</p>')
    for route in spec["routes"]:
        key = route["id"]
        model = study["models"][key]
        selected = key==spec["selected"]
        changed = delta["changed_parts"] if selected else []
        out.append('<details'+(' open' if selected else '')+'><summary><b>'+escape(key)+' · '+
                   escape(route["strategy"])+'</b></summary><p>'+escape(route["tradeoff"])+'</p>')
        out.append('<div style="display:grid;grid-template-columns:1fr 1fr;text-align:center">')
        for plane,cn,en in (("xz","正视","Front"),("xy","俯视","Top")):
            out.append('<div>'+title(cn,en)+' · '+plane.upper()+projection(model,plane,changed)+'</div>')
        out.append('</div><p>'+title("线段仅表示连接轴线。橙色表示本次变化。","Lines show axes only. Orange highlights changes.")+'</p>')
        if selected:
            out.append('<p>'+title("关联复核","Recheck")+' · '+escape(", ".join(delta["review_parts"]+delta["joints"]))+'</p>')
            for pid,span in delta["span_changes"].items():
                if span["before_mm"] is not None:
                    out.append('<p>'+escape(pid)+' · '+fmt(span["before_mm"])+' → '+fmt(span["after_mm"])+' mm</p>')
        for fid,counts in model["review_counts"].items():
            out.append('<p>'+title("请核对可见数量与对应零件数","Check visible count against proposed part count")+
                       f' · {escape(fid)} · {counts["observed"]} / {counts["proposed_parts"]}</p>')
        if model["screen"]["potential_overlaps"]:
            out.append('<p>'+title("包围盒可能重叠，需复核","Possible envelope overlaps")+' · '+
                       escape(", ".join(" / ".join(pair) for pair in model["screen"]["potential_overlaps"]))+'</p>')
        out.append('<b>'+title("装配顺序、部件、特征、用途、候选材料与工艺",
                               "Sequence, parts, features, function, candidate material and process")+'</b><ol>')
        joints = {j["id"]:j for j in route["joints"]}
        for part,step in zip(route["parts"],model["assembly"]):
            fields = [part["id"],", ".join(part["features"]),part["function"],part["material"],part["process"]]
            shape = model["shapes"][part["id"]]
            if "panel_id" in shape:
                fields.append("IR "+shape["panel_id"]+" · "+(shape["stock_id"] or "—"))
            if "axis_length_mm" in shape:
                fields.append(fmt(shape["axis_length_mm"])+" mm")
            else:
                fields.append("XYZ ("+", ".join(map(fmt,shape["origin_mm"]))+") mm")
            out.append('<li>'+escape(" · ".join(filter(None,fields))))
            for j in step["joints"]:
                joint = joints[j]
                out.append('<br>'+escape(j+' · '+" / ".join(joint["parts"])+' · '+joint["method"]))
            out.append('</li>')
        out.append('</ol></details>')
    return "".join(out)+'</section>'
