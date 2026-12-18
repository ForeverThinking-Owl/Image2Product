"""Build the exterior independently of the moving mechanisms, in the same assembly frame."""
from design_target import design_count
from panel_contract import exact, finite, require, vector


def extrusion(y, thickness, **profile):
    return dict(plane="xz",origin_mm=[0,y,0],thickness_mm=thickness,**profile)


def curved_strip(left,right):
    """Use the same shape-preserving cubic tangents as the traced faces."""
    from candidate_geometry import smooth_band
    require(2<=len(left)<=8,"Continuous strips support up to seven bands. Split longer contours explicitly.")
    sides = [a+b for a,b in zip(left,right,strict=True)]
    path = [left[0]]
    for i in range(1,len(sides)):
        require(all(sides[i][k]>sides[i-1][k] for k in (1,3)),"Side contour folds across an end seam")
        band = smooth_band([left[i-1],right[i-1],right[i],left[i]],sides,i)
        path.extend(band[1:7] if i==1 else band[4:7])
    path.extend(band[7:10])
    for i in range(len(sides)-1,0,-1):
        path.extend(smooth_band([left[i-1],right[i-1],right[i],left[i]],sides,i)[10:])
    return path


def shell(add, refs, seams, front, wall, depth, gap, smooth):
    def strip(y,run,l,r):
        return (extrusion(y,run,bezier_mm=curved_strip(l,r)) if smooth
                else extrusion(y,run,outline_mm=l+r[::-1]))
    back = front+depth
    body = refs("body","curved_profile")
    left,right = [s[:2] for s in seams],[s[2:] for s in seams]
    add("Spine",refs("body","curved_profile","finish"),strip(back,front,left,right),
        "Contoured load back for the guide brackets")
    for name,edge,offset in [("Left",left,wall),("Right",right,-wall)]:
        inner = [[x+offset,z] for x,z in edge]
        for j in (0,-1):
            x,z,u,v = seams[j]
            inner[j][1] += offset*(v-z)/(u-x)
        l,r = (edge,inner) if offset>0 else (inner,edge)
        shape = strip(front+gap,depth-gap,l,r) if smooth else strip(front+gap,depth-gap,edge,inner)
        add(name,body,shape,"Side cheek","Spine","Bond and screw to back")


def accessories(add, parts, features, options, seams, front, wall, depth, gap):
    back = front+depth
    if "foot_height_mm" in options:
        feet = [f["id"] for f in features if f["kind"]=="foot" for _ in range(design_count(f) or 1)]
        require(1<=len(feet)<=8,"Specify a valid support count")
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


def apply_exterior(exterior,parts,joints,features):
    """Authored shapes retain generated interfaces. Additional parts use explicit joints."""
    from construction import rows
    require(type(exterior) is dict,"Expected exterior parts and joints")
    exact(exterior,{"shapes","parts","joints"}|({"bindings"} & exterior.keys()),"exterior")
    shapes = rows(exterior["shapes"],("id","geometry"),0,64)
    generated = {p["id"]:p for p in parts}
    for key,change in shapes.items():
        require(key in generated and not key.startswith(("Bin","Track","Slide","Cleat","Front")),
                "Override exterior solids only. Use traced bands for moving faces")
        require(type(change["geometry"]) is dict and not {"panel_id","band"}.intersection(change["geometry"]),
                "Provide a local solid for the exterior")
        generated[key]["geometry"] = change["geometry"]
    from copy import deepcopy
    extra = deepcopy(exterior["parts"])
    require(type(extra) is list and type(exterior["joints"]) is list and (shapes or extra or exterior.get("bindings")),
            "Supply exterior shapes or attached parts")
    for part in extra:
        require(type(part) is dict and type(part.get("id")) is str and
                not part["id"].startswith(("Bin","Track","Slide","Cleat","Front","Pull")),
                "Use distinct IDs outside the generated mechanism groups")
        part.setdefault("fixed",False)
    # A separately authored contour belongs to its own member, not every generated cheek.
    curves = {f["id"] for f in features if f["kind"]=="curved_profile"}
    claimed = set()
    for p in extra:
        require(isinstance(p.get("features"),list) and all(type(k) is str for k in p["features"]),
                "List the feature IDs of each exterior member")
        claimed.update(curves.intersection(p["features"]))
    for p in parts:
        p["features"] = [k for k in p["features"] if k not in claimed]
    parts.extend(extra)
    for f in features:
        if f["kind"] not in ("arm","tray","cover","foot") or not design_count(f):
            continue
        ref = f["id"]
        original = [k for k,p in generated.items() if ref in p["features"]]
        authored = [p["id"] for p in extra if ref in p["features"]]
        if original and authored and len(original)+len(authored)>design_count(f):
            raise ValueError(f"Duplicate feature {ref}: generated {original}, authored {authored}. "
                             "Choose one owner. Remove overlapping rear_profiles, cap or foot_height_mm "
                             "when supplying exterior.parts, or use exterior.shapes with generated IDs.")
    bindings = rows(exterior.get("bindings",[]),("id","parts"),0,32)
    permitted = {f["id"] for f in features if f["kind"] in ("body","curved_profile","finish","decoration")}
    known = {p["id"] for p in parts}
    for ref,binding in bindings.items():
        ids = binding["parts"]
        require(ref in permitted and type(ids) is list and ids and all(type(k) is str and k in known for k in ids)
                and len(ids)==len(set(ids)), "Bind body, contours, finish or decoration to distinct existing part IDs")
        for p in parts:
            p["features"] = [k for k in p["features"] if k!=ref]+([ref] if p["id"] in ids else [])
    require(len(curves-claimed-bindings.keys())<=1,"Use exterior.bindings to distinguish multiple curved profiles")
    joints.extend(exterior["joints"])
