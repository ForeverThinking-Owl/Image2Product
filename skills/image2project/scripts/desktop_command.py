"""Validate desktop requests before opening a journal. No file or model operations."""
from dataclasses import dataclass
import re
import uuid

from library import require, encode, decode, sha

APPROVE = {"确认","确认方案","确认设计","approve","confirm","确认并导出","approve and export"}
EXPORT = {"导出","export","重试","retry","确认并导出","approve and export"}
RESUME = {"","恢复","继续","查看","状态","resume","status","history","历史","按你的建议继续"}
REPORT = {"engineering review","工程审阅","审阅报告"}
REFRESH_RULES = {"refresh rules","刷新规则"}

IDENTIFIER = re.compile(r"[A-Za-z0-9_.-]{1,96}")


def _fields(value, required, optional, label):
    require(isinstance(value, dict) and set(required) <= value.keys() <= set(required) | set(optional),
            "Unexpected or missing fields in " + label)


def request_digest(request):
    # Keep the original second digest slot empty. Images remain with the host.
    return sha(encode([request,None]))


def review_edit(request, text):
    patch = decode(text.removeprefix("I2P_EDIT ").encode())
    _fields(patch,("project_id","expected_revision","changes"),(),"review edit")
    changes = patch["changes"]
    _fields(changes,(),("finishes","width_mm","height_mm","depth_mm"),"review values")
    require(patch["project_id"]==request["project_id"] and changes and
            "changes" not in request and "observations" not in request and
            request.get("expected_revision",patch["expected_revision"])==patch["expected_revision"],
            "Conflicting project or review edit")
    return dict(request,**patch)


def project_identity(request, start):
    selection = request.get("selection")
    identity = None
    if "selection" in request:
        require(isinstance(selection,dict),"Invalid product selection")
        _fields(selection,("source_id","target_id"),("label",),"selection")
        pair = [selection[k] for k in ("source_id","target_id")]
        require(all(isinstance(v,str) and IDENTIFIER.fullmatch(v) for v in pair),
                "Invalid product identifier")
        if "label" in selection:
            label = selection["label"]
            require(isinstance(label,str) and label.strip() and len(label)<=80 and label.isprintable(),
                    "Invalid product label")
        identity = sha(b"i2p-selection:"+encode(pair))[:32]
    key = request.get("request_id")
    if "request_id" in request:
        require(isinstance(key,str) and IDENTIFIER.fullmatch(key),"Invalid request id")
    project_id = (sha(("i2p-project:"+key).encode())[:32] if key else uuid.uuid4().hex) if start else request["project_id"]
    if identity:
        if start:
            project_id = identity
        else:
            require(identity==project_id,"Different product selected. Start or resume that product separately.")
    return project_id


@dataclass(frozen=True)
class Command:
    project_id: str
    start: bool
    request: dict
    text: str
    action: str
    digest: str


CANDIDATE_ACTIONS = {"concepts","concept_draft","construction","construction_edit"}


def select_candidate(rows, key):
    row = next((r for r in rows if r["id"]==key),None)
    require(row,"Unknown candidate on this revision")
    return row


def candidate_action(operation, request):
    """Keep study reads separate from revision writes on both candidate paths."""
    keys = request.keys() & CANDIDATE_ACTIONS
    if not keys:
        return None
    key = next(iter(keys))
    require(len(keys)==1 and type(request[key]) is dict, "Supply one candidate action")
    if key in ("construction","construction_edit"):
        require(request.get("selection"), "Bind construction to the selected product")
    if operation=="project_start":
        require(key in ("concepts","construction"), "Start the project before choosing or editing")
        require(not request.keys() & {"review_stage","host_review","optimization"},
                "Use a separate candidate action")
        if key=="construction":
            require(request.get("request_id") and "correction_scope" not in request,
                    "Start construction with a request ID outside automatic correction")
    else:
        allowed = {"project_id","selection","expected_revision",key}
        if key!="concepts":
            allowed.add("request_id")
            require(request.get("request_id"), "Supply a new request ID for a candidate change")
        require(operation=="project_continue" and type(request.get("expected_revision")) is int
                and request.keys() <= allowed, "Use a separate candidate action on the current revision")
    return key


def prepare(operation,request):
    require(operation in ("project_start","project_continue"),"Invalid project operation")
    start = operation=="project_start"
    _fields(request, ("brief",) if start else ("project_id",),
            ("request_id","changes","observations","selection","construction")+(("reuse_project_id",) if start else ("reply","expected_revision","inspection","construction_edit")),
            "project request")
    text = request["brief"] if start else request.get("reply","")
    require(isinstance(text,str) and len(text)<=4000 and (not start or text.strip()), "Enter a short design brief")
    if not start and text.startswith("I2P_EDIT "):
        request = review_edit(request,text)
        text = ""
    action = "" if start else text.strip().lower().rstrip("。.!！")
    require(action not in APPROVE & EXPORT,"Confirm approval and export separately")
    if "inspection" in request:
        require(not {"reply","changes","observations"}.intersection(request),
                "Submit inspection evidence separately from edits or approval")
    return Command(project_identity(request,start),start,request,text,action,request_digest(request))
