"""Design documents for an explicitly supplied panel model. No shop execution or journal approval."""
from pathlib import Path
import tempfile
from library import CALCULATION_FORMAT, encode, decode, read, require, sha


def check_status(rows):
    """Summarize only the named checks. A missing calculation cannot pass."""
    states = {row["status"] for row in rows}
    if not states:
        return "NOT_EVALUATED"
    if "FAIL" in states:
        return "FAIL"
    return "VERIFIED_WITHIN_SCOPE" if states <= {"PASS","WITHIN_ASSUMPTIONS"} else "INCOMPLETE"


def progress(ir, documents=False):
    stock = ir.get("materials",{})
    install = ir.get("installation",{})
    quality = ir.get("quality",{})
    planned = stock.get("status")=="PLANNED"
    route = install.get("status")=="ROUTE_FOUND"
    exportable = ir.get("fabrication",{}).get("exportable",False)
    defined = ir.get("parts") and not ir.get("required")
    design = "DEFINED" if defined else "INCOMPLETE"
    if defined and planned and route and exportable and not ir.get("failed"):
        design = "COMPLETE"
    return dict(design=design, design_scope="PANEL_LAYOUT",load_checks=check_status(ir.get("loads",[])),
                interface_checks=check_status(ir.get("tolerances",[])),
                engineering=ir["engineering_status"], geometry="CAD_CHECKED" if documents else "NOT_CHECKED",
                machining="EXPORTABLE" if exportable else "REVIEW_REQUIRED",
                nesting=stock.get("status","NOT_EVALUATED"), stock_basis=stock.get("basis"),
                assembly=install.get("status","NOT_EVALUATED"),
                manufacturing_documents=("COMPLETE" if planned and exportable else "PARTIAL") if documents else "NOT_GENERATED",
                assembly_documents=("COMPLETE" if route else "PARTIAL") if documents else "NOT_GENERATED",
                inspection_plan=quality.get("status","NOT_GENERATED"),
                cost_estimation=stock.get("cost",{}).get("status","NOT_REQUESTED"),
                physical_inspection="NOT_ASSESSED", procurement="NOT_REQUESTED",
                production_release="NONE", machine_execution="DISABLED")


def documents(inputs, project_id, revision, head):
    from toolbox import panel_model
    from geometry_contract import Placement, seal
    import panel_cad
    from delivery import audit, project_documents, project_materials, project_instructions, project_quality
    from delivery.fitting_schedules import schedules

    ir,review,calculations = panel_model(inputs)
    require(ir.get("parts") and ir.get("fabrication",{}).get("exportable") and
            ir["drawings"]["status"]=="PLANNED","RESOLVE_PANEL_GEOMETRY_OR_MACHINING_FIRST")
    require(not ir["failed"] and not any(r["status"]=="FAIL" for r in review["checks"]),
            "RESOLVE_FAILED_DESIGN_CHECKS_FIRST")
    doc = dict(project_id=project_id,revision=revision,source_revision_sha256=head,delta={},
               state="DRAFT",product_ir=ir,review_sha256=review["report_sha256"],
               calculation_format=CALCULATION_FORMAT,scope="PANEL_DESIGN_ONLY",production_release="NONE")
    calculations.bind(doc,review)
    seal(doc,review)
    pin = sha(encode(doc))
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp).resolve()/"component-candidates"/(".pending-"+pin[:32])
        stage.mkdir(parents=True)
        generated = panel_cad.process(ir["recipe"],str(stage),{},ir["fabrication"],Placement(doc))
        files = {name:read(stage/name,key) for name,key in generated["files"].items()}
    files["request.json"] = encode(dict(recipe=ir["recipe"],fabrication=ir["fabrication"],
                                        design_context=dict(plan_sha256=pin,target_id=project_id)))
    cad = audit.verified_report(doc,pin,files)
    files.update(schedules(ir["fabrication"],cad))
    files.update(project_documents.documents(doc,pin,decode(files["geometry.json"]),{}))
    for module in (project_materials,project_instructions,project_quality):
        files.update(module.package(doc,pin,files,encode))
    expected = (project_documents.names(ir["drawings"]) | set(project_materials.paths(ir).values())
                | project_instructions.FILES | project_quality.FILES)
    require(expected<=files.keys() and all(files[k] for k in expected),"INCOMPLETE_DESIGN_DOCUMENTS")
    files.update({"design.json":encode(doc),"inputs.json":encode(inputs),"engineering.json":encode(review)})
    parts = {}
    for i,entry in enumerate(reversed(decode(files["geometry.json"])["members"]),1):
        key = entry["instance"]
        if entry.get("role")=="FITTING":
            key = entry["id"]
            parts[key] = dict(role="Fitting",material=entry["material"],process="Purchased component",meshes=[])
        else:
            part = ir["parts"][key]
            parts.setdefault(key,dict(role=part["role"],material=part["material"]["id"],
                                      process="Panel fabrication",meshes=[]))
        parts[key]["meshes"].append(f"M{i:03}")
    files["parts.json"] = encode(parts)
    from fit_review import attach, panel
    fits = panel(inputs,ir)
    require(fits["status"]!="CONFLICT","RESOLVE_FIT_CONFLICTS_FIRST")
    attach(files,inputs,fits,revision)
    status = dict(progress(ir,True),fits=fits["status"])
    report = dict(status=status,design_sha256=pin,source_revision_sha256=head,parts=len(ir["parts"]),
                  sheets=len(ir["drawings"]["sheets"]),operations=len(ir["operations"]),
                  layout=ir["materials"]["metrics"],blockers=ir["blockers"],areas=review["areas"])
    files["status.json"] = encode(report)
    files["index.html"] = index(files,status,revision)
    return report,files,dict(measurements=cad["solid_evidence"]["measurements"])


def index(files,status,revision,profile=False):
    from html import escape
    from urllib.parse import quote
    rows = "".join(f"<dt>{escape(k)}</dt><dd>{escape(str(v))}</dd>" for k,v in status.items())
    links = "".join(f'<li><a href="{quote(k)}">{escape(k)}</a></li>' for k in sorted(files))
    title = "Profile design" if profile else "Panel design"
    primary = [("drawings.pdf","Part drawings"),("views.svg","Assembly"),("sections.svg","Sections"),
               ("connections.csv","Connections"),("inspection-plan.csv","Inspection")] if profile else [
               ("drawings.html","Drawings"),("materials.html","Nesting"),("assembly.html","Assembly"),
               ("quality.html","Inspection")]
    primary.extend([("bom.csv","BOM"),("operations.csv","Operations")])
    nav = " · ".join(f'<a href="{k}">{v}</a>' for k,v in primary)
    return f"""<!doctype html><meta charset="utf-8"><title>{title} R{revision}</title>
<style>body{{max-width:920px;margin:4em auto;padding:1em;font:16px/1.6 system-ui;color:#173c38}}
dl{{display:grid;grid-template-columns:1fr 2fr}}dd{{margin:0}}ul{{columns:2}}a{{color:#006659}}</style>
<h1>{title} · R{revision}</h1>
<p>Design study only. Check the supplied design inputs and the generated model against the selected
product before use. A project link does not establish a geometry match or authorize fabrication.</p>
<p>{nav}</p>
<dl>{rows}</dl><h2>Files</h2><ul>{links}</ul>""".encode()
