"""Check host-provided landmarks against the delivered mesh. No image decoding or recognition."""
from solid_cad import evidence_for
from math import dist
from library import require
from panel_contract import exact, finite, vector


def validate_trace(feature):
    obs = feature["photo_trace"]
    exact(obs, ("size_px","seams_px","handles_px","max_error_ratio"), "photo_trace")
    w,h = vector(obs["size_px"],2,"photo dimensions",1,100000)
    require(all(type(n) is int for n in obs["size_px"]), "Use integer pixel dimensions")
    finite(obs["max_error_ratio"],"proposed deviation as fraction of front height",0,0.25)
    seams,rows = obs["seams_px"],obs["handles_px"]
    counts = feature.get("handle_counts")
    require("seams_mm" in feature and type(seams) is list and len(seams)==feature["count"]+1
            and type(rows) is list and counts is not None and len(rows)==len(counts),
            "Supply handle_counts, seams_mm, photo_trace.seams_px (count + 1) and handles_px (one row per band)")
    for i,line in enumerate(seams):
        x,y,u,v = vector(line,4,"photo seam",0,max(w,h))
        require(x<u<=w and max(y,v)<=h and (i==0 or (y<seams[i-1][1] and v<seams[i-1][3])),
                "Trace visible seams in original pixels from bottom to top, left to right")
    seen = set()
    for i,(row,n) in enumerate(zip(rows,counts)):
        require(type(row) is list and len(row)==n, "Handle points do not match band "+str(i+1))
        a,b = seams[i:i+2]
        poly = [a[:2],a[2:],b[2:],b[:2]]
        for point in row:
            x,y = vector(point,2,"handle pixel",0,max(w,h))
            inside = False
            for (l,s),(r,t) in zip(poly,poly[1:]+poly[:1]):
                if (s>y)!=(t>y) and x<l+(r-l)*(y-s)/(t-s):
                    inside = not inside
            require(inside and (x,y) not in seen, "Duplicate or misplaced handle in band "+str(i+1))
            seen.add((x,y))


def corners(part,triangles):
    # Locate the four authored corners on the final GLB. A missing vertex is not evidence.
    profile = part["profile"]
    if profile["type"]=="bezier":
        w,h,_ = part["size_mm"]
        local = [(x*w,y*h) for x,y in profile["path"][:-1:3]]
    else:
        local = profile.get("points_mm",[])
    if len(local)!=4:
        return None
    points = {point for tri in triangles for point in map(tuple,tri)}
    result = []
    for x,y in local:
        target = [o+x*a+y*b for o,a,b in zip(part["origin_mm"],*part["axes"][:2])]
        near = min(points,key=lambda p:dist(p,target))
        if dist(near,target)>0.05:
            return None
        result.append([near[0],-near[2]])
    return result


def slope(left,right):
    # Screen Y increases downwards. Ignore tiny slopes within 5% of the span.
    dx,dy = right[0]-left[0],right[1]-left[1]
    if abs(dy)<=.05*abs(dx):
        return "LEVEL"
    return "DOWN_RIGHT" if dy>0 else "UP_RIGHT"


def compare_front(trace,obs,geometry,meshes,report):
    parts = geometry["parts"]
    faces = sorted(trace["parts"],key=lambda k:parts[k]["band"]["index"])
    predicted,observed = [],[]
    handles = {r["id"] for r in geometry["feature_inventory"] if r["kind"]=="handle"}
    for i,key in enumerate(faces):
        quad = corners(parts[key],meshes[key])
        if not quad:
            return None
        predicted.extend(quad)
        low,high = obs["seams_px"][i:i+2]
        observed.extend([low[:2],low[2:],high[2:],high[:2]])
    # Uniform scale and translation only. Keep lean, aspect, seam tilt and handedness.
    def frame(points):
        xs,ys = zip(*points)
        return (min(xs)+max(xs))/2,(min(ys)+max(ys))/2,max(ys)-min(ys)
    x,y,h = frame(observed)
    u,v,d = frame(predicted)
    if d<1e-5:
        return None
    for i,key in enumerate(faces):
        ids = {k for j in report["interfaces"] if key in j["parts"] for k in j["parts"]
               if k!=key and handles.intersection(parts[k]["features"])}
        if len(ids)!=len(obs["handles_px"][i]):
            return None
        centers = []
        for k in ids:
            a,_,b,c,_,e = evidence_for(report)["measurements"][k]["bounds_mm"]
            centers.append([(a+c)/2,-(b+e)/2])
        predicted.extend(sorted(centers))
        observed.extend(sorted(obs["handles_px"][i]))
    mapped = [[x+(a-u)*h/d,y+(b-v)*h/d] for a,b in predicted]
    errors = [dist(a,b)/h for a,b in zip(observed,mapped,strict=True)]
    peak = max(errors)
    directions = []
    for i,line in enumerate(obs["seams_px"]):
        # A shared seam is the midpoint between the two visible band edges.
        pairs = []
        if i:
            pairs.append((mapped[4*i-1],mapped[4*i-2]))
        if i<len(faces):
            pairs.append((mapped[4*i],mapped[4*i+1]))
        a,b = [[sum(v)/len(v) for v in zip(*side)] for side in zip(*pairs)]
        photo,model = slope(line[:2],line[2:]),slope(a,b)
        directions.append(dict(seam=i+1,photo=photo,model=model,
            reversed=photo!=model and "LEVEL" not in (photo,model),photo_px=line,projected_px=a+b))
    return dict(directions=directions,feature=trace["feature"],size_px=obs["size_px"],photo_px=observed,projected_px=mapped,
                frame=[h/d,x-u*h/d,y-v*h/d,h],worst_point_index=errors.index(peak),max_distance_px=peak*h,comparison_count=len(errors),
                unique_landmarks=len(set(map(tuple,observed))),max_error_ratio=peak,limit=obs["max_error_ratio"],
                status="DEVIATION" if peak>obs["max_error_ratio"] else "WITHIN_PROPOSED_LIMIT")


def contour_checks(annotations,checks,meshes,report):
    """Compare front envelopes at a shared image scale. Never fit each part separately."""
    frames = [c["frame"] for c in checks if "frame" in c]
    results = []
    for a in annotations:
        visual = a["visual"] or {}
        paths = [p["points_px"] for p in visual.get("paths",[]) if p["kind"]=="OUTER"]
        if not paths:
            continue
        row = dict(feature=a["feature"],parts=a["parts"],scope="ORTHOGRAPHIC_OUTER_ENVELOPE",
                   status="NO_UNIQUE_FRONT_FRAME",limit=visual.get("max_error_ratio"))
        results.append(row)
        if len(frames)==1 and a["parts"]:
            scale,dx,dy,height = frames[0]
            row.update(measure_edges(paths,a["parts"],meshes,scale,dx,dy,height))
        if row["limit"] is not None:
            passed = row.get("max_error_ratio",float("inf"))<=row["limit"] and row.get("matched_rows")==9
            row["status"] = "WITHIN_PROPOSED_LIMIT" if passed else "DEVIATION"
            if not passed:
                report["findings"].append(dict(code="CONTOUR_DEVIATION",feature=a["feature"],parts=a["parts"]))
    return results


def measure_edges(paths,ids,meshes,scale,dx,dy,height):
    photo = [q for path in paths for q in path]
    top,bottom = min(y for x,y in photo),max(y for x,y in photo)
    if bottom-top<1e-6:
        return dict(status="DEGENERATE_MARKS")
    levels = [top+(bottom-top)*(n+.5)/9 for n in range(9)]
    def sample(poly,y):
        for (x,v),(u,w) in zip(poly,poly[1:]+poly[:1]):
            if (v>y)!=(w>y):
                yield x+(u-x)*(y-v)/(w-v)
    edges = [[] for _ in levels]
    lo,hi = float("inf"),-float("inf")
    for key in ids:
        for triangle in meshes[key]:
            poly = [(dx+scale*x,dy-scale*z) for x,_,z in triangle]
            ys = [p[1] for p in poly]
            l,h = min(ys),max(ys)
            lo,hi = min(lo,l),max(hi,h)
            for i,y in enumerate(levels):
                if l<=y<h:
                    edges[i].extend(sample(poly,y))
    errors = [abs(lo-top),abs(hi-bottom)]
    matched = 0
    samples = []
    for y,actual in zip(levels,edges):
        observed = [x for path in paths for x in sample(path,y)]
        def span(xs):
            return [round(min(xs),3),round(max(xs),3)] if xs else None
        samples.append(dict(y=round(y,3),observed_x=span(observed),model_x=span(actual)))
        if observed and actual:
            errors.extend([abs(min(actual)-min(observed)),abs(max(actual)-max(observed))])
            matched += 1
    return dict(status="HOST_REVIEW",matched_rows=matched,sample_rows=len(levels),samples_px=samples,
                max_distance_px=round(max(errors),4),max_error_ratio=max(errors)/height)


def projected_gaps(annotations,checks,meshes):
    """One-sided coverage of host marks. Overlap is not proof of identical outlines."""
    frames = [c["frame"] for c in checks if "frame" in c]
    if len(frames)!=1:
        return []
    scale,dx,dy,height = frames[0]
    def distance(p,tri):
        signs = []
        best = float("inf")
        for a,b in zip(tri,tri[1:]+tri[:1]):
            x,y = b[0]-a[0],b[1]-a[1]
            u,v = p[0]-a[0],p[1]-a[1]
            signs.append(x*v-y*u)
            k = min(1,max(0,(x*u+y*v)/(x*x+y*y or 1)))
            best = min(best,(u-k*x)**2+(v-k*y)**2)
        return 0 if min(signs)>0 or max(signs)<0 else best
    samples = []
    budget = 1500000
    for a in annotations:
        points = [p for line in (a["visual"] or {}).get("paths",[])
                  if line["kind"] in ("EDGE","CENTERLINE","POINT") for p in line["points_px"]]
        if not points or not a["parts"]:
            continue
        work = len(points)*sum(len(meshes[key]) for key in a["parts"])
        if not work or work>budget:
            samples.append(dict(feature=a["feature"],status="UNSAMPLED"))
            continue
        budget -= work
        triangles = [[(dx+scale*x,dy-scale*z) for x,_,z in tri] for key in a["parts"] for tri in meshes[key]]
        gaps = [min(distance(p,t) for t in triangles)**.5 for p in points]
        samples.append(dict(feature=a["feature"],samples=len(points),outside=sum(v>.02*height for v in gaps),
            worst_px=points[gaps.index(max(gaps))],max_gap_px=round(max(gaps),2),max_gap_ratio=max(gaps)/height,
            status="HOST_REVIEW" if max(gaps)>.02*height else "COVERAGE_ONLY"))
    return samples


def visual_risks(ref):
    risks = {}
    def flag(key,reason):
        risks.setdefault(key,[]).append(reason)
    for a in ref["annotations"]:
        if not a["parts"] and a.get("visual"):
            flag(a["feature"],"NO_MODEL_PART")
    for key in ref["unmarked_critical"]:
        flag(key,"NO_OBSERVATION")
    for c in ref["checks"]:
        if not c.get("frame") or c.get("max_error_ratio",0)>.02:
            flag(c["feature"],"REVIEW_LANDMARKS")
        if any(d["photo"]!=d["model"] for d in c.get("directions",[])):
            flag(c["feature"],"SEAM_DIRECTION")
    for c in ref["contours"]:
        if not c.get("sample_rows") or c.get("matched_rows")!=c["sample_rows"]:
            flag(c["feature"],"INCOMPLETE_OUTLINE")
        if c.get("max_error_ratio",0)>.02:
            flag(c["feature"],"OUTLINE_GAP")
    for c in ref.get("coverage",[]):
        if c["status"]!="COVERAGE_ONLY":
            flag(c["feature"],"UNCHECKED_MARKS" if c["status"]=="UNSAMPLED" else "MARK_OUTSIDE_PART")
    return risks


def review_reference(geometry,report,meshes):
    checks = []
    for trace in report["traces"]:
        ref = trace["feature"]
        feature = next(f for f in geometry["feature_inventory"] if f["id"]==ref)
        obs = feature.get("photo_trace")
        result = compare_front(trace,obs,geometry,meshes,report) if obs and trace["aligned"] else None
        status = "UNMEASURABLE" if obs else "MISSING_PHOTO_TRACE"
        checks.append(result or dict(feature=ref,status=status))
        if obs and (not result or result["status"]=="DEVIATION"):
            report["findings"].append(dict(code="REFERENCE_DEVIATION",feature=ref,parts=trace["parts"]))
    annotations = []
    for feature in geometry["feature_inventory"]:
        ids = sorted(k for k,p in geometry["parts"].items() if feature["id"] in p["features"])
        annotations.append(dict(feature=feature["id"],kind=feature["kind"],label=feature["label"],
                                critical=feature["critical"],parts=ids,observed=feature.get("count"),
                                proposal=feature.get("proposal"),visual=feature.get("visual"),
                                relations=feature.get("relations",[]),status="PENDING_HOST_COMPARISON"))
    acceptance = geometry["basis"]["acceptance"]
    contours = contour_checks(annotations,checks,meshes,report)
    for c in checks:
        for row in c.get("directions",[]):
            if row["reversed"]:
                report["findings"].append(dict(code="REVERSED_SEAM",feature=c["feature"],parts=[],seam=row["seam"]))
    for a in annotations:
        if a["critical"] and a["visual"] and not a["parts"]:
            report["findings"].append(dict(code="MISSING_CRITICAL_SHAPE",feature=a["feature"],parts=[]))
    result = dict(annotations=annotations,contours=contours,requirements=acceptance.get("requirements",[]),
                protections=acceptance.get("protect",[]),
                unmarked_critical=[a["feature"] for a in annotations if a["critical"] and not a["visual"]
                                   and not any(c["feature"]==a["feature"] and "photo_px" in c for c in checks)
                                   and not (a["kind"]=="handle" and any(c.get("projected_px") for c in checks))],
                scope="FRONT_LANDMARKS_AND_OUTER_ENVELOPES" if contours else "FRONT_LANDMARKS_ONLY",source_bound=bool(geometry.get("source_sha256")),
                visual_acceptance="PENDING_HOST_COMPARISON",checks=checks,
                coverage=projected_gaps(annotations,checks,meshes))
    result["risks"] = visual_risks(result)
    return result
