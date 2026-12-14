"""Pinned STEP bytes or a verified component receipt, then deterministic contact replay."""
import base64
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory

from i2p_domain import contact as domain
from i2p_domain.design import fingerprint
from i2p_domain.discovery import _fields
from i2p_domain.material_plan import known_text
from i2p_math.contracts import exact, require
from .cadquery_adapter import candidates, parse_report, run_process, write_json

BASE = ("source", "grid")
OPTIONS = ("step_base64", "step_sha256", "checkpoint")
SOLVE = (*BASE, "mesh_sha256", "scenario")
WORKER = Path(__file__).with_name("contact_engine.py")
READER = WORKER.with_name("step_validation_engine.py")


def extract(request, configuration, verified_step):
    known_text(request["source"])
    if verified_step is None:
        require(set(request).intersection(OPTIONS) == {"step_base64", "step_sha256"}, "Supply STEP bytes and SHA256")
        encoded = request["step_base64"]
    else:
        require(set(request).intersection(OPTIONS) == {"checkpoint"} and request["checkpoint"] == verified_step["checkpoint"],
                "Choose a single verified component")
        encoded = verified_step["step_base64"]
    require(isinstance(encoded, str) and len(encoded) <= 1400000, "STEP payload too large")
    raw = base64.b64decode(encoded, validate=True)
    digest = hashlib.sha256(raw).hexdigest()
    require(0 < len(raw) <= 1048576 and digest == (verified_step or request)["step_sha256"], "STEP digest mismatch")
    grid = domain.validate_grid(request["grid"])
    workers = {p.name: p.read_bytes() for p in (WORKER, READER)}
    choices = candidates(configuration)
    require(choices, "Set I2P_CAD_PYTHON to a supported interpreter")
    with TemporaryDirectory(prefix="i2p-contact-") as temp:
        root = Path(temp).resolve()
        for name, content in workers.items():
            (root/name).write_bytes(content)
        (root/"assembly.step").write_bytes(raw)
        write_json(root/"input.json", dict(step_sha256=digest, grid=grid))
        out, _ = run_process(choices[0], root/WORKER.name, [], 100, cwd=root, isolated=True)
        data = parse_report(out)
        require(data.get("ok") is True, str(data.get("error", "STEP mesh failure"))[:400])
        require(data["step_sha256"] == digest and (root/"assembly.step").read_bytes() == raw and
                all((root/n).read_bytes() == v for n, v in workers.items()), "Changed CAD inputs")
    data["reader_sha256"] = fingerprint({k: hashlib.sha256(v).hexdigest() for k, v in workers.items()})
    return domain.build(data, request)


def mesh(request, configuration, verified_step=None):
    _fields(request, BASE, OPTIONS, "contact mesh")
    return extract(request, configuration, verified_step)


def solve(request, configuration, verified_step=None):
    _fields(request, SOLVE, OPTIONS, "contact solve")
    args = {k: v for k, v in request.items() if k in BASE+OPTIONS}
    model = mesh(args, configuration, verified_step)
    require(model["mesh_sha256"] == request["mesh_sha256"], "Changed STEP mesh or source")
    return domain.evaluate(model, request["scenario"])


def refine(request, configuration, verified_step=None):
    _fields(request, (*SOLVE, "solution_sha256", "refinement"), OPTIONS, "contact refinement")
    args = {k: v for k, v in request.items() if k in SOLVE+OPTIONS}
    baseline = solve(args, configuration, verified_step)
    require(baseline["solution_sha256"] == request["solution_sha256"], "Changed contact solution")
    spec = exact(request["refinement"], ("source", "planes_mm", "max_change"))
    grid = domain.refined_grid(baseline, request["grid"], spec)
    args = {k: v for k, v in request.items() if k in BASE+OPTIONS}
    finer = mesh(dict(args, grid=grid), configuration, verified_step)
    require(finer["geometry"]["step_sha256"] == baseline["step_sha256"], "STEP changed during refinement")
    require(finer["topology"]["interfaces"].keys() == baseline["topology"]["interfaces"].keys(),
            "Interface inventory changed. Review refined mesh independently")
    return domain.compare(baseline, domain.evaluate(finer, request["scenario"]), spec, grid)
