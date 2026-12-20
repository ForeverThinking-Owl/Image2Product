"""Construct local manufacturing features, joint rows and fitting envelopes on shared interfaces."""
import math
from collections import Counter, defaultdict
from decimal import Decimal
from library import require
from calculations import FIT, MOTION, PROJECTION, ROW
from . import joinery
from .design import fingerprint
from .project_fittings import CATALOG, POLICY
from .project_structure import XYZ


def substrate(part):
    origin = part["origin_mm"].copy()
    for axis,edge in zip(part["axes"],("uMin","vMin")):
        origin[axis] += part["edges"][edge]["band_mm"]
    return dict(id=part["id"],origin_mm=origin,size_mm=dict(zip(part["axes"],part["core_mm"])),
                local_axes=dict(zip(("u","v","normal"),["+"+k for k in part["axes"]])))


def bounds(p,k):
    a = p["origin_mm"][k]
    return a,a+p["size_mm"][k]


def reserve(boxes, part, name, lower, upper):
    joinery.check_separation(boxes[part],lower,upper,0,name)
    boxes[part].append((name,lower,upper,0))


def bore(p, point, axis, sign, diameter, depth, ident, connector=None, kind="BORE", web=0, bottom=0, head=None):
    spec = dict(diameter_mm=diameter,min_edge_web_mm=web,min_bottom_web_mm=bottom)
    record,lo,hi = joinery.hole(p,[point[k] for k in XYZ],XYZ.index(axis),sign,
                                Decimal(str(depth)),(head or diameter)/2,spec,ident,connector)
    record.update(kind=kind,depth_mm=depth,head_mm=head)
    return record,lo,hi


def explicit(parts,cores,v,boxes):
    features = []
    for h in v.get("holes",[])+v.get("slots",[]):
        key = h["part"]
        p = cores[key]
        u,w,n = parts[key]["axes"]
        start = p["origin_mm"].copy()
        start[u] += h["u_mm"]
        start[w] += h["v_mm"]
        if "diameter_mm" in h:
            f,lo,hi = bore(p,start,n,1,h["diameter_mm"],h["depth_mm"],h["id"])
        else:
            size = {u:h["width_mm"],w:h["length_mm"],n:h["depth_mm"]}
            require(all(start[k]+size[k]<=bounds(p,k)[1]+1e-8 for k in XYZ),"Slot exceeds core")
            lo,hi = [start[k] for k in XYZ],[start[k]+size[k] for k in XYZ]
            f = dict(hole_id=h["id"],kind="SLOT",direction={k:int(k==n) for k in XYZ},radius_mm=h["radius_mm"],entry_mm=start,size_mm=size,part_id=key,connector_id=None,
                     depth_mm=h["depth_mm"],entry_face="n_min",local_entry_mm=dict(u=h["u_mm"],v=h["v_mm"],n=0))
        f["source"] = h["source"]
        reserve(boxes,key,h["id"],lo,hi)
        features.append(f)
    return features


def placements(row, cores, inset, method, joint, calculations):
    face,edge = row
    axis = face["normal"]
    across = edge["normal"]
    along = next(k for k in XYZ if k not in (axis,across))
    a,b = (cores[p["id"]] for p in row)
    def shared(k):
        return max(bounds(a,k)[0],bounds(b,k)[0]),min(bounds(a,k)[1],bounds(b,k)[1])
    start,end = shared(along)
    low,high = shared(across)
    sign = 1 if a["origin_mm"][axis]>b["origin_mm"][axis] else -1
    coord = bounds(a,axis)[0 if sign>0 else 1]
    require(abs(coord-bounds(b,axis)[1 if sign>0 else 0])<1e-6,"Band separates the core faces")
    span = end-start
    if method=="HINGE":
        require(axis=="y" and across=="x" and sign==-1 and along=="z","Expected a front overlay on a side support")
        require(15<=a["size_mm"][axis]<=24,"Review cup depth or overlay thickness")
        inset = max(inset,80)
        left = (low+high)/2 < a["origin_mm"]["x"]+a["size_mm"]["x"]/2
        middle = bounds(a,"x")[0 if left else 1]+(21.5 if left else -21.5)
        require(abs(bounds(a,"x")[0 if left else 1]-bounds(b,"x")[0 if left else 1])<1e-6,
                "Hinge trial requires flush outer edges")
    else:
        middle = (low+high)/2
    require(high-low>=1e-6,"No core overlap")
    pitch_span = span-2*inset
    require(pitch_span>=24,"Insufficient common run for a pair")
    limit = dict(SCREW=380,DOWEL=400,SUPPORT=10000,HINGE=650)[method]
    count = max(2,math.ceil(pitch_span/limit)+1)
    require(count<=12,"Excessive trial row count")
    inputs = dict(span_mm=span,count=count,pitch_mm=pitch_span/(count-1))
    result, = calculations.run([(joint,ROW,inputs)])
    offsets = result["positions_mm"]
    points = [{axis:coord,along:start+d,across:middle} for d in offsets]
    return axis,sign,points


def trial(row, cores, sku, joint, inset, prior, fit, calculations):
    spec = CATALOG[sku]
    method = spec["method"]
    diameter,length = spec["diameter_mm"],spec["length_mm"]
    axis,sign,points = placements(row,cores,inset,method,joint,calculations)
    a,b = (cores[p["id"]] for p in row)
    gauge = a["size_mm"][axis]
    boxes = defaultdict(list,{k:list(v) for k,v in prior.items()})
    hardware, cuts = [],[]
    for i,point in enumerate(points,1):
        cid = joint+"."+str(i)
        def add(p, direction, depth, kind, bottom=2, head=None, size=diameter):
            fid = cid+"."+p["id"]
            f,lo,hi = bore(p,point,axis,direction,size,depth,fid,cid,kind,3,bottom,head)
            web = POLICY["hole_spacing_web_mm"]
            joinery.check_separation(boxes[p["id"]],lo,hi,web,fid)
            boxes[p["id"]].append((fid,lo,hi,web))
            f["source"] = sku
            cuts.append(f)
            return f
        start = point.copy()
        sign_out = sign
        if method=="DOWEL":
            embed = min(12,math.floor(gauge-3))
            require(embed>=diameter,"Insufficient embedment on face")
            bore_mm = diameter
            if fit:
                require(fit["pin_mm"]==diameter and fit["hole_mm"]>=diameter,"Pin study and fitting geometry disagree")
                bore_mm = fit["hole_mm"]
            add(a,sign,embed+1,"DOWEL_BORE",size=bore_mm)
            add(b,-sign,length-embed+1,"DOWEL_BORE",size=bore_mm)
            start[axis] -= sign*(length-embed)
        elif method=="SCREW":
            require(3<=gauge<=8,"Review screw grip or receiver engagement")
            add(a,sign,gauge,"COUNTERSINK",bottom=0,head=spec["head_mm"])
            add(b,-sign,length-gauge,"THREAD_ENVELOPE")
            start[axis] += sign*gauge
            sign_out = -sign
        elif method=="SUPPORT":
            require(axis=="x" and row[1]["normal"]=="z","Shelf support needs a lateral face")
            point["z"] = b["origin_mm"]["z"]-diameter/2
            start = point.copy()
            start[axis] -= sign*8
            add(a,sign,9,"SUPPORT_BORE")
            require(b["size_mm"]["x"]>=16,"Insufficient bearing span")
        else:
            add(a,sign,length,"HINGE_CUP")
        hardware.append(dict(id=cid,sku=sku,joint=joint,parts=[a["id"],b["id"]],method=method,
                             axis=axis,sign=sign_out,
                             start_mm=start,center_mm=point,diameter_mm=diameter,length_mm=length,
                             head_mm=spec.get("head_mm"),solid=method!="HINGE",
                             features=[f["hole_id"] for f in cuts if f["connector_id"]==cid]))
    return hardware,cuts,boxes


def choose(joint,parts,values,moving):
    pair = [parts[k] for k in joint["parts"]]
    axis = joint["axis"]
    override = values.get("joint_rules",{}).get(joint["id"],"AUTO")
    motion = next((moving[k] for k in joint["parts"] if k in moving),None)
    if motion:
        if motion["anchor"] not in joint["parts"]:
            return pair,[],"CLEARANCE"
        if motion["kind"]=="SLIDE":
            return pair,[],"SLIDE"
    if override=="FREE":
        require(not motion,"Cannot release an active motion anchor")
        return pair,[],"FREE"
    faces = [p for p in pair if p["normal"]==axis]
    if len(faces)!=1:
        require(not motion and override=="AUTO","The selected relation requires a face and edge")
        return pair,[],"UNSUPPORTED"
    face = faces[0]
    edge = next(p for p in pair if p!=face)
    removable = values.get("divider_mount")=="REMOVABLE" and edge["role"]=="divider"
    if any(p["material"].get("requested") not in (None,"MDF","particleboard","plywood")
           and p["material"]["basis"]=="MISSING" for p in pair):
        require(not motion and override=="AUTO","Review the requested panel material")
        return pair,[],"UNSUPPORTED"
    if motion:
        require(motion["part"]==face["id"],"Moving overlay must present its broad face")
        kind = "HINGE"
    elif removable:
        kind = "SUPPORT" if axis=="x" else "FREE"
    elif face["role"]=="overlay" or face["size_mm"][axis]<=8:
        kind = "SCREW"
    else:
        kind = "DOWEL"
    choices = [k for k,s in CATALOG.items() if s["method"]==kind]
    if override!="AUTO":
        require(override in choices,"Incompatible fitting override on "+joint["id"])
        choices = [override]
    return [face,edge],choices,kind


def generate(parts, joints, values, prior_failures, calculations):
    rules = values.get("joint_rules",{})
    service = values.get("joint_service",{})
    require(set(rules)|set(service)<=set(joints),"Remove stale interface overrides or service cases")
    moving = {r["part"]:r for r in values.get("movements",[])}
    if values.get("front","NONE")!="NONE":
        require("A01" not in moving,"Duplicate moving overlay")
        moving["A01"] = dict(part="A01",anchor="S01" if values["front"]=="LEFT" else "S02",kind="HINGE")
    for k,m in moving.items():
        require(any(set(j["parts"])=={k,m["anchor"]} for j in joints.values()),"Missing motion interface")
        for j in joints.values():
            if k in j["parts"]:
                require(rules.get(j["id"],"AUTO")=="AUTO","Resolve moving part overrides")
    issues,items,cuts,boxes = [],[],[],defaultdict(list)
    qualification = []
    if prior_failures:
        issues.append(dict(status="INCOMPLETE",target="substrate",code="CHECK_EXPLICIT_FEATURES",
                           action="Resolve feature and core geometry before export."))
    else:
        cores = {k:substrate(p) for k,p in parts.items()}
        try:
            cuts = explicit(parts,cores,values,boxes)
        except ValueError as e:
            issues.append(dict(status="FAIL",target="features",code="EXPLICIT_CONFLICT",action=str(e)))
    if not issues:
        for jid,j in sorted(joints.items()):
            pair,options,kind = choose(j,parts,values,moving)
            j.update(relation=kind,considered=options,rejections=[],fittings=[],joint_type=None)
            if kind!="UNSUPPORTED" and kind not in j["options"]:
                j["options"].append(kind)
            demand = service.get(jid)
            if kind in ("FREE","CLEARANCE","SLIDE"):
                require(not demand,"Resolve service demands before freeing a loaded interface")
                j.update(status="UNFASTENED",source="Motion or interface decision")
                continue
            for sku in options:
                if demand:
                    rating = demand["ratings"].get(sku)
                    if not rating or rating["stock"]!={p["id"]:p["material"]["id"] for p in pair}:
                        j["rejections"].append(dict(sku=sku,reason="Missing or inapplicable capacity declaration"))
                        continue
                    inputs = dict(first=None, second=None, limits_mm=None,
                                  forces_N=[demand["force_N"]], capacity_N=rating["capacity_N"])
                    result, = calculations.run([(jid,FIT,inputs)])
                    if result["load"]=="FAIL":
                        j["rejections"].append(dict(sku=sku,reason="Declared demand exceeds capacity",
                                                    reserve_N=result["reserve_N"]))
                        continue
                for inset in POLICY["end_insets_mm"]:
                    try:
                        use_fit = values.get("pin_fit") if j["axis"]=="x" and pair[1]["normal"]=="z" else None
                        hardware,features,new = trial(pair,cores,sku,jid,inset,boxes,use_fit,calculations)
                        require(len(cuts)+len(features)<=256,"CAD feature inventory limit")
                        require(len(parts)+sum(h["solid"] for h in items+hardware)+sum(bool(e["band_mm"]) for p in parts.values() for e in p["edges"].values())<=POLICY["max_members"],"CAD assembly inventory limit")
                    except ValueError as error:
                        reason = dict(sku=sku,reason=str(error))
                        if reason not in j["rejections"]:
                            j["rejections"].append(reason)
                        continue
                    if demand:
                        qualification.append(dict(target=jid,sku=sku,metric="per_position_force_N",
                            status="WITHIN_ASSUMPTIONS",reserve_N=result["reserve_N"],force_N=demand["force_N"],
                            demand_source=demand["source"],rating=rating))
                    items.extend(hardware)
                    cuts.extend(features)
                    boxes = new
                    j.update(status="CANDIDATE",joint_type=kind,sku=sku,source="panel-layout/1",
                             fittings=[x["id"] for x in hardware],inset_mm=max(inset,80) if kind=="HINGE" else inset)
                    break
                if j["fittings"]:
                    break
            if not j["fittings"]:
                j["status"]="UNRESOLVED"
                hard = demand or rules.get(jid,"AUTO")!="AUTO" or kind in ("HINGE","SUPPORT")
                issues.append(dict(status="FAIL" if hard else "INCOMPLETE",target=jid,
                                   code="NO_COMPATIBLE_FITTING",action="Review interface geometry and trial web limits."))
    catalog = CATALOG.copy()
    if values.get("workshop",{}).get("supports"):
        require(not prior_failures and not issues,"Resolve existing feature issues before adding temporary supports")
        from .workshop import add_supports
        add_supports(values["workshop"],parts,cores,boxes,joints,items,cuts,catalog)
    for p in parts.values():
        p["features"] = [f["hole_id"] for f in cuts if f["part_id"]==p["id"]]
    counts = Counter(h["sku"] for h in items)
    bom = [dict(sku=k,quantity=n,**catalog[k]) for k,n in sorted(counts.items())]
    motion_checks = [screen_motion(parts,r,calculations) for r in moving.values()]
    return dict(qualification=qualification,motion_checks=motion_checks,schema_version="i2p-fittings/1.0",policy=POLICY,catalog_sha256=fingerprint(CATALOG),
                hardware=items,features=cuts,bom=bom,movements=list(moving.values()),issues=issues,
                exportable=not prior_failures and not any(i["status"]=="FAIL" for i in issues))


def screen_motion(parts, request, calculations):
    """Choose the illustrative pivot locally. Only anonymous boxes reach the solver."""
    from fractions import Fraction
    part,anchor = request["part"],request["anchor"]
    keys = [part, *sorted(k for k in parts if k != part)]
    boxes = [{field:[parts[k][field][axis] for axis in XYZ] for field in ("origin_mm","size_mm")} for k in keys]
    kind = request["kind"]
    if kind=="SLIDE":
        motion = dict(axis=request["axis"],travel_mm=request["travel_mm"])
        method = "SWEPT_BOX"
    else:
        center = Fraction(str(boxes[0]["origin_mm"][0])) + Fraction(str(boxes[0]["size_mm"][0]))/2
        left = parts[anchor]["origin_mm"]["x"]+parts[anchor]["size_mm"]["x"]/2 < center
        sign = -1 if left else 1
        motion = dict(x_edge=sign,y_edge=1,direction=sign)
        method = "SAMPLED_REAR_EDGE_PIVOT_0_TO_90_DEG"
    jobs = [(part,MOTION,dict(boxes=boxes,motion=motion))]
    if kind != "SLIDE":
        # From the rear hinge axis the leading corner projects width*sin(t)+depth*cos(t).
        width, depth, _ = boxes[0]["size_mm"]
        jobs.append((part, PROJECTION, dict(x_mm=width, y_mm=depth, radius_mm=0, end_deg=90)))
    result, *extent = calculations.run(jobs)
    hits = [keys[i] for i in result["obstructions"]]
    transform = dict(kind=kind, **{k:v for k,v in result.items() if k not in ("poses","obstructions")})
    screen = dict(target=part,transform=transform,metric=method,poses=result["poses"],obstructions=hits,
                status="FAIL" if hits else "WITHIN_ASSUMPTIONS",
                scope="Individual motion against closed panel envelopes only. Check runner and hinge kinematics separately.")
    if extent:
        screen["front_clearance_from_pivot"] = extent[0]
        screen["scope"] += " Peak projection measures space from the pivot, not continuous obstacle clearance."
    return screen


def link_operations(route,parts,plan,setup=None):
    """Build the substrate route and apply only declared post-band setups."""
    rows = route["operations"]
    index = {r["id"]:r for r in rows}
    sequence = list(route["order"])
    for cut in plan["features"]:
        if not cut["connector_id"]:
            continue
        pid = cut["part_id"]
        part = parts[pid]
        target = next(k for k in part["operations"] if k.startswith(("band:","inspect:")))
        key = "cut:"+cut["hole_id"]
        index[key] = dict(id=key,kind=cut["kind"],part_ids=[pid],feature=cut["hole_id"],
                          entry_face=cut["entry_face"],predecessors=index[target]["predecessors"])
        index[target]["predecessors"] = [key]
        sequence.insert(sequence.index(target),key)
        part["operations"].insert(part["operations"].index(target),key)
    if plan["hardware"]:
        parents = list(index["assembly"]["predecessors"])
        keys = []
        for h in plan["hardware"]:
            key = "place:"+h["id"]
            keys.append(key)
            index[key] = dict(id=key,kind="TRIAL_FITTING",part_ids=h["parts"],sku=h["sku"],
                              predecessors=["inspect:"+p for p in h["parts"]])
            sequence.insert(sequence.index("assembly"),key)
            for pid in h["parts"]:
                ops = parts[pid]["operations"]
                ops.insert(ops.index("assembly"),key)
        index["assembly"]["predecessors"] = parents+keys
    if setup:
        from .workshop import post_band
        post_band(index,sequence,parts,plan,setup)
    return [index[k] for k in sequence],sequence
