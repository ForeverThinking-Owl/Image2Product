"""Seal the quantity ledger against the same BOM and operation files as the drawing set."""
import csv
from io import StringIO
from library import require, sha
from i2p_domain.project_stock import plan_for
from i2p_domain.project_stock_page import page
from .fitting_schedules import table

PATHS = dict(materials="materials.html",material_plan="materials.json",stock="stock.csv",blanks="blanks.csv",
             cuts="cuts.csv",remnants="remnants.csv",cost="cost.csv")
def paths(ir):
    if ir["materials"]["cost"]["status"]=="NOT_REQUESTED":
        return {k:v for k,v in PATHS.items() if k!="cost"}
    return PATHS


def safe(value):
    return "'"+value if isinstance(value,str) and value.lstrip().startswith(("=","+","-","@")) else value


def package(doc,pin,assets,encode):
    ir = doc["product_ir"]
    plan = ir["materials"]
    require(plan_for(ir)==plan,"Stock and cost replay mismatch")
    def read(key):
        return list(csv.DictReader(StringIO(assets[key].decode("utf-8-sig"))))
    bom = read("bom.csv")
    panels = {r["part"]:r for r in bom if r["category"]=="PANEL"}
    require(panels.keys()==ir["parts"].keys() and all(r["revision_sha256"]==pin for r in bom),"Stock BOM mismatch")
    require([r["operation"] for r in read("operations.csv")]==ir["sequence"],"Rate operation mismatch")
    require({r["stock_or_finish"]:int(r["quantity"]) for r in bom if r["category"]=="FITTING"}==
            {r["sku"]:r["quantity"] for r in ir["fabrication"]["bom"]},"Fitting quantity mismatch")
    rows = []
    for b in plan["blanks"]:
        k = b["id"]
        row = panels[k]
        core = [float(row[c]) for c in ("core_u_mm","core_v_or_band_width_mm","core_n_or_band_build_mm")]
        require(core==ir["parts"][k]["core_mm"],"Blank differs from drawing "+k)
        pos = plan["placements"].get(k,{})
        rows.append([row["item"],k,b["material_id"],*core,b["u_mm"],b["v_mm"],b["grain_axis"],b["allow_rotate"],
                     *(pos.get(c) for c in ("stock_id","sheet_id","x_mm","y_mm","rotated")),row["sheets"],pin])
    outputs = {"blanks.csv":table("item part material core_u_mm core_v_mm thickness_mm rough_u_mm rough_v_mm grain_axis "
                                  "allow_rotate stock sheet u_start_mm v_start_mm rotated drawings revision_sha256",rows)}
    def schedule(name,columns,records):
        outputs[name+".csv"] = table(columns+" revision_sha256",([*(safe(r.get(k)) for k in columns.split()),pin] for r in records))
    prices = "unit_cost currency " if "cost" in paths(ir) else ""
    schedule("stock","id material kind thickness_mm u_mm v_mm grain_axis available used remaining "+prices+"trim_mm kerf_mm "
             "source origin_project origin_revision origin_remnant",(dict(r,currency=plan["currency"]) for r in plan["stock"]))
    schedule("cuts","sequence_no stock_id sheet_id axis kerf_start_mm kerf_end_mm span_start_mm span_end_mm",plan["cuts"])
    schedule("remnants","remnant_id stock_id sheet_id material_id thickness_mm x_mm y_mm u_mm v_mm grain_axis candidate_status "
             "reusable project_id revision",(dict(r,project_id=doc["project_id"],revision=doc["revision"]) for r in plan["remnants"]))
    if "cost" in paths(ir):
        schedule("cost","category item quantity unit unit_cost amount currency source",
             (dict(r,currency=plan["currency"]) for r in plan["cost"]["lines"]))
    outputs["materials.html"] = page(doc)
    outputs["materials.json"] = encode(dict(revision_sha256=pin,revision=doc["revision"],project_id=doc["project_id"],plan=plan,
        inputs={k:sha(assets[k]) for k in ("bom.csv","drawing-index.json","operations.csv","features.csv","placements.csv")},
        files={k:sha(v) for k,v in outputs.items()}))
    return outputs
