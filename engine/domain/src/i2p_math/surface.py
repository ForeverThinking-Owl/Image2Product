"""Bounded unweighted plane fits and exact sampled-width decisions."""
import math
from fractions import Fraction
from .contracts import exact, require
from .tolerance import mm

FIT = 'engineering.sampled_plane_fit'
ZONE = 'engineering.sampled_direction_zone'
MAX_POINTS = 256


def point(value):
    require(isinstance(value, list) and len(value) == 3, 'three decimal mm coordinates required')
    return tuple(Fraction(mm(x)) for x in value)


def cloud(values):
    require(isinstance(values, list) and 6 <= len(values) <= MAX_POINTS, 'plane requires 6..256 points')
    pts = sorted(point(v) for v in values)
    require(len(set(pts)) == len(pts), 'duplicate surface samples')
    return pts


def limits(limit, error):
    t, e = Fraction(mm(limit)), Fraction(mm(error))
    require(0 < t <= 100000 and 0 <= e <= 200000, 'invalid sampled zone limit or error bound')
    return t, e


def dot(a,b):
    return math.fsum(x*y for x,y in zip(a,b))


def cross(a,b):
    return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]


def unit(a):
    length=math.hypot(*a) if len(a)==2 else math.sqrt(dot(a,a))
    require(math.isfinite(length) and length>1e-15, 'degenerate direction')
    return [x/length for x in a]


def covariance(pts):
    count=len(pts)
    center=[sum(p[i] for p in pts)/count for i in range(3)]
    matrix=[[sum(p[i]*p[j] for p in pts)/count-center[i]*center[j] for j in range(3)] for i in range(3)]
    return center,matrix


def eigen(cov):
    # Deterministic largest-pivot Jacobi rotations on a scaled symmetric 3x3 matrix.
    scale=max(abs(x) for row in cov for x in row)
    if not scale:return None
    original=[[float(x/scale) for x in row] for row in cov]
    a=[r[:] for r in original];v=[[float(i==j) for j in range(3)] for i in range(3)]
    for _ in range(48):
        p,q=max(((0,1),(0,2),(1,2)),key=lambda k:abs(a[k[0]][k[1]]))
        if abs(a[p][q])<=1e-15:break
        theta=0.5*math.atan2(2*a[p][q],a[q][q]-a[p][p]);c,s=math.cos(theta),math.sin(theta)
        pp,qq,pq=a[p][p],a[q][q],a[p][q]
        a[p][p]=c*c*pp-2*s*c*pq+s*s*qq
        a[q][q]=s*s*pp+2*s*c*pq+c*c*qq
        a[p][q]=a[q][p]=0.0
        for k in range(3):
            if k not in (p,q):
                x,y=a[k][p],a[k][q];a[k][p]=a[p][k]=c*x-s*y;a[k][q]=a[q][k]=s*x+c*y
            x,y=v[k][p],v[k][q];v[k][p]=c*x-s*y;v[k][q]=s*x+c*y
    require(max(abs(a[i][j]) for i,j in ((0,1),(0,2),(1,2)))<=1e-13,'plane eigensolver did not converge')
    order=sorted(range(3),key=lambda i:a[i][i]);values=[a[i][i] for i in order]
    require(values[0]>=-1e-12 and values[2]>0,'invalid covariance spectrum')
    if values[1]<=1e-10*values[2] or values[1]-values[0]<=1e-8*values[2]:return None
    normal=unit([v[i][order[0]] for i in range(3)])
    if normal[max(range(3),key=lambda i:abs(normal[i]))]<0:normal=[-x for x in normal]
    require(max(abs(dot(row,normal)-values[0]*normal[i]) for i,row in enumerate(original))<=1e-10,'plane eigenvector residual too large')
    return normal,[max(0,x)*float(scale) for x in values]


def width_squared(pts,normal):
    require(isinstance(normal,list) and len(normal)==3 and all(type(v) in (float,int) and math.isfinite(v) and abs(v)<=1 for v in normal),'bounded normal required')
    # Treat the supplied binary direction exactly; normalization is included in the quotient.
    n=[Fraction(x) for x in normal];norm2=sum(x*x for x in n)
    require(norm2>0,'zero reference direction')
    projected=[sum(x*y for x,y in zip(p,n)) for p in pts]
    return (max(projected)-min(projected))**2/norm2


def positive_definite_shift(cov,shift):
    a,b,c=cov[0];_,d,e=cov[1];_,_,f=cov[2]
    a-=shift;d-=shift;f-=shift
    return a>0 and a*d-b*b>0 and a*d*f+2*b*c*e-a*e*e-d*c*c-f*b*b>0


def sampled_plane_fit(inputs):
    exact(inputs,('points_mm','flatness_limit_mm','point_error_bound_mm'))
    pts=cloud(inputs['points_mm']);t,e=limits(inputs['flatness_limit_mm'],inputs['point_error_bound_mm'])
    center,cov=covariance(pts);fit=eigen(cov)
    common={'point_count':len(pts),'method':'UNWEIGHTED_ORTHOGONAL_LS_AND_SAMPLED_MIN_WIDTH_BOUNDS','production_release':'NONE'}
    if fit is None:return {**common,'fit_status':'DEGENERATE','flatness_status':'INCOMPLETE'}
    normal,values=fit;width2=width_squared(pts,normal)
    # Exact upper certificate: one concrete unit direction bounds every sampled point.
    # Exact lower certificate: Popoviciu's inequality implies width >= 2 sqrt(lambda_min).
    if t>=2*e and width2<=(t-2*e)**2:status='PASS'
    elif positive_definite_shift(cov,((t+2*e)/2)**2):status='FAIL'
    else:status='INDETERMINATE'
    return {**common,'fit_status':'FITTED','flatness_status':status,'centroid_mm':[float(x) for x in center],
            'normal':normal,'covariance_eigenvalues_mm2':values,'rms_mm':math.sqrt(values[0]),
            'least_squares_sample_width_mm':math.sqrt(float(width2)),
            'minimum_sample_width_lower_estimate_mm':2*math.sqrt(values[0]),
            'point_error_bound_mm':inputs['point_error_bound_mm'],'flatness_limit_mm':inputs['flatness_limit_mm']}


def sampled_direction_zone(inputs):
    exact(inputs,('points_mm','normal','limit_mm','error_bound_mm'))
    pts=cloud(inputs['points_mm']);t,e=limits(inputs['limit_mm'],inputs['error_bound_mm']);w2=width_squared(pts,inputs['normal'])
    status='PASS' if t>=2*e and w2<=(t-2*e)**2 else 'FAIL' if w2>(t+2*e)**2 else 'INDETERMINATE'
    return {'status':status,'sample_width_mm':math.sqrt(float(w2)),'limit_mm':inputs['limit_mm'],
            'error_bound_mm':inputs['error_bound_mm'],'method':'FIXED_DIRECTION_SAMPLED_WIDTH','production_release':'NONE'}
