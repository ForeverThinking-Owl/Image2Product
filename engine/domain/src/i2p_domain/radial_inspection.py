"""Revision-bound bounded optimization of actual labelled bore ring evidence."""
import json
from .contracts import require
from .gdt import aggregate, unique, invalid_number, LOCAL
from . import bore_inspection as bore
from i2p_math.radial_zone import ALGORITHM, MAX_POINT_BOXES, ticks, wire
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_bounded_bore_zone_inspection_json'
MAX_TOTAL_POINT_BOXES=2000000
SCOPE=('Continuous bounded search of finite sampled circle and cylinder radial objectives in reviewed nominal-axis boxes. '
       'Roundness uses fixed nominal transverse sections; cylinder distances use the infinite candidate axis. '
       'Diameter envelopes are not physical inscribed/circumscribed solids or measured size/fit. '
       'No unrestricted global optimization, normative GD&T or production release.')


def describe():
    return {**bore.describe(),'artifact_type':TYPE,
            'provider':{'id':'image2project.external_bounded_bore_zone','version':'1.0.0','transport':'file_exchange'},
            'source_path':'inputs/external-bounded-bore-zones.json','output_path':'engineering/bounded-bore-zone-evidence.json',
            'output_kind':'declared_bounded_bore_zone_evidence',
            'requires':'Reviewed gdt_plan, bore_plan and per-hole zone_search; actual labelled wall rings in fixed datum'}


def box(center,offset):
    r=ticks(offset)
    return [[wire(ticks(x)-r),wire(ticks(x)+r)] for x in center]


def optimize(points,axial,bounds,search,limit,error,cylinder):
    r=execute_standard(ALGORITHM,{'points_mm':points,'axis_sections_mm':axial,'bounds_mm':bounds,
                         'optimality_gap_mm':search['optimality_gap_mm'],'max_boxes':search['max_boxes'],
                         'point_error_bound_mm':error,'form_limit_mm':limit,
                         'minimum_inner_diameter_mm':search['minimum_inner_diameter_mm'] if cylinder else None,
                         'maximum_outer_diameter_mm':search['maximum_outer_diameter_mm'] if cylinder else None})
    require(r.get('route')=='result','registered bounded radial optimizer blocked')
    return r['result']


def inspect(row,measurement,search):
    target=row['target'];z=target['form_requirement'];i=LOCAL.index(target['axis']);transverse=[k for k in range(3) if k!=i]
    error=measurement['point_error_bound_mm'];e=ticks(error)
    start,end=sorted(ticks(target[k]) for k in ('start_section_mm','end_section_mm'))
    center=target['nominal_transverse_mm'];ring_box=box(center,search['center_offset_mm']);axis_box=box(center,search['axis_endpoint_offset_mm'])*2
    out={'status':'INCOMPLETE','domain_source_locator':search['domain_source_locator'],
         'domain_applicability':search['domain_applicability'],'roundness_status':'INCOMPLETE','cylindricity_status':'INCOMPLETE',
         'minimum_inner_diameter_status':'NOT_RUN','maximum_outer_diameter_status':'NOT_RUN','sections':[]}
    fit=row['fit'];rings=measurement['sections']
    if fit['fit_status']!='FITTED' or row['coverage']['status']!='PASS':
        out['reason']='CANDIDATE_FIT_OR_COVERAGE_NOT_ESTABLISHED';return out
    if any(not start+e<=ticks(p[i])<=end-e for ring in rings for p in ring):
        out['reason']='SAMPLE_OUTSIDE_GUARDED_NOMINAL_DEPTH';return out
    section_status=[]
    for ring in rings:
        stations={ticks(p[i]) for p in ring}
        if len(stations)!=1:
            out['sections'].append({'status':'INCOMPLETE','reason':'NOT_A_FIXED_NOMINAL_TRANSVERSE_SECTION'});section_status.append('INCOMPLETE');continue
        r=optimize([[p[k] for k in transverse] for p in ring],None,ring_box,search,z['roundness_limit_mm'],error,False)
        status=r['objectives']['minimum_zone_width']['status'];section_status.append(status)
        out['sections'].append({'station_mm':wire(next(iter(stations))),'status':status,'optimization':r})
    points=[[p[k] for k in transverse]+[p[i]] for ring in rings for p in ring]
    c=optimize(points,[wire(start),wire(end)],axis_box,search,z['cylindricity_limit_mm'],error,True)
    obj=c['objectives'];out.update(cylinder=c,roundness_status=aggregate(section_status),
               cylindricity_status=obj['minimum_zone_width']['status'],
               minimum_inner_diameter_status=obj['maximum_sample_inner_diameter']['status'],
               maximum_outer_diameter_status=obj['minimum_sample_outer_diameter']['status'])
    out['status']=aggregate([out['roundness_status'],out['cylindricity_status'],row['axis_status'],
                             *[v for v in (out['minimum_inner_diameter_status'],out['maximum_outer_diameter_status']) if v!='NOT_RUN']])
    return out


def validate(revision,ir,raw,source_sha256,provenance):
    # Reuse all identity, sample, prerequisite and nominal reconstruction checks.
    base=bore.validate(revision,ir,raw,source_sha256,provenance)
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    work=0;measured={hid:h for part in data['parts'].values() for hid,h in part['holes'].items()}
    for hid,m in measured.items():
        search=(base['holes'][hid]['target']['form_requirement'] or {}).get('zone_search')
        if search is None:continue
        count=sum(map(len,m['sections']));cost=count*search['max_boxes']
        require(cost<=MAX_POINT_BOXES,'per-cylinder radial search work limit')
        work+=2*cost;require(work<=MAX_TOTAL_POINT_BOXES,'total radial search work limit')
    holes=base['holes'];groups={}
    for hid,row in sorted(holes.items()):
        target=row['target'];search=(target['form_requirement'] or {}).get('zone_search')
        bounded={'status':'INCOMPLETE','reason':'MISSING_REVIEWED_SEARCH_OR_MEASUREMENT'}
        if search is not None and hid in measured:bounded=inspect(row,measured[hid],search)
        row['candidate_inspection_status']=row['status'];row['bounded_zones']=bounded;row['status']=bounded['status']
        groups.setdefault((row['part_id'],target['face']),[]).append(row['status'])
    summaries=[{'part_id':pid,'face':face,'hole_count':len(states),'status':aggregate(states)} for (pid,face),states in sorted(groups.items())]
    status=aggregate([r['status'] for r in summaries]+([] if ir['bore_model']['status']=='REQUIREMENTS_DECLARED' else ['INCOMPLETE']))
    base.update(artifact_type=TYPE,validator=describe()['provider'],candidate_inspection_status=base['inspection_status'],
                inspection_status=status,groups=summaries,algorithms=[*base['algorithms'],{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']}],
                checks=[base['checks'][0],{'id':'bounded_sampled_bore_zone_inspection','status':status if status in ('PASS','FAIL') else 'NOT_RUN',
                          'method':'Exact outward-rounded radial bounds and continuous box branch-and-bound','scope':SCOPE},base['checks'][-1]],
                warnings=['Bounded inspection status: '+status+'. Successful intake is not inspection acceptance.',
                          'FAIL and PASS apply only to the reviewed search domain and supplied finite samples. No physical size/fit or unrestricted minimum-zone acceptance.',
                          'Optimized form axes do not replace the separately guarded fixed-datum hole-axis check. Evidence and deterministic error bounds remain declared.'],
                scope=SCOPE)
    return base
