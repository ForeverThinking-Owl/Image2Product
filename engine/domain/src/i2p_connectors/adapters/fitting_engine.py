"""Isolated OCCT solids for reviewed cuts and installed fitting envelopes."""
import math
from collections import defaultdict
from itertools import combinations
from structure_engine import build, bounds, check, xyz


def turned(cq, start, direction, d, length, head=None):
    r = d/2
    if not head:
        return cq.Solid.makeCylinder(r,length,start,direction)
    # A nominal 90-degree countersink with a smooth major-diameter shank.
    height = (head-d)/2
    shoulder = tuple(v+s*height for v,s in zip(start,direction))
    cone = cq.Solid.makeCone(head/2,r,height,start,direction)
    shaft = cq.Solid.makeCylinder(r,length-height,shoulder,direction)
    return cone.fuse(shaft).Solids()[0]


def tool(cq, f):
    start = xyz(f["entry_mm"])
    if f["kind"]=="SLOT":
        size = xyz(f["size_mm"])
        body = cq.Solid.makeBox(*size,start)
        normal = next(k for k in "xyz" if f["direction"][k])
        return cq.Workplane(obj=body).edges("|"+normal.upper()).fillet(f["radius_mm"]).val()
    direction = xyz(f["direction"])
    if f["kind"]=="COUNTERSINK":
        start = tuple(x+s*f["depth_mm"] for x,s in zip(start,direction))
        direction = tuple(-s for s in direction)
    return turned(cq,start,direction,f["diameter_mm"],f["depth_mm"],f.get("head_mm"))


def machine(cq,model):
    features = defaultdict(list)
    for cut in model["fabrication"]["features"]:
        features[cut["part_id"]].append(cut)
    solids,owners,evidence = {},defaultdict(list),[]
    for p in model["members"]:
        key = p["id"]
        if p.get("role")=="FITTING":
            axis = p["axis"]
            vector = tuple(p["sign"] if k==axis else 0 for k in "xyz")
            solid = turned(cq,xyz(p["start_mm"]),vector,p["diameter_mm"],p["size_mm"][axis],p["head_mm"])
        else:
            owners[p["instance"]].append(key)
            solid = build(cq,p)
            if p.get("role")!="EDGE":
                cuts = features.pop(p["instance"],[])
                if cuts:
                    tools = [tool(cq,c) for c in cuts]
                    removed = math.fsum(t.Volume() for t in tools)
                    before = solid.Volume()
                    result = solid.cut(*tools).Solids()
                    check(len(result)==1 and result[0].isValid() and
                          math.isclose(before-result[0].Volume(),removed,rel_tol=1e-7,abs_tol=1e-5),
                          "Feature subtraction or containment mismatch on "+key)
                    solid = result[0]
                    evidence.append(dict(part=p["instance"],ids=[f["hole_id"] for f in cuts],
                                         gross_mm3=before,removed_mm3=removed,net_mm3=solid.Volume()))
        check(solid.isValid() and key not in solids,"Invalid or duplicate member")
        solids[key] = solid
    check(not features,"Unassigned machining features")
    limits = {k:bounds(s) for k,s in solids.items()}
    tested = 0
    for a,b in combinations(solids,2):
        x,y = limits[a],limits[b]
        if all(min(x[j+3],y[j+3])-max(x[j],y[j])>1e-7 for j in range(3)):
            tested += 1
            check(solids[a].intersect(solids[b]).Volume()<1e-5,"Solid interference between "+a+" and "+b)
    return solids,owners,dict(feature_checks=evidence,overlap_pairs=tested)
