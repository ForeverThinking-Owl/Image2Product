"""Evidence-constrained cabinet reference fitting; no recognition or segmentation."""
import math
from ...geometry.projective import image_size,rectifier,camera_columns,fit_metric_aspect

PARAMS=["width_mm","height_mm","depth_mm","panel_mm","back_mm","shelf_count"]
FLAGS=["open_front","rectangular","full_height_sides","inset_horizontal_panels","doors","drawers","vertical_dividers","all_shelves_visible","coplanar_front_edges"]

def edge_coordinate(edge,axis,rect):
    if not isinstance(edge,list) or len(edge)!=2:raise ValueError("edge requires two original-image endpoints")
    a,b=[rect["to_unit"](p) for p in edge];k=0 if axis=="u" else 1;other=1-k
    if any(v<-.03 or v>1.03 for p in (a,b) for v in p):raise ValueError("edge outside rectified front face")
    if abs(a[k]-b[k])>.015 or abs(a[other]-b[other])<.05:raise ValueError("edge is slanted, too short, or not coplanar")
    return (a[k]+b[k])/2

def suggest_from_reference(geometry,known):
    result={};provenance={};warnings=[]
    def value(k):return known.get(k) if known.get(k) is not None else result.get(k)
    valid=lambda v:type(v) in (int,float) and math.isfinite(v) and v>0
    def propose(k,v,basis,limit=.06):
        if not math.isfinite(v) or v<0 or v>100000:return
        if k not in ("back_mm","shelf_count") and v<=0:return
        if known.get(k) is not None:
            if type(known[k]) in (int,float) and math.isfinite(known[k]) and abs(known[k]-v)>max(0 if k=="shelf_count" else 1,abs(v)*limit):
                warnings.append({"field":k,"provided":known[k],"photo_suggestion":float(format(v,".3g")),
                "reason":"Provided design target differs from photo estimate. Preserve the target; review intent."})
            return
        result[k]=float(format(v,".3g"));provenance[k]={"source":basis,"authority":"UNCONFIRMED_REFERENCE_SUGGESTION","measured":False}
    aspect=geometry["width_height_ratio"]
    if valid(aspect):
        if valid(value("width_mm")):propose("height_mm",value("width_mm")/aspect,"front_metric_aspect")
        elif valid(value("height_mm")):propose("width_mm",value("height_mm")*aspect,"front_metric_aspect")
    if valid(geometry["depth_height_ratio"]) and valid(value("height_mm")):
        propose("depth_mm",value("height_mm")*geometry["depth_height_ratio"],"calibrated_right_face")
    estimates=[]
    for f in geometry["thickness_fractions"]:
        extent=value("width_mm") if f["axis"]=="u" else value("height_mm")
        if valid(extent) and valid(f["fraction"]):estimates.append(extent*f["fraction"])
    if estimates:
        ordered=sorted(estimates);median=(ordered[(len(ordered)-1)//2]+ordered[len(ordered)//2])/2
        if ordered[-1]-ordered[0]<=max(1,median*.25):propose("panel_mm",median,"coplanar_visible_panel_edges",.2)
        else:warnings.append({"field":"panel_mm","reason":"Visible thickness estimates disagree; do not infer a uniform panel thickness."})
    n=geometry["shelf_count"]
    if type(n) is int and 0<=n<=50:propose("shelf_count",n,"all_shelf_edges_visible",0)
    if geometry["back_absent_observed"]:propose("back_mm",0,"explicitly_visible_absence_of_back",0)
    candidate=dict(known)
    for k,v in result.items():
        if candidate.get(k) is None:candidate[k]=v
    return {"suggestions":result,"provenance":provenance,"warnings":warnings,"candidate_parameters":candidate}

def fit_cabinet_reference(inputs):
    w,h=image_size(inputs["image_width_px"],inputs["image_height_px"])
    obs=inputs["observation"];known=inputs.get("known_parameters",{})
    if not isinstance(obs,dict):raise ValueError("observation object required")
    allowed={"front_quad_px","right_quad_px","camera","features","inner_edges","shelves"}
    if set(obs)-allowed:raise ValueError("unrecognized observation field")
    if not isinstance(known,dict) or set(known)-set(PARAMS) or any(v is not None and (type(v) not in (int,float) or not math.isfinite(v)) for v in known.values()):
        raise ValueError("known parameters must be numeric cabinet inputs or null")
    f=obs["features"]
    if not isinstance(f,dict) or set(f)-set(FLAGS)-{"back"} or any(v is not None and type(v) is not bool for k,v in f.items() if k in FLAGS) or f.get("back") not in ("present","absent","unknown",None):
        raise ValueError("invalid profile evidence flags; unknown is null/omitted")
    blockers=[];assumptions=[];warnings=[]
    for k in ("open_front","rectangular","full_height_sides","inset_horizontal_panels"):
        if f.get(k) is False:blockers.append("Unsupported structure: "+k)
        elif f.get(k) is not True:assumptions.append("Confirm "+k)
    for k in ("doors","drawers","vertical_dividers"):
        if f.get(k) is True:blockers.append("Unsupported feature: "+k)
        elif f.get(k) is not False:assumptions.append("Confirm absence of "+k)
    assumptions.append("Fixed rather than adjustable shelves; optional externally applied full-size back, not a recessed/grooved back.")
    frontq=obs["front_quad_px"];front=rectifier({"image_width_px":w,"image_height_px":h,"quad_px":frontq})
    camera=obs.get("camera") or {"mode":"unknown"};metric=fit_metric_aspect(frontq,front,camera,w,h)
    if not metric.get("aspect"):warnings.append(metric["reason"])
    depth=None
    if obs.get("right_quad_px") is not None:
        sideq=obs["right_quad_px"]
        if not isinstance(sideq,list) or len(sideq)!=4:raise ValueError("right face requires front-top, back-top, back-bottom, front-bottom")
        if any(sideq[0][i]!=frontq[1][i] or sideq[3][i]!=frontq[2][i] for i in range(2)):
            raise ValueError("right face must share the exact front-right edge endpoints")
        side=rectifier({"image_width_px":w,"image_height_px":h,"quad_px":sideq})
        if metric["method"]=="CALIBRATED_RECTANGLE":
            sm=camera_columns(side["matrix_px"],camera);dot=lambda a,b:sum(x*y for x,y in zip(a,b))
            if abs(sm["axis_dot"])<=.05 and abs(dot(metric["axes"]["u"],sm["u"]))<=.08 and dot(metric["axes"]["v"],sm["v"])>=.995:depth=sm["aspect"]
            else:warnings.append("Right-face calibrated axes do not fit an orthogonal cabinet; depth remains unknown.")
        else:warnings.append("Right-face annotation without calibrated camera: depth remains unknown.")
    inner=obs.get("inner_edges") or {};shelves=obs.get("shelves") or []
    if not isinstance(inner,dict) or set(inner)-{"left","right","top","bottom"}:raise ValueError("invalid inner edge keys")
    if not isinstance(shelves,list) or len(shelves)>50 or any(not isinstance(s,dict) or "top" not in s or set(s)-{"top","bottom"} for s in shelves):
        raise ValueError("shelves must be up to 50 annotated top/bottom edges")
    uv={};bands=[];rows=[];complete=f.get("coplanar_front_edges") is True
    if not complete and (inner or shelves):warnings.append("Shelf/panel edges are not confirmed coplanar; no thickness or spacing is inferred.")
    if complete:
        try:
            for k,e in inner.items():
                if e is not None:uv[k]=edge_coordinate(e,"u" if k in ("left","right") else "v",front)
            for k,axis,fraction in (("left","u",uv.get("left")),("right","u",None if "right" not in uv else 1-uv["right"]),
                                    ("top","v",uv.get("top")),("bottom","v",None if "bottom" not in uv else 1-uv["bottom"])):
                if fraction is not None:
                    if fraction<=0 or fraction>=.25:raise ValueError("implausible visible panel strip: "+k)
                    bands.append({"axis":axis,"fraction":fraction,"edge":k})
            for s in shelves:
                top=edge_coordinate(s["top"],"v",front);bottom=edge_coordinate(s["bottom"],"v",front) if s.get("bottom") is not None else None
                if top<=0 or top>=1 or bottom is not None and (bottom<=top or bottom>=1 or bottom-top>=.25):raise ValueError("invalid shelf edge ordering")
                rows.append({"top":top,"bottom":bottom})
                if bottom is not None:bands.append({"axis":"v","fraction":bottom-top,"edge":"shelf"})
            rows.sort(key=lambda s:s["top"])
            for i,s in enumerate(rows):
                if s["top"]<=(uv.get("top",0)) or (s["bottom"] if s["bottom"] is not None else s["top"])>=uv.get("bottom",1) or (
                    i and s["top"]<=(rows[i-1]["bottom"] if rows[i-1]["bottom"] is not None else rows[i-1]["top"])+1e-5):
                    raise ValueError("duplicate, overlapping or out-of-opening shelf annotation")
        except (ValueError,KeyError,TypeError) as e:
            complete=False;warnings.append("Front edge evidence rejected: "+str(e))
    gaps=None
    if complete and isinstance(obs.get("shelves"),list) and f.get("all_shelves_visible") is True and "top" in uv and "bottom" in uv and all(s["bottom"] is not None for s in rows):
        gaps=[];prev=uv["top"]
        for s in rows:gaps.append(s["top"]-prev);prev=s["bottom"]
        gaps.append(uv["bottom"]-prev);mean=sum(gaps)/len(gaps)
        if mean<=0 or any(g<=0 for g in gaps):blockers.append("Invalid or nonpositive opening.")
        elif any(abs(g-mean)>max(.015,mean*.12) for g in gaps):blockers.append("Observed openings are inconsistent with the equal-clearance shelf profile.")
    else:assumptions.append("Equal clear shelf openings not established by complete coplanar edge annotations.")
    geometry={"width_height_ratio":metric.get("aspect"),"depth_height_ratio":depth,"thickness_fractions":bands if complete else [],
              "shelf_count":len(rows) if complete and isinstance(obs.get("shelves"),list) and f.get("all_shelves_visible") is True else None,
              "back_absent_observed":f.get("back")=="absent"}
    status="UNSUPPORTED_PROFILE" if blockers else "NEED_PROFILE_EVIDENCE" if f.get("open_front") is not True or f.get("rectangular") is not True else "CANDIDATE_NEEDS_CONFIRMATION"
    estimate=suggest_from_reference(geometry,known) if status=="CANDIDATE_NEEDS_CONFIRMATION" else {
        "suggestions":{},"provenance":{},"warnings":[],"candidate_parameters":dict(known)}
    unknown=[k for k in PARAMS if estimate["candidate_parameters"].get(k) is None]
    next_input=("One real or desired width/height anchor; then recompute before requesting other dimensions."
                if metric.get("aspect") and "width_mm" in unknown and "height_mm" in unknown else
                "Only unresolved independent dimensions; no guessed scale or hidden structure." if unknown else
                "Review all nominal targets and the cabinet profile.")
    return {"schema_version":"i2p-cabinet-reference-fit/1.0","profile_id":"frameless_open_equal_shelves","status":status,
            "blockers":blockers,"assumptions":assumptions,"metric":metric,"geometry":geometry,
            "rectified_shelf_rows":rows if complete else [],"rectified_clear_openings":gaps,
            "corner_mapping_error_px":front["corner_error_px"],**estimate,"warnings":warnings+estimate["warnings"],
            "missing_parameters":unknown,"recommended_next_input":next_input,
            "authority":"REFERENCE_SUGGESTIONS_ONLY","production_release":"NONE"}
