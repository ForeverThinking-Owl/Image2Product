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


def compile_storage(options, features):
    require(type(options) is dict and {"depth_mm","scale_basis"}<=options.keys()<=
            {"depth_mm","scale_basis","wall_mm","front_mm","gap_mm","color","rear_profiles",
             "foot_height_mm","cap","pull_color"}, "Specify sliding storage dimensions and scale basis")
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
    require(length>2*wall+20,"Increase internal depth to leave a useful cavity and guide overlap")
    def refs(*kinds):
        return [f["id"] for f in features if f["kind"] in kinds]
    zones = [f for f in features if f["kind"]=="front_zone"]
    require(len(zones)==1 and "seams_mm" in zones[0],"Trace one front_zone with seams_mm")
    zone = zones[0]
    seams = zone["seams_mm"]
    counts = zone.get("handle_counts",[0]*zone["count"])
    handles = [f["id"] for f in features if f["kind"]=="handle" for _ in range(f.get("count",1))]
    require(len(handles)==sum(counts),"Record handle_counts per band")
    require(len(seams)<=17 and len(handles)+5*zone["count"]+3<=64,"Reduce the number of moving parts")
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
        face = add(f"Front{index}",[zone["id"]],extrusion(0,front,band=dict(feature=zone["id"],index=index,gap_mm=gap)),
                   "Traced moving face",box,"Screw through box front from inside")
        group = [slide,box,face]
        for j in range(count):
            ratio = (j+1)/(count+1)
            def center(k):
                return sum(row[k]*(1-ratio)+row[k+2]*ratio for row in seams[index-1:index+1])/2
            knob = dict(plane="xz",origin_mm=[center(0),-projection,center(1)],diameter_mm=20,thickness_mm=projection)
            group.append(add(f"Pull{index}_{j+1}",[handles.pop(0)],knob,"Pull",face,"Threaded insert with stud",
                             "Turned hardwood","Turn, finish and install stud",pull))
        motions.append(dict(id=f"Open{index}",parts=group,delta_mm=[0,-travel,0],steps=8))
    if "foot_height_mm" in options:
        feet = [f["id"] for f in features if f["kind"]=="foot" for _ in range(f.get("count",1))]
        require(1<=len(feet)<=8,"Give the observed foot count")
        x,z,u,v = seams[0]
        base = min(z,v)-finite(options["foot_height_mm"],"foot height",10,1000)
        for j,ref in enumerate(feet):
            r = (j+0.5)/len(feet)
            half = min(0.1,0.32/len(feet))
            a,b = r-half,r+half
            end = x+(u-x)*(r+0.6*(r-0.5))
            spread = (u-x)*half
            poly = [[x+(u-x)*t,z+(v-z)*t] for t in (a,b)]+[[end+spread,base],[end-spread,base]]
            add(f"Foot{j+1}",[ref],extrusion(front+gap,depth+front-gap,outline_mm=poly),
                "Splayed full-depth support","Spine","Dowel and bond to bottom edge")
    if "cap" in options:
        c = exact(options["cap"],["feature","rise_mm"])
        rise = finite(c["rise_mm"],"cap rise",1,1000)
        x,z,u,v = seams[-1]
        # An arched top with a straight seating edge along the last traced seam.
        peak = max(z,v)+front+rise
        mid = (x+u)/2
        curve = [[x,z],[x+(u-x)/3,z+(v-z)/3],[u-(u-x)/3,v-(v-z)/3],[u,v],
                 [u,v+front/3],[u,v+2*front/3],[u,v+front],
                 [u,(peak+v+front)/2],[(mid+u)/2,peak],[mid,peak],
                 [(mid+x)/2,peak],[x,(peak+z+front)/2],[x,z+front],
                 [x,z+2*front/3],[x,z+front/3],[x,z]]
        add("Crown",[c["feature"]],extrusion(-gap,back+front+gap,bezier_mm=curve),
            "Arched overhanging top","Spine","Dowel into sloping upper edge")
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
            tray = exact(p["tray"],["feature","x_mm","diameter_mm"])
            d = finite(tray["diameter_mm"],"tray diameter",2*wall+10,1500)
            cx = finite(tray["x_mm"],"tray center",-100000,100000)
            seats = [z for (x,z),(u,v) in zip(points,points[1:]+points[:1])
                     if z==v and min(x,u)<=cx<=max(x,u) and abs(u-x)>=wall]
            require(seats,"Give the supporting profile a horizontal seat under tray x_mm at least one wall wide")
            seat = max(seats)
            shape = dict(plane="xy",origin_mm=[cx,back+1.5*front,seat],diameter_mm=d,
                         thickness_mm=2*wall,recess=dict(wall_mm=wall,base_mm=wall))
            add(f"Tray{j}",[tray["feature"]],shape,"Rimmed platform",mount,
                "Dowel and bond to flat seat","Hardwood","Turn rim and recess")
    route = dict(id="Slide",strategy="Independent guided boxes behind the traced facade",
                 tradeoff="Guide engagement limits depth. Verify bracket loads, anti-tip anchorage and supplier travel.",
                 parts=parts,joints=joints,motions=motions)
    return dict(scale_basis=options["scale_basis"],selected="Slide",routes=[route],
                reason="Preserve the traced seams while exposing the entire opening of each proposed box")
