"""Derive draft purchase quantities, independent cutting checks and feature precedence."""
from collections import defaultdict

from i2p_math.contracts import exact, finite, require
from i2p_math.execution import execute_standard
from i2p_math.manufacturing import nesting
from i2p_math.manufacturing.process import _topological_order
from .material_plan import code, known_text
from .structure_process import LIMITS

SCHEMA = "i2p-structure-package/1.0"
BASE = {"ok": True, "schema_version": SCHEMA, **LIMITS, "manufacturing_status": "HOLD"}
OPTION = ("id", "material", "gauge_mm", "u_mm", "v_mm", "kerf_mm", "trim_mm", "grain_axis",
          "available", "unit_cost", "kind", "source")


def stock_guide(study, plan):
    options = []
    for sku, mat in sorted(plan["materials"].items()):
        bar = mat["form"] == "ROUND_BAR"
        options.append({**dict.fromkeys(OPTION), "material": sku, "gauge_mm": mat["gauge_mm"],
                        "v_mm": mat["gauge_mm"] if bar else None, "grain_axis": "U" if bar else None})
    return {**BASE, "status": "NEED_STOCK", "members": study["members"],
            "template": {"currency_code": None, "options": options,
                         "allow_rotate": {p["part_id"]: None for p in study["members"] if p["form"] == "PANEL"}},
            "instructions": ["Supply stock and a G4 scenario with assembly and stability. Use sourced or labelled trial values.",
                             "U is length for a bar. V is diameter. Trim applies to both ends or all four sheet edges.",
                             "Prices cover stock units only. Retain all review holds."]}


def axes(member):
    return tuple(member["local_axes"][k][1] for k in ("u", "v", "normal"))


def nesting_inputs(study, plan, stock):
    exact(stock, ("currency_code", "options", "allow_rotate"), "stock")
    rows = stock["options"]
    require(isinstance(rows, list) and 1 <= len(rows) <= nesting.MAX_STOCK_OPTIONS, "Expected 1 to 12 stock options")
    rotate = stock["allow_rotate"]
    exact(rotate, [p["part_id"] for p in study["members"] if p["form"] == "PANEL"], "panel rotation policy")
    options, pieces = [], []
    directional = set()
    for p in study["members"]:
        key, size, sku = p["part_id"], p["rough_size_mm"], p["material"]
        u, v, _ = axes(p)
        if p["form"] == "ROUND_BAR":
            # A fixed full-diameter strip admits only transverse cuts.
            length, width, grain = size["z"], p["gauge_mm"], "U"
        else:
            length, width = size[u], size[v]
            grain = {u: "U", v: "V", "none": "NONE"}[p["grain_axis"]]
        if grain != "NONE":
            directional.add(sku)
        pieces.append({"id": key, "material_id": sku, "u_mm": length, "v_mm": width,
                       "thickness_mm": p["gauge_mm"], "grain_axis": grain, "allow_rotate": rotate.get(key, False)})
    for row in rows:
        exact(row, OPTION, "stock option")
        sku = code(row["material"])
        require(sku in plan["materials"], "Unknown stock material")
        known_text(row["source"])
        mat = plan["materials"][sku]
        bar = mat["form"] == "ROUND_BAR"
        gauge = finite(row["gauge_mm"], "stock gauge", 0.1, 100000)
        require(gauge == mat["gauge_mm"], "Stock gauge differs from material")
        require(not bar or (row["grain_axis"] == "U" and row["v_mm"] == gauge), "Round bar needs U length and V diameter")
        require(sku not in directional or row["grain_axis"] != "NONE", "Declare grain direction for directional stock")
        trim = row["trim_mm"]
        spec = {"material_id": sku, "thickness_mm": gauge, "u_mm": row["u_mm"], "v_mm": row["v_mm"],
                "max_sheets": row["available"], "kerf_mm": row["kerf_mm"],
                "trim_mm": {"uMin": trim, "uMax": trim, "vMin": 0 if bar else trim, "vMax": 0 if bar else trim}}
        options.append({"stock_id": code(row["id"]), "kind": row["kind"], "stock": spec,
                        "available_sheets": row["available"], "cost_per_sheet": row["unit_cost"],
                        "grain_axis": row["grain_axis"], "minimum_remnant_mm": {"u_mm": 0.001, "v_mm": 0.001}})
    require({o["stock"]["material_id"] for o in options} == set(plan["materials"]), "Provide stock for every material")
    return {"stock_options": options, "pieces": pieces, "currency_code": stock["currency_code"]}


def layout(study, plan, stock):
    inputs = nesting_inputs(study, plan, stock)
    result = execute_standard(nesting.OPTIMIZE, {**inputs, "max_search_evaluations": nesting.MAX_EVALUATIONS})["result"]
    if result["status"] != "PASS":
        return result
    checked = execute_standard(nesting.VERIFY, dict(inputs, sheets=result["sheets"]))["result"]
    require(checked["ok"] and all(checked[k] == result[k] for k in ("report", "cut_sequence", "candidate_remnants")),
            "Cut plan failed independent replay")
    return result


def route(study, placement):
    tasks = {}
    holes = defaultdict(list)
    edges = defaultdict(list)
    for h in study["joinery"]["holes"]:
        holes[h["part_id"]].append(h)
    for edge in study["edge_runs"]:
        edges[edge["part_id"]].append(edge)

    def add(part, kind, ref, previous):
        key = "OP%04d" % (len(tasks)+1)
        tasks[key] = {"id": key, "part_id": part, "operation": kind, "feature": ref,
                      "predecessors": previous}
        return key

    complete = []
    for p in study["members"]:
        key = p["part_id"]
        unit = "S" + str(placement[key]["sheet_id"])
        cut = add(key, "CUT_BAR" if p["form"] == "ROUND_BAR" else "CUT_BLANK", unit, [])
        profile = add(key, "SIZE_CORE", p["core"]["profile"]["type"], [cut])
        drilled = [add(key, "BLIND_BORE", h["hole_id"], [profile]) for h in holes[key]]
        prior = drilled or [profile]
        # All entries reference the unbanded core. V strips precede their U caps.
        for edge in sorted(edges[key], key=lambda e: (e["edge"].startswith("u"), e["edge"])):
            prior = [add(key, "APPLY_BAND", edge["edge"] + "/" + edge["code"], prior)]
        complete.append(add(key, "INSPECT_PART", key, prior))
    add("ALL", "ASSEMBLY_REVIEW", "G4", complete)
    order, conflicts = _topological_order(tasks)
    require(not conflicts and len(order) == len(tasks), "Invalid operation dependencies")
    return [tasks[k] for k in order]


def holds(report):
    issues = ["Unreviewed design inputs and stock declarations", "No tolerance, machine, clamp or physical qualification"]
    if report["assembly"]["status"] != "PASS":
        issues.append("Assembly path unresolved: " + report["assembly"]["search_status"])
    if report["assembly"]["initial_pin_contacts"]:
        issues.append("Assembly starts with engaged pins")
    for key, case in report["stability"]["load_cases"].items():
        if case["status"] != "PASS":
            issues.append(key + " tipping: " + case["reason"])
        load = report["load_path"].get("load_cases", {}).get(key)
        if load is None or load["status"] != "PASS":
            issues.append(key + " load path: " + (load["status"] if load else "INCOMPLETE"))
    if report["unmodelled_accessories"]:
        issues.append("Unmodelled accessories: " + ", ".join(report["unmodelled_accessories"]))
    return issues


def drawing_views(study):
    from i2p_math.precision import format_number as fmt

    views = []
    grouped = defaultdict(list)
    for i, h in enumerate(study["joinery"]["holes"], 1):
        axis = next(k for k in "xyz" if h["direction"][k])
        face = axis + ("_min" if h["direction"][axis] > 0 else "_max")
        horizontal, vertical = [k for k in "xyz" if k != axis]
        x, y = (h["core_entry_mm"][k] for k in (horizontal, vertical))
        ident = f"H{i:03}"
        label = (f'{ident} / {horizontal.upper()} {fmt(x)} / {vertical.upper()} {fmt(y)}'
                 f' / DIA {h["diameter_mm"]} / DEPTH {h["depth_mm"]}')
        grouped[h["part_id"], face].append({"id": ident, "hole_id": h["hole_id"], "label": label,
                                             "point_mm": [x, y], "diameter_mm": h["diameter_mm"],
                                             "depth_mm": h["depth_mm"]})
    for i, p in enumerate(study["members"], 1):
        key = p["part_id"]
        normal = axes(p)[2]
        core = p["core"]
        size = core["size_mm"]
        faces = sorted(face for k, face in grouped if k == key)
        for face in ["profile", *faces]:
            axis = normal if face == "profile" else face[0]
            a, b = [k for k in "xyz" if k != axis]
            profile = core["profile"] if axis == normal else {"type": "datum"}
            holes = grouped.get((key, face), [])
            w, h = size[a], size[b]
            dims = (f"{a.upper()} {fmt(w)} x {b.upper()} {fmt(h)} mm / {axis.upper()} SPAN {fmt(size[axis])} mm"
                    f' / GRAIN {p["grain_axis"].upper()}')
            if profile["type"] == "rounded_rectangle":
                dims += " / R " + fmt(profile["radius_mm"]) + " mm"
            if profile["type"] == "datum":
                dims += " / DATUM EXTENTS ONLY"
            views.append({"file": f"drawings/P{i:02}_{key}_{face}.dxf", "part_id": key, "face": face,
                          "label": f"P{i:02} / {key} / {face.upper()} / +{a.upper()} RIGHT / +{b.upper()} UP",
                          "dimensions": dims, "axes": [a, b], "span_mm": [w, h], "profile": profile, "holes": holes})
    require(sum(len(v["holes"]) for v in views) == study["joinery"]["hole_count"], "Drawing hole coverage mismatch")
    return views
