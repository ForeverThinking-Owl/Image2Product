"""Run fixed solid workers in a private job directory. No daemon or network transport."""
import math
from pathlib import Path
from subprocess import TimeoutExpired
import sys
from tempfile import TemporaryDirectory

from cad import validation
from cad_tools import candidates, parse_report, regular, run_process
from calculations import CalculationError, digest, require as verify
from library import decode, encode, read, sha

ROOT = Path(__file__).resolve().parent
PANEL = "i2p-panel-solids/3"
PROFILE = "i2p-profile-solids/3"
EVIDENCE = "i2p-solid-evidence/1"
PRODUCTS = ("assembly.step", "model.glb", "exploded.svg")
PROFILE_FILES = ("assembly.step", "model.glb", "checks.json", "views.json", "details.json")
WORKERS = {"component": "component_engine.py", "structure": "structure_engine.py",
           "fitting": "fitting_engine.py", "profile": "profile_worker.py"}


def require(condition, code="CAD_INVALID_OUTPUT", **context):
    verify(condition, code, **context)


def worker_ids(roles):
    pins = decode(read(ROOT / "desktop.lock.json"))["resources"]
    result = {}
    for role in roles:
        name = "cad/" + WORKERS[role]
        pin = pins[name]
        require(sha(read(ROOT / name)) == pin, "CAD_WORKER_CHANGED", worker=role)
        result[role] = pin
    return result


def execute(configuration, role, folder, probe=False):
    choices = candidates(configuration or {"pythonPath": sys.executable})
    require(choices, "CAD_INTERPRETER_REQUIRED")
    script = ROOT / "cad" / WORKERS[role]
    output, _ = run_process(choices[0], script, ["--probe"] if probe else [],
                            30 if probe else 300, cwd=folder, isolated=True)
    return parse_report(output)


def probe(configuration):
    try:
        worker_ids(WORKERS)
        with TemporaryDirectory() as tmp:
            info = execute(configuration, "component", tmp, probe=True)
        require(info.get("available") is True and isinstance(info["version"], str))
        return dict(available=True, scope="panel and profile solids", version=info["version"],
                    solid_mode="local", drawings=info["drawings"])
    except (CalculationError, OSError, TimeoutExpired, TypeError, AttributeError,
            ValueError, IndexError, KeyError) as exc:
        return dict(available=False, solid_mode="local", reason=str(exc)[:240],
                    instruction="Check the plugin and I2P_CAD_PYTHON with CadQuery installed.")


def generate(protocol, inputs, configuration=None):
    """Validate the exact input, capture checked STEP measurements and bind all worker files."""
    require(protocol in (PANEL, PROFILE), "CAD_PROTOCOL")
    profile = protocol == PROFILE
    entry = "profile" if profile else "component"
    roles = (entry, "structure") if profile else (entry, "structure", "fitting")
    names = PROFILE_FILES if profile else PRODUCTS
    try:
        raw = encode(inputs)
        require(len(raw) <= 262144, "CAD_INPUT_LIMIT")
        model = (validation.validate_profiles if profile else validation.validate)(decode(raw))
        workers = worker_ids(roles)
        with TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root / "geometry.json").write_bytes(encode(model))
            report = execute(configuration, entry, root)
            require(report.get("ok") is True)
            measured = report.pop("step_measurements")
            expected = set(model["parts"]) if profile else {m["id"] for m in model["members"]}
            require(isinstance(measured, dict) and set(measured)==expected, "CAD_INVENTORY_MISMATCH")
            assets = {key: regular(root, key, 16*1024*1024) for key in names}
            require(all(assets.values()), "CAD_EMPTY_ARTIFACT")
            step = assets["assembly.step"]
            require(step.startswith(b"ISO-10303-21;") and step.rstrip().endswith(b"END-ISO-10303-21;"))
            if profile:
                report = decode(assets["checks.json"])
            require(report.get("ok") is True and isinstance(report.get("cadquery_version"), str))
            require(worker_ids(roles) == workers, "CAD_WORKER_CHANGED")
            evidence = dict(protocol=protocol, mode="local", evidence=EVIDENCE, unit="mm",
                            cadquery_version=report["cadquery_version"], workers=workers,
                            input_sha256=sha(raw), measurements=measured,
                            files={name:sha(data) for name,data in assets.items()})
            if profile:
                # Review and delivery rebuild the same revision. STEP embeds an export
                # timestamp and may reorder style IDs. Compare re-imported solids here.
                # The delivery manifest binds the exact STEP bytes of that export.
                del evidence["files"]["assembly.step"]
            return report, assets, evidence
    except TimeoutExpired as exc:
        raise CalculationError("CAD_TIMEOUT") from exc
    except (OSError, ValueError, TypeError, AttributeError, KeyError, IndexError,
            ArithmeticError, RecursionError) as exc:
        raise CalculationError("CAD_FAILED", detail=str(exc)[:240]) from exc


def evidence_for(report):
    """Published HTTP results keep their original hashes when opened for review."""
    require(("solid_evidence" in report) != ("solid_service" in report), "CAD_EVIDENCE_MISMATCH")
    if "solid_service" in report:
        return report["solid_service"]
    record = report["solid_evidence"]
    require(record["mode"]=="local" and record["unit"]=="mm" and record["evidence"]==EVIDENCE
            and record["cadquery_version"]==report["cadquery_version"], "CAD_EVIDENCE_MISMATCH")
    return record


def same_bounds(actual, expected):
    return (isinstance(actual,list) and len(actual)==len(expected)==6 and
            all(type(a) in (float,int) and type(b) in (float,int) and abs(a-b)<=1e-5
                for a,b in zip(actual,expected)))


def check_step(report, measured, members):
    """Compare the reimported STEP geometry to independently bound GLB and CAD records."""
    rows = report["members"]
    require(len(members)==len(rows)==len(measured)==report["step_solids"], "CAD_INVENTORY_MISMATCH")
    for part,row in zip(members,rows):
        key = part["id"]
        item = measured[key]
        lo = [part["origin_mm"][a] for a in "xyz"]
        hi = [lo[i]+part["size_mm"][a] for i,a in enumerate("xyz")]
        require(isinstance(item,dict) and row["id"]==key and same_bounds(item.get("bounds_mm"),lo+hi)
                and type(item.get("volume_mm3")) in (int,float) and item["volume_mm3"]>0
                and math.isclose(item["volume_mm3"],row["volume_mm3"],rel_tol=1e-7,abs_tol=1e-6),
                "CAD_STEP_MISMATCH",part=key)
