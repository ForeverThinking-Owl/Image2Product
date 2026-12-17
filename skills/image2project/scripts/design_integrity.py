"""Compare reference intent with measured geometry before accepting a local edit."""
import re

EPS = 1e-5


def cover_checks(parts, features, bounds, issue):
    """A traced front establishes the XZ datum. Extents screen coverage, not likeness."""
    kinds = {f["id"]:f["kind"] for f in features}
    def linked(part, kind):
        return any(kinds.get(ref)==kind for ref in part["features"])
    bodies = [bounds[k] for k,p in parts.items() if linked(p,"body")]
    covers = []
    for feature in features:
        if not feature.get("seams_mm"):
            continue
        seams = feature["seams_mm"]
        for key,face in parts.items():
            band = face.get("band",{})
            if band.get("feature")!=feature["id"] or band["index"]!=len(seams)-1:
                continue
            x,z,u,v = seams[-1]
            dx = face["origin_mm"][0]-min(x,u,seams[-2][0],seams[-2][2])
            dz = face["origin_mm"][2]-min(seams[-2][1],seams[-2][3])-band["gap_mm"]/2
            front = bounds[key][1]
            back = max([bounds[key][4]]+[b[4] for b in bodies])
            for k,p in parts.items():
                box = bounds[k]
                explicit = p.get("role")=="cover" or linked(p,"cover")
                # A high decorative profile spanning the top seam also needs comparison.
                candidate = linked(p,"decoration") and box[5]>max(z,v)+dz and box[0]<=x+dx+EPS and box[3]>=u+dx-EPS
                if not (explicit or candidate):
                    continue
                gaps = [max(0,box[1]-front),max(0,back-box[4]),max(0,box[0]-x-dx),max(0,u+dx-box[3])]
                missing = max(gaps)>EPS or box[5]<max(z,v)+dz-EPS
                covers.append(dict(part=k,front=key,required_y_mm=[front,back],actual_y_mm=[box[1],box[4]],
                                   uncovered_mm=dict(zip(("front","back","left","right"),gaps)),
                                   status="INCOMPLETE" if missing else "EXTENTS_ONLY"))
                if missing:
                    issue("COVER_SPAN" if explicit else "VERIFY_TOP_PROFILE",[k,key],feature=feature["id"])
    assessed = {row["part"] for row in covers}
    for k,p in parts.items():
        if k not in assessed and (p.get("role")=="cover" or linked(p,"cover")):
            issue("COVER_DATUM_REQUIRED",[k])
    return covers


def storage_checks(geometry, report, usable, values, issue):
    """Use the machined pocket and its moving guide, never guide length as clear depth."""
    parts = geometry["parts"]
    bounds = report["bounds_mm"]
    boxes = []
    for opening in report["openings"]:
        key = opening["part"]
        if "opening_mm" not in opening:
            continue
        moves = [m for m in report["motions"] if key in m["parts"]]
        if len(moves)!=1 or "delta_mm" not in moves[0]:
            continue
        move = moves[0]
        dx,dy,dz = move["delta_mm"]
        if dx or dz:
            continue
        guides = set()
        for j in report["interfaces"]:
            if key in j["parts"]:
                guides.update(set(j["parts"]).intersection(move["parts"])-{key})
        sliders = {k for j in report["interfaces"] if j["id"] in move.get("end_gaps_mm",{})
                   for k in j["parts"] if k in guides}
        box = bounds[key]
        def mount(k):
            b = bounds[k]
            if abs(b[5]-box[2])<=EPS:
                return "UNDER"
            if min(abs(b[3]-box[0]),abs(box[3]-b[0]))<=EPS:
                return "SIDE"
            return "OTHER"
        locations = {mount(k) for k in sliders}
        boxes.append(dict(part=key,opening_mm=opening["opening_mm"],clear_depth_mm=opening["opening_mm"][1],
                          clear_height_mm=opening["depth_mm"],travel_mm=abs(dy),usable=key in usable,
                          guide_parts=sorted(sliders),mount=next(iter(locations)) if len(locations)==1 else "UNVERIFIED",
                          construction="MILLED_POCKET" if parts[key].get("recess") else "UNVERIFIED"))
    if usable and len(usable)==sum(b["usable"] for b in boxes):
        for metric in ("clear_depth_mm","travel_mm"):
            values[metric] = min(b[metric] for b in boxes if b["usable"])
    # Only explicit construction claims are hints. Numerical targets come from structured goals.
    text = geometry["basis"]["acceptance"]["adaptation"]
    match = re.search(r"(?:净深|(?:clear|usable|internal)\s+depth)\s*(?:约|为|of|is|[:：≈])?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)",text,re.I)
    for b in boxes:
        if match and abs(float(match[1])-b["clear_depth_mm"])>EPS:
            issue("VERIFY_DEPTH_CLAIM",[b["part"]],claimed_mm=float(match[1]),actual_mm=b["clear_depth_mm"])
        if re.search(r"侧装(?:式)?滑轨|side[- ]mount(?:ed)? (?:guide|slide)",text,re.I) and b["mount"]=="UNDER":
            issue("VERIFY_GUIDE_CLAIM",[b["part"]],actual=b["mount"])
        if b["construction"]=="MILLED_POCKET" and re.search(r"底板.{0,12}侧板.{0,12}后板|assembled from (?:separate )?panels",text,re.I):
            issue("VERIFY_BOX_CLAIM",[b["part"]],actual=b["construction"])
    return boxes


def regressions(before, after):
    """Protect each passing component, not just totals which can hide a swapped failure."""
    def faults(r):
        errors = set()
        for f in r["findings"]:
            errors.add((f["code"],"/".join(f["parts"]),f.get("joint"),f.get("motion"),f.get("feature"),f.get("goal")))
        for pair in r["interference"]:
            errors.add(("INTERFERENCE","/".join(sorted(pair["parts"]))))
        for motion in r["motions"]:
            if motion["status"] not in ("SAMPLED_CLEAR","SWEPT_BOX_CLEAR"):
                errors.add(("MOTION",motion["id"]))
        return errors
    failed = {" ".join(str(s) for s in entry if s) for entry in faults(after)-faults(before)}
    before_moves = {m["id"]:m for m in before["motions"]}
    for move in after["motions"]:
        prior = before_moves.get(move["id"])
        if prior and prior["status"] in ("SAMPLED_CLEAR","SWEPT_BOX_CLEAR") and (
                not set(prior["parts"])<=set(move["parts"]) or move["steps"]<prior["steps"]):
            failed.add("Preserve motion group and sample coverage "+move["id"])
    for field,key,test in (
        ("motions","id",lambda m:m["status"] in ("SAMPLED_CLEAR","SWEPT_BOX_CLEAR")),
        ("openings","part",lambda o:o["status"]=="OPEN"),
        ("storage","part",lambda b:b["usable"]),
        ("covers","part",lambda c:c["status"]=="EXTENTS_ONLY"),
        ("interfaces","id",lambda j:j.get("contact_mm2",0)>EPS),
        ("goals","id",lambda goal:goal["status"]=="MET")):
        def passed(r):
            return {row[key] for row in r[field] if test(row)}
        failed.update(field+" "+k for k in passed(before)-passed(after))
    for metric in ("storage_count","rimmed_tray_count"):
        if after["function_counts"][metric]<before["function_counts"][metric]:
            failed.add(metric)
    return sorted(failed)
