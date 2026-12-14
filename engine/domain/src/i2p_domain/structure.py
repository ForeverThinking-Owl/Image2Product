"""Read-only nominal proposals. Discovery evidence never supplies dimensions."""
from collections import Counter
from copy import deepcopy

from i2p_math.execution import execute
from i2p_math.industries.furniture.parametric_structure import ALGORITHM
from i2p_math.registry import lookup

from .contracts import require, text
from .discovery import BOOK, DIRECT, LAYOUTS, product_analysis
from .structure_routes import brief_route


def _compare(subject, host, source, layout, members):
    review = product_analysis(source=source, host=host, subjects=[subject])["subjects"][0]
    require(not review["conflicts"], "Resolve conflicting evidence before drafting")
    if layout != "custom":
        require(layout in review["draft_layouts"], "Layout does not match a supported subject hypothesis")
    proposed = Counter(member["role"] for member in members)
    observed = Counter()
    for part in subject.get("parts", []):
        if part["state"] in DIRECT:
            observed[part["role"]] += part.get("count", 1)
    common = sorted(observed.keys() & proposed.keys())
    require(common or layout != "custom", "A custom subject draft must share a directly reported role")
    return {"subject_id": review["subject_id"], "family": review["family"],
            "evidence": subject, "label_issues": review["label_issues"],
            "shared_direct_roles": common,
            "role_comparison": [{"role": r, "reported_minimum": observed[r], "proposed_count": proposed[r]}
                                for r in sorted(observed.keys() | proposed.keys())],
            "scope": "Compare roles only. A proposed part, count or connection never establishes original construction."}


def structure_draft(layout, source=None, **args):
    require(set(args) <= {"definition", "subject", "host", "parameters", "brief"}, "Unexpected structure input")
    require(isinstance(layout, str) and (layout in LAYOUTS or layout == "custom"), "Unknown structure layout")
    require(("definition" in args) == (layout == "custom"), "Supply a definition only for a custom layout")
    definition = args.get("definition") if layout == "custom" else deepcopy(LAYOUTS[layout]["definition"])
    require("subject" in args or (source is None and "host" not in args), "Expected a single discovery subject")
    parameters = args.get("parameters", {})
    require(isinstance(parameters, dict) and len(parameters) <= 64, "Invalid parameter map")
    values = {}
    for key, item in parameters.items():
        require(isinstance(item, dict) and set(item) == {"value_mm", "basis", "reason"}, "Invalid dimension record")
        require(item["basis"] in ("USER_TARGET", "DESIGN_PROPOSAL"), "Declare a nominal target or a proposal")
        require(text(item["reason"], "dimension reason", 240).isprintable(), "Invalid dimension reason")
        values[key] = item["value_mm"]
    calculation = execute(ALGORITHM, {"definition": definition, "values_mm": values})
    result = calculation["result"]
    members = definition["members"]
    require(all(m["role"] in BOOK["roles"] for m in members), "Use discovery roles for all members")
    comparison = None
    if "brief" in args:
        require(source is None and "subject" not in args and "host" not in args,
                "A design brief cannot stand in for project evidence")
        route = brief_route(args["brief"])
        require(layout in route["layouts"], "Unsupported brief or incompatible layout")
        check_scope(route["family"], members)
        comparison = {"subject_id": route["id"], "brief": args["brief"], "scope": route["scope"],
                      "basis": "DESIGN_HYPOTHESIS", "measurements_verified": False}
    if "subject" in args:
        comparison = _compare(args["subject"], args.get("host", {}), source, layout, members)
    actions = {"NEED_PARAMETERS": "Supply missing nominal targets or reasoned proposals together.",
               "REVISE": "Resolve the geometry issue and recalculate.",
               "REVIEW_CONTACTS": "Review every extra contact and change the layout or declare the connection.",
               "READY_FOR_REVIEW": "Review the dimensions, assumptions and connections with the user."}
    return {"ok": True, "schema_version": "i2p-structure/1.0", **result,
            "layout": layout, "definition": definition, "parameters": parameters,
            "proposal_parameters": sorted(k for k, v in parameters.items() if v["basis"] == "DESIGN_PROPOSAL"),
            "source": source, "comparison": comparison, "reviewed": False, "measurements_verified": False,
            "calculation": {"algorithm_id": ALGORITHM, "version": lookup(ALGORITHM)["version"],
                            "backend": calculation["execution_backend"]},
            "next_action": actions[result["status"]],
            "limitations": ["Rectangular nominal members only. Curves, upholstery and hardware are outside this model.",
                            "No material, fabrication allowance, fastening, load or stability verification.",
                            "No engineering profile, reviewed revision, CAD job or machine operation is created."]}


def check_scope(family, members):
    card = BOOK["families"][family]
    roles = [m["role"] for m in members]
    require(roles.count(card["study_requires"]) == 1 and set(roles) <= set(card["study_roles"]),
            "Member roles incompatible with the proposed study scope")
