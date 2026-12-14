"""Rebuild the G18 study before any contact, design or motion decision."""
from i2p_domain import assembly_model, connection_design, assembly_guide
from i2p_domain.design import fingerprint
from i2p_domain.discovery import _fields
from i2p_math.contracts import require
from .process import plan

BASE = ("study", "route_sha256", "anchor_part_id")
OPTIONS = ("placements", "interfaces")
DESIGN = ("model_sha256", "decisions")


def model(request, source, verified=None, *, geometry=None):
    _fields(request, BASE, OPTIONS, "assembly model")
    if geometry is None:
        geometry = {}
    route = plan(request["study"], source, verified, geometry=geometry)
    require(route["route_sha256"] == request["route_sha256"], "Changed process route. Repeat G18 planning")
    result = assembly_model.build(request, route, geometry)
    result["model_sha256"] = fingerprint(dict(request=request, result=result))
    return result


def design(request, source, verified=None, *, geometry=None):
    _fields(request, (*BASE, *DESIGN), OPTIONS, "connection design")
    args = {k: v for k, v in request.items() if k not in DESIGN}
    graph = model(args, source, verified, geometry=geometry)
    require(graph["model_sha256"] == request["model_sha256"], "Changed contact model. Review interfaces again")
    result = connection_design.resolve(graph, request["decisions"])
    result["design_sha256"] = fingerprint(dict(request=request, result=result))
    return result


def check(request, source, verified=None):
    _fields(request, (*BASE, *DESIGN, "design_sha256", "scenario"), OPTIONS, "assembly check")
    args = {k: v for k, v in request.items() if k not in ("design_sha256", "scenario")}
    result = design(args, source, verified)
    require(result["design_sha256"] == request["design_sha256"], "Changed connections. Review the new design")
    return assembly_guide.evaluate(result, request["scenario"])
