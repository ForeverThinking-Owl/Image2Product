"""Panel drawing register. Keep local coordinates independent of paper and camera orientation."""
from collections import defaultdict
from math import isclose

from panel_contract import fields as _fields, require, finite
from .design import fingerprint
from .contracts import _name
from .project_features import substrate

TOLERANCES = ("size_pm_mm","position_pm_mm","diameter_pm_mm","depth_pm_mm")
UVN = "uvn"
ROWS = 12


def tolerances(value):
    _fields(value,("source",),TOLERANCES,"drawing tolerances")
    _name(value["source"],"tolerance source",240)
    require(len(value)>1,"Supply at least one tolerance")
    for k in TOLERANCES:
        if k in value:
            finite(value[k],k,0,100)
    return value


def near(x,y):
    return isclose(x,y,abs_tol=1e-6,rel_tol=0)


def annotation(p,feature,fit,limits):
    """Map a single entry to a positive-axis setup on the substrate, before banding."""
    f = feature
    entry = f["entry_face"]
    axis,side = entry.split("_")
    sign = 1 if side=="min" else -1
    length = dict(zip(UVN,p["core_mm"]))
    axes = dict(zip(UVN,p["axes"]))
    origin = substrate(p)["origin_mm"]
    point = f["local_entry_mm"]
    depth = f["depth_mm"]
    require(side in ("min","max") and axis in UVN and 0<depth<=length[axis]+1e-6 and
            near(point[axis],0 if side=="min" else length[axis]),"Wrong machining datum or depth")
    for k,a in axes.items():
        require(near(point[k]+origin[a],f["entry_mm"][a]) and
                f["direction"][a]==(sign if k==axis else 0),"Feature frame disagrees with panel")
    through = near(depth,length[axis])
    face = entry
    # The screw reference is at the joint. The cutter for the cone starts at the other end.
    if f["kind"]=="COUNTERSINK":
        require(through and f["head_mm"]>f["diameter_mm"],"Invalid countersink")
        face = axis+("_max" if side=="min" else "_min")
    plane = UVN.replace(axis,"")
    span = [length[k] for k in plane]
    xy = [point[k] for k in plane]
    op = ("cut:" if f["connector_id"] else "feature:")+f["hole_id"]
    envelope = f["kind"]=="THREAD_ENVELOPE"
    row = dict(id=f["hole_id"],operation=op,connector=f["connector_id"],kind=f["kind"],
               reference_face=entry,face=face,plane=plane,point_mm=xy,depth_mm=depth,through=through,
               direction=("+" if face.endswith("min") else "-")+axes[axis],review_envelope=envelope)
    if f["kind"]=="SLOT":
        size = [f["size_mm"][axes[k]] for k in plane]
        r = f["radius_mm"]
        require(0<2*r<min(size) and all(0<=x and x+w<=t+1e-6 for x,w,t in zip(xy,size,span)),
                "Slot exceeds drawing face")
        row.update(size_mm=size,radius_mm=r)
    else:
        d = f["diameter_mm"]
        head = f.get("head_mm")
        require(d>0 and all(min(x,t-x)+1e-6>=(head or d)/2 for x,t in zip(xy,span)),
                "Bore exceeds drawing face")
        row.update(diameter_mm=d,head_mm=head)
        if not envelope:
            if fit and f["kind"]=="DOWEL_BORE":
                require(near(d,fit["hole_mm"]),"Dowel diameter changed")
                row.update(diameter_pm_mm=fit["hole_pm_mm"],diameter_basis="pin_fit")
            elif "diameter_pm_mm" in limits:
                row.update(diameter_pm_mm=limits["diameter_pm_mm"],diameter_basis="drawing_tolerances")
    return row


def register(parts,plan,operations,values,look):
    """Build sheet identities and cross-references once. Do not issue setups for invalid cores."""
    limits = values.get("drawing_tolerances",{})
    if not plan["exportable"]:
        return dict(schema_version="i2p-drawings/1.0",status="BLOCKED",parts={},sheets=[],tolerances=limits)
    part_map,groups = {},defaultdict(list)
    keys = {row["id"]:i for i,row in enumerate(operations,1)}
    require(len(keys)==len(operations),"Repeated operation ID")
    ids = set()
    placements = {r["id"]:r for r in plan["hardware"]}
    for f in plan["features"]:
        pid = f["part_id"]
        fitting = placements.get(f["connector_id"])
        if f["connector_id"]:
            require(fitting and pid in fitting["parts"] and f["hole_id"] in fitting["features"],
                    "Missing drawing placement")
        fit = values.get("pin_fit") if fitting and fitting["axis"]=="x" and parts[fitting["parts"][1]]["normal"]=="z" else None
        row = annotation(parts[pid],f,fit,limits)
        op = row["operation"]
        require(row["id"] not in ids and op in keys and operations[keys[op]-1]["part_ids"]==[pid],
                "Unlinked drawing feature")
        ids.add(row["id"])
        row["step"] = keys[op]
        if operations[keys[op]-1].get("datum")=="FINISHED":
            edges = parts[pid]["edges"]
            row.update(datum="FINISHED",setup_source=values["workshop"]["source"],
                       finished_point_mm=[x+edges[k]["band_mm"] for x,k in zip(row["point_mm"],("uMin","vMin"))])
        groups[pid,row["face"]].append(row)
    sheets = [dict(id="A01",kind="PROJECTIONS"),dict(id="A02",kind="ASSEMBLY")]
    for i,(pid,p) in enumerate(sorted(parts.items()),1):
        item = f"P{i:02}"
        faces = sorted(face for key,face in groups if key==pid)
        if not any(face.startswith("n_") for face in faces):
            faces.insert(0,"n_min")
        records = []
        for j,face in enumerate(faces,1):
            plane = UVN.replace(face[0],"")
            axes = [UVN.index(k) for k in plane]
            cuts = sorted(groups[pid,face],key=lambda a:(*a["point_mm"],a["id"]))
            for num,cut in enumerate(cuts,1):
                cut["mark"] = f"F{num:03}"
            setup = f"{item}-{j}"
            for page,start in enumerate(range(0,max(1,len(cuts)),ROWS),1):
                key = setup if page==1 else f"{setup}-{page}"
                sheet = dict(id=key,kind="PART",item=item,part=pid,setup=setup,face=face,plane=plane,
                             axes="".join(p["axes"][k] for k in axes),span_mm=[p["core_mm"][k] for k in axes],
                             cuts=cuts[start:start+ROWS],page=page,pages=max(1,(len(cuts)+ROWS-1)//ROWS))
                records.append(sheet)
                sheets.append(sheet)
        part_map[pid] = dict(item=item,sheets=[r["id"] for r in records],
            content_sha256=fingerprint([records,p["core_mm"],p["finished_mm"],p["axes"],p["material"]["id"],
                                        p["origin_mm"],p["surfaces"],p["edges"],limits]))
    return dict(schema_version="i2p-drawings/1.0",status="PLANNED",parts=part_map,sheets=sheets,
                coordinate_convention="CORE_POSITIVE_AXES_MM",tolerances=limits,
                hardware_finish=look["scopes"]["hardware"]["name"],feature_count=len(ids),
                authority="REVIEW",machine_execution="DISABLED")


def changed(before,after):
    a,b = [ir.get("drawings",{}).get("parts",{}) for ir in (before,after)]
    return sorted(k for k in set(a)|set(b) if a.get(k)!=b.get(k))
