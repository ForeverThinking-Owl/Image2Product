"""Exact first-order vertical member section screen and guarded ideal Euler reference."""
from fractions import Fraction as F
from math import gcd
import re
from .contracts import exact, require
from .geometry.assembly_pose import vec, rational, add, mul, ZERO
from .structural_load import scalar, aggregate

ALGORITHM = 'engineering.vertical_member_strength_check'
SCOPE = 'GROSS_VERTICAL_MEMBER_SECTION_AND_IDEAL_EULER_SCREEN'
MAX_FORCES = 704
PI_LO = F('3.141592653589793238462643383279')
PI_HI = F('3.141592653589793238462643383280')
PROPERTIES = ('elastic_modulus_MPa','allowable_compression_MPa','allowable_tension_MPa',
              'elastic_compression_limit_MPa','elastic_tension_limit_MPa','effective_length_x_mm','effective_length_y_mm',
              'buckling_safety_factor','max_abs_axial_change_mm')


def properties(value):
    exact(value,PROPERTIES,'vertical member properties')
    p={k:scalar(value[k],positive=True) for k in PROPERTIES}
    require(p['allowable_compression_MPa']<=p['elastic_compression_limit_MPa'] and
            p['allowable_tension_MPa']<=p['elastic_tension_limit_MPa'] and p['buckling_safety_factor']>=1,
            'invalid elastic stress or buckling factor basis')
    require(all(p[k]<=200000 for k in ('effective_length_x_mm','effective_length_y_mm')),'effective length limit')
    return p


def force(value):
    # Existing exact reaction output may have larger denominators than public input ledgers.
    if isinstance(value,str) and re.fullmatch(r'-?[0-9]{1,192}/[1-9][0-9]{0,191}',value):
        a,b=value.split('/');q=F(int(a),int(b))
        require(abs(q)<=10**9 and q.denominator<=10**160,'vertical force outside rational domain');return q
    return scalar(value,-10**9,10**9)


def parse(inputs):
    exact(inputs,('origin_mm','size_mm','uniform_self_weight_N','point_forces','properties'))
    o,s=vec(inputs['origin_mm']),vec(inputs['size_mm'])
    require(all(0<v<=100000 for v in s),'invalid vertical member geometry')
    weight=force(inputs['uniform_self_weight_N']);require(weight>=0,'self weight must be nonnegative')
    p=properties(inputs['properties']);rows=inputs['point_forces']
    require(isinstance(rows,list) and len(rows)<=MAX_FORCES,'vertical point force limit')
    forces=[];denominator=weight.denominator
    for row in rows:
        exact(row,('point_mm','force_N'),'section point force')
        point=vec(row['point_mm']);raw=row['force_N']
        require(isinstance(raw,list) and len(raw)==3,'three force components required')
        f=tuple(force(v) for v in raw)
        require(all(a<=v<=a+b for v,a,b in zip(point,o,s)),'section force point outside gross member')
        for q in f:
            denominator=denominator//gcd(denominator,q.denominator)*q.denominator
            require(denominator<=10**160,'combined vertical force denominator limit')
        forces.append((point,f))
    return o,s,weight,forces,p


def result_base():
    return {'status':'INCOMPLETE','scope':SCOPE,'normal_stress_status':'NOT_RUN','axial_change_status':'NOT_RUN',
            'euler_reference_status':'NOT_RUN','combined_stability_status':'NOT_RUN',
            'structural_qualification_status':'NOT_RUN','production_release':'NONE'}


def solve(inputs):
    o,s,W,forces,p=parse(inputs);b,d,H=s;A=b*d
    cx,cy,_=add(o,mul(s,F(1,2)))
    out=result_base()
    if any(f[0] or f[1] for _,f in forces):
        return {**out,'reason':'NONVERTICAL_FORCE_MODEL_NOT_SUPPORTED'}
    Ix=b*d**3/12;Iy=d*b**3/12;Zx=b*d**2/6;Zy=d*b**2/6
    events={F(0):ZERO,H:ZERO}
    total=ZERO
    for pos,f in forces:
        z=pos[2]-o[2];q=f[2];row=(q,(pos[1]-cy)*q,-(pos[0]-cx)*q)
        events[z]=add(events.get(z,ZERO),row);total=add(total,row)
    residual=(total[0]-W,total[1],total[2])
    out['vertical_equilibrium_residual']={'force_N':rational(residual[0]),'moment_x_N_mm':rational(residual[1]),'moment_y_N_mm':rational(residual[2])}
    if residual!=ZERO:return {**out,'status':'FAIL','reason':'VERTICAL_FORCE_OR_MOMENT_IMBALANCE'}
    peaks={};integral=F(0);previous=None;remaining=total
    def section(z,side):
        N=W*(H-z)/H-remaining[0];Mx,My=remaining[1:]
        bend=abs(Mx)/Zx+abs(My)/Zy
        values={'compression_N':max(F(0),N),'tension_N':max(F(0),-N),
                'compression_MPa':max(F(0),N/A+bend),'tension_MPa':max(F(0),-N/A+bend),
                'bending_MPa':bend}
        for k,v in values.items():
            if k not in peaks or v>peaks[k][0]:peaks[k]=(v,z,side)
        return N
    for z in sorted(events):
        before=section(z,'BELOW_POINT_FORCES')
        if previous is not None:
            last_z,last_N=previous;integral+=(last_N+before)*(z-last_z)/2
        remaining=tuple(a-b for a,b in zip(remaining,events[z]))
        after=section(z,'ABOVE_POINT_FORCES');previous=(z,after)
    require(remaining==ZERO,'invalid section force accumulation')
    N=peaks['compression_N'][0];bend=peaks['bending_MPa'][0]
    stress='PASS' if peaks['compression_MPa'][0]<=p['allowable_compression_MPa'] and peaks['tension_MPa'][0]<=p['allowable_tension_MPa'] else 'FAIL'
    shortening=integral/(A*p['elastic_modulus_MPa'])
    change='INCOMPLETE' if stress!='PASS' else 'PASS' if abs(shortening)<=p['max_abs_axial_change_mm'] else 'FAIL'
    axes={}
    for axis,I in (('x',Ix),('y',Iy)):
        L=p['effective_length_'+axis+'_mm'];q=p['elastic_modulus_MPa']*I/L**2;lo,hi=PI_LO**2*q,PI_HI**2*q
        demand=N*p['buckling_safety_factor'];elastic=hi/A<=p['elastic_compression_limit_MPa']
        status=('NOT_APPLICABLE' if N==0 else 'INCOMPLETE' if not elastic else
                'PASS' if demand<=lo else 'FAIL' if demand>hi else 'INCOMPLETE')
        axes[axis]={'status':status,'second_moment_mm4':rational(I),'effective_length_mm':rational(L),
                    'slenderness_squared':rational(L**2*A/I),'critical_load_lower_N':rational(lo),
                    'critical_load_upper_N':rational(hi),'elastic_reference_applicable':elastic,
                    'factored_peak_compression_N':rational(demand)}
    euler=aggregate([v['status'] for v in axes.values() if v['status']!='NOT_APPLICABLE']) if N else 'NOT_APPLICABLE'
    # First-order normal stress and Euler reference cannot certify an eccentric compression member.
    combined='INCOMPLETE' if N and bend else 'NOT_APPLICABLE' if not N else euler
    out.update(normal_stress_status=stress,axial_change_status=change,euler_reference_status=euler,combined_stability_status=combined,
               status=aggregate([stress,change,*([euler,combined] if N else [])]),area_mm2=rational(A),
               section_moduli_mm3={'x':rational(Zx),'y':rational(Zy)},section_station_count=len(events),
               peaks={k:{'value':rational(v),'station_mm_from_bottom':rational(z),'side':side} for k,(v,z,side) in peaks.items()},
               first_order_signed_end_shortening_mm=rational(shortening),euler_axes=axes,
               unassessed=['net-section and local bearing','plate/local buckling','second-order eccentric compression','racking and restraint stiffness','creep, fatigue and physical load tests'])
    return out
