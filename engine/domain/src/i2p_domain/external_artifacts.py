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
from . import mesh_artifacts, bom_dxf, gdt, surface_inspection, bore_inspection, radial_inspection, functional_inspection, quality_inspection, assembly_feasibility, assembly_translation, assembly_motion, assembly_sequence, structural_load, vertical_strength, structural_stiffness, manufacturing_process, cutting_optimization

MAX_BYTES = 128 * 1024
HEADER = ["part_id", "role", "finished_u_mm", "finished_v_mm", "thickness_mm",
          "quantity", "material_grade", "status"]
DIMENSION = re.compile(r"[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]{1,3})?")
TYPE = "nominal_panel_schedule_csv"
STEP_TYPE = "nominal_cabinet_assembly_step"


def describe(artifact_type=TYPE):
    if artifact_type == cutting_optimization.TYPE:
        return cutting_optimization.describe()
    if artifact_type == manufacturing_process.TYPE:
        return manufacturing_process.describe()
    if artifact_type == structural_stiffness.TYPE:
        return structural_stiffness.describe()
    if artifact_type == vertical_strength.TYPE:
        return vertical_strength.describe()
    if artifact_type == structural_load.TYPE:
        return structural_load.describe()
    if artifact_type == assembly_sequence.TYPE:
        return assembly_sequence.describe()
    if artifact_type == assembly_motion.TYPE:
        return assembly_motion.describe()
    if artifact_type == assembly_translation.TYPE:
        return assembly_translation.describe()
    if artifact_type == assembly_feasibility.TYPE:
        return assembly_feasibility.describe()
    if artifact_type == quality_inspection.TYPE:
        return quality_inspection.describe()
    if artifact_type == functional_inspection.TYPE:
        return functional_inspection.describe()
    if artifact_type == radial_inspection.TYPE:
        return radial_inspection.describe()
    if artifact_type == bore_inspection.TYPE:
        return bore_inspection.describe()
    if artifact_type == surface_inspection.TYPE:
        return surface_inspection.describe()
    if artifact_type == gdt.TYPE:
        return gdt.describe()
    if artifact_type == bom_dxf.TYPE:
        return bom_dxf.describe()
    if artifact_type in mesh_artifacts.TYPES:
        return mesh_artifacts.describe(artifact_type)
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
    return [describe(kind) for kind in (TYPE, STEP_TYPE, *mesh_artifacts.TYPES, bom_dxf.TYPE, gdt.TYPE, surface_inspection.TYPE, bore_inspection.TYPE, radial_inspection.TYPE, functional_inspection.TYPE, quality_inspection.TYPE, assembly_feasibility.TYPE, assembly_translation.TYPE, assembly_motion.TYPE, assembly_sequence.TYPE, structural_load.TYPE, vertical_strength.TYPE, structural_stiffness.TYPE, manufacturing_process.TYPE, cutting_optimization.TYPE)]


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


def validate(revision, product_ir, artifact_type, source_sha256, content_base64, provenance, print_scale=None, source_units=None, drawing_sha256=None, drawing_content_base64=None):
    require(artifact_type in (TYPE, bom_dxf.TYPE, gdt.TYPE, surface_inspection.TYPE, bore_inspection.TYPE, radial_inspection.TYPE, functional_inspection.TYPE, quality_inspection.TYPE, assembly_feasibility.TYPE, assembly_translation.TYPE, assembly_motion.TYPE, assembly_sequence.TYPE, structural_load.TYPE, vertical_strength.TYPE, structural_stiffness.TYPE, manufacturing_process.TYPE, cutting_optimization.TYPE, *mesh_artifacts.TYPES), "EXTERNAL_ARTIFACT_TYPE_NOT_IMPLEMENTED")
    maximum = describe(artifact_type)["max_bytes"]
    require(isinstance(revision, str) and re.fullmatch(r"[0-9a-f]{64}", revision),
            "invalid revision SHA256")
    require(isinstance(source_sha256, str) and re.fullmatch(r"[0-9a-f]{64}", source_sha256),
            "invalid external artifact SHA256")
    provenance = normalize_provenance(provenance, revision)
    require(isinstance(content_base64, str) and len(content_base64) <= 4 * ((maximum + 2) // 3),
            "external artifact exceeds size limit")
    try:
        raw = base64.b64decode(content_base64, validate=True)
    except (ValueError, binascii.Error):
        raise ValueError("invalid external artifact encoding") from None
    require(0 < len(raw) <= maximum and hashlib.sha256(raw).hexdigest() == source_sha256,
            "external artifact size or digest mismatch")
    require(product_ir.get("schema_version") == "i2p-product/1.0" and
            product_ir.get("profile_id") == "frameless_open_equal_shelves", "unsupported product profile")
    if artifact_type == bom_dxf.TYPE:
        require(print_scale is None and source_units is None, "BOM/DXF units and scale are fixed")
        require(isinstance(drawing_sha256, str) and re.fullmatch(r"[0-9a-f]{64}", drawing_sha256), "invalid DXF SHA256")
        require(isinstance(drawing_content_base64, str) and len(drawing_content_base64) <= 4 * ((bom_dxf.MAX_DXF + 2) // 3), "DXF exceeds size limit")
        try:
            drawing = base64.b64decode(drawing_content_base64, validate=True)
        except (ValueError, binascii.Error):
            raise ValueError("invalid DXF encoding") from None
        require(0 < len(drawing) <= bom_dxf.MAX_DXF and hashlib.sha256(drawing).hexdigest() == drawing_sha256, "DXF size or digest mismatch")
        return bom_dxf.validate(revision, product_ir, raw, drawing, source_sha256, drawing_sha256, provenance)
    require(drawing_sha256 is None and drawing_content_base64 is None, "unexpected companion drawing")
    if artifact_type == gdt.TYPE:
        require(print_scale is None and source_units is None, "inspection units and scale are fixed")
        return gdt.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == surface_inspection.TYPE:
        require(print_scale is None and source_units is None, "surface inspection units and scale are fixed")
        return surface_inspection.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == bore_inspection.TYPE:
        require(print_scale is None and source_units is None, "bore inspection units and scale are fixed")
        return bore_inspection.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == radial_inspection.TYPE:
        require(print_scale is None and source_units is None, "bounded bore inspection units and scale are fixed")
        return radial_inspection.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == structural_stiffness.TYPE:
        require(print_scale is None and source_units is None, "structural stiffness units and scale are fixed")
        return structural_stiffness.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == manufacturing_process.TYPE:
        require(print_scale is None and source_units is None, "manufacturing process units and scale are fixed")
        return manufacturing_process.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == cutting_optimization.TYPE:
        require(print_scale is None and source_units is None, "cutting optimization units and scale are fixed")
        return cutting_optimization.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == vertical_strength.TYPE:
        require(print_scale is None and source_units is None, "vertical panel strength units and scale are fixed")
        return vertical_strength.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == structural_load.TYPE:
        require(print_scale is None and source_units is None, "structural load units and scale are fixed")
        return structural_load.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == assembly_sequence.TYPE:
        require(print_scale is None and source_units is None, "assembly sequence units and scale are fixed")
        return assembly_sequence.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == assembly_motion.TYPE:
        require(print_scale is None and source_units is None, "assembly motion units and scale are fixed")
        return assembly_motion.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == assembly_translation.TYPE:
        require(print_scale is None and source_units is None, "coaxial translation units and scale are fixed")
        return assembly_translation.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == assembly_feasibility.TYPE:
        require(print_scale is None and source_units is None, "static assembly scenario units and scale are fixed")
        return assembly_feasibility.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == quality_inspection.TYPE:
        require(print_scale is None and source_units is None, "integrated quality inspection units and scale are fixed")
        return quality_inspection.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type == functional_inspection.TYPE:
        require(print_scale is None and source_units is None, "functional size inspection units and scale are fixed")
        return functional_inspection.validate(revision, product_ir, raw, source_sha256, provenance)
    if artifact_type in mesh_artifacts.TYPES:
        return mesh_artifacts.validate(artifact_type, revision, product_ir, source_sha256, raw, provenance, print_scale, source_units)
    require(print_scale is None and source_units is None, "CSV units and scale are fixed by the contract")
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
