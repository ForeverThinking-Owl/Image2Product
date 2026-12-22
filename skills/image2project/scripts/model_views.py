"""Provide actual saved geometry images and verify host-authored comparison records."""
from base64 import b64encode, b64decode
import struct
import subprocess
import zlib

from assembly_views import raster, VIEWS
from library import require, read, sha, encode

SIZE = 480


def png(rgb):
    def chunk(tag,data):
        return struct.pack(">I",len(data))+tag+data+struct.pack(">I",zlib.crc32(tag+data))
    stride = SIZE*3
    scan = b"".join(b"\0"+rgb[i:i+stride] for i in range(0,len(rgb),stride))
    return (b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",SIZE,SIZE,8,2,0,0,0))+
            chunk(b"IDAT",zlib.compress(scan))+chunk(b"IEND",b""))


def basis(intent,row):
    return sha(encode([row["files"].get("assets/"+intent.get("reference","")),
                       {k:v for k,v in intent.items() if k!="visual_review"}]))


def project_view(meshes,cam,hide,pin,identity):
    require(cam in VIEWS and type(hide) is list and all(type(k) is str and k in meshes for k in hide)
            and len(set(hide))==len(hide)<len(meshes),"INVALID_CAMERA_OR_HIDDEN_MESHES")
    visible = {k:v for k,v in meshes.items() if k not in hide}
    colors = {k:(240,218,184) for k in visible}
    try:
        rgb = zlib.decompress(b64decode(raster(visible,cam,SIZE,colors)["data"]))
    except ZeroDivisionError as exc:
        raise ValueError("DEGENERATE_PROJECTION") from exc
    require(any(rgb),"EMPTY_PROJECTION_TRY_ANOTHER_CAMERA")
    raw = png(rgb)
    return dict(camera=cam,hide=sorted(hide),revision_sha256=pin,basis_sha256=identity,
                image_sha256=sha(raw)),b64encode(raw).decode()


def reference(saved,row,intent):
    from open_design import relative
    from visual_review import render
    ref = intent.get("reference")
    digest = row["files"].get("assets/"+ref) if ref else None
    if not digest:
        return None,[]
    raw = read((saved/"assets").joinpath(*relative(ref)),digest,limit=64*1024*1024)
    try:
        return digest,render(dict(original=True,source=b64encode(raw).decode()))["panels"]
    except (ValueError,subprocess.SubprocessError,OSError):
        return digest,[]


def observe(saved,row,meshes,intent,spec):
    require(set(spec)<={"operation","revision","camera","hide"},"INVALID_VIEW_OPTIONS")
    view,image = project_view(meshes,spec.get("camera"),spec.get("hide",[]),saved.name,basis(intent,row))
    digest,images = reference(saved,row,intent)
    return dict(view=view,reference_sha256=digest,
                images=(["reference"] if images else [])+["model (illustrative colors)"],
                comparison="Only report what you actually saw. Missing images cannot count as a comparison."),images+[image]


def validate(saved,row,meshes,intent):
    review = intent["visual_review"]
    require(set(review)=={"observer","images_seen","views","findings"} and
            review.get("observer") in ("host","user") and review.get("images_seen") is True,
            "CONFIRM_ACTUAL_IMAGE_REVIEW")
    views = review["views"]
    require(isinstance(views,list) and 2<=len(views)<=5,"REQUIRE_TWO_WHOLE_VIEWS")
    identity = basis(intent,row)
    whole = set()
    for view in views:
        require(type(view) is dict and view.get("revision_sha256")==saved.name and
                view.get("basis_sha256")==identity,"STALE_VIEW")
        actual,_ = project_view(meshes,view.get("camera"),view.get("hide"),saved.name,identity)
        require(view==actual,"MISMATCHED_VIEW")
        if not view["hide"]:
            whole.add(view["camera"])
    require(len(whole)>=2,"REQUIRE_TWO_WHOLE_VIEWS")
    require(intent.get("subject") and intent.get("observed") and reference(saved,row,intent)[1],
            "NEED_SUBJECT_OBSERVATIONS_AND_REFERENCE_IMAGE")
    findings = review["findings"]
    require(type(findings) is list and 1<=len(findings)<=64,"REVIEW_OBSERVED_FEATURES")
    for item in findings:
        require(type(item) is dict and set(item)=={"feature","status","difference","action","parts"}
                and all(type(item[k]) is str and item[k].strip() for k in ("feature","difference","action"))
                and item["status"] in ("preserved","accepted_deviation","unresolved","unknown")
                and type(item["parts"]) is list and all(type(k) is str and (k in meshes or k in row.get("parts",{}))
                for k in item["parts"]),"INVALID_FEATURE_FINDING")
        require(item["status"]!="accepted_deviation" or review["observer"]=="user","USER_DECISION_REQUIRED")
    require(sorted(item["feature"] for item in findings)==sorted(intent["observed"]),"REVIEW_EACH_OBSERVATION")


def comparison(intent,row,pin):
    review = intent.get("visual_review")
    if not review:
        return "NOT_VERIFIED"
    if any(v["revision_sha256"]!=pin or v["basis_sha256"]!=basis(intent,row) for v in review["views"]):
        return "STALE"
    if any(f["status"] in ("unresolved","unknown") for f in review["findings"]):
        return "REVIEW_REQUIRED"
    return "REVIEWED"
