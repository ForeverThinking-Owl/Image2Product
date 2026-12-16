"""Geometry boundary for host profiles, existing panels and Core support candidates."""
from itertools import combinations
from math import dist

from i2p_math.contracts import exact, finite, require, vector
from i2p_math.geometry.assembly_motion import swept_overlap
from i2p_math.geometry.topology import graph
from design_target import dependencies, digest
import product_geometry as solids


def simple_outline(vertices):
    """Reject crossings, nonadjacent touches and doubled-back edges before projection.

    Scale the validated binary coordinates to integers to keep orientation signs exact.
    """
    scale = max(x.as_integer_ratio()[1] for v in vertices for x in v)
    def scaled(x):
        n,d = x.as_integer_ratio()
        return n*(scale//d)
    def side(a,b,c):
        return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])

    points = [(scaled(x),scaled(y)) for x,y in vertices]
    edges = list(zip(points,points[1:]+points[:1]))
    for i,(a,b) in enumerate(edges):
        c = edges[i-1][0]
        if side(c,a,b)==0:
            require(all(min(u,v)<=x<=max(u,v) for u,x,v in zip(c,a,b)), "Degenerate outline")
        for j in range(i+2,len(edges)):
            if i==0 and j==len(edges)-1:
                continue
            c,d = edges[j]
            if any(max(x,y)<min(u,v) or max(u,v)<min(x,y) for x,y,u,v in zip(a,b,c,d)):
                continue
            require(side(a,b,c)*side(a,b,d)>0 or side(c,d,a)*side(c,d,b)>0,
                    "Self-intersecting outline")


def point(value):
    return vector(value, 3, "project coordinates in mm", -100000, 100000)


def geometry(shape, ir):
    require(type(shape) is dict, "Supply a part geometry")
    if "panel_id" in shape:
        exact(shape, ["panel_id"])
        key = shape["panel_id"]
        require(type(key) is str and key in ir["parts"], "Missing Product IR panel")
        panel = ir["parts"][key]
        material = panel.get("material") or {}
        connections,operations = dependencies(ir,[key])
        return dict(origin_mm=[panel["origin_mm"][a] for a in "xyz"],
                    size_mm=[panel["size_mm"][a] for a in "xyz"], panel_id=key,
                    stock_id=material.get("id"), stock_basis=material.get("basis"),
                    connections=sorted(connections), operations=sorted(operations),
                    panel_sha256=digest([panel,connections,operations]))
    if "ends" in shape:
        exact(shape, ["ends", "section_mm"]+(["up"] if "up" in shape else []))
        if "up" in shape:
            solids.unit(point(shape["up"]))
        vector(shape["section_mm"], 2, "section", 0.1, 10000)
        return None
    profile = "shell" if "shell" in shape else "diameter_mm" if "diameter_mm" in shape else "bezier_mm" if "bezier_mm" in shape else "outline_mm"
    exact(shape, ["origin_mm","plane","thickness_mm",profile]+(["quaternion_wxyz"] if "quaternion_wxyz" in shape else []))
    solids.rotation(shape)
    point(shape["origin_mm"])
    require(shape["plane"] in ("xy", "xz", "yz"), "Specify the local profile plane")
    finite(shape["thickness_mm"], "thickness", 0.1, 10000)
    if profile=="shell":
        arc = shape["shell"]
        exact(arc,["outer_radius_mm","wall_mm","sweep_deg"])
        radius = finite(arc["outer_radius_mm"],"outer radius",0.1,10000)
        finite(arc["wall_mm"],"radial thickness",0.1,10000)
        require(arc["wall_mm"]<radius,"A shell needs a positive inner radius")
        finite(arc["sweep_deg"],"arc sweep",5,180)
    elif profile=="diameter_mm":
        finite(shape["diameter_mm"], "diameter", 0.1, 100000)
    elif profile=="bezier_mm":
        path = shape["bezier_mm"]
        require(type(path) is list and 7<=len(path)<=49 and len(path)%3==1, "Supply 2 to 16 cubic segments")
        for v in path:
            vector(v,2,"Bezier control point",-100000,100000)
        solids.profile(shape)
    else:
        outline = shape["outline_mm"]
        require(type(outline) is list and 3 <= len(outline) <= 128, "Supply 3 to 128 local vertices")
        vertices = [tuple(vector(v, 2, "profile point", -100000, 100000)) for v in outline]
        require(len(set(vertices)) == len(vertices), "Use distinct vertices with implicit closure")
        simple_outline(vertices)
    return shape


def bounds(shape):
    """Enclose a positioned extrusion. Spanning members expose centerlines only."""
    origin = shape["origin_mm"]
    if "size_mm" in shape:
        origin = vector(origin,3,"origin")
        size = vector(shape["size_mm"],3,"size")
        require(min(size)>0,"Invalid member size")
        return [origin, [a+b for a,b in zip(origin,size)]]
    if "quaternion_wxyz" in shape or "bezier_mm" in shape or "shell" in shape:
        return solids.envelope(solids.solid(shape))
    # Preserve the numeric representation in pre-geometry projection digests.
    if "diameter_mm" in shape:
        radius = shape["diameter_mm"]/2
        limits = [(-radius,radius)]*2
    else:
        limits = [(min(axis),max(axis)) for axis in zip(*shape["outline_mm"])]
    ranges = dict(zip(shape["plane"],limits))
    return [[o+ranges.get(axis,(0,shape["thickness_mm"]))[i]
             for axis,o in zip("xyz",origin)] for i in (0,1)]


def screen(shapes):
    boxes = {k:bounds(v) for k,v in shapes.items() if "origin_mm" in v}
    overlaps = [[a,b] for a,b in combinations(boxes,2) if swept_overlap(boxes[a],boxes[b],(0,0,0))]
    return dict(bounds_mm=boxes, potential_overlaps=overlaps,
                centerlines_only=sorted(shapes.keys()-boxes.keys()))


def resolve(parts, joints, ir):
    shapes = {key:geometry(part["geometry"],ir) for key,part in parts.items()}
    bound = [v["panel_id"] for v in shapes.values() if v and "panel_id" in v]
    require(len(set(bound))==len(bound), "Assign each panel once and list all its features")
    pairs = [j["parts"] for j in joints.values()]
    network = graph(list(parts), pairs)
    require(network["connected"], "Disconnected construction. Supply the missing interfaces")
    for key, shape in shapes.items():
        if shape is not None:
            continue
        spec = parts[key]["geometry"]
        ends = spec["ends"]
        require(type(ends) is list and len(ends)==2, "A spanning member needs two anchors")
        anchors = []
        for end in ends:
            exact(end, ("part","offset_mm"))
            ref = end["part"]
            require(type(ref) is str and ref in parts and "ends" not in parts[ref]["geometry"]
                    and any(key in pair and ref in pair for pair in pairs),
                    "Anchor each end to a positioned part with a declared joint")
            anchors.append(solids.anchor(shapes[ref],point(end["offset_mm"])))
        length = dist(*anchors)
        require(length > 0 and ends[0]["part"] != ends[1]["part"], "Collapsed or repeated anchors")
        shapes[key] = dict(anchors_mm=anchors, axis_length_mm=length, section_mm=spec["section_mm"])
        if "up" in spec:
            shapes[key]["up"] = spec["up"]
            solids.solid(shapes[key])
    return dict(shapes=shapes, topology=network, screen=screen(shapes))


def panel_members(row):
    require(row["panel_draft"], "Only a screened all-web proposal can become a panel draft")
    return sorted((dict(id=p["id"], origin_mm=p["origin_mm"], size_mm=p["size_mm"],
                        normal="z" if p["role"]=="deck" else row["spec"]["span_axis"])
                   for p in row["members"]),key=lambda p:p["id"])


def verify_panels(ir, members):
    require(len(ir["parts"])==len(members), "Realized panel count differs from concept")
    for member in members:
        key = member["id"]
        actual = geometry({"panel_id":key},ir)
        require(ir["parts"][key]["normal"]==member["normal"]
                and all(actual[k]==member[k] for k in ("origin_mm","size_mm")),
                "Realized panels differ from concept")
