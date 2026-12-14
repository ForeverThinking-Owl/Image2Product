"""Local project journal. Immutable snapshots and deliveries, replaceable pointers, OS-owned locks."""
import os
import re
import stat
import tempfile
import zipfile
import zlib
from io import BytesIO
from contextlib import contextmanager
from pathlib import Path
from i2p_application.revisions import decode, is_digest, sha
from i2p_domain.contracts import require
from .revisions import unsafe


def directory(parent, name, create=False):
    target = parent / name
    if create:
        target.mkdir(exist_ok=True)
    mode = target.lstat()
    require(stat.S_ISDIR(mode.st_mode) and not unsafe(mode), "Unsafe project directory")
    return target


def read(path, pin=None, limit=64*1024*1024):
    mode = path.lstat()
    require(stat.S_ISREG(mode.st_mode) and not unsafe(mode) and mode.st_size <= limit, "Invalid "+path.name)
    data = path.read_bytes()
    require(pin is None or sha(data) == pin, "Project integrity error in "+path.name)
    return data


def atomic(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)


def identity(key):
    require(isinstance(key,str) and re.fullmatch("[0-9a-f]{32}",key), "Invalid project or candidate id")
    return key


class Projects:
    def __init__(self, root, key, create=False):
        self.key = identity(key)
        self.root = Path(root)
        require(self.root.is_absolute() and self.root.resolve(strict=True)==self.root, "Unsafe runs root")
        folder = directory(self.root, ".projects-v2", create)
        self.folder = directory(folder, key, create)
        self.head = self.folder / "HEAD"

    @contextmanager
    def locked(self, inventory=False):
        path = self.folder.parent / "stock.lock" if inventory else self.folder / "lock"
        try:
            with path.open("xb") as f:
                f.write(b"0")
        except FileExistsError:
            read(path,limit=1)
        with path.open("r+b") as lock:
            try:
                if os.name=="nt":
                    import msvcrt
                    msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
                else:
                    import fcntl
                    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except OSError:
                raise ValueError("Project busy. Resume after the current edit.") from None
            yield

    def archive(self, image):
        if not image:
            return None
        data = read(Path(image["path"]),image["sha256"],20*1024*1024)
        atomic(self.folder / image["sha256"],data)
        return {k:v for k,v in image.items() if k!="path"}

    def load(self):
        if not os.path.lexists(self.head):
            return None, None
        pin = read(self.head,limit=64).decode()
        doc = self.fetch(pin)
        image = doc.get("image")
        if image:
            require(is_digest(image["sha256"]), "Invalid source identity")
            read(self.folder / image["sha256"],image["sha256"])
        return pin, doc

    def fetch(self, pin):
        require(is_digest(pin), "Invalid project pointer")
        folder = directory(self.folder, pin)
        doc = decode(read(folder/"project.json",pin))
        require(doc["project_id"]==self.key and doc["schema_version"]=="i2p-project/1.0", "Project mismatch")
        read(folder/"index.html",doc["page_sha256"])
        return doc

    def commit(self, data, page, claims=()):
        if not claims:
            return self._commit(data,page)
        # Serialize only the reservation and HEAD change. An obsolete pointer is inert
        # unless its owner still has a reviewed HEAD containing the same claim.
        with self.locked(inventory=True):
            index = directory(self.folder.parent,"stock-reservations",True)
            for claim in claims:
                require(is_digest(claim),"Invalid remnant identity")
                path = index/claim
                if not os.path.lexists(path):
                    continue
                owner = identity(read(path,limit=32).decode())
                if owner!=self.key:
                    _,doc = Projects(self.root,owner).load()
                    if doc and doc["state"]=="REVIEWED":
                        stock = doc["product_ir"].get("materials",{}).get("stock",[])
                        require(not any(r.get("claim")==claim and r["used"] for r in stock),
                                "Remnant already reserved by another reviewed project. Revise the stock selection.")
            for claim in claims:
                atomic(index/claim,self.key.encode())
            return self._commit(data,page)

    def _commit(self, data, page):
        pin = sha(data)
        with tempfile.TemporaryDirectory(dir=self.folder) as tmp:
            stage = directory(Path(tmp),"revision",True)
            (stage/"project.json").write_bytes(data)
            (stage/"index.html").write_bytes(page)
            stage.rename(self.folder/pin)
        atomic(self.head,pin.encode())
        return pin

    def candidate(self, key, receipt, names):
        parent = directory(directory(self.root,".concepts"),"component-candidates")
        folder = directory(parent,identity(key))
        require(is_digest(receipt),"Invalid component receipt")
        data = read(folder/"receipt.json",receipt)
        proof = decode(data)
        require(proof["preview_id"]==key and proof["schema_version"]=="i2p-component-candidate/1.0"
                and set(proof["files"])==set(names), "Candidate identity mismatch")
        return dict({"receipt.json":data}, **{k:read(folder/k,proof["files"][k]) for k in names})

    def publish(self, pin, assets):
        with tempfile.TemporaryDirectory(dir=self.folder) as tmp:
            stage = directory(Path(tmp),"delivery",True)
            with zipfile.ZipFile(stage/"project.zip","w",zipfile.ZIP_DEFLATED) as archive:
                for name,data in assets.items():
                    (stage/name).write_bytes(data)
                    archive.writestr(name,data)
            seal = sha(assets["manifest.json"])+sha(read(stage/"project.zip"))
            destination = "job-"+os.urandom(16).hex()
            stage.rename(self.folder/destination)
        atomic(self.folder/("delivery-"+pin),(destination+seal).encode())

    def delivery(self, pin, names):
        pointer = self.folder/("delivery-"+pin)
        if not os.path.lexists(pointer):
            return None
        token = read(pointer,limit=164).decode()
        require(re.fullmatch("job-[0-9a-f]{160}",token), "Invalid delivery pointer")
        folder = directory(self.folder,token[:36])
        manifest = decode(read(folder/"manifest.json",token[36:100]))
        require(manifest["revision_sha256"]==pin and set(manifest["files"])==set(names)
                and manifest["files"]["project.json"]==pin, "Stale project delivery")
        for name in names:
            read(folder/name,manifest["files"][name])
        read(folder/"project.zip",token[100:])
        return folder

    def audit_assets(self, folder, pin, names):
        # Re-read only the trusted inventory. Never extract archive paths.
        manifest = read(folder/"manifest.json")
        entries = decode(manifest)
        require(entries["revision_sha256"]==pin and set(entries["files"])==names,"Unexpected delivery inventory")
        assets = {name:read(folder/name,entries["files"][name]) for name in sorted(names)}
        assets["manifest.json"] = manifest
        try:
            with zipfile.ZipFile(BytesIO(read(folder/"project.zip"))) as archive:
                require(sorted(archive.namelist())==sorted(assets),"Incomplete or duplicate ZIP entries")
                for name,data in assets.items():
                    entry = archive.getinfo(name)
                    require(entry.file_size==len(data) and archive.read(entry)==data,"ZIP mismatch in "+name)
        except (zipfile.BadZipFile,RuntimeError,zlib.error,EOFError) as error:
            raise ValueError("Invalid project.zip") from error
        del assets["manifest.json"]
        return assets

    def save_audit(self, assets):
        # Regenerable derivatives have no authority over either project journal.
        key = sha("".join(sha(assets[k]) for k in sorted(assets)).encode())
        folder = directory(self.folder,"audit-"+key,True)
        for name,data in assets.items():
            atomic(folder/name,data)
        return folder

    def save_overview(self, data):
        path = self.folder/("overview-"+sha(data)+".html")
        atomic(path,data)
        return path

    @classmethod
    def recent(cls, root):
        """List a bounded set of checked heads. No briefs, paths, automatic selection or mutation."""
        try:
            parent = directory(Path(root),".projects-v2")
        except FileNotFoundError:
            return []
        heads = []
        for entry in parent.iterdir():
            if not re.fullmatch("[0-9a-f]{32}",entry.name):
                continue
            try:
                folder = directory(parent,entry.name)
                heads.append(((folder/"HEAD").lstat().st_mtime_ns,entry.name))
            except (OSError,ValueError):
                continue
        rows = []
        for _,key in sorted(heads,reverse=True)[:10]:
            try:
                store = cls(root,key)
                pin = read(store.head,limit=64).decode()
                doc = store.fetch(pin)
                ir = doc["product_ir"]
                rows.append(dict(project_id=key,revision=doc["revision"],design_state=doc["state"],
                                 created=doc["created"],envelope_mm=ir.get("envelope_mm"),parts=len(ir["parts"])))
            except (OSError,ValueError,KeyError,TypeError):
                rows.append(dict(project_id=key,design_state="UNAVAILABLE"))
        return rows

    def lease(self, pin, data=None):
        target = self.folder/("lease-"+pin)
        if data:
            atomic(target,data)
        return decode(read(target,limit=1024)) if os.path.lexists(target) else {}

    def record_failure(self, pin, data=None):
        target = self.folder/("error-"+pin)
        if data:
            atomic(target,data)
        return decode(read(target,limit=8192)) if os.path.lexists(target) else None

    def quality_index(self):
        path = self.folder/"quality-index"
        if not os.path.lexists(path):
            return {}
        raw = read(path,limit=4*1024*1024)
        require(sha(raw[64:]).encode()==raw[:64],"Inspection index integrity error")
        return decode(raw[64:])

    def quality_snapshot(self, digest):
        require(is_digest(digest),"Invalid inspection pointer")
        folder = directory(self.folder,"inspection-"+digest)
        manifest = decode(read(folder/"manifest.json",digest))
        require(manifest["project_id"]==self.key,"Mismatched inspection project")
        data = {}
        for name,h in manifest["files"].items():
            require(re.fullmatch("[a-z-]+[.](json|html|csv)",name),"Invalid inspection artifact")
            data[name] = read(folder/name,h)
        return folder,manifest,data

    def save_quality(self,index,case,summary,assets,encode):
        parent = index.get(case,{}).get("digest")
        manifest = encode(dict(project_id=self.key,parent=parent,files={name:sha(data) for name,data in assets.items()}))
        digest = sha(manifest)
        dest = self.folder/("inspection-"+digest)
        if os.path.lexists(dest):
            self.quality_snapshot(digest)
        else:
            with tempfile.TemporaryDirectory(dir=self.folder) as tmp:
                stage = directory(Path(tmp),"inspection",True)
                for name,data in assets.items():
                    (stage/name).write_bytes(data)
                (stage/"manifest.json").write_bytes(manifest)
                stage.rename(dest)
        data = encode({**index,case:dict(summary,digest=digest)})
        require(len(data)<4*1024*1024-64,"Inspection index full")
        atomic(self.folder/"quality-index",sha(data).encode()+data)
        return dest
