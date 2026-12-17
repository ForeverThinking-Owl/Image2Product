"""HTTP-only solid requests. Bind every artifact to the advertised worker set and input."""
from base64 import b64decode
import os
from time import monotonic

from core_client import configured, digest, valid_hash, require
from library import sha

WORKERS = {
    "i2p-panel-solids/1": {"component_engine.py","fitting_engine.py","structure_engine.py"},
    "i2p-profile-solids/1": {"profile_worker.py","structure_engine.py"},
}


def capabilities(endpoint,protocol):
    require(os.environ.get("I2P_CAD_MODE","http")=="http","CORE_INVALID_CONFIGURATION")
    client = configured()
    client.connect()
    caps = client.request(endpoint)
    workers = caps.get("workers")
    require(caps.get("protocol")==protocol and isinstance(workers,dict) and set(workers)==WORKERS[protocol]
            and all(map(valid_hash,workers.values())) and isinstance(caps.get("cadquery_version"),str),
            "CORE_CAD_INCOMPATIBLE")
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
    return report,assets,workers
