"""Search single-panel insertions from outside the product, with axial fitting checks."""
from collections import Counter, defaultdict
from fractions import Fraction
from panel_contract import finite, require, vector, identifier, fields as _fields, name_text as _name
from model_calculations import PanelCalculations
from calculations import SWEEP
from .design import fingerprint
from workspace_input import ProjectInstallation as words

SIDES = ("-y","+y","+z","-z","-x","+x")
ZERO = (0,0,0)
LIMIT = 2048
DEFAULT = dict(lead_mm=60,driver_length_mm=120,driver_diameter_mm=18,fixtures=[],before=[],entry={})
QUERIES = ("assembly","install","explode",words.ASSEMBLY,words.INSTALL,words.GUIDE,words.EXPLODED,words.ORDER)


def validate(value):
    _fields(value,("source",),(*DEFAULT,"anchor","workspace"),"installation scenario")
    _name(value["source"],"scenario source",240)
    for k in ("lead_mm","driver_length_mm","driver_diameter_mm"):
        if k in value:
            finite(value[k],k,.1,10000)
    if "anchor" in value:
        identifier(value["anchor"])
    def bounds(box,extra=()):
        _fields(box,("origin_mm","size_mm",*extra),(),"installation envelope")
        vector(box["origin_mm"],3,"origin",-100000,100000)
        vector(box["size_mm"],3,"extent",.1,200000)
    if "workspace" in value:
        bounds(value["workspace"])
    fixtures = value.get("fixtures",[])
    require(isinstance(fixtures,list) and len(fixtures)<=16,"Expected up to 16 fixtures")
    ids = set()
    for row in fixtures:
        bounds(row,("id",))
        name = identifier(row["id"])
        require(name not in ids,"Repeated fixture")
        ids.add(name)
    entry = value.get("entry",{})
    require(isinstance(entry,dict) and len(entry)<=16,"Invalid entry sides")
    for pid,side in entry.items():
        identifier(pid)
        require(side in SIDES,"Specify the starting side, for example -y")
    pairs = value.get("before",[])
    require(isinstance(pairs,list) and len(pairs)<=128,"Invalid precedence")
    for pair in pairs:
        require(isinstance(pair,list) and len(pair)==2 and identifier(pair[0])!=identifier(pair[1]),"Invalid precedence pair")
    return value


def xyz(row):
    return [row[a] for a in "xyz"]


def exact(values):
    # Normalize sub-micrometre round-off at common panel faces before the rational sweep.
    return tuple(Fraction(str(round(x,7))) for x in values)


def box_at(origin,size):
    return origin,tuple(a+b for a,b in zip(origin,size))


def rect(row):
    return box_at(exact(row["origin_mm"]),exact(row["size_mm"]))


def sweeps(calculations,requests):
    """Batch independent paths and resolve the indexed obstacles before the search."""
    def ticks(point):
        return [int(v*10000000) for v in point]
    def bounds(pair):
        return [ticks(point) for point in pair]
    jobs,labels,answers = [],{},{}
    for key,(target,box,deltas,objects,room) in requests.items():
        if not objects and room is None:
            answers[key] = [[] for _ in deltas]
            continue
        labels[key] = list(objects)
        inputs = dict(mover=bounds(box),offsets=list(map(ticks,deltas)),
                      obstacles=list(map(bounds,objects.values())),workspace=bounds(room) if room else None)
        jobs.append((target,SWEEP,inputs))
    for (key,names),result in zip(labels.items(),calculations.run(jobs),strict=True):
        answers[key] = [sorted([names[i] for i in hits]+(["workspace"] if outside else []))
                        for hits,outside in zip(result["hits"],result["outside"])]
    return answers


def probe(point,axis,sign,length,diameter):
    i = "xyz".index(axis)
    base = [x-diameter/2 for x in xyz(point)]
    base[i] = point[axis]+min(0,sign*length)
    size = [diameter]*3
    size[i] = length
    return box_at(exact(base),exact(size))


def access_checks(hardware,features,boxes,fixed,room,policy,calculations):
    """Precompute each tool envelope once per possible receiving face."""
    requests, checks = {}, {}
    for hid,h in hardware.items():
        kind = h["method"]
        for receiver in h["parts"]:
            key = hid,receiver
            if kind=="HINGE":
                checks[key] = dict(id=hid,kind="MOUNTING_PLATE",status="UNMODELED",blockers=[])
                continue
            if kind=="SCREW":
                point,sign = h["start_mm"],-h["sign"]
                length,diameter = policy["driver_length_mm"],policy["driver_diameter_mm"]
                name = "DRIVER"
            else:
                cut = next((features[k] for k in h["features"] if features[k]["part_id"]==receiver),None)
                if cut is None:
                    continue
                point,sign = cut["entry_mm"],-cut["direction"][h["axis"]]
                length,diameter = h["length_mm"],h["diameter_mm"]
                name = "PREFIT"
            envelope = probe(point,h["axis"],sign,length,diameter)
            approach = policy["lead_mm"] if name=="DRIVER" else 0
            travel = exact([approach*sign if a==h["axis"] else 0 for a in "xyz"])
            panels = {p:b for p,b in boxes.items() if p not in h["parts"] or p==receiver or kind=="SCREW"}
            requests[key] = (hid,envelope,[travel],{**fixed,**panels},room)
            checks[key] = dict(id=hid,kind=name,origin_mm=xyz(point),axis=h["axis"],outward=sign,
                               approach_mm=approach,length_mm=length,diameter_mm=diameter)
    for key,(hits,) in sweeps(calculations,requests).items():
        checks[key].update(blockers=hits,status="BLOCKED" if hits else "CLEAR")
    return checks


def search(ir,policy,calculations):
    parts,joints,fab = ir["parts"],ir["connections"],ir["fabrication"]
    boxes = {k:box_at(exact(xyz(p["origin_mm"])),exact(xyz(p["size_mm"]))) for k,p in parts.items()}
    fixed = {"fixture:"+f["id"]:rect(f) for f in policy["fixtures"]}
    room = rect(policy["workspace"]) if "workspace" in policy else None
    pred = {k:set() for k in parts}
    # A temporary bearing is seated from above. An incompatible entry stays blocked.
    temporary = {j["parts"][1] for j in joints.values() if j.get("temporary")}
    anchor = policy.get("anchor")
    requested = set(policy["entry"])|{k for pair in policy["before"] for k in pair}
    require(requested<=parts.keys() and (anchor is None or anchor in parts),"Remove stale installation references")
    for a,b in policy["before"]:
        pred[b].add(a)
    for m in fab["movements"]:
        pred[m["part"]].add(m["anchor"])
    neighbours = defaultdict(list)
    for joint in joints.values():
        a,b = joint["parts"]
        neighbours[a].append((b,joint))
        neighbours[b].append((a,joint))
    hardware = {h["id"]:h for h in fab["hardware"]}
    features = {f["hole_id"]:f for f in fab["features"]}
    late = set()
    for h in hardware.values():
        face,edge = h["parts"]
        if h["method"]=="SUPPORT":
            pred[edge].add(face)
        if h["method"]=="SCREW":
            pred[face].add(edge)
            late.add(face)
    motions = {m["part"]:m for m in fab["movements"]}
    ends = sweeps(calculations,{k:(k,b,[ZERO],fixed,room) for k,b in boxes.items()})
    initial = [dict(part=k,blockers=hits) for k,(hits,) in sorted(ends.items()) if hits]
    if not fab["exportable"]:
        initial.append(dict(blockers=["Resolve feature conflicts before assembly"]))
    if initial:
        return [],"ENDPOINT_BLOCKED",initial,0
    supports = {h["id"]:probe(h["start_mm"],h["axis"],h["sign"],h["length_mm"],h["diameter_mm"])
                for h in hardware.values() if h["method"]=="SUPPORT"}
    offsets, requests = {}, {}
    for k in boxes:
        result = {}
        for side in SIDES:
            i = "xyz".index(side[1])
            sign = 1 if side[0]=="+" else -1
            edge = max(b[1][i] for b in boxes.values()) if sign>0 else min(b[0][i] for b in boxes.values())
            offset = [0,0,0]
            offset[i] = float(edge-boxes[k][0 if sign>0 else 1][i])+sign*policy["lead_mm"]
            result[side] = offset
        obstacles = {**fixed,**{p:b for p,b in boxes.items() if p!=k}}
        paths = [exact(result[side]) for side in SIDES]
        pins = {hid:pin for hid,pin in supports.items() if k!=hardware[hid]["parts"][0]}
        requests[k,"entry"] = (k,boxes[k],paths,obstacles,room)
        requests[k,"pins"] = (k,boxes[k],paths,pins,None)
        offsets[k] = result
    blocked = sweeps(calculations,requests)
    prefit = access_checks(hardware,features,boxes,fixed,room,policy,calculations)

    def candidate(k,placed):
        connected = [(p,j) for p,j in neighbours[k] if p in placed]
        required = {}
        for p,j in connected:
            if j.get("joint_type")=="DOWEL":
                a = j["axis"]
                i = "xyz".index(a)
                required[j["id"]] = ("+" if boxes[k][0][i]>boxes[p][0][i] else "-")+a
        related = sorted(hid for _,j in connected for hid in j.get("fittings",[]))
        items = [hardware[hid] for hid in related]
        checks = []
        for h in items:
            key = h["id"],next(p for p in h["parts"] if p in placed)
            require(key in prefit,"Missing receiving feature for installation")
            check = prefit[key]
            if check["blockers"]:
                hits = [v for v in check["blockers"] if v not in parts or v in placed or v==k]
                check = dict(check,blockers=hits,status="BLOCKED" if hits else "CLEAR")
            checks.append(check)
        access = [r["id"] for r in checks if r["blockers"]]
        paths = []
        for i,side in enumerate(SIDES if placed else ()):
            offset = offsets[k][side]
            hits,pin_hits = blocked[k,"entry"][i],blocked[k,"pins"][i]
            reasons = [h for h in hits if h not in parts or h in placed]
            reasons.extend(j for j,d in required.items() if side!=d)
            if k in motions and motions[k]["kind"]=="SLIDE" and side[1]!=motions[k]["axis"]:
                reasons.append("slide-axis")
            if k in temporary and side!="+z":
                reasons.append("temporary-support")
            if policy["entry"].get(k,side)!=side:
                reasons.append("entry-rule")
            for hid in pin_hits:
                if all(p in placed or p==k for p in hardware[hid]["parts"]):
                    reasons.append(hid)
            paths.append(dict(side=side,offset_mm=offset,blockers=sorted(set(reasons))))
        choice = next((row for row in paths if not row["blockers"]),None)
        if access or (placed and not choice):
            return None,dict(part=k,paths=paths,access=[r for r in checks if r["blockers"]])
        step = dict(part=k,side=choice["side"] if choice else "BASE",offset_mm=choice["offset_mm"] if choice else [0]*3,
                    paths=paths,joints=sorted(j["id"] for _,j in connected),fittings=related,checks=checks,
                    methods=dict(sorted(Counter(h["method"] for h in items).items())),
                    skus=dict(sorted(Counter(h["sku"] for h in items).items())),
                    operations=["inspect:"+k]+["place:"+h for h in related],requires=sorted(pred[k]),
                    sheets=ir["drawings"].get("parts",{}).get(k,{}).get("sheets",[]))
        return step,None

    seen = set()
    best,diagnostics = [],[]
    def visit(placed,steps):
        nonlocal best,diagnostics
        if len(placed)==len(parts):
            return steps
        if placed in seen or len(seen)>=LIMIT:
            return
        seen.add(placed)
        def priority(k):
            fixed_links = [p for p,j in neighbours[k] if j.get("joint_type")=="DOWEL"]
            # Close a many-way connection after the intervening spans, unless it is the datum.
            waiting = len(set(fixed_links)-placed) if placed else -len(fixed_links)
            return (k in motions,k in late,-len(placed.intersection(fixed_links)),waiting,boxes[k][0][2],k)
        failed = []
        for k in sorted(parts.keys()-placed,key=priority):
            needs = sorted(pred[k]-placed)
            if not placed and (k in policy["entry"] or (anchor and k!=anchor)):
                needs.append("base-rule")
            if needs:
                failed.append(dict(part=k,requires=needs))
                continue
            row,error = candidate(k,placed)
            if error:
                failed.append(error)
                # Adding panels cannot clear an already obstructed direction or access envelope.
                if placed:
                    break
                continue
            found = visit(placed|{k},steps+[row])
            if found:
                return found
            if len(seen)>=LIMIT:
                break
        if len(steps)>=len(best):
            best,diagnostics = steps,failed
    solution = visit(frozenset(),[])
    if solution:
        return solution,"ROUTE_FOUND",[],len(seen)
    return best,"BUDGET_REACHED" if len(seen)>=LIMIT else "NO_ROUTE_FOUND",diagnostics,len(seen)


def instruction(step,motions):
    text = []
    methods = step["methods"]
    if "DOWEL" in methods:
        text.append("Align the bore pairs and prefit dowels on the seated side.")
    if "SUPPORT" in methods:
        text.append("Locate the support pins in the receiving panels before seating the span.")
    if step["side"]=="BASE":
        text.append("Secure the reference panel at its final datum.")
    else:
        travel = round(max(map(abs,step["offset_mm"])),7)
        text.append(f'Enter from {step["side"]} and translate {travel} mm to the datum.')
    if "SCREW" in methods:
        text.append("Align the countersinks and check driver access before fastening. Verify pilot details separately.")
    if "HINGE" in methods:
        text.append("Check the hinge cup and obtain the mounting plate geometry before installation.")
    if motions.get(step["part"])=="SLIDE":
        text.append("Confirm the runner hardware and stops separately.")
    return " ".join(text)


def plan_for(ir,calculations=None):
    policy = dict(DEFAULT,**ir["facts"].get("installation",{}).get("value",{}))
    steps,status,diagnostics,states = search(ir,policy,calculations or PanelCalculations())
    fab = ir["fabrication"]
    pending = sorted(set(ir["parts"])-{s["part"] for s in steps})
    gaps = sorted(k for k,j in ir["connections"].items() if j["status"] in ("UNRESOLVED","PROPOSED")
                  or j.get("relation") in ("SLIDE","HINGE","UNSUPPORTED"))
    for key in ir["parts"]:
        if len(ir["parts"])>1 and not any(key in h["parts"] for h in fab["hardware"]):
            gaps.append(key)
    gaps = sorted(set(gaps))
    motion = [m["target"] for m in fab["motion_checks"] if m["status"]=="FAIL"]
    for i,step in enumerate(steps,1):
        step["number"] = i
        step["instruction"] = instruction(step,{m["part"]:m["kind"] for m in fab["movements"]})
    if status=="ROUTE_FOUND":
        ids = [k for s in steps for k in s["fittings"]]
        require(not pending and len(ids)==len(set(ids))==len(fab["hardware"]),"Incomplete installation coverage")
    # Uniform expansion of all centre distances keeps disjoint rectangular panels disjoint.
    offsets = {k:[round(.54*(p["origin_mm"][a]+p["size_mm"][a]/2-ir["origin_mm"][a]-ir["envelope_mm"][a]/2),7)
                  for a in "xyz"] for k,p in ir["parts"].items()}
    # Separate thin outer covers beyond the projected width of the carcass.
    lo = min(p["origin_mm"]["y"] for p in ir["parts"].values())
    hi = max(p["origin_mm"]["y"]+p["size_mm"]["y"] for p in ir["parts"].values())
    for k,p in ir["parts"].items():
        if p["normal"]=="y" and p["size_mm"]["y"]<hi-lo:
            if abs(p["origin_mm"]["y"]-lo)<1e-7:
                offsets[k][1] -= 1.55*ir["envelope_mm"]["x"]
            elif abs(p["origin_mm"]["y"]+p["size_mm"]["y"]-hi)<1e-7:
                offsets[k][1] += 1.55*ir["envelope_mm"]["x"]
    plan = dict(schema_version="i2p-installation/1.0",status=status,steps=steps,pending=pending,diagnostics=diagnostics,
                states=states,policy=policy,exploded_mm=offsets,open_interfaces=gaps,blocked_motion=motion,
                authority="NOMINAL_PANEL_SCREEN",production_release="NONE")
    return dict(plan,plan_sha256=fingerprint(plan))


def summary(plan):
    return dict(status=plan["status"],order=[s["part"] for s in plan["steps"]],pending=plan["pending"],
                fittings=sum(len(s["fittings"]) for s in plan["steps"]),access_checks=sum(
                    c["status"]=="CLEAR" for s in plan["steps"] for c in s["checks"]),
                open_interfaces=plan["open_interfaces"],blocked_motion=plan["blocked_motion"],
                scope=plan["authority"])
