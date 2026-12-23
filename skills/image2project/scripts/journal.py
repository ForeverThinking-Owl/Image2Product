"""Desktop writes and reservations for the same journal used by offline readers."""
from contextlib import contextmanager
import os
from pathlib import Path
import re
import stat
import tempfile

from library import Projects, atomic, decode, directory, project_parent, read, require, sha


def identity(key):
    require(isinstance(key,str) and re.fullmatch("[0-9a-f]{32}",key), "Invalid project or candidate id")
    return key


def is_digest(key):
    return isinstance(key,str) and re.fullmatch("[0-9a-f]{64}",key)


def asset(name):
    require(re.fullmatch("[a-zA-Z0-9_][a-zA-Z0-9_.-]*",name), "Invalid asset name")
    return name


@contextmanager
def project_lock(path):
    try:
        with path.open("xb") as f:
            f.write(b"0")
    except FileExistsError:
        # Windows denies reads of the locked byte. Validate metadata before trying the lock.
        info = path.lstat()
        require(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and info.st_size<=1 and path.resolve()==path,
                "Invalid project lock")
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


class Desktop(Projects):
    def __init__(self,root,key,create=False):
        self.root = Path(root)
        require(self.root.is_absolute() and self.root.resolve(strict=True)==self.root, "Unsafe runs root")
        if create:
            dest = project_parent(self.root)/identity(key)
            try:
                dest.mkdir()
            except FileExistsError:
                pass
            else:
                atomic(dest/".local-project",b"Image2Project/local/1\n")
        try:
            super().__init__(self.root,identity(key))
        except FileNotFoundError:
            raise ValueError("PROJECT_NOT_FOUND") from None
        self.head = self.folder/"HEAD"

    def load(self):
        return super().load() if os.path.lexists(self.head) else (None,None)

    def fetch(self,pin):
        doc = super().fetch(pin)
        require("audit" in doc and "intent" in doc and
                (doc["product_ir"]["required"] or "quality" in doc["product_ir"]), "Incomplete project record")
        return doc

    def _snapshot(self,dest,assets):
        # Publish a complete directory before advancing a replaceable pointer.
        with tempfile.TemporaryDirectory(dir=self.folder) as tmp:
            stage = directory(Path(tmp),"snapshot",True)
            for name,data in assets.items():
                (stage/asset(name)).write_bytes(data)
            stage.rename(dest)

    def locked(self, inventory=False):
        path = self.folder.parent / "stock.lock" if inventory else self.folder / "lock"
        return project_lock(path)

    def commit(self, data, page, claims=()):
        if not claims:
            if not self.head.exists():
                doc = decode(data)
                if doc.get("design_target"):
                    from design_lineage import lineage
                    with self.locked(inventory=True):
                        require(lineage(self,doc)==doc.get("design_lineage"), "Related design changed. Retry the start")
                        return self._commit(data,page)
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
                    _,doc = Desktop(self.root,owner).load()
                    if doc and doc["state"]=="REVIEWED":
                        stock = doc["product_ir"].get("materials",{}).get("stock",[])
                        require(not any(r.get("claim")==claim and r["used"] for r in stock),
                                "Remnant already reserved by another reviewed project. Revise the stock selection.")
            for claim in claims:
                atomic(index/claim,self.key.encode())
            return self._commit(data,page)

    def _commit(self, data, page):
        doc = decode(data)
        require(doc["project_id"] == self.key and sha(page) == doc["page_sha256"], "Revision content mismatch")
        pin = sha(data)
        self._snapshot(self.folder/pin,{"project.json":data,"index.html":page})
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
        return dict({"receipt.json":data}, **{k:read(folder/asset(k),proof["files"][k]) for k in names})

    def publish(self,pin,assets):
        require(is_digest(pin),"Invalid delivery revision")
        manifest = decode(assets["manifest.json"])
        require(manifest["revision_sha256"] == pin and manifest["files"]["project.json"] == pin and
                manifest["files"] == {k:sha(v) for k,v in assets.items() if k != "manifest.json"},
                "Delivery inventory mismatch")
        seal = sha(assets["manifest.json"])
        destination = "dir-"+os.urandom(16).hex()
        self._snapshot(self.folder/destination,assets)
        atomic(self.folder/("delivery-"+pin),(destination+seal).encode())

    def audit_assets(self, folder, pin, names):
        # Re-read the original pinned manifest and its members on each audit.
        require(is_digest(pin), "Invalid revision")
        pointer = read(self.folder/("delivery-"+pin),limit=100).decode()
        require(re.fullmatch("dir-[0-9a-f]{96}",pointer) and pointer[:36]==folder.name,"Delivery changed")
        manifest = read(folder/"manifest.json",pointer[36:100])
        entries = decode(manifest)
        require(entries["revision_sha256"]==pin and set(entries["files"])==names,"Unexpected delivery inventory")
        assets = {name:read(folder/asset(name),entries["files"][name]) for name in sorted(names)}
        return assets

    def save_audit(self, assets):
        # Regenerable derivatives have no authority over either project journal.
        key = sha("".join(sha(assets[k]) for k in sorted(assets)).encode())
        folder = directory(self.folder,"audit-"+key,True)
        for name,data in assets.items():
            atomic(folder/asset(name),data)
        return folder

    def save_overview(self, data):
        path = self.folder/("overview-"+sha(data)+".html")
        atomic(path,data)
        return path

    def lease(self, pin, data=None):
        require(is_digest(pin), "Invalid revision")
        target = self.folder/("lease-"+pin)
        if data:
            atomic(target,data)
        return decode(read(target,limit=1024)) if os.path.lexists(target) else {}

    def record_failure(self, pin, data=None):
        require(is_digest(pin), "Invalid revision")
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
            data[name] = read(folder/asset(name),h)
        return folder,manifest,data

    def save_quality(self,index,case,summary,assets,encode):
        parent = index.get(case,{}).get("digest")
        manifest = encode(dict(project_id=self.key,parent=parent,files={name:sha(data) for name,data in assets.items()}))
        digest = sha(manifest)
        dest = self.folder/("inspection-"+digest)
        if os.path.lexists(dest):
            self.quality_snapshot(digest)
        else:
            self._snapshot(dest,{**assets,"manifest.json":manifest})
        data = encode({**index,case:dict(summary,digest=digest)})
        require(len(data)<4*1024*1024-64,"Inspection index full")
        atomic(self.folder/"quality-index",sha(data).encode()+data)
        return dest
