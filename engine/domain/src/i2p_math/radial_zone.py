"""Certified continuous box search for finite-sample radial objectives."""
import heapq
from fractions import Fraction
from math import isqrt
from .contracts import exact, require
from .tolerance import mm

ALGORITHM = 'engineering.bounded_radial_zones'
SCALE = 10**24
MAX_BOXES = 4095
MAX_POINT_BOXES = 1000000
MAX_POINTS = 2048
FIELDS = ('points_mm','axis_sections_mm','bounds_mm','optimality_gap_mm','max_boxes',
          'point_error_bound_mm','form_limit_mm','minimum_inner_diameter_mm','maximum_outer_diameter_mm')
NAMES = ('minimum_zone_width','maximum_sample_inner_diameter','minimum_sample_outer_diameter')


def ticks(value):
    v = Fraction(mm(value))*SCALE
    require(v.denominator == 1, 'coordinate exceeds exact grid precision')
    return v.numerator


def wire(n):
    a,b = divmod(abs(n),SCALE)
    return ('-' if n<0 else '')+str(a)+(('.'+str(b).zfill(24).rstrip('0')) if b else '')


def ceildiv(a,b):
    return -(-a//b)


def sqrt_interval(n,d=1):
    require(n>=0 and d>0,'invalid squared radial distance')
    lo=isqrt(n//d)
    return lo,lo+(lo*lo*d<n)


def norm_upper(values):
    return sqrt_interval(sum(x*x for x in values))[1]


def parse(inputs):
    exact(inputs,FIELDS)
    axial=inputs['axis_sections_mm'];circle=axial is None
    if not circle:
        require(isinstance(axial,list) and len(axial)==2,'two ordered axial section coordinates required')
        axial=tuple(ticks(x) for x in axial)
        require(axial[1]-axial[0]>=SCALE//1000,'axis section span must be at least 0.001 mm')
    bounds=inputs['bounds_mm'];require(isinstance(bounds,list) and len(bounds)==(2 if circle else 4),'wrong search box dimension')
    box=[]
    for interval in bounds:
        require(isinstance(interval,list) and len(interval)==2,'invalid search interval')
        a,b=map(ticks,interval);require(a<=b,'reversed search interval');box.append((a,b))
    raw=inputs['points_mm'];require(isinstance(raw,list) and 6<=len(raw)<=(128 if circle else MAX_POINTS),'invalid radial sample count')
    pts=[]
    for p in raw:
        require(isinstance(p,list) and len(p)==(2 if circle else 3),'wrong point dimension')
        pts.append(tuple(ticks(x) for x in p))
    pts=sorted(pts);require(len(set(pts))==len(pts),'duplicate radial samples')
    budget=inputs['max_boxes'];require(type(budget) is int and 1<=budget<=MAX_BOXES and budget*len(pts)<=MAX_POINT_BOXES,'radial search work limit')
    gap=ticks(inputs['optimality_gap_mm']);error=ticks(inputs['point_error_bound_mm']);limit=ticks(inputs['form_limit_mm'])
    require(0<gap<=100000*SCALE and 0<=error<=100000*SCALE and 0<limit<=100000*SCALE,'invalid radial gap/error/form limit')
    size_limits=[]
    for k in FIELDS[-2:]:
        v=inputs[k];v=None if v is None else ticks(v)
        require(v is None or 0<v<=200000*SCALE,'invalid sample diameter limit');size_limits.append(v)
    return pts,axial,tuple(box),budget,gap,error,(limit,*size_limits)


def cell(pts,axial,box):
    """Return lower objective bounds over the box and midpoint witness bounds."""
    mid=tuple((a+b)//2 for a,b in box)
    half=[max(m-a,b-m) for m,(a,b) in zip(mid,box)]
    bounds_lo=[];bounds_hi=[];wlo=[];whi=[]
    if axial is None:
        for p in pts:
            lo2=sum(max(a-x,0,x-b)**2 for x,(a,b) in zip(p,box))
            hi2=sum(max(abs(x-a),abs(x-b))**2 for x,(a,b) in zip(p,box))
            l,h=sqrt_interval(sum((x-y)**2 for x,y in zip(p,mid)))
            bounds_lo.append(sqrt_interval(lo2)[0]);bounds_hi.append(sqrt_interval(hi2)[1]);wlo.append(l);whi.append(h)
    else:
        ax,ay,bx,by=mid;z0,z1=axial;H=z1-z0;dx,dy=bx-ax,by-ay
        den=dx*dx+dy*dy+H*H
        da,db=norm_upper(half[:2]),norm_upper(half[2:])
        for x,y,z in pts:
            # Use the transverse residual at the sample's axial station.
            # Distance to the infinite line is the norm of its perpendicular projection.
            qx=(x-ax)*H-dx*(z-z0);qy=(y-ay)*H-dy*(z-z0)
            q2=qx*qx+qy*qy
            l,h=sqrt_interval(q2*den-(qx*dx+qy*dy)**2,H*H*den)
            # Projection operator change <= ||delta direction|| / H.
            # Residual change <= |1-t| da + |t| db, including extrapolation.
            delta=ceildiv(abs(z1-z)*da+abs(z-z0)*db,H)+ceildiv(norm_upper((qx,qy))*(da+db),H*H)
            bounds_lo.append(max(0,l-delta));bounds_hi.append(h+delta);wlo.append(l);whi.append(h)
    # Minimize width, negative inner diameter and outer diameter on the same partition.
    lower=(max(0,max(bounds_lo)-min(bounds_hi)),-2*min(bounds_hi),2*max(bounds_lo))
    witness_lo=(max(0,max(wlo)-min(whi)),-2*min(whi),2*max(wlo))
    witness_hi=(max(whi)-min(wlo),-2*min(wlo),2*max(whi))
    return lower,mid,witness_lo,witness_hi


def bounded_radial_zones(inputs):
    pts,axial,box,budget,gap,error,limits=parse(inputs)
    best=[None]*3;witnesses=[None]*3;heap=[];serial=0;count=0

    def priority(lower):return max(b-l for b,l in zip(best,lower))

    def add(region,parent=None):
        nonlocal serial,count
        lower,mid,lo,hi=cell(pts,axial,region);count+=1
        if parent is not None:lower=tuple(max(a,b) for a,b in zip(lower,parent))
        for i in range(3):
            if best[i] is None or hi[i]<best[i]:
                best[i]=hi[i];witnesses[i]=(mid,lo[i],hi[i])
        if any(l<b for l,b in zip(lower,best)):
            serial+=1;heapq.heappush(heap,(-priority(lower),serial,region,lower))

    add(box);reason='GAP_REACHED'
    while heap:
        score,order,region,lower=heapq.heappop(heap);p=priority(lower)
        if p<=0:continue  # dominated for all three objectives
        if -score!=p:
            heapq.heappush(heap,(-p,order,region,lower));continue
        if p<=gap or count+2>budget:
            heapq.heappush(heap,(-p,order,region,lower));reason='GAP_REACHED' if p<=gap else 'BOX_BUDGET';break
        i=max(range(len(region)),key=lambda j:region[j][1]-region[j][0]);a,b=region[i];m=(a+b)//2
        if m in (a,b):
            heapq.heappush(heap,(-p,order,region,lower));reason='GRID_RESOLUTION';break
        for interval in ((a,m),(m,b)):
            child=list(region);child[i]=interval;add(tuple(child),lower)
    lower=[min([b]+[entry[3][i] for entry in heap]) for i,b in enumerate(best)]
    objectives={}
    for i,name in enumerate(NAMES):
        x,wl,wh=witnesses[i];lo,hi=lower[i],best[i]
        if i==1:lo,hi=-hi,-lo;wl,wh=-wh,-wl
        guarded_lo=max(0,lo-2*error);guarded_hi=hi+2*error;limit=limits[i]
        if limit is None:status='NOT_RUN'
        elif i==1:status='PASS' if guarded_lo>=limit else 'FAIL' if guarded_hi<limit else 'INDETERMINATE'
        else:status='PASS' if guarded_hi<=limit else 'FAIL' if guarded_lo>limit else 'INDETERMINATE'
        objectives[name]={'lower_mm':wire(lo),'upper_mm':wire(hi),'gap_mm':wire(hi-lo),
                          'guarded_lower_mm':wire(guarded_lo),'guarded_upper_mm':wire(guarded_hi),
                          'limit_mm':None if limit is None else wire(limit),'status':status,
                          'gap_reached':hi-lo<=gap,'witness_parameters_mm':[wire(v) for v in x],
                          'witness_lower_mm':wire(wl),'witness_upper_mm':wire(wh)}
    return {'method':'CONTINUOUS_BOUNDED_RADIAL_BRANCH_AND_BOUND','geometry':'CIRCLE_2D' if axial is None else 'CYLINDER_AXIS_ENDPOINTS',
            'axis_sections_mm':None if axial is None else [wire(v) for v in axial],
            'bounds_mm':[[wire(a),wire(b)] for a,b in box],'point_count':len(pts),'boxes_evaluated':count,
            'termination':reason,'requested_gap_mm':wire(gap),'point_error_bound_mm':wire(error),
            'objectives':objectives,'scope':'Finite sample objectives over the explicit continuous search box only. Inner/outer diameters are sample envelopes, not physical size or fit.',
            'production_release':'NONE'}
