"""Read only fixed, digest-bound G5 entries. Never extract an archive."""
import json
import re
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from i2p_domain.structure_package import SCHEMA, holds, nesting_inputs
from i2p_domain.structure_preflight import assess
from i2p_math.contracts import require
from i2p_math.execution import execute_standard
from i2p_math.manufacturing import nesting
from .cadquery_adapter import digest, regular
from .structure_verification import load_study


def preflight(folder, receipt_sha256, study_id, study_sha256, package_id, package_sha256, profile, trial):
    _, study, plan, read, _ = load_study(folder, receipt_sha256, study_id, study_sha256)
    require(isinstance(package_id, str) and re.fullmatch("[0-9a-f]{32}", package_id), "Invalid package ID")
    root = Path(folder).parent.parent / "structure-packages" / package_id
    require(root.resolve(strict=True) == root, "Unexpected package location")
    raw = regular(root, "receipt.json", 32768)
    require(digest(raw) == package_sha256, "Stale package receipt")
    receipt = json.loads(raw)
    manifest = regular(root, "manifest.json")
    data = regular(root, "review.zip")
    pins = dict(preview_id=Path(folder).name, receipt_sha256=receipt_sha256, study_id=study_id,
                study_sha256=study_sha256, schema_version=SCHEMA, manufacturing_status="HOLD",
                machine_execution="DISABLED", production_release="NONE", authority="CONCEPT_ONLY")
    meta = json.loads(manifest)
    require(receipt["package_id"] == package_id and receipt["files"]["review.zip"] == digest(data)
            and receipt["files"]["manifest.json"] == digest(manifest)
            and all(receipt[k] == meta[k] == v for k, v in pins.items()), "Mismatched manufacturing package")
    with ZipFile(BytesIO(data)) as bundle:
        def entry(name, limit=8*1024*1024):
            require(bundle.getinfo(name).file_size <= limit, "Oversized package entry")
            return bundle.read(name)

        names = bundle.namelist()
        require(len(names) == len(set(names)) and set(names) == set(meta["files"]) | {"manifest.json"}
                and entry("manifest.json") == manifest, "Unexpected manufacturing archive")

        def load(name):
            content = entry(name)
            require(digest(content) == meta["files"][name], "Changed archive entry " + name)
            return json.loads(content)

        require(entry("report.json") == read("report.json") and entry("plan.json") == read("plan.json"),
                "Package does not match process study")
        stock, layout = load("stock.json"), load("nesting.json")
        blockers = holds(load("verification.json"))
        require(blockers == meta["holds"], "Inconsistent package holds")
    inputs = nesting_inputs(study, plan, stock)
    checked = execute_standard(nesting.VERIFY, dict(inputs, sheets=layout["sheets"]))["result"]
    require(checked["ok"] and all(checked[k] == layout[k] for k in ("report", "cut_sequence")),
            "Stock and cut sequence do not replay")
    return assess(study, inputs["stock_options"], checked, blockers, package_sha256, profile, trial)
