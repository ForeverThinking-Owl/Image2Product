"""Offline engineering references and dated, caller-supplied commercial snapshots."""
from copy import deepcopy
from decimal import Decimal, localcontext
import json
from pathlib import Path
import re

from i2p_math.contracts import finite, integer, require
from .components import KINDS
from .design import fingerprint
from .design_requirements import BASE
from .discovery import _fields, _items
from .material_plan import code, known_text, decimal, canonical_decimal as display
from .sources import source_date, source_url

BOOK = json.loads(Path(__file__).with_name("supply_catalog.json").read_text(encoding="utf-8"))
COMMON = ("records", "offers")
LIMITS = dict(BASE, schema_version=BOOK["schema_version"], purchasing="DISABLED",
              limitations=["Offline references and caller declarations only. Confirm current variant and lot.",
                           "Nominal screening only. Verify applicability, fit, loads and installation separately.",
                           "Quote subtotals cover declared packs only. Check freight, tax and supplier terms."])


def evidence(src):
    fields = ("publisher", "locator", "applicability")
    _fields(src, (*fields, "accessed_on"), ("url",), "source")
    for field in fields:
        known_text(src[field])
    source_date(src["accessed_on"])
    if "url" in src:
        source_url(src["url"])


def validate_record(row):
    labels = ("manufacturer", "model", "specification")
    material = isinstance(row, dict) and row.get("kind") == "material"
    extra = ("grade", "material_kind") if material else ()
    _fields(row, ("id", "kind", "family", "interface", *labels, *extra, "properties", "source"),
            () if material else ("compatible_material_ids",), "record")
    require(row["kind"] in BOOK["kinds"], "Invalid kind")
    for key in ("id", "family", "interface"):
        code(row[key])
    for key in labels:
        known_text(row[key])
    if material:
        known_text(row["grade"])
        require(row["material_kind"] in KINDS, "Invalid material kind")
    evidence(row["source"])
    props = row["properties"]
    _fields(props, (), BOOK["units"], "properties")
    require(props and ("mass_kg" not in props if material else "density_kg_m3" not in props),
            "Use density for materials and unit mass for parts")
    for key, value in props.items():
        finite(value, key, 0.00000001, 1e9)
    if "density_kg_m3" in props:
        finite(props["density_kg_m3"], "density", 0.001, 100000)
    if "opening_deg" in props:
        finite(props["opening_deg"], "angle", 0.00000001, 360)
    if row["family"] == "panel":
        require(material and "thickness_mm" in props, "A panel needs material and thickness")
    if row["family"] == "sleeve":
        require(row["kind"] == "standard_part" and {"bore_mm", "outer_diameter_mm", "length_mm"} <= props.keys()
                and props["bore_mm"] < props["outer_diameter_mm"], "Invalid sleeve envelope")


def currency(value):
    require(isinstance(value, str) and re.fullmatch("[A-Z]{3}", value), "Expected three-letter currency")


def validate_offer(row, records):
    labels = ("supplier", "sku", "region")
    fields = ("id", "record_id", *labels, "unit", "pack_quantity", "pack_price", "currency",
              "min_packs", "valid_from", "valid_until", "source")
    _fields(row, fields, ("stock_packs", "lead_days"), "offer")
    code(row["id"])
    require(code(row["record_id"]) in records, "Unknown offer record")
    record = records[row["record_id"]]
    for key in labels:
        known_text(row[key])
    currency(row["currency"])
    evidence(row["source"])
    require(source_date(row["valid_from"]) <= source_date(row["valid_until"]), "Reversed validity")
    for name in ("min_packs", "stock_packs", "lead_days"):
        if name in row:
            integer(row[name], name, int(name == "min_packs"), 10**9)
    qty = decimal(row["pack_quantity"])
    decimal(row["pack_price"])
    if record["kind"] == "material":
        require(row["unit"] in ("kg", "m2", "m3"), "Invalid material unit")
    else:
        require(row["unit"] == "count" and qty == int(qty), "Parts require whole counts")


def snapshot(request):
    records, offers = {}, {}
    for row in deepcopy(BOOK["records"]) + _items(request.get("records", []), 96, "records"):
        validate_record(row)
        require(row["id"] not in records, "Duplicate record ID")
        records[row["id"]] = row
    for row in records.values():
        if "compatible_material_ids" in row:
            ids = _items(row["compatible_material_ids"], 96, "material compatibility")
            require(ids and all(code(k) in records and records[k]["kind"] == "material" for k in ids)
                    and len(ids) == len(set(ids)), "Expected unique material references")
    skus = {}
    for row in _items(request.get("offers", []), 256, "offers"):
        validate_offer(row, records)
        require(row["id"] not in offers, "Duplicate offer ID")
        key = (row["supplier"], row["sku"], row["region"])
        require(skus.setdefault(key, row["record_id"]) == row["record_id"], "Conflicting supplier SKU")
        offers[row["id"]] = row
    pin = fingerprint(dict(version=BOOK["schema_version"], units=BOOK["units"], records=records, offers=offers))
    require(request.get("catalog_sha256", pin) == pin, "Stale supply catalog. Refresh records and offers")
    return records, offers, pin


def catalog(request, source=None):
    _fields(request, (), (*COMMON, "kind", "query"), "catalog")
    records, offers, pin = snapshot(request)
    if "kind" in request:
        require(request["kind"] in BOOK["kinds"], "Invalid kind")
    query = known_text(request["query"]).casefold() if "query" in request else ""
    matches = {o["record_id"] for o in offers.values()
               if any(query in o[k].casefold() for k in ("supplier", "sku"))}
    rows = [r for r in records.values() if request.get("kind", r["kind"]) == r["kind"] and
            (r["id"] in matches or any(query in v.casefold() for v in r.values() if isinstance(v, str)))]
    ids = {r["id"] for r in rows}
    templates = {r["id"]: dict(kind=r["material_kind"], specification=r["specification"],
                              source=r["source"]["locator"], density_kg_m3=r["properties"]["density_kg_m3"])
                 for r in rows if r["kind"] == "material" and "density_kg_m3" in r["properties"]}
    return dict(LIMITS, catalog_sha256=pin, records=rows, units=BOOK["units"], component_materials=templates,
                builtin_ids=[r["id"] for r in BOOK["records"]], total=len(records),
                offers=[o for o in offers.values() if o["record_id"] in ids])


def market_context(market):
    _fields(market, ("as_of", "region", "currency"), ("max_lead_days",), "market")
    source_date(market["as_of"])
    known_text(market["region"])
    currency(market["currency"])
    if "max_lead_days" in market:
        integer(market["max_lead_days"], "max_lead_days", 0, 10**9)
    return market


def quotations(record, offers, market, quantities):
    """Compare only eligible packs. Missing quantity or inventory never means zero."""
    rows = []
    for offer in offers.values():
        if offer["record_id"] != record["id"]:
            continue
        failed, missing = [], []
        for key in ("currency", "region"):
            if offer[key] != market[key]:
                failed.append(key)
        date = market["as_of"]
        if not offer["valid_from"] <= date <= offer["valid_until"]:
            failed.append("validity")
        if max(offer["source"]["accessed_on"], record["source"]["accessed_on"]) > date:
            failed.append("future_source")
        if "max_lead_days" in market:
            if "lead_days" not in offer:
                missing.append("lead_days")
            elif offer["lead_days"] > market["max_lead_days"]:
                failed.append("lead_days")
        if "stock_packs" not in offer:
            missing.append("stock_packs")
        unit = offer["unit"]
        need = quantities.get(unit)
        row = dict(offer_id=offer["id"], supplier=offer["supplier"], sku=offer["sku"], unit=unit,
                   source=offer["source"], pack_price=offer["pack_price"], currency=offer["currency"],
                   valid_until=offer["valid_until"], lead_days=offer.get("lead_days"),
                   stock_packs=offer.get("stock_packs"), failed=failed, missing=missing)
        if need is None:
            missing.append("demand_"+unit)
        else:
            pack = decimal(offer["pack_quantity"])
            count, remainder = divmod(need, pack)
            count = max(int(offer["min_packs"]), int(count) + int(bool(remainder)))
            if "stock_packs" in offer and count > offer["stock_packs"]:
                failed.append("stock_packs")
            ordered = count * pack
            if count > 2**53-1:
                row["packs_exact"] = str(count)
            row.update(required=display(need), packs=count if count <= 2**53-1 else None, purchased=display(ordered),
                       unused=display(ordered-need), pack_usage_ratio=display(need/ordered),
                       subtotal=display(count*decimal(offer["pack_price"])))
        row["status"] = "BLOCKED" if failed else "UNKNOWN" if missing else "ELIGIBLE"
        rows.append(row)
    eligible = [r for r in rows if r["status"] == "ELIGIBLE"]
    best = min(eligible, key=lambda r: (Decimal(r["subtotal"]), r["offer_id"]), default=None)
    return dict(best_offer=best, quotes=rows)


def criteria(request):
    filters = request.get("criteria", {})
    _fields(filters, (), BOOK["units"], "criteria")
    for name, limits in filters.items():
        _fields(limits, (), ("min", "max", "equal"), name)
        require(limits and ("equal" not in limits or len(limits) == 1), "Choose equality or bounds")
        for value in limits.values():
            finite(value, name, 0, 1e9)
        require(limits.get("min", 0) <= limits.get("max", 1e9), "Reversed bounds")
    return filters


def compatibility(row, material_id):
    if material_id is None or "compatible_material_ids" not in row:
        return "UNKNOWN"
    return "LISTED" if material_id in row["compatible_material_ids"] else "OUTSIDE_LIST"


def screen(row, baseline, request, filters):
    props = row["properties"]
    failed, missing, differences = [], [], {}
    for name in ("interface", "grade", "material_kind"):
        if name in request and request[name] != row.get(name):
            failed.append(name)
    if "mating_material_id" in request:
        state = compatibility(row, request["mating_material_id"])
        if state == "UNKNOWN":
            missing.append("compatible_material_ids")
        elif state == "OUTSIDE_LIST":
            failed.append("mating_material_id")
    if baseline:
        for name in ("interface", "grade", "material_kind"):
            if baseline.get(name) != row.get(name):
                failed.append(name)
        original = baseline["properties"]
        for key in sorted(original.keys() | props.keys()):
            if original.get(key) != props.get(key):
                differences[key] = [original.get(key), props.get(key)]
                if key in original:
                    if key not in props:
                        missing.append(key)
                    elif (key.endswith(("_mm", "_deg"))
                          or key in ("bending_mpa", "internal_bond_mpa", "modulus_mpa", "rated_load_n")
                          and props[key] < original[key]
                          or key == "swelling_24h_pct" and props[key] > original[key]):
                        failed.append(key)
    for key, bounds in filters.items():
        if key not in props:
            missing.append(key)
        elif (not bounds.get("min", 0) <= props[key] <= bounds.get("max", 1e9)
              or props[key] != bounds.get("equal", props[key])):
            failed.append(key)
    return dict(record_id=row["id"], failed=sorted(set(failed)), missing=sorted(set(missing)),
                differences=differences, properties=props, interface=row["interface"])


def select(request, source=None):
    opts = (*COMMON, "baseline_id", "mating_material_id", "interface", "grade", "material_kind", "criteria", "market", "demand")
    _fields(request, ("catalog_sha256", "kind", "family"), opts, "supply selection")
    records, offers, pin = snapshot(request)
    kind, family = request["kind"], code(request["family"])
    require(kind in BOOK["kinds"], "Invalid kind")
    if "interface" in request:
        code(request["interface"])
    if "grade" in request:
        require(kind == "material" and known_text(request["grade"]), "Expected material grade")
    if "material_kind" in request:
        require(kind == "material" and request["material_kind"] in KINDS, "Expected material kind")
    if "mating_material_id" in request:
        material = records.get(code(request["mating_material_id"]))
        require(kind != "material" and material and material["kind"] == "material", "Expected mating material")
    domain = {k: r for k, r in records.items() if r["kind"] == kind and r["family"] == family}
    if "baseline_id" in request:
        require(code(request["baseline_id"]) in domain, "Baseline outside requested family")
    base = domain.get(request.get("baseline_id"))
    filters = criteria(request)
    require(("market" in request) == ("demand" in request), "Supply both market and demand")
    if "market" in request:
        market = market_context(request["market"])
        demand = request["demand"]
        _fields(demand, ("unit", "quantity"), (), "demand")
        need, unit = decimal(demand["quantity"]), demand["unit"]
        require((unit in ("kg", "m2", "m3") if kind == "material" else unit == "count" and need == int(need)),
                "Invalid demand unit or count")
    rows, ranked = [], []
    for record in domain.values():
        if record == base:
            continue
        row = screen(record, base, request, filters)
        cost = Decimal(0)
        if "market" in request:
            with localcontext() as ctx:
                ctx.prec = 48
                row.update(quotations(record, offers, market, {unit: need}))
            if row["best_offer"]:
                cost = Decimal(row["best_offer"]["subtotal"])
            elif row["quotes"] and all(q["status"] == "BLOCKED" for q in row["quotes"]):
                row["failed"].append("offer")
            else:
                row["missing"].append("eligible_offer")
        row["status"] = "BLOCKED" if row["failed"] else "UNKNOWN" if row["missing"] else "REVIEW"
        if row["status"] == "REVIEW":
            ranked.append((cost, row["record_id"]))
        rows.append(row)
    ids = [k for _, k in sorted(ranked)]
    return dict(LIMITS, catalog_sha256=pin, selection_sha256=fingerprint(dict(request=request, rows=rows, source=source)),
                status="REVIEW_OPTIONS" if ids else "NO_MATCH", candidates=rows, matched=ids,
                market=request.get("market"), cheapest=ids[0] if ids and "market" in request else None,
                substitution="REVIEW_REQUIRED" if base else "NOT_REQUESTED", units=BOOK["units"])
