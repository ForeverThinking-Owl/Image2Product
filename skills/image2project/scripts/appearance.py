"""Revision-bound display preferences. Never mutate snapshots or engineering records."""
import math
import re
from datetime import datetime, timezone

from design_checks import guard, resume
from journal import project_lock
from library import atomic, decode, encode, read, require, sha

VERSION = 1
PURPOSE = {
    "preference": "Keep this as a visual preference only. Do not change the engineering material.",
    "finish": "Review finish, grain, edge treatment, drawings and operations before a new capture.",
    "substrate": "Agree on the actual material. Capture a new revision and recheck mass, joints, stability and documents.",
}


def materials(row):
    return {key: {k: part[k] for k in ("material", "material_id", "finish", "mesh_sha256", "meshes") if k in part}
            for key, part in row.get("parts", {}).items()}


def basis(row):
    return sha(encode([VERSION, row["files"]["outputs/"+row["model"]], materials(row)]))


def frames(saved, row):
    """Only use declared local millimetre axes of a checked profile export."""
    if row.get("part_basis") != "CHECKED_CAD" or "design/inputs.json" not in row["files"]:
        return {}
    result = {}
    try:
        inputs = decode(read(saved/"design/inputs.json", row["files"]["design/inputs.json"]))
        for k, p in inputs["parts"].items():
            size, axes = p["size_mm"], p["axes"]
            if (len(size)!=3 or len(axes)!=3 or not all(math.isfinite(n) and n>0 for n in size)
                    or any(len(a)!=3 or abs(math.hypot(*a)-1)>1e-5 for a in axes)
                    or any(abs(sum(u*v for u,v in zip(axes[i],axes[j])))>1e-5
                           for i,j in ((0,1),(0,2),(1,2)))):
                continue
            order = sorted(range(3), key=lambda i:-size[i])
            if p.get("profile",{}).get("type")!="cylinder" and k in row["parts"]:
                result[k] = dict(axes=[axes[i] for i in order[:2]], size_mm=size)
    except (OSError, ValueError, KeyError, TypeError, OverflowError):
        return {}
    return result


def validate(items, row):
    parts = row.get("parts", {})
    require(type(items) is dict and 0<len(items)<=len(parts),"SELECT_PARTS")
    for key, style in items.items():
        require(key in parts and type(style) is dict and set(style)=={"kind","hex","gloss","grain"},
                "INVALID_APPEARANCE_TARGET")
        require(style["kind"] in ("solid","oak","walnut","metal") and
                isinstance(style["hex"],str) and re.fullmatch("#[0-9a-fA-F]{6}",style["hex"]) and
                style["gloss"] in ("matte","satin","gloss") and
                type(style["grain"]) is int and style["grain"] in (0,90) and
                (not style["grain"] or style["kind"] in ("oak","walnut")), "INVALID_STYLE")


def file_for(meta, pin):
    return meta/("appearance-"+pin+".json")


def state(meta, saved, row):
    path = file_for(meta, saved.name)
    if not path.exists():
        return {"generation":0}
    data = decode(read(path,limit=512*1024))
    require(data["project_id"]==row["project_id"] and data["pin"]==saved.name
            and data["basis"]==basis(row) and data["version"]==VERSION,"STALE_APPEARANCE")
    for kind in ("draft","shared"):
        if kind in data:
            validate(data[kind]["items"],row)
            require(data[kind]["purpose"] in PURPOSE,"INVALID_PURPOSE")
    return data


def request(root, args):
    from open_design import load, versions
    _,meta,_ = load(root,args["project_id"])
    with project_lock(meta/"lock"):
        _,meta,doc = load(root,args["project_id"])
        guard(doc,args)
        saved,row = next(versions(meta,doc))
        action = args["action"]
        fields = {"project_id","expected_revision","expected_revision_sha256","basis","action"}
        require(action in ("get","delete","save","share","revoke"),"UNKNOWN_ACTION")
        if action!="get":
            fields.add("generation")
        if action in ("save","share"):
            fields.update(("items","purpose"))
            validate(args["items"],row)
            require(args["purpose"] in PURPOSE,"INVALID_PURPOSE")
        require(set(args)==fields and args["basis"]==basis(row),"STALE_APPEARANCE")
        read(saved/"outputs"/row["model"],row["files"]["outputs/"+row["model"]])
        data = state(meta,saved,row)
        if action!="get":
            require(type(args["generation"]) is int and data["generation"]==args["generation"],"REFRESH_DRAFT")
            key = "draft" if action in ("save","delete") else "shared"
            if action in ("save","share"):
                data[key] = dict(items=args["items"],purpose=args["purpose"],
                                 updated=datetime.now(timezone.utc).isoformat())
            else:
                data.pop(key,None)
            data.update(generation=data["generation"]+1,project_id=doc["project_id"],pin=saved.name,
                        revision=doc["revision"],basis=args["basis"],version=VERSION)
            atomic(file_for(meta,saved.name),encode(data))
        return data


def authorized(meta, doc, saved, row, args):
    guard(doc,args)
    require(args.get("expected_revision_sha256")==saved.name,"STALE_REVISION")
    require(args["observation"]=={"operation":"appearance"} and doc["head"]==saved.name,"CURRENT_APPEARANCE_ONLY")
    with project_lock(meta/"lock"):
        require(decode(read(meta/"project.json",limit=65536))["head"]==saved.name,"STALE_REVISION")
        read(saved/"outputs"/row["model"],row["files"]["outputs/"+row["model"]])
        share = state(meta,saved,row).get("shared")
        require(share,"NO_SHARED_APPEARANCE")
        origin = materials(row)
        targets = {key:origin[key] for key in share["items"]}
        return dict(ok=True,project_id=doc["project_id"],revision=doc["revision"],guide=dict(resume=resume(doc)),
                    observation=dict(operation="appearance",revision_sha256=saved.name,version=VERSION,
                                     revision=doc["revision"],basis=basis(row),targets=targets,**share),
                    instruction=PURPOSE[share["purpose"]]+" Screen preview only. Grain is illustrative. Preserve unresolved checks.",
                    production_release="NONE")
