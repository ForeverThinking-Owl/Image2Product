"""HTTP-only solid requests. Bind every artifact to the advertised worker set and input."""
from base64 import b64decode
import math
import os
from time import monotonic

from core_client import configured, digest, valid_hash, require
from library import sha

EVIDENCE = "i2p-solid-evidence/1"
PANEL = ("/api/v2/cad/solids", "i2p-panel-solids/2")
PROFILE = ("/api/v2/cad/profiles", "i2p-profile-solids/2")
WORKERS = {
    PANEL[1]: {"component","fitting","structure"},
    PROFILE[1]: {"profile","structure"},
}


def capabilities(endpoint,protocol,client=None):
    require(os.environ.get("I2P_CAD_MODE","http")=="http","CORE_INVALID_CONFIGURATION")
    if client is None:
        client = configured()
        client.connect()
    caps = client.request(endpoint)
    workers = caps.get("workers")
    require(caps.get("protocol")==protocol and isinstance(workers,dict) and set(workers)==WORKERS[protocol]
            and all(map(valid_hash,workers.values())) and isinstance(caps.get("cadquery_version"),str),
            "CORE_CAD_INCOMPATIBLE")
    require(caps.get("evidence")==EVIDENCE, "CORE_CAD_EVIDENCE_REQUIRED")
    return client,caps


def generate(endpoint,protocol,inputs,products):
    client,caps = capabilities(endpoint,protocol)
    workers = caps["workers"]
    request = dict(protocol=protocol,inputs=inputs,workers=workers)
    client.deadline = monotonic()+330
    reply = client.request(endpoint,request,timeout=325,limit=110*1024*1024,retry=False)
    require(reply.get("protocol")==protocol and reply.get("workers")==workers
            and reply.get("input_sha256")==digest(inputs) and reply.get("production_release")=="NONE"
            and reply.get("status")=="SUCCESS","CORE_CAD_IDENTITY_MISMATCH")
    report = reply.get("report")
    require(isinstance(report,dict) and report.get("ok") is True and reply.get("report_sha256")==digest(report)
            and isinstance(reply.get("files"),dict) and set(reply["files"])==set(products))
    assets = {}
    for name,file in reply["files"].items():
        require(isinstance(file,dict) and isinstance(file.get("data"),str))
        data = b64decode(file["data"],validate=True)
        require(0<len(data)<=16*1024*1024 and sha(data)==file.get("sha256"),"CORE_CAD_ARTIFACT_MISMATCH")
        assets[name] = data
    step = assets["assembly.step"]
    require(step.startswith(b"ISO-10303-21;") and step.rstrip().endswith(b"END-ISO-10303-21;"))
    evidence = reply.get("evidence")
    require(isinstance(evidence,dict) and reply.get("evidence_sha256")==digest(evidence)
            and evidence.get("schema_version")==EVIDENCE and evidence.get("unit")=="mm"
            and all(evidence.get(k)==reply[k] for k in ("workers","protocol","input_sha256","report_sha256"))
            and evidence.get("files")=={k:sha(v) for k,v in assets.items()}, "CORE_CAD_EVIDENCE_MISMATCH")
    measured = evidence.get("measurements")
    expected = set(inputs["parts"]) if "parts" in inputs else {m["id"] for m in inputs["members"]}
    require(isinstance(measured,dict) and set(measured)==expected, "CORE_CAD_INVENTORY_MISMATCH")
    return report,assets,workers,measured


def same_bounds(actual, expected):
    return (isinstance(actual,list) and len(actual)==len(expected)==6 and
            all(type(a) in (float,int) and type(b) in (float,int) and abs(a-b)<=1e-5
                for a,b in zip(actual,expected)))


def check_step(report, measured, members):
    """Compare the reimported STEP geometry to independently bound GLB and CAD records."""
    rows = report["members"]
    require(len(members)==len(rows)==len(measured)==report["step_solids"], "CORE_CAD_INVENTORY_MISMATCH")
    for part,row in zip(members,rows):
        key = part["id"]
        item = measured[key]
        lo = [part["origin_mm"][a] for a in "xyz"]
        hi = [lo[i]+part["size_mm"][a] for i,a in enumerate("xyz")]
        require(isinstance(item,dict) and row["id"]==key and same_bounds(item.get("bounds_mm"),lo+hi)
                and type(item.get("volume_mm3")) in (int,float) and item["volume_mm3"]>0
                and math.isclose(item["volume_mm3"],row["volume_mm3"],rel_tol=1e-7,abs_tol=1e-6),
                "CORE_CAD_STEP_MISMATCH",part=key)
