"""Cross-check native schedules and describe the effective change on an immutable revision."""
import csv
from io import StringIO
from math import isclose

from library import decode, read, require


def table(raw):
    return list(csv.DictReader(StringIO(raw.decode("utf-8-sig"),newline="")))


def inventory(files,method):
    panel = method=="panel.analyze"
    ir = decode(files["design.json"])["product_ir"] if panel else decode(files["geometry.json"])
    parts = ir["parts"]
    rows = table(files["bom.csv"])
    items = [r for r in rows if not panel or r["category"]=="PANEL"]
    require(len(items)==len(parts) and {r["part"] for r in items}==parts.keys(),"BOM_INVENTORY_MISMATCH")
    pin = decode(files["status.json"])["design_sha256"]
    column = "revision_sha256" if panel else "design_sha256"
    fields = ("finished_u_mm","finished_v_mm","finished_n_mm") if panel else ("local_x_mm","local_y_mm","base_z_mm")
    for r in items:
        part = parts[r["part"]]
        dims = part["finished_mm"] if panel else part["size_mm"]
        require(r[column]==pin and r["quantity"]=="1" and
                all(isclose(float(r[k]),v,abs_tol=.001,rel_tol=0) for k,v in zip(fields,dims)),
                "BOM_DIMENSION_OR_REVISION_MISMATCH "+r["part"])
        if panel:
            require(r["stock_or_finish"]==part["material"]["id"],"BOM_STOCK_MISMATCH")
    operations = table(files["operations.csv"])
    require(all(r[column]==pin for r in operations),"STALE_OPERATION")
    if panel:
        require([r["operation"] for r in operations]==ir["sequence"],"OPERATION_SEQUENCE_MISMATCH")
        features = ir["fabrication"]["features"]
        holes = table(files["datums.csv"])
        require(len(holes)==len(features) and {r["feature"] for r in holes}=={f["hole_id"] for f in features},
                "MACHINING_REGISTER_MISMATCH")
        source = {f["hole_id"]:f for f in features}
        schedule = table(files["features.csv"])
        require(len(schedule)==len(source) and {r["id"] for r in schedule}==source.keys(),"FEATURE_COUNT_MISMATCH")
        for line in schedule:
            cut = source[line["id"]]
            require(line["part"]==cut["part_id"] and line["entry_face"]==cut["entry_face"]
                    and all(isclose(float(line[k+"_mm"]),v,rel_tol=0,abs_tol=.001)
                            for k,v in cut["entry_mm"].items())
                    and isclose(float(line["depth_mm"]),cut["depth_mm"],rel_tol=0,abs_tol=.001),
                    "MACHINING_COORDINATE_MISMATCH "+line["id"])
        for name in ("datums.csv","assembly-steps.csv","inspection-plan.csv"):
            require(all(r["revision_sha256"]==pin for r in table(files[name])),"STALE_SCHEDULE "+name)
        from collections import Counter
        actual = Counter()
        for r in rows:
            if r["category"]=="FITTING":
                actual[r["stock_or_finish"]] += int(r["quantity"])
        require(actual==Counter(h["sku"] for h in ir["fabrication"]["hardware"]),"HARDWARE_COUNT_MISMATCH")
    else:
        require(len(operations)==sum(1+len(p.get("machining",[])) for p in parts.values()),"MACHINING_COUNT_MISMATCH")
        for r in items:
            require(r["drawing"]+".dxf" in files,"MISSING_PART_DRAWING")
    return dict(parts=len(items),operations=len(operations),design_sha256=pin,
                checked=["BOM dimensions and quantities","operation register",
                         "feature IDs and hardware count" if panel else "part drawing inventory"])


def documents(saved,row):
    if not row.get("package_sha256"):
        return {},{}
    path = saved/"documents"
    receipt = decode(read(path/"receipt.json",row["package_sha256"]))
    pins = receipt["artifacts"]
    name = "design.json" if row.get("method")=="panel.analyze" else "geometry.json"
    data = decode(read(path/name,pins[name])) if name in pins else {}
    return pins,data.get("product_ir",data)


def impact(previous,prior,stage,row,args):
    from open_design import part_changes
    old,before = documents(previous,prior)
    new,after = documents(stage,row)
    delta = part_changes(prior.get("parts",{}),row.get("parts",{}))
    affected = set().union(*delta.values())
    links = set()
    operations = set()
    for design in (before,after):
        for key,link in design.get("connections",{}).items():
            if affected.intersection(link["parts"]) or before.get("connections",{}).get(key)!=after.get("connections",{}).get(key):
                links.add(key)
        for op in design.get("operations",[]):
            if affected.intersection(op["part_ids"]):
                operations.add(op["id"])
        for key in affected.intersection(design.get("parts",{})):
            for i,op in enumerate(design["parts"][key].get("machining",[]),1):
                operations.add(f"{key}:{i}:{op['kind']}")
    result = dict(previous_revision_sha256=row["previous"],reason=args.get("intent",{}).get("reason"),
                  protected_checks=sorted(row.get("intent",{}).get("checks",{})),parts=delta,
                  interfaces=sorted(links),operations=sorted(operations),
                  changed_files=sorted(k for k in old.keys()|new.keys() if old.get(k)!=new.get(k)),
                  same_bytes=sorted(k for k in old.keys()&new.keys() if old[k]==new[k]),
                  regenerated=sorted(new),input_files=sorted(k for k in row["files"].keys()|prior.get("files",{}).keys()
                      if row["files"].get(k)!=prior.get("files",{}).get(k)),
                  scope="Rebuilt native documents or captured files only. Check external dependencies separately.")
    if row.get("method")==prior.get("method")=="panel.analyze":
        from i2p_domain.project_engineering import differences
        changes = differences(before,after)
        result["panel"] = {k:changes[k] for k in ("parts","parameters","connections","sizes","affected","drawing_parts")}
        result["material_review"] = {
            key:dict(material=part["material"]["id"],basis=part["material"]["basis"],
                     density=part["material"].get("density_kg_m3"),modulus=part["material"].get("modulus_mpa"),
                     bending=part["material"].get("bending_mpa"))
            for key,part in after["parts"].items() if key in changes["parts"]}
    return result
