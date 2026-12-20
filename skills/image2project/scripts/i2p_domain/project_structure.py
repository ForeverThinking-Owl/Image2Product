"""Build a panel graph from explicit stock or from span, support, division and overlay features."""
from . import components, panel_axes
from calculations import CONTACT, OPENING, compare
from panel_contract import fields as _fields, identifier, require, vector

XYZ = "xyz"
COLORS = {"Warm white":"#f5f0e5", "White":"#ffffff", "Black":"#292724", "Grey":"#969895",
          "Light wood":"#d8bb90", "Natural wood":"#cda16d", "Dark wood":"#795643"}


def color(label):
    return next((c for k,c in COLORS.items() if k.lower() in label.lower()), "#b4b0a8")


def custom(items):
    require(isinstance(items, list) and 1 <= len(items) <= 16, "Supply 1 to 16 explicit panels")
    result = {}
    for p in items:
        _fields(p, ("id","origin_mm","size_mm","normal"), (), "panel definition")
        key = identifier(p["id"])
        axis = p["normal"]
        require(key not in result and axis in ("x","y","z"), "Invalid or repeated panel")
        size = vector(p["size_mm"], 3, "panel spans", 0.1, 10000)
        origin = vector(p["origin_mm"], 3, "placement", -10000, 10000)
        result[key] = panel(key, origin, size, axis, "explicit")
    return {k:result[k] for k in sorted(result)}


def panel(key, origin, size, axis, role):
    axes = {"x":"zyx","y":"zxy","z":"xyz"}[axis]
    return dict(id=key, origin_mm=dict(zip(XYZ, origin)), size_mm=dict(zip(XYZ, size)), axes=axes,
                finished_mm=[size[XYZ.index(k)] for k in axes], role=role, normal=axis)


def compose(v, calculations):
    """Apply absolute overrides before stock, contacts, machining and drawing derivation."""
    parts,clear = base_layout(v, calculations)
    overrides = v.get("part_sizes",{})
    if not overrides:
        return parts,clear
    require(set(overrides)<=parts.keys(),"Reset the local sizes of removed parts first.")
    for key,row in overrides.items():
        p = parts[key]
        allowed = set()
        for field,value in row.items():
            a = panel_axes.axis(p,field)
            require(a not in allowed,"Conflicting dimensions for "+key)
            allowed.add(a)
            if p["role"]!="explicit":
                require(p["role"] in ("divider","lower_span","upper_span") and
                        (field=="depth_mm" or field=="thickness_mm" and p["role"]!="upper_span"),
                        "This local edit would require new support or envelope constraints.")
                if field=="depth_mm":
                    require(value<=p["size_mm"]["y"],"Part exceeds the available depth.")
            p["size_mm"][a] = value
            p["finished_mm"][p["axes"].index(a)] = value
    if clear is not None:
        gaps = openings(parts,v["height_mm"])
        require(min(gaps)>0,"Part thickness consumes the adjacent opening.")
        if max(gaps)-min(gaps)>1e-6:
            clear = None
    return parts,clear


def openings(parts,height):
    # Parallel bays share a level. Use its tallest section for the common clear opening.
    levels = {}
    for p in parts.values():
        if p["role"] in ("divider","lower_span","upper_span"):
            z = p["origin_mm"]["z"]
            levels[z] = max(levels.get(z,0),p["size_mm"]["z"])
    spans = sorted(levels.items())
    if not any(p["role"]=="lower_span" for p in parts.values()):
        spans.insert(0,(0,0))
    if not any(p["role"]=="upper_span" for p in parts.values()):
        spans.append((height,0))
    return [b-a-t for (a,t),(b,_) in zip(spans,spans[1:])]


def base_layout(v, calculations):
    if "members" in v:
        parts = custom(v["members"])
        return parts, None
    w,h,d = (v[k+"_mm"] for k in ("width","height","depth"))
    t,b,n = (v[k] for k in ("thickness_mm","back_mm","dividers"))
    front = t if v.get("front","NONE")!="NONE" else 0
    require(not front or v["sides"]==2,"Front overlay needs two lateral supports")
    depth = d-b-front
    left = t if v["sides"] else 0
    span = w-v["sides"]*t
    require(depth > 0 and span > 0, "Available span or depth consumed by stock")
    supports = v.get("interior_supports",0)
    if supports:
        require(v["sides"]==2 and n and v["top"] and v["bottom"] and span>supports*t,
                "Interior supports require paired sides, top, bottom and positive shelf spans")
        require(4+supports+n*(supports+1)+bool(b)+bool(front)<=16,"Too many panels for a divided layout")
    parts = {}
    def add(key, origin, size, axis, role):
        origin[1] += front
        parts[key] = panel(key, origin, size, axis, role)
    if v["sides"]:
        add("S01",[0,0,0],[t,depth,h],"x","support")
    if v["sides"] == 2:
        add("S02",[w-t,0,0],[t,depth,h],"x","support")
    if v["top"]:
        add("H01",[left,0,h-t],[span,depth,t],"z","upper_span")
    if v["bottom"]:
        add("H02",[left,0,0],[span,depth,t],"z","lower_span")
    if not v["sides"]:
        require(v["top"] and not n and not v["bottom"] and h == t, "A flat sheet needs height equal to thickness")
    clear = None
    if v["sides"]:
        free = h-(int(v["bottom"])+int(v["top"]))*t
        require(free > 0, "Insufficient height for horizontal spans")
        inputs = dict(span_mm=free, thickness_mm=t, divider_count=n)
        require(free > n*t, "dividers consume available span")
        opening, = calculations.run([("layout", OPENING, inputs)])
        clear = opening["value_mm"]
        # An infeasible or inconsistent answer cannot become a placement datum.
        compare((n+1)*clear+n*t, free, OPENING, "occupied_height_mm")
        bay = (span-supports*t)/(supports+1)
        for i in range(supports):
            add("V%02d"%(i+1),[left+bay+i*(bay+t),0,t],[t,depth,free],"x","interior_support")
        for i in range(n):
            z = int(v["bottom"])*t+(i+1)*clear+i*t
            for j in range(supports+1):
                level = "H%02d"%(i+3)
                key = level if not j else level+"_"+str(j+1)
                add(key,[left+j*(bay+t),0,z],[bay,depth,t],"z","divider")
                if supports:
                    parts[key].update(level=level,bay=j+1)
    if b:
        add("B01",[0,depth,0],[w,b,h],"y","overlay")
    if front:
        parts["A01"] = panel("A01",[0,0,0],[w,t,h],"y","moving_overlay")
    return parts, clear


def layout(parts, v, calculations):
    """Use a deterministic face spanning tree only for placement. All contacts remain undecided."""
    from .workshop import interfaces
    mounts = interfaces(parts,v)
    # Canonical pair order is also the order used to assign interfaces and fittings.
    require(1 <= len(parts) <= 16, "Assembly review supports 1 to 16 parts")
    aliases = {f"p{i}": key for i,key in enumerate(sorted(parts))}
    boxes = [dict(id=alias, origin_mm=parts[key]["origin_mm"], size_mm=parts[key]["size_mm"])
             for alias,key in aliases.items()]
    result, = calculations.run([("assembly",CONTACT,dict(parts=boxes))])
    contacts = [{**row, "from":aliases[row["from"]], "to":aliases[row["to"]],
                 "area_mm2":float(row["area_mm2"]),
                 "face_bounds":[dict(axis=b["axis"],min_mm=float(b["min_mm"]),max_mm=float(b["max_mm"]))
                                for b in row["face_bounds"]]} for row in result["contacts"]]
    root = min(parts, key=lambda k:(tuple(parts[k]["origin_mm"].values()), k))
    offset = parts[root]["origin_mm"]
    instances = []
    done = set()
    while len(done) < len(parts):
        if not done:
            key, ref = root, "origin"
            align, shift = ["min"]*3, [0]*3
        else:
            options = []
            for c in contacts:
                a,b = c["from"], c["to"]
                if (a in done) != (b in done):
                    options.append((b if a in done else a, a if a in done else b, c["normal_axis"]))
            for a,b in mounts:
                if (a in done) != (b in done):
                    options.append((b if a in done else a, a if a in done else b, "mount"))
            require(options, "Unconnected panels need an explicit mounting interface")
            key,ref,axis = min(options)
            pos,anchor = parts[key]["origin_mm"],parts[ref]["origin_mm"]
            align = ["min" if k != axis else "after" if pos[k]>anchor[k] else "before" for k in XYZ]
            shift = [pos[k]-anchor[k] if k != axis else 0 for k in XYZ]
            if axis=="mount":
                right = pos["x"]>anchor["x"]
                align[0] = "gap_after" if right else "gap_before"
                shift[0] += -parts[ref]["size_mm"]["x"] if right else parts[key]["size_mm"]["x"]
        instances.append(dict(id=key,component=key,relative_to=ref,align=align,offset_mm=shift))
        done.add(key)
    recipe = dict(base_materials={},materials={},components={},instances=instances)
    for k,p in parts.items():
        outside = p["role"] in ("support","overlay","upper_span","explicit","moving_overlay")
        finish = v.get("outside" if outside else "inside","Unselected")
        mat = p["material"]
        recipe["materials"][k] = dict(kind="RIGID",color=color(finish),density_kg_m3=mat.get("density_kg_m3"),
                                      specification=mat["label"],source=mat["locator"])
        recipe["components"][k] = dict(profile={"type":"box"},core_material=k,build="z_max",layers=[],
                                       core_mm=[p["size_mm"][a] for a in XYZ])
    model = components.assemble([],recipe,calculations)
    def pairs(rows):
        return sorted(sorted([r["from"],r["to"]])+[r["normal_axis"]] for r in rows)
    compare(pairs(model["contacts"]),pairs(contacts),CONTACT,"placement_contacts")
    for row in model["instances"]:
        proposed = parts[row["id"]]
        require(all(abs(proposed["origin_mm"][a]-offset[a]-row["origin_mm"][a]) < 1e-6 for a in XYZ),
                "Placement mismatch during geometry replay")
    return recipe, model["envelope_mm"], offset, contacts
