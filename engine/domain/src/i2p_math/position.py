"""Exact endpoint checks for straight axes in a fixed orthonormal datum frame."""
from decimal import localcontext
from .contracts import exact, require
from .tolerance import mm, decimal_text

ALGORITHM = 'engineering.straight_axis_zone'


def pair(values):
    require(isinstance(values, list) and len(values) == 2, 'two transverse coordinates required')
    return [mm(v) for v in values]


def squared(a, b):
    return sum((x-y)**2 for x,y in zip(a,b))


def guarded(sq, limit, error):
    if limit >= error and sq <= (limit-error)**2:
        return 'PASS'
    if sq > (limit+error)**2:
        return 'FAIL'
    return 'INDETERMINATE'


def straight_axis_zone(inputs):
    exact(inputs, ('nominal_mm','start_mm','end_mm','position_diameter_mm',
                   'orientation_diameter_mm','endpoint_error_bound_mm'))
    with localcontext() as ctx:
        ctx.prec = 100
        nominal, start, end = (pair(inputs[k]) for k in ('nominal_mm','start_mm','end_mm'))
        position, orientation, error = (mm(inputs[k]) for k in ('position_diameter_mm','orientation_diameter_mm','endpoint_error_bound_mm'))
        require(0 < position <= 100000 and 0 < orientation <= 100000 and 0 <= error <= 100000,
                'invalid declared zone or endpoint error bound')
        start_sq, end_sq = squared(start,nominal), squared(end,nominal)
        radial_sq = max(start_sq,end_sq)
        lean_sq = squared(start,end)
        return {'position_diameter_squared_mm2':decimal_text(4*radial_sq),
                'orientation_diameter_squared_mm2':decimal_text(lean_sq),
                'endpoint_radial_squared_mm2':[decimal_text(start_sq),decimal_text(end_sq)],
                'position_status':guarded(radial_sq,position/2,error),
                'orientation_status':guarded(lean_sq,orientation,2*error),
                'method':'FIXED_DATUM_STRAIGHT_SEGMENT_ENDPOINT_BOUNDS',
                'production_release':'NONE'}
