"""One local solid and right-handed placement per engineering part, in millimetres."""
from itertools import product
from math import hypot, sin, cos, radians
from panel_contract import exact, finite, require, vector
from i2p_domain.mesh_geometry import cross, sub
from i2p_domain.components import validate_profile
from design_target import digest

X,Y,Z = (1,0,0),(0,1,0),(0,0,1)
PLANES = {"xy":(X,Y,Z), "xz":(X,Z,(0,-1,0)), "yz":(Y,Z,X)}


def add(a,b):
    return tuple(x+y for x,y in zip(a,b))


def mul(a,k):
    return tuple(x*k for x in a)


def dot(a,b):
    return sum(x*y for x,y in zip(a,b))


def unit(v):
    length = hypot(*v)
    require(length>1e-12,"Zero direction or parallel orientation reference")
    return tuple(x/length for x in v)


def rotation(shape):
    if "quaternion_wxyz" not in shape:
        return X,Y,Z
    w,x,y,z = unit(vector(shape["quaternion_wxyz"],4,"quaternion WXYZ",-1e6,1e6))
    return ((1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)),
            (2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)),
            (2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)))


def transform(axes, v):
    return tuple(dot(row,v) for row in zip(*axes))


def anchor(shape, offset):
    return list(add(shape["origin_mm"],transform(rotation(shape),offset)))


def frame(shape):
    """Return profile base, axes and thickness. XZ profiles grow towards positive Y."""
    basis = rotation(shape)
    axes = [transform(basis,a) for a in PLANES[shape["plane"]]]
    origin = shape["origin_mm"]
    if shape["plane"]=="xz":
        origin = sub(origin,mul(axes[2],shape["thickness_mm"]))
    return origin,axes,shape["thickness_mm"]


def profile(shape):
    origin,axes,h = frame(shape)
    if "shell" in shape:
        arc = shape["shell"]
        r = arc["outer_radius_mm"]
        a = radians(arc["sweep_deg"])
        left = min(r*cos(a),(r-arc["wall_mm"])*cos(a))
        offset = (left,0,0)
        size = [r-left, r if arc["sweep_deg"]>=90 else r*sin(a), h]
        spec = dict(type="shell",center_mm=[-left,0],**arc)
    elif "diameter_mm" in shape:
        d = shape["diameter_mm"]
        offset = (-d/2,-d/2,0)
        size = [d,d,h]
        spec = dict(type="cylinder")
    else:
        points = shape.get("bezier_mm") or shape["outline_mm"]
        lower = [min(row) for row in zip(*points)]
        spans = [max(row)-v for row,v in zip(zip(*points),lower)]
        require(min(spans)>0,"Degenerate profile")
        offset = (*lower,0)
        size = [*spans,h]
        local = [list(sub(p,lower)) for p in points]
        if "bezier_mm" in shape:
            spec = dict(type="bezier",path=[[u/spans[0],v/spans[1]] for u,v in local])
        else:
            spec = dict(type="polygon",points_mm=local)
    if spec["type"] in ("cylinder","bezier"):
        validate_profile(spec,size,"z_max",False)
    return add(origin,transform(axes,offset)),axes,size,spec


def solid(shape):
    if "anchors_mm" in shape:
        a,b = shape["anchors_mm"]
        z = unit(sub(b,a))
        ref = shape.get("up") or (Z if abs(dot(z,Z))<0.99 else Y)
        x = unit(cross(unit(ref),z))
        axes = (x,cross(z,x),z)
        w,d = shape["section_mm"]
        origin = sub(a,transform(axes,(w/2,d/2,0)))
        size,spec = [w,d,shape["axis_length_mm"]],dict(type="box")
    elif "panel_id" in shape:
        origin,axes,size,spec = shape["origin_mm"],(X,Y,Z),shape["size_mm"],dict(type="box")
    else:
        origin,axes,size,spec = profile(shape)
    require(min(size)>0 and max(size)<=500000,"Unsupported solid extent")
    return dict(profile=spec, size_mm=list(size), origin_mm=list(origin), axes=[list(v) for v in axes])


def envelope(item):
    origin,axes = item["origin_mm"],item["axes"]
    w,d,h = item["size_mm"]
    spec = item["profile"]
    if spec["type"]=="cylinder":
        centre = add(origin,transform(axes,(w/2,d/2,h/2)))
        radius = [w/2*hypot(x,y)+h/2*abs(z) for x,y,z in zip(*axes)]
        return [list(sub(centre,radius)),list(add(centre,radius))]
    points = spec.get("points_mm") or list(product((0,w),(0,d)))
    world = [add(origin,transform(axes,(*p,t))) for p in points for t in (0,h)]
    return [[fn(seq) for seq in zip(*world)] for fn in (min,max)]


def recess_cut(item, recess):
    """Derive one blind top pocket in local stock. Recompute after every resize."""
    require(type(recess) is dict,"Specify a recess wall and base")
    exact(recess,["wall_mm","base_mm"])
    wall = finite(recess["wall_mm"],"recess wall",0.1,10000)
    base = finite(recess["base_mm"],"recess base",0.1,10000)
    w,d,h = item["size_mm"]
    require(min(w,d)-2*wall>=0.1 and h-base>=0.1 and max(w,d)<=10000,
            "Leave a positive wall, floor and open cavity")
    op = dict(center_mm=[w/2,d/2],face="z_max",depth_mm=h-base)
    profile = item["profile"]
    if profile["type"]=="cylinder":
        return dict(op,kind="hole",diameter_mm=w-2*wall)
    points = profile.get("points_mm",[])
    require(len(points)==4 and set(map(tuple,points))=={(0,0),(0,d),(w,d),(w,0)},
            "Use a rectangular outline or diameter for a recess")
    return dict(op,kind="mortise",size_mm=[w-2*wall,d-2*wall])


def compile_geometry(route, model, target, selection, spec):
    parts = {}
    for entry in route["parts"]:
        key = entry["id"]
        shape = model["shapes"][key]
        item = solid(shape)
        item.update(id=key, features=entry["features"], function=entry["function"],
                    material=entry["material"],process=entry["process"],fixed=entry["fixed"])
        if "panel_id" in shape:
            item["scope"] = "PANEL_BLANK_ONLY"
            item["panel"] = {k:shape[k] for k in ("panel_id","panel_sha256","stock_id","operations")}
        if "color" in entry:
            item["color"] = entry["color"]
        if entry.get("machining"):
            item["machining"] = entry["machining"]
        raw = entry["geometry"]
        if "recess" in raw:
            item["machining"] = [recess_cut(item,raw["recess"])]
            item["recess"] = raw["recess"]
        if "band" in raw:
            item["band"] = raw["band"]
        parts[key] = item
    data = dict(schema_version="i2p-geometry/1", route=route["id"],unit="mm",
                source=selection,target_sha256=digest(target),parts=parts,
                basis=dict(scale=spec["scale_basis"],reason=spec["reason"],strategy=route["strategy"],
                           tradeoff=route["tradeoff"],acceptance=target["acceptance"]),
                connections={j["id"]:j for j in route["joints"]},
                operations=[dict(id="process:"+step["part"],part_ids=[step["part"]],
                                 process=step["process"],joints=step["joints"]) for step in model["assembly"]],
                authority="DESIGN_REVIEW_ONLY")
    if (any("band" in p for p in parts.values()) or route.get("motions") or any("fit" in j for j in route["joints"])
            or any("machining" in p or "color" in p or p["profile"]["type"]=="shell" for p in parts.values())):
        data.update(schema_version="i2p-geometry/2",motions=route.get("motions",[]),
                    feature_inventory=target["features"],source_sha256=target.get("source_sha256"))
        for step in data["operations"]:
            step["machining"] = parts[step["part_ids"][0]].get("machining",[])
    return dict(data,sha256=digest(data))


def machining_limits(part):
    """Stock and additive tenons bound the finished solid. Curved stock can have a looser world box."""
    lo,hi = envelope(part)
    local = [0,0,0,*part["size_mm"]]
    for op in part.get("machining",[]):
        if op["kind"]!="tenon":
            continue
        x,y = op["center_mm"]
        w,d = op["size_mm"]
        z = -op["depth_mm"] if op["face"]=="z_min" else part["size_mm"][2]+op["depth_mm"]
        local[2],local[5] = min(local[2],z),max(local[5],z)
        for u,v in product((-w/2,w/2),(-d/2,d/2)):
            point = add(part["origin_mm"],transform(part["axes"],(x+u,y+v,z)))
            lo = list(map(min,lo,point))
            hi = list(map(max,hi,point))
    return local,lo+hi
