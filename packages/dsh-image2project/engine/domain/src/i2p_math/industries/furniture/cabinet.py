"""Nominal open-cabinet geometry, preflight and native result decoding."""
import math
from ...contracts import exact,finite,require
from ...units import mm,count
from ...geometry.spatial import contact_rectangles

BLOCKERS=["material grade and thickness tolerance","joining and fastening method, hardware, drilling and assembly",
"edge finish and machine-specific blank/cut plan","required loads, racking and stability/anchoring",
"dimension and manufacturing tolerances","CAD, drawing and process output verification"]
CHECKS=["registered cabinet envelope and panel geometry","positive clearances","nominal panel non-overlap","part inventory"]

def assemble_cabinet(inputs,parts,inner,body,clear,volume):
    groups={}
    for p in parts:
        d=p["finished_panel_mm"];key=(p["role"],d["u"],d["v"],d["thickness"])
        if key not in groups:groups[key]={"role":p["role"],**d,"quantity":0,"part_ids":[]}
        groups[key]["quantity"]+=1;groups[key]["part_ids"].append(p["id"])
    return {"schema_version":"i2p-furniture-cabinet/1.0","profile_id":"frameless_open_equal_shelves",
    "authority":"ENGINEERING_DRAFT","production_release":"NONE","coordinate_system":"x right, y front to back, z up; mm",
    "nominal_inputs":dict(inputs),"derived":{"internal_width_mm":inner,"body_depth_mm":body,"clear_opening_mm":clear,
    "opening_count":inputs["shelf_count"]+1,"part_count":len(parts),"solid_volume_mm3":volume},
    "parts":parts,"finished_panel_schedule":list(groups.values()),
    "assumptions":["full-height sides","top/bottom and fixed shelves between sides","equal clear openings",
    "optional full-size externally applied back included in overall depth","no doors, drawers, toe kick, edge treatment, holes or joinery defined"],
    "engineering_blockers":list(BLOCKERS)}

def derive_cabinet(inputs):
    exact(inputs,("width_mm","height_mm","depth_mm","panel_mm","back_mm","shelf_count"),"cabinet inputs")
    W,H,D,T=[mm(inputs[k],k) for k in ("width_mm","height_mm","depth_mm","panel_mm")]
    B=mm(inputs["back_mm"],"back_mm",0);N=count(inputs["shelf_count"],"shelf_count",0,50)
    inner=W-2*T;body=D-B;clear=(H-(N+2)*T)/(N+1)
    require(inner>0 and body>0 and clear>0,"nonpositive interior width, body depth or shelf opening")
    parts=[]
    def add(ident,role,origin,size,uvt,axes):
        x,y,z=origin;sx,sy,sz=size
        require(min(x,y,z)>=-1e-7 and x+sx<=W+1e-7 and y+sy<=D+1e-7 and z+sz<=H+1e-7 and min(size)>0,"panel exceeds envelope: "+ident)
        parts.append({"id":ident,"role":role,"origin_mm":dict(zip(("x","y","z"),origin)),
        "size_mm":dict(zip(("x","y","z"),size)),"finished_panel_mm":dict(zip(("u","v","thickness"),uvt)),
        "local_axes":axes,"volume_mm3":sx*sy*sz})
    side={"u":"+y","v":"+z","normal":"+x","origin":"min corner"}
    horiz={"u":"+x","v":"+y","normal":"+z","origin":"min corner"}
    add("side-L","side",[0,0,0],[T,body,H],[body,H,T],side)
    add("side-R","side",[W-T,0,0],[T,body,H],[body,H,T],side)
    def horizontal(ident,role,z):add(ident,role,[T,0,z],[inner,body,T],[inner,body,T],horiz)
    horizontal("bottom","bottom",0);horizontal("top","top",H-T)
    for i in range(1,N+1):horizontal("shelf-"+str(i),"fixed_shelf",i*(clear+T))
    if B>0:add("back","applied_back",[0,body,0],[W,B,H],[W,H,B],
               {"u":"+x","v":"+z","normal":"-y","origin":"x-min/y-max/z-min"})
    contact_rectangles({"parts":[{"id":p["id"],"origin_mm":p["origin_mm"],"size_mm":p["size_mm"]} for p in parts]})
    return assemble_cabinet(inputs,parts,inner,body,clear,sum(p["volume_mm3"] for p in parts))

def cabinet_from_native(inputs,layout):
    expected=["side-L","side-R","bottom","top"]+["shelf-"+str(i) for i in range(1,inputs["shelf_count"]+1)]
    if inputs["back_mm"]>0:expected.append("back")
    require(layout.get("kernel_version")=="0.5.0" and isinstance(layout.get("parts"),list) and len(layout["parts"])==len(expected),"invalid native cabinet layout")
    parts=[]
    for i,p in enumerate(layout["parts"]):
        require(p.get("id")==expected[i],"native cabinet part identity mismatch")
        size=p["size_mm"];x,y,z=size["x"],size["y"],size["z"];side=i<2;back=p["id"]=="back"
        role="side" if side else "applied_back" if back else "bottom" if i==2 else "top" if i==3 else "fixed_shelf"
        dims={"u":y,"v":z,"thickness":x} if side else {"u":x,"v":z,"thickness":y} if back else {"u":x,"v":y,"thickness":z}
        axes={"u":"+y","v":"+z","normal":"+x","origin":"min corner"} if side else (
        {"u":"+x","v":"+z","normal":"-y","origin":"x-min/y-max/z-min"} if back else
        {"u":"+x","v":"+y","normal":"+z","origin":"min corner"})
        parts.append({"id":p["id"],"role":role,"origin_mm":p["origin_mm"],"size_mm":size,
                      "finished_panel_mm":dims,"local_axes":axes,"volume_mm3":p["volume_mm3"]})
    return assemble_cabinet(inputs,parts,layout["internal_width_mm"],layout["body_depth_mm"],layout["clear_opening_mm"],layout["solid_volume_mm3"])

def collect_parameters(parameters,fields):
    require(isinstance(parameters,dict),"parameters must be an object")
    allowed={r[0] for r in fields}
    for k in parameters:
        require(k in allowed,"unknown cabinet parameter: "+k)
    known={};missing=[];conflicts=[]
    for ident,label,unit,low,high in fields:
        v=parameters.get(ident)
        if ident not in parameters or v is None:
            missing.append({"id":ident,"label":label,"unit":unit});continue
        valid=type(v) in (int,float) and math.isfinite(v) and low<=v<=high
        if unit=="count":valid=valid and int(v)==v
        if not valid:
            low_text="0.000001" if low==0.000001 else str(low)
            high_text="0.000001" if high==0.000001 else str(high)
            conflicts.append({"code":"INVALID_PARAMETER","fields":[ident],
                "message":label+" requires "+("an integer" if unit=="count" else "a finite number")+", range "+low_text+"–"+high_text+" "+unit})
        else:known[ident]=v
    return known,missing,conflicts

def assemble_preflight(known,missing,conflicts,derived):
    state="CONFLICT" if conflicts else "NEED_PARAMETERS" if missing else "READY_FOR_GEOMETRY_CHECK"
    return {"schema_version":"i2p-cabinet-solve/1.0","state":state,"known_parameters":known,"missing_parameters":missing,
    "conflicts":conflicts,"derived":derived,"request_fields":list(dict.fromkeys([x["id"] for x in missing]+[f for c in conflicts for f in c["fields"]])),
    "next_action":"CORRECT_ONLY_CONFLICTING_OR_MISSING_FIELDS" if state=="CONFLICT" else "COLLECT_ONLY_MISSING_FIELDS" if state=="NEED_PARAMETERS" else "CHECK_NOMINAL_GEOMETRY",
    "authority":"NOMINAL_DESIGN_CALCULATION","user_confirmation":"REQUIRED","manufacturing_validation":"NOT_EVALUATED","production_release":"NONE"}

def inspect_cabinet_parameters(parameters,fields):
    known,missing,conflicts=collect_parameters(parameters,fields);derived={}
    has=lambda *ids:all(k in known for k in ids)
    def conflict(code,ids,msg):conflicts.append({"code":code,"fields":ids,"message":msg})
    if has("width_mm","panel_mm"):
        v=known["width_mm"]-2*known["panel_mm"]
        if v<=0:conflict("NO_INTERNAL_WIDTH",["width_mm","panel_mm"],"Width must exceed twice the panel thickness.")
        else:derived["internal_width_mm"]=v
    if has("depth_mm","back_mm"):
        v=known["depth_mm"]-known["back_mm"]
        if v<=0:conflict("NO_BODY_DEPTH",["depth_mm","back_mm"],"Depth must exceed the applied back thickness.")
        else:derived["body_depth_mm"]=v
    if has("height_mm","panel_mm"):
        span=known["height_mm"]-2*known["panel_mm"]
        if span<1e-6:conflict("NO_INTERNAL_HEIGHT",["height_mm","panel_mm"],"Height must accommodate top, bottom and positive interior clearance.")
        elif has("shelf_count"):
            clear=(span-known["shelf_count"]*known["panel_mm"])/(known["shelf_count"]+1)
            if clear<=0:conflict("NO_SHELF_CLEARANCE",["height_mm","panel_mm","shelf_count"],"Height must accommodate top, bottom, shelves and positive openings.")
            else:derived["clear_opening_mm"]=clear
    if has("shelf_count"):derived["opening_count"]=known["shelf_count"]+1
    if has("shelf_count","back_mm"):derived["part_count"]=4+known["shelf_count"]+(1 if known["back_mm"]>0 else 0)
    return assemble_preflight(known,missing,conflicts,derived)

def solve_open_cabinet(parameters,fields):
    pre=inspect_cabinet_parameters(parameters,fields)
    if pre["state"]!="READY_FOR_GEOMETRY_CHECK":return pre
    try:
        geometry=derive_cabinet(pre["known_parameters"])
        return dict(pre,state="MATH_SOLVED",derived=geometry["derived"],geometry_checks=[
        "registered cabinet envelope and panel geometry","positive clearances","nominal panel non-overlap","part inventory"],
        engineering_blockers=geometry["engineering_blockers"],next_action="REVIEW_AND_CONFIRM_NOMINAL_TARGETS")
    except (ValueError,KeyError,TypeError) as e:
        return dict(pre,state="CONFLICT",conflicts=[{"code":"GEOMETRY_CHECK_FAILED","fields":[],"message":str(e)}],
                    next_action="REVIEW_GEOMETRY_ERROR_DO_NOT_GUESS")

NATIVE_CONFLICTS={
"NO_INTERNAL_WIDTH":(["width_mm","panel_mm"],"Width must exceed twice the panel thickness."),
"NO_BODY_DEPTH":(["depth_mm","back_mm"],"Depth must exceed the applied back thickness."),
"NO_INTERNAL_HEIGHT":(["height_mm","panel_mm"],"Height must accommodate top, bottom and positive interior clearance."),
"NO_SHELF_CLEARANCE":(["height_mm","panel_mm","shelf_count"],"Height must accommodate top, bottom, shelves and positive openings.")}

def native_preflight_values(parameters,fields):
    known,_,_=collect_parameters(parameters,fields);ids=[r[0] for r in fields]
    mask=sum(1<<i for i,k in enumerate(ids) if k in known)
    return [mask]+[known.get(k,0) for k in ids]

def native_preflight_result(parameters,native,fields):
    known,missing,conflicts=collect_parameters(parameters,fields)
    require(isinstance(native.get("conflicts"),list) and isinstance(native.get("derived"),dict) and
            type(native.get("solved")) is bool and type(native.get("geometry_failed")) is bool,"invalid native preflight response")
    allowed={"internal_width_mm","body_depth_mm","clear_opening_mm","opening_count","part_count","solid_volume_mm3"}
    for k,v in native["derived"].items():require(k in allowed and type(v) in (int,float) and math.isfinite(v) and v>0,"invalid native derived value")
    for code in native["conflicts"]:
        require(code in NATIVE_CONFLICTS,"unknown native preflight conflict")
        fs,msg=NATIVE_CONFLICTS[code];conflicts.append({"code":code,"fields":fs,"message":msg})
    pre=assemble_preflight(known,missing,conflicts,native["derived"])
    if pre["state"]!="READY_FOR_GEOMETRY_CHECK":return pre
    if native["solved"] and not native["geometry_failed"]:
        return dict(pre,state="MATH_SOLVED",geometry_checks=list(CHECKS),engineering_blockers=list(BLOCKERS),
                    next_action="REVIEW_AND_CONFIRM_NOMINAL_TARGETS")
    if not native["geometry_failed"]:raise ValueError("invalid native preflight result")
    return dict(pre,state="CONFLICT",conflicts=[{"code":"GEOMETRY_CHECK_FAILED","fields":[],"message":"Native cabinet geometry check failed"}],
                next_action="REVIEW_GEOMETRY_ERROR_DO_NOT_GUESS")
