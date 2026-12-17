"""Bind explicit edits, host observations and reusable design facts to a revision."""
from copy import deepcopy

from library import require
from panel_contract import DIMS, LIMITS, OBSERVATIONS, UNITS, fields, scalar_or_feature
from . import panel_axes, project_constraints, project_stock
from . import project_appearance as appearance


def validate(key, value):
    if key=="workshop":
        from .workshop import validate as setup
        return setup(value)
    if key=="design_constraints":
        return project_constraints.validate(value)
    if key in ("stability","floor_contacts_mm"):
        from .structural_reasoning import validate as structural_input
        return structural_input(key,value)
    if key=="inspection_limits":
        from .project_quality import limits
        return limits(value)
    if key=="installation":
        from .project_installation import validate as installation
        return installation(value)
    if key in project_stock.FIELDS:
        return project_stock.validate(key,value)
    if key=="drawing_tolerances":
        from .project_drawings import tolerances
        return tolerances(value)
    if key=="finishes":
        return appearance.validate(value)
    if key in ("joint_service","joint_rules","movements","slots"):
        from .project_fittings import validate as feature
        return feature(key,value)
    if key == "members":
        from .project_structure import custom
        custom(value)
        return sorted(value, key=lambda x:x["id"])
    return scalar_or_feature(key, value)


def apply_facts(previous, parsed, changes, observations, revision, experience=None, *, parts=None):
    """Apply structured facts without parsing user text or issuing workflow commands."""
    require(all(f["basis"] in ("HOST_REPORTED","HOST_PROPOSAL","EXPERIENCE") for f in previous.values()),
            "Unsupported design fact source")
    facts = deepcopy(previous)
    def bound():
        project_constraints.preserve(previous,facts)
        if "stability" in changes and "stability" in facts:
            from .structural_reasoning import article
            facts["stability"]["article_sha256"] = article(facts)
        return facts
    fields(changes, (), UNITS, "project changes")
    fields(observations, (), OBSERVATIONS, "host observations")
    for kind, values in (("HOST_PROPOSAL", observations), ("HOST_REPORTED", parsed), ("HOST_REPORTED", changes)):
        # A scope label resets earlier overrides. Apply an accompanying patch last, independent of JSON order.
        for key in sorted(values,key=lambda k:k=="finishes"):
            value = values[key]
            if kind == "HOST_PROPOSAL" and key in facts and facts[key]["basis"] == "HOST_REPORTED":
                continue
            if values is changes and key in parsed:
                require(value == parsed[key], "Clarify the conflicting "+key)
            if value is None and values is changes:
                facts.pop(key, None)
                continue
            if key=="part_sizes":
                existing = facts.get(key,{}).get("value",{})
                value = panel_axes.patch(existing, value, parts)
                if not value:
                    facts.pop(key,None)
                    continue
            else:
                value = validate(key, value)
            if key=="cutting":
                value = dict(facts.get(key,{}).get("value",{}),**value)
            if key in ("inside","outside") and kind=="HOST_REPORTED" and "finishes" in facts:
                facts["finishes"]["value"].pop(key,None)
                if not facts["finishes"]["value"]:
                    del facts["finishes"]
            if key=="finishes":
                merged = dict(facts.get(key,{}).get("value",{}))
                for target,patch in value.items():
                    if patch is None:
                        merged.pop(target,None)
                    else:
                        base = {} if "preset" in patch else merged.get(target,{})
                        merged[target] = dict(base,**patch)
                value = validate(key,merged)
            if key in ("load_N","payload_N"):
                other = "load_N" if key=="payload_N" else "payload_N"
                require(other not in parsed and changes.get(other) is None, "Choose one service load basis")
                facts.pop(other,None)
            if key in facts and facts[key]["value"] == value:
                continue
            facts[key] = dict(value=value, unit=UNITS[key], basis=kind, source="Turn "+str(revision), revision=revision)
            if key=="design_constraints":
                old = previous.get(key,{})
                facts[key]["sources"] = {
                    field:old.get("sources",{}).get(field,old.get("source"))
                    if old.get("value",{}).get(field)==val else facts[key]["source"]
                    for field,val in value.items()}
    if experience and "members" not in facts:
        for k in ("material", "outside", "inside", "thickness_mm", "band_mm"):
            if k in experience["facts"] and k not in facts and k not in changes:
                facts[k] = dict(experience["facts"][k], basis="EXPERIENCE", revision=revision,
                                source=experience["identity"])
    if "members" in facts:
        require("front" not in facts and "divider_mount" not in facts,"Declare movement on explicit members")
        require(not set(facts).intersection(("interior_supports","sides","dividers","top","bottom","back_mm","thickness_mm")),
                "Edit explicit panel dimensions in members")
    values = {k:f["value"] for k,f in facts.items()}
    if values.get("construction") == "sheet":
        flat = dict(sides=0, top=True, bottom=False, dividers=0, back_mm=0, interior_supports=0, front="NONE")
        for key,value in flat.items():
            require(key not in values or values[key] == value, "Single sheet conflicts with " + key)
        require("height_mm" not in values or "thickness_mm" not in values or values["height_mm"] == values["thickness_mm"],
                "Single sheet height must equal thickness")
    elif values.get("construction") == "spans":
        require(values.get("sides") != 0, "Spans require side supports")
    for dim in DIMS:
        limit = facts.get(dim+"_limit_mm",{}).get("value")
        value = facts.get(dim+"_mm",{}).get("value")
        if limit is not None and value is not None:
            require(value <= limit, dim+" exceeds the recorded space limit")
    return bound()
