"""Desktop digital delivery. Verify the current revision, lease and complete inventory."""
from library import encode
import time
import uuid
from datetime import datetime, timezone
from i2p_math.contracts import require
from i2p_application import project_documents, project_materials, project_instructions, project_quality, project_audit
from i2p_application.revisions import decode, sha
from i2p_application.fitting_schedules import schedules
from i2p_application.project_delivery import CAD, DELIVERY, verified_report
from i2p_application.project_visual import ARTIFACTS, presentation, studio_page
from review_view import build_view
import construction_view
import construction
from i2p_domain.project_page import page

SCHEDULES = {"hardware.csv","placements.csv","features.csv"}


def desktop_review(*args):
    body = studio_page(*args)
    if "construction" in args[0]:
        section = construction_view.section(construction.expand(args[0])).encode()
        body = body.replace(b"</body>",section+b"</body>",1) if b"</body>" in body else body+section
    return build_view(body)


def now():
    return datetime.now(timezone.utc).isoformat()


def inventory(doc):
    ir = doc["product_ir"]
    return (DELIVERY | SCHEDULES | ARTIFACTS | project_documents.names(ir["drawings"]) |
            project_materials.FILES | project_instructions.FILES | project_quality.FILES | project_audit.FILES)


def schedule(store, pin, ir, plan, result, failure, execute):
    """Only an explicit export of a reviewed, exportable revision can acquire the job."""
    result.update(next="RETRY" if failure else "EXPORT_OR_EDIT")
    if failure:
        result.update(last_error=failure["error"])
    lease = store.lease(pin)
    if lease.get("expires",0)>time.time():
        result.update(next="RESUME",state="EXPORTING",retry_after=lease["expires"])
    elif execute:
        job = uuid.uuid4().hex
        store.lease(pin,encode(dict(job=job,expires=time.time()+480)))
        result.update(export_task=dict(pin=pin,recipe=ir["recipe"],fabrication=plan,job=job))


def publish(store, pin, doc, task, runtime, configuration, show):
    require(pin==task["pin"] and doc["state"]=="REVIEWED", "Design changed. Discard stale export and resume.")
    require(store.lease(pin).get("job")==task.get("job") and task.get("job"), "Superseded export")
    if "error" in task:
        store.lease(pin,encode({}))
        store.record_failure(pin,encode(dict(error=task["error"][:800],created=now())))
        return show(store,pin,doc)
    assets = store.candidate(task["component_id"],task["component_sha256"],CAD)
    require(store.key==doc["project_id"], "Wrong project")
    report = verified_report(doc, pin, assets)
    ir = doc["product_ir"]
    assets.update(schedules(ir["fabrication"],report))
    assets["model.html"] = assets.pop("index.html")
    geometry = decode(assets["geometry.json"])
    assets.update(presentation(ir,geometry,assets["model.glb"],pin,encode))
    assets.update(project_documents.documents(doc,pin,geometry,configuration))
    for module in (project_materials,project_instructions,project_quality):
        assets.update(module.package(doc,pin,assets,encode))
    assets["index.html"] = desktop_review(doc,runtime,page,geometry,assets["appearance.glb"])
    assets["project.json"] = encode(doc)
    require(sha(assets["project.json"])==pin,"Revision serialization changed")
    assets.update(project_audit.package(doc,pin,assets,encode))
    require(set(assets)==inventory(doc),"Incomplete project delivery")
    assets["manifest.json"] = encode(dict(schema_version="i2p-project-delivery/1.0",revision_sha256=pin,
            created=now(),files={k:sha(v) for k,v in assets.items()},production_release="NONE"))
    store.publish(pin,assets)
    store.lease(pin,encode({}))
    return show(store,pin,doc)
