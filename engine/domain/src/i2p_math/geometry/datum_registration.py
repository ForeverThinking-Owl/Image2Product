"""Guard a computed instrument-to-local datum using independent paired observations."""
from fractions import Fraction as F
from math import isfinite, isqrt
from ..contracts import exact, require
from ..surface import point
from ..tolerance import mm

ALGORITHM = 'geometry.datum_registration_check'
SCALE = 10**12


def dot(a, b):
    return sum(x*y for x, y in zip(a, b))


def sub(a, b):
    return tuple(x-y for x, y in zip(a, b))


def determinant(a, b, c):
    return a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0])


def spanning(points):
    base = points[0]
    vectors = [sub(p, base) for p in points[1:]]
    return any(determinant(a, b, c) for i, a in enumerate(vectors) for j, b in enumerate(vectors[i+1:], i+1) for c in vectors[j+1:])


def number(value):
    require(type(value) in (int, float) and abs(value) <= 10**9 and isfinite(value), 'invalid fitted frame coordinate')
    return F(value)


def vec(value):
    require(isinstance(value, list) and len(value) == 3, 'invalid fitted frame vector')
    return tuple(number(x) for x in value)


def bound(value):
    x = F(mm(value))
    require(0 <= x <= 100000, 'invalid datum error or limit')
    return x


def ceil_ticks(x):
    v = x*SCALE
    return -(-v.numerator//v.denominator)


def wire(ticks):
    a, b = divmod(ticks, SCALE)
    return str(a) + (('.'+str(b).zfill(12).rstrip('0')) if b else '')


def check(inputs):
    exact(inputs, ('origin_instrument_mm','basis_instrument','pairs','datum_projection_error_bound_mm','max_discrepancy_mm','full_domain_error_bound_mm'))
    origin = vec(inputs['origin_instrument_mm'])
    basis = inputs['basis_instrument']
    exact(basis, ('u','v','n'))
    r = [vec(basis[k]) for k in ('u','v','n')]
    eps = F(1, 10**10)
    require(all(abs(dot(a,b)-(i==j)) <= eps for i,a in enumerate(r) for j,b in enumerate(r)) and abs(determinant(*r)-1)<=eps,
            'datum basis must be approximately orthonormal and right handed')
    datum = bound(inputs['datum_projection_error_bound_mm'])
    limit = bound(inputs['max_discrepancy_mm'])
    full = bound(inputs['full_domain_error_bound_mm'])
    require(limit > 0, 'positive registration discrepancy limit required')
    pairs = inputs['pairs']
    require(isinstance(pairs,list) and 4 <= len(pairs) <= 16, 'registration requires 4..16 independent paired observations')
    source, target, rows = [], [], []
    for p in pairs:
        exact(p, ('instrument_mm','fixed_datum_mm','instrument_error_mm','fixed_error_mm'))
        a,b = point(p['instrument_mm']),point(p['fixed_datum_mm'])
        source.append(a);target.append(b)
        delta = sub([dot(v,sub(a,origin)) for v in r],b)
        squared = dot(delta,delta)
        # ||R||_2 < 2 by the orthonormality check; 3 times the per-axis datum error bounds its Euclidean norm.
        error = 2*bound(p['instrument_error_mm'])+bound(p['fixed_error_mm'])+3*datum
        lower = isqrt((squared*SCALE*SCALE).numerator//(squared*SCALE*SCALE).denominator)
        upper = lower + (F(lower*lower,SCALE*SCALE) != squared)
        lo = max(0,lower-ceil_ticks(error));hi = upper+ceil_ticks(error)
        status = 'PASS' if squared <= (limit-error)**2 and limit>=error else 'FAIL' if squared > (limit+error)**2 else 'INDETERMINATE'
        covered = full>=error and squared <= (full-error)**2
        rows.append({'lower_mm':wire(lo),'upper_mm':wire(hi),'status':status,'covered_by_declared_full_domain_bound':covered})
    require(len(set(source))==len(source) and len(set(target))==len(target), 'duplicate datum observations')
    if not spanning(source) or not spanning(target):
        status='INCOMPLETE'
    elif any(x['status']=='FAIL' for x in rows):
        status='FAIL'
    elif any(x['status']!='PASS' or not x['covered_by_declared_full_domain_bound'] for x in rows):
        status='INDETERMINATE'
    else:
        status='PASS'
    return {'status':status,'observations':rows,'method':'FIXED_FITTED_FRAME_PAIRED_CHECK','full_domain_bound_authority':'EXTERNALLY_DECLARED_NOT_INFERRED','production_release':'NONE'}
