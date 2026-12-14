"""Concept BOM arithmetic over regenerated panels, component solids and explicit accessories."""
from collections import defaultdict
from decimal import Decimal, localcontext

from i2p_math.contracts import integer, require
from i2p_math.execution import execute_standard
from .design import fingerprint
from .discovery import _fields, _items
from .material_plan import CATEGORIES, code, exact, normalize_material_plan
from .supply import COMMON, LIMITS, compatibility, display, market_context, quotations, snapshot


def number(value):
    return Decimal(str(value))


def lookup(records, key):
    require(code(key) in records, "Unknown supply record")
    return records[key]


def definition(row):
    return dict(code=row["id"], specification=row["specification"], source=row["source"]["locator"])


def nominal_panels(parameters):
    solved = execute_standard("furniture.open_cabinet", parameters)
    require(solved["route"] == "result", "Resolve cabinet parameters first")
    return solved["result"]["parts"]


def cabinet_parts(request, records):
    parts = nominal_panels(request["parameters"])
    exact(request["panels"], {p["id"] for p in parts}, "panel bindings")
    panels, lines = {}, []
    for part in parts:
        key = part["id"]
        binding = request["panels"][key]
        dims = part["finished_panel_mm"]
        area = number(dims["u"]) * number(dims["v"]) / 10**6
        volume = area * number(dims["thickness"]) / 1000
        lines.append(dict(part_id=key, record_id=binding, m2=area, m3=volume))
        if binding is None:
            panels[key] = None
            continue
        row = lookup(records, binding)
        require(row["family"] == "panel" and row["material_kind"] == "RIGID", "Expected rigid panel")
        gauge = row["properties"]["thickness_mm"]
        require(number(gauge) == number(dims["thickness"]), "Panel thickness conflict on "+key)
        panels[key] = dict(definition(row), grade=row["grade"], thickness_mm=display(number(gauge)))
    return parts, panels, lines


def structure_parts(request, records, recipe, members):
    bindings = request["bindings"]
    exact(bindings, {p["material"] for p in members}, "used material bindings")
    lines, boxes = [], {}
    for part in members:
        key, material = part["id"], part["material"]
        original = recipe["materials"][material]
        binding = bindings[material]
        dims = [number(part["size_mm"][k]) for k in "xyz"]
        line = dict(part_id=key, material=material, record_id=binding)
        if part["profile"]["type"] == "box":
            boxes[key] = dims[0]*dims[1]*dims[2]/10**9
            line["m3"] = boxes[key] - boxes.get(part["inner"], 0)
            require(line["m3"] > 0, "Invalid nested box")
            line["basis"] = "NOMINAL_BOX"
        elif "cad_mm3" in part:
            line.update(m3=number(part["cad_mm3"])/10**9, basis="CAD_REPORT")
        else:
            line["gap"] = "NET_VOLUME_REQUIRED"
        if binding is not None:
            row = lookup(records, binding)
            props = row["properties"]
            require(row["kind"] == "material" and row["material_kind"] == original["kind"]
                    and row["specification"] == original["specification"]
                    and row["source"]["locator"] == original["source"]
                    and props.get("density_kg_m3") == original["density_kg_m3"],
                    "Material identity or density changed. Rebuild G16 pool for "+material)
            if "thickness_mm" in props:
                thickness = number(props["thickness_mm"])
                require(thickness in ([number(part["thickness_mm"])] if part["layer"] else dims),
                        "Material gauge conflict on "+key)
                require(row["family"] != "panel" or not part["inner"], "Flat panel cannot wrap "+key)
                if "m3" in line:
                    line["m2"] = line["m3"]*1000/thickness
        lines.append(line)
    return lines


def accessories(items, records, lines):
    ids = {line["part_id"]: line["record_id"] for line in lines}
    seen, inventory = set(), []
    for item in _items(items, 150, "accessories"):
        exact(item, ("id", "record_id", "quantity", "part_ids"), "accessory")
        key = code(item["id"])
        require(key not in seen and key not in ids, "Duplicate accessory or part ID")
        seen.add(key)
        row = lookup(records, item["record_id"])
        require(row["kind"] != "material", "Expected a part or hardware")
        qty = integer(item["quantity"], "quantity", 1, 10**9)
        refs = _items(item["part_ids"], len(ids), "accessory associations")
        require(refs and all(isinstance(k, str) and k in ids for k in refs) and len(set(refs)) == len(refs),
                "Invalid part association")
        checks = {k: compatibility(row, ids[k]) for k in refs}
        require("OUTSIDE_LIST" not in checks.values(), "Accessory outside declared material list: "+key)
        inventory.append(dict(definition(row), id=key, category="hardware", description=row["model"],
                              quantity=str(qty), unit="count", part_ids=refs))
        lines.append(dict(part_id=key, record_id=row["id"], count=Decimal(qty), attached_to=refs, compatibility=checks))
    return inventory


def summarize(lines, records, offers, market):
    groups = defaultdict(list)
    gaps = []
    for line in lines:
        key = line["record_id"]
        if key is None:
            gaps.append(dict(part_id=line["part_id"], reason="MISSING_BINDING"))
            continue
        groups[key].append(line)
        if "gap" in line:
            gaps.append(dict(part_id=line["part_id"], reason=line["gap"]))
    results, mass, cost = [], Decimal(0), Decimal(0)
    for key, members in sorted(groups.items()):
        record = records[key]
        props = record["properties"]
        demand = {u: sum(m[u] for m in members) for u in ("m3", "m2", "count")
                  if all(u in m for m in members)}
        if "count" in demand and "mass_kg" in props:
            demand["kg"] = demand["count"] * number(props["mass_kg"])
        if "m3" in demand and "density_kg_m3" in props:
            demand["kg"] = demand["m3"] * number(props["density_kg_m3"])
        if "kg" in demand:
            mass += demand["kg"]
        else:
            gaps.append(dict(record_id=key, reason="MASS_UNRESOLVED"))
        result = dict(record_id=key, record=record, part_ids=[m["part_id"] for m in members],
                      quantities={u: display(n) for u, n in demand.items()})
        if market:
            result.update(quotations(record, offers, market, demand))
            if result["best_offer"]:
                cost += Decimal(result["best_offer"]["subtotal"])
            else:
                gaps.append(dict(record_id=key, reason="NO_ELIGIBLE_OFFER"))
        results.append(result)
    reasons = {g["reason"] for g in gaps}
    return dict(groups=results, gaps=gaps, known_mass_kg=display(mass) if mass else None,
                mass_kg=None if reasons - {"NO_ELIGIBLE_OFFER"} else display(mass),
                market=market, known_subtotal=display(cost) if cost else None,
                subtotal=display(cost) if market and not reasons - {"MASS_UNRESOLVED"} else None)


def build(request, source, replay, verified):
    records, offers, pin = snapshot(request)
    market = market_context(request["market"]) if "market" in request else None
    extra = {}
    if "selection" in request:
        recipe, members, extra = replay(request["selection"], source, verified)
        lines = structure_parts(request, records, recipe, members)
    else:
        require(source is None, "Use an independent cabinet study")
        parts, panels, lines = cabinet_parts(request, records)
    inventory = accessories(request.get("items", []), records, lines)
    if "parameters" in request:
        categories = {cat: dict(state="UNRESOLVED", note="Review completeness before declaration.")
                      for cat in CATEGORIES}
        extra["material_plan"] = normalize_material_plan(parts, dict(panels=panels, categories=categories,
                                                                    items=inventory))
    totals = summarize(lines, records, offers, market)
    output = [{k: display(v) if isinstance(v, Decimal) else v for k, v in r.items()} for r in lines]
    return dict(LIMITS, **extra, **totals, lines=output, catalog_sha256=pin,
                bom_sha256=fingerprint(dict(request=request, source=source, lines=output, totals=totals, extra=extra)),
                status="REVIEW_GAPS" if totals["gaps"] else "REVIEW_BOM",
                unverified_accessories=[r["part_id"] for r in lines if "UNKNOWN" in r.get("compatibility", {}).values()],
                scope="Listed items only. Net quantities exclude cutting, machining and waste. "
                      "Pack usage is not a cutting yield. Check accessory completeness and mounting.")


def bom(request, source, replay, verified):
    keys = ("selection", "bindings") if isinstance(request, dict) and "selection" in request else ("parameters", "panels")
    _fields(request, ("catalog_sha256", *keys), (*COMMON, "items", "market"), "supply BOM")
    with localcontext() as ctx:
        ctx.prec = 80
        return build(request, source, replay, verified)
