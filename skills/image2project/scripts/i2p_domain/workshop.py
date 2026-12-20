"""Declared panel setups. Keep temporary support geometry separate from permanent contact."""
from collections import defaultdict
from math import isclose
import re

from panel_contract import fields as _fields, finite, require
from .contracts import _name


def validate(spec):
    _fields(spec, ("source",), ("front_bands_mm","edge_bands_mm","corner_order","drill_after_banding","fixture","supports"), "workshop")
    _name(spec["source"], "setup source", 240)
    bands = spec.get("front_bands_mm", {})
    edges = spec.get("edge_bands_mm",{})
    require(isinstance(edges,dict) and len(edges)<=16,"Invalid edge map")
    for pid,row in edges.items():
        require(isinstance(row,dict) and row and set(row)<={"uMin","uMax","vMin","vMax"},
                "Use local uMin, uMax, vMin or vMax edges")
        require(not (isinstance(bands,dict) and pid in bands and "vMin" in row),"Duplicate front edge")
        for key,value in row.items():
            finite(value,key,0,20)
    if "corner_order" in spec:
        require(edges and spec["corner_order"] in ("U_THEN_V","V_THEN_U"),"Specify the corner treatment")
    after = spec.get("drill_after_banding", [])
    mounts = spec.get("supports", [])
    require(isinstance(bands,dict) and len(bands)<=16, "Invalid front bands")
    for key,value in bands.items():
        finite(value, "V-min band", 0, 20)
    require(isinstance(after,list) and all(isinstance(k,str) for k in after)
            and len(after)==len(set(after))<=16,"Invalid post-band parts")
    require(isinstance(mounts,list) and len(mounts)<=16 and (bands or edges or mounts or after),
            "Specify a machining setup or temporary supports")
    require(bool(mounts)==("fixture" in spec),"Temporary supports require an explicit fixture")
    if mounts:
        _name(spec["fixture"],"fixture",120)
    dimensions = ("gap_mm","pin_mm","bore_mm","depth_mm","embed_mm","reach_mm","rise_mm")
    for m in mounts:
        _fields(m,("receiver","shelf","sku","from_front_mm",*dimensions),(),"support row")
        for field in ("receiver","shelf","sku"):
            require(isinstance(m[field],str) and re.fullmatch("[A-Za-z][A-Za-z0-9_]{0,38}",m[field]),
                    "Invalid support identifier")
        for field in dimensions:
            finite(m[field],field,1e-6,1000)
        offsets = m["from_front_mm"]
        require(isinstance(offsets,list) and 2<=len(offsets)<=12,"Supply explicit support positions")
        for x in offsets:
            finite(x,"distance from finished front",0,10000)
        require(offsets==sorted(set(offsets)), "Order distinct support positions from front to back")
        require(m["pin_mm"]<=m["bore_mm"] and m["pin_mm"]/2<=m["rise_mm"]
                and m["embed_mm"]<=m["depth_mm"] and m["reach_mm"]>m["gap_mm"],
                "Inconsistent pin fit, bearing height or engagement")
    return spec


def interfaces(parts, values):
    """Return only declared gap edges. Never turn these into geometric face contacts."""
    spec = values.get("workshop")
    if not spec:
        return []
    validate(spec)
    require(set(spec.get("edge_bands_mm",{}))|set(spec.get("drill_after_banding",[])) <= parts.keys(),
            "Unknown part in workshop setup")
    for key in spec.get("front_bands_mm",{}):
        require(key in parts and parts[key]["axes"][1]=="y","Select a panel with V along depth")
    edges, seen = [], defaultdict(set)
    for row in spec.get("supports",[]):
        a,b = row["receiver"],row["shelf"]
        require(a in parts and b in parts and parts[a]["normal"]=="x" and parts[b]["normal"]=="z",
                "Select a lateral receiver and a horizontal panel")
        left = parts[a]["origin_mm"]["x"]<parts[b]["origin_mm"]["x"]
        first,last = (a,b) if left else (b,a)
        gap = parts[last]["origin_mm"]["x"]-parts[first]["origin_mm"]["x"]-parts[first]["size_mm"]["x"]
        require(isclose(gap,row["gap_mm"],abs_tol=1e-7) and left not in seen[b],
                "Check support sides and declared gaps")
        require(row["reach_mm"]-gap < parts[b]["size_mm"]["x"]/2, "Support extends past midspan")
        seen[b].add(left)
        edges.append((a,b))
    require(all(len(s)==2 for s in seen.values()), "Provide both temporary support rows")
    if edges:
        require(not any(values.get(k) for k in ("stability","joint_service","movements","pin_fit")),
                "Temporary supports have no verified permanent load or motion model")
    return edges


def add_supports(spec, parts, cores, boxes, joints, items, cuts, catalog):
    from .project_features import bore, bounds, POLICY, CATALOG
    from .joinery import check_separation
    for m in spec.get("supports",[]):
        a,b,sku = m["receiver"],m["shelf"],m["sku"]
        require(not any(set(j["parts"])=={a,b} for j in joints.values()),"Duplicate support interface")
        require(sku not in CATALOG, "Use a distinct identifier for declared hardware")
        x0,x1 = bounds(cores[a],"x")
        sign = 1 if x1<=bounds(cores[b],"x")[0] else -1
        base = x1 if sign==1 else x0
        joint = "M."+a+"."+b
        z = bounds(cores[b],"z")[0]-m["rise_mm"]
        ids = []
        length = m["embed_mm"]+m["reach_mm"]
        article = dict(article=sku,brand="Declared",method="SUPPORT",diameter_mm=m["pin_mm"],
                       length_mm=length,reach_mm=m["reach_mm"],rise_mm=m["rise_mm"],
                       source=dict(locator=spec["source"]))
        require(catalog.setdefault(sku,article)==article,"Conflicting hardware definitions")
        for index,distance in enumerate(m["from_front_mm"],1):
            cid = joint+"."+str(index)
            point = dict(x=base,y=parts[a]["origin_mm"]["y"]+distance,z=z)
            near_edge = bounds(cores[b],"x")[0 if sign==1 else 1]
            require(sign*(near_edge-base)<m["reach_mm"],"Support does not reach the shelf substrate")
            y0,y1 = bounds(cores[b],"y")
            require(y0+m["pin_mm"]/2<=point["y"]<=y1-m["pin_mm"]/2,
                    "Support falls outside the horizontal substrate")
            feature,lo,hi = bore(cores[a],point,"x",-sign,m["bore_mm"],m["depth_mm"],
                                 cid+"."+a,cid,"SUPPORT_BORE",3,2)
            web = POLICY["hole_spacing_web_mm"]
            check_separation(boxes[a],lo,hi,web,feature["hole_id"])
            boxes[a].append((feature["hole_id"],lo,hi,web))
            # Check the projected shank against all other substrates, not just the receiver.
            for other,panel in parts.items():
                if other in (a,b):
                    continue
                start,end = sorted((base,base+sign*m["reach_mm"]))
                radius = m["pin_mm"]/2
                envelope = ((start,end),(point["y"]-radius,point["y"]+radius),(z-radius,z+m["rise_mm"]))
                require(any(hi_edge<=bounds(panel,k)[0] or low_edge>=bounds(panel,k)[1]
                            for k,(low_edge,hi_edge) in zip("xyz",envelope)),
                        "Support envelope interferes with another panel")
            feature["source"] = spec["source"]
            cuts.append(feature)
            items.append(dict(id=cid,sku=sku,joint=joint,parts=[a,b],method="SUPPORT",axis="x",
                              sign=sign,start_mm=dict(point,x=base-sign*m["embed_mm"]),center_mm=point,
                              diameter_mm=m["pin_mm"],length_mm=length,head_mm=None,solid=False,
                              features=[feature["hole_id"]],bearing_height_mm=z+m["rise_mm"]))
            ids.append(cid)
        joints[joint] = dict(id=joint,parts=[a,b],axis="x",options=["SUPPORT"],status="CANDIDATE",
                             joint_type="SUPPORT",relation="SUPPORT",sku=sku,source=spec["source"],
                             fittings=ids,temporary=True,gap_mm=m["gap_mm"],fixture=spec["fixture"],
                             considered=[sku],rejections=[])
    require(len(cuts)<=256,"Too many machining features")


def post_band(ops, sequence, parts, plan, spec):
    """Reorder only a linear per-panel chain and retain the original substrate coordinates."""
    features = {("cut:" if f["connector_id"] else "feature:")+f["hole_id"]:f for f in plan["features"]}
    for pid,part in parts.items():
        chain = part["operations"]
        bands = [key for key in chain if key.startswith("band:")]
        after = pid in spec.get("drill_after_banding",[])
        keys = [key for key in chain if key in features]
        if after:
            require(bands and keys and all(features[k]["entry_face"] in ("n_min","n_max")
                    and features[k]["kind"]!="SLOT" for k in keys),
                    "Post-band drilling needs a band and only broad-face holes")
        if not bands:
            continue
        # A bore entering an edge cannot be carried through an added strip implicitly.
        for key in keys:
            face = features[key]["entry_face"]
            edge = face[0]+face[2:].capitalize()
            require(not part["edges"].get(edge,{}).get("band_mm"),"Entry face covered by edge band")
        segment = keys+bands+["inspect:"+pid]
        require([k for k in chain if k in segment]==segment and
                all(ops[b]["predecessors"]==[a] for a,b in zip(segment,segment[1:])),
                "Unsupported machining dependencies")
        corner = spec.get("corner_order")
        if len({b.split(":")[-1][0] for b in bands})>1:
            require(corner,"Declare which band pair covers the corners")
        axes = "vu" if corner=="V_THEN_U" else "uv"
        bands.sort(key=lambda b:axes.index(b.split(":")[-1][0]))
        spans = list(part["core_mm"] or [])
        require(spans,"Missing panel substrate")
        for key in bands:
            edge = key.split(":")[-1]
            axis = "uv".index(edge[0])
            ops[key]["values"]["length_mm"] = spans[1-axis]
            ops[key]["source"] = spec["source"]
            spans[axis] += part["edges"][edge]["band_mm"]
        require(all(isclose(a,b,rel_tol=0,abs_tol=1e-7) for a,b in zip(spans,part["finished_mm"])),
                "Band sizes do not restore finished dimensions")
        revised = (bands+keys if after else keys+bands)+segment[-1:]
        prior = ops[segment[0]]["predecessors"]
        for key in revised:
            ops[key]["predecessors"] = prior
            prior = [key]
        for order in (sequence,chain):
            slots = [i for i,key in enumerate(order) if key in segment]
            require([order[i] for i in slots]==segment,"Nonlinear band sequence")
            for i,key in zip(slots,revised):
                order[i] = key
        if after:
            for key in keys:
                ops[key].update(datum="FINISHED",setup_source=spec["source"])
