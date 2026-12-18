"""Produce revision-specific review evidence from one verified, local CAD build."""
from base64 import b64encode
import csv
from hashlib import sha256
from html import escape
import io
import json
from math import hypot
from pathlib import Path
from struct import pack
import xml.etree.ElementTree as ET
import uuid

from solid_client import generate as build_solids, check_step, same_bounds, EVIDENCE
from geometry_contract import validate
from product_geometry import machining_limits
from cad_checks import check_glb
from i2p_domain.mesh_formats import glb_panels
from i2p_domain.mesh_geometry import sub, cross
from display import format_number
from design_integrity import (cover_checks, storage_checks, regressions, front_checks,
                              translation_baseline, translation_check, feature_locks)
from design_target import digest, evaluate_goal, solid_counts, design_count
from library import require, encode, decode, read, atomic, review_file
from review_view import I18N
import local_consent

HERE = Path(__file__).parent
LOCAL_GLB_BYTES = 16*1024*1024
ACTIONS = {"geometry review":"review","几何审核":"review","geometry files":"files","几何评议包":"files"}


def dimensions(size):
    return " × ".join(format_number(n,4) for n in size)


def assess_design(geometry,features,report,goals):
    """Compare the same solid inventory with traced features and functional requirements."""
    parts = geometry["parts"]
    values = solid_counts(geometry,features)
    findings = []
    def issue(code,ids,**details):
        findings.append(dict(code=code,parts=sorted(ids),**details))
    def linked(*kinds):
        refs = {f["id"] for f in features if f["kind"] in kinds}
        return {k for k,p in parts.items() if refs.intersection(p["features"])}
    fronts = linked("front","front_zone")
    handles = linked("handle")
    attached = {k:set() for k in fronts}
    for joint in report["interfaces"]:
        a,b = joint["parts"]
        for face,knob in ((a,b),(b,a)):
            if face in fronts and knob in handles and joint["status"] in ("CHECK_FIT","DATUM_MET"):
                attached[face].add(knob)
    drawers = linked("drawer")
    trays = linked("tray")
    required = {f["kind"] for f in features if f["critical"]}
    curved = "curved_profile" in required
    traces = []
    for feature in features:
        ref,kind = feature["id"],feature["kind"]
        ids = sorted(k for k,p in parts.items() if ref in p["features"])
        expected = design_count(feature)
        if feature["critical"] and kind in ("front","front_zone","handle","foot","tray","arm") and expected and len(ids)!=expected:
            issue("FEATURE_COUNT",ids,feature=ref,expected=expected,actual=len(ids))
        if "seams_mm" in feature:
            indices,origins = [],set()
            by_band = {}
            for k in ids:
                band = parts[k].get("band",{})
                if band.get("feature")==ref:
                    indices.append(band["index"])
                    by_band[band["index"]] = k
                    seam = feature["seams_mm"][band["index"]-1]
                    # Recover the common datum from the normalized stock corner.
                    x,z,u,v = seam
                    a,_,c,_ = feature["seams_mm"][band["index"]]
                    ox,oy,oz = parts[k]["origin_mm"]
                    origins.add((round(ox-min(x,u,a,c),6),round(oy-parts[k]["size_mm"][2],6),
                                 round(oz-min(z,v)-band["gap_mm"]/2,6)))
            aligned = len(ids)==expected and sorted(indices)==list(range(1,expected+1)) and len(origins)==1
            if aligned and "handle_counts" in feature:
                for i,n in enumerate(feature["handle_counts"],1):
                    face = by_band[i]
                    if len(attached[face])!=n:
                        issue("HANDLE_LAYOUT",[face],feature=ref,expected=n,actual=len(attached[face]))
            traces.append(dict(feature=ref,seams_mm=feature["seams_mm"],parts=ids,aligned=aligned))
            if not aligned:
                issue("SEAM_ALIGNMENT",ids,feature=ref)
    if curved and fronts and not traces:
        issue("TRACE_REQUIRED",fronts)
    if curved and traces and all(len({tuple(s[i] for i in (0,2)) for s in t["seams_mm"]})==1
                                 and all(s[1]==s[3] for s in t["seams_mm"]) for t in traces):
        issue("FLAT_FRONT_REVIEW",fronts)
    openings = {o["part"]:o for o in report["openings"]}
    usable = {k for k,o in openings.items() if o["status"]=="OPEN"}
    for k,o in openings.items():
        if k not in usable:
            issue("CHECK_OPENING",[k],status=o["status"],obstructions=o.get("obstructions",[]))
    metrics = {g["metric"] for g in goals}
    storage = "drawer" in required or bool({"storage_count","clear_depth_mm","travel_mm"} & metrics)
    plan = geometry.get("front_plan") or geometry["basis"]["acceptance"].get("front_use",{})
    storage = storage or "SLIDE" in plan.get("modes",[])
    groups = set()
    moves = report["motions"]
    moving = {k for move in moves for k in move["parts"]}
    clashes = {k for pair in report["interference"] for k in pair["parts"]}
    report["covers"] = cover_checks(parts,features,report["bounds_mm"],issue)
    contacts = []
    for j in report["interfaces"]:
        if j["status"] in ("CHECK_FIT","DATUM_MET") and j["gap_mm"]<=report["gap_threshold_mm"]:
            if j.get("contact_mm2",0)>1e-5:
                contacts.append(j)
            else:
                issue("CONTACT_UNVERIFIED",j["parts"],joint=j["id"])
        else:
            issue("JOINT_REVIEW",j["parts"],joint=j["id"],gap_mm=j["gap_mm"])
            pose = j.get("fit",{}).get("orientation")
            if pose and not pose["met"]:
                issue("JOINT_ORIENTATION",j["parts"],joint=j["id"],orientation=pose)

    def reachable(seeds,allowed):
        joined = seeds & allowed
        while True:
            adjacent = {k for j in contacts if set(j["parts"])<=allowed and
                        joined.intersection(j["parts"]) for k in j["parts"]}
            if adjacent<=joined:
                return joined
            joined.update(adjacent)

    fixed = parts.keys()-moving-clashes
    anchors = linked("body","curved_profile","support","foot") & fixed
    supported = reachable(anchors,fixed) if anchors else fixed
    for motion in moves:
        ids = set(motion["parts"])
        if not (ids & (fronts|drawers)):
            continue
        valid = motion["status"] in ("SAMPLED_CLEAR","SWEPT_BOX_CLEAR") and not ids & clashes
        for face in ids & fronts:
            missing = attached[face]-ids
            if missing:
                issue("DETACHED_MOTION",missing|{face},motion=motion["id"])
                valid = False
        bins = (ids & usable)-trays
        if storage and bins:
            # A common motion cannot bridge a gap, or attach a guide to an unrelated assembly.
            start = next(iter(bins))
            if reachable({start},ids)!=ids or (fronts and not ids & fronts):
                issue("DISCONNECTED_GROUP",ids,motion=motion["id"])
                valid = False
            gaps = motion.get("end_gaps_mm",{})
            retained = [j["id"] for j in contacts if ids.intersection(j["parts"]) and
                        supported.intersection(j["parts"]) and j["id"] in gaps and
                        0<=gaps[j["id"]]<=report["gap_threshold_mm"] and
                        motion.get("end_contact_mm2",{}).get(j["id"],0)>1e-5]
            if not retained:
                issue("GUIDE_CONTACT_REQUIRED",ids,motion=motion["id"])
                valid = False
        if not valid:
            bins.clear()
        if storage and (ids & drawers or (not drawers and ids & fronts)) and not bins:
            issue("MISSING_USABLE_STORAGE",ids,motion=motion["id"])
        if bins and (not fronts or ids & fronts):
            groups.update(bins)
    values["storage_count"] = len(groups)
    if storage:
        report["storage_litres"] = round(sum(openings[k]["nominal_litres"] for k in sorted(groups)),5)
    available = usable & trays
    if anchors:
        for key in available-supported:
            issue("TRAY_SUPPORT",[key])
        available &= supported
    values["rimmed_tray_count"] = len(available)
    if storage:
        expected = sum(f.get("count",1) for f in features if f["kind"]=="drawer" and f["critical"])
        if values["storage_count"]<max(1,expected):
            issue("STORAGE_COUNT",drawers,expected=max(1,expected),actual=values["storage_count"])
    missing_rim = {key for key in trays if not parts[key].get("recess")}
    if "rimmed_tray_count" in metrics and missing_rim:
        issue("TRAY_RIM",missing_rim)
    report["fronts"] = front_checks(geometry,report,supported,groups,attached,issue)
    report["storage"] = storage_checks(geometry,report,groups,values,issue)
    report.update(traces=traces,findings=findings,function_counts=values)
    return values


def review_data(doc,pin,geometry,report,meshes):
    require(report["geometry_sha256"]==geometry["sha256"] and
            [r["id"] for r in report["members"]]==sorted(geometry["parts"]), "Incorrect CAD result")
    report.update(revision=doc["revision"],revision_sha256=pin,project_id=doc["project_id"],
                  route=geometry["route"],authority=geometry["authority"],production_release="NONE",
                  pending=[k for k in doc["construction"]["pending"] if k not in ("SOLID_REVIEW","PROFILE_VALIDITY")])
    for row in report["members"]:
        p = geometry["parts"][row["id"]]
        row["machining"] = p.get("machining",[])
        row["color"] = p.get("color")
        row.update(profile=p["profile"]["type"],dimensions=dimensions(p["size_mm"]),
                   bounds=report["bounds_mm"][row["id"]],material=p["material"],process=p["process"])
    report["source_sha256"] = geometry.get("source_sha256")
    report["locked_features"] = feature_locks(geometry)
    report["pending"].append("TOOL_ACCESS_AND_TOLERANCES")
    if any(m["status"]=="SAMPLED_CLEAR" for m in report["motions"]):
        report["pending"].append("CONTINUOUS_MOTION")
    bounds = list(report["bounds_mm"].values())
    report["envelope_mm"] = [max(b[i+3] for b in bounds)-min(b[i] for b in bounds) for i in range(3)]
    report["dimensions"] = dimensions(report["envelope_mm"])
    if any("panel" in p for p in geometry["parts"].values()):
        report["pending"].append("PANEL_MACHINING")
    values = dict(zip(("width_mm","depth_mm","height_mm"),report["envelope_mm"]))
    target = doc["design_target"]
    comparators = doc.get("design_lineage",{}).get("retired",[])
    values.update(assess_design(geometry,target["features"],report,target["acceptance"]["goals"]+comparators))
    from reference_review import review_reference
    report["reference"] = review_reference(geometry,report,meshes)
    # Match Core's STEP bounding-box comparison for numerical noise only.
    report["geometry_epsilon_mm"] = 1e-5
    report["goals"] = [evaluate_goal(g,values,epsilon_mm=report["geometry_epsilon_mm"])
                       for g in doc["design_target"]["acceptance"]["goals"]]
    for goal in report["goals"]:
        if goal["status"]!="MET":
            report["findings"].append(dict(code="GOAL_"+goal["status"],goal=goal["id"],parts=[]))
    from design_lineage import previous_results
    report["lineage"] = previous_results(doc,values)
    if report["lineage"]:
        for goal in report["lineage"]["prior_goals"]:
            if goal["status"]!="MET":
                report["findings"].append(dict(code="PRIOR_GOAL_REVIEW",goal=goal["id"],parts=[]))
        if report["lineage"]["changed_features"]:
            report["pending"].append("REFERENCE_CHANGE_REVIEW")
    for trace in report["traces"]:
        trace["scope"] = "DESIGN_SEAMS_ONLY"
    if "translation" in doc:
        check = translation_check(doc["translation"],geometry,report["bounds_mm"])
        report["translation"] = check
        require(check["met"],"Translation violates the locked shape, position or reference frame")
    if report["findings"] and report["status"]=="REVIEW_REQUIRED":
        report["status"] = "DESIGN_REVISION_REQUIRED"
    report["pending"].append("HOST_VISUAL_COMPARISON")
    changes = doc.get("revision_changes")
    report["revision_changes"] = dict(changes) if changes else None
    if changes and "previous_functions" in changes:
        report["revision_changes"]["function_changes"] = {
            metric:dict(before=n,after=values[metric]) for metric,n in changes["previous_functions"].items()
            if metric in values and values[metric]!=n}


def drawing(report, views):
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1140 960" style="width:100%;height:auto">',
           '<rect width="1140" height="960" fill="white"/><g font-family="sans-serif" fill="#153631">',
           f'<text x="25" y="30">Image2Project · R{report["revision"]} · {report["dimensions"]} mm · DESIGN REVIEW ONLY</text>']
    w,d,h = report["envelope_mm"]
    for key,x,y,spans in (("Front",10,42,(w,h)),("Right",575,42,(d,h)),("Top",10,493,(w,d))):
        out.append(f'<g transform="translate({x} {y})">'+views[key]+
                   f'<text x="16" y="420">{key} · {dimensions(spans)} mm</text></g>')
    out.append(f'<text x="590" y="710">Route {escape(report["route"])} · {report["step_solids"]} parts · mm</text>')
    out.append(f'<text x="25" y="947" font-size="12">Product IR · {report["geometry_sha256"]}</text></g></svg>')
    return "".join(out).encode()


def detail_sheets(geometry,details,report):
    """Dimensioned local coordinates, in the exact frame used by the CAD worker."""
    sheets = []
    total = 0
    for row in report["members"]:
        key = row["id"]
        part,view = geometry["parts"][key],details[key]
        profile = part["profile"]
        model = profile["type"]
        w,d,h = part["size_mm"]
        notes = []
        if model=="shell":
            notes.append("Arc centre "+dimensions(profile["center_mm"])+" / outer R "+
                         format_number(profile["outer_radius_mm"])+" / wall "+format_number(profile["wall_mm"])+
                         " / sweep "+format_number(profile["sweep_deg"])+"°")
        if model=="cylinder":
            notes.append("Diameter "+format_number(w))
        points = profile.get("points_mm",[])
        if model=="bezier":
            points = [(x*w,y*d) for x,y in profile["path"]]
        for i in range(0,len(points),4):
            notes.append(("Cubic XY" if model=="bezier" else "Vertex XY")+"   "+
                         "    ".join(str(n+1)+" ("+", ".join(map(format_number,p))+")" for n,p in enumerate(points[i:i+4],i)))
        for i,op in enumerate(row["machining"],1):
            size = "Ø"+format_number(op["diameter_mm"]) if op["kind"]=="hole" else dimensions(op["size_mm"])
            notes.append(f'{i}. {op["kind"]} / {op["face"]} / XY '+dimensions(op["center_mm"])+
                         " / "+size+" / Z "+format_number(op["depth_mm"]))
        section = view["section"] or '<text x="34" y="130">Section unavailable</text>'
        sheet = [f'<g transform="translate(0 {total})"><path stroke="#9caeaa" d="M0 0 H1000"/>',
                 f'<text x="20" y="34" font-size="19">R{report["revision"]} · {key} · {model} · {row["dimensions"]} mm · DESIGN REVIEW ONLY</text>',
                 '<g transform="translate(15 48)">'+view["plan"]+'</g>',
                 '<g transform="translate(513 48)">'+section+'</g>',
                 '<text x="27" y="322">Local XY · '+dimensions([w,d])+' mm</text>',
                 '<text x="524" y="322">Section XZ · Y = '+format_number(view["y_mm"])+' mm · base Z = '+format_number(h)+' mm</text>']
        sheet.extend(f'<text x="27" y="{356+23*i}">{escape(text)}</text>' for i,text in enumerate(notes))
        sheets.append("".join(sheet)+"</g>")
        total += 385+23*len(notes)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 {total}" style="width:100%;height:auto">'
            '<rect width="100%" height="100%" fill="#fff"/><g font-family="sans-serif" fill="#153631" font-size="15">'
            +"".join(sheets)+f'<text x="18" y="{total-8}" font-size="10">{geometry["sha256"]}</text></g></svg>').encode()


def bom(report):
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["revision","geometry_sha256","part_id","quantity","profile","local_size_mm",
                     "proposed_material","proposed_process","volume_mm3","authority","machining_json","finished_local_mm"])
    def cell(text):
        return "'"+text if text.lstrip().startswith(("=","+","-","@")) else text
    for row in report["members"]:
        writer.writerow([report["revision"],report["geometry_sha256"],row["id"],1,row["profile"],
                         row["dimensions"],cell(row["material"]),cell(row["process"]),
                         format_number(row["volume_mm3"]),report["authority"],
                         json.dumps(row["machining"],sort_keys=True),row["finished_local_mm"]])
    return buf.getvalue().encode("utf-8-sig")


def viewer(report,glb,svg,details):
    groups = glb_panels(glb,max_meshes=64,max_bytes=LOCAL_GLB_BYTES,max_triangles=250000)
    raw = bytearray()
    palette = [[.79,.53,.32],[.68,.39,.21],[.85,.66,.45],[.48,.32,.22]]
    members = []
    for i,(row,triangles) in enumerate(zip(report["members"],reversed(groups),strict=True)):
        tint = [c/255 for c in bytes.fromhex(row["color"][1:])] if row.get("color") else palette[i%len(palette)]
        members.append(dict(row,start=len(raw)//24,tint=tint))
        for a,b,c in triangles:
            normal = cross(sub(b,a),sub(c,a))
            length = hypot(*normal) or 1
            n = [x/length for x in normal]
            for p in (a,b,c):
                raw.extend(pack("<6f",*p,*n))
    data = dict(report,members=members,mesh=b64encode(raw).decode())
    template = read(HERE/"geometry-view.html").replace(b"__LANGUAGE__",I18N)
    template = template.replace(b"__DETAILS__",details)
    return template.replace(b"__DRAWING__",svg).replace(b"__DATA__",encode(data).replace(b"<",b"\\u003c"))


def projections(data):
    """Only passive vector paths can enter a local review page."""
    def validate(svg):
        svg = svg.replace("<!-- hidden lines -->","").replace("<!-- solid lines -->","")
        require("<!" not in svg and "<?" not in svg,"Invalid projection")
        for node in ET.fromstring(svg).iter():
            require(node.tag in {f"{{http://www.w3.org/2000/svg}}{tag}" for tag in ("svg","g","path")}
                    and all(k.lower() in {"width","height","viewbox","transform","fill","d","stroke",
                        "stroke-width","stroke-linecap","stroke-linejoin","stroke-dasharray","x","y",
                        "x1","x2","y1","y2","points","cx","cy","r","font-size","font-family","version"}
                            and "url" not in v.lower() for k,v in node.attrib.items()),"Invalid projection")
    obj = decode(data)
    for value in obj.values():
        if isinstance(value,str):
            validate(value)
        else:
            validate(value["plan"])
            if value["section"]:
                validate(value["section"])
    return obj


def solid_inputs(geometry):
    def extract(row,keys):
        return {k:row[k] for k in keys if k in row}
    fields = ("id","axes","size_mm","origin_mm","profile","machining","recess","color")
    return dict(schema_version=geometry["schema_version"],motions=geometry["motions"],
                parts={k:extract(p,fields) for k,p in geometry["parts"].items()},
                connections={k:extract(j,("id","parts","fit")) for k,j in geometry["connections"].items()})


def verify_extents(part, measured):
    local,world = machining_limits(part)
    subtractive = not part.get("recess") and any(op["kind"]!="tenon" for op in part.get("machining",[]))
    for field,limit in (("local_bounds_mm",local),("bounds_mm",world)):
        box = measured[field]
        require(same_bounds(box,box) and all(limit[i]-1e-5 <= box[i] < box[i+3] <= limit[i+3]+1e-5
                                             for i in range(3)), "Solid exceeds design bounds: "+part["id"])
        # A rotated curve need not touch the corners of its transformed control box.
        if not subtractive and (field=="local_bounds_mm" or part["profile"]["type"] in ("box","cylinder","polygon")):
            require(same_bounds(box,limit), "Solid extent mismatch: "+part["id"])


def build(doc,pin):
    validate(doc)
    geometry = doc["product_ir"]["geometry"]
    require(geometry["sha256"]==digest({k:v for k,v in geometry.items() if k!="sha256"}),"Geometry identity mismatch")
    inputs = solid_inputs(geometry)
    names = ["checks.json","views.json","model.glb","assembly.step","details.json"]
    _,files,workers,measured = build_solids("/api/v1/cad/profiles","i2p-profile-solids/1",inputs,names)
    report = decode(files["checks.json"])
    require(set(report["bounds_mm"])==set(inputs["parts"]) and report.get("ok") is True,
            "Wrong geometry inventory")
    report["geometry_contract"] = doc["geometry_contract"]
    require("motions" in report and "openings" in report, "Missing motion or opening review")
    motions = report["motions"]
    require(len(motions)==len(inputs["motions"]) and all(
        all(row.get(key)==value for key,value in move.items()) for row,move in zip(motions,inputs["motions"])),
        "Wrong motion review")
    require(sorted(r["part"] for r in report["openings"])==
            sorted(k for k,v in inputs["parts"].items() if "recess" in v), "Wrong opening review")
    report.update(geometry_sha256=geometry["sha256"],solid_service=dict(protocol="i2p-profile-solids/1",
                  workers=workers,input_sha256=digest(inputs),evidence=EVIDENCE,measurements=measured))
    require([r["id"] for r in report["interfaces"]]==sorted(inputs["connections"]),"Wrong interfaces")
    def area(n):
        return type(n) in (int,float) and 0<=n<float("inf")
    for motion in motions:
        gaps = motion.get("end_gaps_mm",{})
        areas = motion.get("end_contact_mm2",{})
        require(set(areas)==set(gaps) and all(area(n) for n in areas.values()),
                "Missing end-contact evidence. Check the Core CAD service")
    for joint in report["interfaces"]:
        require(area(joint.get("contact_mm2")),"Missing contact area. Check the Core CAD service")
        link = geometry["connections"][joint["id"]]
        require(joint["parts"]==link["parts"], "Wrong joint members")
        if "frames" in link.get("fit",{}):
            pose = joint.get("fit",{}).get("orientation",{})
            require(type(pose.get("met")) is bool and pose.get("limit_deg")==link["fit"]["angle_deg"]
                    and (pose["met"] or joint["status"]=="DATUM_FAILED"),"Missing orientation evidence")
        joint["method"] = link["method"]
    members = []
    for key in sorted(inputs["parts"]):
        verify_extents(inputs["parts"][key],measured[key])
        bounds = report["bounds_mm"][key]
        require(same_bounds(bounds,measured[key]["bounds_mm"]), "Wrong CAD review bounds")
        members.append(dict(id=key,origin_mm=dict(zip("xyz",bounds[:3])),
                            size_mm=dict(zip("xyz",[bounds[i+3]-bounds[i] for i in range(3)]))))
    check_step(report,measured,members)
    meshes = check_glb(files["model.glb"],dict(members=members),report,max_bytes=LOCAL_GLB_BYTES,max_triangles=250000)
    review_data(doc,pin,geometry,report,meshes)
    views = projections(files["views.json"])
    require(set(views)=={"Front","Right","Top"}, "Wrong projection inventory")
    svg = drawing(report,views)
    pages = projections(files["details.json"])
    require(set(pages)==set(inputs["parts"]), "Wrong detail inventory")
    for row in report["members"]:
        box = pages[row["id"]]["local_bounds_mm"]
        require(same_bounds(box,measured[row["id"]]["local_bounds_mm"]), "Wrong finished dimensions")
        row["finished_local_mm"] = dimensions([box[i+3]-box[i] for i in range(3)])
    details = detail_sheets(geometry,pages,report)
    glb = files["model.glb"]
    assets = {"geometry.json":encode(geometry),"assembly.step":files["assembly.step"],
              "model.glb":glb,"views.svg":svg,"bom.csv":bom(report),"checks.json":encode(report),
              "index.html":viewer(report,glb,svg,details)}
    assets["details.svg"] = details
    return report,assets


def revision_changes(doc, old, baseline=None):
    """Compare the actual placed parts, separate from goals and derived function counts."""
    geometry = doc["product_ir"]["geometry"]
    previous = (old or {}).get("product_ir",{}).get("geometry")
    if not previous:
        return None
    def changed(section):
        a,b = previous[section],geometry[section]
        return sorted(k for k in a.keys() | b.keys() if a.get(k)!=b.get(k))
    parts = changed("parts")
    affected = sorted(k for k,j in geometry["connections"].items()
                      if set(j["parts"]).intersection(parts) or j!=previous["connections"].get(k))
    changes = dict(parent=doc["parent"],changed_parts=parts,changed_connections=changed("connections"),
                changed_motions=sorted(k for k in {m["id"] for m in previous["motions"]+geometry["motions"]}
                    if [m for m in previous["motions"] if m["id"]==k]!=[m for m in geometry["motions"] if m["id"]==k]),
                affected_connections=affected,affected_operations=sorted(op["id"] for op in geometry["operations"]
                    if set(op["part_ids"]).intersection(parts) or set(op["joints"]).intersection(affected)))
    if baseline:
        changes["previous_functions"] = baseline["function_counts"]
    return changes


def assessment(report):
    """The same revision-bound facts drive the tool, overview and workspace."""
    return dict(scope="PRODUCT_IR_GEOMETRY",status=report["status"],revision_sha256=report["revision_sha256"],
                geometry_sha256=report["geometry_sha256"],findings=report["findings"],
                pending=report["pending"],production_release="NONE",goals=report["goals"],
                prior_goals=(report.get("lineage") or {}).get("prior_goals",[]),
                visual=report["reference"]["visual_acceptance"],source_bound=report["reference"]["source_bound"],
                changes=report.get("revision_changes"))


def summary(report,files):
    return dict(geometry_sha256=report["geometry_sha256"],revision_sha256=report["revision_sha256"],
                revision_changes=report.get("revision_changes"),
                authority=report["authority"],status=report["status"],step_solids=report["step_solids"],
                interference=report["interference"],motions=report["motions"],interfaces=report["interfaces"],goals=report["goals"],
                findings=report.get("findings",[]),openings=report["openings"],
                **{key:report[key] for key in ("storage_litres",) if key in report},
                lineage=report.get("lineage"),reference=report.get("reference"),translation=report.get("translation"),fronts=report.get("fronts",[]),
                covers=report.get("covers",[]),storage=report.get("storage",[]),
                locked_features=report.get("locked_features",{}),
                traces=report.get("traces",[]),function_counts=report.get("function_counts",{}),
                envelope_mm=report["envelope_mm"],pending=report["pending"],files=files)


def generate(store,doc,pin,mode):
    require(doc["product_ir"].get("geometry"),"Promote the selected construction route first")
    receipt = None
    if mode=="files":
        receipt = local_consent.verify(store,pin,doc,review_file(store.folder,doc)[1],"geometry_files")
    if doc.get("parent") and "revision_changes" not in doc:
        # A fresh review can compare an older project without changing its archived revision.
        parent = store.fetch(doc["parent"])
        baseline = None
        if (store.folder/("review-geometry-"+doc["parent"])).exists():
            baseline,_ = local_consent.geometry_report(store.folder,doc["parent"],parent)
        doc = dict(doc,revision_changes=revision_changes(doc,parent,baseline))
    report,assets = build(doc,pin)
    with store.locked():
        require(store.load()[0]==pin,"Geometry revision changed. Resume before retrying.")
        if mode=="files":
            bound = local_consent.verify(store,pin,doc,review_file(store.folder,doc)[1],"geometry_files")
            require(receipt==bound and local_consent.geometry_report(store.folder,pin,doc)[0]==report,
                    "Geometry results changed. Review this revision again")
            atomic(receipt,pin.encode())
        else:
            assets = {k:assets[k] for k in ("index.html","checks.json")}
        return snapshot(store,doc,pin,mode,report,assets)


def snapshot(store,doc,pin,mode,report,assets):
    """Called under the project lock. Only the matching HEAD can expose a staged review."""
    folder = store.folder/("geometry-"+uuid.uuid4().hex)
    folder.mkdir()
    for label,body in assets.items():
        atomic(folder/label,body)
    manifest = dict(revision_sha256=pin,geometry_sha256=report["geometry_sha256"],authority=report["authority"],
                    geometry_contract=doc["geometry_contract"],
                    files={label:sha256(body).hexdigest() for label,body in assets.items()})
    atomic(folder/"manifest.json",encode(manifest))
    atomic(store.folder/(mode+"-geometry-"+pin),encode(dict(folder=folder.name,sha256=digest(manifest))))
    return summary(report,{k:str(folder/k) for k in assets})


def prepare_edit(store,old,doc):
    # An explicit restore intentionally chooses its own baseline and carries no review.
    if not old or not old["product_ir"].get("geometry") or not doc["product_ir"].get("geometry"):
        return
    if "restore_revision" in doc["turn"].get("construction_edit",{}):
        return
    parent = doc["parent"]
    before = None
    if (store.folder/("review-geometry-"+parent)).exists():
        before,_ = local_consent.geometry_report(store.folder,parent,old)
    if not before or "reference" not in before or "locked_features" not in before:
        before,_ = build(old,parent)
    edit = doc["turn"].get("construction_edit",{})
    if "delta_mm" in edit:
        doc["translation"] = translation_baseline(old,doc,before,edit)
    return before


def protect_edit(store,before,doc,pin):
    if before is None:
        return
    after,assets = build(doc,pin)
    edit = doc["turn"].get("construction_edit",{})
    failed = regressions(before,after,reconfigure="front_modes" in edit)
    require(not failed,"Edit rejected. Revision unchanged. Resolve together: "+" / ".join(failed[:10]))
    snapshot(store,doc,pin,"review",after,{k:assets[k] for k in ("index.html","checks.json")})
