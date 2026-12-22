"""Local engineering boundary. The only executable operations come from the registry."""
from pathlib import Path
import sys
import tempfile

if __name__=="__main__":
    sys.path.insert(0,str(Path(__file__).resolve().parent))

import calculations
import toolbox
from journal import is_digest, project_lock
from library import atomic, decode, directory, encode, read, require, sha
from open_design import load, versions
from design_checks import guard


def current(root,args):
    folder,meta,doc = load(root,args["project_id"])
    guard(doc,args,args.get("action") not in ("list","get"))
    return folder,meta,doc


def measured(meshes,observed,binding,targets,parts):
    from mesh_observation import measure
    require(type(binding) is dict,"INVALID_GEOMETRY_BINDING")
    if set(binding)=={"picks"}:
        points = binding["picks"]
        allowed = {m for k in targets for m in parts.get(k,{}).get("meshes",[k])}
        require(len(points)==2 and all(p["mesh"] in allowed for p in points),"EXPECTED_TWO_TARGET_PICKS")
        return measure(meshes,points)["distance_mm"]
    require(set(binding)=={"mesh","axis"} and binding["mesh"] in targets and
            binding["axis"] in ("x","y","z"),"INVALID_EXTENT_BINDING")
    key = binding["mesh"]
    i = "xyz".index(binding["axis"])
    if key=="model":
        return observed["dimensions_mm"][i]
    from open_mesh import bounds
    box = bounds(p for name in parts.get(key,{}).get("meshes",[key]) for triangle in meshes[name] for p in triangle)
    return box[i+3]-box[i]


def records(meta,pin):
    """Only summaries are visible in the workspace. A slot identifies one calculation purpose."""
    if not (meta/"evidence").exists():
        return {}
    parent = directory(meta,"evidence")
    if not (parent/pin).exists():
        return {}
    return decode(read(directory(parent,pin)/"index.json",limit=1024*1024)) if (parent/pin/"index.json").exists() else {}


def pending(meta,doc):
    """No prior slot certifies the new design, even if its model envelope did not change."""
    tasks = {}
    seen = set()
    if not (meta/"evidence").exists():
        return tasks
    for saved,row in versions(meta,doc):
        try:
            index = records(meta,saved.name)
        except (OSError,ValueError):
            tasks["index:"+saved.name[:12]] = dict(reason="UNREADABLE_INDEX")
            continue
        for slot,ref in index.items():
            if slot in seen:
                continue
            seen.add(slot)
            try:
                require(is_digest(ref["id"]))
                path = meta/"evidence"/saved.name/(ref["id"]+".json")
                body = decode(read(path,ref["id"],limit=12*1024*1024))
                require(body["slot"]==slot and body["revision_sha256"]==saved.name)
                if saved.name==doc["head"] and body["engine_sha256"]==calculations.implementation_id():
                    continue
                tasks[slot] = dict(reason="REVISION_CHANGED" if saved.name!=doc["head"] else "ENGINE_CHANGED",
                    revision=row["revision"],method=ref["method"],targets=body["targets"],
                    origins=body["inputs_origin"],geometry_inputs=body["geometry_inputs"],
                    dependencies=body.get("dependencies",[]))
            except (OSError,ValueError,KeyError,TypeError):
                tasks[slot] = dict(reason="MISSING_OR_DAMAGED_EVIDENCE",revision=row["revision"])
    return tasks


def record(root,args,*,verified_files=False,verified_meshes=None):
    from mesh_observation import snapshot
    _,meta,doc = current(root,args)
    action = args.get("action")
    common = {"action","project_id","expected_revision","expected_revision_sha256"}
    revision = args.get("revision",doc["revision"])
    require(type(revision) is int and 1<=revision<=doc["revision"],"CAPTURE_A_MODEL_FIRST")
    saved,row = next(pair for pair in versions(meta,doc) if pair[1]["revision"]==revision)
    pin = saved.name
    if action!='get' or not verified_files:
        meshes,_,observed = snapshot(saved,row)
    status = "HISTORICAL" if pin!=doc["head"] else "REVISION_BOUND"
    result = dict(project_id=doc["project_id"],revision=revision,revision_sha256=pin,
                  applicability=status,engineering_status="NOT_EVALUATED")
    if action in ("list","get"):
        require(set(args)<=common|{"revision","slot"},"INVALID_EVIDENCE_READ")
        index = records(meta,pin)
        if action=="list":
            return dict(result,records=index,verification="INDEX_ONLY",recheck=pending(meta,doc))
        ref = index.get(args.get("slot"))
        require(ref and is_digest(ref["id"]),"UNKNOWN_EVIDENCE_SLOT")
        body = decode(read(meta/"evidence"/pin/(ref["id"]+".json"),ref["id"],limit=12*1024*1024))
        require(body["revision_sha256"]==pin and body["slot"]==args["slot"]
                and body["project_id"]==doc["project_id"] and body["revision"]==revision
                and body["model_sha256"]==row["files"]["outputs/"+row["model"]]
                and body["receipt"]["algorithm"]==ref["method"]
                and body["receipt"]["result_sha256"]==ref["result_sha256"],"WRONG_EVIDENCE")
        if pin==doc["head"]:
            try:
                fresh = toolbox.receipt(ref["method"],body["inputs"])
                binding = body.get("geometry_inputs",{}).get("bodies")
                if binding:
                    from mesh_observation import floor_bodies
                    current_meshes = (verified_meshes or snapshot(saved,row)[0]) if verified_files else meshes
                    if floor_bodies(current_meshes,row.get("parts",{}),body["targets"],binding)!=body["inputs"]["bodies"]:
                        fresh = None
            except (calculations.CalculationError,ValueError,KeyError,TypeError):
                fresh = None
            if fresh!=body["receipt"] or body["engine_sha256"]!=calculations.implementation_id():
                result["applicability"] = "RECALCULATION_REQUIRED"
        return dict(result,id=ref["id"],record=body)
    require(action=="save" and set(args)<=common|{"slot","method","targets","inputs","inputs_origin",
            "geometry_inputs","previous_id","dependencies","use","exclusion"},"INVALID_EVIDENCE_WRITE")
    evidence = calculate(args,row,pin,meshes,observed,result)
    slot,method = args["slot"],args["method"]
    receipt,origins = evidence["receipt"],evidence["inputs_origin"]
    body = encode(evidence)
    require(len(body)<=12*1024*1024,"EVIDENCE_TOO_LARGE")
    key = sha(body)
    with project_lock(meta/"lock"):
        current(root,args)
        index = records(meta,pin)
        prior = index.get(slot,{}).get("id")
        if prior!=key:
            require(prior==args.get("previous_id"),"READ_SLOT_AND_SUPPLY_PREVIOUS_ID")
            require(prior or len(index)<256,"EVIDENCE_LIMIT")
            dest = directory(directory(meta,"evidence",True),pin,True)
            atomic(dest/(key+".json"),body)
            index[slot] = dict(id=key,method=method,result_sha256=receipt["result_sha256"])
            atomic(dest/"index.json",encode(index))
    return dict(result,id=key,slot=slot,inputs_origin=origins,receipt=receipt,scope="DESIGN_CALCULATION")


def calculate(args,row,pin,meshes,observed,result):
    parts = row.get("parts",{})
    slot,targets,method = args["slot"],args["targets"],args["method"]
    require(isinstance(slot,str) and slot.isprintable() and 1<=len(slot)<=160,"INVALID_EVIDENCE_SLOT")
    require(isinstance(targets,list) and 1<=len(targets)<=512 and len(set(targets))==len(targets)
            and all(t=="model" or t in meshes or t in parts for t in targets),"UNKNOWN_TARGET")
    inputs,origins = args["inputs"].copy(),args.get("inputs_origin",{}).copy()
    require(isinstance(inputs,dict) and isinstance(origins,dict) and set(origins)==set(inputs)
            and all(v in ("assumption","user_requirement","material_catalog","host_proposal","external_measurement")
                    for v in origins.values()),"DECLARE_EACH_INPUT_ORIGIN")
    geometry = args.get("geometry_inputs",{})
    require(isinstance(geometry,dict) and not set(geometry)&set(inputs),"CONFLICTING_INPUT_SOURCES")
    for name,binding in geometry.items():
        require(isinstance(binding,dict),"INVALID_GEOMETRY_BINDING")
        if name=="bodies" and method=="engineering.floor_equilibrium":
            from mesh_observation import floor_bodies
            inputs[name] = floor_bodies(meshes,parts,targets,binding)
            origins[name] = "mesh_and_declared_density"
            continue
        require(name.endswith("_mm") and (method in calculations.METHODS or method in toolbox.PANEL) and
                all(p.get("revision_sha256")==pin for p in binding.get("picks",[])),"INVALID_OR_STALE_MEASUREMENT")
        inputs[name] = measured(meshes,observed,binding,targets,parts)
        origins[name] = "measured_geometry"
    require(method!="profile.design" and method not in toolbox.CAD,"USE_ARTIFACT_FOR_CAD")
    receipt = toolbox.receipt(method,inputs)
    dependencies = args.get("dependencies",[])
    require(type(dependencies) is list and len(dependencies)<=64 and all(type(x) is str and len(x)<=256 for x in dependencies),
            "INVALID_DEPENDENCIES")
    use = args.get("use","operating")
    reason = args.get("exclusion")
    require((use=="operating" and reason is None) or
            (use=="excluded_boundary" and isinstance(reason,str) and 0<len(reason.strip())<=500),
            "EXPLAIN_BOUNDARY_EXCLUSION")
    evidence = dict(result,use=use,exclusion=reason,dependencies=dependencies,slot=slot,targets=targets,inputs=inputs,inputs_origin=origins,geometry_inputs=geometry,
                    model_sha256=row["files"]["outputs/"+row["model"]],receipt=receipt,
                    engine_sha256=calculations.implementation_id(),production_release="NONE",
                    scope="DESIGN_CALCULATION",previous_id=args.get("previous_id"))
    # The current head determines applicability on each read.
    evidence.pop("applicability",None)
    return evidence


def remeasure(meta,basis,previous,stage,row,pin):
    """Recompute only traceable geometry recipes. Never transplant a result or a confirmation."""
    from mesh_observation import snapshot
    prior = records(meta,basis.name)
    if not prior or row.get("changes",{}).get("review_only"):
        return
    meshes,_,observed = snapshot(stage,row)
    index = {}
    for slot,ref in prior.items():
        require(is_digest(ref["id"]),"INVALID_PREVIOUS_EVIDENCE")
        old = decode(read(meta/"evidence"/basis.name/(ref["id"]+".json"),ref["id"],limit=12*1024*1024))
        require(old["revision_sha256"]==basis.name and old["slot"]==slot and
                old["model_sha256"]==previous["files"]["outputs/"+previous["model"]],"WRONG_EVIDENCE")
        bindings = old["geometry_inputs"]
        targets = old["targets"]
        method = ref["method"]
        if (not bindings or old["use"]!="operating" or old["dependencies"] or
            method not in ("engineering.shelf_beam","engineering.floor_equilibrium") or
            any("picks" in b for b in bindings.values())):
            continue
        parts = row.get("parts",{})
        if not all(k in parts and k in previous.get("parts",{}) and
                   all(parts[k].get(f)==previous["parts"][k].get(f)
                       for f in ("material","material_id","role","process","connections","features"))
                   for k in targets):
            continue
        if method=="engineering.floor_equilibrium":
            # Support points and load positions are explicit inputs, not inferred from bounds.
            if ("bodies" not in bindings or parts.keys()!=previous.get("parts",{}).keys()
                    or any(parts[k]["mesh_sha256"]!=previous["parts"][k]["mesh_sha256"] for k in parts)):
                continue
        elif not {"span_mm","depth_mm","thickness_mm"}<=bindings.keys():
            continue
        plain = {k:v for k,v in old["inputs"].items() if k not in bindings}
        origins = {k:old["inputs_origin"][k] for k in plain}
        if any(v not in ("user_requirement","material_catalog") for v in origins.values()):
            continue
        args = dict(slot=slot,inputs=plain,inputs_origin=origins,targets=targets,method=method,
                    geometry_inputs=bindings)
        result = dict(project_id=row["project_id"],revision=row["revision"],revision_sha256=pin)
        evidence = calculate(args,row,pin,meshes,observed,result)
        evidence["recomputed_from"] = dict(revision_sha256=basis.name,id=ref["id"])
        data = encode(evidence)
        require(len(data)<=12*1024*1024,"EVIDENCE_TOO_LARGE")
        key = sha(data)
        dest = directory(directory(meta,"evidence",True),pin,True)
        atomic(dest/(key+".json"),data)
        index[slot] = dict(id=key,method=method,result_sha256=evidence["receipt"]["result_sha256"])
    if index:
        atomic(dest/"index.json",encode(index))


def artifact(root,args):
    """Publish only known CAD worker outputs in a new, project-local export folder."""
    require(set(args)-{"expected_revision_sha256"}=={"project_id","expected_revision","method","inputs"},"INVALID_ARTIFACT_REQUEST")
    folder,meta,doc = current(root,args)
    from design_rebuild import generate, METHODS
    if args["method"] in METHODS:
        report,files,proof,receipt = generate(args["method"],args["inputs"],doc,doc["revision"]+1)
    else:
        report,files,proof = toolbox.cad(args["method"],args["inputs"])
        receipt = dict(method=args["method"],input_sha256=sha(encode(args["inputs"])),
                       artifacts={name:sha(raw) for name,raw in files.items()},
                       project_id=doc["project_id"],revision=doc["revision"],revision_sha256=doc["head"],
                       scope="CAD_INPUT_ONLY",production_release="NONE",machine_execution="DISABLED")
    index = receipt["artifacts"]
    with project_lock(meta/"lock"):
        current(root,args)
        outputs = directory(folder,"outputs")
        with tempfile.TemporaryDirectory(dir=outputs) as tmp:
            stage = directory(Path(tmp),"artifacts",True)
            for name,raw in files.items():
                require(Path(name).name==name,"INVALID_ARTIFACT_NAME")
                atomic(stage/name,raw)
            atomic(stage/"receipt.json",encode(receipt))
            dest = outputs/("cad-"+sha(encode(receipt))[:24])
            if dest.exists():
                directory(outputs,dest.name)
                for name,pin in index.items():
                    read(dest/name,pin)
                read(dest/"receipt.json",sha(encode(receipt)))
            else:
                stage.rename(dest)
            if args["method"] in METHODS:
                atomic(directory(meta,"packages",True)/dest.name,encode(receipt))
    return dict(receipt,folder=str(dest),measurements=proof["measurements"],report=report,
                index=str(dest/"index.html") if "index.html" in files else None)


def dispatch(root,tool,args):
    require(isinstance(args,dict),"EXPECTED_OBJECT")
    if tool=="i2p_discover":
        require(set(args)<={"method","query","industry"},"INVALID_DISCOVERY")
        return toolbox.discover(**args)
    if tool=="i2p_compute":
        require(set(args)=={"method","inputs"},"EXPECTED_METHOD_AND_INPUTS")
        return dict(scope="CONDITIONAL_CALCULATION",receipt=toolbox.receipt(args["method"],args["inputs"]))
    if tool=="i2p_record":
        return record(root,args)
    if tool=="i2p_artifact":
        return artifact(root,args)
    raise ValueError("UNKNOWN_TOOL")


if __name__=="__main__":
    try:
        request = decode(sys.stdin.buffer.read())
        root = Path(sys.argv[1]).resolve(strict=True) if len(sys.argv)>1 else None
        data = dispatch(root,request["tool"],request["args"])
        output = encode(dict(data,ok=True,execution="local",production_release="NONE"))
        require(len(output)<=15*1024*1024,"RESULT_TOO_LARGE_USE_SDK")
    except calculations.CalculationError as error:
        output = encode(dict(ok=False,error=str(error),detail=str(error.context.get("detail",""))[:160]))
    except (OSError,TypeError,KeyError,ValueError,IndexError,AttributeError,ArithmeticError,RecursionError,StopIteration) as error:
        output = encode(dict(ok=False,error=(str(error)[:180] if isinstance(error,ValueError) else "INVALID_TOOL_REQUEST")))
    sys.stdout.buffer.write(output)
