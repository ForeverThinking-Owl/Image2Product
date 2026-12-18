"""Compile host-traced fronts into a proposed, independently editable sliding assembly."""
from math import ceil, floor

from candidate_geometry import smooth_band
from storage_exterior import extrusion, shell, accessories, apply_exterior
from panel_contract import exact, finite, require, vector


def section_at(vertices, z):
    xs = []
    for (a,b),(c,d) in zip(vertices,vertices[1:]+vertices[:1]):
        if min(b,d)<=z<max(b,d):
            xs.append(a+(c-a)*(z-b)/(d-b))
    return (min(xs),max(xs)) if len(xs)==2 else (0,0)


def fit_box(zone, index, margin, rail):
    """Search both the curved face and straight-sided carcass for a common sliding aperture.

    This is sizing only. Solid interference and opening checks still run after promotion.
    """
    seams = zone["seams_mm"]
    a,b = seams[index-1:index+1]
    quad = [a[:2],a[2:],b[2:],b[:2]]
    profiles = [quad]
    if zone.get("smooth_edges"):
        curve = smooth_band(quad,seams,index)
        samples = []
        for j in range(0,len(curve)-1,3):
            for n in range(16):
                t = n/16
                weights = [(1-t)**3,3*t*(1-t)**2,3*t*t*(1-t),t**3]
                samples.append([sum(w*v for w,v in zip(weights,axis)) for axis in zip(*curve[j:j+4])])
        profiles.append(samples)
    low,high = min(a[1],a[3]),max(b[1],b[3])
    rows = []
    for n in range(1,65):
        z = low+(high-low)*n/65
        limits = [section_at(poly,z) for poly in profiles]
        rows.append((z,ceil(max(x for x,_ in limits)+margin),floor(min(y for _,y in limits)-margin)))
    best = None
    for j,(base,left,right) in enumerate(rows):
        for top,x,y in rows[j+1:]:
            left,right = max(x,left),min(y,right)
            w = right-left
            if w<=2*margin:
                break
            bottom = ceil(base+margin)
            height = floor(top-margin)-bottom-2*rail
            if height>2*margin:
                best = max(best or (), (w*height,left,bottom,w,height))
    require(best, f"Front {index} has no usable sliding rectangle. Revise the trace, scale or wall thickness")
    return best[1:]


def block(x,y,z,width,depth,height,**options):
    return dict(plane="xy",origin_mm=[x,y,z],thickness_mm=height,
                outline_mm=[[0,0],[width,0],[width,depth],[0,depth]],**options)


def guide_limits(depth,front,gap):
    # Allow the entire mouth to pass the knobs above while retaining guide engagement.
    projection = 25
    travel = floor(depth*0.74)
    return projection, travel, travel-front-projection-gap


def compile_storage(options, features, requested=None, *, mechanisms_only=False):
    require(type(options) is dict and {"depth_mm","scale_basis"}<=options.keys()<=
            {"depth_mm","scale_basis","wall_mm","front_mm","gap_mm","color","rear_profiles",
             "foot_height_mm","cap","pull_color","front_modes","exterior","pull_centers_mm","box_depth_mm","smooth_shell"}, "Specify sliding storage dimensions and scale basis")
    depth = finite(options["depth_mm"],"internal depth",120,2000)
    wall = finite(options.get("wall_mm",12),"box wall",4,40)
    front = finite(options.get("front_mm",18),"front thickness",6,50)
    gap = finite(options.get("gap_mm",4),"seam gap",1,20)
    color = options.get("color","#794831")
    pull = options.get("pull_color","#D6AA58")
    rail = 10
    projection,travel,capacity = guide_limits(depth,front,gap)
    length = finite(options["box_depth_mm"],f"outer box depth (range {2*wall+20:g} to {capacity:g} mm, travel {travel} mm)",2*wall+20,capacity) if "box_depth_mm" in options else capacity
    def refs(*kinds):
        return [f["id"] for f in features if f["kind"] in kinds]
    zones = [f for f in features if f["kind"]=="front_zone"]
    require(len(zones)==1 and "seams_mm" in zones[0],"Trace one front_zone with seams_mm")
    zone = zones[0]
    seams = zone["seams_mm"]
    counts = zone.get("handle_counts",[0]*zone["count"])
    handles = [f["id"] for f in features if f["kind"]=="handle" for _ in range(f.get("count",1))]
    require(len(handles)==sum(counts),"Record handle_counts per band")
    require(len(seams)<=17,"Use at most sixteen front zones")
    requirements = requested["modes"] if requested else ["PROPOSE"]*zone["count"]
    modes = options.get("front_modes",["SLIDE" if m=="PROPOSE" else m for m in requirements])
    require(type(modes) is list and len(modes)==zone["count"] and all(m in ("FIXED","SLIDE") for m in modes),
            "Give one SLIDE or FIXED design decision per visible zone")
    require(all(r in ("PROPOSE",m) for r,m in zip(requirements,modes,strict=True)),
            "Front function conflicts with a user requirement")
    require("SLIDE" not in modes or length>2*wall+20,"Increase depth for the cavity and guide overlap")
    parts,joints,motions = [],[],[]
    def add(key, links, shape, purpose, parent=None, method=None, material="Veneered plywood",
            process="CNC profile and finish edges", shade=color):
        parts.append(dict(id=key,features=links,geometry=shape,function=purpose,fixed=False,
                          material=material,process=process,color=shade))
        if parent:
            joints.append(dict(id="J_"+key,parts=[parent,key],method=method))
        return key
    smooth = options.get("smooth_shell",False)
    require(type(smooth) is bool and (not smooth or zone.get("smooth_edges")),
            "Use smooth_edges on the front zone before smooth_shell")
    shell(add,refs,seams,front,wall,depth,gap,smooth)
    centers = options.get("pull_centers_mm")
    if "pull_centers_mm" in options:
        require(type(centers) is list and len(centers)==len(counts) and all(
            type(row) is list and len(row)==n for row,n in zip(centers,counts)),
            "Provide one designed XZ center per handle in band order")
    for index,count in enumerate(counts,1):
        sliding = modes[index-1]=="SLIDE"
        if sliding:
            x,z,w,h = fit_box(zone,index,wall+gap,rail)
            shoe = dict(material="Steel",process="Fit matched guide hardware to supplier schedule",shade="#757779")
            def guide(level,run):
                return block(x+w/4,front,level,w/2,run,rail)
            fixed = add(f"Track{index}",[],guide(z,depth),"Rear mounted fixed track","Spine",
                        "Bolt rear bracket through load back",**shoe)
            slide = add(f"Slide{index}",[],guide(z+rail,depth-gap),"Moving guide with a retained tail",fixed,
                        "Captured linear bearing pair with end stop",**shoe)
            box = add(f"Bin{index}",[],block(x,front,z+2*rail,w,length,h,recess=dict(wall_mm=wall,base_mm=wall)),
                      "Open storage box",slide,"Fasten to moving carriage","Laminated timber","Rough and finish mill pocket")
            # Closed pose. Numeric alignment only, not a hardware manufacturing tolerance.
            for joint,width in zip(joints[-2:],(w/4,w/2)):
                joint["fit"] = dict(points_mm=[[w/4,length/2,rail],[width,length/2,0]],
                                    frames=[dict(normal=[0,0,n],tangent=[0,1,0]) for n in (1,-1)],
                                    tolerance_mm=0,angle_deg=0)
        else:
            x,z,w,h = fit_box(zone,index,wall+gap,0)
            box = add(f"Cleat{index}",[],block(x,front,z+h/2-wall/2,w,depth,wall),
                      "Fixed front support","Spine","Secure cleat through back")
        face = add(f"Front{index}",[zone["id"],*refs("body","curved_profile")],extrusion(0,front,band=dict(feature=zone["id"],index=index,gap_mm=gap)),
                   "Traced moving face" if sliding else "Fixed decorative face",box,
                   "Screw through box front from inside" if sliding else "Dowel face to fixed cleat")
        group = [slide,box,face] if sliding else []
        for j in range(count):
            ratio = (j+1)/(count+1)
            def center(k):
                return sum(row[k]*(1-ratio)+row[k+2]*ratio for row in seams[index-1:index+1])/2
            px,pz = (vector(centers[index-1][j],2,"handle center",-100000,100000)
                     if centers is not None else (center(0),center(1)))
            knob = dict(plane="xz",origin_mm=[px,-projection,pz],diameter_mm=20,thickness_mm=projection)
            group.append(add(f"Pull{index}_{j+1}",[handles.pop(0)],knob,"Pull",face,"Threaded insert with stud",
                             "Turned hardwood","Turn, finish and install stud",pull))
        if sliding:
            motions.append(dict(id=f"Open{index}",parts=group,delta_mm=[0,-travel,0],steps=8))
    accessories(add,parts,features,options,seams,front,wall,depth,gap)
    if "exterior" in options:
        apply_exterior(options["exterior"],parts,joints,features)
    elif not mechanisms_only:
        require(len(refs("curved_profile"))<=1,"Use exterior.bindings to distinguish multiple curved profiles")
    route = dict(id="Slide",strategy="Independent guided boxes behind the traced facade",
                 tradeoff="Guide engagement limits depth. Verify bracket loads, anti-tip anchorage and supplier travel.",
                 parts=parts,joints=joints,motions=motions)
    bank = dict(feature=zone["id"],front_modes=modes,depth_mm=depth,front_mm=front,
                wall_mm=wall,gap_mm=gap,color=color)
    if "box_depth_mm" in options:
        bank["box_depth_mm"] = length
    return dict(scale_basis=options["scale_basis"],selected="Slide",routes=[route],bank=bank,
                reason="Preserve the traced seams while exposing the entire opening of each proposed box")


def change_functions(spec, edit, target):
    """Regenerate only the mechanisms behind changed bands. Keep all authored faces."""
    exact(edit,("route","reason",*(k for k in ("front_modes","box_depth_mm") if k in edit)))
    require("bank" in spec and edit["route"]==spec["selected"] and isinstance(edit["reason"],str)
            and 0<len(edit["reason"].strip())<=480,"Explain the change to the selected sliding bank")
    bank = spec["bank"]
    original = spec["routes"][0]
    opts = {k:v for k,v in bank.items() if k!="feature"}
    opts.update(front_modes=edit.get("front_modes",bank["front_modes"]),scale_basis=spec["scale_basis"])
    resize = "box_depth_mm" in edit and edit["box_depth_mm"]!=bank.get("box_depth_mm")
    if resize:
        opts["box_depth_mm"] = edit["box_depth_mm"]
    rebuilt = compile_storage(opts,target["features"],target["acceptance"].get("front_use"),mechanisms_only=True)
    updated = rebuilt["routes"][0]
    changed = [i for i,(a,b) in enumerate(zip(bank["front_modes"],opts["front_modes"],strict=True),1) if a!=b or (resize and b=="SLIDE")]
    require(changed,"No front function changed")
    devices = {prefix+str(i) for i in changed for prefix in ("Bin","Track","Slide","Cleat")}
    faces = {"Front"+str(i) for i in changed}
    old_parts = {p["id"]:p for p in original["parts"]}
    if resize:
        # Only replace the depth of matching generated boxes. Never reset authored poses,
        # cuts, processes or motion paths as a side effect of an internal size change.
        defaults = {k:v for k,v in bank.items() if k!="feature"}
        reference = compile_storage(dict(defaults,scale_basis=spec["scale_basis"]),target["features"],mechanisms_only=True)
        prior = {p["id"]:p for p in reference["routes"][0]["parts"]}
        for part in updated["parts"]:
            key = part["id"]
            if key.startswith("Bin") and key in old_parts:
                require(old_parts[key]["geometry"]==prior[key]["geometry"],
                        "Resize custom boxes with explicit linked replacements")
                old_parts[key]["geometry"] = part["geometry"]
    for p in updated["parts"]:
        if p["id"] in faces:
            old_parts[p["id"]]["function"] = p["function"]
    require(not any(p["fixed"] for p in original["parts"] if p["id"] in devices|faces),
            "Keep fixed devices and fronts")
    require(not any(devices.intersection(j["parts"]) and not set(j["parts"])<=devices|faces|{"Spine"}
                    for j in original["joints"]), "Reconfigure custom mechanism interfaces explicitly")
    # Keep the original assembly order with the replacement mechanisms before their faces.
    extra = set(old_parts)-devices-{p["id"] for p in updated["parts"]}
    original["parts"] = [old_parts.get(p["id"],p) for p in updated["parts"]]+[
        p for p in original["parts"] if p["id"] in extra]
    original["joints"] = [j for j in original["joints"] if not devices.intersection(j["parts"])]+[
        j for j in updated["joints"] if devices.intersection(j["parts"])]
    switched = {"Front"+str(i) for i,(a,b) in enumerate(zip(bank["front_modes"],opts["front_modes"]),1) if a!=b}
    original["motions"] = [m for m in original["motions"] if not switched.intersection(m["parts"])]+[
        m for m in updated["motions"] if switched.intersection(m["parts"])]
    spec.update(bank=rebuilt["bank"],reason=edit["reason"])
    return spec
