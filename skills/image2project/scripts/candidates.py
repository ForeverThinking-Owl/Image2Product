"""One revision-bound candidate catalogue over separate host and Core generators."""
import os
import re

from i2p_domain.design import fingerprint
from i2p_math.contracts import require
from desktop_command import decode, sha, select_candidate
from library import atomic, encode, read
from candidate_geometry import panel_members, verify_panels
from i2p_domain import engineering_review
import concepts
import concept_view
import construction


def bind(study, pin, core):
    study.update(revision_sha256=pin, core=core)
    study["study_sha256"] = fingerprint(study)
    return study


def draft(store, pin, doc, core, selection):
    require("construction" not in doc, "Compare only while a construction study is active")
    require(set(selection)=={"candidate_id","study_sha256"}
            and type(selection["study_sha256"]) is str and re.fullmatch("[a-f0-9]{64}",selection["study_sha256"])
            and type(selection["candidate_id"]) is str and re.fullmatch("S[0-9]{2}",selection["candidate_id"]),
            "Invalid concept selection")
    digest = selection["study_sha256"]
    saved = decode(read(store.folder/("concepts-"+digest+".json"),limit=2*1024*1024))
    require(saved["revision_sha256"]==pin and saved["core"]==core,"Compare this revision again")
    study = bind(concepts.compare(doc,saved["options"]),pin,core)
    require(study["study_sha256"]==digest and encode(study)==encode(saved),"Concept study changed. Compare again.")
    row = select_candidate(study["candidates"],selection["candidate_id"])
    return study,row,panel_members(row)


def verify_draft(doc,pin,proposal,study,row,members,request,selection):
    ir = proposal.design["product_ir"]
    before = doc["product_ir"]["facts"]
    current = engineering_review.calculate(before,proposal.rules)[1]
    require(current["report_sha256"]==doc["review_sha256"],"Refresh rules and compare again")
    require(ir["facts"]["members"]["basis"]=="HOST_PROPOSAL" and ir["facts"]["members"]["value"]==members
            and all(ir["facts"].get(k)==v for k,v in before.items()),"Concept changed recorded evidence")
    verify_panels(ir,members)
    proposal.design["turn"] = dict(request,concept_draft=selection)
    proposal.design["concept_origin"] = dict(selection,baseline_revision_sha256=pin,
        spec=row["spec"],inputs=study["options"],screen_sha256=row["report_sha256"],
        convergence=study["convergence"],report_sha256=proposal.report["report_sha256"])


def show_concepts(store,response,study):
    for key,ext,body in (("concept_model",".json",encode(study)),
                         ("concepts",".html",concept_view.render(study).encode())):
        digest = study["study_sha256"] if ext==".json" else sha(body)
        path = store.folder/("concepts-"+digest+ext)
        if os.path.lexists(path):
            read(path,sha(body))
        else:
            atomic(path,body)
        response["files"][key] = str(path)

def present(store, pin, core, response, exploration, study, guided):
    """Scope IDs by generator. Only the active selection can drive the next edit."""
    entries = []
    if response["ok"] and exploration is not None:
        bind(exploration,pin,core)
        try:
            show_concepts(store,response,exploration)
        except (OSError,ValueError):
            response["concept_warning"] = "Check local study files. Recompare before drafting."
        concepts.handoff(response,exploration,guided)
        for row in exploration["candidates"]:
            eligible = row["panel_draft"] and "concept_warning" not in response
            entries.append(dict(source="concepts",id=row["id"],recommended=row["id"]==exploration["winner"],
                                action="concept_draft" if eligible else "compare"))
    if study:
        spec = study["spec"]
        for route in spec["routes"]:
            selected = route["id"]==spec["selected"]
            entries.append(dict(source="construction",id=route["id"],selected=selected,
                                action="edit" if selected else "select"))
        construction.handoff(response,study,guide=exploration is None)
    if entries and response["ok"]:
        response["candidate_catalog"] = dict(revision=response["revision"], revision_sha256=pin, entries=entries)
