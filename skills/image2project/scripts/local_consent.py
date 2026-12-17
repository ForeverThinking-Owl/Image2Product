"""Local workspace authorization for a single operation on a specific snapshot."""
import json
import re
import time

from design_target import comparison, require, digest, scheme_review, covers_features
from library import Projects, atomic, directory, read, review_file


def geometry_report(folder,pin,doc,mode="review"):
    pointer = json.loads(read(folder/(mode+"-geometry-"+pin),limit=512))
    require(re.fullmatch("geometry-[0-9a-f]{32}",pointer["folder"]),"Invalid geometry snapshot")
    parent = directory(folder,pointer["folder"])
    manifest = json.loads(read(parent/"manifest.json",pointer["sha256"]))
    expected = {"index.html","checks.json"}
    if mode=="files":
        expected.update(("geometry.json","assembly.step","model.glb","views.svg","bom.csv"))
        if doc["product_ir"]["geometry"]["schema_version"]=="i2p-geometry/2":
            expected.add("details.svg")
    from geometry_contract import validate
    validate(doc)
    geom = doc["product_ir"]["geometry"]["sha256"]
    require(manifest["revision_sha256"]==pin and manifest["geometry_sha256"]==geom
            and set(manifest["files"])==expected,"Geometry snapshot mismatch")
    files = {k:(parent/k,v) for k,v in manifest["files"].items()}
    for path,checksum in files.values():
        read(path,checksum)
    report = json.loads(read(*files["checks.json"]))
    require(report["geometry_sha256"]==geom and report["revision_sha256"]==pin,"Stale geometry review")
    if "geometry_contract" in doc:
        require(report.get("geometry_contract")==manifest.get("geometry_contract")==doc["geometry_contract"]
                and report["project_id"]==doc["project_id"] and report["revision"]==doc["revision"],
                "Wrong product geometry binding")
        if mode=="files":
            from geometry_review import bom
            from library import encode
            require(read(*files["geometry.json"])==encode(doc["product_ir"]["geometry"])
                    and read(*files["bom.csv"])==bom(report), "Geometry inventory mismatch")
    return report,files


def geometry_binding(folder,doc,pin,journal):
    """A review copy has no authority to approve or publish an engineering delivery."""
    from collaborative_review import open_entries
    if (comparison(doc)["draft_only"] or not journal["available"] or open_entries(journal["entries"])
            or not doc["product_ir"].get("geometry")):
        return None
    report,_ = geometry_report(folder,pin,doc)
    if (report["status"]!="REVIEW_REQUIRED" or report["interference"]
            or any(g["status"]=="NOT_MET" for g in report["goals"])):
        return None
    return dict(project_id=doc["project_id"],pin=pin,operation="geometry_files",
                review=digest(report),journal=digest(journal["entries"]))


def binding(doc, pin, report, journal):
    if "geometry" in doc["product_ir"]:
        return None  # The panel approval cannot authorize a promoted solid assembly.
    target = comparison(doc)
    # An additional opinion cannot silently resolve a concern on the same model.
    from collaborative_review import open_entries
    unresolved = open_entries(journal["entries"])
    if target.get("acceptance"):
        if doc["state"]=="REVIEWED":
            review = doc.get("reference_review",{})
            if (review.get("revision_sha256")!=doc["reviewed_revision"] or
                    review.get("target_sha256")!=target["target_sha256"] or
                    review.get("model_sha256")!=digest(doc["product_ir"]) or
                    not covers_features(target,review.get("assessment",{}))):
                return None
        elif not scheme_review(journal["entries"],target):
            return None
    if (target["draft_only"] or target["blockers"] or not journal["available"]
            or unresolved
            or any(c["status"]=="FAIL" for c in report["checks"])
            or doc["product_ir"]["required"] or doc["state"] not in ("DRAFT","REVIEWED")
            or not doc["product_ir"].get("fabrication",{}).get("exportable",True)):
        return None
    return dict(project_id=doc["project_id"],pin=pin,review=journal.get("base_review_sha256"),
                operation="approve" if doc["state"]=="DRAFT" else "export")


def path(folder, pin, operation):
    return folder/("local-"+operation+"-"+pin+".json")


def issue(root, request):
    from collaborative_review import history
    require(type(request) is dict and type(request.get("project_id")) is str
            and re.fullmatch("[0-9a-f]{32}",request["project_id"]), "Invalid project")
    store = Projects(root,request["project_id"])
    pin,doc = store.load()
    report = review_file(store.folder,doc)[1]
    journal = history(store.folder,pin,report)
    bound = (geometry_binding(store.folder,doc,pin,journal) if request.get("operation")=="geometry_files"
             else binding(doc,pin,report,journal))
    require(bound and request==bound, "Refresh the current revision and assessment")
    record = dict(bound,issued=time.time(),channel="LOCAL_WORKSPACE")
    atomic(path(store.folder,pin,bound["operation"]),json.dumps(record).encode())


def verify(store, pin, doc, report, operation, job=None):
    from collaborative_review import history
    journal = history(store.folder,pin,report)
    bound = (geometry_binding(store.folder,doc,pin,journal) if operation=="geometry_files"
             else binding(doc,pin,report,journal))
    require(bound and bound["operation"]==operation, "Draft restriction, unresolved review or target mismatch")
    try:
        record = json.loads(read(path(store.folder,pin,operation),limit=2048))
    except (OSError,ValueError):
        raise ValueError("Confirm this operation in the local workspace first") from None
    require(type(record) is dict and type(record.get("issued")) in (float,int)
            and record==dict(bound,issued=record["issued"],channel="LOCAL_WORKSPACE")
            and 0<=time.time()-record["issued"]<900, "Expired or stale local confirmation")
    if operation in ("export","geometry_files"):
        receipt = store.folder/("job-"+digest(record)+".json")
        if job is None:
            require(not receipt.exists(),"Confirm the export retry in the workspace")
            return receipt
        require(type(job) is str and read(receipt,limit=128)==job.encode(), "Export authorization mismatch")
