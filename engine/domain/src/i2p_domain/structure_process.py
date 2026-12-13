"""Study supplied stock and connections against a verified structure candidate."""
from collections import defaultdict
from copy import deepcopy

from i2p_math.execution import execute_standard
from i2p_math.manufacturing.member_stock import ALGORITHM
from i2p_math.contracts import finite
from .contracts import require
from .joinery import solve_joint_rows
from .material_plan import code, exact, known_text

SCHEMA = "i2p-structure-process/1.0"
LIMITS = {"authority": "CONCEPT_ONLY", "production_release": "NONE", "machine_execution": "DISABLED"}


def template(model):
    return {"materials": {}, "bands": {}, "hardware": {},
            "members": {p["id"]: None for p in model["members"]},
            "contacts": [{"from": c["from"], "to": c["to"], "state": "UNRESOLVED",
                          "note": "Choose the connection for this interface."} for c in model["contacts"]]}


def _catalog(plan):
    seen = set()
    for section in ("materials", "bands", "hardware"):
        rows = plan[section]
        require(isinstance(rows, dict) and len(rows) <= 150, "Invalid " + section)
        for key, record in rows.items():
            require(code(key) not in seen and isinstance(record, dict), "Duplicate stock or hardware code")
            seen.add(key)
            if section == "materials":
                exact(record, ("form", "grade", "specification", "source", "gauge_mm", "density_kg_m3"), "material")
                known_text(record["grade"])
                require(record["form"] in ("PANEL", "ROUND_BAR"), "Unsupported stock form")
                finite(record["gauge_mm"], "gauge", 0.1, 100000)
                finite(record["density_kg_m3"], "bulk density", 0.001, 100000)
            elif section == "bands":
                exact(record, ("thickness_mm", "width_mm", "source", "specification"), "band")
                finite(record["width_mm"], "band width", 0.1, 100000)
                finite(record["thickness_mm"], "band thickness", 0.001, 20)
            else:
                continue
            known_text(record["source"])
            known_text(record["specification"])


def _stock(model, plan):
    pieces, runs, parts = [], [], []
    material_codes, band_codes = set(), set()
    for member in model["members"]:
        key = member["id"]
        row = plan["members"][key]
        exact(row, ("material", "normal_axis", "grain_axis", "trim_mm", "edges"), "stock assignment " + key)
        sku, normal, grain = code(row["material"]), row["normal_axis"], row["grain_axis"]
        require(sku in plan["materials"], "Unknown member material: " + key)
        mat = plan["materials"][sku]
        material_codes.add(sku)
        require(grain in ("none", "x", "y", "z") and
                (grain == "none" or (grain == "z" if mat["form"] == "ROUND_BAR" else grain != normal)),
                "Incompatible grain axis: " + key)
        require(isinstance(row["edges"], dict), "Explicit edge map required")
        builds = {}
        for edge, band in row["edges"].items():
            require(code(band) in plan["bands"], "Unknown band: " + key)
            stock = plan["bands"][band]
            require(stock["width_mm"] >= mat["gauge_mm"], "Band narrower than panel: " + key)
            builds[edge] = stock["thickness_mm"]
            band_codes.add(band)
        inputs = {"form": mat["form"], "normal_axis": normal, "trim_mm": row["trim_mm"],
                  "edge_build_mm": builds,
                  "member": {k: member[k] for k in ("origin_mm", "size_mm", "profile")}}
        stock = execute_standard(ALGORITHM, inputs)["result"]
        require(abs(stock["gauge_mm"] - mat["gauge_mm"]) <= 1e-7, "Stock gauge mismatch: " + key)
        for edge, length in stock["edge_runs_mm"].items():
            runs.append({"part_id": key, "edge": edge, "code": row["edges"][edge], "length_mm": length})
        pieces.append({"part_id": key, "material": sku, "form": mat["form"], "trim_mm": row["trim_mm"],
                       "grain_axis": grain, "finished_mm": member["size_mm"], "gauge_mm": stock["gauge_mm"],
                       "rough_size_mm": stock["rough_size_mm"], "local_axes": stock["axes"], "core": stock["core"]})
        parts.append({**member, "local_axes": stock["axes"]})
    require(material_codes == set(plan["materials"]) and band_codes == set(plan["bands"]), "Unused stock code")
    return parts, pieces, runs


def _hardware(plan):
    items, specs, accessories = [], {}, []
    for sku, row in plan["hardware"].items():
        exact(row, ("quantity", "part_ids", "spec"), "hardware")
        ids, qty, spec = row["part_ids"], row["quantity"], row["spec"]
        require(isinstance(ids, list) and ids and all(isinstance(k, str) and k in plan["members"] for k in ids)
                and len(ids) == len(set(ids)), "Invalid hardware member list")
        require(type(qty) is int and 1 <= qty <= 100000 and isinstance(spec, dict), "Invalid hardware specification")
        item = {"id": sku, "code": sku, "part_ids": sorted(ids), "quantity": str(qty), "category": "hardware"}
        if spec.get("kind") == "ACCESSORY":
            exact(spec, ("kind", "source_locator", "description"), "accessory")
            known_text(spec["source_locator"])
            known_text(spec["description"])
            accessories.append(sku)
        else:
            specs[sku] = spec
            items.append(item)
    return items, specs, accessories


def plan_process(model, plan):
    exact(plan, ("materials", "bands", "members", "hardware", "contacts"), "structure plan")
    exact(plan["members"], (m["id"] for m in model["members"]), "member coverage")
    _catalog(plan)
    parts, pieces, runs = _stock(model, plan)
    items, specs, accessories = _hardware(plan)
    material = {"panels": {k: {"code": v["material"]} for k, v in plan["members"].items()},
                "items": items, "categories": {"hardware": {"state": "DECLARED" if items else "NONE"}}}
    joints = solve_joint_rows(parts, model["contacts"], material,
                              {"connector_specs": specs, "contacts": plan["contacts"]},
                              "mm, x right, y back, z up, lower front left")
    require(joints["connector_count"] <= 64, "Maximum 64 candidate connectors")
    totals = defaultdict(float)
    for run in runs:
        totals[run["code"]] += run["length_mm"]
    stock = {"members": pieces, "edge_runs": runs, "edge_totals_mm": dict(totals),
             "stock_algorithm": ALGORITHM, "unmodelled_accessories": accessories}
    if joints["unresolved"]:
        return {"schema_version": SCHEMA, **LIMITS, **stock, "status": "REVISE_PLAN",
                "unresolved": joints["unresolved"], "hardware_reconciliation": joints["hardware_reconciliation"]}
    cores = {p["part_id"]: p["core"] for p in pieces}
    by_connector = {x["connector_id"]: x["hardware_item_id"] for x in joints["connectors"]}
    for hole in joints["holes"]:
        # Express the entry relative to the trimmed substrate. The assembled
        # coordinate must remain on the core face, never on an applied band.
        core = cores[hole["part_id"]]
        axis = next(k for k, value in hole["direction"].items() if value)
        sign = hole["direction"][axis]
        face = core["origin_mm"][axis] + (core["size_mm"][axis] if sign < 0 else 0)
        require(abs(face - hole["entry_mm"][axis]) <= 1e-7, "A dowel enters through an applied edge band")
        hole["core_entry_mm"] = {k: hole["entry_mm"][k]-core["origin_mm"][k] for k in ("x", "y", "z")}
        spec = specs[by_connector[hole["connector_id"]]]
        for k in ("min_edge_web_mm", "min_bottom_web_mm"):
            hole[k] = float(spec[k])
    return {"schema_version": SCHEMA, **LIMITS, **stock, "status": "NEED_CAD_CHECK",
            "hardware": deepcopy(plan["hardware"]), "joinery": joints,
            "limitations": ["Design inputs and material compatibility are declarations only.",
                            "No tolerance, load, tooling, assembly sequence or production approval.",
                            "Stock and band lengths exclude saw kerf, nesting, splices and bending losses."]}
