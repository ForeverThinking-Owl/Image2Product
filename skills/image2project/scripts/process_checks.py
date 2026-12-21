"""Cross-check declared shop records. No inference of tool access, joint strength or physical tests."""
import math
from library import require
from mesh_observation import number


def unique(rows):
    require(type(rows) is list and len(rows)<=4096,"INVALID_PROCESS_ROWS")
    index = {}
    for row in rows:
        key = row["id"]
        require(isinstance(key,str) and key.strip() and key not in index,"DUPLICATE_PROCESS_ID "+str(key))
        index[key] = row
    return index


def xy(pair):
    require(type(pair) is list and len(pair)==2,"EXPECTED_XY")
    return tuple(map(number,pair))


def check(plan,parts,geo,cad):
    require(type(plan) is dict and set(plan)<={"sheets","placements","holes","pairs","slots","locks","hardware",
            "expected","countersinks","densities","steps","clearances"},"INVALID_PROCESS_PLAN")
    errors = []
    review = {}
    def pending(reason,key):
        review.setdefault(reason,set()).add(key)
    def binding(kind,key,registered,declared):
        if len(registered)!=2:
            pending(kind+"_BINDING",key)
        elif sorted(registered)!=sorted(declared):
            errors.append(f"{kind}_PART_MISMATCH {key} expected={sorted(registered)} actual={sorted(declared)}")
    def test(ok,msg):
        if not ok:
            errors.append(msg)
    inventory = geo.get("parts",{})
    sheets = unique(plan.get("sheets",[]))
    placements = unique(plan.get("placements",[]))
    placed = {}
    frames = {}
    for key,p in placements.items():
        require(key in inventory and p["sheet"] in sheets,"UNKNOWN_PLACEMENT "+key)
        u,v = xy(p["origin_mm"])
        w,h,z = inventory[key]["size_mm"]
        turns = p["rotation_deg"]
        require(turns in (0,90,180,270),"EXPECTED_QUARTER_TURN")
        a,b = (w,h) if turns%180==0 else (h,w)
        sw,sh = xy(sheets[p["sheet"]]["size_mm"])
        test(0<=u<=sw-a and 0<=v<=sh-b,"OUTSIDE_SHEET "+key)
        test(p["drawing"]==parts[key]["drawing"],"DRAWING_MISMATCH "+key)
        for other,x,y,c,d in placed.setdefault(p["sheet"],[]):
            test(u>=x+c or v>=y+d or u+a<=x or v+b<=y,"OVERLAP "+key+" "+other)
        placed[p["sheet"]].append((key,u,v,a,b))
        frames[key] = (u,v,w,h,turns)
    holes = unique(plan.get("holes",[]))
    expected = {(key,n):op for key,part in inventory.items() for n,op in enumerate(part.get("machining",[]),1)
                if op["kind"]=="hole"}
    seen = set()
    for name,entry in holes.items():
        key = entry["part"]
        target = (key,entry["operation"])
        require(target in expected and target not in seen and key in frames,"UNKNOWN_OR_DUPLICATE_HOLE "+name)
        seen.add(target)
        op = expected[target]
        x,y = op["center_mm"]
        u,v,w,h,turns = frames[key]
        dx,dy = {0:(x,y),90:(h-y,x),180:(w-x,h-y),270:(y,w-x)}[turns]
        test(entry["face"]==op["face"] and math.dist((u+dx,v+dy),xy(entry["sheet_xy_mm"]))<=.01 and
             abs(number(entry["diameter_mm"])-op["diameter_mm"])<=.01,"HOLE_MISMATCH "+key+" "+name)
    if placements or holes:
        errors.extend("MISSING_HOLE "+str(k) for k in sorted(expected.keys()-seen))
        errors.extend("MISSING_PLACEMENT "+k for k in sorted(inventory.keys()-placements.keys()))
    slots = unique(plan.get("slots",[]))
    pairs = unique(plan.get("pairs",[]))
    used,edges = set(),set()
    fits = {}
    for name,s in slots.items():
        key = s["part"]
        require(key in inventory and s["direction"] in (-1,1),"INVALID_SLOT "+name)
        index = s["edge"]
        points = inventory[key]["profile"].get("points_mm",[])
        require(type(index) is int and 0<=index<len(points) and (key,index) not in edges,"INVALID_SLOT_EDGE "+name)
        edges.add((key,index))
        test(s.get("included_in_contour") is True and not s.get("operation"),"CHECK_DUPLICATE_CUT "+name)
        test(abs(math.dist(points[index],points[(index+1)%len(points)])-number(s["width_mm"]))<=.01,
             "SLOT_WIDTH "+name)
    for name,pair in pairs.items():
        a,b = pair["slots"]
        require(a in slots and b in slots and a!=b and not {a,b}&used,"INVALID_PAIR "+name)
        used.update((a,b))
        x,y = slots[a],slots[b]
        test(x["part"]!=y["part"] and x["direction"]==-y["direction"],"INSERTION_DIRECTION "+name)
        require(pair["seat"] in ("seated","root_gap"),"DECLARE_SEATING")
        link = geo.get("connections",{}).get(name,{})
        binding("PAIR",name,set(link.get("parts",[])),[x["part"],y["part"]])
        # Whole-part contact cannot establish the location of the slot root.
        pending("SLOT_ROOT_SEATING",name)
        for s,other in ((x,y),(y,x)):
            gap = s["width_mm"]-inventory[other["part"]]["size_mm"][2]
            tol = number(s["tolerance_mm"])+number(other["thickness_tolerance_mm"])
            require(min(s["tolerance_mm"],other["thickness_tolerance_mm"])>=0,"NEGATIVE_TOLERANCE")
            fits[s["id"]] = [round(gap-tol,8),round(gap+tol,8)]
            test(gap>=tol,"INTERFERENCE_RISK "+name)
    errors.extend("UNPAIRED_SLOT "+k for k in sorted(slots.keys()-used))
    hardware = unique(plan.get("hardware",[]))
    fasteners = {}
    for hw in hardware.values():
        for spec,count in hw.get("fasteners",{}).items():
            require(type(count) is int and count>=0,"INVALID_FASTENER_COUNT")
            fasteners[spec] = fasteners.get(spec,0)+count
    locks = unique(plan.get("locks",[]))
    tagged = {}
    for key,part in parts.items():
        for feature in part.get("features",inventory.get(key,{}).get("features",[])):
            tagged.setdefault(feature,set()).add(key)
    mounted = set()
    for name,lock in locks.items():
        item = lock["hardware"]
        require(item in hardware and item not in mounted and item not in parts,"UNKNOWN_OR_REUSED_HARDWARE "+name)
        mounted.add(item)
        require(type(lock["parts"]) is list and all(type(k) is str for k in lock["parts"]),"INVALID_LOCK "+name)
        binding("LOCK",item,tagged.get(item,set()),lock["parts"])
        test(bool(lock["parts"]) and set(lock["parts"])<=parts.keys(),"LOCK_TARGET "+name)
    errors.extend("UNASSIGNED_HARDWARE "+k for k in sorted(hardware.keys()-mounted))
    sinks = unique(plan.get("countersinks",[]))
    locations = set()
    for name,op in sinks.items():
        require(op["part"] in parts and op["face"] in ("z_min","z_max"),"INVALID_COUNTERSINK "+name)
        loc = (op["part"],op["face"],xy(op["center_mm"]))
        require(loc not in locations,"DUPLICATE_COUNTERSINK "+name)
        locations.add(loc)
        # Only the validated profile geometry supplies a local millimetre frame.
        # Host mesh bounds and arbitrary source files are not machining datums.
        part = inventory.get(op["part"],{})
        profile = part.get("profile",{})
        if {"axes","origin_mm","size_mm"}<=part.keys() and profile.get("type") in ("box","cylinder","bezier","polygon"):
            x,y = loc[2]
            w,h,_ = part["size_mm"]
            left,bottom = 0,0
            if profile["type"]=="polygon":
                xs,ys = zip(*profile["points_mm"])
                left,bottom,w,h = min(xs),min(ys),max(xs),max(ys)
            test(left<=x<=w and bottom<=y<=h,"COUNTERSINK_OUT_OF_BOUNDS "+name+" "+op["part"])
        else:
            pending("COUNTERSINK_LOCAL_CENTER",name)
        # Native profile operations currently identify bores, never countersink faces.
        pending("COUNTERSINK_FACE",name)
        angle = number(op["angle_deg"])
        require(0<angle<180 and number(op["bore_mm"])>0 and number(op["depth_mm"])>0,"INVALID_SINK_GEOMETRY")
        d = op["bore_mm"]+2*op["depth_mm"]*math.tan(math.radians(angle/2))
        test(abs(number(op["diameter_mm"])-d)<=.01 and op.get("setup_face")==op["face"],"CHECK_FACE_OR_SIZE "+name)
    steps = unique(plan.get("steps",[]))
    done = set()
    for key,row in steps.items():
        test(type(row.get("after")) is list and set(row["after"])<=done and (not done or row["after"]
             or row.get("independent") is True),"CHECK_PREDECESSOR "+key)
        done.add(key)
    counts = dict(parts=len(parts),sheets=len(sheets),placements=len(placements),holes=len(holes),
                  countersinks=len(sinks),slots=len(slots),pairs=len(pairs),locks=len(locks),hardware=len(hardware),
                  assembly_scope=len(parts)+len(hardware),steps=len(steps),
                  seated=sum(p["seat"]=="seated" for p in pairs.values()))
    counts.update({"fasteners_"+k:v for k,v in fasteners.items()})
    counts["root_gap"] = len(pairs)-counts["seated"]
    for key,n in plan.get("expected",{}).items():
        test(key in counts and type(n) is int and counts[key]==n,"COUNT_MISMATCH "+key)
    mass = {}
    volumes = {m["id"]:m["volume_mm3"] for m in cad.get("members",[])}
    for key,rho in plan.get("densities",{}).items():
        require(key in inventory and key in volumes and number(rho)>0,"INVALID_MASS_TARGET")
        from product_geometry import machining_limits
        box,_ = machining_limits(inventory[key])
        mass[key] = dict(density_kg_m3=rho,blank_kg=math.prod(box[i+3]-box[i] for i in range(3))*rho/1e9,
                         model_net_kg=volumes[key]*rho/1e9)
    for item in plan.get("clearances",[]):
        gap = next((r["gap_mm"] for r in cad.get("interfaces",[]) if r["id"]==item["id"]),None)
        test(gap is not None and number(item["min_mm"])<=gap<=number(item["max_mm"]),"CHECK_GAP "+item["id"])
    status = "DISCREPANCY" if errors else "REVIEW" if review else "DECLARATIONS_CHECKED" if plan else "NOT_PROVIDED"
    return dict(status=status,review={reason:sorted(ids) for reason,ids in review.items()},
                issues=errors,counts=counts,fit_intervals_mm=fits,mass=mass,
                declared_model_net_kg=sum(v["model_net_kg"] for v in mass.values()),
                omitted_mass=sorted((parts.keys()|hardware.keys())-mass.keys()),load="NOT_VERIFIED",
                scope="Registration, nominal coordinates and envelopes only. Feature tags do not prove installation. Review actual cuts, hardware solids, assembly and loads.")
