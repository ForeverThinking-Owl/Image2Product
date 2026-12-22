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
    require(type(plan) is dict and set(plan)<={"fits","sheets","placements","holes","pairs","slots","locks","hardware",
            "expected","countersinks","densities","steps","clearances","anchors"},"INVALID_PROCESS_PLAN")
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
    required = set()
    for key,part in inventory.items():
        status = part.get("manufacturing",{}).get("status","SETUP_ONLY")
        if status in ("HARDWARE","PURCHASED"):
            continue
        required.add(key)
        if status!="BLANK":
            pending("VERIFY_STOCK_"+status,key)
    if required and not placements:
        pending("NO_LAYOUT","sheets")
    for key,p in placements.items():
        require(key in required and p["sheet"] in sheets,"UNKNOWN_OR_NON_SHEET_PLACEMENT "+key)
        u,v = xy(p["origin_mm"])
        part = inventory[key]
        blank = part.get("manufacturing",{}).get("blank_mm")
        w,h,z = blank or part["size_mm"]
        sheet = sheets[p["sheet"]]
        turns = p["rotation_deg"]
        require(turns in (0,90,180,270),"EXPECTED_QUARTER_TURN")
        if blank:
            test(turns in part["stock"]["rotations"],"GRAIN_OR_ROTATION "+key)
            if not {"material","thickness_mm","margin_mm","spacing_mm"}<=sheet.keys():
                pending("SHEET_SPEC",key)
            if "thickness_mm" in sheet:
                test(abs(z-number(sheet["thickness_mm"]))<=.01,"THICKNESS "+key)
            if "material" in sheet:
                test(part["material"]==sheet["material"],"MATERIAL "+key)
        margin = number(sheet.get("margin_mm",0))
        spacing = number(sheet.get("spacing_mm",0))
        require(min(margin,spacing)>=0,"NEGATIVE_ALLOWANCE")
        test(p.get("quantity",1)==1,"PLACEMENT_QUANTITY "+key)
        a,b = (w,h) if turns%180==0 else (h,w)
        sw,sh = xy(sheet["size_mm"])
        test(0<=u<=sw-a and 0<=v<=sh-b,"OUTSIDE_SHEET "+key)
        test(min(u,v,sw-u-a,sh-v-b)>=margin,"MARGIN "+key)
        test(p["drawing"]==parts[key]["drawing"],"DRAWING_MISMATCH "+key)
        for other,x,y,c,d in placed.setdefault(p["sheet"],[]):
            test(max(u-x-c,v-y-d,x-u-a,y-v-b)>=spacing,"OVERLAP_OR_SPACING "+key+" "+other)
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
        frame = inventory[key].get("manufacturing",{})
        if frame.get("blank_order","xyz")!="xyz":
            test("sheet_xy_mm" not in entry,"END_FACE_NOT_SHEET "+name)
            test("setup_xy_mm" in entry and entry["face"]==op["face"]
                 and math.dist(xy(entry["setup_xy_mm"]),(x,y))<=.01
                 and abs(number(entry["diameter_mm"])-op["diameter_mm"])<=.01,"END_SETUP_MISMATCH "+name)
            continue
        u,v,w,h,turns = frames[key]
        if "blank_origin_mm" in frame:
            x,y = frame["operations"][entry["operation"]-1]["blank_uvw_mm"][:2]
        dx,dy = {0:(x,y),90:(h-y,x),180:(w-x,h-y),270:(y,w-x)}[turns]
        test(entry["face"]==op["face"] and math.dist((u+dx,v+dy),xy(entry["sheet_xy_mm"]))<=.01 and
             abs(number(entry["diameter_mm"])-op["diameter_mm"])<=.01,"HOLE_MISMATCH "+key+" "+name)
    if placements or holes:
        errors.extend("MISSING_HOLE "+str(k) for k in sorted(expected.keys()-seen))
        errors.extend("MISSING_PLACEMENT "+k for k in sorted(required-placements.keys()))
    slots = unique(plan.get("slots",[]))
    pairs = unique(plan.get("pairs",[]))
    used,edges = set(),set()
    fits = {}
    required_fits = {}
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
            thickness = inventory[other["part"]]["size_mm"][2]
            required_fits["slot:"+s["id"]] = ("slot",[s["part"],other["part"]],
                dict(slot_width=s["width_mm"],thickness=thickness),["VERIFY_SEATING"])
            gap = s["width_mm"]-thickness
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
        if lock["parts"] and set(lock["parts"])<=parts.keys():
            required_fits["lock:"+name] = ("hardware",lock["parts"],{},[])
        binding("LOCK",item,tagged.get(item,set()),lock["parts"])
        test(bool(lock["parts"]) and set(lock["parts"])<=parts.keys(),"LOCK_TARGET "+name)
    errors.extend("UNASSIGNED_HARDWARE "+k for k in sorted(hardware.keys()-mounted))
    for key,item in unique(plan.get("anchors",[])).items():
        hw = item.get("hardware")
        node = locks.get(item.get("lock"),{})
        test(hw in mounted and node.get("hardware")==hw and node.get("parts") and
             all(isinstance(item.get(field),str) and item[field].strip()
                 for field in ("substrate","limitations")),"UNBOUND_ANCHOR "+key)
        pending("ANCHOR_CAPACITY_AND_SITE",key)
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
        if "insertion" in row:
            spec = row["insertion"]
            moving = spec["parts"]
            require(isinstance(moving,list) and moving and set(moving)<=inventory.keys() and
                    spec["entry_face"] in ("x_min","x_max","y_min","y_max","z_min","z_max")
                    and isinstance(spec["clamp_faces"],list) and spec["clamp_faces"],"DECLARE_INSERTION_AND_CLAMP")
            from mesh_observation import unit
            direction = unit(spec["direction"])
            travel = number(spec["travel_mm"])
            face = spec["entry_face"]
            require(travel>0,"POSITIVE_TRAVEL_REQUIRED")
            test(abs(direction["xyz".index(face[0])]-(1 if face.endswith("min") else -1))<1e-6,
                 "ENTRY_DIRECTION "+key)
            if "available_mm" in spec:
                test(number(spec["available_mm"])>=travel,"BLOCKED_TRAVEL "+key)
            else:
                pending("TRAVEL_CLEARANCE",key)
            boxes = cad.get("bounds_mm",{})
            fixed = spec.get("installed",[])
            require(set(fixed)<=inventory.keys()-set(moving),"INVALID_INSTALLED_PARTS")
            if not fixed or not set(moving+fixed)<=boxes.keys():
                pending("INSERTION_ENVELOPE",key)
            else:
                for m in moving:
                    for target in fixed:
                        a,b = boxes[m],boxes[target]
                        if all(max(a[i+3],a[i+3]-travel*direction[i])>b[i]+1e-6 and
                               min(a[i],a[i]-travel*direction[i])<b[i+3]-1e-6 for i in range(3)):
                            pending("CHECK_SWEPT_ENVELOPE",key+" "+m+" "+target)
            pending("CLAMP_AND_PHYSICAL_TRIAL",key)
        else:
            pending("STEP_FEASIBILITY",key)
        done.add(key)
    if inventory and not steps:
        pending("ASSEMBLY_SEQUENCE","steps")
    for joint,link in geo.get("connections",{}).items():
        if link.get("method")=="dowel":
            if not link.get("preinstall"):
                pending("PREINSTALL_END",joint)
            if "position_error_mm" not in link:
                pending("HOLE_POSITION_ERROR",joint)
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
    from fit_review import review as fit_review
    checks = fit_review(plan.get("fits",{}),parts,{},required=required_fits)
    errors.extend("FIT_CONFLICT "+r["id"] for r in checks["records"] if r["status"]=="CONFLICT")
    status = "DISCREPANCY" if errors else "REVIEW" if review else "DECLARATIONS_CHECKED" if plan else "NOT_PROVIDED"
    return dict(status=status,fits=checks,review={reason:sorted(ids) for reason,ids in review.items()},
                issues=errors,counts=counts,fit_intervals_mm=fits,mass=mass,
                declared_model_net_kg=sum(v["model_net_kg"] for v in mass.values()),
                omitted_mass=sorted((parts.keys()|hardware.keys())-mass.keys()),load="NOT_VERIFIED",
                scope="Registration, nominal coordinates and envelopes only. Feature tags do not prove installation. Review actual cuts, hardware solids, assembly and loads.")
