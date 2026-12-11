"""Bounded projected circle fits and section-center cylinder candidates."""
import math
from fractions import Fraction
from .contracts import exact, require
from .surface import cloud, covariance, eigen, dot, cross, unit, limits, sampled_direction_zone

CIRCLE = 'engineering.sampled_circle_fit'
CYLINDER = 'engineering.section_cylinder_fit'
MAX_SECTIONS = 16
MAX_RING_POINTS = 128


def sub(a, b):
    return [x-y for x,y in zip(a,b)]


def basis(normal):
    k = min(range(3), key=lambda i: abs(normal[i]))
    axis = [float(i == k) for i in range(3)]
    u = unit(cross(normal, axis))
    return u, unit(cross(normal, u))


def solve2(a, b, c, x, y):
    determinant = a*c-b*b
    if a <= 0 or c <= 0 or determinant <= 1e-12*(a+c)**2:
        return None
    return [(c*x-b*y)/determinant, (a*y-b*x)/determinant]


def radial_fit(points):
    # Scale the centered projection before the algebraic seed and local radial refinement.
    scale = max(abs(x) for p in points for x in p)
    if scale <= 1e-9:
        return None
    xy = [[x/scale, y/scale] for x,y in points]
    n = len(xy)
    mean = [math.fsum(p[i] for p in xy)/n for i in range(2)]
    centered = [sub(p, mean) for p in xy]
    q = [dot(p,p) for p in centered]
    seed = solve2(math.fsum(x*x for x,y in centered), math.fsum(x*y for x,y in centered),
                  math.fsum(y*y for x,y in centered), math.fsum(p[0]*r/2 for p,r in zip(centered,q)),
                  math.fsum(p[1]*r/2 for p,r in zip(centered,q)))
    if seed is None:
        return None
    center = [x+y for x,y in zip(seed,mean)]

    def evaluate(c):
        delta = [sub(c,p) for p in xy]
        radii = [math.hypot(*d) for d in delta]
        if min(radii) <= 1e-12:
            return None
        radius = math.fsum(radii)/n
        residual = [r-radius for r in radii]
        jac = [[x/r for x in d] for d,r in zip(delta,radii)]
        avg = [math.fsum(j[i] for j in jac)/n for i in range(2)]
        return math.fsum(r*r for r in residual), residual, [sub(j,avg) for j in jac]

    for _ in range(32):
        state = evaluate(center)
        if state is None:
            return None
        cost, residual, jac = state
        step = solve2(math.fsum(x*x for x,y in jac), math.fsum(x*y for x,y in jac),
                      math.fsum(y*y for x,y in jac), -math.fsum(j[0]*r for j,r in zip(jac,residual)),
                      -math.fsum(j[1]*r for j,r in zip(jac,residual)))
        if step is None:
            return None
        if math.hypot(*step) <= 1e-9:
            return [x*scale for x in center]
        for i in range(16):
            candidate = [x+y/(2**i) for x,y in zip(center,step)]
            next_state = evaluate(candidate)
            if next_state is not None and next_state[0] < cost:
                center = candidate
                break
        else:
            # Do not claim a converged fit when the bounded local solver stalls.
            return None
    return None


def angular_gap(points, origin, direction):
    u,v = basis(direction)
    xy = [(dot(sub([float(x) for x in p],origin),u),dot(sub([float(x) for x in p],origin),v)) for p in points]
    if any(math.hypot(x,y) <= 1e-9 for x,y in xy):
        return 360.0
    angles = sorted(math.atan2(y,x) for x,y in xy)
    gaps = [b-a for a,b in zip(angles,angles[1:])] + [angles[0]+2*math.pi-angles[-1]]
    return math.degrees(max(gaps))


def radial_squares(points, origin, direction):
    # Exact for the actual supplied decimal samples and serialized binary candidate line.
    o,d = [Fraction(x) for x in origin], [Fraction(x) for x in direction]
    den = sum(x*x for x in d)
    require(den > 0, 'zero fitted axis')
    out = []
    for p in points:
        v = sub(p,o)
        out.append(sum(x*x for x in v)-sum(x*y for x,y in zip(v,d))**2/den)
    require(min(out) >= 0, 'negative exact radial square')
    return out


def within_width(lo, hi, bound):
    """sqrt(hi)-sqrt(lo) <= bound, without rounding either root."""
    if bound < 0:
        return False
    residual = hi-lo-bound*bound
    return residual <= 0 or residual*residual <= 4*bound*bound*lo


def radial_report(points, origin, direction, tolerance, error):
    squares = radial_squares(points,origin,direction)
    lo,hi = min(squares),max(squares)
    radius = math.fsum(math.sqrt(float(q)) for q in squares)/len(squares)
    low,high = math.sqrt(float(lo)),math.sqrt(float(hi))
    width = float(hi-lo)/(high+low) if high+low else 0.0
    fixed = ('PASS' if within_width(lo,hi,tolerance-2*error) else
             'FAIL' if not within_width(lo,hi,tolerance+2*error) else 'INDETERMINATE')
    return {'radius_mm':radius,'diameter_mm':2*radius,'min_radial_distance_mm':low,'max_radial_distance_mm':high,
            'candidate_radial_width_mm':width,'radial_rms_mm':math.sqrt(math.fsum((math.sqrt(float(q))-radius)**2 for q in squares)/len(squares)),
            'fixed_reference_status':fixed,'sampled_minimum_zone_status':'PASS' if fixed=='PASS' else 'INDETERMINATE'}


def circle(points, plane_limit, radial_limit, error_text):
    pts=cloud(points)
    require(len(pts)<=MAX_RING_POINTS,'ring point limit exceeded')
    limits(plane_limit,error_text);t,e=limits(radial_limit,error_text)
    centroid,cov=covariance(pts);fit=eigen(cov)
    common={'point_count':len(pts),'method':'PROJECTED_CIRCLE_LOCAL_RADIAL_LS','production_release':'NONE'}
    def incomplete(reason):
        return {**common,'fit_status':'INCOMPLETE','reason':reason,'roundness_status':'INCOMPLETE'}
    if fit is None:return incomplete('DEGENERATE_RING_PLANE')
    n,_=fit;u,v=basis(n)
    xy=[(dot([float(x-y) for x,y in zip(p,centroid)],u),dot([float(x-y) for x,y in zip(p,centroid)],v)) for p in pts]
    c=radial_fit(xy)
    if c is None:return incomplete('CIRCLE_LOCAL_FIT_ILL_CONDITIONED_OR_NOT_CONVERGED')
    center=[math.fsum((float(x),c[0]*a,c[1]*b)) for x,a,b in zip(centroid,u,v)]
    radial=radial_report(pts,center,n,t,e)
    gap=angular_gap(pts,center,n)
    if not .001<=radial['radius_mm']<=100000 or gap>120:return incomplete('RING_RADIUS_OR_ANGULAR_COVERAGE_OUTSIDE_FIT_DOMAIN')
    plane=sampled_direction_zone({'points_mm':points,'normal':n,'limit_mm':plane_limit,'error_bound_mm':error_text})
    return {**common,'fit_status':'FITTED','center_mm':center,'normal':n,'max_angular_gap_deg':gap,
            'plane_zone':plane,'radial':radial,
            'roundness_status':radial['sampled_minimum_zone_status'] if plane['status']=='PASS' else 'INCOMPLETE'}


def sampled_circle_fit(inputs):
    exact(inputs,('points_mm','section_plane_limit_mm','roundness_limit_mm','point_error_bound_mm'))
    return circle(inputs['points_mm'],inputs['section_plane_limit_mm'],inputs['roundness_limit_mm'],inputs['point_error_bound_mm'])


def section_cylinder_fit(inputs):
    exact(inputs,('sections','section_plane_limit_mm','roundness_limit_mm','cylindricity_limit_mm','point_error_bound_mm'))
    sections=inputs['sections'];require(isinstance(sections,list) and 3<=len(sections)<=MAX_SECTIONS,'cylinder requires 3..16 labelled ring sections')
    t,e=limits(inputs['cylindricity_limit_mm'],inputs['point_error_bound_mm'])
    rings=[cloud(r) for r in sections];pts=[p for ring in rings for p in ring]
    require(len(set(pts))==len(pts),'duplicate point across ring sections')
    # Sorting the exact point tuples makes results invariant to ring and sample input order.
    order=sorted(range(len(rings)),key=lambda i:rings[i]);rings=[rings[i] for i in order]
    fits=[circle(sections[i],inputs['section_plane_limit_mm'],inputs['roundness_limit_mm'],inputs['point_error_bound_mm']) for i in order]
    common={'method':'SECTION_CENTERS_ORTHOGONAL_LINE_AND_MEAN_RADIUS','production_release':'NONE','point_count':len(pts),
            'sections':[{'input_index':i,**r} for i,r in zip(order,fits)]}
    def incomplete(reason):return {**common,'fit_status':'INCOMPLETE','reason':reason,'cylindricity_status':'INCOMPLETE'}
    if any(r['fit_status']!='FITTED' or r['plane_zone']['status']!='PASS' for r in fits):return incomplete('RING_FIT_OR_SECTION_PLANE_NOT_ESTABLISHED')
    centers=[tuple(Fraction(x) for x in r['center_mm']) for r in fits]
    origin,cov=covariance(centers);trace=sum(cov[i][i] for i in range(3))
    # Smallest eigenvector of trace(C) I-C is the largest eigenvector of C.
    fit=eigen([[(trace if i==j else 0)-cov[i][j] for j in range(3)] for i in range(3)])
    if fit is None:return incomplete('DEGENERATE_SECTION_CENTER_LINE')
    d,_=fit;origin=[float(x) for x in origin]
    stations=sorted(dot(sub(r['center_mm'],origin),d) for r in fits)
    if min(b-a for a,b in zip(stations,stations[1:]))<=1e-6:return incomplete('COINCIDENT_OR_UNRESOLVED_RING_STATIONS')
    if any(abs(dot(r['normal'],d))<math.cos(math.radians(15)) for r in fits):return incomplete('RING_PLANES_NOT_NEAR_TRANSVERSE_TO_CANDIDATE_AXIS')
    if any(angular_gap(ring,origin,d)>120 for ring in rings):return incomplete('INSUFFICIENT_COMMON_AXIS_ANGULAR_COVERAGE')
    radial=radial_report(pts,origin,d,t,e)
    if not .001<=radial['radius_mm']<=100000:return incomplete('CYLINDER_RADIUS_OUTSIDE_FIT_DOMAIN')
    return {**common,'fit_status':'FITTED','axis_point_mm':origin,'axis_direction':d,'section_center_span_mm':stations[-1]-stations[0],
            'radial':radial,'cylindricity_status':radial['sampled_minimum_zone_status']}
