"""Shared engineering guidance and bounded, proposal-only case matching."""
from collections import Counter

from i2p_math.registry import lookup
from . import __version__
from .contracts import require
from .design import fingerprint, kit_recipe
from .design_search import SHAPE, REDUCTIONS
from .discovery import DIRECT

VERSION = "i2p-design-experience/1.0"
SURFACE_FIELDS = (*SHAPE, *REDUCTIONS, "strips")
GUIDE = {
    "structure": ("furniture.parametric_structure", "i2p_structure_draft",
                  "Keep user targets fixed. Review member contacts and all unassigned roles."),
    "component": ("manufacturing.layered_assembly", "i2p_component_assembly",
                  "Use finished faces for mates. Recheck layer order, profile radii and interference."),
    "surface": ("engineering.soft_surface", "i2p_surface_study",
                "Preserve the new product's indentation and pressure curve. Recheck the compression domain."),
    "cover": ("manufacturing.cover_development", "i2p_surface_study",
              "Check every strip and sampled state against the current limits. Unknown limits stay unchecked."),
    "topology": ("geometry.adaptive_surface", "i2p_topology_plan",
                 "Check continuity, span and cell budget before trim. Verify parent fit separately."),
    "search": ("optimization.discrete_frontier", "i2p_design_optimize",
               "Keep the target's bounds and priorities. Review alternatives before G11 execution.")
}


def guide(stages=None):
    rows = []
    for stage, (key, tool, rule) in GUIDE.items():
        if stages is None or stage in stages:
            item = lookup(key)
            rows.append(dict(stage=stage, tool=tool, rule=rule, algorithm=key, version=item["version"],
                             assumptions=item["assumptions"]))
    return rows


def context(request, start):
    """Separate family, structural compatibility and the local foam interface."""
    target = start["target"]
    route = next(r for r in start["routes"] if r["id"] == target["id"])
    family = route["family"]
    roles = set(target.get("roles", []))
    roles.update(p["role"] for p in target.get("parts", []) if p["state"] in DIRECT)
    structure = {"family": family}
    stages = ["search"]
    geometry = {}
    if "proposal" in request:
        proposal = request["proposal"]
        layout = proposal.get("layout", start["suggested_layout"])
        structure.update(layout=layout, definition=proposal.get("definition"),
                         profiles={k: v["type"] for k, v in proposal.get("profiles", {}).items()})
        stages.append("structure")
        geometry["parameters"] = {k: v["value_mm"] for k, v in proposal.get("parameters", {}).items()}
    recipe = request.get("recipe")
    if "kit" in request:
        recipe = kit_recipe(family, request["kit"])
        structure["mode"] = "kit"
    elif recipe is not None:
        structure.update(mode="recipe", anchors=[{k: v[k] for k in ("id", "component", "relative_to", "align")}
                                                  for v in recipe["instances"]])
    local = materials = None
    if recipe:
        stages.append("component")
        cards = recipe["materials"]
        materials = fingerprint(cards)
        layers = {}
        for key, section in recipe["components"].items():
            names = [section["core_material"]]+[v["material"] for v in section["layers"]]
            layers[key] = dict(profile=section["profile"]["type"], build=section["build"],
                               kinds=[cards[name]["kind"] for name in names])
        structure["sections"] = layers
        geometry["assembly"] = [recipe["components"], recipe["instances"]]
        if "study" in request:
            study = request["study"]
            stages.extend(["surface", "cover"])
            instance, _, layer = study["foam_id"].rpartition("__")
            component = next((v["component"] for v in recipe["instances"] if v["id"] == instance), None)
            if component in layers:
                local = fingerprint([layers[component], layer, study["cover"]["warp_axis"], "compression" in study])
    if "design" in request:
        stages.append("topology")
    return dict(family=family, roles=sorted(roles), stages=stages, structure=fingerprint(structure),
                geometry=fingerprint(geometry), materials=materials, surface=local,
                conditions=fingerprint(request.get("study")))


def failure_type(row):
    # Expose fixed categories only. Solver messages may contain project-local identifiers.
    reason = row.get("reason", "")
    for prefix, kind in (("interfering parts", "INTERFERENCE"), ("Outside envelope", "OUTSIDE_ENVELOPE"),
                         ("No mating area", "MISSING_MATE"), ("Fillet consumes", "EXCESSIVE_RADIUS"),
                         ("Cell budget", "SUBDIVISION_BUDGET"), ("Compression exceeds", "COMPRESSION_DOMAIN")):
        if reason.startswith(prefix):
            return kind
    return row["status"]


def summarize(info, result):
    records = result["candidates"]
    selected = result["selected"]
    ranked = result["ranked"]
    feasible = {c["id"]: c for c in records if c["id"] in ranked}
    # Keep correlated choices intact. A marginal interval is never a joint feasibility claim.
    shortlist = list(dict.fromkeys([selected, *result["pareto"], *ranked]))[:12] if selected else []
    axes = []
    for i, axis in enumerate(result["search"]["variables"]):
        samples = [v["values"][i] for v in feasible.values()]
        axes.append(dict(field=axis["field"], key=axis.get("key"), baseline=records[0]["values"][i],
                         sampled_range=[min(samples), max(samples)] if samples else None))
    failures = Counter(failure_type(c) for c in records if c["status"] != "FEASIBLE")
    exceeded = Counter(k for c in records for k in c.get("exceeded", []))
    violations = Counter(b["metric"] for c in records for b in c.get("violations", []))
    return dict(schema_version=VERSION, engine=__version__, context=info,
                algorithms={r["algorithm"]: r["version"] for r in guide(info["stages"])},
                search_sha256=result["search_sha256"], selected=selected, evaluated=len(records),
                criteria={k: result["search"][k] for k in ("bounds", "objectives")},
                failures=dict(failures), outcomes=result["outcomes"], exceeded=dict(exceeded), violated_bounds=dict(violations),
                baseline_status=records[0]["status"], baseline_metrics=records[0].get("metrics"),
                selected_metrics=feasible[selected]["metrics"] if selected else None,
                plan_sha256=feasible[selected]["plan_sha256"] if selected else None,
                warnings=feasible[selected]["warnings"] if selected else [],
                axes=axes, examples=[dict(id=k, values=feasible[k]["values"]) for k in shortlist])


def match(info, record):
    require(record["schema_version"] == VERSION, "Incompatible design case schema")
    if record.get("record_type") == "ENGINEERING_OPTIMIZATION":
        # Only a new G25 study can interpret the engineering variable tuple.
        return None
    other = record["context"]
    same = info["structure"] == other["structure"]
    local = bool(info["surface"] and info["surface"] == other["surface"])
    related = info["family"] is not None and info["family"] == other["family"]
    if not (same or local or related):
        return None
    changes = [k for k in ("family", "roles", "stages", "structure", "geometry", "materials", "surface", "conditions")
               if info[k] != other[k]]
    valid = {v["algorithm"]: v["version"] for v in guide(other["stages"])}
    if record["engine"] != __version__:
        changes.append("engine")
    if record["algorithms"] != valid:
        changes.append("algorithms")
    fields = {axis["field"] for axis in record["axes"]}
    compatible = (same and (not fields.intersection(SURFACE_FIELDS) or local)) or (local and fields <= set(SURFACE_FIELDS))
    return dict(relation="STRUCTURE" if same else "LOCAL_SURFACE" if local else "FAMILY",
                shared_roles=sorted(set(other["roles"]).intersection(info["roles"])), differences=changes,
                can_propose=bool(compatible and record["examples"] and "algorithms" not in changes))

def aggregate(matches):
    """A second saved selection or CAD check does not create new trials."""
    unique = {m["case"]["search_sha256"]: m["case"] for m in matches}
    summary = dict(distinct_searches=len(unique), sampled=sum(row["evaluated"] for row in unique.values()))
    for key in ("failures", "exceeded", "violated_bounds"):
        counts = Counter()
        for record in unique.values():
            counts.update(record[key])
        summary[key] = dict(counts)
    return summary
