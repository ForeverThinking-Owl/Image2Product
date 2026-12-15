"""Read-only access to local exports. No project decisions or engineering runtime."""
import os
import json
import stat
import tempfile
import hashlib
import re


def require(value):
    if not value:
        raise ValueError("Invalid local asset")


def directory(parent, name, create=False):
    target = parent/name
    if create:
        target.mkdir(exist_ok=True)
    require(stat.S_ISDIR(target.lstat().st_mode) and target.resolve()==target)
    return target


def read(path, pin=None, limit=64*1024*1024):
    mode = path.lstat()
    require(stat.S_ISREG(mode.st_mode) and mode.st_nlink==1 and mode.st_size<=limit and path.resolve()==path)
    data = path.read_bytes()
    require(pin is None or hashlib.sha256(data).hexdigest()==pin)
    return data


def atomic(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name,path)


def project_parent(root):
    require(read(root/".image2project-journal",limit=64)==b"Image2Project/1\n")
    return root


def is_local(folder):
    marker = folder/".local-core"
    if not os.path.lexists(marker):
        return False
    require(read(marker,limit=64)==b"Image2Project/local/1\n")
    return True


def validate_record(doc):
    require(all(k in doc for k in ("desktop_core","review_sha256","review_file_sha256","field_origins")))
    require(doc.get("source_type") in ("text","image","mixed"))
    require((doc["source_type"] == "text") == ("design_target" not in doc))


class Projects:
    def __init__(self,root,key):
        require(re.fullmatch("[a-f0-9]{32}",key))
        self.folder=directory(project_parent(root),key)
        require(is_local(self.folder))

    def load(self):
        pin=read(self.folder/"HEAD",limit=64).decode()
        doc=self.fetch(pin)
        if doc.get("image"):
            image=doc["image"]["sha256"]
            require(re.fullmatch("[a-f0-9]{64}",image))
            read(self.folder/image,image)
        return pin,doc

    def fetch(self,pin):
        require(re.fullmatch("[a-f0-9]{64}",pin))
        folder=directory(self.folder,pin)
        doc=json.loads(read(folder/"project.json",pin))
        require(doc["project_id"]==self.folder.name and doc["schema_version"]=="i2p-project/1.0")
        validate_record(doc)
        read(folder/"index.html",doc["page_sha256"])
        return doc

    def delivery(self,pin):
        token=read(self.folder/("delivery-"+pin),limit=100).decode()
        require(re.fullmatch("dir-[0-9a-f]{96}",token))
        folder=directory(self.folder,token[:36])
        manifest=json.loads(read(folder/"manifest.json",token[36:100]))
        files=manifest["files"]
        require(manifest["revision_sha256"]==pin and files["project.json"]==pin)
        require({p.name for p in folder.iterdir()}==set(files)|{"manifest.json"})
        for name,digest in files.items():
            require(re.fullmatch("[a-zA-Z0-9_][a-zA-Z0-9_.-]*",name) and re.fullmatch("[a-f0-9]{64}",digest))
            read(folder/name,digest)
        return folder


def review_file(folder,doc):
    """Open only the private decision file bound to this immutable revision."""
    digest = doc["review_file_sha256"]
    require(re.fullmatch("[0-9a-f]{64}",digest))
    path = folder/("review-"+digest+".json")
    try:
        report = json.loads(read(path,digest))
        require(report["report_sha256"]==doc["review_sha256"])
        return path,report
    except (KeyError,ValueError,OSError,TypeError) as exc:
        raise ValueError("REVIEW_INTEGRITY_FAILED") from exc
