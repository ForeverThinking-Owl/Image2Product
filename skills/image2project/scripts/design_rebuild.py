"""Build all dependent files from a single declarative source before advancing an open project."""
from pathlib import Path
from library import atomic, decode, directory, encode, read, require, sha

METHODS = ("panel.analyze","profile.design")


def merge(previous,changes):
    """Merge object fields recursively. Arrays are complete replacements."""
    result = dict(previous)
    for key,value in changes.items():
        if value is None:
            require(key in result,"UNKNOWN_REMOVAL "+key)
            del result[key]
        elif isinstance(value,dict) and isinstance(result.get(key),dict):
            result[key] = merge(result[key],value)
        else:
            result[key] = value
    return result


def generate(method,inputs,doc,revision):
    require(method in METHODS and type(inputs) is dict,"UNKNOWN_DESIGN_METHOD")
    if method=="profile.design":
        from profile_documents import documents
        scope = "PROFILE_DESIGN_ONLY"
    else:
        from production_design import documents
        scope = "PANEL_DESIGN_ONLY"
    report,files,proof = documents(inputs,doc["project_id"],revision,doc["head"])
    require(encode(inputs)==files["inputs.json"],"DESIGN_INPUT_CHANGED")
    from revision_review import inventory
    verification = inventory(files,method)
    receipt = dict(cross_check=verification,method=method,input_sha256=sha(files["inputs.json"]),
                   artifacts={k:sha(v) for k,v in files.items()},project_id=doc["project_id"],
                   revision=revision,revision_sha256=doc["head"],scope=scope,production_release="NONE",
                   machine_execution="DISABLED")
    return report,files,proof,receipt


def prepare(folder,meta,doc,args):
    from open_design import relative, versions
    request = args["rebuild"]
    require(isinstance(request,dict) and set(request)<={"method","inputs","changes","source","assets","include"}
            and len(set(request)&{"inputs","changes","source"})==1,"SUPPLY_ONE_REBUILD_SOURCE")
    saved,row = next(versions(meta,doc)) if doc["head"] else (None,{})
    method = request.get("method",row.get("method"))
    require(method in METHODS,"SPECIFY_DESIGN_METHOD")
    if "changes" in request:
        require(row.get("method")==method and type(request["changes"]) is dict and request["changes"],
                "REBUILD_REQUIRES_MATCHING_DESIGN")
        source = "design/"+row["source"]
        raw = read(saved/source,row["files"][source],limit=1024*1024)
        inputs = merge(decode(raw),request["changes"])
        require(encode(inputs)!=raw,"UNCHANGED_DESIGN")
    elif "source" in request:
        path = directory(folder,"design")
        *dirs,name = relative(request["source"])
        for key in dirs:
            path = directory(path,key)
        require(name.endswith(".json"),"USE_JSON_DESIGN_SOURCE")
        inputs = decode(read(path/name,limit=1024*1024))
    else:
        inputs = request["inputs"]
    require(len(encode(inputs))<=1024*1024,"DESIGN_INPUT_LIMIT")

    if row.get("method")==method:
        prior_inputs = decode(read(saved/"design"/row["source"],row["files"]["design/"+row["source"]]))
        for key,old_fit in prior_inputs.get("fits",{}).items():
            new_fit = inputs.get("fits",{}).get(key,{})
            if (old_fit.get("limits")!=new_fit.get("limits") or
                any(new_fit.get("values",{}).get(k,[None,None])[1:]!=v[1:]
                    for k,v in old_fit.get("values",{}).items() if isinstance(v,list))):
                reason = args.get("intent",{}).get("reason")
                require(isinstance(reason,str) and reason.strip(),"EXPLAIN_FIT_CHANGE "+key)
    if row.get("method")==method=="profile.design":
        old = prior_inputs
        changed = [key for key,link in old["connections"].items()
                   if inputs.get("connections",{}).get(key,{}).get("method")!=link["method"]]
        if changed:
            reason = args.get("intent",{}).get("reason")
            require(isinstance(reason,str) and reason.strip(),"EXPLAIN_JOINT_CHANGE "+",".join(changed))
    refs = {key:read(saved/key,pin) for key,pin in row.get("files",{}).items()
            if key.startswith("assets/") and (saved/key).exists()}
    assets = request.get("assets",[])
    require(type(assets) is list and len(assets)<=64,"INVALID_FILE_LIST")
    for asset in assets:
        *dirs,name = relative(asset)
        key = "assets/"+asset
        require(key not in refs and len(refs)<64,"DUPLICATE_OR_TOO_MANY_ASSETS")
        path = directory(folder,"assets")
        for component in dirs:
            path = directory(path,component)
        refs[key] = read(path/name,limit=64*1024*1024-sum(map(len,refs.values())))
    if "include" in request:
        names = request["include"]
        require(type(names) is list and len(names)<=64,"INVALID_DEPENDENCIES")
        for name in names:
            refs["design/"+name] = read((folder/"design").joinpath(*relative(name)),
                                         limit=96*1024*1024-sum(map(len,refs.values())))
        require(len(names)==sum(k.startswith("design/") for k in refs),"DUPLICATE_FILE")
    elif "changes" in request:
        require(not any(k.startswith("design/") and k!="design/"+row["source"] for k in row["files"]),
                "REVIEW_DEPENDENCIES_RESUBMIT_INCLUDE_OR_EMPTY_LIST")
    if "source" in request and request["source"]!="inputs.json":
        refs["design/"+request["source"]] = read((folder/"design").joinpath(*relative(request["source"])))
        require(decode(refs["design/"+request["source"]])==inputs,"SOURCE_CHANGED")
    return render(method,inputs,doc,refs)


def restore(meta,doc,revision):
    from open_design import versions
    require(type(revision) is int and 1<=revision<doc["revision"],"SELECT_PRIOR_REVISION")
    saved,row = next(pair for pair in versions(meta,doc) if pair[1]["revision"]==revision)
    refs = {key:read(saved/key,pin) for key,pin in row["files"].items()
            if not key.startswith("assets/") or (saved/key).exists()}
    source = row["source"]
    if row.get("method") in METHODS:
        inputs = decode(refs.pop("design/"+source))
        refs.pop("outputs/"+row["model"])
        return render(row["method"],inputs,doc,refs)
    spec = dict(source=source,model=row["model"],unit=row["unit"],tool=row["tool"],
                assets=[k[7:] for k in refs if k.startswith("assets/")],
                include=[k[7:] for k in refs if k.startswith("design/") and k!="design/"+source],
                parts={k:{f:v for f,v in p.items() if f in ("meshes","role","material","material_id","finish","process","features")}
                       for k,p in row.get("parts",{}).items()})
    return spec,refs,None,None


def render(method,inputs,doc,refs):
    require("design/inputs.json" not in refs,"RESERVED_DESIGN_INPUT")
    _,files,_,receipt = generate(method,inputs,doc,doc["revision"]+1)
    receipt["parent_revision_sha256"] = receipt.pop("revision_sha256")
    spec = dict(source="inputs.json",model="model.glb",tool=method,unit="m",
                assets=[k[7:] for k in refs if k.startswith("assets/")],parts=decode(files["parts.json"]),
                include=[k[7:] for k in refs if k.startswith("design/")])
    refs.update({"design/inputs.json":files["inputs.json"],"outputs/model.glb":files["model.glb"]})
    return spec,refs,files,receipt


def attach(stage,record,files,receipt,budget):
    require(sum(len(v) for v in files.values())<=budget,"DOCUMENT_BUDGET_EXCEEDED")
    dest = directory(stage,"documents",True)
    for name,data in files.items():
        require(Path(name).name==name and len(data)<=64*1024*1024 and receipt["artifacts"][name]==sha(data),"INVALID_DESIGN_FILE")
        atomic(dest/name,data)
    raw = encode(receipt)
    atomic(dest/"receipt.json",raw)
    record.update(package_sha256=sha(raw),method=receipt["method"])
