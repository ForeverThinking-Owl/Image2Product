"""Keep prior requirements and measured comparators when the host restarts a design."""
import re
from library import Projects, require, is_local
from design_target import label, digest, evaluate_goal
from design_integrity import feature_locks


def validate_parent(value):
    require(type(value) is dict and set(value)=={"project_id","revision_sha256","reason"}
            and type(value["project_id"]) is str and re.fullmatch("[0-9a-f]{32}",value["project_id"])
            and type(value["revision_sha256"]) is str and re.fullmatch("[0-9a-f]{64}",value["revision_sha256"])
            and label(value["reason"]), "Bind an alternative to the reviewed project, revision hash and reason")


def related(store,doc):
    target = doc["design_target"]
    sel = doc["selection"]
    base = target.get("prior",{})
    for path in sorted(store.root.iterdir()):
        if path.name==store.key or not re.fullmatch("[0-9a-f]{32}",path.name):
            continue
        try:
            if path.resolve()!=path or not (path/"HEAD").is_file() or not is_local(path):
                continue
            pin,old = Projects(store.root,path.name).load()
        except (OSError,ValueError,TypeError,KeyError,AttributeError):
            # Like the project catalogue, ignore unavailable or unsupported journals.
            require(path.name!=base.get("project_id"), "Requested baseline is unavailable")
            continue
        other = old.get("design_target")
        if not other:
            continue
        prior = old["selection"]
        same_image = target.get("source_sha256") and target["source_sha256"]==other.get("source_sha256")
        same_source = same_image or sel["source_id"]==prior["source_id"]
        linked = path.name==base.get("project_id")
        same_subject = (sel["target_id"]==prior["target_id"] or
                        target["subject"].strip().casefold()==other["subject"].strip().casefold() or
                        (sel.get("label") and sel["label"].strip().casefold()==prior.get("label","").strip().casefold()))
        if same_source and (linked or same_subject):
            yield pin,old


def lineage(store,doc):
    target = doc["design_target"]
    parent = target.get("prior")
    peers = list(related(store,doc))
    if not peers and not parent:
        return None
    if not parent:
        pin,old = peers[0]
        raise ValueError("Same reference and subject. Resume it or supply design_target.prior with project_id "
                         +old["project_id"]+", revision_sha256 "+pin+" and a reason for the alternative")
    require(any(old["project_id"]==parent["project_id"] and pin==parent["revision_sha256"] for pin,old in peers),
            "Stale or unrelated alternative. Refresh the original revision first")
    active = target["acceptance"]
    goals = {g["id"]:g for g in active["goals"]}
    features = {f["id"]:f for f in target["features"]}
    retired,locks,changes = {},{},set()
    for pin,old in peers:
        prior = old["design_target"]
        require(not prior.get("source_sha256") or prior["source_sha256"]==target.get("source_sha256"),
                "Keep the original attachment digest")
        require(not old.get("draft_only") or target["draft_only"],"Preserve the draft-only restriction")
        before = prior["acceptance"]
        for goal in before["goals"]:
            if goals.get(goal["id"])!=goal:
                require(goal.get("basis")!="USER_REQUIREMENT","Preserve user goal "+goal["id"])
                retired[digest(goal)] = goal
        if "front_use" in before:
            a,b = before["front_use"],active.get("front_use",{})
            require(a["feature"]==b.get("feature") and len(a["modes"])==len(b["modes"])
                    and all(x=="PROPOSE" or x==y for x,y in zip(a["modes"],b["modes"])),
                    "Preserve required band functions")
        locked = before.get("locked_features",[])
        require(set(locked)<=set(active.get("locked_features",[])), "Preserve locked features")
        for f in prior["features"]:
            ref = f["id"]
            if features.get(ref)!=f:
                require(ref not in locked and (not f["critical"] or features.get(ref,{}).get("critical")),
                        "Preserve the critical feature "+ref)
                require("photo_trace" not in f or features.get(ref,{}).get("photo_trace"),
                        "Keep photo evidence for "+ref)
                changes.add(ref)
        inherited = old.get("design_lineage",{})
        for g in inherited.get("retired",[]):
            if goals.get(g["id"])!=g:
                retired[digest(g)] = g
        existing = old["product_ir"].get("geometry")
        signatures = feature_locks(existing) if existing else old.get("geometry_locks",inherited.get("locks",{}))
        for ref,signature in signatures.items():
            require(locks.setdefault(ref,signature)==signature,"Conflicting prior feature locks")
    require(len(retired)<=64,"Too many historical comparators. Continue the original design")
    return dict(parent=parent,retired=list(retired.values()),changed_features=sorted(changes),locks=locks)


def check_locks(doc,old):
    """Keep the first promoted geometry across intermediate route selections."""
    previous = old or {}
    locked = previous.get("geometry_locks") or doc.get("design_lineage",{}).get("locks",{})
    if not locked and previous.get("product_ir",{}).get("geometry"):
        locked = feature_locks(previous["product_ir"]["geometry"])
    geometry = doc["product_ir"].get("geometry")
    if geometry:
        signatures = feature_locks(geometry)
        for ref,expected in locked.items():
            reason = "Edit rejected. Locked feature changed: " if previous.get("product_ir",{}).get("geometry") else "Alternative changed locked geometry "
            require(expected and signatures.get(ref)==expected,reason+ref)
        locked = signatures
    if locked:
        doc["geometry_locks"] = locked


def previous_results(doc,values):
    prior = doc.get("design_lineage")
    if not prior:
        return None
    return dict(parent=prior["parent"],changed_features=prior["changed_features"],
                prior_goals=[evaluate_goal(g,values,epsilon_mm=1e-5) for g in prior["retired"]])
