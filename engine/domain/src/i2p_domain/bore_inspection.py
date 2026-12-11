"""Reviewed bore form controls and separate labelled wall-ring inspection evidence."""
import json
from decimal import Decimal, localcontext
from fractions import Fraction
from .contracts import require
from .material_plan import exact, known_text, code
from .gdt import build_gdt_model, unique, invalid_number, aggregate, as_mm, LOCAL, REALIZATION
from i2p_math.tolerance import mm, decimal_text
from i2p_math.circular import CIRCLE, CYLINDER, MAX_SECTIONS, MAX_RING_POINTS
from i2p_math.position import ALGORITHM as AXIS_ZONE
from i2p_math.radial_zone import MAX_BOXES, SCALE, ticks, wire
from i2p_math.surface import cloud
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE = 'cabinet_bore_inspection_json'
MAX_BYTES = 1024*1024
MAX_TOTAL_POINTS = 8192
SCOPE = ('Labelled transverse ring samples in an externally realized fixed panel datum; projected local circle fits, '
         'section-center cylinder candidate, guarded sampled radial upper certificates and conditional fitted-axis zones. '
         'No global minimum-zone optimizer, automatic segmentation, measured size/fit acceptance, full bore coverage, '
         'physical datum simulation or production release.')


def describe():
    return {'artifact_type':TYPE,'tool':'i2p_external_artifact_import',
            'provider':{'id':'image2project.external_bore_inspection','version':'1.0.0','transport':'file_exchange'},
            'capability_id':'validation.dfm','profile_id':'frameless_open_equal_shelves','max_bytes':MAX_BYTES,
            'input_directory':'work/external','filename_pattern':r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.json$',
            'source_path':'inputs/external-bore-inspection.json','output_path':'engineering/bore-inspection-evidence.json',
            'output_kind':'declared_bore_wall_point_evidence','output_authority':'EXTERNAL_REFERENCE','units':'mm',
            'requires':'Reviewed gdt_plan and bore_plan; externally realized fixed datum and labelled wall rings',
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def normalize_zone_search(value):
    if value is None:return None
    exact(value,('domain_source_locator','domain_applicability','center_offset_mm','axis_endpoint_offset_mm',
                 'optimality_gap_mm','max_boxes','minimum_inner_diameter_mm','maximum_outer_diameter_mm'),'bounded zone declaration')
    result={'domain_source_locator':known_text(value['domain_source_locator']),
            'domain_applicability':known_text(value['domain_applicability'])}
    for key in ('center_offset_mm','axis_endpoint_offset_mm','optimality_gap_mm'):
        result[key]=as_mm(value[key],key=='optimality_gap_mm')
    budget=value['max_boxes'];require(type(budget) is int and 1<=budget<=MAX_BOXES,'invalid radial search box budget')
    result['max_boxes']=budget
    for key in ('minimum_inner_diameter_mm','maximum_outer_diameter_mm'):
        v=value[key];n=None if v is None else ticks(v)
        require(n is None or 0<n<=200000*SCALE,'invalid sampled diameter requirement')
        result[key]=None if n is None else wire(n)
    return result


def build_bore_model(gdt_model,bore_plan):
    require(isinstance(gdt_model,dict) and gdt_model.get('schema_version')=='i2p-cabinet-gdt/1.0','REVIEWED_GDT_PLAN_REQUIRED')
    targets=gdt_model['targets'];require(len(targets)<=1024,'invalid bore target inventory')
    exact(bore_plan,('holes',),'bore plan');exact(bore_plan['holes'],targets,'bore declarations')
    normalized={};controlled=0
    for hid,z in sorted(bore_plan['holes'].items()):
        if z is None:normalized[hid]=None;continue
        fields=('source_locator','applicability','section_plane_limit_mm','roundness_limit_mm','cylindricity_limit_mm','min_span_fraction')
        has_search=isinstance(z,dict) and 'zone_search' in z
        exact(z,(*fields,'zone_search') if has_search else fields,'bore declaration')
        fraction=mm(z['min_span_fraction']);require(0<fraction<=1,'invalid minimum axial sample span fraction')
        normalized[hid]={'source_locator':known_text(z['source_locator']),'applicability':known_text(z['applicability']),
                         **{k:as_mm(z[k],True) for k in ('section_plane_limit_mm','roundness_limit_mm','cylindricity_limit_mm')},
                         'min_span_fraction':decimal_text(fraction)}
        if has_search:normalized[hid]['zone_search']=normalize_zone_search(z['zone_search'])
        if targets[hid]['zone'] is not None:controlled+=1
    complete=bool(targets) and controlled==len(targets) and gdt_model['status']=='REQUIREMENTS_DECLARED'
    return {'schema_version':'i2p-cabinet-bore/1.0','status':'REQUIREMENTS_DECLARED' if complete else 'INCOMPLETE',
            'plan':{'holes':normalized},'targets':{k:{**v,'form_requirement':normalized[k]} for k,v in sorted(targets.items())},
            'hole_count':len(targets),'controlled_count':controlled,'measurement_status':'NOT_RUN',
            'algorithms':[{'id':a,'version':lookup(a)['version']} for a in (CIRCLE,CYLINDER,AXIS_ZONE)],
            'scope':SCOPE,'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def calculate(algorithm,inputs):
    result=execute_standard(algorithm,inputs);require(result.get('route')=='result','registered bore calculation blocked')
    return result['result']


def section_coverage(sections,target,requirement,error):
    i=LOCAL.index(target['axis']);start,end=sorted(Fraction(mm(target[k])) for k in ('start_section_mm','end_section_mm'))
    # Exact centroid station projections. These guard span, not surface coverage or feature association.
    stations=[sum(p[i] for p in ring)/len(ring) for ring in sections]
    e=Fraction(error);lo,hi=min(stations),max(stations)
    overlap=max(Fraction(0),min(hi-e,end)-max(lo+e,start))
    required=(end-start)*Fraction(mm(requirement['min_span_fraction']))
    return {'centroid_station_min_mm':float(lo),'centroid_station_max_mm':float(hi),
            'guarded_nominal_overlap_mm':float(overlap),'required_span_mm':float(required),
            'status':'PASS' if overlap>=required else 'INCOMPLETE'}


def endpoint(point,direction,axis,section):
    p,d=[Fraction(x) for x in point],[Fraction(x) for x in direction];i=LOCAL.index(axis)
    t=(Fraction(mm(section))-p[i])/d[i]
    coords=[p[j]+t*d[j] for j in range(3) if j!=i]
    strings=[];rounded=False
    with localcontext() as ctx:
        ctx.prec=100
        for x in coords:
            if abs(x)>1000000000:return None,False
            q=(Decimal(x.numerator)/Decimal(x.denominator)).quantize(Decimal('0.000000000000000001'))
            strings.append(decimal_text(q));rounded|=Fraction(q)!=x
    return strings,rounded


def inspect_hole(target,measurement):
    z=target['form_requirement'];require(z is not None,'measurement has no reviewed bore form requirement')
    exact(measurement,('sections','point_error_bound_mm','axis_endpoint_error_bound_mm','axis_error_source'),'bore measurement')
    error=mm(as_mm(measurement['point_error_bound_mm']));axis_error=measurement['axis_endpoint_error_bound_mm']
    source=measurement['axis_error_source']
    if axis_error is None:require(source is None,'axis error source without bound')
    else:axis_error=mm(as_mm(axis_error));source=known_text(source)
    sections=measurement['sections'];require(isinstance(sections,list) and 3<=len(sections)<=MAX_SECTIONS,'invalid bore section count')
    rings=[cloud(r) for r in sections];require(all(len(r)<=MAX_RING_POINTS for r in rings),'ring point limit exceeded')
    fit=calculate(CYLINDER,{'sections':sections,**{k:z[k] for k in ('section_plane_limit_mm','roundness_limit_mm','cylindricity_limit_mm')},
                            'point_error_bound_mm':decimal_text(error)})
    coverage=section_coverage(rings,target,z,error)
    roundness=aggregate([r['roundness_status'] for r in fit['sections']])
    cylindricity=fit['cylindricity_status'] if coverage['status']=='PASS' else 'INCOMPLETE'
    result={'hole_id':target['hole_id'],'part_id':target['part_id'],'target':target,'fit':fit,'coverage':coverage,
            'roundness_status':roundness,'cylindricity_status':cylindricity,'axis_status':'INCOMPLETE',
            'point_error_bound_mm':decimal_text(error),'axis_endpoint_error_bound_mm':None if axis_error is None else decimal_text(axis_error),
            'axis_error_source':source,'diameter_conformance':'NOT_RUN'}
    # Extrapolated line intersections are only admissible with an explicit bound at both nominal sections.
    if (fit['fit_status']=='FITTED' and coverage['status']=='PASS' and target['zone'] is not None and axis_error is not None and
            abs(fit['axis_direction'][LOCAL.index(target['axis'])])>=0.25):
        a,ra=endpoint(fit['axis_point_mm'],fit['axis_direction'],target['axis'],target['start_section_mm'])
        b,rb=endpoint(fit['axis_point_mm'],fit['axis_direction'],target['axis'],target['end_section_mm'])
        with localcontext() as ctx:
            ctx.prec=64
            guard=axis_error+(Decimal('0.000000000000000001') if ra or rb else Decimal(0))
        if a is not None and b is not None and guard<=100000:
            metrics=calculate(AXIS_ZONE,{'nominal_mm':target['nominal_transverse_mm'],'start_mm':a,'end_mm':b,**target['zone'],
                                         'endpoint_error_bound_mm':decimal_text(guard)})
            result.update(axis_status=aggregate([metrics['position_status'],metrics['orientation_status']]),
                          axis_sections={'start_mm':a,'end_mm':b,'guarded_endpoint_error_bound_mm':decimal_text(guard)},axis_zone=metrics)
    result['status']=aggregate([roundness,cylindricity,result['axis_status'],coverage['status']])
    return result


def validate(revision,ir,raw,source_sha256,provenance):
    require(all(k in ir for k in ('gdt_plan','gdt_model','bore_plan','bore_model')),'REVIEWED_BORE_AND_GDT_PLANS_REQUIRED')
    gdt=build_gdt_model(ir['nominal_geometry'],ir.get('joinery_model'),ir['gdt_plan'])
    require(gdt.pop('plan')==ir['gdt_plan'] and gdt==ir['gdt_model'],'reviewed GD&T model differs from reconstruction')
    model=build_bore_model(gdt,ir['bore_plan'])
    require(model.pop('plan')==ir['bore_plan'] and model==ir['bore_model'],'reviewed bore model differs from reconstruction')
    require(0<len(raw)<=MAX_BYTES,'bore evidence file size limit')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','specimen_set_id','parts'),'bore evidence')
    require(data['schema_version']=='i2p-bore-inspection/1.0' and data['revision_sha256']==revision and data['units']=='mm',
            'bore evidence revision, schema or units mismatch')
    set_id=code(data['specimen_set_id']);rows=data['parts'];targets=model['targets'];frames=gdt['frames']
    require(isinstance(rows,dict) and set(rows)<=set(frames),'unknown bore specimen part')
    total=0;setups={};specimens=set();results={}
    # Preflight the full inventory before spending computation on any fitting.
    for pid,row in sorted(rows.items()):
        exact(row,('specimen_id','setup_id','frame_id','realization','source_locator','holes'),'bore specimen')
        specimen=code(row['specimen_id']);setup=code(row['setup_id'])
        require(specimen not in specimens and row['frame_id']==frames[pid]['frame_id'] and row['realization']==REALIZATION,'bore specimen or datum mismatch')
        specimens.add(specimen);setups[pid]={'specimen_id':specimen,'setup_id':setup,'frame_id':row['frame_id'],
                                            'realization':REALIZATION,'source_locator':known_text(row['source_locator'])}
        require(isinstance(row['holes'],dict),'invalid bore measurements')
        for hid,h in row['holes'].items():
            require(hid in targets and targets[hid]['part_id']==pid and targets[hid]['form_requirement'] is not None,'unknown, wrong-part or uncontrolled bore')
            require(isinstance(h,dict) and isinstance(h.get('sections'),list) and 3<=len(h['sections'])<=MAX_SECTIONS,'invalid bore sections')
            for ring in h['sections']:
                require(isinstance(ring,list) and 6<=len(ring)<=MAX_RING_POINTS,'invalid bore ring size')
                total+=len(ring);require(total<=MAX_TOTAL_POINTS,'total bore point limit')
    with localcontext() as ctx:
        ctx.prec=64
        for pid,row in sorted(rows.items()):
            for hid,h in sorted(row['holes'].items()):results[hid]=inspect_hole(targets[hid],h)
    for hid,target in sorted(targets.items()):
        if hid not in results:results[hid]={'hole_id':hid,'part_id':target['part_id'],'target':target,'status':'INCOMPLETE','reason':'MISSING_MEASUREMENT_OR_REQUIREMENT'}
    groups={}
    for hid,r in sorted(results.items()):groups.setdefault((r['part_id'],targets[hid]['face']),[]).append(r['status'])
    summaries=[{'part_id':pid,'face':face,'hole_count':len(states),'status':aggregate(states)} for (pid,face),states in sorted(groups.items())]
    status=aggregate([r['status'] for r in summaries]+([] if model['status']=='REQUIREMENTS_DECLARED' else ['INCOMPLETE']))
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'specimen_set_id':set_id,
            'inspection_status':status,'point_count':total,'datum_setups':setups,'groups':summaries,'holes':results,'algorithms':model['algorithms'],
            'provenance':provenance,'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'declared_sampled_bore_inspection','status':status if status in ('PASS','FAIL') else 'NOT_RUN',
                       'method':'Projected circle fits, shared section-center axis, exact guarded sampled radial envelopes and conditional axis zones','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Inspection calculation status: '+status+'. Successful intake is not inspection acceptance.',
                        'A fixed-reference radial FAIL does not prove a minimum-zone form FAIL; candidate upper certificates only.',
                        'Point/feature association, section orientation, datum realization and error bounds are externally declared. Fitted diameter is diagnostic, not size or fit acceptance.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
