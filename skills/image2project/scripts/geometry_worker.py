"""Fixed offline solid builder. Run isolated with the verified desktop kernel."""
import json
import math
from itertools import combinations
from pathlib import Path
import sys

sys.path[:0] = [str(Path(__file__).resolve().parent),sys.argv[1]]
import cadquery as cq
from i2p_connectors.adapters.structure_engine import build, export, bounds
from cad_checks import check_glb
from i2p_math.contracts import require
from i2p_math.geometry.assembly_motion import swept_overlap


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


def mating_points(joint,parts,solids):
    fit = joint["fit"]
    points,offsets = [],[]
    for key,p in zip(joint["parts"],fit["points_mm"],strict=True):
        v = placement(parts[key]).toWorldCoords(tuple(p))
        points.append(v.toTuple())
        marker = cq.Vertex.makeVertex(*v.toTuple())
        offsets.append(min(f.distance(marker) for f in solids[key].Faces()))
    error = math.dist(*points)
    return dict(world_points_mm=points,datum_error_mm=error,surface_errors_mm=offsets,
                tolerance_mm=fit["tolerance_mm"],met=max(error,*offsets)<=fit["tolerance_mm"]+1e-5)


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
            for fraction in sorted(samples):
                pairs.setdefault((fraction,a),[]).append(b)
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
            volume = moved.intersect(solids[other]).Volume()
            if volume>1e-6:
                return dict(move,status="COLLISION",pair=[key,other],fraction=t,volume_mm3=volume)
    return dict(move,status="SAMPLED_CLEAR" if pairs else "SWEPT_BOX_CLEAR")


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
        joints.append(dict(id=joint["id"],parts=[a,b],method=joint["method"],gap_mm=gap,
                           status="GAP" if gap>1e-5 else "CHECK_FIT"))
        if "fit" in joint:
            fit = mating_points(joint,data["parts"],solids)
            joints[-1].update(fit=fit,status="DATUM_MET" if fit["met"] else "DATUM_FAILED")
    return dict(interference=overlaps,interfaces=joints,volume_threshold_mm3=1e-6,gap_threshold_mm=1e-5)


def project_svg(solid, width=540, height=400):
    svg = cq.exporters.getSVG(solid,dict(width=width,height=height,marginLeft=35,marginTop=28,
            showHidden=False,showAxes=False,projectionDir=(0,0,1),strokeColor=(20,60,58)))
    return svg[svg.index("<svg"):].strip()


def detail(part,block):
    """Local plan and true section through the first operation or mid-depth."""
    cuts = part.get("machining")
    w,d,h = part["size_mm"]
    y = cuts[0]["center_mm"][1] if cuts else d/2
    b = bounds(block)
    face = cq.Face.makeFromWires(cq.Wire.makePolygon(
        [(x,y,z) for x,z in ((-1,b[2]-1),(w+1,b[2]-1),(w+1,b[5]+1),(-1,b[5]+1))],close=True))
    section = block.intersect(face)
    return dict(plan=project_svg(block,460,260),y_mm=y,local_bounds_mm=b,
                section=project_svg(section.rotate((0,0,0),(1,0,0),-90),460,260) if section.Faces() else None)


def drawing(solids):
    shape = cq.Compound.makeCompound(list(solids.values()))
    # Project XY copies with X/Z, Y/Z and X/Y axes for front, right and top.
    front = shape.rotate((0,0,0),(1,0,0),-90)
    right = shape.rotate((0,0,0),(0,0,1),-90).rotate((0,0,0),(1,0,0),-90)
    views = {}
    for key,copy in (("Front",front),("Right",right),("Top",shape)):
        views[key] = project_svg(copy)
    return views


def run():
    data = json.loads(Path("geometry.json").read_bytes())
    blanks = {k:fabricate(p) for k,p in data["parts"].items()}
    solids = {k:placed(p,blanks[k]) for k,p in data["parts"].items()}
    extents = {k:bounds(v) for k,v in solids.items()}
    members = []
    for k,b in extents.items():
        members.append(dict(id=k,kind="panel",origin_mm=xyz(b[:3]),size_mm=xyz([b[i+3]-b[i] for i in range(3)]),
                            explode_mm=[0,0,0]))
        if "color" in data["parts"][k]:
            members[-1]["color"] = data["parts"][k]["color"]
    checks = check_assembly(solids,extents,data)
    if data["schema_version"]=="i2p-geometry/2":
        checks["motions"] = [motion_check(m,solids,extents) for m in data["motions"]]
        checks["openings"] = [opening_check(k,p,solids,extents,checks["motions"])
                              for k,p in data["parts"].items() if "recess" in p]
        details = {k:detail(data["parts"][k],part) for k,part in blanks.items()}
        Path("details.json").write_text(json.dumps(details),encoding="utf-8")
    scene = dict(members=members,contacts=[])
    report = export(cq,scene,solids)
    check_glb(Path("model.glb").read_bytes(),scene,report,max_triangles=250000)
    report.update(checks,geometry_sha256=data["sha256"],bounds_mm=extents,
                  status="INTERFERENCE" if checks["interference"] else "REVIEW_REQUIRED")
    if any(j["status"]=="DATUM_FAILED" for j in checks["interfaces"]):
        report["status"] = "CONSTRAINT_FAILED"
    if any(m["status"]=="COLLISION" for m in checks.get("motions",[])):
        report["status"] = "MOTION_COLLISION"
    Path("views.json").write_text(json.dumps(drawing(solids)),encoding="utf-8")
    Path("checks.json").write_text(json.dumps(report,allow_nan=False),encoding="utf-8")
    print(json.dumps({"ok":True}))


if __name__=="__main__":
    try:
        run()
    except Exception as error:
        print(json.dumps(dict(ok=False,error=str(error)[:400])))
        sys.exit(2)
