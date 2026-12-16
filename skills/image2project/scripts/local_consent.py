"""Local workspace authorization for a single operation on a specific snapshot."""
import json
import re
import time

from design_target import comparison, require, digest, scheme_review, covers_features
from library import Projects, atomic, read, review_file


def binding(doc, pin, report, journal):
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
    bound = binding(doc,pin,report,history(store.folder,pin,report))
    require(bound and request==bound, "Refresh the current revision and assessment")
    record = dict(bound,issued=time.time(),channel="LOCAL_WORKSPACE")
    atomic(path(store.folder,pin,bound["operation"]),json.dumps(record).encode())


def verify(store, pin, doc, report, operation, job=None):
    from collaborative_review import history
    bound = binding(doc,pin,report,history(store.folder,pin,report))
    require(bound and bound["operation"]==operation, "Draft restriction, unresolved review or target mismatch")
    try:
        record = json.loads(read(path(store.folder,pin,operation),limit=2048))
    except (OSError,ValueError):
        raise ValueError("Confirm this operation in the local workspace first") from None
    require(type(record) is dict and type(record.get("issued")) in (float,int)
            and record==dict(bound,issued=record["issued"],channel="LOCAL_WORKSPACE")
            and 0<=time.time()-record["issued"]<900, "Expired or stale local confirmation")
    if operation=="export":
        receipt = store.folder/("job-"+digest(record)+".json")
        if job is None:
            require(not receipt.exists(),"Confirm the export retry in the workspace")
            return receipt
        require(type(job) is str and read(receipt,limit=128)==job.encode(), "Export authorization mismatch")
