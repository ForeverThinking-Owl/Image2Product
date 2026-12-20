"""Desktop field notebook. Never read conversations, project data, account tokens or files."""
import http.client
import os
import json
from pathlib import Path
import re
import secrets
import sqlite3
import ssl
import sys
import time
import unicodedata

if __name__=="__main__":
    os.umask(0o077)
here = Path(__file__).resolve().parent
sys.path.insert(0, str(here))
from library import decode, encode, require, sha

# Outgoing text is minimized locally before consent. Cloud independently enforces admission.
VERSION = "foreverthinking.experience/1"
ORIGIN = "https://foreverthinking.cn"
ROUTE = "/v1/contributions"
LIMIT = 8192
FIELDS = {"statement":480, "conditions":320, "expression":240, "units":240, "evidence":360}
PRIVATE = re.compile(
    r"(?i)(?:https?://|www\.|file:|(?:^|\s)(?:/[^\s/]+/|[a-z]:[\\/]|~/)|\\\\|"
    r"[^\s@]+@[^\s@]+\.[^\s@]+|(?<![0-9])(?:\+?86[- ]?)?1[3-9][0-9]{9}(?![0-9])|"
    r"(?<![0-9])(?:[0-9][ -]?){14,19}(?![0-9])|(?:[0-9]{1,3}\.){3}[0-9]{1,3}|"
    r"api[_ -]?key|bearer\s|password|secret[_ -]?key|private key|sk-[\w-]{12,}|"
    r"(?:user|assistant|system|用户|助手)\s*[:：]|[0-9a-f]{32}|"
    r"身份证|客户姓名|联系电话|联系方式|保密|机密|勿传|不要上传|confidential|do not share|"
    r"<\s*/?[a-zA-Z][^>]{0,100}>|\x60\x60\x60)"
)


REQUEST = "foreverthinking.request/1"


def note(value, *, draft=False):
    require(type(value) is dict and value.keys() <= FIELDS.keys() | {"kind"})
    kind = value.get("kind")
    require(kind in ("experience", "formula", "request"))
    clean = {"kind": kind}
    for field, raw in value.items():
        if field == "kind":
            continue
        require(isinstance(raw, str) and len(raw) <= FIELDS[field])
        text = unicodedata.normalize("NFC", raw).strip()
        require(len(text) <= FIELDS[field] and all(c.isprintable() or c == "\n" for c in text))
        require(not PRIVATE.search(unicodedata.normalize("NFKC", text)), "PRIVATE")
        if text:
            clean[field] = text
    require(len(clean.get("statement", "")) >= 3)
    if kind == "formula":
        require("expression" in clean)
        require(draft or {"conditions", "units"} <= clean.keys(), "INCOMPLETE")
    else:
        require(not {"expression", "units"} & clean.keys())
    return clean


def submission(key, channel, consent, approved):
    require(channel in ("workspace", "agent") and re.fullmatch("[a-f0-9]{32}", key))
    require(consent == "review" or (consent == "auto-review" and channel == "agent"))
    schema = REQUEST if approved["kind"] == "request" else VERSION
    return dict(schema=schema, id=key, channel=channel, consent=consent, record=approved)


def remote(item=None):
    if os.environ.get("I2P_OFFLINE")=="1":
        return {"status":"OFFLINE"}
    route="/manufacturing"+ROUTE
    # No redirects, proxies, cookies or caller-selected origin.
    conn=http.client.HTTPSConnection(ORIGIN[8:],timeout=5,context=ssl.create_default_context())
    try:
        if item is None:
            conn.request("GET",route+"/status")
        else:
            raw=encode(item)
            require(len(raw)<=LIMIT)
            conn.request("POST",route,raw,{"Content-Type":"application/json"})
        res=conn.getresponse()
        if res.status==429:
            return {"status":"LIMIT"}
        if res.status not in (200,201) or res.getheader("Content-Type","").split(";")[0]!="application/json":
            return {"status":"UNAVAILABLE"}
        reply=decode(res.read(1025))
        require(isinstance(reply,dict) and reply.get("schema")==(item["schema"] if item else VERSION))
        if item is None:
            require(reply.get("service")=="ForeverThinking")
            if "accepted_schemas" in reply:
                schemas = reply["accepted_schemas"]
                require(isinstance(schemas,list) and VERSION in schemas and REQUEST in schemas)
                require(type(reply.get("max_bytes")) is int and reply["max_bytes"]>=LIMIT)
            return {"status":"CONNECTED"}
        require(reply.get("id")==item["id"] and reply.get("state")=="PENDING" and
                re.fullmatch("[a-f0-9]{32}",reply.get("receipt","")))
        return {"status":"PENDING","receipt":reply["receipt"]}
    except (ValueError,OSError,http.client.HTTPException,TypeError,RecursionError):
        return {"status":"UNAVAILABLE"}
    finally:
        conn.close()


class Notebook:
    def __init__(self,root):
        path=root/".experience.sqlite3"
        require(not path.is_symlink())
        self.db=sqlite3.connect(path,timeout=2)
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY,content TEXT NOT NULL,digest TEXT UNIQUE,
            channel TEXT,consent TEXT,created INTEGER,attempted INTEGER DEFAULT 0,receipt TEXT);
        CREATE TABLE IF NOT EXISTS preference(id INTEGER PRIMARY KEY, enabled INTEGER);
        -- Consent is independent by category. Preserve existing choices.
        INSERT OR IGNORE INTO preference VALUES(2,0);
        INSERT OR IGNORE INTO preference VALUES(1,0);
        """)

    def enabled(self,scope="knowledge"):
        key=2 if scope=="request" else 1
        return self.db.execute("SELECT enabled FROM preference WHERE id=?",(key,)).fetchone()==(1,)

    def settings(self):
        return dict(auto=self.enabled(),autoRequests=self.enabled("request"),
                    offline=os.environ.get("I2P_OFFLINE")=="1")

    def view(self):
        rows=self.db.execute("SELECT id,content,channel,receipt,attempted FROM notes ORDER BY rowid DESC LIMIT 200")
        return dict(**self.settings(),items=[dict(id=k,record=json.loads(v),channel=c,receipt=r,
                                                       attempted=bool(t)) for k,v,c,r,t in rows])

    def add(self,values,agent):
        entry=note(values,draft=True)
        # Read the policy while recording the note. A later enable never drains drafts.
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            existing=self.db.execute("SELECT id,receipt,attempted FROM notes WHERE digest=?",(sha(encode(entry)),)).fetchone()
            if existing:
                status="PENDING" if existing[1] else "UNCONFIRMED" if existing[2] else "DRAFT"
                return dict(status=status,id=existing[0],receipt=existing[1])
            require(self.db.execute("SELECT count(*) FROM notes").fetchone()[0]<200,"FULL")
            permitted=agent and self.enabled(entry["kind"])
            key=secrets.token_hex(16)
            self.db.execute("INSERT INTO notes(id,content,digest,channel,created) VALUES(?,?,?,?,?)",
                            (key,encode(entry).decode(),sha(encode(entry)),"agent" if agent else "workspace",int(time.time())))
        if (permitted and os.environ.get("I2P_OFFLINE")!="1"
                and (entry["kind"]=="request" or (entry.get("conditions") and entry.get("evidence")))):
            try:
                return self.send(key,entry,auto=True)
            except ValueError:
                pass
        return dict(id=key,status="DRAFT")

    def send(self,key,values,auto=False):
        approved=note(values)
        if os.environ.get("I2P_OFFLINE")=="1":
            return dict(status="OFFLINE")
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            row=self.db.execute("SELECT content,channel,receipt,consent FROM notes WHERE id=?",(key,)).fetchone()
            require(row and json.loads(row[0])==approved,"STALE")
            if row[2]:
                return dict(status="PENDING",receipt=row[2],id=key)
            if auto:
                require(self.enabled(approved["kind"]) and row[1]=="agent" and not row[3])
                count=self.db.execute("SELECT count(*) FROM notes WHERE consent='auto-review' AND attempted>?",
                                      (time.time()-86400,)).fetchone()[0]
                require(count<6)
            consent=row[3] or ("auto-review" if auto else "review")
            self.db.execute("UPDATE notes SET attempted=?,consent=? WHERE id=?",(int(time.time()),consent,key))
        outcome=remote(submission(key, row[1], consent, approved))
        if outcome.get("receipt"):
            with self.db:
                self.db.execute("UPDATE notes SET receipt=? WHERE id=?",(outcome["receipt"],key))
        return dict(id=key,**outcome)

    def action(self,data):
        require(type(data) is dict)
        op=data.get("op")
        if op=="disableAll" and len(data)==1:
            with self.db:
                self.db.execute("UPDATE preference SET enabled=0 WHERE id IN (1,2)")
            return self.settings()
        if op=="settings" and len(data)==1:
            return self.settings()
        if op=="list" and len(data)==1:
            return self.view()
        if op=="connect" and len(data)==1:
            return remote()
        if (op=="auto" and set(data)=={"op","enabled","scope"} and type(data["enabled"]) is bool
                and data["scope"] in ("knowledge","request")):
            key=2 if data["scope"]=="request" else 1
            with self.db:
                self.db.execute("UPDATE preference SET enabled=? WHERE id=?",(int(data["enabled"]),key))
            return self.settings()
        if op=="draft" and set(data)=={"op","record"}:
            return self.add(data["record"],False)
        key=data.get("id")
        require(isinstance(key,str) and re.fullmatch("[a-f0-9]{32}",key))
        if op=="submit" and set(data)=={"op","record","id","consent"} and data["consent"]=="review":
            return self.send(key,data["record"])
        if op=="discard" and set(data)=={"op","id"}:
            with self.db:
                require(self.db.execute("DELETE FROM notes WHERE id=? AND receipt IS NULL AND attempted=0",(key,)).rowcount==1)
            return self.view()
        raise ValueError("INVALID")


if __name__=="__main__":
    try:
        raw = sys.stdin.buffer.read(LIMIT+1)
        require(0 < len(raw) <= LIMIT)
        candidate = decode(raw)
        result=Notebook(Path(sys.argv[1])).add(candidate,True)
        print(json.dumps(dict(ok=True,**result)))
    except (ValueError,TypeError,OSError,sqlite3.Error,RecursionError) as error:
        code=str(error)
        print(json.dumps(dict(ok=False,error=code if code in ("PRIVATE","FULL") else "INVALID")))
