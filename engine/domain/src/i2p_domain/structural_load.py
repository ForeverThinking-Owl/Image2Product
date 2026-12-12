"""Reviewed revision-bound structural load-case screening, not physical qualification."""
import hashlib
import json
from .contracts import require, trim, length
from .material_plan import exact, known_text, normalize_material_plan
from .gdt import unique, invalid_number
from .joinery import build_joinery_model
from .fit import build_fit_model
from .assembly_feasibility import describe as static_descriptor, points
from i2p_math.structural_load import ALGORITHM, SCOPE as LOAD_SCOPE, BEAM_FIELDS, CAPACITY_FIELDS, MAX_SUPPORTS
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_structural_load_json'
MAX_BYTES=1024*1024
AUTHORITY='REVIEWED_DESIGN_LOAD_SCENARIO_NOT_MEASUREMENT'
SCOPE=('Reviewed ideal nominal cabinet, sourced mass and mechanical properties, declared full-span shelf/top loads and explicit point loads; '
       'exact panel-by-panel force and moment balance, source-declared joint allowable interaction, compression-only floor reactions, friction '
       'and support-polygon margin, conditional gross-section beam screening. Optional exact unique vertical reaction solve only; no stiffness or general load-sharing solve, panel buckling, '
       'racking, net sections, creep, impact, anchorage, actual load tests, normative compliance or production release.')


def describe():
    return {**static_descriptor(),'artifact_type':TYPE,
            'provider':{'id':'image2project.external_structural_load','version':'1.0.0','transport':'file_exchange'},
            'capability_id':'validation.dfm','units':'mm_N_kg_MPa','max_bytes':MAX_BYTES,'source_path':'inputs/external-structural-load.json',
            'output_path':'engineering/structural-load-scenario.json','output_kind':'reviewed_structural_load_scenario',
            'requires':'Complete reviewed material/joinery and declared fit model; sourced per-panel properties, joint capacities, support geometry and explicit load-case force ledgers'}


def sourced(row,fields,label):
    exact(row,(*fields,'source_locator','applicability'),label)
    return ({k:row[k] for k in fields}, {'source_locator':known_text(row['source_locator']),'applicability':known_text(row['applicability'])})


def checked_inputs(ir,data):
    require(all(k in ir for k in ('nominal_geometry','assembly','material_plan','joinery_plan','joinery_model','tolerance_plan','fit_model')),
            'REVIEWED_JOINERY_AND_TOLERANCE_REQUIRED')
    geometry=ir['nominal_geometry'];parts=geometry['parts']
    require(geometry['profile_id']=='frameless_open_equal_shelves' and 4<=len(parts)<=55,'unsupported structural cabinet profile')
    material=normalize_material_plan(parts,ir['material_plan']);require(material==ir['material_plan'],'reviewed material reconstruction mismatch')
    joint=build_joinery_model(geometry,ir['assembly'],material,ir['joinery_plan'])
    require(joint.pop('plan')==ir['joinery_plan'] and joint==ir['joinery_model'] and joint['status']=='NOMINAL_CONNECTIONS_COMPLETE','complete reviewed joinery reconstruction required')
    fit=build_fit_model(geometry,ir['joinery_plan'],joint,ir['tolerance_plan'])
    require(fit.pop('plan')==ir['tolerance_plan'] and fit==ir['fit_model'],'reviewed fit reconstruction mismatch')
    pins={p['connector_id']:p for p in joint['connectors']};holes={h['hole_id']:h for h in joint['holes']}
    exact(data['panel_properties'],[p['id'] for p in parts],'panel mechanical declaration inventory')
    exact(data['joint_capacities'],pins,'joint capacity inventory')
    panel_rows=[];joint_rows=[];source_rows={'panels':{},'joints':{},'supports':{},'load_cases':{}}
    for p in sorted(parts,key=lambda p:p['id']):
        pid=p['id'];m=material['panels'][pid];row=data['panel_properties'][pid]
        fields=('material_code','density_kg_m3','mass_kg','center_of_mass_mm','beam_mass_uniform','beam_properties')
        values,source=sourced(row,fields,'sourced panel properties')
        require(m is not None and values.pop('material_code')==m['code'],'panel mechanical material identity mismatch')
        required=p['role'] in ('top','fixed_shelf');bp=values['beam_properties']
        if bp is not None:
            require(required,'beam properties only for top or fixed shelf');exact(bp,BEAM_FIELDS,'beam properties')
        panel_rows.append({'id':pid,'origin_mm':points(p['origin_mm']),'size_mm':points(p['size_mm']),'beam_required':required,**values})
        source_rows['panels'][pid]={**source,'material_code':m['code']}
    for cid,pin in sorted(pins.items()):
        pids=pin['part_ids'];a,b=[holes[h] for h in pin['hole_ids']]
        require([a['part_id'],b['part_id']]==pids,'structural joint hole identity mismatch')
        raw=data['joint_capacities'][cid];cap=None
        if raw is not None:
            vals,source=sourced(raw,('hardware_item_id','capacity_basis',*CAPACITY_FIELDS),'sourced joint allowable')
            require(vals.pop('hardware_item_id')==pin['hardware_item_id'] and vals.pop('capacity_basis')=='DECLARED_ALLOWABLE_LINEAR_INTERACTION','joint allowable identity or interaction basis mismatch')
            cap=vals;source_rows['joints'][cid]={**source,'hardware_item_id':pin['hardware_item_id'],'capacity_basis':'DECLARED_ALLOWABLE_LINEAR_INTERACTION'}
        joint_rows.append({'id':cid,'part_ids':pids,'center_mm':points(pin['interface_center_mm']),
                           'from_to_direction':[str(-a['direction'][k]) for k in ('x','y','z')],'capacity':cap})
    supports=[];cases=[];rows=data['supports']
    require(isinstance(rows,list) and 3<=len(rows)<=MAX_SUPPORTS,'support declaration count')
    for row in rows:
        values,source=sourced(row,('id','part_id','point_mm','friction_coefficient','normal_allowable_N'),'sourced floor support')
        supports.append(values);source_rows['supports'][row['id']]=source
    rows=data['load_cases'];require(isinstance(rows,list) and 1<=len(rows)<=8,'load case declaration count')
    for row in rows:
        fields=('id','uniform_vertical_load_N','point_loads','joint_forces_on_from_N','support_reactions_N')
        values,source=sourced(row,(*fields,'solve_vertical_reactions') if 'solve_vertical_reactions' in row else fields,'sourced load case')
        cases.append(values);source_rows['load_cases'][row['id']]=source
    return {'parts':panel_rows,'joints':joint_rows,'supports':supports,'gravity_m_s2':data['gravity_m_s2'],
            'min_tipping_margin_mm':data['min_tipping_margin_mm'],'load_cases':cases},fit['status'],source_rows


def prepare_scenario(revision,ir,raw,source_sha256):
    require(0<len(raw)<=MAX_BYTES and hashlib.sha256(raw).hexdigest()==source_sha256,'structural load scenario size or digest mismatch')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','scenario_authority','review','gravity_m_s2','min_tipping_margin_mm',
                'panel_properties','joint_capacities','supports','load_cases','scenario_source_locator','scenario_applicability'),'structural load scenario')
    require(data['schema_version']=='i2p-structural-load/1.0' and data['revision_sha256']==revision and data['units']=='mm_N_kg_MPa' and data['scenario_authority']==AUTHORITY,'structural scenario identity or authority mismatch')
    review=data['review'];exact(review,('confirmed','user_answer'),'scenario review');answer=review['user_answer']
    require(review['confirmed'] is True and isinstance(answer,str) and trim(answer) and length(answer)<=4000,'actual explicit load scenario review required')
    locator=known_text(data['scenario_source_locator']);applicability=known_text(data['scenario_applicability'])
    inputs,fit_status,sources=checked_inputs(ir,data)
    return data,inputs,fit_status,sources,locator,applicability


def validate(revision,ir,raw,source_sha256,provenance):
    _,inputs,fit_status,sources,locator,applicability=prepare_scenario(revision,ir,raw,source_sha256)
    solved=execute_standard(ALGORITHM,inputs);require(solved.get('route')=='result','registered structural load calculation blocked')
    r=solved['result'];status=r['status']
    require(r['scope']==LOAD_SCOPE and status in ('PASS','FAIL','INCOMPLETE') and r['structural_qualification_status']=='NOT_RUN' and r['production_release']=='NONE','invalid structural load calculation result')
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'screening_status':status,
            'structural_qualification_status':'NOT_RUN','declared_design_fit_status':fit_status,'scenario_authority':AUTHORITY,
            'scenario_source_locator':locator,'scenario_applicability':applicability,'source_records':sources,'result':r,
            'algorithm':{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']},'provenance':provenance,
            'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'declared_structural_load_screen','status':status if status in ('PASS','FAIL') else 'NOT_RUN','method':'Exact rational statics, declared allowable interaction and conditional gross-section beam/floor checks','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Conditional screening status: '+status+'. Not structural qualification or a stiffness-compatible load distribution.',
                        'Mechanical properties, actual applicability, allowable capacities and load ledgers require sourced reviewed evidence; no material strength defaults.',
                        'Panel buckling, net sections, racking, stiffness compatibility, dynamic or time-dependent effects, anchorage and actual load tests are not assessed. Independent fit is retained.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
