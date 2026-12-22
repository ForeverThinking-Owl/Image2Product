"""Loopback-only workspace manager for a single local user's project data."""
import csv
import json
import hashlib
import os
import re
import secrets
import subprocess
import sqlite3
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import unquote

ROOT, RUNS, SCRIPTS = (Path(x).resolve(strict=True) for x in sys.argv[1:4])
sys.path.insert(0,str(Path(__file__).resolve().parent))
from calculations import CalculationError, knowledge_catalog
import open_design
from library import Projects, project_parent, directory, read, atomic, review_file
import collaborative_review as joint
import local_consent
from design_target import apply_solid_goals
import production_guide
import decision_view
from review_view import localized_view, I18N
from contribute import Notebook
from inspection import evidence, submit

os.umask(0o077)
CONFIG, DOCS, NOTEBOOK = (Path(x).resolve(strict=True) for x in sys.argv[6:9])
if DOCS.name not in ("Resources","Documents") or directory(ROOT,DOCS.name)!=DOCS:
    raise ValueError("Invalid reference directory")
LABELS = ROOT/"catalog.json"
INDEX = ROOT/"index.html"
SESSION = ROOT/".workspace-session"

def workspace_template():
    """Inline trusted package assets so saved indexes also work without the server."""
    base = Path(__file__).parent
    template = (base/"workspace.html").read_text(encoding="utf-8")
    for name in ("workspace.css","workspace-labels.js","workspace-review.js","workspace-field.js"):
        slot = "/*"+name+"*/\n"
        if template.count(slot)!=1:
            raise ValueError("Invalid workspace template slot: "+name)
        template = template.replace(slot,(base/name).read_text(encoding="utf-8"))
    return template


TYPES = {"zip":"application/zip","html":"text/html", "csv":"text/plain", "json":"application/json", "pdf":"application/pdf",
         "svg":"image/svg+xml", "glb":"model/gltf-binary", "step":"application/step", "dxf":"application/dxf",
         "png":"image/png", "jpg":"image/jpeg", "webp":"image/webp","jpeg":"image/jpeg","txt":"text/plain","md":"text/plain","stp":"application/step"}
INVALID = (ValueError, OSError, KeyError, TypeError, RuntimeError, IndexError)


def system_language():
    # Use the desktop setting even when the host launches with a different browser locale.
    locale = ""
    try:
        if sys.platform=="darwin":
            result = subprocess.run(["/usr/bin/defaults","read","-g","AppleLanguages"],
                                    timeout=2,capture_output=True,text=True,check=True)
            locale = re.search(r"[a-zA-Z]{2,3}(?:[-_][a-zA-Z]+)*",result.stdout).group()
        elif os.name=="nt":
            import ctypes
            buf = ctypes.create_unicode_buffer(85)
            if ctypes.windll.kernel32.GetUserDefaultLocaleName(buf,len(buf)):
                locale = buf.value
    except (OSError,AttributeError,subprocess.SubprocessError):
        pass
    locale = locale or next((os.getenv(k) for k in ("LC_ALL","LC_MESSAGES","LANGUAGE","LANG") if os.getenv(k)),"")
    if locale.lower().startswith("zh"):
        return "zh"
    if locale.split(".")[0] in ("C","POSIX",""):
        return ""
    return "en"


LANGUAGE = system_language()



def language_script(home=False):
    marker = " data-home" if home else ""
    return f'<script data-locale="{LANGUAGE}"{marker}>{I18N.decode()}</script>'


TEMPLATE = workspace_template().replace("<!--LANGUAGE-->", language_script(home=True))


def compact(doc):
    ir = doc["product_ir"]
    panels = []
    faces = (ir.get("appearance") or {}).get("faces") or {}
    for part_id, part in ir["parts"].items():
        if "origin_mm" in part and "size_mm" in part:
            box = [part[k][a] for k in ("origin_mm","size_mm") for a in "xyz"]
            colors = []
            for face in ("x_max", "y_min", "z_max"):
                name = "band" if face=="y_min" and part_id+".band" in faces else face
                color = faces.get(part_id+"."+name,{}).get("color","")
                colors.append(color if isinstance(color,str) and re.fullmatch("#[a-fA-F0-9]{6}",color) else "")
            panels.append(box+colors)
    return dict(number=doc["revision"], state=doc["state"], created=doc["created"],
                note=doc.get("turn",{}).get("reply",""), size=ir.get("envelope_mm",{}),
                panels=panels, counts={k:len(ir.get(k,{})) for k in
                ("parts","connections","loads","tolerances","operations","criteria")})


def labels():
    if not LABELS.exists():
        return {}
    return json.loads(read(LABELS,limit=4*1024*1024))


def organize(change):
    if set(change)!={"id","name","star","archived","generation"}:
        raise ValueError()
    key = change["id"]
    if (not re.fullmatch("[a-f0-9]{32}",key) or type(change["name"]) is not str or
            len(change["name"])>80 or type(change["star"]) is not bool or
            type(change["archived"]) is not bool or type(change["generation"]) is not int or
            not (open_design.load(RUNS,key) if open_design.is_open(RUNS,key) else Projects(RUNS,key).load()[0])):
        raise ValueError()
    catalog = labels()
    version = catalog.get(key,{}).get("generation",0)
    if version!=change["generation"]:
        raise ValueError("Refresh workspace")
    catalog[key] = dict(name=change["name"].strip(),star=change["star"],archived=change["archived"],
                        generation=version+1)
    body = json.dumps(catalog,allow_nan=False).encode()
    if len(body)>4*1024*1024:
        raise ValueError()
    atomic(LABELS,body)


DOCUMENT_TYPES = {"pdf","png","jpg","jpeg","webp","md","txt","csv","glb","step","stp","dxf"}


def import_reference(name, source, size):
    # Copy a single local file. Never accept a path or replace an existing item.
    name = unquote(name,errors="strict")
    if (not name or name.startswith(".") or name.strip()!=name or len(name.encode())>220 or
            re.search(r'[\x00-\x1f\x7f/\\:*?"<>|]',name) or
            re.fullmatch(r"(?i:con|prn|aux|nul|com[0-9]|lpt[0-9])",name.split(".")[0].rstrip()) or
            Path(name).suffix.lower()[1:] not in DOCUMENT_TYPES):
        raise ValueError("Invalid reference")
    content = source.read(size)
    if len(content)!=size:
        raise ValueError("Incomplete reference")
    target = directory(ROOT,DOCS.name)/name
    with target.open("xb") as f:
        f.write(content)


def documents(files):
    # Only opt-in reference files. Never open links, scripts, settings or journals.
    directory(ROOT,DOCS.name)
    rows = []
    for folder,children,names in os.walk(DOCS,followlinks=False):
        base = Path(folder)
        children[:] = [n for n in children if not n.startswith(".") and (base/n).resolve()==base/n]
        for name in sorted(names):
            file = base/name
            if name.startswith(".") or file.suffix.lower()[1:] not in DOCUMENT_TYPES:
                continue
            try:
                stat = file.lstat()
                if not file.is_file() or stat.st_nlink!=1 or file.resolve()!=file or stat.st_size>64*1024*1024:
                    continue
                text = file.relative_to(DOCS).as_posix()
                key = "docs/"+hashlib.sha256(text.encode()).hexdigest()+file.suffix.lower()
                files[key] = (file,hashlib.sha256(read(file)).hexdigest())
                rows.append(dict(name=text,key=key,size=stat.st_size))
            except INVALID:
                continue
    return rows


def snapshot():
    projects, allowed, skipped = [], {}, 0
    catalog = labels()
    try:
        parent = project_parent(RUNS)
    except FileNotFoundError:
        return projects, allowed, skipped
    for entry in parent.iterdir():
        if not re.fullmatch("[a-f0-9]{32}",entry.name):
            continue
        try:
            if open_design.is_open(RUNS,entry.name):
                project,files = open_design.workspace(RUNS,entry.name,catalog.get(entry.name,{}))
                projects.append(project)
                allowed.update(files)
                continue
            store = Projects(RUNS,entry.name)
            pin, doc = store.load()
            if not doc:
                continue
            project = dict(id=entry.name,folder=str(entry), brief=doc["brief"], versions=[],meta=catalog.get(entry.name,{}),
                           selection=doc.get("selection",{}))
            files, seen = {}, set()
            while pin:
                if pin in seen or len(seen)>=1000:
                    raise ValueError("Invalid revision chain")
                seen.add(pin)
                version = compact(doc)
                report = None
                prefix = entry.name+"/"+pin+"/"
                version.update(key=prefix,files=[])
                files[prefix+"review/project.json"] = (entry/pin/"project.json",pin)
                files[prefix+"review/index.html"] = (entry/pin/"index.html",doc["page_sha256"])
                if "geometry" in doc["product_ir"]:
                    files.pop(prefix+"review/index.html")
                    g = doc["product_ir"]["geometry"]
                    version["counts"] = {k:len(g[k]) for k in ("parts","connections","operations")}
                    reviewed_solid = None
                    version.update(size={},panels=[],geometryRoute=g["route"])
                    for mode in ("review","files"):
                        try:
                            solid,assets = local_consent.geometry_report(entry,pin,doc,mode)
                            if mode=="review":
                                reviewed_solid = solid
                            elif reviewed_solid!=solid:
                                version["geometryWarning"] = True
                                continue
                            for name,value in assets.items():
                                files[prefix+"geometry/"+mode+"/"+name] = value
                            version["geometry_"+mode] = sorted(assets)
                            version["solidStatus"] = solid["status"]
                            if mode=="review":
                                files[prefix+"review/index.html"] = assets["index.html"]
                                files[prefix+"review/engineering.json"] = assets["checks.json"]
                                version["solidPending"] = solid["pending"]
                                version["priorGoals"] = (solid.get("lineage") or {}).get("prior_goals",[])
                                version["solidGoals"] = solid["goals"]
                                version["solidFindings"] = solid.get("findings",[])
                            version["size"] = dict(zip("xyz",solid["envelope_mm"]))
                        except FileNotFoundError:
                            pass
                        except INVALID:
                            version["geometryWarning"] = True
                try:
                    path,report = review_file(entry,doc)
                    loads = [dict(target=r["target"],value=r["value"],limit=r["limit"],
                                  margin=r["margin"],status=r["status"]) for r in report["checks"]
                             if r["metric"]=="max_deflection"]
                    version["decision"] = dict(status=report["status"],count=len(report["checks"]),
                        areas={k:row["status"] for k,row in report["areas"].items()},
                        loads=loads[:12],more=len(loads)>12,triggered=report["experience"]["triggered"])
                    if "geometryRoute" not in version:
                        files[prefix+"review/engineering.json"] = (path,doc["review_file_sha256"])
                except INVALID + (AttributeError,):
                    version["reviewWarning"] = True
                if (entry/("delivery-"+pin)).exists():
                    try:
                        folder = store.delivery(pin)
                        manifest = json.loads(read(folder/"manifest.json"))
                        assets = manifest["files"]
                        if any(not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]*",name) or
                               name.rsplit(".",1)[-1].lower() not in TYPES for name in assets):
                            raise ValueError("Unsupported file")
                        version["files"] = sorted(assets)
                        version["folder"] = str(folder)
                        for name,digest in assets.items():
                            files[prefix+"files/"+name] = (folder/name,digest)
                    except INVALID:
                        version["damaged"] = True
                if report and not version.get("reviewWarning"):
                    try:
                        status = "DAMAGED" if version.get("damaged") else "MANIFEST_ONLY" if version["files"] else "PENDING"
                        journal = joint.history(entry,pin,report)
                        version["collaboration"] = joint.summary(doc,pin,report,journal,status)
                        if "solidGoals" in version:
                            apply_solid_goals(version["collaboration"],version["solidGoals"],version["solidFindings"])
                        if not project["versions"] and status=="PENDING":
                            version["consent"] = local_consent.binding(doc,pin,report,journal)
                            if version.get("geometry_review") and not version.get("geometryWarning"):
                                version["consent"] = local_consent.geometry_binding(entry,doc,pin,journal)
                    except INVALID + (AttributeError,):
                        version["collaborationWarning"] = True
                if ("collaboration" in version and not version.get("collaborationWarning")
                        and not version.get("damaged") and not version.get("geometryRoute")
                        and doc["product_ir"].get("quality")):
                    try:
                        view = version["collaboration"]
                        failed = [row["id"] for row in view["checks"] if row["status"]=="FAIL"]
                        info,path,digest = production_guide.snapshot(store,pin,doc,
                            view["plugin"],failed,view["stages"]["process"]["host"])
                        version["shop"] = dict(quality=info["quality"],operations=info["operations"])
                        files[prefix+"review/production.html"] = (path,digest)
                    except INVALID + (AttributeError,IndexError):
                        version["shopWarning"] = True
                comparison = doc.get("automatic_study",{}).get("comparison")
                if comparison and report and not version.get("geometryRoute") and (comparison["candidates"] or doc["product_ir"].get("failed")):
                    try:
                        path,sha = decision_view.snapshot(store,pin,doc,comparison)
                        files[prefix+"review/decision.html"] = (path,sha)
                        version["optionsReview"] = dict(selected=comparison["selected"],count=len(comparison["candidates"]))
                    except INVALID + (AttributeError,IndexError):
                        version["optionsWarning"] = True
                project["versions"].append(version)
                pin = doc.get("parent")
                if pin:
                    doc = store.fetch(pin)
            try:
                evidence(store,{v["key"].split("/")[1]:v for v in project["versions"]},files)
            except INVALID + (AttributeError,):
                project["evidenceWarning"]=True
            for version in project["versions"]:
                if "collaboration" in version:
                    joint.attach_records(version["collaboration"], version.get("evidence", []),
                                         project.get("evidenceWarning", False))
            projects.append(project)
            allowed.update(files)
        except INVALID:
            skipped += 1
    projects.sort(key=lambda p:p["versions"][0]["created"],reverse=True)
    return projects, allowed, skipped


def connections():
    rows = []
    for host in ("workbuddy","pi","dsh","qwen","codex"):
        try:
            setup = json.loads(read(CONFIG/(".setup-"+host+".json"),limit=512))
            if not re.fullmatch("[0-9a-f]{12}",setup["build"]):
                continue
            row = dict(host=host,stage="configured",at=int(setup["at"]))
            rows.append(row)
            last = json.loads(read(CONFIG/(".agent-"+host+".json"),limit=512))
            if last["build"]==setup["build"] and last["stage"] in ("initialized","listed","registered","workspace"):
                row.update(stage=last["stage"],at=int(last["at"]))
        except INVALID:
            continue
    return rows


def render(url, offline=False):
    projects, files, skipped = snapshot()
    data = dict(language=LANGUAGE,projects=projects,knowledge=[],skipped=skipped,live=url,
                root=str(ROOT),storage=str(RUNS),offline=offline)
    data["connections"] = connections()
    data["documents"] = documents(files)
    data["references"] = str(DOCS)
    if offline:
        data["local"] = {k:v[0].as_uri() for k,v in files.items()}
    config = CONFIG/"image2project.mcp.json"
    receipt = CONFIG/"image2project.mcp.json.sha256"
    if offline and receipt.exists():
        try:
            data["config"] = json.loads(read(config,read(receipt,limit=64).decode(),limit=32768))
        except INVALID:
            pass  # A customized or missing config belongs to the user.
    payload = json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(",",":")).replace("<","\\u003c")
    return TEMPLATE.replace("/*WORKSPACE*/null",payload).encode(), files


def read_asset(target,digest):
    # Recheck every ancestor and the content pin on each read, including after an edit.
    if target.resolve(strict=True)!=target or not (RUNS in target.parents or DOCS in target.parents):
        raise ValueError("Invalid asset")
    return read(target,digest,limit=128*1024*1024 if target.suffix==".zip" else 64*1024*1024)


class Handler(BaseHTTPRequestHandler):
    def version_string(self):
        return "Image2Project"

    def log_message(self,*args):
        pass

    def respond(self,status,body=b"",mime="text/plain"):
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(body)))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Cross-Origin-Resource-Policy","same-origin")
        self.send_header("Content-Security-Policy","default-src 'none'; frame-ancestors 'self'; base-uri 'none'; "
                         "script-src 'self' 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src 'self' data: blob:; "
                         "frame-src 'self' blob:; connect-src 'self' blob: data:; worker-src blob:; form-action 'none'")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        s = self.server
        importing = self.path==s.prefix+"documents"
        mime = "application/octet-stream" if importing else "application/json"
        if (self.path not in (s.prefix+"authorize",s.prefix+"organize",s.prefix+"field",s.prefix+"documents",s.prefix+"inspection",s.prefix+"observe",s.prefix+"share-picks",s.prefix+"appearance") or self.headers.get_all("Host")!=[s.authority] or
                self.headers.get_all("Origin")!=["http://"+s.authority] or
                self.headers.get_all("Content-Type")!=[mime] or
                self.headers.get("Sec-Fetch-Site","same-origin")!="same-origin" or
                self.headers.get_all("Transfer-Encoding") or len(self.headers.get_all("Content-Length",[]))!=1):
            return self.respond(403)
        try:
            length = int(self.headers["Content-Length"])
            if importing:
                if not 0<length<=64*1024*1024:
                    return self.respond(413)
                names=self.headers.get_all("X-File-Name",[])
                if len(names)!=1:
                    return self.respond(400)
                import_reference(names[0],self.rfile,length)
            elif self.path==s.prefix+"appearance":
                if not 0<length<=128*1024:
                    return self.respond(413)
                try:
                    import appearance
                    from library import decode, encode
                    result = appearance.request(RUNS,decode(self.rfile.read(length)))
                except INVALID + (AttributeError,ArithmeticError,StopIteration):
                    return self.respond(409)
                s.last = time.monotonic()
                return self.respond(200,encode(result),"application/json")
            elif self.path in (s.prefix+"observe",s.prefix+"share-picks"):
                if not 0<length<=8192:
                    return self.respond(413)
                try:
                    from library import decode, encode
                    request = decode(self.rfile.read(length))
                    _,meta,doc = open_design.load(RUNS,request["project_id"])
                    result = open_design.observe(meta,doc,request,self.path==s.prefix+"share-picks")
                except INVALID + (AttributeError,ArithmeticError):
                    return self.respond(409)
                s.last = time.monotonic()
                return self.respond(200,encode(result),"application/json")
            elif self.path==s.prefix+"inspection":
                if len(sys.argv)<6:
                    return self.respond(403)
                if not 0<length<=8*1024*1024:
                    return self.respond(413)
                try:
                    result=submit(RUNS,ROOT,sys.argv[5],json.loads(self.rfile.read(length)))
                except INVALID + (csv.Error,AttributeError,subprocess.SubprocessError):
                    return self.respond(409)
                s.last=time.monotonic()
                ready(s.url,announce=False)
                return self.respond(200,json.dumps(result).encode(),"application/json")
            elif self.path==s.prefix+"field":
                if not 0<length<=8192:
                    return self.respond(413)
                try:
                    from library import decode, encode
                    data=decode(self.rfile.read(length))
                    book=Notebook(NOTEBOOK)
                    try:
                        result=book.action(data)
                    finally:
                        book.db.close()
                    s.last=time.monotonic()
                    return self.respond(200,encode(result),"application/json")
                except (ValueError,TypeError,RecursionError,sqlite3.Error) as error:
                    code=str(error)
                    return self.respond(400,encode({"error":code if code in ("INCOMPLETE","PRIVATE","FULL","STALE") else "INVALID"}),"application/json")
            else:
                if not 0<length<=2048:
                    return self.respond(413)
                action = local_consent.issue if self.path==s.prefix+"authorize" else None
                request = json.loads(self.rfile.read(length))
                if action:
                    action(RUNS,request)
                else:
                    organize(request)
            s.last = time.monotonic()
            ready(s.url,announce=False)
        except INVALID:
            return self.respond(409)
        self.respond(200,b'{"ok":true}',"application/json")

    def do_GET(self):
        s = self.server
        if (self.headers.get_all("Host")!=[s.authority] or self.headers.get_all("Origin",[]) not in
                ([],["http://"+s.authority]) or (self.headers.get("Sec-Fetch-Site")=="cross-site" and self.headers.get("Sec-Fetch-Mode")!="navigate") or
                not self.path.startswith(s.prefix)):
            return self.respond(403)
        key = self.path[len(s.prefix):]
        try:
            if key in ("","index.html"):
                body,s.assets = render(s.url)
                mime = "text/html; charset=utf-8"
            elif key=="knowledge":
                try:
                    catalog = knowledge_catalog()
                except CalculationError:
                    return self.respond(503, b'{"status":"PENDING"}', "application/json")
                body = json.dumps(dict(version=catalog["catalog_version"], entries=catalog["entries"])).encode()
                mime = "application/json"
            elif key=="connections":
                body=json.dumps(connections()).encode()
                mime="application/json"
            elif key.endswith("/review/focus") and key[:-5]+"production.html" in s.assets:
                # An open guide can only receive a short-lived same-revision presentation cue.
                project,pin,_,_ = key.split("/")
                try:
                    cue = json.loads(read(ROOT/".presentation-focus",limit=512))
                    if (cue.get("pin")!=pin or not 0<=time.time()-cue["created"]<90 or
                            read(project_parent(RUNS)/project/"HEAD",limit=64).decode()!=pin):
                        return self.respond(204)
                except INVALID + (AttributeError,):
                    return self.respond(204)
                return self.respond(200,json.dumps(cue).encode(),"application/json")
            elif key in s.assets:
                target,digest = s.assets[key]
                if key.endswith("/files/design.zip"):
                    project = key.split("/")[0]
                    _,current = open_design.workspace(RUNS,project,{})
                    if current.get(key)!=(target,digest):
                        return self.respond(409)
                body = read_asset(target,digest)
                if target.name=="preview.html" and RUNS in target.parents and (target.parent/"manifest.json").exists() and target.parent.parent.name=="history":
                    # Upgrade the live view from verified geometry without rewriting archived HTML.
                    body = open_design.live_preview(RUNS,key)
                mime = TYPES[target.suffix[1:].lower()]
                if mime=="text/html" and RUNS in target.parents:
                    body = localized_view(body,LANGUAGE)
                    mime += "; charset=utf-8"
                if mime=="text/plain":
                    mime += "; charset=utf-8"
            else:
                return self.respond(404)
        except INVALID:
            return self.respond(409)
        s.last = time.monotonic()
        self.respond(200,body,mime)


class Local(HTTPServer):
    def get_request(self):
        sock,peer = super().get_request()
        sock.settimeout(3)
        return sock,peer

    def handle_error(self,*args):
        pass


def background():
    # Reuse only a viewer with the same code and outbound policy.
    keys = ("I2P_OFFLINE",)
    policy = hashlib.sha256(json.dumps([str(SCRIPTS), *map(os.getenv, keys)]).encode()).hexdigest()
    # An OS lock disappears automatically when a host kills the viewer.
    lock = (ROOT/".workspace.lock").open("a+b")
    try:
        if os.name=="nt":
            import msvcrt
            msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except OSError:
        for _ in range(30):
            try:
                session=json.loads(read(SESSION,limit=1024))
                url=session["url"]
                if session.get("policy")!=policy:
                    return ready("")
                if session["runs"]==str(RUNS) and re.fullmatch(r"http://127\.0\.0\.1:[0-9]{1,5}/[0-9a-f]{48}/",url):
                    return ready(url)
                raise ValueError("Separate workspaces required")
            except FileNotFoundError:
                time.sleep(.05)
        return ready("")
    with Local(("127.0.0.1",0),Handler) as s:
        s.authority = "127.0.0.1:"+str(s.server_port)
        s.prefix = "/"+secrets.token_hex(24)+"/"
        s.url = "http://"+s.authority+s.prefix
        s.assets = {}
        s.timeout = 2
        atomic(SESSION,json.dumps(dict(url=s.url,runs=str(RUNS),policy=policy)).encode())
        try:
            ready(s.url)
            s.last = time.monotonic()
            stamp = INDEX.stat().st_mtime_ns
            while time.monotonic()-s.last < 1800:
                s.handle_request()
                if INDEX.stat().st_mtime_ns!=stamp:
                    stamp = INDEX.stat().st_mtime_ns
                    s.last = time.monotonic()
        finally:
            SESSION.unlink(missing_ok=True)
            ready("",announce=False)


def ready(url,announce=True):
    body,_ = render(url,True)
    atomic(INDEX,body)
    if announce:
        status = {"online":bool(url)}
        # Use the Windows URL association. Only an explicit CLI open may
        # launch a browser, never discovery, background refresh or shutdown.
        if os.name=="nt" and sys.argv[9:]==["--open"]:
            try:
                target = url if re.fullmatch(r"http://127\.0\.0\.1:[0-9]{1,5}/[0-9a-f]{48}/",url) else str(INDEX)
                os.startfile(target)
            except OSError:
                status["browser_error"] = True
        print(json.dumps(status),flush=True)
        sys.stdout.close()


if __name__=="__main__":
    if sys.argv[4]=="offline":
        ready("")
    else:
        try:
            background()
        except OSError:
            ready("")
