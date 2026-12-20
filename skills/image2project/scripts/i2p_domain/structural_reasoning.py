"""Conditional panel statics. Separate span envelopes never become a simultaneous floor case."""
from decimal import Decimal
from fractions import Fraction as F
from model_calculations import PanelCalculations
from calculations import FLOOR

import re
from panel_contract import fields as _fields, exact, finite, require
from panel_contract import millimetres
from .contracts import _name
from .design import fingerprint

SCHEMA = "i2p-structural-study/1.0"


def scalar(value,low=0,high=10**9,positive=False):
    n = millimetres(value)
    require(low<=n<=high and (not positive or n>0),"structural scalar outside domain")


def records(rows,fields,low,high,label):
    require(isinstance(rows,list) and low<=len(rows)<=high,"Invalid "+label+" count")
    keys = set()
    for row in rows:
        exact(row,("id",*fields),label)
        key = row["id"]
        require(isinstance(key,str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_:.-]{0,119}",key)
                and key not in keys,"Invalid or duplicate "+label)
        keys.add(key)
    return rows


def number(value):
    if not isinstance(value,str):
        finite(value)
        value = format(Decimal(str(value)),"f")
    scalar(value,-10**9,10**9)
    return value


def vector(values,size):
    require(isinstance(values,list) and len(values)==size,"Invalid coordinate or force vector")
    return list(map(number,values))


def footprint(points):
    require(isinstance(points,list) and 3<=len(points)<=32,"Use 3 to 32 floor contact points")
    pairs = [vector(p,2) for p in points]
    xy = [tuple(map(F,p)) for p in pairs]
    require(len(set(xy))==len(xy),"Repeated floor contact")
    (a,b),(c,d) = xy[:2]
    require(any((x-a)*(d-b)!=(y-b)*(c-a) for x,y in xy[2:]),"Collinear floor contacts")
    return pairs


def validate(key,value):
    if key=="floor_contacts_mm":
        return footprint(value)
    _fields(value,("source","mass_kg","center_of_mass_mm","gravity_m_s2","min_tipping_margin_mm","load_cases"),
            ("friction_coefficient","contact_options_mm"),"whole assembly stability")
    _name(value["source"],"stability source",240)
    spec = dict(value)
    for field,high in (("mass_kg",10**6),("gravity_m_s2",100),("min_tipping_margin_mm",100000)):
        spec[field] = number(value[field])
        scalar(spec[field],positive=True,high=high)
    if "friction_coefficient" in value:
        spec["friction_coefficient"] = number(value["friction_coefficient"])
        scalar(spec["friction_coefficient"],high=10)
    options = value.get("contact_options_mm",[])
    require(isinstance(options,list) and len(options)<=8,"Too many contact options")
    spec["contact_options_mm"] = list(map(footprint,options))
    spec["center_of_mass_mm"] = vector(value["center_of_mass_mm"],3)
    cases = value["load_cases"]
    records(cases,("point_loads",),1,8,"case")
    spec["load_cases"] = []
    for case in cases:
        points = []
        for load in records(case["point_loads"],("point_mm","force_N"),0,32,"load"):
            point = vector(load["point_mm"],3)
            require(all(abs(F(x))<=200000 for x in point) and F(point[2])>=0,"Applied load below floor")
            points.append(dict(id=load["id"],point_mm=point,force_N=vector(load["force_N"],3)))
        spec["load_cases"].append(dict(id=case["id"],point_loads=points))
    return spec


def article(facts):
    neutral = {"design_constraints","stability","floor_contacts_mm","deflection_limit_mm","inspection_limits","drawing_tolerances",
               "installation","joint_service","rates","stock","cutting","remnants","purpose","future"}
    return fingerprint({k:r["value"] for k,r in facts.items() if k not in neutral})


def stability(ir,calculations=None):
    facts = ir["facts"]
    needed = [k for k in ("stability","floor_contacts_mm") if k not in facts]
    result = dict(status="INCOMPLETE",missing=needed,algorithm="engineering.rigid_body_stability",
                  scope="Declared whole assembly and additional point loads only. No credit for anchors or yaw resistance.")
    if needed:
        return result
    spec = facts["stability"]["value"]
    # Do not apply an earlier mass distribution to an edited article.
    if facts["stability"].get("article_sha256")!=article(facts):
        return dict(result,missing=["updated_mass_and_load_cases"])
    contacts = facts["floor_contacts_mm"]["value"]
    bounds = ir["envelope_mm"]
    com = spec["center_of_mass_mm"]
    if not (all(0<=F(v)<=F(str(bounds[k])) for k,v in zip("xyz",com)) and
            all(0<=F(v)<=F(str(bounds[k])) for p in contacts for k,v in zip("xy",p))):
        return dict(result,missing=["consistent_mass_center_and_support_geometry"])
    bodies = [dict(id="assembly",mass_kg=spec["mass_kg"],center_of_mass_mm=com)]
    supports = [dict(id="P"+str(i),part_id="assembly",point_mm=p+["0"]) for i,p in enumerate(contacts)]
    # Keep declared labels and sources local. Restore original case order for tied margins.
    cases = [dict(id=f"C{i}",point_loads=[dict(p,part_id="assembly",id=f"L{j}")
             for j,p in enumerate(c["point_loads"])]) for i,c in enumerate(spec["load_cases"])]
    mu = spec.get("friction_coefficient")
    inputs = dict(bodies=bodies,gravity_m_s2=spec["gravity_m_s2"],min_tipping_margin_mm=spec["min_tipping_margin_mm"],
                  supports=supports,load_cases=cases,friction_coefficient=mu)
    raw, = (calculations or PanelCalculations()).run([("floor",FLOOR,inputs)])
    solved = dict(raw,load_cases={c["id"]:raw["load_cases"][f"C{i}"] for i,c in enumerate(spec["load_cases"])})
    if mu is None:
        needed.append("friction_coefficient")
    critical,row = min(solved["load_cases"].items(),key=lambda kv:kv[1]["minimum_edge_distance_mm"]
                       if kv[1]["minimum_edge_distance_mm"] is not None else float("-inf"))
    distance = row["minimum_edge_distance_mm"]
    failed = any(c["status"]=="FAIL" for c in solved["load_cases"].values())
    return dict(result,source=spec["source"],load_cases=solved["load_cases"],critical_case=critical,
                support_polygon_mm=solved["support_polygon_mm"],limit_mm=float(spec["min_tipping_margin_mm"]),
                edge_distance_mm=distance,margin_mm=None if distance is None else distance-float(spec["min_tipping_margin_mm"]),
                status="FAIL" if failed else "INCOMPLETE" if needed else "WITHIN_ASSUMPTIONS")


def floor_route(ir,support):
    # Stop at nominal Z=0. An actual bearing location needs separate evidence.
    part = ir["parts"][support]
    if part["origin_mm"]["z"]==0:
        return [support,"BASE_PLANE"]
    for k,joint in sorted(ir["connections"].items()):
        if support not in joint["parts"] or joint["axis"]!="z" or joint["status"]!="CANDIDATE":
            continue
        other = next(n for n in joint["parts"] if n!=support)
        base = ir["parts"][other]
        if base["role"]=="lower_span" and base["origin_mm"]["z"]==0:
            return [support,k,other,"BASE_PLANE"]
    return [support]


def path(ir,row,hardware,qualified):
    target = row["target"]
    result = dict(target=target,status="INCOMPLETE",branches=[],missing=[],load_N=row["load_N"])
    if row["load_basis"]!="TOTAL_WITH_SELF_WEIGHT":
        result["missing"].append("total_load_N")
    if "paired_supports" in row["missing"] or len(row["supports"])!=2:
        result["missing"].append("two_bearing_supports")
    if result["missing"]:
        return result
    panel = ir["parts"][target]
    center = F(str(panel["origin_mm"]["y"]))+F(str(panel["size_mm"]["y"]))/2
    reaction = F(str(row["load_N"]))/2
    for support in sorted(row["supports"]):
        joint = ".".join(["J",*sorted((target,support)),"x"])
        link = ir["connections"][joint]
        route = floor_route(ir,support)
        branch = dict(joint=joint,route=[target,joint,*route],reaction_N=float(reaction),
                      sku=link.get("sku"),positions=[],status="INCOMPLETE")
        result["branches"].append(branch)
        if route[-1]!="BASE_PLANE":
            result["missing"].append("verified_base_path")
        items = sorted((hardware[k] for k in link["fittings"]),key=lambda h:h["center_mm"]["y"])
        # Force and first moment about the support row. For redundant positions
        # the conditional model uses a rigid edge and equal vertical stiffness.
        y = [F(str(h["center_mm"]["y"])) for h in items]
        if len(set(y))<2:
            result["missing"].append("joint_stiffness_distribution")
            continue
        mean = sum(y)/len(y)
        inertia = sum((v-mean)**2 for v in y)
        forces = [reaction*(F(1,len(y))+(center-mean)*(v-mean)/inertia) for v in y]
        if min(forces)<0:
            result["missing"].append("admissible_bearing_geometry")
            continue
        branch.update(distribution="TWO_POINT" if len(y)==2 else "RIGID_EDGE_EQUAL_STIFFNESS",
                      positions=[dict(id=h["id"],y_mm=float(v),vertical_N=float(force))
                                 for h,v,force in zip(items,y,forces)])
        if len(y)>2:
            result["missing"].append("confirm_joint_stiffness")
        branch["peak_N"] = float(max(forces))
        if joint in qualified:
            q = qualified[joint]
            demand = max(max(forces),F(str(q["force_N"])))
            reserve = F(str(q["rating"]["capacity_N"]))-demand
            branch.update(capacity_N=q["rating"]["capacity_N"],demand_N=float(demand),reserve_N=float(reserve),rating_source=q["rating"]["source"],
                          status="FAIL" if reserve<0 else "WITHIN_ASSUMPTIONS")
        else:
            result["missing"].append("matched_joint_rating")
    result["missing"] = sorted(set(result["missing"]))
    result["status"] = "FAIL" if any(b["status"]=="FAIL" for b in result["branches"]) else (
        "INCOMPLETE" if result["missing"] else "WITHIN_ASSUMPTIONS")
    return result


def assess(ir,calculations=None):
    fab = ir.get("fabrication",{})
    hardware = {h["id"]:h for h in fab.get("hardware",[])}
    qualified = {q["target"]:q for q in fab.get("qualification",[])}
    paths = [path(ir,row,hardware,qualified) for row in ir.get("loads",[])]
    branches = [b for p in paths for b in p["branches"]]
    rated = {k:q["reserve_N"] for k,q in qualified.items()}
    rated.update({b["joint"]:b["reserve_N"] for b in branches if "reserve_N" in b})
    floor = stability(ir,calculations) if not ir["required"] else dict(status="INCOMPLETE",missing=["geometry"])
    gaps = set(floor["missing"]).union(ir["required"],*(p["missing"] for p in paths))
    gaps.update(k for row in ir.get("loads",[]) for k in row["missing"])
    if not paths and not ir["required"]:
        gaps.add("service_model")
    missing = sorted(gaps)
    strategy,objective = "COMPARE_TRADEOFFS","balanced"
    if ir["required"]:
        strategy,objective = "COMPLETE_GEOMETRY",None
    elif floor["status"]=="FAIL":
        sliding = any(r["sliding"]=="FAIL" for r in floor["load_cases"].values())
        strategy,objective = ("REVIEW_SLIDING",None) if sliding else ("REVIEW_CONTACTS","stability_margin_mm")
    elif floor["missing"] and ("stability" in ir["facts"] or "floor_contacts_mm" in ir["facts"]):
        strategy,objective = "COMPLETE_STABILITY_INPUTS",None
    elif any(b["status"]=="FAIL" for b in branches):
        strategy,objective = "CHANGE_FITTINGS","reserve_N"
    elif any(row["status"]=="FAIL" for row in ir.get("loads",[])):
        strategy,objective = "REDUCE_DEFLECTION","deflection"
    elif not paths or any(row["missing"] for row in ir["loads"]):
        strategy,objective = "COMPLETE_SERVICE_INPUTS",None
    elif any(r.get("metric")=="budget" and r["status"]=="FAIL" for r in ir["criteria"]):
        strategy,objective = "REDUCE_COST","cost"
    elif any(r.get("metric") in ("min_clear_width_mm","min_clear_height_mm") and r["status"]=="FAIL"
             for r in ir["criteria"]):
        strategy,objective = "RESTORE_CLEARANCE","clearance_mm"
    elif ir["failed"]:
        strategy,objective = "RESOLVE_CONFLICTS",None
    elif floor["status"]=="WITHIN_ASSUMPTIONS" and ir["facts"]["stability"]["value"]["contact_options_mm"]:
        strategy,objective = "COMPARE_CONTACTS","stability_margin_mm"
    if strategy=="COMPARE_TRADEOFFS":
        objective = ir["facts"].get("design_constraints",{}).get("value",{}).get("objective",objective)
    return dict(schema_version=SCHEMA,paths=paths,stability=floor,missing=missing,objective=objective,
                strategy=strategy,reserves_N=rated,scope="Independent symmetric simply supported spans. Vertical group equilibrium per side. Redundant positions assume equal stiffness. Base-plane traces do not verify upright strength, floor reactions or anchorage.")
