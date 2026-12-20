"""Isolated solid worker for local frames, machining, fit and motion."""
import json
import math
from itertools import combinations
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import cadquery as cq
from cad.structure_engine import build, export, bounds, rotated
from engineering.contracts import require
from engineering.assembly_motion import swept_overlap


def xyz(row):
    return dict(zip("xyz",row))


def curved_shell(profile, height):
    """Extrude two concentric analytic arcs joined by radial end faces."""
    r = profile["outer_radius_mm"]
    a = math.radians(profile["sweep_deg"])
    cx,cy = profile["center_mm"]
    def at(radius,angle):
        return cx+radius*math.cos(angle),cy+radius*math.sin(angle)
    inner = r-profile["wall_mm"]
    return (cq.Workplane("XY").moveTo(*at(r,0)).threePointArc(at(r,a/2),at(r,a))
            .lineTo(*at(inner,a)).threePointArc(at(inner,a/2),at(inner,0)).close().extrude(height).val())


def fabricate(part):
    profile = part["profile"]
    height = part["size_mm"][2]
    if profile["type"]=="shell":
        block = curved_shell(profile,height)
    else:
        block = build(cq,dict(id=part["id"],origin_mm=xyz([0]*3),size_mm=xyz(part["size_mm"]),
                              profile=profile))
    for op in part.get("machining",[]):
        x,y = op["center_mm"]
        depth = op["depth_mm"]
        add = op["kind"]=="tenon"
        high = op["face"]=="z_max"
        z = (height if high else -depth) if add else (height-depth if high else 0)
        if op["kind"]=="hole":
            tool = cq.Solid.makeCylinder(op["diameter_mm"]/2,depth,(x,y,z))
        else:
            w,d = op["size_mm"]
            tool = cq.Solid.makeBox(w,d,depth,(x-w/2,y-d/2,z))
        result = block.fuse(tool) if add else block.cut(tool)
        change = (result.Volume()-block.Volume())*(1 if add else -1)
        require(result.isValid() and len(result.Solids())==1 and
                math.isclose(change,tool.Volume(),rel_tol=1e-6,abs_tol=1e-6) and change>0,
                "Disconnected, overlapping or incomplete machining on "+part["id"])
        if add:
            contact = cq.Face.makeFromWires(cq.Wire.makePolygon(
                [(x+u*w/2,y+v*d/2,height if high else 0) for u,v in ((-1,-1),(1,-1),(1,1),(-1,1))],close=True))
            require(math.isclose(block.intersect(contact).Area(),w*d,rel_tol=1e-6),
                    "Unsupported tenon base on "+part["id"])
        block = result.Solids()[0]
    return block


def placement(part):
    x,_,z = part["axes"]
    return cq.Plane(tuple(part["origin_mm"]),tuple(x),tuple(z))


def placed(part,block):
    result = block.transformShape(placement(part).rG)
    require(result.isValid() and len(result.Solids())==1 and result.Volume()>0,"Invalid placed solid "+part["id"])
    return result


def direction_error(a,b):
    cosine = sum(x*y for x,y in zip(a,b))
    return math.degrees(math.acos(max(-1.0,min(1.0,cosine))))


def frame_check(joint,parts,solids,points):
    """Transform local directions as vectors. Facing planes oppose, reference tangents agree."""
    fit = joint["fit"]
    normals,tangents,surface_errors = [],[],[]
    for key,frame,p in zip(joint["parts"],fit["frames"],points,strict=True):
        axes = parts[key]["axes"]
        def world(vector):
            return [sum(a*b for a,b in zip(vector,row)) for row in zip(*axes)]
        normal = world(frame["normal"])
        normals.append(normal)
        tangents.append(world(frame["tangent"]))
        marker = cq.Vertex.makeVertex(*p)
        candidates = [direction_error(normal,f.normalAt().toTuple()) for f in solids[key].Faces()
                      if f.geomType()=="PLANE" and f.distance(marker)<=fit["tolerance_mm"]+1e-5]
        surface_errors.append(min(candidates,default=None))
    normal_error = direction_error(normals[0],[-v for v in normals[1]])
    twist = direction_error(*tangents)
    passed = all(e is not None and e<=fit["angle_deg"]+1e-5 for e in [normal_error,twist,*surface_errors])
    return dict(normals=normals,tangents=tangents,normal_error_deg=normal_error,
                twist_error_deg=twist,surface_errors_deg=surface_errors,limit_deg=fit["angle_deg"],met=passed)


def mating_points(joint,parts,solids):
    fit = joint["fit"]
    points,offsets = [],[]
    for key,p in zip(joint["parts"],fit["points_mm"],strict=True):
        v = placement(parts[key]).toWorldCoords(tuple(p))
        points.append(v.toTuple())
        marker = cq.Vertex.makeVertex(*v.toTuple())
        offsets.append(min(f.distance(marker) for f in solids[key].Faces()))
    error = math.dist(*points)
    result = dict(world_points_mm=points,datum_error_mm=error,surface_errors_mm=offsets,
                  tolerance_mm=fit["tolerance_mm"],met=max(error,*offsets)<=fit["tolerance_mm"]+1e-5)
    if "frames" in fit:
        result["orientation"] = frame_check(joint,parts,solids,points)
        result["met"] &= result["orientation"]["met"]
    return result


def section_samples(bounds_mm, delta, obstacle):
    """Refine axial slides at each disconnected obstacle inside the swept stock box.

    An envelope intersection only selects poses. Always verify penetration on actual
    solids, including recessed or curved moving parts. This is not continuous proof.
    """
    axes = [i for i,d in enumerate(delta) if d]
    if len(axes)!=1:
        return
    axis, = axes
    low = [bounds_mm[i]+min(d,0) for i,d in enumerate(delta)]
    size = [bounds_mm[i+3]-bounds_mm[i]+abs(d) for i,d in enumerate(delta)]
    swept = cq.Solid.makeBox(*size,tuple(low))
    center = (bounds_mm[axis]+bounds_mm[axis+3])/2
    for piece in swept.intersect(obstacle).Solids():
        box = bounds(piece)
        t = ((box[axis]+box[axis+3])/2-center)/delta[axis]
        yield max(0.0,min(1.0,t))


def motion_check(move,solids,extents):
    """Check each group in isolation from the closed position. No continuous swing claim."""
    group = move["parts"]
    stationary = sorted(solids.keys()-set(group))
    steps = move["steps"]
    pairs = {}
    slide = "delta_mm" in move
    def box(key):
        return extents[key][:3],extents[key][3:]
    for a in group:
        for b in stationary:
            window = swept_overlap(box(a),box(b),move["delta_mm"]) if slide else (0,1)
            if window is None:
                continue
            samples = {i/steps for i in range(1,steps+1) if window[0]<=i/steps<=window[1]}
            if slide:
                samples.add(float(sum(window)/2))
                samples.update(section_samples(extents[a],move["delta_mm"],solids[b]))
            for fraction in sorted(samples):
                pairs.setdefault((fraction,a),[]).append(b)
    tested = 0
    for (t,key),others in sorted(pairs.items()):
        if slide:
            moved = solids[key].translate(tuple(t*x for x in move["delta_mm"]))
        else:
            start = tuple(move["pivot_mm"])
            end = tuple(a+b for a,b in zip(start,move["axis"]))
            moved = solids[key].rotate(start,end,t*move["angle_deg"])
        limits = bounds(moved)
        for other in others:
            other_box = extents[other]
            if not all(min(limits[i+3],other_box[i+3])>max(limits[i],other_box[i]) for i in range(3)):
                continue
            tested += 1
            volume = moved.intersect(solids[other]).Volume()
            if volume>1e-6:
                return dict(move,status="COLLISION",pair=[key,other],fraction=t,volume_mm3=volume,pair_tests=tested)
    return dict(move,status="SAMPLED_CLEAR" if pairs else "SWEPT_BOX_CLEAR",pair_tests=tested)


def contact_area(first, second, gap):
    """Coincident face area only. A point or edge has no bearing area."""
    if gap>1e-5:
        return 0.0
    def faces(solid):
        return [(face,bounds(face)) for face in solid.Faces()]
    right = faces(second)
    area = 0.0
    for a,box in faces(first):
        for b,other in right:
            if any(min(box[i+3],other[i+3])+1e-6<max(box[i],other[i]) for i in range(3)):
                continue
            if a.geomType()=="PLANE" and b.geomType()=="PLANE":
                if abs(a.normalAt().dot(b.normalAt()))<1-1e-9:
                    continue
            area += a.intersect(b).Area()
    return area


def endpoint_gaps(move,solids,interfaces):
    """Measure cross-group distances after a rigid translation, independent of joint purpose."""
    moving = set(move["parts"])
    delta = tuple(move["delta_mm"])
    result,areas = {},{}
    for link in interfaces:
        a,b = link["parts"]
        if (a in moving)==(b in moving):
            continue
        if b in moving:
            a,b = b,a
        moved = solids[a].translate(delta)
        gap = moved.distance(solids[b])
        result[link["id"]] = gap
        areas[link["id"]] = contact_area(moved,solids[b],gap)
    return result,areas


def opening_check(key,part,solids,extents,motions):
    """Test the entire pocket mouth vertically at rest or at full linear extension."""
    op = part["machining"][0]
    moves = [m for m in motions if key in m["parts"]]
    result = dict(part=key,depth_mm=op["depth_mm"],motions=[m["id"] for m in moves])
    if len(moves)>1 or any("delta_mm" not in m for m in moves):
        return dict(result,status="UNSUPPORTED_PATH")
    move = moves[0] if moves else {}
    delta = tuple(move.get("delta_mm",(0,0,0)))
    group = set(move.get("parts",[]))
    x,y,z = (a+b for a,b in zip(part["origin_mm"],delta))
    z += part["recess"]["base_mm"]
    top = max(extents[k][5]+(delta[2] if k in group else 0) for k in solids)
    h = top-z+1
    if op["kind"]=="hole":
        r = op["diameter_mm"]/2
        u,v = op["center_mm"]
        probe = cq.Solid.makeCylinder(r,h,(x+u,y+v,z))
        area = math.pi*r*r
        result["diameter_mm"] = 2*r
    else:
        w,d = op["size_mm"]
        wall = part["recess"]["wall_mm"]
        probe = cq.Solid.makeBox(w,d,h,(x+wall,y+wall,z))
        area = w*d
        result["opening_mm"] = [w,d]
    limits = bounds(probe)
    blocked = []
    for other,solid in solids.items():
        if other==key:
            continue
        offset = delta if other in group else (0,0,0)
        b = extents[other]
        if all(min(limits[i+3],b[i+3]+offset[i])>max(limits[i],b[i]+offset[i]) for i in range(3)):
            if probe.intersect(solid.translate(offset)).Volume()>1e-6:
                blocked.append(other)
    return dict(result,nominal_litres=area*op["depth_mm"]/1e6,obstructions=blocked,
                status="COLLISION" if move.get("status")=="COLLISION" else
                "OBSTRUCTED" if blocked else "OPEN")


def check_assembly(solids, extents, data):
    overlaps = []
    joints = []
    for a,b in combinations(solids,2):
        box,other = extents[a],extents[b]
        if all(min(box[i+3],other[i+3])>max(box[i],other[i]) for i in range(3)):
            volume = solids[a].intersect(solids[b]).Volume()
            if volume>1e-6:
                overlaps.append(dict(parts=[a,b],volume_mm3=volume))
    for joint in data["connections"].values():
        a,b = joint["parts"]
        gap = solids[a].distance(solids[b])
        joints.append(dict(id=joint["id"],parts=[a,b],gap_mm=gap,
                           contact_mm2=contact_area(solids[a],solids[b],gap)))
        if "fit" in joint:
            fit = mating_points(joint,data["parts"],solids)
            joints[-1]["fit"] = fit
    return dict(interference=overlaps,interfaces=joints,volume_threshold_mm3=1e-6,gap_threshold_mm=1e-5)


def project_svg(solid, options):
    svg = cq.exporters.getSVG(solid,dict(options,showHidden=False,showAxes=False,projectionDir=(0,0,1)))
    return svg[svg.index("<svg"):].strip()


def detail(part,block,y,options):
    """Local plan and true section at a caller-specified ordinate."""
    w = part["size_mm"][0]
    b = bounds(block)
    face = cq.Face.makeFromWires(cq.Wire.makePolygon(
        [(x,y,z) for x,z in ((-1,b[2]-1),(w+1,b[2]-1),(w+1,b[5]+1),(-1,b[5]+1))],close=True))
    section = block.intersect(face)
    return dict(plan=project_svg(block,options),y_mm=y,local_bounds_mm=b,
                section=project_svg(section.rotate((0,0,0),(1,0,0),-90),options) if section.Faces() else None)


def run():
    data = json.loads(Path("geometry.json").read_bytes())
    blanks = {k:fabricate(p) for k,p in data["parts"].items()}
    solids = {k:placed(p,blanks[k]) for k,p in data["parts"].items()}
    extents = {k:bounds(v) for k,v in solids.items()}
    members = [dict(id=k, **({"color":p["color"]} if "color" in p else {})) for k,p in data["parts"].items()]
    checks = check_assembly(solids,extents,data)
    checks["motions"] = [motion_check(m,solids,extents) for m in data["motions"]]
    for move in checks["motions"]:
        if "delta_mm" in move and move["status"]!="COLLISION":
            move["end_gaps_mm"],move["end_contact_mm2"] = endpoint_gaps(move,solids,checks["interfaces"])
    checks["openings"] = [opening_check(k,p,solids,extents,checks["motions"])
                          for k,p in data["parts"].items() if "recess" in p]
    details = {k:detail(data["parts"][k],part,data["section_y_mm"][k],data["detail_projection"]) for k,part in blanks.items()}
    Path("details.json").write_text(json.dumps(details),encoding="utf-8")
    scene = dict(members=members,contacts=[],default_rgb=data["default_rgb"])
    measured = {}
    report = export(cq,scene,solids,measurements=measured)
    report.update(checks,bounds_mm=extents)
    shape = cq.Compound.makeCompound(list(solids.values()))
    views = {key:project_svg(rotated(shape,angles),data["projection"]) for key,angles in data["views"].items()}
    Path("views.json").write_text(json.dumps(views),encoding="utf-8")
    Path("checks.json").write_text(json.dumps(report,allow_nan=False),encoding="utf-8")
    for key, solid in blanks.items():
        measured[key]["local_bounds_mm"] = bounds(solid)
    result = dict(ok=True,step_measurements=measured)
    print(json.dumps(result,allow_nan=False))


if __name__=="__main__":
    try:
        run()
    except Exception as error:
        print(json.dumps(dict(ok=False,error=str(error)[:400])))
        sys.exit(2)
