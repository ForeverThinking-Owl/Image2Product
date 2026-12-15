"""Local design memory derived from verified review chains. No separate customer database."""
from collections import Counter
import re

from library import Projects, directory, is_local, project_parent, review_file

METHODS = {"material","thickness_mm","divider_mount","interior_supports"}


def comparable(ir):
    facts = ir["facts"]
    return tuple(facts.get(k,{}).get("value") for k in
                 ("construction","sides","dividers","interior_supports","divider_mount","material","thickness_mm"))


def method(store,ir,reason):
    # Use only the latest approval, with a bounded walk across more recent drafts.
    pin,approved = store.load()
    for _ in range(8):
        if approved["state"]=="REVIEWED":
            break
        if not approved["parent"]:
            return
        approved = store.fetch(approved["parent"])
    else:
        return
    ref = approved["reviewed_revision"]
    if not ref or ref!=approved["parent"]:
        return
    draft = store.fetch(ref)
    receipt = draft.get("optimization")
    if not receipt or draft["state"]!="DRAFT" or draft["revision"]+1!=approved["revision"]:
        return
    patch = receipt["changes"]
    if not patch or set(patch)-METHODS or draft["product_ir"]!=approved["product_ir"]:
        return
    prior = store.fetch(draft["parent"])
    if comparable(prior["product_ir"])!=comparable(ir) or prior["revision"]+1!=draft["revision"]:
        return
    before,after,final = [review_file(store.folder,d)[1] for d in (prior,draft,approved)]
    if (before["report_sha256"]!=receipt["baseline_sha256"] or
            not receipt["report_sha256"]==after["report_sha256"]==final["report_sha256"] or
            before.get("structural_reasoning",{}).get("strategy")!=reason or final["status"]=="FAIL"):
        return
    if all(draft["product_ir"]["facts"][k]["value"]==v for k,v in patch.items()):
        return tuple(sorted(patch.items()))


def recall(root,owner,ir,reason):
    if reason not in ("COMPARE_TRADEOFFS","REDUCE_DEFLECTION"):
        return []
    records = []
    try:
        parent = project_parent(root)
        for entry in parent.iterdir():
            if entry.name==owner or not re.fullmatch("[a-f0-9]{32}",entry.name):
                continue
            try:
                folder = directory(parent,entry.name)
                if is_local(folder):
                    records.append(((folder/"HEAD").lstat().st_mtime_ns,entry.name))
            except (OSError,ValueError):
                continue
    except (OSError,ValueError):
        return []
    counts = Counter()
    for _,key in sorted(records,reverse=True)[:24]:
        try:
            trial = method(Projects(root,key),ir,reason)
            if trial:
                counts[trial] += 1
        except (OSError,ValueError,KeyError,TypeError,AttributeError,RecursionError):
            # Damage to a different journal must never change this project's state.
            continue
    return [dict(items) for items,_ in counts.most_common(3)]
