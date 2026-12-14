"""G21 input replay. Never accept a caller's mesh, ledger or solution as verified."""
from i2p_domain import simulation
from i2p_domain.discovery import _fields
from i2p_math.contracts import require
from . import mechanics

MODEL = (*mechanics.CHECK, "check_sha256", "analysis")
SOLVE = (*MODEL, "simulation_sha256")
OPTIONS = mechanics.assembly.OPTIONS


def model(request, source, verified=None):
    _fields(request, MODEL, OPTIONS, "simulation model")
    inputs = {k: v for k, v in request.items() if k not in ("check_sha256", "analysis")}
    basis, report = mechanics.replay(inputs, source, verified)
    require(report["check_sha256"] == request["check_sha256"], "Changed G20 case or design")
    return simulation.build(basis, report, request["scenario"], request["analysis"], verified)


def solve(request, source, verified=None):
    _fields(request, SOLVE, OPTIONS, "simulation solve")
    basis = model({k: v for k, v in request.items() if k != "simulation_sha256"}, source, verified)
    require(basis["simulation_sha256"] == request["simulation_sha256"], "Changed simulation basis")
    return simulation.evaluate(basis)


def optimize(request, source, verified=None):
    _fields(request, (*SOLVE, "solution_sha256", "alternatives"), OPTIONS, "simulation optimization")
    inputs = {k: v for k, v in request.items() if k not in ("solution_sha256", "alternatives")}
    report = solve(inputs, source, verified)
    require(report["solution_sha256"] == request["solution_sha256"], "Changed simulation solution")
    return simulation.optimize(report, request["alternatives"])
