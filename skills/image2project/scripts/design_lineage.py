"""Keep prior requirements and measured comparators when the host restarts a design."""
import re
from library import Projects, require, is_local, atomic, read, encode, decode
from design_target import label, digest, evaluate_goal, DRAFT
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


def preserve_intent(prior,target):
    before,active = prior["acceptance"],target["acceptance"]
    require(not prior.get("source_sha256") or prior["source_sha256"]==target.get("source_sha256"),
            "Keep the original attachment digest")
    require(not prior["draft_only"] or target["draft_only"],"Preserve the draft-only restriction")
    require(set(before.get("locked_features",[]))<=set(active.get("locked_features",[])), "Preserve locked features")
    require(all(rule in active.get("protect",[]) for rule in before.get("protect",[])),
            "Preserve feature protection modes")
    require(all(item in active.get("requirements",[]) for item in before.get("requirements",[])),
            "Preserve explicit user requirements and feature bindings")
    if "front_use" in before:
        a,b = before["front_use"],active.get("front_use",{})
        require(a["feature"]==b.get("feature") and len(a["modes"])==len(b["modes"])
                and all(x=="PROPOSE" or x==y for x,y in zip(a["modes"],b["modes"])),
                "Preserve required band functions")
    features = {x["id"]:x for x in target["features"]}
    for old in prior["features"]:
        new = features.get(old["id"],{})
        if old["critical"]:
            require(new.get("critical") and old["kind"]==new["kind"],"Preserve the critical feature "+old["id"])
        for field in ("count","handle_counts"):
            if field in old:
                require(new.get(field)==old[field],"Keep observed "+field+" for "+old["id"]+". Propose additions separately")
        if "visual" in old:
            require("visual" in new and old["visual"]["size_px"]==new["visual"]["size_px"]
                    and all(path in new["visual"]["paths"] for path in old["visual"]["paths"])
                    and new["visual"].get("max_error_ratio",1)<=old["visual"].get("max_error_ratio",1),
                    "Keep observed paths for "+old["id"])
        require(all(link in new.get("relations",[]) for link in old.get("relations",[])),
                "Keep observed relationships for "+old["id"])
        if "photo_trace" in old:
            trace = new.get("photo_trace",{})
            require(all(trace.get(k)==old["photo_trace"][k] for k in ("size_px","seams_px","handles_px"))
                    and trace.get("max_error_ratio",1)<=old["photo_trace"]["max_error_ratio"],
                    "Keep the original photo coordinates for "+old["id"])
    for goal in before["goals"]:
        if goal.get("basis")=="USER_REQUIREMENT":
            require(goal in active["goals"],"Preserve user goal "+goal["id"])


def retain_intake(store,target,brief):
    """Under the selection lock, keep valid design constraints even if construction fails."""
    path = store.folder/"reference-intake.json"
    try:
        baseline = decode(read(path))
    except FileNotFoundError:
        baseline = None
    if baseline is not None:
        preserve_intent(baseline["target"],target)
        require(baseline["target"]["subject"]==target["subject"],"Keep the selected subject on retry")
        for prior in baseline["target"]["features"]:
            if prior.get("photo_trace"):
                current = next((f for f in target["features"] if f["id"]==prior["id"]),{})
                require(current.get("photo_trace")==prior["photo_trace"], "Keep the original trace on retry")
        require(not baseline["draft_only"] or target["draft_only"] or DRAFT.search(brief),"Keep draft-only authority")
    else:
        atomic(path,encode(dict(target=target,brief=brief,draft_only=bool(DRAFT.search(brief)))))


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
        preserve_intent(prior,target)
        require(not old.get("draft_only") or target["draft_only"],"Preserve the draft-only restriction")
        before = prior["acceptance"]
        for goal in before["goals"]:
            if goals.get(goal["id"])!=goal:
                retired[digest(goal)] = goal
        locked = before.get("locked_features",[])
        for f in prior["features"]:
            ref = f["id"]
            if features.get(ref)!=f:
                require(ref not in locked and (not f["critical"] or features.get(ref,{}).get("critical")),
                        "Preserve the critical feature "+ref)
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
        require(all(signatures.values()),"Bind every protected feature to the promoted model")
        for ref,expected in locked.items():
            reason = "Edit rejected. Locked feature changed: " if previous.get("product_ir",{}).get("geometry") else "Alternative changed locked geometry "
            actual = signatures.get(ref,{})
            changed = sorted(k for k in expected.keys()|actual.keys() if expected.get(k)!=actual.get(k))
            require(expected and actual==expected,reason+ref+" ["+", ".join(changed[:12])+
                    "]. Use geometry inspect on this revision. Keep the protected members and repair the interface.")
        locked = signatures
    if locked:
        doc["geometry_locks"] = locked


def previous_results(doc,values):
    prior = doc.get("design_lineage")
    if not prior:
        return None
    return dict(parent=prior["parent"],changed_features=prior["changed_features"],
                prior_goals=[evaluate_goal(g,values,epsilon_mm=1e-5) for g in prior["retired"]])
