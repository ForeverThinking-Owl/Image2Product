"""Validate bounded panel and profile inputs before starting an isolated CAD process."""
import math
import re

from engineering.contracts import exact, finite, require

AXES = ("x","y","z")


def identifier(value):
    require(isinstance(value,str) and re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.:-]{0,119}",value), "Invalid ID")
    return value


def vector(row, low=-1000000):
    exact(row, AXES)
    for v in row.values():
        finite(v, "coordinate", low, 1000000)


def length(v):
    return finite(v, "dimension", 1e-6, 100000)


def projection(spec):
    exact(spec, ("width", "height", "marginLeft", "marginTop", "strokeColor"))
    for axis, margin in (("width", "marginLeft"), ("height", "marginTop")):
        size, pad = spec[axis], spec[margin]
        require(type(size) is int and 64 <= size <= 4096 and type(pad) is int and 0 <= pad < size/2,
                "Invalid projection size")
    rgb = spec["strokeColor"]
    require(isinstance(rgb, list) and len(rgb)==3 and all(type(c) is int and 0<=c<=255 for c in rgb),
            "Invalid stroke color")


def validate(data):
    exact(data, ("members","contacts","features","projection","rotation_deg"))
    projection(data["projection"])
    coords(data["rotation_deg"],2,-360,360)
    for field,limit in (("members",96),("contacts",120),("features",256)):
        require(isinstance(data[field],list) and len(data[field])<=limit, "Invalid CAD inventory")
    require(data["members"], "Empty CAD request")
    ids, owners = set(),set()
    members = []
    for part in data["members"]:
        require(isinstance(part,dict) and part.get("primitive") in ("cut_box","box","turned"), "Solid type")
        fitting = part["primitive"]=="turned"
        extra = ("axis","sign","start_mm","diameter_mm","head_mm") if fitting else ()
        exact(part, ("id","instance","primitive","origin_mm","size_mm","color","explode_mm",*extra))
        key = identifier(part["id"])
        require(key not in ids, "Duplicate solid")
        ids.add(key)
        owners.add(identifier(part["instance"]))
        vector(part["origin_mm"])
        vector(part["size_mm"],1e-6)
        require(isinstance(part["color"],str) and re.fullmatch("#[0-9a-fA-F]{6}",part["color"]), "Invalid tint")
        explode = part["explode_mm"]
        require(isinstance(explode,list) and len(explode)==3, "Invalid offset")
        for v in explode:
            finite(v,"offset",-1000000,1000000)
        if fitting:
            require(part["axis"] in AXES and finite(part["sign"]) in (-1,1), "Invalid direction")
            vector(part["start_mm"])
            length(part["diameter_mm"])
            if part["head_mm"] is not None:
                length(part["head_mm"])
        members.append(dict(part,profile={"type":"box"}))
    for pair in data["contacts"]:
        exact(pair,("from","to","normal_axis","coordinate_mm","area_mm2","optional"))
        require(pair["from"] in owners and pair["to"] in owners and pair["from"]!=pair["to"]
                and pair["normal_axis"] in AXES and type(pair["optional"]) is bool, "Invalid contact")
        finite(pair["coordinate_mm"],"plane",-1000000,1000000)
        finite(pair["area_mm2"],"area",0,1e12)
    for cut in data["features"]:
        exact(cut,("part_id","hole_id","kind","entry_mm","direction","depth_mm","diameter_mm",
                   "head_mm","size_mm","radius_mm"))
        require(cut["part_id"] in owners and cut["kind"] in ("BORE","COUNTERSINK","SLOT"), "Invalid subtraction")
        identifier(cut["hole_id"])
        vector(cut["entry_mm"])
        vector(cut["direction"])
        require(sorted(map(abs,cut["direction"].values()))==[0,0,1], "Expected axial cut")
        if cut["kind"]=="SLOT":
            vector(cut["size_mm"],1e-6)
            length(cut["radius_mm"])
            require(cut["head_mm"] is None and cut["diameter_mm"] is None, "Slot dimensions")
            if cut["depth_mm"] is not None:
                length(cut["depth_mm"])
        else:
            length(cut["depth_mm"])
            length(cut["diameter_mm"])
            require(cut["size_mm"] is None and cut["radius_mm"] is None, "Bore dimensions")
            if cut["head_mm"] is not None:
                length(cut["head_mm"])
    return dict(data, members=members)


def coords(values,n=3,low=-1000000,high=1000000):
    require(isinstance(values,list) and len(values)==n, "Invalid coordinates")
    for x in values:
        finite(x,"coordinate",low,high)


def part_profile(part):
    required = {"id","axes","origin_mm","size_mm","profile"}
    require(isinstance(part,dict) and required<=part.keys()<=required|{"color","machining","recess"},
            "Invalid solid fields")
    coords(part["origin_mm"])
    coords(part["size_mm"],3,1e-6,500000)
    axes = part["axes"]
    require(isinstance(axes,list) and len(axes)==3,"Invalid frame")
    for axis in axes:
        coords(axis)
        require(abs(math.hypot(*axis)-1)<1e-7,"Unit direction required")
    x,y,z = axes
    require(all(abs(x[(i+1)%3]*y[(i+2)%3]-x[(i+2)%3]*y[(i+1)%3]-z[i])<1e-7 for i in range(3)),
            "Right-handed frame required")
    if "color" in part:
        require(re.fullmatch("#[0-9a-fA-F]{6}",part["color"]),"Invalid color")
    p = part["profile"]
    kind = p["type"]
    if kind=="shell":
        exact(p,("type","outer_radius_mm","wall_mm","sweep_deg","center_mm"))
        coords(p["center_mm"],2)
        require(length(p["wall_mm"])<length(p["outer_radius_mm"]),"Invalid arc")
        finite(p["sweep_deg"],"sweep",5,180)
    elif kind in ("bezier","polygon"):
        curve = kind=="bezier"
        key = "path" if curve else "points_mm"
        exact(p,("type",key))
        rows = p[key]
        require(isinstance(rows,list) and 3<=len(rows)<=128,"Invalid outline")
        if curve:
            require(7<=len(rows)<=49 and len(rows)%3==1 and rows[0]==rows[-1],"Invalid cubic path")
        for i,row in enumerate(rows):
            try:
                coords(row,2,0,1 if curve else 500000)
            except ValueError as exc:
                raise ValueError(f"{part['id']} local XY {key}[{i}] {str(row)[:70]} {exc}") from exc
        if not curve:
            area2 = sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(rows,rows[1:]+rows[:1]))
            sense = "CCW" if area2>0 else "CW" if area2<0 else "degenerate"
            for i,a in enumerate(rows):
                j = (i+1)%len(rows)
                require(a!=rows[j],f"{part['id']} duplicate XY points {i},{j} {a} {sense}")
            require(area2!=0,f"{part['id']} zero signed area, check crossing and winding from {rows[0]}")
    else:
        exact(p,("type",))
        require(kind in ("box","cylinder"),"Invalid profile")
    cuts = part.get("machining",[])
    require(isinstance(cuts,list) and len(cuts)<=16,"Too many cuts")
    for cut in cuts:
        hole = cut["kind"]=="hole"
        exact(cut,("kind","face","depth_mm","center_mm","diameter_mm" if hole else "size_mm"))
        require(cut["kind"] in ("hole","mortise","slot","tenon") and cut["face"] in ("z_min","z_max"),
                "Invalid machining")
        length(cut["depth_mm"])
        coords(cut["center_mm"],2)
        if hole:
            length(cut["diameter_mm"])
        else:
            coords(cut["size_mm"],2,1e-6,100000)
    if "recess" in part:
        exact(part["recess"],("base_mm","wall_mm"))
        require(len(cuts)==1 and cuts[0]["kind"] in ("hole","mortise"),"Invalid recess")
        for x in part["recess"].values():
            length(x)


def validate_profiles(data):
    exact(data,("parts","connections","motions","views","projection","detail_projection","section_y_mm","default_rgb"))
    projection(data["projection"])
    projection(data["detail_projection"])
    coords(data["default_rgb"],3,0,1)
    views = data["views"]
    require(isinstance(views, dict) and 1 <= len(views) <= 6, "Invalid view count")
    for name, angles in views.items():
        identifier(name)
        coords(angles,2,-360,360)
    parts,links,moves = data["parts"],data["connections"],data["motions"]
    require(isinstance(parts,dict) and 1<=len(parts)<=64
            and isinstance(links,dict) and len(links)<=128
            and isinstance(moves,list) and len(moves)<=16,"Invalid geometry inventory")
    sections = data["section_y_mm"]
    require(isinstance(sections,dict) and sections.keys()==parts.keys(), "Invalid section inventory")
    for key,part in parts.items():
        require(identifier(key)==part["id"],"Invalid part key")
        part_profile(part)
        finite(sections[key],"section",0,part["size_mm"][1])
    for key,row in links.items():
        exact(row,("id","parts","fit") if "fit" in row else ("id","parts"))
        pair = row["parts"]
        require(identifier(key)==row["id"] and isinstance(pair,list) and len(set(pair))==len(pair)==2
                and set(pair)<=parts.keys(),"Invalid connection")
        if "fit" in row:
            fit = row["fit"]
            exact(fit,("points_mm","tolerance_mm")+(("frames","angle_deg") if "frames" in fit else ()))
            if "frames" in fit:
                frames = fit["frames"]
                require(type(frames) is list and len(frames)==2,"Supply two mating frames")
                finite(fit["angle_deg"],"angular tolerance",0,89)
                for frame in frames:
                    exact(frame,("normal","tangent"))
                    for direction in frame.values():
                        coords(direction)
                        require(abs(math.hypot(*direction)-1)<1e-8,"Supply unit directions")
                    require(abs(sum(a*b for a,b in zip(frame["normal"],frame["tangent"])))<1e-8,
                            "Tangent must be perpendicular to normal")
            finite(fit["tolerance_mm"],"tolerance",0,100)
            require(isinstance(fit["points_mm"],list) and len(fit["points_mm"])==2,"Invalid fit")
            for point in fit["points_mm"]:
                coords(point)
    cost = 0
    for move in moves:
        identifier(move["id"])
        group,n = move["parts"],move["steps"]
        require(isinstance(group,list) and 1<=len(group)<=32 and len(set(group))==len(group)
                and set(group)<parts.keys() and type(n) is int and 2<=n<=36,"Invalid motion")
        cost += n*len(group)*(len(parts)-len(group))
        if "delta_mm" in move:
            exact(move,("id","parts","steps","delta_mm"))
            coords(move["delta_mm"])
        else:
            exact(move,("id","parts","steps","axis","pivot_mm","angle_deg"))
            coords(move["axis"])
            coords(move["pivot_mm"])
            finite(move["angle_deg"],"angle",-360,360)
    require(cost<=100000,"Motion sample budget exceeded")
    return data
