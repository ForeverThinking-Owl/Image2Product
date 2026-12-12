"""Reviewed stiffness-compatible cabinet load redistribution and racking scenario."""
import hashlib
import json
from itertools import product
from .contracts import require, trim, length
from .material_plan import exact
from .gdt import unique, invalid_number
from . import structural_load as base
from .assembly_feasibility import points
from i2p_math.geometry.assembly_pose import vec, add
from i2p_math.geometry.assembly_translation import decimal_wire
from i2p_math.structural_stiffness import (ALGORITHM, SCOPE as MODEL_SCOPE, SHEAR_FIELDS, JOINT_FIELDS,
                                          SUPPORT_FIELDS, LIMIT_FIELDS, MAX_PARTS, MAX_JOINTS, MAX_SUPPORTS)
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_structural_stiffness_json'
MAX_BYTES=1024*1024
SCOPE=('Reviewed nominal cabinet; small-motion rigid-panel or uniform in-plane shear model, sourced point dowel and floor '
       'springs, exact stiffness-compatible forces, independent original load-path screening and derived vertical drift/diagonal gauges. '
       'No actual restraint, panel bending/normal strain, nonlinear contact, local or second-order stability, general FE model, '
       'physical load rating or production release.')


def describe():
    return {**base.describe(),'artifact_type':TYPE,
            'provider':{'id':'image2project.external_structural_stiffness','version':'1.0.0','transport':'file_exchange'},
            'max_bytes':MAX_BYTES,'source_path':'inputs/external-structural-stiffness.json',
            'output_path':'engineering/structural-stiffness-scenario.json','output_kind':'reviewed_structural_stiffness_scenario',
            'requires':'Reviewed cabinet load scenario with zero reaction placeholders; sourced panel compliance, dowel and support stiffness and response limits'}


def cabinet_gauges(ir,limits):
    """Derive fixed corner gauges from reviewed side and optional back geometry, not user geometry."""
    vertical={p['id']:p for p in ir['nominal_geometry']['parts'] if p['role'] in ('side','applied_back')}
    require(2<=len(vertical)<=3 and all(p in vertical and vertical[p]['role']=='side' for p in ('side-L','side-R')),'unsupported cabinet side inventory')
    boxes={pid:(vec(points(p['origin_mm'])),vec(points(p['size_mm']))) for pid,p in vertical.items()}
    result=[]
    def gauge(gid,kind,a,b,p,q,limit):
        result.append({'id':gid,'kind':kind,'from_part_id':a,'to_part_id':b,'from_point_mm':[decimal_wire(x) for x in p],
                       'to_point_mm':[decimal_wire(x) for x in q],'limit_mm':limits[limit]})
    for pid,(o,s) in sorted(boxes.items()):
        for i,j in product((0,1),repeat=2):
            p=(o[0]+i*s[0],o[1]+j*s[1],o[2]);q=(p[0],p[1],o[2]+s[2])
            gauge(pid+'-drift-'+str(i)+str(j),'VERTICAL_DRIFT',pid,pid,p,q,'max_panel_drift_mm')
    lo,ls=boxes['side-L'];ro,rs=boxes['side-R'];rh=add(ro,rs)
    require(lo[1:]==ro[1:] and ls[1:]==rs[1:] and lo[0]<ro[0],'inconsistent reviewed side geometry')
    for label,y in (('front',lo[1]),('rear-side-plane',lo[1]+ls[1])):
        gauge(label+'-diagonal-LR','DIAGONAL_CHANGE','side-L','side-R',(lo[0],y,lo[2]),(rh[0],y,rh[2]),'max_diagonal_change_mm')
        gauge(label+'-diagonal-RL','DIAGONAL_CHANGE','side-R','side-L',(rh[0],y,ro[2]),(lo[0],y,lo[2]+ls[2]),'max_diagonal_change_mm')
    return result


def sourced_models(ir,data,scenario,inputs):
    panels={p['id']:p for p in ir['nominal_geometry']['parts']};pins={p['connector_id']:p for p in ir['joinery_model']['connectors']}
    supports={s['id']:s for s in inputs['supports']}
    require(4<=len(panels)<=MAX_PARTS and 1<=len(pins)<=MAX_JOINTS and len(supports)<=MAX_SUPPORTS,'cabinet stiffness inventory limit')
    pc={};js={};ss={};sources={'panels':{},'joints':{},'supports':{}}
    exact(data['panel_compliance'],panels,'panel compliance inventory')
    for pid,row in sorted(data['panel_compliance'].items()):
        if row is None:pc[pid]=None;continue
        require(isinstance(row,dict),'panel compliance declaration required')
        rigid=row.get('model')=='RIGID_PANEL';fields=('model',) if rigid else SHEAR_FIELDS
        value,source=base.sourced(row,('material_code',*fields),'sourced panel compliance')
        code=value.pop('material_code');require(code==scenario['panel_properties'][pid]['material_code'],'panel compliance material identity mismatch')
        role=panels[pid]['role'];require(role in ('side','applied_back','bottom','top','fixed_shelf'),'unsupported compliance panel role')
        plane='yz' if role=='side' else 'xz' if role=='applied_back' else 'xy'
        require(rigid or value['plane']==plane,'panel shear plane differs from reviewed panel plane')
        pc[pid]=value;sources['panels'][pid]={**source,'material_code':code,'model':value['model']}
    exact(data['joint_stiffness'],pins,'joint stiffness inventory')
    for jid,row in sorted(data['joint_stiffness'].items()):
        if row is None:js[jid]=None;continue
        value,source=base.sourced(row,('hardware_item_id','stiffness_basis',*JOINT_FIELDS),'sourced joint stiffness')
        hardware=value.pop('hardware_item_id');basis=value.pop('stiffness_basis')
        require(hardware==pins[jid]['hardware_item_id'] and basis=='DECLARED_LINEAR_AXIAL_RADIAL_POINT_SPRING','joint stiffness identity or basis mismatch')
        js[jid]=value;sources['joints'][jid]={**source,'hardware_item_id':hardware,'stiffness_basis':basis}
    exact(data['support_stiffness'],supports,'support stiffness inventory')
    for sid,row in sorted(data['support_stiffness'].items()):
        if row is None:ss[sid]=None;continue
        value,source=base.sourced(row,('support_basis',*SUPPORT_FIELDS),'sourced floor spring')
        basis=value.pop('support_basis');require(basis=='DECLARED_ZERO_PRELOAD_LINEAR_FLOOR_SPRING','unsupported floor spring basis')
        ss[sid]=value;sources['supports'][sid]={**source,'support_basis':basis}
    limits,source=base.sourced(data['response_limits'],(*LIMIT_FIELDS,'max_panel_drift_mm','max_diagonal_change_mm'),'sourced response limits')
    sources['response_limits']=source;gauges=cabinet_gauges(ir,limits)
    return {**inputs,'panel_compliance':pc,'joint_stiffness':js,'support_stiffness':ss,
            'limits':{k:limits[k] for k in LIMIT_FIELDS},'gauges':gauges},sources


def validate(revision,ir,raw,source_sha256,provenance):
    require(0<len(raw)<=MAX_BYTES and hashlib.sha256(raw).hexdigest()==source_sha256,'stiffness scenario size or digest mismatch')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','scenario_authority','review','load_scenario',
                'panel_compliance','joint_stiffness','support_stiffness','response_limits'),'cabinet stiffness scenario')
    require(data['schema_version']=='i2p-structural-stiffness/1.0' and data['revision_sha256']==revision and data['units']=='mm_N_kg_MPa' and
            data['scenario_authority']==base.AUTHORITY,'stiffness scenario identity or authority mismatch')
    review=data['review'];exact(review,('confirmed','user_answer'),'stiffness review');answer=review['user_answer']
    require(review['confirmed'] is True and isinstance(answer,str) and trim(answer) and length(answer)<=4000,'actual explicit stiffness review required')
    child=data['load_scenario'];require(isinstance(child,dict),'embedded reviewed load scenario required')
    encoded=json.dumps(child,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf-8');child_sha=hashlib.sha256(encoded).hexdigest()
    scenario,inputs,fit,sources,locator,applicability=base.prepare_scenario(revision,ir,encoded,child_sha)
    inputs,stiffness_sources=sourced_models(ir,data,scenario,inputs)
    solved=execute_standard(ALGORITHM,inputs);require(solved.get('route')=='result','registered stiffness calculation blocked')
    r=solved['result'];status=r['status']
    require(r['scope']==MODEL_SCOPE and status in ('PASS','FAIL','INCOMPLETE') and r['production_release']=='NONE' and r['structural_qualification_status']=='NOT_RUN','invalid stiffness result')
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'screening_status':status,
            'structural_qualification_status':'NOT_RUN','declared_design_fit_status':fit,'scenario_authority':base.AUTHORITY,
            'load_scenario_canonical_sha256':child_sha,'scenario_source_locator':locator,'scenario_applicability':applicability,
            'load_source_records':sources,'stiffness_source_records':stiffness_sources,'derived_racking_gauges':inputs['gauges'],'result':r,
            'algorithm':{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']},'provenance':provenance,'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'declared_stiffness_racking_screen','status':status if status in ('PASS','FAIL') else 'NOT_RUN','method':'Exact linear spring/shear stiffness, redistributed statics and first-order gauge checks','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Conditional screening status: '+status+'. Not a rated load, general finite-element model or physical qualification.',
                        'Zero-preload bilateral point springs require sourced applicability. Missing stiffness, mechanisms and arithmetic limits remain unresolved; uplift/sliding and out-of-range trial responses are not accepted.',
                        'Racking gauges are first-order displacements, not a complete cabinet strength or deformation simulation. Separate panel bending and vertical-strength model applicability, actual restraint, local and nonlinear stability and physical evidence remain necessary.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
