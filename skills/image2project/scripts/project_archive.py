"""Private single-project continuation archives, separate from design handoffs."""
import os
from io import BytesIO
from pathlib import Path
import tempfile
import zipfile
from library import atomic, decode, directory, encode, project_parent, read, require, sha
from journal import identity, is_digest
from open_design import AREAS, META, describe, load, relative, versions
from handoff import index, inspect, integrity, LIMIT
from engineering_tools import records

MAX = 512*1024*1024


def inventory(meta,doc,assets):
    """Enumerate only files reachable from the project chain and its registered side records."""
    files = {"project.json":None}
    for saved,row in versions(meta,doc):
        pin = saved.name
        state = integrity(saved,row)
        require(not state["damaged"] and (not assets or not state["missing_references"]),"INCOMPLETE_PROJECT "+pin)
        prefix = "history/"+pin+"/"
        files[prefix+"manifest.json"] = pin
        files[prefix+"preview.html"] = row["preview_sha256"]
        for name,digest in row["files"].items():
            require(relative(name)[0] in AREAS and is_digest(digest),"INVALID_SOURCE")
            if assets or not name.startswith("assets/"):
                files[prefix+name] = digest
        if row.get("package_sha256"):
            files[prefix+"documents/receipt.json"] = row["package_sha256"]
            for name,digest in decode(read(saved/"documents/receipt.json",row["package_sha256"]))["artifacts"].items():
                require(len(relative(name))==1 and is_digest(digest),"INVALID_PACKAGE")
                files[prefix+"documents/"+name] = digest
        e = "evidence/"+pin+"/"
        if (meta/e/"index.json").exists():
            files[e+"index.json"] = None
            for slot,ref in records(meta,pin).items():
                key = ref["id"]
                while key:
                    require(is_digest(key) and e+key+".json" not in files,"INVALID_EVIDENCE_CHAIN")
                    body = decode(read(meta/e/(key+".json"),key))
                    require(body["revision_sha256"]==pin and body["project_id"]==doc["project_id"] and
                            body["slot"]==slot,"INVALID_EVIDENCE")
                    files[e+key+".json"] = key
                    key = body.get("previous_id")
        req = "requirements/"+pin+"/"
        if (meta/req/"head").exists():
            files[req+"head"] = None
            key = read(meta/req/"head",limit=64).decode()
            while key:
                require(is_digest(key) and req+key+".json" not in files,"INVALID_INTENT_CHAIN")
                body = decode(read(meta/req/(key+".json"),key))
                require(body["revision_sha256"]==pin,"INVALID_INTENT")
                files[req+key+".json"] = key
                key = body["previous"]
        h = "handoffs/"+pin+"/"
        if (meta/h/"index.json").exists():
            files[h+"index.json"] = None
            for entry in index(meta,pin)["entries"]:
                inspect(meta,saved,row,entry)
                key = entry["handoff_sha256"]
                files[h+key+"/manifest.json"] = key
                files[h+key+"/design.zip"] = entry["zip_sha256"]
    return files


def backup(root,folder,meta,doc,request):
    assets = request.get("include_assets") is True
    files = inventory(meta,doc,assets)
    require(len(files)<=10000,"ARCHIVE_FILE_LIMIT")
    transfers = directory(root,".transfers",True)
    with tempfile.TemporaryDirectory(dir=transfers) as tmp:
        path = Path(tmp).resolve()/"project.zip"
        total = 0
        with zipfile.ZipFile(path,"w") as archive:
            for name,digest in files.items():
                data = read(meta.joinpath(*relative(name)),digest,limit=LIMIT)
                total += len(data)
                require(total<=MAX,"ARCHIVE_LIMIT")
                archive.writestr(zipfile.ZipInfo(name),data,compress_type=zipfile.ZIP_DEFLATED)
            archive.writestr(zipfile.ZipInfo("archive.json"),encode(dict(project_id=doc["project_id"],
                head=doc["head"],assets=assets,format="i2p-project/1")))
        pin = sha(read(path,limit=MAX))
        dest = transfers/(pin+".zip")
        if dest.exists():
            read(dest,pin,limit=MAX)
        else:
            path.rename(dest)
    return dict(archive=str(dest),archive_sha256=pin,include_assets=assets,working_copy="SAVED_SOURCES_ONLY")


def restore(root,args):
    request = args["handoff"]
    key = identity(args["project_id"])
    token = request.get("archive_sha256")
    require(set(args)=={"project_id","handoff"} and request.get("trusted_archive") is True and is_digest(token),
            "VERIFY_PRIVATE_ARCHIVE_DIGEST_FIRST")
    parent = project_parent(root)
    require(not os.path.lexists(parent/key),"PROJECT_ID_EXISTS_USE_EMPTY_STORE")
    raw = read(directory(root,".transfers")/(token+".zip"),token,limit=MAX)
    try:
        with tempfile.TemporaryDirectory(dir=root) as tmp, zipfile.ZipFile(BytesIO(raw)) as archive:
            require(len(archive.infolist())<=10001 and sum(f.file_size for f in archive.infolist())<=MAX+4096,
                    "ARCHIVE_LIMIT")
            header = decode(archive.read("archive.json"))
            require(header["format"]=="i2p-project/1" and header["project_id"]==key,"WRONG_PROJECT")
            stage = Path(tmp).resolve()
            atomic(stage/".image2project-journal",b"Image2Project/1\n")
            folder = directory(stage,key,True)
            for area in AREAS:
                directory(folder,area,True)
            meta = directory(folder,META,True)
            seen = set()
            for entry in archive.infolist():
                name = entry.filename
                require(name.casefold() not in seen and entry.file_size<=LIMIT,"INVALID_ARCHIVE_ENTRY")
                seen.add(name.casefold())
                if name=="archive.json":
                    continue
                target = meta.joinpath(*relative(name))
                target.parent.mkdir(parents=True,exist_ok=True)
                with target.open("xb") as f:
                    f.write(archive.read(entry))
            _,_,doc = load(stage,key)
            require(doc["head"]==header["head"] and doc["head"],"WRONG_ARCHIVE_HEAD")
            files = inventory(meta,doc,header["assets"])
            require(set(archive.namelist())==files.keys()|{"archive.json"},"UNREGISTERED_ARCHIVE_FILE")
            for name,pin in files.items():
                read(meta/name,pin,limit=LIMIT)
            saved,row = next(versions(meta,doc))
            for name,digest in row["files"].items():
                if name.startswith("assets/") and not header["assets"]:
                    continue
                dest = folder.joinpath(*relative(name))
                dest.parent.mkdir(parents=True,exist_ok=True)
                atomic(dest,read(saved/name,digest))
            describe(folder,meta,doc)
            require(not os.path.lexists(parent/key),"PROJECT_ID_EXISTS_USE_EMPTY_STORE")
            folder.rename(parent/key)
    except (zipfile.BadZipFile,RuntimeError) as exc:
        raise ValueError("INVALID_ARCHIVE") from exc
    return describe(*load(root,key))
