"""Closed validation contract for host-produced engineering files.

No file I/O, provider execution, network access or manufacturing approval.
"""
import base64
import binascii
import csv
import hashlib
import io
import math
import re
from decimal import Decimal, localcontext

from .contracts import require

MAX_BYTES = 128 * 1024
HEADER = ["part_id", "role", "finished_u_mm", "finished_v_mm", "thickness_mm",
          "quantity", "material_grade", "status"]
DIMENSION = re.compile(r"[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]{1,3})?")
TYPE = "nominal_panel_schedule_csv"
STEP_TYPE = "nominal_cabinet_assembly_step"


def describe(artifact_type=TYPE):
    if artifact_type == STEP_TYPE:
        return {
            "artifact_type": STEP_TYPE, "tool": "i2p_external_artifact_import",
            "provider": {"id": "image2project.external_step_intake", "version": "1.0.0", "transport": "file_exchange"},
            "capability_id": "geometry.assembly", "profile_id": "frameless_open_equal_shelves",
            "max_bytes": 4 * 1024 * 1024, "input_directory": "work/external",
            "filename_pattern": r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.(?:step|stp)$",
            "source_path": "inputs/external-assembly.step", "output_path": "engineering/assembly.step",
            "output_kind": "STEP_ASSEMBLY", "runtime": {"cadquery": "2.8.0", "ocp": "7.9.3.1"},
            "units": "mm", "coordinate_system": "x right, y front to back, z up",
            "authority": "ENGINEERING_DRAFT", "production_release": "NONE"
        }
    require(artifact_type == TYPE, "EXTERNAL_ARTIFACT_TYPE_NOT_IMPLEMENTED")
    return {
        "artifact_type": TYPE, "tool": "i2p_external_artifact_import",
        "provider": {"id": "image2project.external_intake", "version": "1.0.0", "transport": "file_exchange"},
        "capability_id": "documentation.bom", "profile_id": "frameless_open_equal_shelves",
        "max_bytes": MAX_BYTES, "header": list(HEADER),
        "input_directory": "work/external", "filename_pattern": r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.csv$",
        "authority": "ENGINEERING_DRAFT", "production_release": "NONE"
    }


def descriptors():
    return [describe(TYPE), describe(STEP_TYPE)]


def describe_provider(provider_id):
    for contract in descriptors():
        if contract["provider"]["id"] == provider_id:
            return contract
    raise ValueError("EXTERNAL_ARTIFACT_PROVIDER_NOT_IMPLEMENTED")


def normalize_provenance(value, revision):
    fields = {"provider_name", "provider_version", "operation", "transport", "input_revision_sha256"}
    require(isinstance(value, dict) and set(value) == fields, "invalid external provenance fields")
    require(value["input_revision_sha256"] == revision, "external input revision mismatch")
    require(value["transport"] in ("host", "mcp", "rest", "cli", "sdk", "file_exchange"),
            "invalid declared transport")
    for field in ("provider_name", "provider_version", "operation"):
        s = value[field]
        require(isinstance(s, str) and 0 < len(s) <= 200 and s == s.strip() and
                all(ch.isprintable() for ch in s), "invalid declared " + field)
    return dict(value)


def validate(revision, product_ir, artifact_type, source_sha256, content_base64, provenance):
    require(artifact_type == TYPE, "EXTERNAL_ARTIFACT_TYPE_NOT_IMPLEMENTED")
    require(isinstance(revision, str) and re.fullmatch(r"[0-9a-f]{64}", revision),
            "invalid revision SHA256")
    require(isinstance(source_sha256, str) and re.fullmatch(r"[0-9a-f]{64}", source_sha256),
            "invalid external artifact SHA256")
    provenance = normalize_provenance(provenance, revision)
    require(isinstance(content_base64, str) and len(content_base64) <= 4 * ((MAX_BYTES + 2) // 3),
            "external artifact exceeds size limit")
    try:
        raw = base64.b64decode(content_base64, validate=True)
    except (ValueError, binascii.Error):
        raise ValueError("invalid external artifact encoding") from None
    require(0 < len(raw) <= MAX_BYTES and hashlib.sha256(raw).hexdigest() == source_sha256,
            "external artifact size or digest mismatch")
    require(product_ir.get("schema_version") == "i2p-product/1.0" and
            product_ir.get("profile_id") == "frameless_open_equal_shelves", "unsupported product profile")
    model = product_ir["nominal_geometry"]
    parts = model["parts"]
    expected = {p["id"]: p for p in parts}
    require(4 <= len(parts) <= 55 and len(expected) == len(parts), "invalid reviewed panel inventory")
    try:
        rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True))
    except (csv.Error, UnicodeError):
        raise ValueError("invalid UTF-8 panel schedule CSV") from None
    require(len(rows) == len(parts) + 1 and rows[0] == HEADER, "panel schedule header or row count mismatch")
    seen = set()
    for row in rows[1:]:
        require(len(row) == len(HEADER), "invalid panel schedule row")
        pid, role, u, v, thickness, quantity, material, status = row
        require(pid in expected and pid not in seen, "unknown or duplicate panel ID")
        part = expected[pid]
        require(role == part["role"] and quantity == "1" and material == "UNSPECIFIED" and
                status == "NOMINAL_NOT_CUT_LIST", "panel role, quantity, material or status mismatch: " + pid)
        with localcontext() as ctx:
            ctx.prec = 64
            for field, value in (("u", u), ("v", v), ("thickness", thickness)):
                require(len(value) <= 48 and DIMENSION.fullmatch(value), "invalid numeric dimension: " + pid)
                nominal = part["finished_panel_mm"][field]
                require(type(nominal) in (int, float) and math.isfinite(nominal) and nominal > 0,
                        "invalid reviewed nominal dimension")
                actual = Decimal(value)
                require(actual > 0 and abs(actual - Decimal(str(nominal))) <= Decimal("0.00000001"),
                        "nominal dimension mismatch: " + pid + "/" + field)
        seen.add(pid)
    require(seen == set(expected), "panel inventory mismatch")
    return {
        "schema_version": "i2p-external-artifact-validation/1.0",
        "artifact_type": TYPE, "validator": describe()["provider"],
        "revision_sha256": revision, "source_sha256": source_sha256,
        "size_bytes": len(raw), "panel_count": len(seen),
        "provenance": provenance, "provenance_authority": "HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED",
        "checks": [
            {"id": "external_digest", "status": "PASS", "method": "SHA256 of supplied bytes",
             "scope": "Artifact identity only."},
            {"id": "nominal_panel_schedule", "status": "PASS",
             "method": "Exact per-part CSV inventory and nominal dimensions within 1e-8 mm numerical comparison",
             "scope": "Reviewed open-cabinet Product IR; no physical tolerance, CAD or manufacturing validation."},
            {"id": "manufacturing_validation", "status": "NOT_RUN", "method": "Not implemented for intake",
             "scope": "Material, joinery, machining, loads, safety and production release."}
        ],
        "warnings": ["External provider identity and original execution are host-declared, not independently verified.",
                     "Only nominal panel schedule validated; not a cut list, CAD, Web preview or print prototype.",
                     "Manufacturing requirements remain unresolved."],
        "authority": "ENGINEERING_DRAFT", "production_release": "NONE"
    }
