"""Revision-bound design handoffs. Only registered files enter the external package."""
import csv
from io import BytesIO, StringIO
from pathlib import Path
import tempfile
import zipfile
import zlib
from library import atomic, decode, directory, encode, read, require, sha
from journal import is_digest
from design_checks import intent_at, resume
from open_design import acceptance, relative, versions
from engineering_tools import records, record, pending

from delivery_check import LIMIT, verify_files, verdict, pdf_types, cover, dependencies, package_scope, calculation_scope
from workspace_input import Handoff as words
INVALID = (OSError,ValueError,KeyError,TypeError,IndexError)
PURPOSES = {"scope","source","model","assembly","sections","drawing","machining","bom","hardware",
            "layout","operations","tolerances","connections","sequence","inspection","engineering"}
ROLES = {"fits.json":"tolerances","assembly.step":"assembly","views.svg":"assembly","sections.svg":"sections","drawings.pdf":"drawing",
         "bom.csv":"bom","operations.csv":"operations","connections.csv":"connections","engineering.json":"engineering",
         "inspection-plan.csv":"inspection","materials.html":"layout","assembly.html":"sequence","hardware.csv":"hardware"}


def integrity(saved,row):
    issues,optional,working = [],[],[]
    def verify(name,pin,errors):
        try:
            read(saved.joinpath(*relative(name)),pin)
        except INVALID:
            errors.append(name)
    for name,pin in row["files"].items():
        verify(name,pin,optional if name.startswith("assets/") else issues)
        if name.startswith("design/"):
            path = saved.parents[2]/name
            if path.exists():
                try:
                    read(path,pin)
                except INVALID:
                    working.append(name)
    verify("preview.html",row["preview_sha256"],issues)
    if row.get("package_sha256"):
        try:
            data = decode(read(saved/"documents/receipt.json",row["package_sha256"]))
            for name,pin in data["artifacts"].items():
                verify("documents/"+name,pin,issues)
        except INVALID:
            issues.append("documents/receipt.json")
    return dict(damaged=issues,missing_references=optional,working_changes=working)


def audit(root,meta,doc,saved,row,meshes=None,*,live=False):
    issues = integrity(saved,row)
    try:
        index = records(meta,saved.name)
    except INVALID:
        issues["damaged"].append("evidence/index.json")
        index = {}
    summary = {}
    files = {}
    intent = intent_at(meta,saved,row)
    from mesh_observation import snapshot, mass_properties
    if meshes is None and not issues["damaged"] and (intent.get("checks") or
            any(v.get("method")=="engineering.floor_equilibrium" for v in index.values())):
        meshes = snapshot(saved,row)[0]
    checks = acceptance(saved,row,intent,meshes)
    if issues["missing_references"]:
        checks["reference_comparison"] = "NOT_VERIFIED"
    recheck = pending(meta,doc)
    uniform = None
    for slot,entry in index.items():
        try:
            item = record(root,dict(resume(doc),action="get",slot=slot),verified_files=not issues["damaged"],verified_meshes=meshes)
            body = item["record"]
            if item["applicability"]!="REVISION_BOUND":
                recheck.setdefault(slot,dict(reason="CALCULATION_CHANGED"))
            result = body["receipt"]["result"]
            flags = []
            def risks(obj,path=""):
                if isinstance(obj,dict):
                    for k,v in obj.items():
                        risks(v,path+"/"+k)
                elif isinstance(obj,list):
                    for i,v in enumerate(obj):
                        risks(v,path+"/"+str(i))
                elif (isinstance(obj,str) and obj.upper() in ("CONFLICT","FAIL","FAILED","INCOMPLETE","BLOCKED","UNVERIFIED","UNSTABLE")) or (
                    any(k in path.lower() for k in ("margin","minimum_edge_distance","reserve_n")) and type(obj) in (int,float,str) and str(obj).startswith("-")):
                    flags.append([path,obj])
            risks(result)
            summary[slot] = dict(recomputed_from=body.get("recomputed_from"),applicability=item["applicability"],use=body.get("use","operating"),exclusion=body.get("exclusion"),id=item["id"],method=entry["method"],targets=body["targets"],
                geometry_inputs=body.get("geometry_inputs",{}),
                inputs_origin=body["inputs_origin"],dependencies=body.get("dependencies",[]),flags=flags[:100],
                scope=body["receipt"].get("assumptions",[]))
            if entry["method"]=="engineering.floor_equilibrium":
                if uniform is None:
                    uniform = mass_properties(meshes or snapshot(saved,row)[0])
                inputs = body["inputs"]
                summary[slot].update(revision=row["revision"],frame="exported XYZ mm",
                    input_sha256=sha(encode(inputs)),support_points=inputs["supports"],
                    friction_coefficient=inputs["friction_coefficient"],uniform_density_diagnostic=uniform,
                    center_of_mass_mm=result["center_of_mass_mm"],load_cases=result["load_cases"],
                    loads=inputs["load_cases"],scope=result["scope"],
                    mass_basis="BOUND_ESTIMATE" if "bodies" in body["geometry_inputs"] else "ASSUMPTION",
                    limitation="Declared supports and static loads only. No anchor capacity or physical qualification.")
            files["evidence/"+item["id"]+".json"] = encode(body)
        except INVALID:
            issues["damaged"].append("evidence/"+slot)
    report = dict(issues,native_documents=bool(row.get('package_sha256')),checks=checks,calculations=summary,recheck=recheck,
                  revision=row["revision"],revision_sha256=saved.name,project_id=doc["project_id"],
                  physical_inspection="NOT_ASSESSED",production_release="NONE",machine_execution="DISABLED")
    if row.get("package_sha256") and not issues["damaged"]:
        receipt = decode(read(saved/"documents/receipt.json",row["package_sha256"]))
        digest = receipt["artifacts"].get("fits.json")
        if digest:
            fits = decode(read(saved/"documents/fits.json",digest))
            if (fits["revision"]!=row["revision"] or fits["model_sha256"]!=row["files"]["outputs/"+row["model"]]
                    or fits["input_sha256"]!=row["files"]["design/"+row["source"]]):
                report["damaged"].append("documents/fits.json")
            report["fits"] = dict(status=fits["status"],revision_sha256=saved.name,sha256=digest,
                                  pending=[r["id"] for r in fits["records"] if r["status"]!="WITHIN_LIMITS"])
        else:
            report["fits"] = dict(status="UNVERIFIED")
    if row.get("changes"):
        report["changes"] = dict(row["changes"],recomputed=[k for k,v in summary.items() if v.get("recomputed_from")],
                                 pending=sorted(recheck))
    report["verdict"] = verdict(report)
    if live:
        report["geometry_scope"] = measurement_scope(intent,checks,row,meshes)
    return report,files


def index(meta,pin):
    path = meta/"handoffs"/pin/"index.json"
    return decode(read(path,limit=1024*1024)) if path.exists() else dict(entries=[],requests={})


def archive_files(raw):
    try:
        with zipfile.ZipFile(BytesIO(raw)) as archive:
            entries = archive.infolist()
            require(len(entries)<=4096 and sum(e.file_size for e in entries)<=LIMIT,"BUNDLE_LIMIT")
            names = set()
            files = {}
            for e in entries:
                name = e.filename
                if e.is_dir():
                    relative(name.rstrip("/"))
                    continue
                relative(name)
                require(name.casefold() not in names and not e.flag_bits&1,"DUPLICATE_OR_ENCRYPTED")
                names.add(name.casefold())
                files[name] = archive.read(e)
            return files
    except (zipfile.BadZipFile,RuntimeError,NotImplementedError,zlib.error,EOFError) as exc:
        raise ValueError("UNREADABLE_BUNDLE") from exc


def copy_files(folder,name):
    path = folder.joinpath(*relative(name))
    if not path.is_dir():
        raw = read(path,limit=LIMIT)
        return archive_files(raw),sha(raw)
    require(path.resolve()==path,"INVALID_FOLDER")
    files = {}
    remaining = LIMIT
    for child in path.rglob("*"):
        require(child.resolve()==child,"INVALID_COPY_PATH")
        if child.is_dir():
            continue
        require(len(files)<4096,"BUNDLE_LIMIT")
        key = child.relative_to(path).as_posix()
        relative(key)
        files[key] = read(child,limit=remaining)
        remaining -= len(files[key])
    return files,None


def check_copy(folder,name,current,delivery):
    files,digest = copy_files(folder,name)
    check = verify_files(files,current)
    status = "CONTENTS_MATCH" if check["verified"] else "INVALID_COPY"
    if digest is not None:
        identical = current is not None and digest==delivery["zip_sha256"]
        check.update(zip_sha256=digest,byte_identical=identical)
        if check["verified"]:
            status = "EXACT_ZIP" if identical else "REPACKED"
    return dict(check,name=name,status=status)


def inspect(meta,saved,row,entry,*,check=False):
    pin = entry["handoff_sha256"]
    require(is_digest(pin),"INVALID_HANDOFF")
    base = directory(directory(directory(meta,"handoffs"),saved.name),pin)
    raw = read(base/"manifest.json",pin)
    data = decode(raw)
    require(data["revision_sha256"]==saved.name and data["project_id"]==row["project_id"],"MIXED_HANDOFF")
    bundle = read(base/"design.zip",entry["zip_sha256"],limit=LIMIT)
    files = archive_files(bundle)
    require(len(files)==len(data["items"])+1 and files.get("manifest.json")==raw,"BAD_BUNDLE")
    for key,item in data["items"].items():
        require(key in files and sha(files[key])==item["sha256"],"DAMAGED "+key)
    if check:
        return data,base,verify_files(files,data) if "verdict" in data else dict(verified=False,issues=["LEGACY_UNVERIFIED"])
    return data,base



def state(meta,saved,row):
    idx = index(meta,saved.name)
    if not idx["entries"]:
        return None
    entry = idx["entries"][-1]
    data,base,validation = inspect(meta,saved,row,entry,check=True)
    stale = (data["checks"]["intent_sha256"]!=sha(encode(intent_at(meta,saved,row))) or
             data["evidence_sha256"]!=sha(encode(records(meta,saved.name))))
    status = "STALE" if stale else "CONFIRMED" if entry.get("confirmation") else "DRAFT"
    if not validation["verified"] and "verdict" in data:
        status = "DAMAGED"
    details = package_scope(data) if validation["verified"] and not stale else None
    return dict(status=status,package_scope=details,verdict=data.get("verdict"),package_check=validation,handoff_sha256=entry["handoff_sha256"],zip_sha256=entry["zip_sha256"],
                folder=str(base),completeness=data["completeness"],gaps=data["gaps"],host_files=data["host_files"],
                recheck=list(data["recheck"]),risks={k:v["flags"] for k,v in data["calculations"].items() if v["flags"]},
                history=[dict(handoff_sha256=e["handoff_sha256"],confirmed=bool(e.get("confirmation"))) for e in idx["entries"]])


def check_table(raw,name,targets,parts,expected,native=None):
    """Bind supported HOST columns without changing their data or the attachment."""
    reader = csv.reader(StringIO(raw.decode("utf-8-sig"),newline=""),strict=True)
    reasons = set()
    try:
        header = [s.strip().lower() for s in next(reader,[])]
        aliases = {"part_id":"part",words.PART:"part",words.DRAWING:"drawing",words.NATIVE_DRAWING:"drawing",words.REVISION:"revision"}
        if words.NATIVE_DRAWING in header and not {"part","part_id",words.PART}.intersection(header):
            aliases.update({words.NUMBER:"part",words.PANEL:"part"})
        fields = [aliases.get(key,key) for key in header]
        require(fields and all(fields) and len(set(fields))==len(fields),
                f"INVALID_TABLE {name} line=1 expected=unique_columns actual={header!r}")
        # Chinese BOM labels alone may name a group, consumable or page.
        bind = "part" in fields and (words.PART not in header or "drawing" in fields)
        if not bind:
            reasons.add("UNBOUND_PART_TABLE")
        elif "drawing" not in fields:
            reasons.add("NO_DRAWING_COLUMN")
        required = set(fields).intersection({"drawing",*expected})
        if bind:
            required.add("part")
        if "design_sha256" in fields and expected["design_sha256"] is None:
            reasons.add("NO_DESIGN_DIGEST")
        any_rows = False
        allowed = set(targets)
        while True:
            line = reader.line_num+1
            values = next(reader,None)
            if values is None:
                break
            if not values:
                continue
            any_rows = True
            cells = dict(zip(fields,values))
            part = cells.get("part","") if bind else ""
            where = f"{name} line={line} part={part!r}"
            require(len(values)==len(fields),
                    f"INVALID_TABLE_ROW {where} expected={len(fields)} actual={len(values)}")
            for key in required:
                require(cells[key].strip(),f"INVALID_TABLE_ROW {where} expected={key} actual={cells[key]!r}")
            if bind:
                if part not in allowed or part not in parts:
                    raise ValueError(f"TABLE_PART_MISMATCH {where} expected={targets!r} actual={part!r}")
                if native and part in native:
                    for field in ("quantity","local_x_mm","local_y_mm","base_z_mm","finished_u_mm",
                                  "finished_v_mm","finished_n_mm","core_u_mm"):
                        if field in cells and field in native[part]:
                            require(float(cells[field])==float(native[part][field]),
                                    f"TABLE_VALUE_MISMATCH {where} {field}")
                if "drawing" in cells:
                    drawing = parts[part].get("drawing")
                    if drawing:
                        require(cells["drawing"]==drawing,
                                f"TABLE_DRAWING_MISMATCH {where} expected={drawing!r} actual={cells['drawing']!r}")
                    else:
                        reasons.add("NO_NATIVE_DRAWING "+part)
            for key,value in expected.items():
                if key in cells and value is not None:
                    code = "STALE_DESIGN_TABLE" if key=="design_sha256" else "STALE_TABLE"
                    require(cells[key]==value,f"{code} {where} {key} expected={value!r} actual={cells[key]!r}")
        require(any_rows,f"INVALID_TABLE_ROW {name} line=2 expected=data actual=empty")
    except csv.Error as exc:
        raise ValueError(f"INVALID_TABLE_ROW {name} line={reader.line_num} {exc}") from exc
    return sorted(reasons)


def build(root,folder,meta,doc,saved,row,request,base):
    from process_checks import check
    result,evidence = audit(root,meta,doc,saved,row)
    require(not result["damaged"],"DAMAGED "+str(result["damaged"])[:500])
    scope = request.get("scope","")
    require(isinstance(scope,str) and scope.strip(),"DECLARE_DESIGN_SCOPE")
    items,contents,used = {},{},set()
    names = {p["drawing"]:k for k,p in row.get("parts",{}).items() if p.get("drawing")}
    model = row["files"]["outputs/"+row["model"]]
    def add(key,raw,origin,purpose,targets=(),dependencies=None):
        relative(key)
        require(key.casefold() not in used and raw and len(raw)+sum(map(len,contents.values()))<LIMIT-1024*1024,
                "DUPLICATE_OR_OVERSIZE "+key)
        used.add(key.casefold())
        contents[key] = raw
        items[key] = dict(sha256=sha(raw),origin=origin,purpose=purpose,parts=list(targets),
                          dependencies=dependencies or {"model":model},verification="BYTES_ONLY" if origin=="HOST" else "HASH_CHECKED")
    for name,pin in row["files"].items():
        if name.startswith(("design/","outputs/")):
            add(name,read(saved/name,pin),"SNAPSHOT","source" if name.startswith("design/") else "model")
    if evidence:
        add("evidence/index.json",encode(records(meta,saved.name)),"CALCULATION","engineering")
    for name,raw in evidence.items():
        add(name,raw,"CALCULATION","engineering")
    geo,cad = {},{}
    if row.get("package_sha256"):
        native = saved/"documents"
        manifest = decode(read(native/"receipt.json",row["package_sha256"]))
        add("documents/receipt.json",read(native/"receipt.json",row["package_sha256"]),"NATIVE","support")
        for name,digest in manifest["artifacts"].items():
            raw = read(native/name,digest)
            add("documents/"+name,raw,"NATIVE","machining" if name.endswith(".dxf") else ROLES.get(name,"support"))
            if Path(name).stem in names and name.endswith((".dxf",".svg")):
                key = names[Path(name).stem]
                alias = f"parts/{key}-R{row['revision']}-{saved.name[:12]}{Path(name).suffix}"
                add(alias,raw,"NATIVE","machining" if name.endswith(".dxf") else "drawing",[key])
        if row.get("method")=="profile.design":
            geo = decode(contents["documents/geometry.json"])
            cad = decode(contents["documents/engineering.json"])["cad"]
    plan = request.get("process",{})
    result["process"] = check(plan,row.get("parts",{}),geo,cad)
    if plan:
        add("process.json",encode(plan),"HOST","process")
    old = set()
    for older,prior in list(versions(meta,doc))[1:]:
        if prior.get("package_sha256"):
            pins = decode(read(older/"documents/receipt.json",prior["package_sha256"]))["artifacts"]
            old.update(pins.values())
        old.update(pin for name,pin in prior["files"].items() if name.startswith("outputs/"))
        for entry in index(meta,older.name)["entries"]:
            data,_ = inspect(meta,older,prior,entry)
            old.update(it["sha256"] for it in data["items"].values() if it["origin"]=="HOST")
    attachments = request.get("attachments",[])
    require(type(attachments) is list and len(attachments)<=128,"INVALID_ATTACHMENTS")
    expected = dict(revision=str(row["revision"]),revision_sha256=saved.name,model_sha256=model,
                    design_sha256=decode(contents["documents/status.json"])["design_sha256"]
                    if "documents/status.json" in contents else None)
    from revision_review import table
    native_bom = {r["part"]:r for r in table(contents.get("documents/bom.csv",b""))
                  if r.get("part") and r.get("category","PANEL")=="PANEL"}
    for item in attachments:
        name = item["name"]
        path = (folder/"outputs").joinpath(*relative(name))
        targets = item["parts"]
        require(type(targets) is list and set(targets)<=row.get("parts",{}).keys() and
                item["purpose"] in PURPOSES|{"note","process"} and item["revision_sha256"]==saved.name
                and is_digest(item["sha256"]),"WRONG_ATTACHMENT "+name)
        raw = read(path,item["sha256"])
        require(item["sha256"] not in old,"PRIOR_ATTACHMENT_REQUIRES_NEW_EVIDENCE "+name)
        deps = item.get("dependencies",{})
        require(type(deps) is dict and all(row["files"].get(k)==v and is_digest(v) for k,v in deps.items()),"STALE_DEPENDENCY")
        review = check_table(raw,name,targets,row.get("parts",{}),expected,native_bom) if name.lower().endswith(".csv") else []
        if name.lower().endswith(".dxf") and names:
            require(len(targets)==1,"IDENTIFY_DRAWING_PART")
            part = targets[0]
            code = row["parts"][part]["drawing"]
            require(sha(raw)==items["documents/"+code+".dxf"]["sha256"],"DRAWING_VERSION_MISMATCH "+part)
        add("host/"+name,raw,"HOST",item["purpose"],targets,dict(deps,model=model))
        if review:
            items["host/"+name]["review"] = review
    result["pdf"] = pdf_types(contents.get("documents/drawings.pdf"))
    coverage = {x["purpose"] for x in items.values()}|{"scope"}
    if result["calculations"]:
        coverage.add("engineering")
    exclusions = request.get("not_applicable",{})
    require(type(exclusions) is dict and exclusions.keys()<=PURPOSES-coverage-{"model","source","engineering","bom","drawing"}
            and all(type(v) is str and v.strip() for v in exclusions.values()),"EXPLAIN_EACH_EXCLUSION")
    result["not_applicable"] = exclusions
    gaps = ["MISSING "+k for k in sorted(PURPOSES-coverage-exclusions.keys())]
    gaps.extend(result["verdict"]["blockers"])
    gaps.extend(dependencies(contents))
    if row.get("method")=="profile.design":
        gaps.extend("PDF_NOT_VERIFIED "+k for k,v in result["pdf"].items() if not v and k!="unknown")
    gaps.extend("REVIEW_BOUNDARY "+slot for slot,v in result["calculations"].items() if v["use"]=="excluded_boundary")
    gaps.extend("REVIEW_EXCLUSION "+k for k in exclusions)
    gaps.extend("REVIEW "+k for k,v in items.items() if v["origin"]=="HOST")
    gaps.extend("RECHECK "+k for k in result["recheck"])
    gaps.extend(result["process"]["issues"])
    fits = result["process"]["fits"]
    if fits["status"]=="UNVERIFIED" and (fits["records"] or not result.get("fits")):
        gaps.append("FITS UNVERIFIED")
    for reason,ids in result["process"]["review"].items():
        gaps.append("REVIEW "+reason+" "+", ".join(ids))
    for key,item in items.items():
        gaps.extend("REVIEW "+reason+" "+key for reason in item.get("review",[]))
    if any(check.get("basis")=="DECLARED_TAG" for check in result["checks"]["checks"].values()):
        gaps.append("REVIEW_DECLARED_FEATURES")
    if result["checks"]["status"] in ("FAIL","REVIEW"):
        gaps.append("CHECK_REQUIREMENTS")
    result.update(scope=scope,unit=row["unit"],model_sha256=model,items=items,host_files=len(attachments),
                  part_map=row.get("parts",{}),part_basis=row.get("part_basis","UNASSIGNED"),
                  engineering="REVIEW_REQUIRED",completeness="DISCUSSION_ONLY" if gaps else "FILES_VERIFIED",
                  evidence_sha256=sha(encode(records(meta,saved.name))),gaps=gaps)
    result["verdict"] = verdict(result)
    result["engineering"] = result["verdict"]["engineering"]
    add("index.html",cover(result),"REVIEW","summary")
    raw = encode(result)
    require(len(raw)<=8*1024*1024,"HANDOFF_MANIFEST_LIMIT")
    pin = sha(raw)
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        stage = directory(Path(tmp),"stage",True)
        atomic(stage/"manifest.json",raw)
        with zipfile.ZipFile(stage/"design.zip","w",zipfile.ZIP_DEFLATED) as bundle:
            for key,data in dict(contents,**{"manifest.json":raw}).items():
                bundle.writestr(zipfile.ZipInfo(key),data,compress_type=zipfile.ZIP_DEFLATED)
        payload = read(stage/"design.zip",limit=LIMIT)
        validation = verify_files(archive_files(payload),result)
        require(validation["verified"],"INVALID_DELIVERY "+str(validation)[:600])
        digest = sha(payload)
        if not (base/pin).exists():
            stage.rename(base/pin)
    entry = dict(handoff_sha256=pin,zip_sha256=digest)
    inspect(meta,saved,row,entry)
    return entry


def measurement_scope(intent,checks,row,meshes):
    from mesh_observation import ray, unit
    probes = {}
    owners = {m:key for key,part in row.get("parts",{}).items() for m in part["meshes"]}
    for name,spec in intent.get("checks",{}).items():
        observed = checks.get("checks",{}).get(name,{})
        probe = {k:spec[k] for k in ("kind","part","parts","side","direction","origin_mm","feature") if k in spec}
        probe.update({k:observed[k] for k in ("status","reason","actual","expected","value","basis") if k in observed})
        if spec["kind"]=="gap":
            probe["scope"] = "FIRST_HITS_ON_ONE_LINE"
            probe["hits"] = [{k:hit[k] for k in ("part","point_mm","distance_mm")}
                             for hit in observed.get("hits",[])]
            # Evaluation stops at the first failed side. Show both rays without changing its decision.
            if meshes and observed.get("status")=="REVIEW":
                axis = unit(spec["direction"])
                for sign in (-1,1):
                    hits = ray(meshes,spec["origin_mm"],[sign*x for x in axis])["hits"]
                    if not hits:
                        probe["hits"].append(None)
                        continue
                    hit = hits[0]
                    mesh = hit["pick"]["mesh"]
                    probe["hits"].append(dict(mesh=mesh,part=owners.get(mesh),point_mm=hit["point_mm"],
                                              distance_mm=hit["distance_mm"]))
        elif spec["kind"]=="position":
            probe["scope"] = "PROJECTION_EXTREMUM_ONLY"
        probes[name] = probe
    return dict(declared=len(probes),probes=probes,change_reason=intent.get("reason"),
                limitation="Check each support and usable opening separately. Recheck original claims after moving a probe.")


def review(root,meta,doc,saved,row,meshes=None):
    """Keep the immutable package distinct from the current revision's live decision."""
    report = audit(root,meta,doc,saved,row,meshes,live=True)[0]
    try:
        delivery = state(meta,saved,row)
    except INVALID:
        delivery = dict(status="DAMAGED")
    if delivery and delivery["status"]=="DAMAGED":
        report["damaged"].append("handoff")
    live = verdict(report)
    if delivery:
        original = delivery.get("verdict")
        if report["damaged"]:
            delivery["status"] = "DAMAGED"
        elif delivery["status"] in ("DRAFT","CONFIRMED"):
            if (not original or report["recheck"] or not delivery["package_check"]["verified"] or
                    any(original.get(k)!=live[k] for k in ("critical_failures","requirements","reference","integrity"))
                    or not set(live["blockers"])<=set(original["blockers"])):
                delivery["status"] = "STALE"
            else:
                live = original
        if delivery["status"] in ("DAMAGED","STALE"):
            live = dict(live,documents=delivery["status"],next_action="REPAIR_EVIDENCE" if report["damaged"]
                        else "REBUILD_PACKAGE",blockers=[*live["blockers"],delivery["status"]+"_HANDOFF"])
            delivery["verdict"] = live
    current = delivery and delivery["status"] in ("DRAFT","CONFIRMED")
    if delivery and not current:
        delivery.pop("package_scope",None)
    package = delivery["package_scope"] if current else None
    report["verdict"] = dict(live,copy_status="NOT_VERIFIED",
        coverage=dict(geometry=report.pop("geometry_scope"),calculations=calculation_scope(report),
                      package_status=delivery["status"] if delivery else "NOT_PACKAGED",package=package))
    report["review_state"] = ("DAMAGED" if report["damaged"] else "PREVIEW_ONLY" if not delivery else
                              "DESIGN_REVIEWED" if delivery["status"]=="CONFIRMED" else delivery["status"])
    return report,delivery


def execute(root,folder,meta,doc,args):
    request = args["handoff"]
    action = request["action"]
    require(doc["head"],"CAPTURE_A_MODEL_FIRST")
    saved,row = next(versions(meta,doc))
    result = dict(ok=True,guide=dict(resume=resume(doc)),production_release="NONE")
    if action=="verify":
        require(set(request)<={"action","copy"},"INVALID_VERIFY_FIELDS")
        report,delivery = review(root,meta,doc,saved,row)
        result.update(verification=report,handoff=delivery,review_state=report["review_state"],verdict=report["verdict"])
        if "copy" in request:
            current = None
            if delivery and delivery.get("status") in ("DRAFT","CONFIRMED") and delivery["package_check"]["verified"] and not report["damaged"] and not report["recheck"]:
                current,_ = inspect(meta,saved,row,index(meta,saved.name)["entries"][-1])
            check = check_copy(folder/"outputs",request["copy"],current,delivery)
            result["verdict"]["copy_status"] = check["status"]
            result["copy_check"] = check
            # The receipt is local display metadata, never part of the checked archive.
            atomic(meta/"last-copy.json",encode(dict(project_id=doc["project_id"],revision=saved.name,
                   name=request["copy"],handoff=(delivery or {}).get("handoff_sha256"),
                   digest=check["contents_sha256"])))
            if not check["verified"]:
                report["verdict"] = result["verdict"] = dict(result["verdict"],documents="INVALID_COPY",
                    blockers=["VERIFY_ACTUAL_COPY",*result["verdict"]["blockers"]],next_action="REBUILD_PACKAGE")
        return result
    if action=="backup":
        from project_archive import backup
        return dict(result,**backup(root,folder,meta,doc,request))
    token = args.get("request_id")
    require(token and action in ("prepare","confirm"),"USE_HANDOFF_ACTION_AND_REQUEST_ID")
    idx = index(meta,saved.name)
    key = sha(encode(args))
    if token in idx["requests"]:
        require(idx["requests"][token]["request"]==key,"REQUEST_ID_CONFLICT")
        previous = idx["requests"][token]["handoff_sha256"]
        require(idx["entries"][-1]["handoff_sha256"]==previous,"SUPERSEDED_HANDOFF_REQUEST")
        report,delivery = review(root,meta,doc,saved,row)
        return dict(result,replayed=previous,handoff=delivery,verdict=report["verdict"])
    base = directory(directory(meta,"handoffs",True),saved.name,True)
    if action=="prepare":
        require(set(request)<={"action","scope","process","attachments","not_applicable"},"INVALID_HANDOFF_FIELDS")
        entry = build(root,folder,meta,doc,saved,row,request,base)
        require(not any(e["handoff_sha256"]==entry["handoff_sha256"] for e in idx["entries"]),"UNCHANGED_HANDOFF")
        idx["entries"].append(entry)
    else:
        require(idx["entries"] and request.get("user_confirmed") is True,"CONFIRM_REVIEWED_DESIGN_ONLY")
        entry = idx["entries"][-1]
        report,delivery = review(root,meta,doc,saved,row)
        require(request["handoff_sha256"]==entry["handoff_sha256"] and delivery["status"]=="DRAFT",
                "STALE_OR_ALREADY_CONFIRMED")
        require(delivery["package_check"]["verified"],"REVERIFY_CURRENT_PACKAGE")
        require(not report["damaged"] and report["checks"]["status"] not in ("FAIL","REVIEW")
                and not report["recheck"],"RESOLVE_REQUIREMENTS_OR_DAMAGED_EVIDENCE")
        require(not inspect(meta,saved,row,entry)[0]["process"]["issues"],"RESOLVE_PROCESS_DISCREPANCIES")
        # Acknowledging an adverse result cannot clear its blockers or release production.
        entry["confirmation"] = dict(request=key,scope="DESIGN_REVIEW_ONLY",revision_sha256=saved.name)
    idx["requests"][token] = dict(request=key,handoff_sha256=entry["handoff_sha256"])
    require(len(encode(idx))<=1024*1024,"HANDOFF_LIMIT")
    atomic(base/"index.json",encode(idx))
    report,delivery = review(root,meta,doc,saved,row)
    return dict(result,handoff=delivery,verdict=report["verdict"])


def last_copy(meta,saved,row,delivery):
    path = meta/"last-copy.json"
    if not path.exists():
        return None
    ref = None
    try:
        ref = decode(read(path,limit=8192))
        if ref["revision"]!=saved.name or ref["project_id"]!=row["project_id"]:
            return None
        files,_ = copy_files(meta.parent/"outputs",ref["name"])
        expected = None
        if (delivery and delivery["status"] in ("DRAFT","CONFIRMED")
                and delivery["handoff_sha256"]==ref["handoff"]):
            expected,_ = inspect(meta,saved,row,index(meta,saved.name)["entries"][-1])
        check = verify_files(files,expected)
        return dict(name=ref["name"],links=check["links"],broken=check["broken_count"],
                    digest=check["contents_sha256"],valid=check["verified"] and check["contents_sha256"]==ref["digest"])
    except (KeyError, TypeError, ValueError, OSError, AttributeError, IndexError):
        return dict(valid=False,name=ref.get("name") if isinstance(ref,dict) else None)
