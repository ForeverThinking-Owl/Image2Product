"""Validate the built-in engineering catalog used for material selection and beam checks."""
from copy import deepcopy
import json
from pathlib import Path

from panel_contract import fields as _fields, finite, require
from .components import KINDS
from .design import fingerprint
from .contracts import _items
from .material_plan import code, known_text
from .sources import source_date, source_url

BOOK = json.loads(Path(__file__).with_name("supply_catalog.json").read_text(encoding="utf-8"))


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


def snapshot():
    records = {}
    for row in deepcopy(BOOK["records"]):
        validate_record(row)
        require(row["id"] not in records, "Duplicate record ID")
        records[row["id"]] = row
    for row in records.values():
        if "compatible_material_ids" in row:
            ids = _items(row["compatible_material_ids"], 96, "material compatibility")
            require(ids and all(code(k) in records and records[k]["kind"] == "material" for k in ids)
                    and len(ids) == len(set(ids)), "Expected unique material references")
    # Keep the recorded fingerprint stable for existing project revisions.
    pin = fingerprint(dict(version=BOOK["schema_version"], units=BOOK["units"], records=records, offers={}))
    return records, pin
