"""Read-only host handoff. Only original, locally verified receipts can resume a study."""
import json
from pathlib import Path

from i2p_domain.discovery import LAYOUTS, _fields, _host, _items, _name, product_analysis
from i2p_domain.structure import check_scope, structure_draft
from i2p_domain.structure_package import holds, stock_guide
from i2p_domain.structure_process import LIMITS, template
from i2p_domain.structure_routes import brief_route, subject_route
from i2p_math.contracts import require
from i2p_math.geometry.assembly_sequence import MAX_PARTS
from .cadquery_adapter import digest, regular
from .structure_cad import geometry
from .structure_preflight_intake import preflight
from .structure_process import snapshot
from .structure_verification import load_study, review

BASE = {**LIMITS, "ok": True, "schema_version": "i2p-structure-workflow/1.0",
        "manufacturing_status": "HOLD", "measurements_verified": False, "design_reviewed": False}
CAD = ("preview_id", "receipt_sha256")
STUDY = (*CAD, "study_id", "study_sha256")
PACKAGE = (*STUDY, "package_id", "package_sha256")


def step(base, stage, status, tool=None, arguments=None, fill=(), **data):
    result = dict(base, stage=stage, status=status, next_call=None, **data)
    available = result.pop("available_tools")
    if tool:
        seen = None if available is None else tool in available
        result["next_call"] = {"tool": tool, "arguments": arguments, "fill": list(fill),
                               "listed_by_host": seen, "executed": False}
        if seen is False:
            result.update(status="NEED_TOOL", pending_status=status)
    return result


def start(base, request, source):
    _fields(request, (), ("subjects", "briefs", "target_id", "proposal"), "workflow start")
    require(("subjects" in request) != ("briefs" in request), "Provide subjects or independent design briefs")
    if "briefs" in request:
        require(source is None, "A design brief has no archived evidence")
        routes = [brief_route(b) for b in _items(request["briefs"], 16, "briefs")]
        items = request["briefs"]
    else:
        items = request["subjects"]
        analysis = product_analysis(host=base["host"]["declared"], subjects=items, source=source)
        routes = [subject_route(s) for s in analysis["subjects"]]
    require(routes and len({r["id"] for r in routes}) == len(routes), "Expected distinct product IDs")
    base = dict(base, routes=routes, source=source)
    if "target_id" not in request:
        require("proposal" not in request, "A proposal requires one explicit target_id")
        return step(base, "G0", "NEED_TARGET")
    target = _name(request["target_id"], "target id")
    index = next((i for i, r in enumerate(routes) if r["id"] == target), None)
    require(index is not None, "Unknown target")
    row = routes[index]
    base.update(target_id=target, scope=row["scope"])
    if row["action"] != "CHOOSE_LAYOUT" or "proposal" not in request:
        require("proposal" not in request, "Resolve target routing before drafting")
        return step(base, "G0", row["action"])
    if source and source["recognition_sha256"] and len(source["subjects"]) > 1:
        require(source["selection"] == [target], "Obtain one confirmed selection for this recognized scene")
    proposal = request["proposal"]
    _fields(proposal, ("layout",), ("parameters", "definition", "profiles"), "proposal")
    require(proposal["layout"] in row["layouts"], "Layout does not match target")
    inputs = {k: v for k, v in proposal.items() if k != "profiles"}
    if "briefs" in request:
        inputs["brief"] = items[index]
    else:
        inputs.update(subject=items[index], host=base["host"]["declared"])
    draft = structure_draft(source=source, **inputs)
    check_scope(row["family"], draft["definition"]["members"])
    if draft["status"] != "READY_FOR_REVIEW":
        return step(base, "G1", draft["status"], draft=draft)
    model = geometry(draft, proposal.get("profiles", {}))
    if len(model["members"]) > MAX_PARTS:
        return step(base, "G1", "ASSEMBLY_LIMIT", draft=draft, max_members=MAX_PARTS)
    if source:
        inputs.update(run_id=source["run_id"], source_binding_sha256=source["source_binding_sha256"])
    if "profiles" in proposal:
        inputs["profiles"] = proposal["profiles"]
    return step(base, "G1", "REVIEW_CAD_INPUT", "i2p_structure_cad", inputs, draft=draft)


def resume(base, request, folder, configuration):
    _fields(request, ("target_id", "resume"), ("scenario", "profile", "trial"), "workflow resume")
    pins = request["resume"]
    require(isinstance(pins, dict) and any(pins.keys() == set(keys) for keys in (CAD, STUDY, PACKAGE)),
            "Supply complete contiguous receipt pairs")
    root = Path(folder)
    require(root.name == pins["preview_id"], "Wrong preview")
    raw = regular(root, "receipt.json", 32768)
    require(digest(raw) == pins["receipt_sha256"], "Changed CAD receipt")
    receipt = json.loads(raw)
    payload = regular(root, "request.json")
    require(digest(payload) == receipt["files"]["request.json"], "Changed CAD request")
    original = json.loads(payload)
    target = _name(request["target_id"], "target id")
    item = original.get("brief", original.get("subject"))
    require(item is not None and item["id"] == target, "The CAD request must identify the same target")
    require("scenario" not in request or set(pins) == set(STUDY), "Scenarios require the study checkpoint")
    require(not {"profile", "trial"}.intersection(request) or set(pins) == set(PACKAGE),
            "Profile and readings require the package checkpoint")
    require(all(isinstance(request[k], dict) for k in ("scenario", "profile", "trial") if k in request),
            "Omit unknown sections")
    # Continue with the original inputs. Never ask a new host to assert that
    # it saw a source image inspected by someone else.
    if "brief" in original:
        route = brief_route(item)
    else:
        saved = regular(root, "draft.json")
        require(digest(saved) == receipt["files"]["draft.json"], "Changed archived draft")
        previous = product_analysis(source=json.loads(saved)["source"], host=original.get("host", {}),
                                    subjects=[item])
        route = subject_route(previous["subjects"][0])
    require(original["layout"] in route["layouts"], "Target outside the supported workflow scope")
    design = {k: original[k] for k in ("layout", "parameters", "profiles", "definition") if k in original}
    definition = design["definition"] if "definition" in design else LAYOUTS[design["layout"]]["definition"]
    check_scope(route["family"], definition["members"])
    require(len(definition["members"]) <= MAX_PARTS, "Assembly member limit exceeded")
    args = dict(pins)
    handoff = {"target_id": target, "resume": pins}
    if receipt["run_id"] is not None:
        args["run_id"] = handoff["run_id"] = receipt["run_id"]
    base.update(target_id=target, target=item, basis="DESIGN_HYPOTHESIS" if "brief" in original else "DISCOVERY",
                checkpoint=args, resume_request=handoff, scope=route["scope"], proposal=design,
                source_binding_sha256=receipt["source_binding_sha256"],
                design_proposals=sorted(k for k, v in original["parameters"].items() if v["basis"] == "DESIGN_PROPOSAL"))
    pin = pins["receipt_sha256"]
    if "study_id" not in pins:
        model, _ = snapshot(folder, pin)
        base["component_option"] = dict(tool="i2p_component_assembly", arguments=args)
        return step(base, "G2", "NEED_PLAN", "i2p_structure_process", args, ["plan"],
                    members=model["members"], contacts=model["contacts"], template=template(model))
    if "package_id" in pins:
        report = preflight(folder, pin, pins["study_id"], pins["study_sha256"], pins["package_id"],
                           pins["package_sha256"], request.get("profile"), request.get("trial"))
        data = dict(preflight=report, holds=report["inherited_holds"])
        if report["status"] == "NEED_PROFILE":
            return step(base, "G6", report["status"], "i2p_structure_workflow", handoff, ["profile"], **data)
        return step(base, "G6", report["status"], **data)
    model, study, plan, read, _ = load_study(folder, pin, pins["study_id"], pins["study_sha256"])
    stock = stock_guide(study, plan)
    scenario = request.get("scenario")
    if scenario is None:
        return step(base, "G3", "NEED_SCENARIO", "i2p_structure_workflow", handoff, ["scenario"],
                    verification=review(model, study, plan, read, None, configuration), stock=stock)
    require({"assembly", "stability"} <= scenario.keys(), "Package planning needs both assembly and stability")
    verification = review(model, study, plan, read, scenario, configuration)
    return step(base, "G4", "REVIEW_FOR_PACKAGE", "i2p_structure_package", dict(args, scenario=scenario),
                ["stock"], stock=stock, verification=verification, holds=holds(verification))


def workflow(request, source, folder, configuration):
    host = _host(request.pop("host", {}))
    tools = request.pop("available_tools", None)
    if tools is not None:
        for name in _items(tools, 256, "host tools"):
            _name(name, "host tool")
        require(len(tools) == len(set(tools)), "Duplicate host tool")
    base = dict(BASE, host=host, available_tools=tools)
    if folder is None:
        return start(base, request, source)
    return resume(base, request, folder, configuration)
