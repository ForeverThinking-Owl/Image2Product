"""One revision-bound quality bundle; never infer actual datum or measured fit."""
import hashlib
import json
from .contracts import require
from .material_plan import exact, code, known_text
from .gdt import aggregate, unique, invalid_number
from . import surface_inspection as surface, gdt, bore_inspection as bore, radial_inspection as radial, functional_inspection as functional
from i2p_math.geometry.datum_registration import ALGORITHM
from i2p_math.tolerance import mm
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_integrated_quality_inspection_json'
MAX_BYTES=1024*1024
SCOPE=('One declared specimen set and revision; independent paired datum observations, guarded registration and existing '
       'sampled surface/form and functional-size checks. No automatic alignment, physical datum realization, '
       'full-domain uncertainty estimation, physical assembly, normative conformity or production release.')


def describe():
    return {**surface.describe(),'artifact_type':TYPE,
            'provider':{'id':'image2project.external_integrated_quality','version':'1.0.0','transport':'file_exchange'},
            'source_path':'inputs/external-integrated-quality.json','output_path':'engineering/integrated-quality-evidence.json',
            'output_kind':'declared_integrated_quality_evidence',
            'requires':'Reviewed surface, GD&T, bore, joinery, material and tolerance plans; one specimen set; independently sourced datum correspondence and full-domain error bounds'}


def encode(data):
    return json.dumps(data,sort_keys=True,ensure_ascii=True,allow_nan=False,separators=(',',':')).encode('ascii')


def identities(payloads):
    panels={};owners={};fixed={}
    for name,data in payloads.items():
        if data is None:continue
        require(isinstance(data.get('parts'),dict),'invalid integrated panel inventory')
        for pid,row in data['parts'].items():
            specimen=code(row['specimen_id']);setup=code(row['setup_id']);frame=row['frame_id']
            require(panels.setdefault(pid,(specimen,frame))==(specimen,frame),'cross-inspection specimen or frame mismatch')
            require(owners.setdefault(specimen,pid)==pid,'physical specimen reused for a different panel')
            if name!='surface':
                require(fixed.setdefault(pid,setup)==setup,'fixed datum setup mismatch across inspections')
    sizes=payloads['functional']
    if sizes is not None:
        require(isinstance(sizes.get('connectors'),dict),'invalid integrated connector inventory')
        for row in sizes['connectors'].values():
            pin=code(row['pin_specimen_id'])
            require(pin not in owners,'pin specimen reused within integrated set')
            owners[pin]=None
    return fixed


def guard_fields(payloads,pid,required):
    # The registration record explicitly declares these existing bounds include datum registration uncertainty.
    # A numerical floor alone cannot establish the truth of that declaration.
    checks=[]
    def add(label,value):
        checks.append({'field':label,'status':'PASS' if value is not None and mm(value)>=required else 'INCOMPLETE'})
    def panel(name):
        return (payloads[name] or {}).get('parts',{}).get(pid,{})
    for hid,row in sorted(panel('hole_group').get('axis_segments',{}).items()):
        add('hole_group/'+hid,row['endpoint_error_bound_mm'])
    for hid,row in sorted(panel('bore').get('holes',{}).items()):
        add('bore/'+hid+'/point',row['point_error_bound_mm'])
        add('bore/'+hid+'/axis',row['axis_endpoint_error_bound_mm'])
    return checks


def functional_guards(payloads,ir,pid,required):
    checks=[]
    measured=(payloads['functional'] or {}).get('connectors',{})
    for pin in ir['joinery_model']['connectors']:
        if pid not in pin['part_ids'] or pin['connector_id'] not in measured:continue
        row=measured[pin['connector_id']]
        for i,part in enumerate(pin['part_ids']):
            if part!=pid:continue
            feature=row['from_hole' if i==0 else 'to_hole']
            if feature is None:continue
            axes=[('rfs',feature['rfs_axis'])]
            for key in ('mating_envelope','minimum_material_envelope'):
                if feature[key] is not None:axes.append((key,feature[key]['axis']))
            for key,axis in axes:
                if axis is not None:
                    checks.append({'field':'functional/'+pin['hole_ids'][i]+'/'+key,'status':'PASS' if mm(axis['endpoint_error_bound_mm'])>=required else 'INCOMPLETE'})
    return checks


def registration(pid,record,surface_part,fixed_setup,payloads,ir):
    if record is None:return {'status':'INCOMPLETE','reason':'MISSING_REGISTRATION'}
    exact(record,('specimen_id','surface_setup_id','fixed_setup_id','frame_id','source_locator','uncertainty_source_locator','max_discrepancy_mm','full_domain_error_bound_mm','bounds_include_registration','pairs'),'datum registration')
    for k in ('specimen_id','surface_setup_id','fixed_setup_id'):code(record[k])
    known_text(record['source_locator']);known_text(record['uncertainty_source_locator'])
    require(record['bounds_include_registration'] is True,'explicit combined datum error declaration required')
    require(surface_part is not None and 'specimen_id' in surface_part and fixed_setup is not None,'registration has no paired inspection setups')
    require((record['specimen_id'],record['surface_setup_id'],record['frame_id'],record['fixed_setup_id'])==
            (surface_part['specimen_id'],surface_part['setup_id'],surface_part['frame_id'],fixed_setup),'registration identity mismatch')
    frame=surface_part['fitted_frame']
    # Without a computed frame a correspondence cannot be assessed; omit that record.
    require(frame is not None,'registration requires a computed surface datum; omit unresolved registration')
    inputs={k:record[k] for k in ('pairs','max_discrepancy_mm','full_domain_error_bound_mm')}
    inputs.update(origin_instrument_mm=frame['origin_instrument_mm'],basis_instrument=frame['basis_instrument'],datum_projection_error_bound_mm=surface_part['datum_projection_error_bound_mm'])
    result=execute_standard(ALGORITHM,inputs);require(result.get('route')=='result','registered datum verification blocked')
    required=mm(record['full_domain_error_bound_mm'])
    guards=guard_fields(payloads,pid,required)+functional_guards(payloads,ir,pid,required)
    metrics=result['result']
    return {'status':aggregate([metrics['status'],surface_part['frame_status'],*([g['status'] for g in guards] or ['INCOMPLETE'])]),'registration':metrics,'error_guards':guards,'declared_full_domain_error_bound_mm':record['full_domain_error_bound_mm']}


def form_status(row,bounded):
    if 'fit' not in row:return 'INCOMPLETE'
    if bounded:
        z=row['bounded_zones']
        if 'cylinder' not in z:return 'INCOMPLETE'
        return aggregate([z['roundness_status'],z['cylindricity_status'],*[z[k] for k in ('minimum_inner_diameter_status','maximum_outer_diameter_status') if z[k]!='NOT_RUN']])
    # Candidate failure cannot prove minimum-zone failure. Preserve it in the subreport.
    states=[row['roundness_status'],row['cylindricity_status'],row['coverage']['status']]
    return aggregate(['INDETERMINATE' if x=='FAIL' else x for x in states])


def validate(revision,ir,raw,source_sha256,provenance):
    require(0<len(raw)<=MAX_BYTES,'integrated quality evidence file limit')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','specimen_set_id','registrations','surface','hole_group','bore','functional'),'integrated quality evidence')
    require(data['schema_version']=='i2p-integrated-quality/1.0' and data['revision_sha256']==revision and data['units']=='mm','integrated revision, schema or units mismatch')
    sid=code(data['specimen_set_id'])
    require(all(k in ir for k in ('surface_plan','surface_model','gdt_plan','gdt_model','bore_plan','bore_model','material_plan','joinery_plan','joinery_model','tolerance_plan','fit_model')),'REVIEWED_INTEGRATED_QUALITY_PLANS_REQUIRED')
    payloads={k:data[k] for k in ('surface','hole_group','bore','functional')}
    for value in payloads.values():
        require(value is None or isinstance(value,dict) and value.get('specimen_set_id')==sid,'inspection specimen-set mismatch')
    fixed=identities(payloads)
    bounded=any((h['form_requirement'] or {}).get('zone_search') is not None for h in ir['bore_model']['targets'].values())
    reports={}
    for name,validator in (('surface',surface),('hole_group',gdt),('bore',radial if bounded else bore),('functional',functional)):
        value=payloads[name]
        if value is None:reports[name]=None;continue
        content=encode(value)
        reports[name]=validator.validate(revision,ir,content,hashlib.sha256(content).hexdigest(),provenance)
    parts={p['id'] for p in ir['nominal_geometry']['parts']};regs=data['registrations']
    require(isinstance(regs,dict) and set(regs)<=parts,'unknown registration part')
    sr=(reports['surface'] or {}).get('parts',{});br=(reports['bore'] or {}).get('holes',{});fr=(reports['functional'] or {}).get('connectors',{})
    registration_rows={pid:registration(pid,regs.get(pid),sr.get(pid),fixed.get(pid),payloads,ir) for pid in sorted(fixed)}
    require(set(regs)<=set(fixed),'registration without fixed datum evidence')
    base={r['hole_id']:r for r in (reports['hole_group'] or {}).get('holes',[])}
    holes={}
    for hid,target in sorted(ir['bore_model']['targets'].items()):
        use_bounded=(target['form_requirement'] or {}).get('zone_search') is not None
        holes[hid]={'part_id':target['part_id'],'form_status':form_status(br.get(hid,{}),use_bounded),
                    'form_method':'BOUNDED' if use_bounded else 'CANDIDATE',
                    'base_axis_status':base.get(hid,{}).get('status','INCOMPLETE')}

    per_part={}
    for pid in sorted(parts):
        states=[sr.get(pid,{}).get('status','INCOMPLETE')]
        if pid in ir['gdt_model']['frames']:
            reg=registration_rows.get(pid,{'status':'INCOMPLETE'});states.append(reg['status'])
            # Keep raw local findings visible, but only use datum-dependent form checks when registration passes.
            states.extend(h['form_status'] if reg['status']=='PASS' else 'INCOMPLETE' for h in holes.values() if h['part_id']==pid)
            # A base-axis observation is required for coverage, but its base-limit decision is diagnostic.
            if any(h['base_axis_status']=='INCOMPLETE' for h in holes.values() if h['part_id']==pid):states.append('INCOMPLETE')
        per_part[pid]={'status':aggregate(states),'surface_status':states[0],'datum_registration_status':registration_rows.get(pid,{}).get('status','NOT_RUN')}
    connectors={}
    for pin in ir['joinery_model']['connectors']:
        cid=pin['connector_id'];r=fr.get(cid,{});local=r.get('status','INCOMPLETE')
        registered=all(registration_rows.get(pid,{}).get('status')=='PASS' for pid in pin['part_ids'])
        connectors[cid]={'part_ids':pin['part_ids'],'hole_ids':pin['hole_ids'],'functional_status':local,'status':local if registered else 'INCOMPLETE','declared_design_fit_status':r.get('declared_design_fit_status','NOT_RUN'),'axial_measured_fit_status':'NOT_RUN'}
    complete=all(ir[k]['status']=='REQUIREMENTS_DECLARED' for k in ('surface_model','gdt_model','bore_model')) and ir['joinery_model']['status']=='NOMINAL_CONNECTIONS_COMPLETE'
    status=aggregate([*[r['status'] for r in per_part.values()],*[r['status'] for r in connectors.values()],*(['INCOMPLETE'] if any(v is None for v in reports.values()) or not connectors or not holes or not complete else [])])
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'specimen_set_id':sid,'inspection_status':status,
            'registrations':registration_rows,'parts':per_part,'holes':holes,'connectors':connectors,'subreports':reports,
            'bore_method':'PER_REVIEWED_HOLE','declared_design_fit_status':ir['fit_model']['status'],'base_axis_authority':'DIAGNOSTIC_ONLY_FUNCTIONAL_OPERATOR_CONTROLS_POSITION',
            'algorithms':[{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']}],
            'provenance':provenance,'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'integrated_quality_inspection','status':status if status in ('PASS','FAIL') else 'NOT_RUN','method':'Independent datum correspondence and existing guarded inspection calculations','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Integrated calculation status: '+status+'. Successful intake is not conformity.',
                        'Base-limit hole and bore axis results remain separate diagnostics; material-conditioned position uses the reviewed functional operator.',
                        'Registration checks paired observations, not the independently declared full-domain bound, physical datum or real seated pose. No axial fit or production release.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
