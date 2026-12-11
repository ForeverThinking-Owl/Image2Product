"""Revision-bound STEP validation via the existing configured CAD interpreter."""
import math
import re
import subprocess
import tempfile
import time
from pathlib import Path

from i2p_application.revisions import RevisionService, decode, is_digest, sha
from i2p_storage.revisions import FileRevisionRepository
from i2p_domain.contracts import require
from i2p_domain.external_artifacts import STEP_TYPE, describe, normalize_provenance
from .cadquery_adapter import candidates, regular, run_process, parse_report, write_json

ENGINE = Path(__file__).with_name("step_validation_engine.py")
JOB = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def validate(root, run_id, job_id, revision_sha256, configuration):
    contract = describe(STEP_TYPE)
    require(isinstance(job_id, str) and JOB.fullmatch(job_id) and is_digest(revision_sha256),
            "invalid STEP job identity")
    repository = FileRevisionRepository(root, run_id)
    service = RevisionService(repository, run_id)
    doc = service.revision(revision_sha256)
    ir = doc["product_ir"]
    require(ir.get("schema_version") == "i2p-product/1.0" and ir.get("profile_id") == contract["profile_id"],
            "unsupported STEP product profile")
    job = Path("industrial") / "jobs" / job_id

    def read(relative, limit=64 * 1024 * 1024):
        return regular(repository.root, job / relative, limit)

    archived = read("inputs/product-ir.json")
    request_bytes = read("inputs/request.json")
    review_bytes = read("inputs/design-review.json")
    request = decode(request_bytes)
    service.validate_review(decode(review_bytes), revision_sha256)
    require(sha(archived) == revision_sha256 and decode(archived) == doc and
            request.get("run_id") == run_id and request.get("revision_sha256") == revision_sha256 and
            request.get("product_ir") == ir, "STEP job revision binding mismatch")
    fields = request["external_intake"]
    require(fields.get("artifact_type") == STEP_TYPE and is_digest(fields.get("source_sha256")),
            "invalid STEP intake request")
    provenance = normalize_provenance(fields.get("provenance"), revision_sha256)
    raw = read(contract["source_path"], contract["max_bytes"])
    require(0 < len(raw) <= contract["max_bytes"] and sha(raw) == fields["source_sha256"],
            "STEP source digest mismatch")

    # Probe only the fixed reader, not a vendor or a mesh dependency. Never install anything.
    runtime, python = None, None
    deadline = time.monotonic() + 30
    engine = ENGINE.read_bytes()
    with tempfile.TemporaryDirectory(prefix="i2p-step-") as temp:
        folder = Path(temp)
        script = folder / "validator.py"
        script.write_bytes(engine)
        for candidate in candidates(configuration):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            try:
                out, _ = run_process(candidate, script, ["--probe"], min(15, remaining), cwd=temp)
                probe = parse_report(out)
                if probe.get("ok") is True and probe.get("runtime") == contract["runtime"]:
                    python, runtime = candidate, probe["runtime"]
                    break
            except (OSError, ValueError, IndexError, UnicodeError, subprocess.TimeoutExpired):
                continue
        if python is None:
            return {"blocked": "STEP validator requires reviewed CadQuery 2.8.0/OCP 7.9.3.1 in I2P_CAD_PYTHON; no automatic installation."}
        (folder / "assembly.step").write_bytes(raw)
        parts = ir["nominal_geometry"]["parts"]
        write_json(folder / "request.json", {"source_sha256": fields["source_sha256"],
                   "revision_sha256": revision_sha256, "parts": parts})
        out, _ = run_process(python, script, ["--validate"], 90, cwd=temp)
        result = parse_report(out)
        require(result.get("ok") is True, str(result.get("error", "STEP geometry validation failed"))[:500])
        require(script.read_bytes() == engine and (folder / "assembly.step").read_bytes() == raw,
                "STEP validation inputs changed")
    require(read(contract["source_path"], contract["max_bytes"]) == raw and
            read("inputs/product-ir.json") == archived and read("inputs/request.json") == request_bytes and
            read("inputs/design-review.json") == review_bytes, "STEP job inputs changed during validation")
    rows = result.get("parts")
    require(result.get("runtime") == runtime and result.get("units") == "mm" and
            result.get("source_sha256") == fields["source_sha256"] and
            result.get("revision_sha256") == revision_sha256 and isinstance(rows, list) and
            len(rows) == len(parts), "STEP validation report binding mismatch")
    for row, part in zip(rows, parts):
        require(row.get("part_id") == part["id"], "STEP report part identity mismatch")
        for field, expected in (("min_mm", [part["origin_mm"][k] for k in "xyz"]),
                                ("max_mm", [part["origin_mm"][k] + part["size_mm"][k] for k in "xyz"])):
            values = row.get(field)
            require(isinstance(values, list) and len(values) == 3 and
                    all(type(a) in (float, int) and math.isfinite(a) and abs(a-b) <= 1.001e-5
                        for a, b in zip(values, expected)), "STEP report bounds mismatch")
        volume = row.get("volume_mm3")
        nominal = part["volume_mm3"]
        require(type(volume) in (int, float) and math.isfinite(volume) and
                abs(volume-nominal) <= max(1.5e-8, 1e-8 * nominal + 5e-9), "STEP report volume mismatch")
    return {"schema_version": "i2p-external-artifact-validation/1.0",
            "artifact_type": STEP_TYPE, "validator": contract["provider"], "runtime": runtime,
            "validator_script_sha256": sha(engine), "revision_sha256": revision_sha256,
            "source_sha256": fields["source_sha256"], "size_bytes": len(raw), "units": "mm",
            "coordinate_system": ir["nominal_geometry"]["coordinate_system"], "panel_count": len(rows),
            "parts": rows, "provenance": provenance,
            "provenance_authority": "HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED",
            "checks": [
                {"id": "external_digest", "status": "PASS", "method": "SHA256 of archived source",
                 "scope": "Artifact and revision identity only."},
                {"id": "step_nominal_geometry", "status": "PASS",
                 "method": "Reviewed OCCT STEP transfer; one valid closed rectangular solid per nominal part, matched by bounds, all corners, straight edges, planar faces and volume",
                 "scope": "Nominal geometry in Product IR axes and mm; coordinate comparison 1e-5 mm; volume comparison max(1e-8 mm^3, 1e-8 relative). Not physical tolerances."},
                {"id": "manufacturing_validation", "status": "NOT_RUN", "method": "Not implemented for intake",
                 "scope": "Material, features, tolerances, assembly constraints, loads, safety and production release."}],
            "warnings": ["Source provider and execution remain host-declared; part IDs are matched by geometry, not STEP names.",
                         "Only the rectangular open-cabinet nominal solids are validated. No PMI, material, joins or manufacturing checks.",
                         "No Web preview or print prototype produced; no production release."],
            "authority": "ENGINEERING_DRAFT", "production_release": "NONE"}
