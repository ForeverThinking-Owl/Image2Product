"""Re-read the STEP for each selected grid and verify predecessor digests."""
from i2p_domain import verification as domain
from i2p_domain.discovery import _fields
from i2p_math.contracts import require
from . import contact

PLAN = (*contact.SOLVE, "solution_sha256", "criteria")
REFINE = (*PLAN, "plan_sha256")
ASSESS = (*REFINE, "refinement_sha256", "cases")
OPTIONS = (*contact.OPTIONS, "mode_count", "modes_sha256", "excitation", "response_sha256")


def replay(request, configuration, verified_step, keys):
    _fields(request, keys, OPTIONS, "verification")
    criteria = domain.validate(request)
    args = {k: v for k, v in request.items() if k in contact.BASE+contact.OPTIONS}

    def rebuild(grid):
        return contact.mesh(dict(args, grid=grid), configuration, verified_step)

    model = rebuild(request["grid"])
    require(model["mesh_sha256"] == request["mesh_sha256"], "Changed original mesh")
    state = domain.solve(model, request["scenario"], request.get("mode_count"), request.get("excitation"), request)
    proposal = domain.plan(state, criteria)
    if keys == PLAN:
        return proposal
    require(request["plan_sha256"] == proposal["plan_sha256"], "Changed verification plan")
    result, final = domain.refine(state, proposal, request, rebuild)
    if keys == REFINE:
        return result
    require(request["refinement_sha256"] == result["refinement_sha256"], "Changed refinement evidence")
    return domain.assess(request, result, final)


def plan(request, configuration, verified_step=None):
    return replay(request, configuration, verified_step, PLAN)


def refine(request, configuration, verified_step=None):
    return replay(request, configuration, verified_step, REFINE)


def assess(request, configuration, verified_step=None):
    return replay(request, configuration, verified_step, ASSESS)
