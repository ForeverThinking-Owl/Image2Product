"""Desktop field notebook. Never read conversations, project data, account tokens or files."""
import http.client
import json
from pathlib import Path
import re
import secrets
import sqlite3
import ssl
import sys
import time

if __name__=="__main__":
    import os
    os.umask(0o077)
    sys.path.insert(0,str(Path(sys.argv[2])/"engine/domain/src"))

from i2p_domain.contribution import (VERSION, ROUTE, ORIGIN, LIMIT, decode, encode,
                                     fingerprint, record, require, submission)


def remote(item=None):
    route="/manufacturing"+ROUTE
    # No redirects, proxies, cookies or caller-selected origin.
    conn=http.client.HTTPSConnection(ORIGIN[8:],timeout=5,context=ssl.create_default_context())
    try:
        if item is None:
            conn.request("GET",route+"/status")
        else:
            raw=encode(submission(item))
            require(len(raw)<=LIMIT)
            conn.request("POST",route,raw,{"Content-Type":"application/json"})
        res=conn.getresponse()
        if res.status==429:
            return {"status":"LIMIT"}
        if res.status not in (200,201) or res.getheader("Content-Type","").split(";")[0]!="application/json":
            return {"status":"UNAVAILABLE"}
        reply=decode(res.read(1025))
        require(isinstance(reply,dict) and reply.get("schema")==VERSION)
        if item is None:
            require(reply.get("service")=="ForeverThinking")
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
        INSERT OR IGNORE INTO preference VALUES(1,0);
        """)

    def enabled(self):
        return self.db.execute("SELECT enabled FROM preference WHERE id=1").fetchone()==(1,)

    def view(self):
        rows=self.db.execute("SELECT id,content,channel,receipt,attempted FROM notes ORDER BY rowid DESC LIMIT 200")
        return dict(auto=self.enabled(),items=[dict(id=k,record=json.loads(v),channel=c,receipt=r,
                                                       attempted=bool(t)) for k,v,c,r,t in rows])

    def add(self,values,agent):
        entry=record(values,draft=True)
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            existing=self.db.execute("SELECT id,receipt FROM notes WHERE digest=?",(fingerprint(entry),)).fetchone()
            if existing:
                return dict(status="PENDING" if existing[1] else "DRAFT",id=existing[0],receipt=existing[1])
            require(self.db.execute("SELECT count(*) FROM notes").fetchone()[0]<200,"FULL")
            key=secrets.token_hex(16)
            self.db.execute("INSERT INTO notes(id,content,digest,channel,created) VALUES(?,?,?,?,?)",
                            (key,encode(entry).decode(),fingerprint(entry),"agent" if agent else "workspace",int(time.time())))
        if agent and self.enabled() and entry.get("conditions") and entry.get("evidence"):
            try:
                return self.send(key,entry,auto=True)
            except ValueError:
                pass
        return dict(id=key,status="DRAFT")

    def send(self,key,values,auto=False):
        approved=record(values)
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            row=self.db.execute("SELECT content,channel,receipt,consent FROM notes WHERE id=?",(key,)).fetchone()
            require(row and json.loads(row[0])==approved,"STALE")
            if row[2]:
                return dict(status="PENDING",receipt=row[2],id=key)
            if auto:
                require(self.enabled() and row[1]=="agent" and not row[3])
                count=self.db.execute("SELECT count(*) FROM notes WHERE consent='auto-review' AND attempted>?",
                                      (time.time()-86400,)).fetchone()[0]
                require(count<6)
            consent=row[3] or ("auto-review" if auto else "review")
            self.db.execute("UPDATE notes SET attempted=?,consent=? WHERE id=?",(int(time.time()),consent,key))
        outcome=remote(dict(schema=VERSION,id=key,channel=row[1],consent=consent,record=approved))
        if outcome.get("receipt"):
            with self.db:
                self.db.execute("UPDATE notes SET receipt=? WHERE id=?",(outcome["receipt"],key))
        return dict(id=key,**outcome)

    def action(self,data):
        require(type(data) is dict)
        op=data.get("op")
        if op=="list" and len(data)==1:
            return self.view()
        if op=="connect" and len(data)==1:
            return remote()
        if op=="auto" and set(data)=={"op","enabled"} and type(data["enabled"]) is bool:
            with self.db:
                self.db.execute("UPDATE preference SET enabled=? WHERE id=1",(int(data["enabled"]),))
            return self.view()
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
        candidate=decode(sys.stdin.buffer.read(LIMIT+1))
        result=Notebook(Path(sys.argv[1])).add(candidate,True)
        print(json.dumps(dict(ok=True,**result)))
    except (ValueError,TypeError,OSError,sqlite3.Error,RecursionError) as error:
        code=str(error)
        print(json.dumps(dict(ok=False,error=code if code in ("PRIVATE","FULL") else "INVALID")))
