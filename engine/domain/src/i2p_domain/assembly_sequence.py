"""Revision-bound bounded assembly order/path search and workspace envelopes."""
import hashlib
import json
from .contracts import require, trim, length
from .material_plan import exact, known_text
from .gdt import unique, invalid_number
from .assembly_feasibility import describe as static_descriptor, checked_inputs
from .assembly_motion import STAGING
from i2p_math.geometry.assembly_sequence import ALGORITHM, SCOPE as SEARCH_SCOPE, MAX_FIXTURES, MAX_TOOLS, TOOL_FIELDS
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_assembly_sequence_search_json'
MAX_BYTES=512*1024
SEARCH_FIELDS=('initial_translations_mm','final_translations_mm','route_policy','precedence','workspace_mm','max_search_checks')
SCOPE=('Reviewed fixed-dimensional ideal cabinet; all panels staged, dowels preinstalled; bounded direct and monotone '
       'axis-order single-panel route search with declared precedence, stationary tool checkpoints, and conservative workspace/fixture '
       'envelopes. No arbitrary path/rotation search, moving fixtures, pin installation, tool actuation, grip/force, human access, '
       'measured assembly or production release.')


def describe():
    return {**static_descriptor(),'artifact_type':TYPE,
            'provider':{'id':'image2project.external_assembly_sequence','version':'1.0.0','transport':'file_exchange'},
            'max_bytes':MAX_BYTES,'source_path':'inputs/external-assembly-sequence.json',
            'output_path':'engineering/assembly-sequence-scenario.json','output_kind':'reviewed_assembly_sequence_scenario',
            'requires':'Reviewed complete joinery and resolved tolerances; ideal dimensions, staged and final translations, sourced workspace/fixture inventory, precedence and declared tool envelopes'}


def sourced_rows(rows,fields,maximum,label):
    require(isinstance(rows,list) and len(rows)<=maximum,label+' limit')
    sources=[];values=[]
    for row in rows:
        exact(row,(*fields,'source_locator','applicability'),label)
        sources.append({'id':row['id'],'source_locator':known_text(row['source_locator']),'applicability':known_text(row['applicability'])})
        values.append({k:row[k] for k in fields})
    return values,sources


def validate(revision,ir,raw,source_sha256,provenance):
    require(0<len(raw)<=MAX_BYTES and hashlib.sha256(raw).hexdigest()==source_sha256,'assembly sequence scenario size or digest mismatch')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','scenario_authority','review','dimensions','anchor_part_id','staging_model',
                *SEARCH_FIELDS,'fixtures','tool_access','sequence_source_locator','sequence_applicability',
                'workspace_source_locator','workspace_applicability'),'assembly sequence scenario')
    require(data['schema_version']=='i2p-assembly-sequence-search/1.0' and data['revision_sha256']==revision and data['units']=='mm' and
            data['scenario_authority']=='REVIEWED_DESIGN_SCENARIO_NOT_MEASUREMENT' and data['staging_model']==STAGING,'assembly sequence identity or authority mismatch')
    review=data['review'];exact(review,('confirmed','user_answer'),'scenario review');answer=review['user_answer']
    require(review['confirmed'] is True and isinstance(answer,str) and trim(answer) and length(answer)<=4000,'actual explicit scenario review required')
    sources={k:known_text(data[k]) for k in ('sequence_source_locator','sequence_applicability','workspace_source_locator','workspace_applicability')}
    fixtures,fixture_sources=sourced_rows(data['fixtures'],('id','origin_mm','size_mm'),MAX_FIXTURES,'sourced fixture envelope')
    tools,tool_sources=sourced_rows(data['tool_access'],TOOL_FIELDS,MAX_TOOLS,'sourced tool envelope')
    inputs,fit_status=checked_inputs(ir,{**data,'candidates':None});inputs.pop('candidates')
    inputs.update({k:data[k] for k in SEARCH_FIELDS},fixtures=fixtures,tool_access=tools)
    solved=execute_standard(ALGORITHM,inputs);require(solved.get('route')=='result','registered assembly sequence search blocked')
    r=solved['result'];status=r['status'];search=r['search_status'];motion=r['motion_status'];access=r['tool_access_status'];environment=r['workspace_fixture_status'];seated=r['final_static_status'];endpoint=r['endpoint_status']
    require(r['search_scope']==SEARCH_SCOPE and status in ('PASS','INDETERMINATE') and search in
            ('WITNESS_FOUND','DECLARED_ROUTE_FAMILY_EXHAUSTED','SEARCH_BUDGET_EXHAUSTED','ENDPOINT_NOT_CERTIFIED') and
            motion in ('PASS','INDETERMINATE') and access in ('PASS','INDETERMINATE','NOT_RUN') and environment in ('PASS','INDETERMINATE') and
            seated in ('PASS','FAIL','INDETERMINATE') and endpoint in ('PASS','FAIL','INDETERMINATE'),'invalid assembly sequence calculation result')
    require((r['witness'] is not None)==(search=='WITNESS_FOUND') and (motion=='PASS')==(search=='WITNESS_FOUND') and
            (environment=='PASS')==(search=='WITNESS_FOUND') and
            (status=='PASS')==(search=='WITNESS_FOUND' and access=='PASS' and seated=='PASS' and endpoint=='PASS'),'inconsistent assembly sequence witness status')
    def check(value):return value if value in ('PASS','FAIL') else 'NOT_RUN'
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'scenario_status':status,
            'search_status':search,'endpoint_status':endpoint,'motion_status':motion,'tool_access_status':access,
            'workspace_fixture_status':environment,'final_static_status':seated,'declared_design_fit_status':fit_status,
            'scenario_authority':data['scenario_authority'],'staging_model':STAGING,**sources,'fixture_sources':fixture_sources,'tool_sources':tool_sources,'result':r,
            'algorithm':{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']},'provenance':provenance,
            'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'fixed_endpoint_criteria','status':check(endpoint),'method':'Existing initial motion and final static certificates, workspace and listed endpoint tools','scope':SCOPE},
                      {'id':'generated_continuous_assembly_witness','status':check(motion),'method':'Bounded order and route search; exact swept intervals and receiving-bore certificates','scope':SCOPE},
                      {'id':'declared_workspace_fixture_clearance','status':check(environment),'method':'Closed workspace containment and continuous bounding-envelope separation','scope':SCOPE},
                      {'id':'declared_tool_envelope_access','status':check(access),'method':'Normal approach and reverse at declared stationary checkpoints','scope':SCOPE},
                      {'id':'final_seated_assembly','status':check(seated),'method':'Existing static candidate certificate','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Scenario status: '+status+'. Search termination: '+search+'.',
                        'No witness, including exhausted finite route family, is not proof of general assembly infeasibility.',
                        'Workspace, fixture, staging and tool envelopes are reviewed declarations; overlaps are conservative unresolved criteria. No physical clearance or motion outside the declared model is established.',
                        'Tool checks cover only listed accesses; no tools means NOT_RUN. Worst-case design fit, actual measurements and manufacturing approval remain separate.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
