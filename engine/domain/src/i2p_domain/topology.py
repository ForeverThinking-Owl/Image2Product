"""Keep product connectivity, local subdivision and new contact evidence separate."""
from i2p_math.contracts import exact, require
from i2p_math.execution import execute_standard
from i2p_math.geometry.topology import GRAPH, PATCHES
from .material_plan import known_text

LIMITS = dict(schema_version="i2p-topology/1.0", authority="CONCEPT_ONLY", manufacturing_status="HOLD",
              production_release="NONE", machine_execution="DISABLED")
SCOPE = ["Zone solids in local XYZ. Only the selected member's XY footprint transfers.",
         "Contact graphs do not establish fasteners, force paths or assembly feasibility.",
         "Parent cover, compression response, mounting and collision results are not recalculated for the new shape."]


def connectivity(nodes, contacts):
    edges = [[c["from"], c["to"]] for c in contacts]
    graph = execute_standard(GRAPH, dict(nodes=list(nodes), edges=edges))["result"]
    return dict(graph, contacts=contacts)


def members(geometry):
    nodes, parts = {}, {}
    definitions = {item["id"]: item for item in geometry["instances"]}
    for part in geometry["members"]:
        key, owner = part["id"], part["instance"]
        item = definitions.get(owner)
        node = nodes.setdefault(owner, dict(id=owner, component=item["component"] if item else None,
                                           relative_to=item["relative_to"] if item else None, layers=[]))
        shape = part["profile"]["type"]
        eligible = not part.get("inner") and shape in ("box", "rounded_rectangle", "pad", "bezier", "cylinder")
        spans = [part["size_mm"][k] for k in "xyz"]
        node["layers"].append(dict(id=key, material=part["material"], profile=shape, size_mm=spans,
                                   wraps=part.get("inner"), eligible=eligible and all(1 <= s <= 10000 for s in spans)))
        if node["layers"][-1]["eligible"]:
            parts[key] = part
    return nodes, parts


def product(geometry, report):
    nodes, parts = members(geometry)
    summary = connectivity(nodes, report["contacts"])
    return dict(summary, nodes=list(nodes.values()), groups=geometry["component_groups"],
                targets=list(parts), evidence="G8_PLANAR_CONTACTS"), parts


def plan(geometry, report, surface, design):
    graph, parts = product(geometry, report)
    result = dict(ok=True, **LIMITS, scope=SCOPE, product=graph, status="SELECT_MEMBER")
    return subdivision(result, parts, surface, design)


def subdivision(result, parts, surface, design):
    """Allow preflight on nominal members without inferring actual CAD contacts."""
    if surface is not None:
        result["surface_reference"] = dict(target_id=surface["reference"]["foam_id"],
                                           states=["free"] + (["compressed"] if surface["surface"]["compressed"] else []),
                                           original_pattern_status=surface["pattern"]["status"])
    if design is None:
        return result
    require(isinstance(design, dict), "Expected a design")
    required = ["target_id", "source", "policy"]
    if surface is not None:
        required.append("state")
    elif "heights_mm" in design:
        required.append("heights_mm")
    exact(design, required, "topology design")
    known_text(design["source"])
    key = design["target_id"]
    require(isinstance(key, str) and key in parts, "Choose a supported non-shell G8 member")
    target = parts[key]
    w, d, h = [target["size_mm"][k] for k in "xyz"]
    profile = dict(target["profile"])
    if profile["type"] == "pad":
        profile["type"] = "rounded_rectangle"
    if surface is not None:
        ref = result["surface_reference"]
        require(ref["target_id"] == key and surface["surface"]["size_mm"] == [w, d, h],
                "The G9 field belongs to another member")
        require(design["state"] in ref["states"], "Missing or invalid G9 state")
        poles = surface["surface"][design["state"]]["heights_mm"]
        basis = "G9_"+design["state"].upper()
    else:
        poles = design.get("heights_mm", [[h]*4 for _ in range(4)])
        basis = "CONTROL_NET" if "heights_mm" in design else "FLAT"
    layout = execute_standard(PATCHES, dict(span_mm=[w, d], heights_mm=poles, policy=design["policy"]))["result"]
    result.update(status="REVIEW_SUBDIVISION", target_id=key, instance=target["instance"], material=target["material"],
                  origin_in_parent_mm=target["origin_mm"], span_mm=[w, d], footprint=profile, basis=basis,
                  layout=layout, checks_pending=["TRIM", "COVERAGE", "ZONES", "INTERFACES", "STEP", "GLB"])
    return result
