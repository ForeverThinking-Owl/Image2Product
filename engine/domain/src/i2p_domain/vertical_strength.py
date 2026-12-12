"""Reviewed vertical panel extension; preserve the complete existing structural load report."""
import hashlib
import json
from .contracts import require, trim, length
from .material_plan import exact, known_text
from .gdt import unique, invalid_number
from . import structural_load as base
from .assembly_feasibility import points
from i2p_math.vertical_strength import ALGORITHM, SCOPE as MEMBER_SCOPE, PROPERTIES, properties, force
from i2p_math.structural_load import scalar, aggregate
from i2p_math.geometry.assembly_pose import vec, add, mul, rational
from fractions import Fraction as F
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_vertical_panel_strength_json'
MAX_BYTES=1024*1024
SCOPE=('Reviewed structural load scenario with vertical side/back gross-section first-order normal stresses, axial end shortening '
       'and guarded ideal elastic Euler references about both axes; no eccentric compression stability approval, local/plate buckling, '
       'racking, restraint verification, net sections, time-dependent response, physical load test or production release.')


def describe():
    return {**base.describe(),'artifact_type':TYPE,
            'provider':{'id':'image2project.external_vertical_panel_strength','version':'1.0.0','transport':'file_exchange'},
            'max_bytes':MAX_BYTES,'source_path':'inputs/external-vertical-panel-strength.json',
            'output_path':'engineering/vertical-panel-strength-scenario.json','output_kind':'reviewed_vertical_panel_strength_scenario',
            'requires':'Current reviewed structural load scenario and sourced longitudinal allowables, elastic limits, effective lengths and uniform mass applicability for each side/back panel'}


def signed_vector(values,sign):
    return [rational(sign*force(v)) for v in values]


def check_members(ir,scenario,declared,base_report):
    nominal={p['id']:p for p in ir['nominal_geometry']['parts'] if p['role'] in ('side','applied_back')}
    require(2<=len(nominal)<=3,'unsupported vertical panel inventory');exact(declared,nominal,'vertical panel property inventory')
    sources={};props={}
    for pid,row in sorted(declared.items()):
        if row is None:props[pid]=None;continue
        values,source=base.sourced(row,('material_code','uniform_mass',*PROPERTIES),'sourced vertical member properties')
        require(values.pop('material_code')==scenario['panel_properties'][pid]['material_code'],'vertical member material identity mismatch')
        uniform=values.pop('uniform_mass');require(type(uniform) is bool,'explicit uniform mass declaration required')
        properties(values);props[pid]=(uniform,values);sources[pid]=source
    pins=ir['joinery_model']['connectors'];supports=scenario['supports'];g=scalar(scenario['gravity_m_s2'],positive=True,high=100)
    cases={}
    for c in sorted(scenario['load_cases'],key=lambda x:x['id']):
        cid=c['id'];old=base_report['result']['load_cases'][cid];rows={}
        for pid,p in sorted(nominal.items()):
            prop=props[pid];m=scenario['panel_properties'][pid];o=points(p['origin_mm']);s=points(p['size_mm'])
            if prop is None or not prop[0] or vec(m['center_of_mass_mm'])!=add(vec(o),mul(vec(s),F(1,2))):
                rows[pid]={'status':'INCOMPLETE','reason':'MISSING_PROPERTIES_OR_UNSUPPORTED_UNIFORM_MASS'};continue
            if old.get('parts',{}).get(pid,{}).get('equilibrium_status')!='PASS':
                rows[pid]={'status':'INCOMPLETE','reason':'UNRESOLVED_OR_UNBALANCED_LOAD_LEDGER'};continue
            forces=[{'point_mm':row['point_mm'],'force_N':row['force_N']} for row in c['point_loads'] if row['part_id']==pid]
            for pin in pins:
                if pid in pin['part_ids']:
                    f=old['joints'][pin['connector_id']]['force_on_from_N']
                    forces.append({'point_mm':points(pin['interface_center_mm']),'force_N':signed_vector(f,1 if pid==pin['part_ids'][0] else -1)})
            for support in supports:
                if support['part_id']==pid:
                    forces.append({'point_mm':support['point_mm'],'force_N':old['supports'][support['id']]['reaction_N']})
            # The old face guard permits tiny nominal deviations. Do not snap a load point to force acceptance.
            origin,size=vec(o),vec(s)
            if any(not all(a<=v<=a+b for v,a,b in zip(vec(row['point_mm']),origin,size)) for row in forces):
                rows[pid]={'status':'INCOMPLETE','reason':'LOAD_POINT_OUTSIDE_EXACT_SECTION_DOMAIN'};continue
            solved=execute_standard(ALGORITHM,{'origin_mm':o,'size_mm':s,'uniform_self_weight_N':rational(scalar(m['mass_kg'],positive=True,high=1000000)*g),
                                               'point_forces':forces,'properties':prop[1]})
            require(solved.get('route')=='result','registered vertical member calculation blocked');r=solved['result']
            require(r['scope']==MEMBER_SCOPE and r['status'] in ('PASS','FAIL','INCOMPLETE') and r['production_release']=='NONE' and r['structural_qualification_status']=='NOT_RUN','invalid vertical member result')
            rows[pid]=r
        cases[cid]={'status':aggregate([r['status'] for r in rows.values()]),'members':rows}
    return aggregate([r['status'] for r in cases.values()]),cases,sources


def validate(revision,ir,raw,source_sha256,provenance):
    require(0<len(raw)<=MAX_BYTES and hashlib.sha256(raw).hexdigest()==source_sha256,'vertical panel scenario size or digest mismatch')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','scenario_authority','review','load_scenario','vertical_panel_properties'),'vertical panel scenario')
    require(data['schema_version']=='i2p-vertical-panel-strength/1.0' and data['revision_sha256']==revision and data['units']=='mm_N_kg_MPa' and data['scenario_authority']==base.AUTHORITY,'vertical panel scenario identity or authority mismatch')
    review=data['review'];exact(review,('confirmed','user_answer'),'vertical panel review');answer=review['user_answer']
    require(review['confirmed'] is True and isinstance(answer,str) and trim(answer) and length(answer)<=4000,'actual explicit vertical member review required')
    scenario=data['load_scenario'];require(isinstance(scenario,dict),'embedded reviewed load scenario required')
    child=json.dumps(scenario,ensure_ascii=True,sort_keys=True,separators=(',',':')).encode('ascii')
    report=base.validate(revision,ir,child,hashlib.sha256(child).hexdigest(),provenance)
    member_status,cases,sources=check_members(ir,scenario,data['vertical_panel_properties'],report)
    status=aggregate([report['screening_status'],member_status])
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'screening_status':status,
            'vertical_member_status':member_status,'structural_qualification_status':'NOT_RUN','declared_design_fit_status':report['declared_design_fit_status'],
            'scenario_authority':base.AUTHORITY,'source_records':sources,'load_report':report,'vertical_load_cases':cases,
            'algorithm':{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']},'provenance':provenance,'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'declared_extended_structural_screen','status':status if status in ('PASS','FAIL') else 'NOT_RUN','method':'Existing load path screen plus exact vertical gross-section and ideal Euler references','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Conditional screening status: '+status+'. No load rating or structural qualification.',
                        'Effective lengths, uniform mass and mechanical allowables require actual source and restraint applicability; no inferred bracing.',
                        'Euler references use peak compressive demand; eccentric compression, local/plate buckling, racking, net sections and physical response remain unqualified.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
