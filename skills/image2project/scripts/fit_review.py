"""Revision-local assembly checks. Declared bounds are not measured process capability."""
from decimal import Decimal, localcontext
from engineering.tolerance import linear_chain, mm, decimal_text
from library import encode, require, sha

# Each expression is an independent clearance. A dimension may occur only once per chain.
CHAINS = {
    "dowel": {"bottom": "hole_depth -exposed", "diametral": "bore -pin",
              "position": "bore -pin -offset_a -offset_b", "insert": "prebore_depth -inserted"},
    "slot": {"width": "slot_width -thickness", "root": "slot_depth -insertion"},
    "door": {**{k: k+"_gap" for k in ("left","right","top","bottom")},
             "hinge": "hinge_allowance -hinge_error"},
    "drawer": {"left": "left_space -left_rail", "right": "right_space -right_rail",
               "travel": "rail_travel -required_travel", "assembly": "assembly_gap"},
    "hardware": {"edge": "edge_distance -radius", "position": "allowance -offset",
                 "depth": "hole_depth -insertion", "web": "thickness -hole_depth"},
    "assembly": {"closure": "opening -stack"},
}


def decimal(value):
    require(type(value) in (str,int,float), "INVALID_FIT_DIMENSION")
    require(type(value) is not float or abs(value)<=1e9,"INVALID_FIT_RANGE")
    return mm(format(Decimal(str(value)), "f") if type(value) is float else str(value))


def interval(values, expression):
    terms = []
    nominal = Decimal(0)
    with localcontext() as ctx:
        ctx.prec = 64
        for word in expression:
            key = word.lstrip("-")
            sign = -1 if word.startswith("-") else 1
            value,spread = map(decimal,values[key])
            require(spread>=0,"NEGATIVE_FIT_TOLERANCE "+key)
            nominal += sign*value
            terms.append(dict(lower_mm=decimal_text(value-spread),upper_mm=decimal_text(value+spread),
                              coefficient=sign))
        return dict(nominal_mm=decimal_text(nominal),terms=terms,**linear_chain(dict(terms=terms)))


def evaluate(key,kind,parts,spec,anchors,missing):
    require(kind in CHAINS and isinstance(spec,dict),"INVALID_FIT "+key)
    values,limits = spec.get("values",{}),spec.get("limits",{})
    require(isinstance(values,dict) and isinstance(limits,dict),"INVALID_FIT_VALUES")
    source = spec.get("source")
    conditions = spec.get("conditions")
    basis = all(isinstance(v,str) and v.strip() for v in (source,conditions)) and spec.get("unit")=="mm"
    independent = spec.get("independent") is True
    checks = dict(CHAINS[kind])
    if kind=="assembly":
        stack = spec.get("stack",["stack"])
        require(isinstance(stack,list) and 1<=len(stack)<=64 and all(isinstance(x,str) and x.isidentifier()
                for x in stack),"INVALID_DIMENSION_STACK")
        if len(set(stack))!=len(stack) or "opening" in stack or not spec.get("datum"):
            missing.append("COMMON_DATUM_AND_DISTINCT_DIMENSIONS")
            independent = False
        checks["closure"] = "opening "+" ".join("-"+x for x in stack)
    require(set(limits)<=checks.keys(),"UNKNOWN_FIT_LIMIT "+key)
    if not independent:
        missing.append("INDEPENDENT_DIMENSIONS_REQUIRED")
    if not basis:
        missing.append("SOURCE_CONDITIONS_AND_MM_REQUIRED")
    outcomes = {}
    for name,expr in checks.items():
        fields = expr.split()
        absent = []
        for field in fields:
            k = field.lstrip("-")
            pair = values.get(k)
            if not isinstance(pair,list) or len(pair)!=2 or None in pair:
                absent.append(k)
            elif k in anchors:
                require(abs(decimal(pair[0])-decimal(anchors[k]))<=Decimal("0.000001"),
                        "STALE_FIT_DIMENSION "+key+" "+k)
        limit = limits.get(name)
        if not isinstance(limit,list) or len(limit)!=2 or limit[0] is None:
            absent.append("limit:"+name)
        entry = dict(status="UNVERIFIED",expression=expr,missing=absent,limits_mm=limit)
        if independent and not absent:
            result = interval(values,fields)
            low = decimal(limit[0])
            high = decimal(limit[1]) if limit[1] is not None else None
            require(high is None or high>=low,"INVALID_FIT_LIMIT "+name)
            conflict = Decimal(result["lower_mm"])<low or (high is not None and Decimal(result["upper_mm"])>high)
            entry.update(result,status="CONFLICT" if conflict else "WITHIN_LIMITS" if basis else "UNVERIFIED")
        outcomes[name] = entry
    statuses = {r["status"] for r in outcomes.values()}
    status = "CONFLICT" if "CONFLICT" in statuses else "UNVERIFIED" if missing or "UNVERIFIED" in statuses else "WITHIN_LIMITS"
    return dict(id=key,kind=kind,parts=parts,method="tolerance.linear_chain",unit="mm",basis=spec,
                anchors_mm=anchors,missing=missing,checks=outcomes,status=status)


def review(specs,parts,links,motions=(),required=None):
    require(isinstance(specs,dict) and len(specs)<=256 and len(encode(specs))<=131072,"INVALID_FITS")
    requirements = dict(required or {})
    for key,link in links.items():
        method = link.get("method",link.get("joint_type") or "").lower()
        ids = link["parts"]
        info = link.get("design",{})
        nominal,missing = {},[]
        if method=="dowel":
            kind = "dowel"
            initial = info.get("inserted_part")
            if initial is None:
                missing.append("PREINSTALL_END")
            elif "engagement_mm" in link:
                i = ids.index(initial)
                nominal.update(exposed=info["exposed_mm"],inserted=info["inserted_mm"],
                               hole_depth=link["engagement_mm"][1-i]+link["bottom_gap_mm"],
                               prebore_depth=link["engagement_mm"][i]+link["bottom_gap_mm"])
            if "diameter_mm" in link:
                nominal.update(pin=link["diameter_mm"],bore=link["diameter_mm"]+2*link["side_gap_mm"])
            if "position_error_mm" in link:
                nominal.update(zip(("offset_a","offset_b"),link["position_error_mm"]))
            else:
                missing.append("RADIAL_POSITION_BOUNDS")
        elif method=="mortise_tenon":
            kind = "slot"
            nominal.update(thickness=link["size_mm"][1],slot_width=link["size_mm"][1]+2*link["side_gap_mm"],
                           insertion=link["engagement_mm"],slot_depth=link["engagement_mm"]+link["bottom_gap_mm"])
        elif method in ("screw","fitting","hardware") or link.get("fittings"):
            kind = "hardware"
        else:
            kind = "assembly"
        requirements.setdefault(key,(kind,ids,nominal,missing))
    for key,part in parts.items():
        for i,op in enumerate(part.get("machining",[]),1):
            if op["kind"] in ("hole","slot","mortise"):
                anchors = dict(hole_depth=op["depth_mm"],radius=op["diameter_mm"]/2,
                               thickness=part["size_mm"][2]) if op["kind"]=="hole" else dict(
                               slot_depth=op["depth_mm"],slot_width=op["size_mm"][1])
                requirements[f"{key}:{i}"] = ("hardware" if op["kind"]=="hole" else "slot",[key],anchors,[])
    for movement in motions:
        kind = "drawer" if movement.get("status")=="SWEPT_BOX_CLEAR" or "slide" in str(movement.get("kind","")).lower() else "door"
        requirements["motion:"+movement["id"]] = (kind,movement["parts"],{},["FULL_PATH_NOT_VERIFIED"])
    records = []
    for key in sorted(set(requirements)|set(specs)):
        spec = specs.get(key,{})
        require(isinstance(spec,dict) and 0<len(key)<=128 and
                set(spec)<={"kind","parts","unit","source","conditions","independent","datum","stack","values","limits"},
                "INVALID_FIT_RECORD")
        kind,ids,anchors,missing = requirements.get(key,(spec.get("kind"),spec.get("parts"),{},[]))
        require(isinstance(ids,list) and ids and len(set(ids))==len(ids) and set(ids)<=parts.keys()
                and spec.get("parts",ids)==ids and spec.get("kind",kind)==kind,"FIT_BINDING_MISMATCH "+key)
        if key not in requirements or not anchors:
            missing.append("CHECK_GEOMETRY_BINDING")
        if kind in ("door","drawer") and "FULL_PATH_NOT_VERIFIED" not in missing:
            missing.append("FULL_PATH_NOT_VERIFIED")
        records.append(evaluate(key,kind,ids,spec,dict(anchors),missing))
    states = {row["status"] for row in records}
    return dict(status="CONFLICT" if "CONFLICT" in states else "UNVERIFIED" if "UNVERIFIED" in states or not records
                else "WITHIN_LIMITS",records=records,scope="Declared independent dimensions only. Review actual geometry and tooling.")


def panel(inputs,ir):
    plan = ir["fabrication"]
    requirements = {}
    for op in plan.get("features",[]):
        key = op["part_id"]
        if "hole_id" in op and "diameter_mm" in op:
            dimensions = dict(hole_depth=op["depth_mm"],radius=op["diameter_mm"]/2)
            axis = next((k for k,v in op["direction"].items() if abs(v)==1),None)
            if axis:
                dimensions["thickness"] = ir["parts"][key]["size_mm"][axis]
            requirements["feature:"+op["hole_id"]] = ("hardware",[key],dimensions,
                ["VERIFY_THREAD_ENVELOPE"] if op["kind"]=="THREAD_ENVELOPE" else [])
    moves = (dict(r,id=r["part"],parts=[r["part"],r["anchor"]]) for r in plan.get("movements",[]))
    return review(inputs.get("fits",{}),ir["parts"],ir["connections"],moves,requirements)


def attach(files,inputs,result,revision):
    result.update(input_sha256=sha(encode(inputs)),model_sha256=sha(files["model.glb"]),revision=revision)
    files["fits.json"] = encode(result)
