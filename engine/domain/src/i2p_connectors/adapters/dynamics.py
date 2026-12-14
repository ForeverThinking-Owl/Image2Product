"""Rebuild the original G22 mesh and pin each subsequent dynamics study."""
from i2p_domain import dynamics as domain
from i2p_domain.discovery import _fields
from i2p_math.contracts import require
from . import contact

MODES = (*contact.SOLVE, "solution_sha256", "mode_count")
RESPONSE = (*MODES, "modes_sha256", "excitation")
COMPARE = (*RESPONSE, "response_sha256", "alternatives")


def replay(request, configuration, verified_step, keys):
    _fields(request, keys, contact.OPTIONS, "dynamics")
    args = {k: v for k, v in request.items() if k in contact.BASE+contact.OPTIONS}
    model = contact.mesh(args, configuration, verified_step)
    require(model["mesh_sha256"] == request["mesh_sha256"], "Changed STEP mesh or source")
    return domain.study(model, request)


def modes(request, configuration, verified_step=None):
    return replay(request, configuration, verified_step, MODES)


def response(request, configuration, verified_step=None):
    return replay(request, configuration, verified_step, RESPONSE)


def compare(request, configuration, verified_step=None):
    return replay(request, configuration, verified_step, COMPARE)
