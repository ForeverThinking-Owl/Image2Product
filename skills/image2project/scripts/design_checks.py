"""Replay explicitly declared requirements against a fresh export, without guessing identities."""
import math
from library import require, sha, encode, decode, read, directory, atomic
from mesh_observation import vector, dot, unit, ray, number
from profile_design import identifier
from model_views import comparison, validate


def resume(doc):
    return dict(project_id=doc["project_id"],expected_revision=doc["revision"],
                expected_revision_sha256=doc["head"] or "")


def guard(doc,args,write=True):
    require(type(args.get("expected_revision")) is int and args["expected_revision"]==doc["revision"]
            and args["project_id"]==doc["project_id"],"STALE_REVISION_RESUME")
    expected = args.get("expected_revision_sha256")
    if write and doc["head"]:
        require(expected,"RESUME_FOR_REVISION_SHA256")
    if expected is not None:
        require(expected==(doc["head"] or ""),"REVISION_MISMATCH supplied="+str(expected)[:64]+" current="+str(doc["head"]))


def scale_guard(row,previous,args,intent):
    old = previous.get("observed",{}).get("dimensions_mm") or intent.get("dimensions_mm")
    if not old:
        return
    new = row["observed"]["dimensions_mm"]
    ratios = [b/a for a,b in zip(old,new) if min(a,b)>1e-7]
    if len(ratios)>=2 and any(all(math.isclose(x,k,rel_tol=.01) for x in ratios) for k in (1000,.001)):
        alert = dict(previous_mm=old,candidate_mm=new,previous_unit=previous.get("unit","mm"),
                     candidate_unit=row["unit"],candidate_sha256=row["files"]["outputs/"+row["model"]])
        require(args.get("confirm_scale_sha256")==alert["candidate_sha256"],
                "CHECK_UNITS "+encode(alert).decode())
        row["scale_confirmation"] = alert


def intent_at(meta,saved,row):
    if saved and (meta/"requirements"/saved.name/"head").exists():
        root = directory(directory(meta,"requirements"),saved.name)
        pin = read(root/"head",limit=64).decode()
        from journal import is_digest
        require(is_digest(pin),"BAD_REQUIREMENTS")
        body = decode(read(root/(pin+".json"),pin))
        require(body["revision_sha256"]==saved.name,"WRONG_REQUIREMENTS")
        return body["intent"]
    return row.get("intent",{})


def amend(prior,patch):
    require(type(patch) is dict and set(patch)<={"source","subject","include","exclude","observed","proposals",
            "corrections","substitutions","reference","dimensions_mm","checks","reason","visual_review"},"INVALID_INTENT")
    result = dict(prior)
    for key,value in patch.items():
        if key=="checks":
            require(type(value) is dict,"INVALID_CHECKS")
            checks = dict(prior.get(key,{}))
            for name,item in value.items():
                identifier(name)
                if name in checks and item!=checks[name]:
                    require(type(patch.get("reason")) is str and patch["reason"].strip(),"EXPLAIN_REQUIREMENT_CHANGE "+name)
                if item is None:
                    require(name in checks,"UNKNOWN_CHECK")
                    del checks[name]
                else:
                    require(type(item) is dict and item.get("kind") in ("extent","gap","feature","position"),
                            "INVALID_CHECK "+name)
                    checks[name] = item
            require(len(checks)<=64,"TOO_MANY_CHECKS")
            result[key] = checks
        elif value is None:
            require(key in prior and patch.get("reason"),"EXPLAIN_WITHDRAWAL")
            result.pop(key)
        else:
            if key=="visual_review":
                require(type(value) is dict,"INVALID_VISUAL_REVIEW")
            elif key=="dimensions_mm":
                require(min(vector(value))>=0,"INVALID_SIZE")
            elif key in ("reference","source","subject","reason"):
                require(isinstance(value,str) and value.strip(),"INVALID_INTENT_TEXT")
            else:
                require(type(value) is list and all(isinstance(x,str) for x in value),"EXPECTED_TEXT_LIST")
            result[key] = value
    require(len(encode(result))<=32768,"INTENT_LIMIT")
    return result


def revised(meta,saved,row,patch,token):
    from mesh_observation import snapshot
    prior = intent_at(meta,saved,row)
    root = directory(directory(meta,"requirements",True),saved.name,True)
    old = read(root/"head").decode() if (root/"head").exists() else None
    cursor = old
    seen = set()
    while cursor:
        require(cursor not in seen and len(seen)<1000,"REQUIREMENTS_CHAIN_LIMIT")
        seen.add(cursor)
        from journal import is_digest
        require(is_digest(cursor),"BAD_REQUIREMENTS")
        body = decode(read(root/(cursor+".json"),cursor))
        if body["request_id"]==token:
            require(body["patch"]==patch,"REQUEST_ID_CONFLICT")
            return
        cursor = body["previous"]
    intent = amend(prior,patch)
    meshes = snapshot(saved,row)[0]
    if patch.get("visual_review") is not None:
        validate(saved,row,meshes,intent)
    assess(intent,row,meshes,saved.name)
    raw = encode(dict(intent=intent,revision_sha256=saved.name,previous=old,request_id=token,patch=patch))
    atomic(root/(sha(raw)+".json"),raw)
    atomic(root/"head",sha(raw).encode())


def evaluate(spec,parts,meshes):
    kind = spec["kind"]
    target = number(spec["target"])
    tol = number(spec.get("tolerance_mm",0))
    require(tol>=0,"NEGATIVE_TOLERANCE")
    result = dict(kind=kind,target=target,tolerance_mm=tol,basis="EXPORTED_MESH")
    if kind=="gap":
        origin,axis = vector(spec["origin_mm"]),unit(spec["direction"])
        keys = spec["parts"]
        require(type(keys) is list and len(keys)==2 and len(set(keys))==2,"EXPECTED_PAIR")
        owners = {m:k for k,p in parts.items() for m in p["meshes"]}
        hits = []
        for sign,key in zip((-1,1),keys):
            found = ray(meshes,list(origin),[sign*x for x in axis])["hits"]
            if key not in parts or not found:
                return dict(result,status="REVIEW",reason="MISSING_TARGET",expected=key)
            first = found[0]
            actual = owners.get(first["pick"]["mesh"])
            if actual!=key or len(found)>1 and abs(found[1]["distance_mm"]-first["distance_mm"])<1e-5:
                return dict(result,status="REVIEW",reason="OCCLUDED_OR_AMBIGUOUS",expected=key,actual=actual)
            hits.append(dict(first,part=key))
        result["hits"] = hits
        value = sum(h["distance_mm"] for h in hits)
    else:
        key = spec["part"]
        if key!="model" and key not in parts:
            return dict(result,status="REVIEW",reason="MISSING_TARGET",expected=key)
        if kind=="feature":
            require((key in parts or key=="model" and spec.get("basis")!="machining") and tol==0 and type(spec["target"]) is int and target>=0,"INVALID_FEATURE_COUNT")
            feature = spec["feature"]
            if spec.get("basis")=="machining":
                if "machining_counts" not in parts[key]:
                    return dict(result,status="REVIEW",reason="NO_VERIFIED_OPERATIONS")
                require(feature in ("hole","mortise","slot","tenon"),"UNSUPPORTED_MACHINING_CHECK")
                value = parts[key]["machining_counts"].get(feature,0)
                result["basis"] = "CAD_OPERATIONS"
            else:
                require(spec.get("basis","tag")=="tag","UNKNOWN_CHECK_BASIS")
                value = sum(p.get("features",[]).count(feature) for p in
                            (parts.values() if key=="model" else [parts[key]]))
                result["basis"] = "DECLARED_TAG"
        else:
            direction = unit(spec["direction"])
            names = meshes if key=="model" else parts[key]["meshes"]
            lo,hi = math.inf,-math.inf
            for name in names:
                for face in meshes[name]:
                    for point in face:
                        d = dot(point,direction)
                        lo,hi = min(lo,d),max(hi,d)
            value = hi-lo if kind=="extent" else {"min":lo,"max":hi}[spec["side"]]
    return dict(result,value=value,status="PASS" if abs(value-target)<=tol+1e-8 else "FAIL")


def assess(intent,row,meshes,pin=None):
    parts = row.get("parts",{})
    checks = {}
    for name,spec in intent.get("checks",{}).items():
        require(type(spec) is dict and spec.get("kind") in ("extent","gap","feature","position"),"BAD_CHECK")
        checks[name] = evaluate(spec,parts,meshes)
        for hit in checks[name].get("hits",[]):
            if pin:
                hit["pick"]["revision_sha256"] = pin
    return dict(checks=checks,status=("NOT_SET" if not checks else "FAIL" if any(
        r["status"]=="FAIL" for r in checks.values()) else "REVIEW" if any(
        r["status"]=="REVIEW" for r in checks.values()) else "PASS"),intent_sha256=sha(encode(intent)),
        reference_comparison=comparison(intent,row,pin),visual_review=intent.get("visual_review"))
