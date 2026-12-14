"""Revision-bound schedules. Identify both the parent part and its actual entry datum."""
import csv
from io import StringIO
from i2p_math.contracts import require


def table(columns, rows):
    content = StringIO()
    writer = csv.writer(content)
    writer.writerow(columns.split())
    for row in rows:
        writer.writerow(row)
    return content.getvalue().encode("utf-8-sig")


def schedules(plan,report):
    require(sorted((x["part"],ident) for x in report["feature_checks"] for ident in x["ids"])==
            sorted((x["part_id"],x["hole_id"]) for x in plan["features"]),"Machining coverage mismatch")
    hardware = table("sku vendor article quantity method diameter_mm length_or_cup_depth_mm source",
                     ([r["sku"],r["brand"],r["article"],r["quantity"],r["method"],r["diameter_mm"],r["length_mm"],
                       r["source"]["url"]] for r in plan["bom"]))
    placement = table("id sku interface face_part edge_part axis sign start_x_mm start_y_mm start_z_mm solid",
                      ([h["id"],h["sku"],h["joint"],*h["parts"],h["axis"],h["sign"],
                        *(h["start_mm"][k] for k in "xyz"),h["solid"]] for h in plan["hardware"]))
    features = table("id part connection kind entry_face u_mm v_mm n_mm x_mm y_mm z_mm diameter_mm depth_mm head_mm dx_mm dy_mm dz_mm radius_mm",
                     ([f["hole_id"],f["part_id"],f["connector_id"],f["kind"],f["entry_face"],
                       *(f["local_entry_mm"][k] for k in "uvn"),*(f["entry_mm"][k] for k in "xyz"),
                       f.get("diameter_mm"),f["depth_mm"],f.get("head_mm"),
                       *(f.get("size_mm",{}).get(k) for k in "xyz"),f.get("radius_mm")] for f in plan["features"]))
    return {"hardware.csv":hardware,"placements.csv":placement,"features.csv":features}
