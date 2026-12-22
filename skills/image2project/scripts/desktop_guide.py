"""Small agent handoff over the same local, revision-bound project actions."""
from pathlib import Path
from urllib.parse import quote
from guide_page import page
from construction import GUIDANCE
from workspace_input import DesktopGuide as words

DRAWINGS = {"drawings",words.DRAWINGS,words.TECHNICAL_DRAWINGS,words.MACHINING_DRAWINGS,words.DRAWINGS_BOM,"bom"}
DELIVERY = {words.DELIVERY,words.PACKAGE,"delivery"}
LINKS = DRAWINGS | DELIVERY
SCHEMA = "i2p-project-guide/1.0"
STEPS = {
    "COMPLETE_BRIEF":("HOST","Use supported observations or ask once for the missing geometry."),
    "CORRECT_FEATURES":("HOST","Resolve the specified feature conflicts before review."),
    "CORRECT_EDIT":("HOST","Correct the rejected edit. Keep the last accepted design."),
    "REVISE":("HOST","Review differences and open questions. Keep the study unapproved."),
    "REVIEW":("USER","Review the draft. Authorize approval in the local workspace before approving. Export is separate."),
    "EXPORT_OR_EDIT":("HOST","Authorize one export in the local workspace if requested, or continue editing."),
    "RESUME":("HOST","Export in progress. Resume this project before retrying."),
    "RETRY":("HOST","Check the failure and retry the reviewed export after correcting its cause."),
    "OPEN_OR_EDIT":("HOST","Open the verified delivery and explain outstanding engineering decisions."),
    "REFRESH":("HOST","Resume with just the project ID and reconcile changes before acting."),
    "CHECK_DELIVERY":("HOST","Request a fresh audit before relying on the package."),
}
FILES = {"review":"Design review","report":"3D review","pdf":"Drawings","step":"STEP",
         "drawings":"Drawing index","bom":"Bill of materials","materials":"Stock and layouts",
         "assembly":"Installation","quality":"Inspection plan","measurements":"Measurement form",
         "inspection_report":"Specimen record","audit_report":"Project audit","risks":"Risk register",
         "traceability":"Part trace"}


def pick(row,keys):
    return {k:row[k] for k in keys.split() if k in row}


def public_environment(env):
    # Keep transient resource readings and host declarations out of project deliveries.
    if isinstance(env,dict) and env.get("schema_version")=="i2p-project-environment/1.0":
        return pick(env,"node storage cad")
    return env


def compact(result):
    r = pick(result,"ok project_id selection revision state next notice last_error error retry_after envelope_mm "
                    "counts completion production_release machine_execution engineering_status environment intent openings_mm coverage authorization")
    if not r["ok"] and "error" not in r:
        r["error"] = r.get("notice","Review the current project before retrying.")
    audit = result.get("audit",{})
    if r["next"]=="OPEN_OR_EDIT" and audit.get("delivery")!="VERIFIED":
        r["next"] = "CHECK_DELIVERY"
    actor,message = STEPS[r["next"]]
    r["guide"] = dict(schema_version=SCHEMA,actor=actor,instruction=message,
                      resume=dict(project_id=r["project_id"],expected_revision=r["revision"]))
    if "selection" in r:
        r["guide"]["resume"]["selection"] = r["selection"]
    if r["next"]=="COMPLETE_BRIEF":
        r["guide"]["missing"] = result["questions"][0]["fields"]
    # Large raw structures and measurements are available through the focused queries or full view.
    for key in ("known","assumptions"):
        r[key] = {k:v for k,v in result[key].items() if not isinstance(v,(list,dict))}
    r["changed"] = result["changes"].get("parameters",[])
    if "load_scope" in result:
        r["load_scope"] = result["load_scope"]
    if result.get("appearance"):
        r["appearance"] = pick(result["appearance"],"scope mode")
    if "image" in result:
        r["image"] = pick(result["image"],"interpretation width height")
    if audit:
        risks = audit.get("risks",audit.get("priority",[]))
        summary = r["audit"] = pick(audit,"scope delivery consistency counts stages detail")
        summary["priority"] = [dict(pick(row,"code level stages owner action"),targets=row["targets"][:5],
                                    target_count=len(row["targets"])) for row in risks[:3]]
        if audit.get("impact"):
            summary["impact"] = pick(audit["impact"],"revision parameters outputs parts")
    if all(k in result for k in ("materials","installation","quality")):
        stock = result["materials"]
        cost = stock["cost"]
        r["materials"] = dict(pick(stock,"basis status sheets net_yield"),cost=pick(cost,"status currency total"),
                              missing_rates=len(cost["missing"]))
    if "installation" in result:
        r["assembly"] = pick(result["installation"],"status pending open_interfaces blocked_motion")
    if "quality" in result:
        r["quality"] = pick(result["quality"],"status checks missing_limits")
    if result.get("quality_cases"):
        cases = result["quality_cases"]
        r["cases"] = dict(current=[pick(c,"case_id mode event phase status") for c in cases if c["current"]][:8],
                          current_count=sum(c["current"] for c in cases),historical=sum(not c["current"] for c in cases))
    if "inspection" in result:
        r["inspection"] = pick(result["inspection"],"case_id mode current event phase status counts affected_parts")
    if "machining" in result:
        r["machining"] = pick(result["machining"],"placements features unresolved exportable")
        r["motion"] = [pick(item,"target status metric poses obstructions") for item in result["machining"]["motion"]]
    if "part" in result:
        r["part"] = pick(result["part"],"id role core_mm finished_mm features")
        r.update(pick(result,"part_drawings blank_placement inspection_items part_coverage"))
    if "history" in result:
        r["history"] = [pick(h,"revision state changed") for h in result["history"][:10]]
    if "assembly_steps" in result:
        r["steps"] = [pick(s,"number part side") for s in result["assembly_steps"]]
    if "estimate" in result:
        r["estimate"] = pick(result["estimate"],"categories known_subtotal missing")
    return r


def present(store,result,action):
    r = compact(result)
    files = result["files"]
    links = {}
    for key,title in FILES.items():
        if key in files and not (key=="review" and "report" in files):
            relative = Path(files[key]).relative_to(store.folder)
            links[title] = quote(relative.as_posix())
    r["files"] = pick(files,"report folder pdf bom step audit_report inspection_report" if "report" in files
                      else "review audit_report inspection_report")
    if action in DRAWINGS:
        r["files"].update(pick(files,"drawings pdf bom step"))
    if "assembly_steps" in result:
        r["files"].update(pick(files,"assembly assembly_view"))
    if "estimate" in result:
        r["files"].update(pick(files,"materials cost stock"))
    if "characteristics" in result:
        r["files"].update(pick(files,"quality measurements inspection_plan"))
    if action in DELIVERY:
        r["files"].update(pick(files,"pdf bom step materials assembly quality"))
    target = result.get("target_review",{})
    if target.get("draft_only") or target.get("blockers"):
        r["guide"].update(actor="HOST",instruction="Keep draft only. Check new design goals, required feature links and unresolved inputs. Approval and export are unavailable.")
    if result.get("construction") and r["ok"] and not r.get("notice"):
        r["guide"].update(actor="HOST",instruction=GUIDANCE)
    if "panel_review" in files:
        # Build the solid overview only after the exact revision's CAD has been verified.
        r["files"]["panel_review"] = files["panel_review"]
    else:
        r["files"]["overview"] = str(store.save_overview(page(r,links,result["arrangement"],target,result.get("construction"))))
    return r


def solid_overview(store,response,doc):
    links = {}
    files = response["files"]
    if files.get("geometry_review"):
        relative = Path(files["geometry_review"]).relative_to(store.folder)
        links[words.OPEN_SOLIDS] = quote(relative.as_posix())
    summary = pick(response,"guide revision state next counts envelope_mm project_id engineering_status")
    summary.update(known={},assumptions={},solid_review=response.get("engineering_review"))
    target = response.get("collaborative_review",{}).get("plugin",{}).get("target")
    files["overview"] = str(store.save_overview(page(summary,links,"",target)))
