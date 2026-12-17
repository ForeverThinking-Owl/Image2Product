"""Compile host-traced fronts into a proposed, independently editable sliding assembly."""
from math import ceil, floor

from candidate_geometry import smooth_band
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


def extrusion(y, thickness, **profile):
    return dict(plane="xz",origin_mm=[0,y,0],thickness_mm=thickness,**profile)


def block(x,y,z,width,depth,height,**options):
    return dict(plane="xy",origin_mm=[x,y,z],thickness_mm=height,
                outline_mm=[[0,0],[width,0],[width,depth],[0,depth]],**options)


def compile_storage(options, features, requested=None):
    require(type(options) is dict and {"depth_mm","scale_basis"}<=options.keys()<=
            {"depth_mm","scale_basis","wall_mm","front_mm","gap_mm","color","rear_profiles",
             "foot_height_mm","cap","pull_color","front_modes"}, "Specify sliding storage dimensions and scale basis")
    depth = finite(options["depth_mm"],"internal depth",120,2000)
    wall = finite(options.get("wall_mm",12),"box wall",4,40)
    front = finite(options.get("front_mm",18),"front thickness",6,50)
    gap = finite(options.get("gap_mm",4),"seam gap",1,20)
    color = options.get("color","#794831")
    pull = options.get("pull_color","#D6AA58")
    rail = 10
    # Allow the entire mouth to pass the knobs above while retaining guide engagement.
    projection = 25
    travel = floor(depth*0.74)
    length = travel-front-projection-gap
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
    back = front+depth
    left,right = [s[:2] for s in seams],[s[2:] for s in seams]
    add("Spine",refs("body","curved_profile","finish"),extrusion(back,front,outline_mm=left+right[::-1]),
        "Contoured load back for the guide brackets")
    for name,edge,offset in [("Left",left,wall),("Right",right,-wall)]:
        inner = [[x+offset,z] for x,z in edge]
        for j in (0,-1):
            x,z,u,v = seams[j]
            inner[j][1] += offset*(v-z)/(u-x)
        outline = edge+inner[::-1]
        add(name,[],extrusion(front+gap,depth-gap,outline_mm=outline),"Side cheek","Spine","Bond and screw to back")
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
        face = add(f"Front{index}",[zone["id"]],extrusion(0,front,band=dict(feature=zone["id"],index=index,gap_mm=gap)),
                   "Traced moving face" if sliding else "Fixed decorative face",box,
                   "Screw through box front from inside" if sliding else "Dowel face to fixed cleat")
        group = [slide,box,face] if sliding else []
        for j in range(count):
            ratio = (j+1)/(count+1)
            def center(k):
                return sum(row[k]*(1-ratio)+row[k+2]*ratio for row in seams[index-1:index+1])/2
            knob = dict(plane="xz",origin_mm=[center(0),-projection,center(1)],diameter_mm=20,thickness_mm=projection)
            group.append(add(f"Pull{index}_{j+1}",[handles.pop(0)],knob,"Pull",face,"Threaded insert with stud",
                             "Turned hardwood","Turn, finish and install stud",pull))
        if sliding:
            motions.append(dict(id=f"Open{index}",parts=group,delta_mm=[0,-travel,0],steps=8))
    if "foot_height_mm" in options:
        feet = [f["id"] for f in features if f["kind"]=="foot" for _ in range(f.get("count",1))]
        require(1<=len(feet)<=8,"Give the observed foot count")
        x,z,u,v = seams[0]
        base = min(z,v)-finite(options["foot_height_mm"],"foot height",10,1000)
        paired = len(feet)>=4 and len(feet)%2==0
        count = len(feet)//2 if paired else len(feet)
        drop = min(wall,(min(z,v)-base)/3) if paired else 0
        if paired:
            # One sill joins both rows to the rear, below the opening and guide.
            sill = [[x,z],[u,v],[u,v-drop],[x,z-drop]]
            add("Sill",[],extrusion(front+gap,depth+front-gap,outline_mm=sill),
                "Base rail for paired supports","Spine","Dowel and bond to lower edge")
        for j,ref in enumerate(feet):
            # Keep the outer contact positions when distributing supports in two rows.
            r = (j%count*(len(feet)-1)/(count-1)+0.5)/len(feet) if paired else (j+0.5)/count
            half = min(0.1,0.32/len(feet))
            a,b = r-half,r+half
            end = x+(u-x)*(r+0.6*(r-0.5))
            spread = (u-x)*half
            poly = [[x+(u-x)*t,z+(v-z)*t-drop] for t in (a,b)]+[[end+spread,base],[end-spread,base]]
            run = depth+front-gap
            thick = min(2*spread,run/4) if paired else run
            y = back+front-thick if j>=count else front+gap
            add(f"Foot{j+1}",[ref],extrusion(y,thick,outline_mm=poly),
                "Splayed support","Sill" if paired else "Spine","Dowel and bond to bottom edge")
    if "cap" in options:
        c = exact(options["cap"],["feature","rise_mm"])
        rise = finite(c["rise_mm"],"cap rise",1,1000)
        x,z,u,v = seams[-1]
        # Two arch faces joined by seating lands on the traced sloping seam.
        peak = max(z,v)+front+rise
        mid = (x+u)/2
        t = min(0.12,wall/(u-x))
        a,b = x+t*(u-x),z+t*(v-z)
        e,f = u-t*(u-x),v-t*(v-z)
        curve = [[x,z]]
        def line(px,pz):
            ox,oz = curve[-1]
            curve.extend([[(2*ox+px)/3,(2*oz+pz)/3],[(ox+2*px)/3,(oz+2*pz)/3],[px,pz]])
        line(a,b)
        inner = peak-front
        curve.extend([[a,(b+inner)/2],[(mid+a)/2,inner],[mid,inner],
                      [(mid+e)/2,inner],[e,(f+inner)/2],[e,f]])
        line(u,v)
        line(u,v+front)
        curve.extend([[u,(peak+v+front)/2],[(mid+u)/2,peak],[mid,peak],
                      [(mid+x)/2,peak],[x,(peak+z+front)/2],[x,z+front]])
        line(x,z)
        add("Crown",[c["feature"]],extrusion(-gap,back+front+gap,bezier_mm=curve),
            "Arched overhanging top","Spine","Bond seating lands and verify side attachment",
            material="Laminated timber",process="Form arch and machine seating lands")
        parts[-1]["role"] = "cover"
        # Close both ends of the curved shell, leaving the moving face below its seat.
        infill = curve[3:10]+[[(2*e+a)/3,(2*f+b)/3],[(e+2*a)/3,(f+2*b)/3],[a,b]]
        for key,y in (("Fascia",0),("RearClosure",back)):
            add(key,[],extrusion(y,front,bezier_mm=infill),"Arch end closure",
                "Crown","Fit to the inner arch and bond along the curve")
    profiles = options.get("rear_profiles",[])
    require(type(profiles) is list and len(profiles)<=12,"Use up to twelve rear-mounted profiles")
    for j,p in enumerate(profiles,1):
        require(type(p) is dict and {"feature","outline_mm"}<=p.keys()<={"feature","outline_mm","tray"},
                "Specify a feature and a rear profile")
        points = p["outline_mm"]
        require(type(points) is list and 3<=len(points)<=128,"Trace the rear mount contour")
        for vertex in points:
            vector(vertex,2,"mount vertex",-100000,100000)
        mount = add(f"Mount{j}",[p["feature"]],extrusion(back+front,front,outline_mm=points),
                    "Rear profile extension","Spine","Through bolts and spreader plate")
        if "tray" in p:
            tray = p["tray"]
            require(type(tray) is dict and {"feature","x_mm","diameter_mm"}<=tray.keys()<=
                    {"feature","x_mm","diameter_mm","y_mm"},"Give tray feature, x_mm, diameter_mm and optional y_mm")
            d = finite(tray["diameter_mm"],"tray diameter",2*wall+10,1500)
            cx = finite(tray["x_mm"],"tray center",-100000,100000)
            seats = [z for (x,z),(u,v) in zip(points,points[1:]+points[:1])
                     if z==v and min(x,u)<=cx<=max(x,u) and abs(u-x)>=wall]
            require(seats,"Give the supporting profile a horizontal seat under tray x_mm at least one wall wide")
            seat = max(seats)
            cy = finite(tray.get("y_mm",back+1.5*front),"tray center",-100000,100000)
            shape = dict(plane="xy",origin_mm=[cx,cy,seat],diameter_mm=d,
                         thickness_mm=2*wall,recess=dict(wall_mm=wall,base_mm=wall))
            add(f"Tray{j}",[tray["feature"]],shape,"Rimmed platform",mount,
                "Dowel and bond to flat seat","Hardwood","Turn rim and recess")
    route = dict(id="Slide",strategy="Independent guided boxes behind the traced facade",
                 tradeoff="Guide engagement limits depth. Verify bracket loads, anti-tip anchorage and supplier travel.",
                 parts=parts,joints=joints,motions=motions)
    bank = dict(feature=zone["id"],front_modes=modes,depth_mm=depth,front_mm=front,
                wall_mm=wall,gap_mm=gap,color=color)
    return dict(scale_basis=options["scale_basis"],selected="Slide",routes=[route],bank=bank,
                reason="Preserve the traced seams while exposing the entire opening of each proposed box")


def change_functions(spec, edit, target):
    """Regenerate only the mechanisms behind changed bands. Keep all authored faces."""
    exact(edit,("route","front_modes","reason"))
    require("bank" in spec and edit["route"]==spec["selected"] and isinstance(edit["reason"],str)
            and 0<len(edit["reason"].strip())<=480,"Explain the change to the selected sliding bank")
    bank = spec["bank"]
    original = spec["routes"][0]
    opts = {k:v for k,v in bank.items() if k!="feature"}
    opts.update(front_modes=edit["front_modes"],scale_basis=spec["scale_basis"])
    rebuilt = compile_storage(opts,target["features"],target["acceptance"].get("front_use"))
    updated = rebuilt["routes"][0]
    changed = [i for i,(a,b) in enumerate(zip(bank["front_modes"],opts["front_modes"],strict=True),1) if a!=b]
    require(changed,"No front function changed")
    devices = {prefix+str(i) for i in changed for prefix in ("Bin","Track","Slide","Cleat")}
    faces = {"Front"+str(i) for i in changed}
    old_parts = {p["id"]:p for p in original["parts"]}
    for p in updated["parts"]:
        if p["id"] in faces:
            old_parts[p["id"]]["function"] = p["function"]
    # Keep the original assembly order with the replacement mechanisms before their faces.
    extra = set(old_parts)-devices-{p["id"] for p in updated["parts"]}
    original["parts"] = [old_parts.get(p["id"],p) for p in updated["parts"]]+[
        p for p in original["parts"] if p["id"] in extra]
    original["joints"] = [j for j in original["joints"] if not devices.intersection(j["parts"])]+[
        j for j in updated["joints"] if devices.intersection(j["parts"])]
    original["motions"] = [m for m in original["motions"] if not faces.intersection(m["parts"])]+[
        m for m in updated["motions"] if faces.intersection(m["parts"])]
    spec.update(bank=rebuilt["bank"],reason=edit["reason"])
    return spec
