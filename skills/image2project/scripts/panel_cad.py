"""Desktop panel CAD request, verification and schedule publication."""
from copy import deepcopy
import csv
import math
from pathlib import Path
import re
from i2p_domain.components import assemble, LIMITS
from display import format_number
from cad_tools import candidates, regular, write_json
from library import require, sha as digest
from cad_checks import verify_files
from core_client import CalculationError, digest as identity
from solid_client import PANEL, PROFILE, capabilities, generate, check_step, EVIDENCE

ENDPOINT, PROTOCOL = PANEL
PRODUCTS = ("assembly.step","model.glb","exploded.svg")
FILES = ("geometry.json", "assembly.step", "report.json", "model.glb", "exploded.svg", "layers.csv", "materials.csv")


def payload(model):
    def member(p):
        keys = ["id","instance","size_mm","origin_mm","color","explode_mm"]
        if p.get("role")=="FITTING":
            keys.extend(("axis","sign","start_mm","diameter_mm","head_mm"))
        primitive = {"PANEL":"cut_box", "EDGE":"box", "FITTING":"turned"}[p.get("role","PANEL")]
        return dict({k:p[k] for k in keys},primitive=primitive)
    def cut(f):
        out = {k:f.get(k) for k in ("part_id","hole_id","kind","entry_mm","direction","depth_mm",
                                     "diameter_mm","head_mm","size_mm","radius_mm")}
        if out["kind"] in ("DOWEL_BORE","SUPPORT_BORE","HINGE_CUP"):
            out["kind"] = "BORE"
        return out
    return dict(members=list(map(member,model["members"])),rotation_deg=[-30,-59],
                projection=dict(width=1100,height=800,marginLeft=130,marginTop=85,strokeColor=[24,65,74]),
                contacts=[{k:row[k] for k in ("from","to","normal_axis","coordinate_mm","area_mm2","optional")}
                          for row in model["contacts"]],
                features=list(map(cut,model["fabrication"]["features"])))


def probe(configuration, client):
    try:
        _,caps = capabilities(*PANEL, client=client)
        capabilities(*PROFILE, client=client)
    except CalculationError as exc:
        if str(exc)=="CORE_CAD_EVIDENCE_REQUIRED":
            return dict(available=False,reason="Update Core to support measured STEP evidence.")
        if exc.context.get("status")==404:
            return dict(available=False,reason="Enable solid geometry in the calculation service.")
        raise
    return dict(available=True,scope="panel and profile solids",version=caps["cadquery_version"],
                solid_mode="http",drawings=dict(interpreter_configured=bool(candidates(configuration)),
                                                scope="Local PDF and DXF writer"))


def table(root, name, headers, rows):
    with (root / name).open("x", newline="", encoding="utf-8-sig") as stream:
        writer = csv.writer(stream)
        writer.writerow(headers.split())
        for row in rows:
            writer.writerow([format_number(v) if isinstance(v, float) else v for v in row])


def xyz(point):
    return [point[k] for k in "xyz"]


def expand(model, plan):
    require(plan["schema_version"]=="i2p-fittings/1.0" and plan["exportable"],"Review fabrication issues")
    require(not model["base_count"] and all(not m["layer"] and m["profile"]["type"]=="box"
            for m in model["members"]),"Expected single-layer panels")
    plan = deepcopy(plan)
    model["fabrication"] = plan
    origin = plan["origin_mm"]
    for cut in plan["features"]:
        cut["entry_mm"] = {k:x-origin[k] for k,x in cut["entry_mm"].items()}
    panels = {p["instance"]:p for p in model["members"]}
    for part,width in plan["bands"].items():
        p = panels[part]
        band = deepcopy(p)
        require(0<width<p["size_mm"]["y"],"Invalid band thickness")
        p["size_mm"]["y"] -= width
        p["origin_mm"]["y"] += width
        band.update(id=part+"__band",layer=1,material="@edge",color="#d89b4b",thickness_mm=width,role="EDGE")
        band["size_mm"]["y"] = width
        band["explode_mm"][1] -= 40
        model["members"].append(band)
    for item in plan["hardware"]:
        if not item["solid"]:
            continue
        key = "F_"+digest(item["id"].encode())[:16]
        axis = item["axis"]
        point = {k:x-origin[k] for k,x in item["start_mm"].items()}
        size = {k:(item["head_mm"] or item["diameter_mm"]) for k in "xyz"}
        size[axis] = item["length_mm"]
        lo = {k:x-size[k]/2 if k!=axis else min(x,x+item["sign"]*size[k]) for k,x in point.items()}
        offset = list(panels[item["parts"][0]]["explode_mm"])
        offset["xyz".index(axis)] -= item["sign"]*55
        model["members"].append(dict(id=key,role="FITTING",kind="block",instance=item["id"],layer=0,
            axis=axis,start_mm=point,sign=item["sign"],diameter_mm=item["diameter_mm"],head_mm=item["head_mm"],
            profile=dict(type=item["method"]),material="@"+item["sku"],color="#da9b53" if item["method"]=="DOWEL" else "#417781",
            origin_mm=lo,size_mm=size,explode_mm=offset,thickness_mm=0))
    require(len(model["members"])<=96 and len(plan["features"])<=256,"Feature budget exceeded")


def cards(recipe, model):
    result = dict(recipe["materials"])
    if "fabrication" in model:
        result["@edge"] = dict(kind="EDGE",specification="Nominal band",source="Project allowance",density_kg_m3=None)
        for h in model["fabrication"]["bom"]:
            result["@"+h["sku"]] = dict(kind=h["method"],specification=h["brand"]+" "+h["article"],
                                         source=h["source"]["locator"],density_kg_m3=None)
    return result


def schedules(root, recipe, model, report):
    def mass(volume, density):
        return volume * density * 1e-9 if density is not None else None

    stock = cards(recipe,model)
    totals = {}
    rows = []
    for part, data in zip(model["members"], report["members"], strict=True):
        sku = part["material"]
        card = stock[sku]
        volume = data["volume_mm3"]
        weight = mass(volume, card["density_kg_m3"])
        data.update(instance=part["instance"], layer=part["layer"], material=sku, nominal_mass_kg=weight)
        totals.setdefault(sku, []).append(volume)
        rows.append([part["instance"], part["layer"], part["id"], sku, card["kind"],
                     part.get("thickness_mm") or "", *xyz(part["size_mm"]), volume, weight])
    table(root, "layers.csv", "instance layer solid material kind thickness_mm x_mm y_mm z_mm volume_mm3 nominal_mass_kg", rows)
    summary = []
    for sku, volumes in totals.items():
        card = stock[sku]
        volume = math.fsum(volumes)
        summary.append([sku, card["specification"], card["source"], len(volumes), volume,
                        card["density_kg_m3"], mass(volume, card["density_kg_m3"])])
    table(root, "materials.csv", "material specification source solids volume_mm3 density_kg_m3 nominal_mass_kg", summary)
    missing = [r[0] for r in summary if r[-1] is None]
    report["nominal_mass_kg"] = None if missing else math.fsum(r[-1] for r in summary)
    if missing:
        report["missing_density"] = missing


def assembly(recipe, fabrication, calculations=None):
    model = assemble([],recipe,calculations)
    checks = model.pop("checks_pending")
    expand(model,fabrication)
    return model,checks


def process(recipe,directory,configuration,fabrication,calculations=None):
    model,checks = assembly(recipe,fabrication,calculations)
    root = Path(directory)
    require(root.is_absolute() and root.resolve(strict=True) == root and not any(root.iterdir())
            and root.parent.name == "component-candidates" and re.fullmatch(r"[.]pending-[0-9a-f]{32}", root.name),
            "Expected an empty component workspace")
    write_json(root / "geometry.json", model)
    report,assets,workers,measured = generate(ENDPOINT,PROTOCOL,payload(model),PRODUCTS)
    check_step(report,measured,model["members"])
    for name,raw in assets.items():
        (root/name).write_bytes(raw)
    verify_files(root, model, report, max_bytes=16*1024*1024, max_triangles=400000)
    report["unconfirmed_box_contacts"] = [r for r in report["contacts"] if not r["area_mm2"]]
    report["contacts"] = [r for r in report["contacts"] if r["area_mm2"]]
    schedules(root, recipe, model, report)
    report.update(**LIMITS, checks=checks, worker_sha256=workers["component"],
                  geometry_worker_sha256=workers["structure"], parent_receipt_sha256=None,
                  limitations=["Nominal layers only. No drape, compression, adhesive, load, fit or release.",
                               "Stripes are a viewer illustration. Separation does not establish assembly paths."])
    report["solid_service"] = dict(protocol=PROTOCOL,mode="http",input_sha256=identity(payload(model)),
                                   evidence=EVIDENCE,measurements=measured,
                                   files={name:digest(data) for name,data in assets.items()})
    report["checks"].extend(["SUBTRACTED_VOLUME","SOLID_INTERFERENCE","STEP_FEATURED_SOLIDS"])
    report["fitting_worker_sha256"] = workers["fitting"]
    report["limitations"] = fabrication["policy"]["assumptions"]
    write_json(root / "report.json", report)
    return dict(ok=True, files={name: digest(regular(root, name)) for name in FILES})
