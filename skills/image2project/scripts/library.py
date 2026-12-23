"""Local record encoding, checked history and file access. No engineering runtime."""
import os
import json
import stat
import tempfile
import hashlib
import math
import re
from pathlib import Path


def require(value, message="Invalid local asset"):
    if not value:
        raise ValueError(message)


def packaged_scripts():
    here = Path(__file__).resolve().parent
    if (here/"viewer.json").is_file():
        return here
    root = here.parents[2]
    require((root/"scripts/package.mjs").is_file(), "REINSTALL_DESKTOP_PACKAGE")
    built = root/"dist/image2project-plugin/skills/image2project/scripts"
    require((built/"viewer.json").is_file(), "BUILD_DESKTOP_PACKAGE_FIRST")
    return built


def encode(value):
    """Canonical UTF-8 bytes for desktop records and request identities."""
    return json.dumps(value,sort_keys=True,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def decode(data):
    """Check the same JSON rules for desktop commands, saved objects and HTTP replies."""
    def unique(pairs):
        value = dict(pairs)
        require(len(value) == len(pairs), "duplicate record field")
        return value

    def number(text):
        value = float(text)
        require(math.isfinite(value), "nonfinite record value")
        return value

    value = json.loads(data.decode("utf-8"), object_pairs_hook=unique, parse_float=number, parse_constant=number)
    require(isinstance(value, dict), "record must be an object")
    return value


def history(store, pin, doc):
    """Walk a single project backwards from a verified head, without loading extra revisions."""
    while doc:
        revision = doc["revision"]
        if type(revision) is not int or revision < 1 or doc["project_id"] != store.key:
            raise ValueError("Invalid project revision")
        parent = doc["parent"]
        if (parent is None) != (revision == 1):
            raise ValueError("Broken revision chain")
        yield pin,doc
        if parent is None:
            return
        pin,doc = parent,store.fetch(parent)
        if doc["revision"] != revision-1:
            raise ValueError("Broken revision chain")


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


def publish_path(source,destination,*,replace=False):
    """Retry only the Windows rename affected by a short-lived reader, never the operation producing it."""
    import time
    move = os.replace if replace else os.rename
    for delay in (.01,.02,.04,.08,.16,.32,None):
        try:
            move(source,destination)
            return
        except OSError as exc:
            if os.name!="nt" or getattr(exc,"winerror",None) not in (5,32,33) or delay is None:
                raise
            time.sleep(delay)


def atomic(path, data):
    stream = tempfile.NamedTemporaryFile(dir=path.parent,delete=False)
    temp = Path(stream.name)
    try:
        with stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        publish_path(temp,path,replace=True)
    except BaseException:
        temp.unlink(missing_ok=True)
        raise


def project_parent(root):
    require(read(root/".image2project-journal",limit=64)==b"Image2Project/1\n")
    return root


def is_local(folder):
    marker = folder/".local-project"
    if not os.path.lexists(marker):
        marker = folder/".local-core"
    if not os.path.lexists(marker):
        return False
    require(read(marker,limit=64)==b"Image2Project/local/1\n")
    return True


CALCULATION_FORMAT = "i2p-local-evidence/1"
_ARCHIVE_FORMAT = "i2p-calculation/1"


def calculation_record(doc):
    """Read the original evidence without rewriting a content-addressed revision."""
    if "desktop_core" in doc:
        require(doc["desktop_core"] == {"protocol": _ARCHIVE_FORMAT, "transport": "http"}
                and "calculation_format" not in doc and "calculations" not in doc,
                "Invalid historical calculation contract")
        return doc.get("core_calculations")
    require(doc.get("calculation_format") in (CALCULATION_FORMAT, _ARCHIVE_FORMAT) and "core_calculations" not in doc,
            "Unsupported calculation format")
    return doc.get("calculations")


def validate_record(doc):
    receipt = calculation_record(doc)
    contract = doc.get("geometry_contract")
    require(isinstance(contract, dict) and contract.get("calculations_sha256") == sha(encode(receipt)),
            "Missing or inconsistent calculation evidence")
    if receipt is not None:
        current = doc.get("calculation_format") == CALCULATION_FORMAT
        require(isinstance(receipt, dict) and
                ((receipt.get("format") == CALCULATION_FORMAT and receipt.get("mode") == "local"
                  and "api" not in receipt) if current else
                 (receipt.get("api") == _ARCHIVE_FORMAT and "format" not in receipt))
                and receipt.get("revision") == doc["revision"] and receipt.get("report_sha256") == doc["review_sha256"]
                and receipt.get("model_sha256") == contract.get("panel_model_sha256")
                and re.fullmatch("[0-9a-f]{64}", receipt.get("engine_sha256", "")),
                "Invalid calculation evidence")
    require(all(k in doc for k in ("review_sha256","review_file_sha256","field_origins")))
    require(doc.get("source_type") in ("text","image","mixed"))
    require((doc["source_type"] == "text") == ("design_target" not in doc))


class Projects:
    def __init__(self,root,key):
        require(re.fullmatch("[a-f0-9]{32}",key))
        self.key = key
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
        doc=decode(read(folder/"project.json",pin))
        require(doc["project_id"]==self.folder.name and doc["schema_version"]=="i2p-project/1.0")
        validate_record(doc)
        read(folder/"index.html",doc["page_sha256"])
        return doc

    def delivery(self,pin,names=None):
        require(re.fullmatch("[a-f0-9]{64}",pin))
        if names is not None and not os.path.lexists(self.folder/("delivery-"+pin)):
            return None
        token=read(self.folder/("delivery-"+pin),limit=100).decode()
        require(re.fullmatch("dir-[0-9a-f]{96}",token))
        folder=directory(self.folder,token[:36])
        manifest=decode(read(folder/"manifest.json",token[36:100]))
        files=manifest["files"]
        require(names is None or set(files)==set(names), "Stale project delivery")
        require(manifest["revision_sha256"]==pin and files["project.json"]==pin)
        doc = decode(read(folder/"project.json",pin))
        require(manifest.get("geometry_contract")==doc.get("geometry_contract"), "Delivery geometry mismatch")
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
        from geometry_contract import validate
        validate(doc,report)
        return path,report
    except (KeyError,ValueError,OSError,TypeError) as exc:
        raise ValueError("REVIEW_INTEGRITY_FAILED") from exc


def calculation_identity(doc):
    return (calculation_record(doc) or {}).get("engine_sha256", CALCULATION_FORMAT)
