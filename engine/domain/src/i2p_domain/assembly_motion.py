"""Revision-bound reviewed motion and declared tool envelope scenario."""
import hashlib
import json
from .contracts import require, trim, length
from .material_plan import exact, known_text
from .gdt import unique, invalid_number
from .assembly_feasibility import describe as static_descriptor, checked_inputs
from i2p_math.geometry.assembly_motion import ALGORITHM, SCOPE as MOTION_SCOPE, MAX_TOOLS
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_assembly_motion_json'
MAX_BYTES=512*1024
STAGING='ALL_PANELS_STAGED_DOWELS_PREINSTALLED_FROM_SIDE'
SCOPE=('Reviewed fixed-dimensional ideal cabinet, fixed orientations and explicitly staged panels with dowels fixed in their '
       'from-side bores; continuous single-panel straight translations, conservative pin/bore and envelope certificates, '
       'declared tool box normal approaches at stationary checkpoints. No pin installation path, general path search, '
       'fixture/workspace, grip, actuation, force, human access, measured assembly or production release.')


def describe():
    return {**static_descriptor(),'artifact_type':TYPE,
            'provider':{'id':'image2project.external_assembly_motion','version':'1.0.0','transport':'file_exchange'},
            'max_bytes':MAX_BYTES,'source_path':'inputs/external-assembly-motion.json',
            'output_path':'engineering/assembly-motion-scenario.json','output_kind':'reviewed_assembly_motion_scenario',
            'requires':'Complete reviewed joinery and resolved tolerances; reviewed ideal dimensions, initial staging, ordered paths and sourced tool envelopes'}


def validate(revision,ir,raw,source_sha256,provenance):
    require(0<len(raw)<=MAX_BYTES and hashlib.sha256(raw).hexdigest()==source_sha256,'motion scenario size or digest mismatch')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','scenario_authority','review','dimensions','anchor_part_id',
                'staging_model','initial_translations_mm','steps','tool_access','sequence_source_locator','sequence_applicability'),'assembly motion scenario')
    require(data['schema_version']=='i2p-assembly-motion/1.0' and data['revision_sha256']==revision and data['units']=='mm' and
            data['scenario_authority']=='REVIEWED_DESIGN_SCENARIO_NOT_MEASUREMENT' and data['staging_model']==STAGING,'motion scenario identity or authority mismatch')
    review=data['review'];exact(review,('confirmed','user_answer'),'scenario review');answer=review['user_answer']
    require(review['confirmed'] is True and isinstance(answer,str) and trim(answer) and length(answer)<=4000,'actual explicit scenario review required')
    locator=known_text(data['sequence_source_locator']);applicability=known_text(data['sequence_applicability'])
    inputs,fit_status=checked_inputs(ir,{**data,'candidates':None});inputs.pop('candidates')
    fields=('id','checkpoint','part_id','face_axis','face_side','target_mm','envelope_size_mm','approach_mm')
    tools=data['tool_access'];require(isinstance(tools,list) and len(tools)<=MAX_TOOLS,'tool access limit');sources=[];math_tools=[]
    for row in tools:
        exact(row,(*fields,'source_locator','applicability'),'sourced tool envelope')
        sources.append({'id':row['id'],'source_locator':known_text(row['source_locator']),'applicability':known_text(row['applicability'])})
        math_tools.append({k:row[k] for k in fields})
    inputs.update(initial_translations_mm=data['initial_translations_mm'],steps=data['steps'],tool_access=math_tools)
    solved=execute_standard(ALGORITHM,inputs);require(solved.get('route')=='result','registered motion calculation blocked')
    r=solved['result'];status=r['status'];motion=r['motion_status'];access=r['tool_access_status'];seated=r['final_static_status']
    require(r['search_scope']==MOTION_SCOPE and all(x in ('PASS','FAIL','INDETERMINATE') for x in (status,motion,seated)) and access in ('PASS','INDETERMINATE','NOT_RUN'),'invalid motion calculation result')
    def check(value):return value if value in ('PASS','FAIL') else 'NOT_RUN'
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'scenario_status':status,
            'motion_status':motion,'tool_access_status':access,'final_static_status':seated,'declared_design_fit_status':fit_status,
            'scenario_authority':data['scenario_authority'],'staging_model':STAGING,'sequence_source_locator':locator,
            'sequence_applicability':applicability,'tool_sources':sources,'result':r,
            'algorithm':{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']},'provenance':provenance,
            'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'continuous_assembly_motion','status':check(motion),'method':'Exact relative swept box intervals and parallel receiving bore bounds','scope':SCOPE},
                      {'id':'declared_tool_envelope_access','status':check(access),'method':'Continuous normal approach and reverse with stationary inventory','scope':SCOPE},
                      {'id':'final_seated_assembly','status':check(seated),'method':'Existing static candidate certificate','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Scenario status: '+status+'. Conditional reviewed paths and declared tool envelopes only.',
                        'Preinstalled pins, staging, work points and bounding volumes are declared design inputs; no actual installation, force or fixture qualification.',
                        'An overlapping pin/tool envelope is unresolved, not proven actual collision. Panel box failure is a model-criterion failure. Other paths are not evaluated.',
                        'Tool checks cover only listed accesses; no tools means NOT_RUN. Worst-case fit and physical measurements remain separate.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
