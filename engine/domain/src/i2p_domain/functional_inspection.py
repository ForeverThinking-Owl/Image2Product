"""Declared local size, functional envelope and paired radial inspection evidence."""
import json
from .contracts import require
from .material_plan import exact, known_text, code
from .gdt import build_gdt_model, unique, invalid_number, aggregate, LOCAL, REALIZATION
from .fit import build_fit_model
from .joinery import build_joinery_model
from i2p_math.material_condition import ALGORITHM, RADIAL_FIT, MATING, MINIMUM, MAX_SIZE, interval, band, inside
from i2p_math.radial_zone import ticks, wire, SCALE
from i2p_math.position import ALGORITHM as AXIS_ZONE
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_functional_size_inspection_json'
MAX_BYTES=1024*1024
MAX_READINGS=8192
POSE='DECLARED_PARALLEL_ENVELOPE_AXES_SEATED_POSE'
SCOPE=('Externally declared actual two-point size readings and full evaluated-span envelope intervals; '
       'conditional material-size departure and straight-axis tolerance checks; paired radial clearance '
       'in a declared parallel seated pose. No full normative size operator, virtual-boundary surface '
       'verification, datum shift, physical gauge/assembly motion, axial fit or manufacturing approval.')


def describe():
    return {'artifact_type':TYPE,'tool':'i2p_external_artifact_import',
            'provider':{'id':'image2project.external_functional_size','version':'1.0.0','transport':'file_exchange'},
            'capability_id':'validation.dfm','profile_id':'frameless_open_equal_shelves','max_bytes':MAX_BYTES,
            'input_directory':'work/external','filename_pattern':r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.json$',
            'source_path':'inputs/external-functional-size.json','output_path':'engineering/functional-size-evidence.json',
            'output_kind':'declared_functional_size_evidence','output_authority':'EXTERNAL_REFERENCE','units':'mm',
            'requires':'Reviewed tolerance_plan.size_inspection, gdt_plan and actual identified local/envelope/pose evidence',
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def calculate(algorithm,inputs):
    r=execute_standard(algorithm,inputs);require(r.get('route')=='result','registered inspection calculation blocked');return r['result']


def sample_sizes(readings,span,fraction,limits):
    require(isinstance(readings,list) and len(readings)<=128,'invalid local size reading count')
    rows=[];stations={}
    for r in readings:
        exact(r,('station_mm','direction_id','diameter_mm','error_bound_mm'),'local diameter reading')
        s=ticks(r['station_mm']);d=ticks(r['diameter_mm']);e=ticks(r['error_bound_mm']);direction=code(r['direction_id'])
        require(0<=s<=span and 0<d<=MAX_SIZE and 0<=e<d and d+e<=MAX_SIZE,'local size reading outside range')
        ids=stations.setdefault(s,set());require(direction not in ids,'duplicate local diameter station/direction');ids.add(direction)
        bounds=(d-e,d+e);rows.append({'station_mm':wire(s),'direction_id':direction,'diameter_mm':wire(d),
                       'error_bound_mm':wire(e),'interval_mm':band(*bounds),'status':inside(bounds,limits)})
    coverage=len(stations)>=3 and all(len(ids)>=2 for ids in stations.values()) and (max(stations)-min(stations))*SCALE>=span*fraction
    return {'status':aggregate([r['status'] for r in rows]+([] if coverage else ['INCOMPLETE'])),
            'coverage_status':'PASS' if coverage else 'INCOMPLETE','station_count':len(stations),
            'readings':sorted(rows,key=lambda r:(ticks(r['station_mm']),r['direction_id']))}


def validate_axis(axis,target):
    if axis is None:return
    require(target is not None,'standalone pin has no reviewed position datum')
    exact(axis,('start_mm','end_mm','endpoint_error_bound_mm','source_locator'),'measured feature axis')
    for field,section in (('start_mm','start_section_mm'),('end_mm','end_section_mm')):
        p=axis[field];exact(p,LOCAL,'axis section');require(ticks(p[target['axis']])==ticks(target[section]),'wrong nominal axis section')
        for v in p.values():ticks(v)
    require(0<=ticks(axis['endpoint_error_bound_mm'])<=100000*SCALE,'invalid axis error bound');known_text(axis['source_locator'])


def axis_metrics(target,axis,allowance):
    if target is None or target['zone'] is None or axis is None or allowance is None:return {'status':'INCOMPLETE'}
    a,b=axis['start_mm'],axis['end_mm'];e=ticks(axis['endpoint_error_bound_mm'])
    lo,hi=interval(allowance,low=1,high=100000*SCALE)
    args={'nominal_mm':target['nominal_transverse_mm'],'start_mm':[a[k] for k in target['transverse_axes']],
          'end_mm':[b[k] for k in target['transverse_axes']],
          'orientation_diameter_mm':target['zone']['orientation_diameter_mm'],'endpoint_error_bound_mm':wire(e)}
    lower=calculate(AXIS_ZONE,{**args,'position_diameter_mm':wire(lo)})
    upper=calculate(AXIS_ZONE,{**args,'position_diameter_mm':wire(hi)})
    p='PASS' if lower['position_status']=='PASS' else 'FAIL' if upper['position_status']=='FAIL' else 'INDETERMINATE'
    return {'status':aggregate([p,lower['orientation_status']]),'position_status':p,'orientation_status':lower['orientation_status'],
            'allowed_position_diameter_mm':allowance,'at_lower_allowance':lower,'at_upper_allowance':upper,
            'axis_source_locator':known_text(axis['source_locator'])}


def envelope(value,operator,span,target):
    if value is None:return None
    exact(value,('operator','interval_mm','evaluated_span_mm','coverage','source_locator','axis'),'functional envelope')
    require(value['operator']==operator and value['coverage']=='DECLARED_FULL_EVALUATION_SPAN','wrong or incomplete size operator')
    require(interval(value['evaluated_span_mm'])==(0,span),'wrong functional evaluation span')
    validate_axis(value['axis'],target)
    return {**value,'interval_mm':band(*interval(value['interval_mm'],low=1)),'source_locator':known_text(value['source_locator'])}


def feature(row,kind,span,limits,req,target=None,modifier='RFS'):
    if row is None:return {'status':'INCOMPLETE'},None
    exact(row,('source_locator','local_diameters','mating_envelope','minimum_material_envelope','rfs_axis'),'measured size feature')
    local=sample_sizes(row['local_diameters'],span,ticks(req['min_span_fraction']),limits)
    mating=envelope(row['mating_envelope'],MATING,span,target);minimum=envelope(row['minimum_material_envelope'],MINIMUM,span,target)
    if mating is not None and minimum is not None:
        a=interval(mating['interval_mm']);b=interval(minimum['interval_mm'])
        require(a[0]<=b[1] if kind=='HOLE' else b[0]<=a[1],'inconsistent mating/minimum material envelope ordering')
    require(modifier=='RFS' or row['rfs_axis'] is None,'unexpected RFS axis for material-controlled position')
    validate_axis(row['rfs_axis'],target)
    # Mating envelope must be independently reported for the paired clearance check.
    mate_status='INCOMPLETE' if mating is None else inside(interval(mating['interval_mm']),limits)
    minimum_status='NOT_RUN' if minimum is None else inside(interval(minimum['interval_mm']),limits)
    out={'source_locator':known_text(row['source_locator']),'feature_kind':kind,'size_limits_mm':band(*limits),
         'mmc_mm':wire(limits[0] if kind=='HOLE' else limits[1]),'lmc_mm':wire(limits[1] if kind=='HOLE' else limits[0]),
         'local_size':local,'mating_envelope':mating,'mating_size_status':mate_status,
         'minimum_material_envelope':minimum,'minimum_material_size_status':minimum_status,
         'material_condition_position':{'status':'NOT_RUN' if target is None else 'INCOMPLETE'}}
    states=[local['status'],mate_status]
    if minimum is not None:states.append(minimum_status)
    if target is not None:
        if target['zone'] is None:states.append('INCOMPLETE')
        else:
            selected=mating if modifier=='MMC' else minimum if modifier=='LMC' else None
            effective=None if selected is None else {'operator':selected['operator'],'interval_mm':selected['interval_mm']}
            allowance=calculate(ALGORITHM,{'feature_kind':kind,'modifier':modifier,'size_limits_mm':band(*limits),
                                          'effective_size':effective,'position_diameter_mm':target['zone']['position_diameter_mm']})
            ax=row['rfs_axis'] if modifier=='RFS' else selected['axis'] if selected is not None else None
            metrics=axis_metrics(target,ax,allowance['allowed_position_diameter_mm'])
            out['material_condition_position']={'allowance':allowance,**metrics}
            states.append(metrics['status'])
            if allowance['effective_size_status']!='NOT_RUN':states.append(allowance['effective_size_status'])
    out['status']=aggregate(states)
    # For paired fit, the measured hole mating axis must also be identified.
    return out,None if mating is None or (target is not None and mating['axis'] is None) else interval(mating['interval_mm'])


def pair_clearance(hole,pin,offset,offset_max,limits):
    if hole is None or pin is None or offset is None:return {'status':'INCOMPLETE'}
    return calculate(RADIAL_FIT,{'hole_mating_diameter_mm':band(*hole),'shaft_mating_diameter_mm':band(*pin),
                                'axis_offset_mm':band(*offset),'max_axis_offset_mm':wire(offset_max),
                                'clearance_limits_mm':band(*limits)})


def validate(revision,ir,raw,source_sha256,provenance):
    require(all(k in ir for k in ('nominal_geometry','assembly','material_plan','joinery_plan','joinery_model','tolerance_plan','fit_model','gdt_plan','gdt_model')),'REVIEWED_JOINERY_TOLERANCE_AND_GDT_REQUIRED')
    geometry=ir['nominal_geometry'];joint=build_joinery_model(geometry,ir['assembly'],ir['material_plan'],ir['joinery_plan'])
    require(joint.pop('plan')==ir['joinery_plan'] and joint==ir['joinery_model'],'reviewed joinery reconstruction mismatch')
    fit=build_fit_model(geometry,ir['joinery_plan'],joint,ir['tolerance_plan'])
    require(fit.pop('plan')==ir['tolerance_plan'] and fit==ir['fit_model'],'reviewed tolerance reconstruction mismatch')
    gdt=build_gdt_model(geometry,joint,ir['gdt_plan']);require(gdt.pop('plan')==ir['gdt_plan'] and gdt==ir['gdt_model'],'reviewed datum reconstruction mismatch')
    require(0<len(raw)<=MAX_BYTES,'functional size evidence file limit')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','specimen_set_id','parts','connectors'),'functional size evidence')
    require(data['schema_version']=='i2p-functional-size-inspection/1.0' and data['revision_sha256']==revision and data['units']=='mm','functional size schema, revision or units mismatch')
    set_id=code(data['specimen_set_id']);pins={p['connector_id']:p for p in joint['connectors']};targets=gdt['targets']
    require(isinstance(data['parts'],dict) and set(data['parts'])<=set(gdt['frames']) and isinstance(data['connectors'],dict) and set(data['connectors'])<=set(pins),'unknown measured part or connector')
    specs={(r['from'],r['to']):r['spec'] for r in ir['tolerance_plan']['contacts']};frows={r['connector_id']:r for r in fit['results']}
    setups={};specimens=set();count=0
    for pid,p in sorted(data['parts'].items()):
        exact(p,('specimen_id','setup_id','frame_id','realization','source_locator'),'measured panel identity')
        ident=code(p['specimen_id']);require(ident not in specimens and p['frame_id']==gdt['frames'][pid]['frame_id'] and p['realization']==REALIZATION,'measured panel identity or datum mismatch')
        specimens.add(ident);code(p['setup_id']);known_text(p['source_locator']);setups[pid]=p
    # Preflight all measurements, identity and total work before performing arithmetic.
    for cid,row in sorted(data['connectors'].items()):
        pin=pins[cid];spec=specs[tuple(pin['part_ids'])];req=None if spec is None else spec.get('size_inspection')
        require(req is not None and cid in frows,'no reviewed measured-size requirement')
        exact(row,('pin_specimen_id','pin_setup_id','hardware_item_id','from_hole_id','to_hole_id','pin','from_hole','to_hole','pose'),'measured connector')
        ident=code(row['pin_specimen_id']);require(ident not in specimens and row['hardware_item_id']==pin['hardware_item_id'] and [row['from_hole_id'],row['to_hole_id']]==pin['hole_ids'],'measured pin or hole association mismatch')
        require(all(pid in setups for pid in pin['part_ids']),'missing panel specimen/setup for connector')
        specimens.add(ident);code(row['pin_setup_id'])
        for name in ('pin','from_hole','to_hole'):
            m=row[name]
            if m is not None:
                require(isinstance(m,dict) and isinstance(m.get('local_diameters'),list) and len(m['local_diameters'])<=128,'invalid size readings')
                count+=len(m['local_diameters']);require(count<=MAX_READINGS,'total size reading limit')
    results={}
    for cid,pin in sorted(pins.items()):
        spec=specs[tuple(pin['part_ids'])];req=None if spec is None else spec.get('size_inspection');row=data['connectors'].get(cid)
        if req is None or row is None:
            results[cid]={'status':'INCOMPLETE','reason':'MISSING_REQUIREMENT_OR_MEASUREMENT'};continue
        limits=frows[cid]['input_intervals_mm'];a,b=(targets[h] for h in pin['hole_ids'])
        hole_span=lambda h:abs(ticks(h['end_section_mm'])-ticks(h['start_section_mm']))
        p,pr=feature(row['pin'],'SHAFT',ticks(pin['length_mm']),interval(limits['pin_diameter'],low=1),req)
        h1,r1=feature(row['from_hole'],'HOLE',hole_span(a),interval(limits['from_bore_diameter'],low=1),req,a,req['from_position_modifier'])
        h2,r2=feature(row['to_hole'],'HOLE',hole_span(b),interval(limits['to_bore_diameter'],low=1),req,b,req['to_position_modifier'])
        pose=row['pose'];offsets=[None,None]
        if pose is not None:
            exact(pose,('model','source_locator','from_axis_offset_mm','to_axis_offset_mm'),'registered pose evidence')
            require(pose['model']==POSE,'unsupported measured pose model');known_text(pose['source_locator'])
            offsets=[None if pose[k] is None else interval(pose[k],high=100000*SCALE) for k in ('from_axis_offset_mm','to_axis_offset_mm')]
        clearance_limits=lambda k:interval(spec[k],low=-100000*SCALE,high=100000*SCALE)
        c1=pair_clearance(r1,pr,offsets[0],ticks(req['max_from_axis_offset_mm']),clearance_limits('from_clearance_limits'))
        c2=pair_clearance(r2,pr,offsets[1],ticks(spec['max_relative_axis_offset_mm']),clearance_limits('to_clearance_limits'))
        results[cid]={'status':aggregate([x['status'] for x in (p,h1,h2,c1,c2)]),'pin_specimen_id':row['pin_specimen_id'],'pin_setup_id':row['pin_setup_id'],
                      'hardware_item_id':pin['hardware_item_id'],'part_ids':pin['part_ids'],'hole_ids':pin['hole_ids'],
                      'pin':p,'from_hole':h1,'to_hole':h2,'pose':pose,'from_radial_fit':c1,'to_radial_fit':c2,
                      'declared_design_fit_status':frows[cid]['status'],'axial_measured_fit_status':'NOT_RUN'}
    status=aggregate([r['status'] for r in results.values()]+([] if joint['status']=='NOMINAL_CONNECTIONS_COMPLETE' and gdt['status']=='REQUIREMENTS_DECLARED' else ['INCOMPLETE']))
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'specimen_set_id':set_id,
            'inspection_status':status,'reading_count':count,'datum_setups':setups,'connectors':results,
            'algorithms':[{'id':a,'version':lookup(a)['version']} for a in (ALGORITHM,AXIS_ZONE,RADIAL_FIT)],
            'provenance':provenance,'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'declared_functional_size_and_radial_fit','status':status if status in ('PASS','FAIL') else 'NOT_RUN',
                       'method':'Guarded size intervals, material departure, straight axis and paired radial clearance','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Inspection calculation status: '+status+'. Successful intake is not inspection acceptance.',
                        'Local sampling, full evaluated-span envelope operators, specimen identity, datum and parallel seated pose/error bounds are externally declared, not verified instrument results.',
                        'No conversion of fitted or sampled diameters to actual functional size; no virtual-boundary surface or measured axial fit acceptance.'],
            'scope':SCOPE,'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
