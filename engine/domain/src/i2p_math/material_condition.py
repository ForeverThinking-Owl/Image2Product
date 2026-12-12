"""Exact interval material-condition allowance; not a normative GD&T operator."""
from .contracts import exact, require
from .radial_zone import ticks, wire, SCALE

ALGORITHM = 'engineering.material_condition_allowance'
MATING = 'UNRELATED_MATING_ENVELOPE'
MINIMUM = 'UNRELATED_MINIMUM_MATERIAL_ENVELOPE'
MODIFIERS = ('RFS', 'MMC', 'LMC')
MAX_SIZE = 200000*SCALE


def interval(value, low=0, high=MAX_SIZE):
    exact(value, ('lower_mm','upper_mm'), 'measurement interval')
    a,b = ticks(value['lower_mm']),ticks(value['upper_mm'])
    require(low<=a<=b<=high, 'measurement interval outside range')
    return a,b


def band(lo,hi):
    return {'lower_mm':wire(lo),'upper_mm':wire(hi)}


def inside(value,limits):
    a,b=value; lo,hi=limits
    if a>=lo and b<=hi:return 'PASS'
    if b<lo or a>hi:return 'FAIL'
    return 'INDETERMINATE'


def difference(a,b):
    return a[0]-b[1],a[1]-b[0]


def material_condition_allowance(inputs):
    exact(inputs, ('feature_kind','modifier','size_limits_mm','effective_size','position_diameter_mm'))
    kind=inputs['feature_kind'];modifier=inputs['modifier']
    require(kind in ('HOLE','SHAFT') and modifier in MODIFIERS,'unsupported material condition')
    lo,hi=interval(inputs['size_limits_mm'],low=1)
    base=ticks(inputs['position_diameter_mm'])
    require(0<base<=100000*SCALE,'invalid base position diameter')
    hole=kind=='HOLE';mc,lc=(lo,hi) if hole else (hi,lo)
    out={'feature_kind':kind,'modifier':modifier,'mmc_mm':wire(mc),'lmc_mm':wire(lc),
         'size_limits_mm':band(lo,hi),'base_position_diameter_mm':wire(base),
         'effective_size_status':'NOT_RUN','bonus_mm':None,'allowed_position_diameter_mm':None,
         'theoretical_material_boundary_mm':None,'boundary_conformance':'NOT_RUN','production_release':'NONE'}
    value=inputs['effective_size']
    if modifier=='RFS':
        require(value is None,'RFS does not use a material bonus envelope')
        out.update(bonus_mm=band(0,0),allowed_position_diameter_mm=band(base,base));return out
    operator=MATING if modifier=='MMC' else MINIMUM
    boundary=(mc-base if hole else mc+base) if modifier=='MMC' else (lc+base if hole else lc-base)
    require(0<boundary<=MAX_SIZE,'theoretical material boundary outside supported range')
    out.update(required_size_operator=operator,theoretical_material_boundary_mm=wire(boundary))
    if value is None:
        out['effective_size_status']='INCOMPLETE';return out
    exact(value,('operator','interval_mm'),'effective size')
    require(value['operator']==operator,'wrong material-condition size operator')
    size=interval(value['interval_mm'],low=1);status=inside(size,(lo,hi));out['effective_size_status']=status
    out['effective_size_mm']=band(*size)
    if status!='PASS':return out
    # Do not credit negative or unqualified departure from the material limit.
    a,b=size
    bonus=(a-mc,b-mc) if hole else (mc-b,mc-a)
    if modifier=='LMC':bonus=(lc-b,lc-a) if hole else (a-lc,b-lc)
    require(0<=bonus[0]<=bonus[1],'invalid material departure')
    out.update(bonus_mm=band(*bonus),allowed_position_diameter_mm=band(base+bonus[0],base+bonus[1]))
    return out


RADIAL_FIT = 'engineering.measured_radial_clearance'


def measured_radial_clearance(inputs):
    exact(inputs, ('hole_mating_diameter_mm','shaft_mating_diameter_mm','axis_offset_mm',
                   'max_axis_offset_mm','clearance_limits_mm'))
    hole=interval(inputs['hole_mating_diameter_mm'],low=1);pin=interval(inputs['shaft_mating_diameter_mm'],low=1)
    offset=interval(inputs['axis_offset_mm'],high=100000*SCALE);maximum=ticks(inputs['max_axis_offset_mm'])
    require(0<=maximum<=100000*SCALE,'invalid maximum offset')
    limits=interval(inputs['clearance_limits_mm'],low=-100000*SCALE,high=100000*SCALE)
    c=difference(hole,pin);margin=c[0]-2*offset[1],c[1]-2*offset[0]
    checks={'diametral_clearance':inside(c,limits),'offset_limit':inside(offset,(0,maximum)),
            'parallel_radial_margin':'PASS' if margin[0]>=0 else 'FAIL' if margin[1]<0 else 'INDETERMINATE'}
    states=checks.values();status='FAIL' if 'FAIL' in states else 'INDETERMINATE' if 'INDETERMINATE' in states else 'PASS'
    return {'status':status,'diametral_clearance_mm':band(*c),'axis_offset_mm':band(*offset),
            'diametral_margin_mm':band(*margin),'checks':checks,'production_release':'NONE'}
