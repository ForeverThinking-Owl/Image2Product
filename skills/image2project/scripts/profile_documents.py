"""Dimensioned part sheets, local setup DXFs and assembly evidence for free profile designs."""
import math
from collections import Counter
from delivery.fitting_schedules import table
from delivery.project_materials import safe
from delivery.project_plot import export
from geometry_review import checked_drawings, dimensions
from i2p_domain.project_sheets import Paper, INK, MUTED, TEAL, ORANGE, PALE, num, dims, svg
from library import encode, require, sha
from profile_design import evaluate, part_spec
from product_geometry import machining_limits


def silhouette(profile,w,h):
    kind = profile["type"]
    if kind=="polygon":
        return profile["points_mm"]
    if kind=="box":
        return [(0,0),(w,0),(w,h),(0,h)]
    if kind=="bezier":
        path = profile["path"]
        points = []
        for i in range(0,len(path)-1,3):
            for j in range(32):
                t = j/32
                s = 1-t
                weights = [s**3,3*t*s*s,3*t*t*s,t**3]
                points.append([scale*sum(x*p[k] for x,p in zip(weights,path[i:i+4]))
                               for k,scale in enumerate((w,h))])
        return points
    if kind=="cylinder":
        return [(w*(1+math.cos(i*math.pi/64))/2,h*(1+math.sin(i*math.pi/64))/2) for i in range(128)]
    cx,cy = profile["center_mm"]
    radius = profile["outer_radius_mm"]
    angles = [math.radians(profile["sweep_deg"])*i/80 for i in range(81)]
    return [(cx+r*math.cos(a),cy+r*math.sin(a)) for r,arc in
            ((radius,angles),(radius-profile["wall_mm"],angles[::-1])) for a in arc]


def paper(part,code,revision,pin,blank):
    w,h,z = part["size_mm"]
    profile = part["profile"]
    kind = profile["type"]
    cuts = part.get("machining",[])
    p = Paper()
    p.rect(10,10,400,277,None,MUTED,.25)
    p.text(18,23,code+"   /   "+part["id"],7,INK,"bold",limit=222)
    p.text(399,22,"PART DRAWING    /    R"+str(revision)+"    /    MM",4,TEAL,"bold","right")
    p.line(10,30,410,30,INK,.4)
    p.text(19,41,part["role"]+"    /    "+kind,4.3,TEAL,"bold",limit=200)
    p.text(399,41,"Base    "+dims([w,h,z])+" mm",4,INK,"bold","right",160)
    frame = part.get("manufacturing",{})
    if frame.get("blank_mm"):
        p.text(399,47,"Sheet UVT "+dims(frame["blank_mm"])+" / "+frame["blank_order"]+" / separate blank DXF",3.2,ORANGE,"bold","right",176)
    elif blank>z:
        p.text(399,47,"Minimum blank Z including bosses   "+num(blank)+" mm",3.2,ORANGE,"bold","right")
    scale = min(184/w,146/h)
    x,y = 123-w*scale/2,132+h*scale/2
    def xy(pair):
        return x+pair[0]*scale,y-pair[1]*scale
    p.poly([xy(a) for a in silhouette(profile,w,h)],PALE,INK,.65)
    p.dimension(x,y,scale*w,w)
    p.dimension(x,y-scale*h,scale*h,h,True)
    p.text(18,229,"Local XY  /  +X right, +Y up  /  Z min shown without mirroring",3.3,MUTED)
    p.text(18,238,"Highlighted bosses are retained stock. Check both faces before setting the datum.",3.1,ORANGE,limit=199)
    p.text(230,55,"OPERATIONS    /    CENTRE XY    /    SIZE    /    DEPTH",3.25,TEAL,"bold")
    notes = [code+"  "+part["id"]+"  R"+str(revision)+"  "+pin[:16],
             "SETUP ONLY  XYZ MM  LOCAL +Z VIEW  Z_MIN NOT MIRRORED  TENON = KEEP",
             "LOCAL Z "+num(z)+"  MIN BLANK Z "+num(blank)+"  CHECK TOOL ACCESS"]
    for i,op in enumerate(cuts,1):
        u,v = xy(op["center_mm"])
        boss = op["kind"]=="tenon"
        color = ORANGE if boss else TEAL
        if op["kind"]=="hole":
            p.circle(u,v,op["diameter_mm"]*scale/2,None,color,.5)
            size = "D"+num(op["diameter_mm"])
        else:
            a,b = [n*scale for n in op["size_mm"]]
            p.rect(u-a/2,v-b/2,a,b,None,color,.5)
            size = dims(op["size_mm"])
        p.text(u+1,v-1,str(i),3.2,color,"bold")
        note = f'{i:02}  {op["kind"].upper()}  {op["face"].upper()}    {dims(op["center_mm"])}    {size}    {num(op["depth_mm"])}'
        notes.append(note)
        p.text(230,66+9*i,note,3.35,color,"mono",limit=171)
    if not cuts:
        p.text(230,75,"Profile only",4,MUTED)
    if kind=="shell":
        p.text(230,226,"Outer R "+num(profile["outer_radius_mm"])+"    Wall "+num(profile["wall_mm"])+
               "    Sweep "+num(profile["sweep_deg"])+" deg",3.5,INK)
    if kind=="cylinder":
        p.text(230,226,"Diameter "+num(w),3.5,INK)
    p.text(230,238,"DXF 1:1    /    See sections.svg for local sections and control points.",3.25,MUTED,limit=170)
    p.line(10,247,410,247,INK,.4)
    for xx,key in ((18,"material"),(225,"process")):
        p.text(xx,257,key.upper(),3.1,MUTED,"bold")
        p.text(xx,266,part[key],4,INK,"bold",limit=174)
    p.text(18,280,"DESIGN REVIEW ONLY     /     Verify tolerances, tooling and material before manufacture.",3.4,ORANGE)
    p.text(401,280,pin[:16],3.5,MUTED,"mono","right")
    return (dict(id=code,label=part["id"],items=p.items),
            dict(profile=profile,setup=code,span_mm=[w,h],cuts=cuts,notes=notes))


def blank_view(part,code,pin):
    frame = part["manufacturing"]
    w,h,t = frame["blank_mm"]
    profile = part["profile"] if frame["status"]=="BLANK" and frame["blank_order"]=="xyz" else {"type":"box"}
    return dict(profile=profile,setup=code+"-blank",span_mm=[w,h],cuts=[],
                notes=[code+" "+part["id"]+" "+pin[:16]+" "+frame["status"],
                       "STOCK UVT "+frame["blank_order"].upper()+" MM  T "+num(t)+"  NO DRILLING",
                       "DATUM LOCAL MIN  FLIP "+frame["flip"].upper()])


def documents(inputs,project_id,revision,head):
    geo,cad,raw,review = evaluate(inputs)
    require(review["status"]!="BLOCKED","RESOLVE_PROFILE_CONFLICTS_FIRST "+str(review["failed_connections"])[:90])
    pin = review["design_sha256"]
    files = {k:raw[k] for k in ("assembly.step","model.glb")}
    pages,views,bom,operations,inspection,semantics = [],[],[],[],[],{}
    stock = []
    for i,row in enumerate(cad["members"],1):
        key = row["id"]
        p = geo["parts"][key]
        code = f"P{i:03}"
        row.update(dimensions=dimensions(p["size_mm"]),machining=p.get("machining",[]))
        local,_ = machining_limits(p)
        blank = local[5]-local[2]
        page,view = paper(p,code,revision,pin,blank)
        pages.append(page)
        views.append(view)
        frame = p["manufacturing"]
        if frame.get("blank_mm"):
            views.append(blank_view(p,code,pin))
        stock.append([key,code,frame["status"],frame.get("blank_order",""),*frame.get("blank_mm",[""]*3),
                      frame.get("front",""),frame.get("flip",""),safe(p["material"]),pin])
        files[code+".svg"] = svg(page["items"])
        # check_glb verified node identity. glb_panels traverses the last child first.
        mesh = "M%03d"%(len(cad["members"])+1-i)
        semantics[key] = dict(part_spec(p),meshes=[mesh],drawing=code,
                              connections=sorted(k for k,j in geo["connections"].items()
                                                 if key in j["parts"] or key==j.get("design",{}).get("hardware")))
        semantics[key]["machining_counts"] = dict(Counter(op["kind"] for op in row["machining"]))
        links = [geo["connections"][k] for k in semantics[key]["connections"]]
        semantics[key]["definition_sha256"] = sha(encode([p,links]))
        bom.append([key,mesh,code,1,safe(p["role"]),safe(p["material"]),safe(p["process"]),
                    *p["size_mm"],blank,p["profile"]["type"],num(row["volume_mm3"]),pin])
        operations.append([key,code,0,"profile","XY","","",p["profile"]["type"],p["size_mm"][2],pin])
        inspection.append([key,code,0,"Check local XYZ and separate stock datum",dims(p["size_mm"]),"REVIEW_LIMITS"])
        for n,op in enumerate(row["machining"],1):
            size = num(op["diameter_mm"]) if op["kind"]=="hole" else dims(op["size_mm"])
            operations.append([key,code,n,op["kind"],op["face"],*op["center_mm"],size,op["depth_mm"],pin])
            inspection.append([key,code,n,"Check face, centre, size and depth",size+" / "+num(op["depth_mm"]),"REVIEW_LIMITS"])
    plotted,proof = export(pages,views,{})
    files.update(plotted)
    boxes = list(cad["bounds_mm"].values())
    spans = [max(b[i+3] for b in boxes)-min(b[i] for b in boxes) for i in range(3)]
    geo["sha256"] = sha(encode(geo))
    cad.update(revision=revision,route="Profile design",dimensions=dimensions(spans),envelope_mm=spans,geometry_sha256=geo["sha256"])
    files["views.svg"],files["sections.svg"] = checked_drawings(geo,cad,raw)
    files["bom.csv"] = table("part mesh drawing quantity role material process local_x_mm local_y_mm base_z_mm min_blank_z_mm profile volume_mm3 design_sha256",bom)
    files["stock.csv"] = table("part setup supply order blank_u_mm blank_v_mm thickness_mm datum flip material design_sha256",stock)
    files["operations.csv"] = table("part drawing step operation face x_mm y_mm size_mm depth_mm design_sha256",operations)
    files["inspection-plan.csv"] = table("part drawing step check nominal_mm status",inspection)
    joints = []
    for row in review["interfaces"]:
        link = geo["connections"][row["id"]]
        info = link.get("design",{})
        joints.append([row["id"],link["method"],*row["parts"],info.get("hardware"),num(row["gap_mm"]),
                       num(row["contact_mm2"]),info.get("minimum_side_gap_mm"),info.get("minimum_bottom_gap_mm"),
                       " ".join(f'{f["part"]}.{f["operation"]}' for f in info.get("features",[])),row["status"],info.get("inserted_part"),info.get("inserted_mm"),info.get("exposed_mm"),pin])
    files["connections.csv"] = table("joint method first second pin gap_mm contact_mm2 min_side_mm min_bottom_mm operations status inserted_part inserted_mm exposed_mm design_sha256",joints)
    files["inputs.json"] = encode(inputs)
    from fit_review import attach
    attach(files,inputs,review["fits"],revision)
    files["geometry.json"] = encode(geo)
    files["parts.json"] = encode(semantics)
    files["engineering.json"] = encode(dict(review,cad=cad,drawing_verification=proof))
    status = dict(fits=review["fits"]["status"],design="DEFINED",geometry="CAD_CHECKED",engineering="REVIEW_REQUIRED",
                  machining="DRAWINGS_GENERATED",manufacturing_documents="PART_DRAWINGS_ONLY",
                  assembly_documents="INTERFACES_ONLY",inspection_plan="REVIEW_LIMITS",
                  physical_inspection="NOT_ASSESSED",cost_estimation="NOT_REQUESTED",
                  production_release="NONE",machine_execution="DISABLED")
    report = dict(status=status,design_sha256=pin,project_id=project_id,revision=revision,source_revision_sha256=head,
                  parts=len(pages),sheets=len(pages),operations=len(operations),interfaces=len(joints))
    files["status.json"] = encode(report)
    from production_design import index
    files["index.html"] = index(files,status,revision,profile=True)
    return report,files,dict(measurements=cad["solid_evidence"]["measurements"])
