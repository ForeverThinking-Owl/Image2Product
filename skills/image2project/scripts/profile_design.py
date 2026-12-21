"""Compile local machining and reciprocal connections from an editable, declarative design."""
from copy import deepcopy
import math
import re

from cad.validation import part_profile
from engineering.contracts import exact, finite, vector
from library import encode, require, sha
from product_geometry import add, dot, mul, transform


def identifier(value):
    require(isinstance(value,str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,39}",value)
            and not re.fullmatch(r"M[0-9]+",value) and value!="model","INVALID_PART_OR_JOINT_ID")
    return value


def label(value):
    require(isinstance(value,str) and 1<=len(value.strip())<=120 and value.isprintable(),"INVALID_DESIGN_LABEL")
    return value


def part_spec(part):
    for k in ("role","material","process"):
        label(part[k])
    refs = part.get("features",[])
    require(isinstance(refs,list) and len(refs)<=64 and all(label(r) for r in refs)
            and len(set(refs))==len(refs),"INVALID_FEATURE_LIST")
    return {k:part[k] for k in ("role","material","process","features") if k in part}


def joint_geometry(link,parts):
    """One anchor on the first part controls both sides of a mating feature."""
    kind = link["method"]
    pin = kind=="dowel"
    extra = ("diameter_mm","material") if pin else ("size_mm",)
    exact(link,("id","method","parts","faces","anchor_mm","engagement_mm","bottom_gap_mm",
                "side_gap_mm","tolerance_mm",*extra),"joint")
    a,b = (parts[k] for k in link["parts"])
    faces = link["faces"]
    require(type(faces) is list and len(faces)==2 and all(f in ("z_min","z_max") for f in faces),"INVALID_MATING_FACES")
    signs = [1 if f=="z_max" else -1 for f in faces]
    z = [p["size_mm"][2] if s==1 else 0 for p,s in zip((a,b),signs)]
    center = vector(link["anchor_mm"],2,"anchor_mm",0,500000)
    world = add(a["origin_mm"],transform(a["axes"],(*center,z[0])))
    delta = add(world,mul(b["origin_mm"],-1))
    bx,by,bz = [dot(delta,axis) for axis in b["axes"]]
    normal = mul(a["axes"][2],signs[0])
    require(math.dist(normal,mul(b["axes"][2],-signs[1]))<1e-7 and abs(bz-z[1])<=1e-6,
            "MISALIGNED_MATING_PLANES "+link["id"])
    depths = vector(link["engagement_mm"],2,"engagement_mm",.01,10000) if pin else [
        finite(link["engagement_mm"],"engagement_mm",.01,10000)]*2
    gap = finite(link["side_gap_mm"],"side_gap_mm",0,100)
    bottom = finite(link["bottom_gap_mm"],"bottom_gap_mm",0,100)
    tol = finite(link["tolerance_mm"],"tolerance_mm",0,100)
    # Each opposed surface may shift by the declared independent bilateral tolerance.
    require(min(gap,bottom)>=2*tol and min(depths)>2*tol,"NEGATIVE_WORST_CASE_CLEARANCE "+link["id"])
    if pin:
        size = [finite(link["diameter_mm"],"diameter_mm",.1,1000)]*2
        code = identifier("Pin_"+link["id"])
        require(code not in parts,"DUPLICATE_PIN_ID")
        x,y = a["axes"][:2]
        radius = size[0]/2
        start = add(add(world,mul(normal,-depths[0])),mul(add(x,mul(y,signs[0])),-radius))
        parts[code] = dict(id=code,axes=[x,list(mul(y,signs[0])),list(normal)],size_mm=[*size,sum(depths)],
                           origin_mm=list(start),profile=dict(type="cylinder"),role="Dowel",
                           material=label(link["material"]),process="Cut to length")
    else:
        size = vector(link["size_mm"],2,"size_mm",.1,10000)
        alignment = abs(dot(a["axes"][0],b["axes"][0]))
        require(min(alignment,1-alignment)<1e-12,"RECTANGULAR_JOINT_AXES_MUST_ALIGN")
    require(min(size)>2*tol,"JOINT_FEATURE_COLLAPSES "+link["id"])
    refs = []
    for i,(p,xy) in enumerate(zip((a,b),(center,[bx,by]))):
        add_boss = not pin and i==0
        depth = depths[i]+(0 if add_boss else bottom)
        require(add_boss or depth+2*tol<p["size_mm"][2],"INSUFFICIENT_BOTTOM_WEB "+link["id"])
        span = size if pin or i==0 or alignment>.5 else size[::-1]
        dims = [v+(0 if add_boss else 2*gap) for v in span]
        require(all(d/2+tol<c<limit-d/2-tol for c,d,limit in zip(xy,dims,p["size_mm"])),
                "JOINT_OUTSIDE_STOCK "+link["id"])
        cut = dict(face=faces[i],center_mm=xy,depth_mm=depth)
        if pin:
            cut.update(kind="hole",diameter_mm=dims[0])
        else:
            cut.update(kind="tenon" if add_boss else "mortise",size_mm=dims)
        ops = p.setdefault("machining",[])
        require(len(ops)<16 and "recess" not in p,"PART_MACHINING_LIMIT "+p["id"])
        ops.append(cut)
        refs.append(dict(part=p["id"],operation=len(ops)))
    return dict(features=refs,anchor_world_mm=list(world),minimum_side_gap_mm=gap-2*tol,
                minimum_bottom_gap_mm=bottom-2*tol,hardware=code if pin else None,
                scope="Nominal common frame. Bilateral per-surface variations only. Verify strength, tooling and assembly.")


def compile_design(inputs):
    require(type(inputs) is dict and {"parts","connections"}<=inputs.keys()<=
            {"parts","connections","motions"} and len(encode(inputs))<=262144,"INVALID_PROFILE_DESIGN")
    geo = deepcopy(inputs)
    geo.setdefault("motions",[])
    parts,links = geo["parts"],geo["connections"]
    require(isinstance(parts,dict) and 1<=len(parts)<=64 and isinstance(links,dict) and len(links)<=128,
            "INVALID_DESIGN_INVENTORY")
    for key,p in parts.items():
        require(isinstance(p,dict) and p["id"]==identifier(key) and set(p)<=
                {"id","role","material","process","features","origin_mm","size_mm","axes","profile","machining","color","recess"},
                "INVALID_DESIGN_PART")
        part_spec(p)
        part_profile({k:v for k,v in p.items() if k not in ("role","material","process","features")})
        if p["profile"]["type"]=="cylinder":
            require(p["size_mm"][0]==p["size_mm"][1],"CYLINDER_REQUIRES_EQUAL_DIAMETERS")
    manual = set(parts)
    for key,link in sorted(links.items()):
        pair = link["parts"]
        require(identifier(key)==link["id"] and type(pair) is list and len(pair)==2 and len(set(pair))==2
                and set(pair)<=manual,"INVALID_JOINT_MEMBERS")
        method = link["method"]
        if method in ("mortise_tenon","dowel"):
            link["design"] = joint_geometry(link,parts)
        else:
            require(method in ("contact","datum"),"UNSUPPORTED_JOINT_METHOD")
            exact(link,("id","method","parts")+(("fit",) if method=="datum" else ()))
    require(len(parts)<=64,"TOO_MANY_PARTS_INCLUDING_DOWELS")
    return geo


def evaluate(inputs):
    from geometry_review import checked_profiles
    geo = compile_design(inputs)
    report,files,_ = checked_profiles(geo)
    failures = []
    for j in report["interfaces"]:
        if j["status"] in ("GAP","DATUM_FAILED") or (j["method"]!="datum" and j["contact_mm2"]<=1e-6):
            failures.append(j["id"])
    blocked = (report["interference"] or failures or any(r["status"]=="COLLISION" for r in report["motions"])
               or any(r["status"]!="OPEN" for r in report["openings"]))
    findings = dict(status="BLOCKED" if blocked else "CHECKED_WITHIN_SCOPE",failed_connections=failures,
                    design_sha256=sha(encode(inputs)),parts=len(geo["parts"]),connections=geo["connections"],
                    **{k:report[k] for k in ("interfaces","motions","openings","interference")},
                    scope="Solid geometry, nominal fit and declared motion only. No load rating or process qualification.",
                    production_release="NONE",machine_execution="DISABLED")
    return geo,report,files,findings
