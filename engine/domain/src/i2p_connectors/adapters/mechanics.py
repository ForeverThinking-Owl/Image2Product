"""Reconstruct the exact design, analysis basis and baseline before support search."""
from i2p_domain import mechanics
from i2p_domain.design import fingerprint
from i2p_domain.discovery import _fields
from i2p_math.contracts import require
from . import assembly

BASE = (*assembly.BASE, *assembly.DESIGN, "design_sha256")
CHECK = (*BASE, "mechanics_sha256", "scenario")


def model(request, source, verified=None):
    _fields(request, BASE, assembly.OPTIONS, "mechanics model")
    inputs = {k: v for k, v in request.items() if k != "design_sha256"}
    geometry = {}
    design = assembly.design(inputs, source, verified, geometry=geometry)
    require(design["design_sha256"] == request["design_sha256"], "Changed G19 design")
    result = mechanics.build(design, geometry.get("records", {}))
    result["mechanics_sha256"] = fingerprint(result)
    return result


def replay(request, source, verified):
    inputs = {k: v for k, v in request.items() if k in (*BASE, *assembly.OPTIONS)}
    basis = model(inputs, source, verified)
    require(basis["mechanics_sha256"] == request["mechanics_sha256"], "Changed mechanics model")
    return basis, mechanics.evaluate(basis, request["scenario"])


def check(request, source, verified=None):
    _fields(request, CHECK, assembly.OPTIONS, "mechanics check")
    return replay(request, source, verified)[1]


def feedback(request, source, verified=None):
    _fields(request, (*CHECK, "check_sha256", "search"), assembly.OPTIONS, "mechanics feedback")
    basis, report = replay(request, source, verified)
    require(request["check_sha256"] == report["check_sha256"], "Changed load cases, limits or results")
    return mechanics.search(basis, request["scenario"], report, request["search"])
