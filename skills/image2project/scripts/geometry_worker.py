"""Fixed offline solid builder. Run isolated with the verified desktop kernel."""
import json
from itertools import combinations
from pathlib import Path
import sys

sys.path.insert(0,sys.argv[1])
import cadquery as cq
from i2p_connectors.adapters.structure_engine import build, export, bounds
from i2p_connectors.adapters.structure_cad import check_glb
from i2p_math.contracts import require


def xyz(row):
    return dict(zip("xyz",row))


def placed(part):
    block = build(cq,dict(id=part["id"],origin_mm=xyz([0]*3),size_mm=xyz(part["size_mm"]),
                          profile=part["profile"]))
    x,_,z = part["axes"]
    plane = cq.Plane(tuple(part["origin_mm"]),tuple(x),tuple(z))
    result = block.transformShape(plane.rG)
    require(result.isValid() and result.Volume()>0,"Invalid placed solid "+part["id"])
    return result


def check_assembly(solids, extents, connections):
    overlaps = []
    joints = []
    for a,b in combinations(solids,2):
        box,other = extents[a],extents[b]
        if all(min(box[i+3],other[i+3])>max(box[i],other[i]) for i in range(3)):
            volume = solids[a].intersect(solids[b]).Volume()
            if volume>1e-6:
                overlaps.append(dict(parts=[a,b],volume_mm3=volume))
    for joint in connections:
        a,b = joint["parts"]
        gap = solids[a].distance(solids[b])
        joints.append(dict(id=joint["id"],parts=[a,b],method=joint["method"],gap_mm=gap,
                           status="GAP" if gap>1e-5 else "CHECK_FIT"))
    return dict(interference=overlaps,interfaces=joints,volume_threshold_mm3=1e-6,gap_threshold_mm=1e-5)


def drawing(solids):
    shape = cq.Compound.makeCompound(list(solids.values()))
    # Project XY copies with X/Z, Y/Z and X/Y axes for front, right and top.
    front = shape.rotate((0,0,0),(1,0,0),-90)
    right = shape.rotate((0,0,0),(0,0,1),-90).rotate((0,0,0),(1,0,0),-90)
    views = {}
    for key,copy in (("Front",front),("Right",right),("Top",shape)):
        svg = cq.exporters.getSVG(copy,dict(width=540,height=400,marginLeft=35,marginTop=28,
            showHidden=False,showAxes=False,projectionDir=(0,0,1),strokeColor=(20,60,58)))
        views[key] = svg[svg.index("<svg"):].strip()
    return views


def run():
    data = json.loads(Path("geometry.json").read_bytes())
    solids = {k:placed(p) for k,p in data["parts"].items()}
    extents = {k:bounds(v) for k,v in solids.items()}
    members = []
    for k,b in extents.items():
        members.append(dict(id=k,kind="panel",origin_mm=xyz(b[:3]),size_mm=xyz([b[i+3]-b[i] for i in range(3)]),
                            explode_mm=[0,0,0]))
    checks = check_assembly(solids,extents,data["connections"].values())
    scene = dict(members=members,contacts=[])
    report = export(cq,scene,solids)
    check_glb(Path("model.glb").read_bytes(),scene,report,max_triangles=250000)
    report.update(checks,geometry_sha256=data["sha256"],bounds_mm=extents,
                  status="INTERFERENCE" if checks["interference"] else "REVIEW_REQUIRED")
    Path("views.json").write_text(json.dumps(drawing(solids)),encoding="utf-8")
    Path("checks.json").write_text(json.dumps(report,allow_nan=False),encoding="utf-8")
    print(json.dumps({"ok":True}))


if __name__=="__main__":
    try:
        run()
    except Exception as error:
        print(json.dumps(dict(ok=False,error=str(error)[:400])))
        sys.exit(2)
