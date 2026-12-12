"""Reviewed bounded coaxial translation search; no change to Product IR."""
import hashlib
import json
from .contracts import require, trim, length
from .material_plan import exact, known_text
from .gdt import unique, invalid_number
from .assembly_feasibility import describe as static_descriptor, checked_inputs
from i2p_math.geometry.assembly_translation import ALGORITHM, SCOPE as SEARCH_SCOPE
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_coaxial_translation_search_json'
MAX_BYTES=512*1024
SCOPE=('Reviewed fixed-dimension ideal cabinet and explicit bounded translation domains, identity rotations and exact coaxial '
       'opposed bore axes. Exact independent difference constraints, negative-cycle certificates and finite static witnesses. '
       'Collision constraints are not solved globally. No arbitrary pose infeasibility, physical measurement, tolerance-domain '
       'fit, insertion motion, tooling, loading or production release.')


def describe():
    return {**static_descriptor(),'artifact_type':TYPE,
            'provider':{'id':'image2project.external_coaxial_translation','version':'1.0.0','transport':'file_exchange'},
            'max_bytes':MAX_BYTES,'source_path':'inputs/external-coaxial-translation.json',
            'output_path':'engineering/coaxial-translation-scenario.json','output_kind':'reviewed_coaxial_translation_scenario',
            'requires':'Complete reviewed material/joinery and resolved tolerance inputs; explicit reviewed dimension and bounded translation domains'}


def validate(revision,ir,raw,source_sha256,provenance):
    require(0<len(raw)<=MAX_BYTES and hashlib.sha256(raw).hexdigest()==source_sha256,'translation scenario size or digest mismatch')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','scenario_authority','review','dimensions','anchor_part_id',
                'translation_bounds_mm','domain_source_locator','domain_applicability'),'coaxial translation scenario')
    require(data['schema_version']=='i2p-coaxial-translation-search/1.0' and data['revision_sha256']==revision and data['units']=='mm' and
            data['scenario_authority']=='REVIEWED_DESIGN_SCENARIO_NOT_MEASUREMENT','translation scenario identity or authority mismatch')
    review=data['review'];exact(review,('confirmed','user_answer'),'scenario review');answer=review['user_answer']
    require(review['confirmed'] is True and isinstance(answer,str) and trim(answer) and length(answer)<=4000,'actual explicit scenario review required')
    locator=known_text(data['domain_source_locator']);applicability=known_text(data['domain_applicability'])
    # Reuse the static scenario reconstruction without introducing another nominal dimension model.
    inputs,fit_status=checked_inputs(ir,{**data,'candidates':None})
    inputs.pop('candidates');inputs['translation_bounds_mm']=data['translation_bounds_mm']
    solved=execute_standard(ALGORITHM,inputs);require(solved.get('route')=='result','registered translation search blocked')
    r=solved['result'];status=r['status'];linear=r['linear_constraint_status']
    require(r['search_scope']==SEARCH_SCOPE and status in ('PASS','INDETERMINATE') and linear in ('PASS','FAIL'),'invalid translation search result')
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'scenario_status':status,
            'linear_constraint_status':linear,'declared_design_fit_status':fit_status,'scenario_authority':data['scenario_authority'],
            'domain_source_locator':locator,'domain_applicability':applicability,'result':r,
            'algorithm':{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']},'provenance':provenance,
            'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'restricted_coaxial_linear_constraints','status':linear,'method':'Exact difference constraints and negative-cycle detection','scope':SCOPE},
                      {'id':'generated_static_assembly_witness','status':'PASS' if status=='PASS' else 'NOT_RUN','method':'Existing seated cylinder and box verification on generated finite candidates','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Scenario status: '+status+'. Restricted linear constraint status: '+linear+'.',
                        'A negative cycle or dimension contradiction excludes only the fixed-rotation exact-coaxial declared translation domain.',
                        'A feasible linear graph is not a collision-free pose; no static witness does not prove general assembly infeasibility.',
                        'Independent worst-case fit, measured quality, assembly motion and production authorization remain separate.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
