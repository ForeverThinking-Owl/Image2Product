"""Produce revision-specific review evidence from one verified, local CAD build."""
from base64 import b64encode
import csv
from hashlib import sha256
from html import escape
import io
import json
from math import hypot
from pathlib import Path
from struct import pack
import tempfile
import uuid

from i2p_connectors.adapters.cadquery_adapter import candidates, run_process
from i2p_domain.mesh_formats import glb_panels
from i2p_math.geometry.assembly_pose import sub, cross
from i2p_math.contracts import require
from i2p_math.precision import format_number
from design_target import digest, evaluate_goal
from library import encode, read, atomic, review_file
from review_view import I18N
import local_consent

HERE = Path(__file__).parent
ACTIONS = {"geometry review":"review","几何审核":"review","geometry files":"files","几何评议包":"files"}


def dimensions(size):
    return " × ".join(map(format_number,size))


def review_data(doc,pin,geometry,report):
    require(report["geometry_sha256"]==geometry["sha256"] and
            [r["id"] for r in report["members"]]==sorted(geometry["parts"]), "Incorrect CAD result")
    report.update(revision=doc["revision"],revision_sha256=pin,project_id=doc["project_id"],
                  route=geometry["route"],authority=geometry["authority"],production_release="NONE",
                  pending=[k for k in doc["construction"]["pending"] if k not in ("SOLID_REVIEW","PROFILE_VALIDITY")])
    for row in report["members"]:
        p = geometry["parts"][row["id"]]
        row.update(profile=p["profile"]["type"],dimensions=dimensions(p["size_mm"]),
                   bounds=report["bounds_mm"][row["id"]],material=p["material"],process=p["process"])
    bounds = list(report["bounds_mm"].values())
    report["envelope_mm"] = [max(b[i+3] for b in bounds)-min(b[i] for b in bounds) for i in range(3)]
    report["dimensions"] = dimensions(report["envelope_mm"])
    if any("panel" in p for p in geometry["parts"].values()):
        report["pending"].append("PANEL_MACHINING")
    values = dict(zip(("width_mm","depth_mm","height_mm"),report["envelope_mm"]))
    values["part_count"] = len(bounds)
    # Match Core's STEP bounding-box comparison for numerical noise only.
    report["geometry_epsilon_mm"] = 1e-5
    report["goals"] = [evaluate_goal(g,values,epsilon_mm=report["geometry_epsilon_mm"])
                       for g in doc["design_target"]["acceptance"]["goals"]]


def drawing(report, views):
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1140 960" style="width:100%;height:auto">',
           '<rect width="1140" height="960" fill="white"/><g font-family="sans-serif" fill="#153631">',
           f'<text x="25" y="30">Image2Project · R{report["revision"]} · {report["dimensions"]} mm · DESIGN REVIEW ONLY</text>']
    w,d,h = report["envelope_mm"]
    for key,x,y,spans in (("Front",10,42,(w,h)),("Right",575,42,(d,h)),("Top",10,493,(w,d))):
        out.append(f'<g transform="translate({x} {y})">'+views[key]+
                   f'<text x="16" y="420">{key} · {dimensions(spans)} mm</text></g>')
    out.append(f'<text x="590" y="710">Route {escape(report["route"])} · {report["step_solids"]} parts · mm</text>')
    out.append(f'<text x="25" y="947" font-size="12">Product IR · {report["geometry_sha256"]}</text></g></svg>')
    return "".join(out).encode()


def bom(report):
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["revision","geometry_sha256","part_id","quantity","profile","local_size_mm",
                     "proposed_material","proposed_process","volume_mm3","authority"])
    def cell(text):
        return "'"+text if text.lstrip().startswith(("=","+","-","@")) else text
    for row in report["members"]:
        writer.writerow([report["revision"],report["geometry_sha256"],row["id"],1,row["profile"],
                         row["dimensions"],cell(row["material"]),cell(row["process"]),
                         format_number(row["volume_mm3"]),report["authority"]])
    return buf.getvalue().encode("utf-8-sig")


def viewer(report,glb,svg):
    groups = glb_panels(glb,max_meshes=64,max_triangles=250000)
    raw = bytearray()
    palette = [[.79,.53,.32],[.68,.39,.21],[.85,.66,.45],[.48,.32,.22]]
    members = []
    for i,(row,triangles) in enumerate(zip(report["members"],reversed(groups),strict=True)):
        members.append(dict(row,start=len(raw)//24,tint=palette[i%len(palette)]))
        for a,b,c in triangles:
            normal = cross(sub(b,a),sub(c,a))
            length = hypot(*normal) or 1
            n = [x/length for x in normal]
            for p in (a,b,c):
                raw.extend(pack("<6f",*p,*n))
    data = dict(report,members=members,mesh=b64encode(raw).decode())
    template = read(HERE/"geometry-view.html").replace(b"__LANGUAGE__",I18N)
    return template.replace(b"__DRAWING__",svg).replace(b"__DATA__",encode(data).replace(b"<",b"\\u003c"))


def build(doc,pin,kernel,configuration,folder):
    geometry = doc["product_ir"]["geometry"]
    require(geometry["sha256"]==digest({k:v for k,v in geometry.items() if k!="sha256"}),"Geometry identity mismatch")
    choices = candidates(configuration)
    require(choices,"Configure the local CAD interpreter")
    atomic(folder/"geometry.json",encode(geometry))
    run_process(choices[0],HERE/"geometry_worker.py",[str(kernel)],240,cwd=folder,isolated=True)
    report = json.loads(read(folder/"checks.json"))
    review_data(doc,pin,geometry,report)
    svg = drawing(report,json.loads(read(folder/"views.json")))
    glb = read(folder/"model.glb")
    assets = {"geometry.json":encode(geometry),"assembly.step":read(folder/"assembly.step"),
              "model.glb":glb,"views.svg":svg,"bom.csv":bom(report),"checks.json":encode(report),
              "index.html":viewer(report,glb,svg)}
    return report,assets


def summary(report,files):
    return dict(geometry_sha256=report["geometry_sha256"],revision_sha256=report["revision_sha256"],
                authority=report["authority"],status=report["status"],step_solids=report["step_solids"],
                interference=report["interference"],interfaces=report["interfaces"],goals=report["goals"],
                envelope_mm=report["envelope_mm"],pending=report["pending"],files=files)


def generate(store,doc,pin,kernel,configuration,mode):
    require(doc["product_ir"].get("geometry"),"Promote the selected construction route first")
    receipt = None
    if mode=="files":
        receipt = local_consent.verify(store,pin,doc,review_file(store.folder,doc)[1],"geometry_files")
    with tempfile.TemporaryDirectory(prefix="i2p-geometry-") as name:
        report,assets = build(doc,pin,kernel,configuration,Path(name).resolve())
    with store.locked():
        require(store.load()[0]==pin,"Geometry revision changed. Resume before retrying.")
        if mode=="files":
            bound = local_consent.verify(store,pin,doc,review_file(store.folder,doc)[1],"geometry_files")
            require(receipt==bound and local_consent.geometry_report(store.folder,pin,doc)[0]==report,
                    "Geometry results changed. Review this revision again")
            atomic(receipt,pin.encode())
        else:
            assets = {k:assets[k] for k in ("index.html","checks.json")}
        folder = store.folder/("geometry-"+uuid.uuid4().hex)
        folder.mkdir()
        for label,body in assets.items():
            atomic(folder/label,body)
        manifest = dict(revision_sha256=pin,geometry_sha256=report["geometry_sha256"],authority=report["authority"],
                        files={label:sha256(body).hexdigest() for label,body in assets.items()})
        atomic(folder/"manifest.json",encode(manifest))
        atomic(store.folder/(mode+"-geometry-"+pin),encode(dict(folder=folder.name,sha256=digest(manifest))))
    return summary(report,{k:str(folder/k) for k in assets})
