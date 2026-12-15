"""Read only verified specimen snapshots and prepare version-bound CSV submissions."""
import csv
import hashlib
import io
import json
import re
import subprocess
from pathlib import Path

from library import Projects, directory, read, require

FILES = ("inspection.html","inspection-results.csv","findings.csv","inspection-record.json","event.json")
HEADER = "revision_sha256 id sheet mark face nominal unit value error_mm".split()


def evidence(store, versions, files, *, selected=None):
    """Walk only committed event heads. A broken chain must not hide the design."""
    seen = set()
    heads = []
    path = store.folder/"quality-index"
    if path.exists():
        body = read(path,limit=4*1024*1024)
        require(hashlib.sha256(body[64:]).hexdigest().encode()==body[:64])
        heads = [value["digest"] for value in json.loads(body[64:]).values()]
    for digest in heads:
        pending = []
        prior = None
        while digest:
            require(re.fullmatch("[a-f0-9]{64}",digest) and len(pending)<24)
            folder = directory(store.folder,"inspection-"+digest)
            manifest = json.loads(read(folder/"manifest.json",digest))
            require(manifest["project_id"]==store.folder.name and set(manifest["files"])==set(FILES))
            for name in FILES:
                read(folder/name,manifest["files"][name])
            proof = json.loads(read(folder/"inspection-record.json",manifest["files"]["inspection-record.json"]))
            state = proof["state"]
            event = json.loads(read(folder/"event.json",manifest["files"]["event.json"]))
            pin = state["revision_sha256"]
            if selected is not None and pin not in versions:
                versions[pin] = dict(number=store.fetch(pin)["revision"],key=pin+"/")
            require(pin in versions and versions[pin]["number"]==proof["revision"]==event["revision"]
                    and event["pin"]==pin and proof["project_id"]==store.folder.name
                    and proof["history"][-1]==event and len(proof["history"])==state["event"]
                    and (prior is None or prior["history"][:-1]==proof["history"]))
            if selected is not None and pin==selected:
                require(proof["plan_sha256"]==versions[pin]["plan"])
                measured = {key:{k:v for k,v in result.items() if k in ("value","error_mm","status","margin_mm")}
                            for key,result in state["outcome"]["results"].items() if result.get("value") is not None}
                versions[pin].setdefault("verified",[]).append(dict(case=state["case_id"],event=state["event"],
                    specimen=state["specimen"],mode=state["mode"],status=state["outcome"]["status"],
                    digest=digest,readings=measured,findings=list(state["outcome"]["findings"])))
            pending.append((digest,folder,manifest,versions[pin],state))
            prior,digest = proof,manifest["parent"]
        require(prior and prior["state"]["event"]==1)
        for key,folder,manifest,version,state in pending:
            if key in seen:
                continue
            seen.add(key)
            prefix = version["key"]+folder.name+"/"
            for name in FILES:
                files[prefix+name]=(folder/name,manifest["files"][name])
            files[prefix+"manifest.json"]=(folder/"manifest.json",key)
            version.setdefault("evidence",[]).append(dict(prefix=prefix,case=state["case_id"],
                specimen=state["specimen"],event=state["event"],stage=state["stage"],mode=state["mode"],
                status=state["outcome"]["status"],acquisitions=state["acquisitions"]))
    for version in versions.values():
        version.get("evidence",[]).sort(key=lambda item:(item["case"],-item["event"]))


def for_review(store,pin,doc):
    if not (store.folder/"quality-index").exists():
        return [],False
    page = dict(number=doc["revision"],key=pin+"/",plan=doc["product_ir"]["quality"]["plan_sha256"])
    try:
        evidence(store,{pin:page},{},selected=pin)
        return sorted(page.get("verified",[]),key=lambda r:(r["case"],-r["event"])),False
    except (OSError,KeyError,ValueError,TypeError,AttributeError,IndexError,RecursionError):
        return [],True


def filled_rows(template,content):
    def rows(body):
        reader = csv.reader(io.StringIO(body.removeprefix("\ufeff")),strict=True)
        require(next(reader,None)==HEADER)
        return reader
    expected = {row[1]:row[:7] for row in rows(template)}
    seen,filled = set(),[]
    for row in rows(content):
        require(len(row)==9 and expected.get(row[1])==row[:7] and row[1] not in seen)
        seen.add(row[1])
        value,error = row[7:]
        if not value:
            require(not error)
            continue
        if row[6]=="flag":
            require(value.lower() in ("true","false") and not error)
        else:
            require(all(re.fullmatch(r"\d{1,10}(?:\.\d{1,12})?",n) for n in (value,error) if n))
        filled.append(",".join(row)+"\n")
    require(filled)
    return filled


def prepare_csv(runs,args):
    """Bind all rows, including blanks, to the current verified local delivery."""
    store = Projects(runs,args["project_id"])
    pin,doc = store.load()
    record = args["inspection"]
    acq = record["acquisition"]
    require(doc["revision"]==args["expected_revision"] and "readings" not in acq)
    template = read(store.delivery(pin)/"measurements.csv").decode("utf-8-sig")
    rows = filled_rows(template,acq["csv"])
    key = json.dumps([args["project_id"],record["case_id"],acq["id"]],ensure_ascii=False,separators=(",",":"))
    args.setdefault("request_id",hashlib.sha256(key.encode()).hexdigest())
    acq["csv"] = ",".join(HEADER)+"\n"+"".join(rows)
    return args


def submit(runs,root,node,item):
    require(set(item)=={"project","pin","csv","case","specimen","mode","stage","acquisition","expected","confirmed"}
            and item["confirmed"] is True)
    store = Projects(runs,item["project"])
    pin,doc = store.load()
    require(pin==item["pin"] and doc["state"]=="REVIEWED")
    folder = store.delivery(pin)
    template = read(folder/"measurements.csv").decode("utf8")
    rows = filled_rows(template,item["csv"])
    meta = item["acquisition"]
    require(set(meta)=={"id","operator","instrument","source","error_source","error_mm"})
    require(all(isinstance(x,str) and x.strip() and len(x)<=240 for x in meta.values()))
    require(all(re.fullmatch("[A-Za-z0-9][A-Za-z0-9_-]{0,51}",s) for s in
                (item["case"],item["specimen"],meta["id"])))
    require(item["mode"] in ("SIMULATED","REPORTED") and item["stage"] in ("FIRST_ARTICLE","IN_PROCESS","FINAL"))
    require(re.fullmatch(r"\d{1,10}(?:\.\d{1,12})?",meta["error_mm"]))
    number=item["expected"]
    require(type(number) is int and 0<=number<24)
    if number:
        versions={}
        cursor=pin
        while cursor:
            require(cursor not in versions and len(versions)<1000)
            record=store.fetch(cursor)
            versions[cursor]=dict(number=record["revision"],key="")
            cursor=record.get("parent")
        evidence(store,versions,{})
        require(any(r["case"]==item["case"] and r["event"]==number and all(r[k]==item[k]
                    for k in ("specimen","mode","stage")) for r in versions[pin].get("evidence",[])))
    groups=[",".join(HEADER)+"\n"]
    for row in rows:
        # Exported measurement fields are ASCII. Leave room for JSON escaping and metadata.
        require(row.isascii())
        if len(groups[-1])+len(row)>480*1024:
            groups.append(",".join(HEADER)+"\n")
        groups[-1]+=row
    require(number+len(groups)<=24)
    for i,chunk in enumerate(groups):
        acq=meta["id"] if len(groups)==1 else meta["id"]+"-b"+str(i+1)
        event=dict(operation="append" if number else "measure",case_id=item["case"],expected_event=number,
                   acquisition=dict(meta,id=acq,csv=chunk))
        if not number:
            event.update({k:item[k] for k in ("specimen","stage","mode")})
        request=dict(project_id=store.folder.name,expected_revision=doc["revision"],inspection=event)
        if doc.get("selection"):
            request["selection"]=doc["selection"]
        request["request_id"]=hashlib.sha256(json.dumps([store.folder.name,item["case"],acq]).encode()).hexdigest()
        proc=subprocess.run([node,str(Path(__file__).with_name("inspection.mjs")),str(root),str(runs)],
            input=json.dumps(request).encode(),capture_output=True,timeout=615,check=True)
        result=json.loads(proc.stdout)
        if not result["ok"]:
            return dict(ok=False,saved=i,error=result.get("error","CHECK_CASE"))
        number+=1
    return dict(ok=True,saved=len(groups),readings=len(rows))
