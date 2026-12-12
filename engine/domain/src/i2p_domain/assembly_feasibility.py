"""Revision-bound declared static assembly scenarios, not measurement or release."""
import hashlib
import json
from decimal import Decimal, localcontext
from .contracts import require, trim, length
from .material_plan import exact, known_text
from .gdt import unique, invalid_number
from .joinery import build_joinery_model
from .fit import build_fit_model, actual, band
from i2p_math.tolerance import mm, decimal_text
from i2p_math.geometry.assembly_pose import ALGORITHM, MAX_PARTS, MAX_JOINTS, MAX_CANDIDATES, JOINT_SIZES, JOINT_MINIMA
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_static_assembly_feasibility_json'
MAX_BYTES=512*1024
AXES=('x','y','z')
SCOPE=('Reviewed fixed-dimension nominal panel boxes and declared ideal dowel/bore size scenarios within reviewed fit intervals; '
       'one common rigid pose per panel, exact finite candidate checks and conservative seated radial and static envelope certificates. '
       'No measured conformity, full tolerance-domain proof, general continuous pose solver, assembly path, deformation, tooling, '
       'load, process qualification or production release.')


def describe():
    return {'artifact_type':TYPE,'tool':'i2p_external_artifact_import',
            'provider':{'id':'image2project.external_static_assembly','version':'1.0.0','transport':'file_exchange'},
            'capability_id':'geometry.assembly','profile_id':'frameless_open_equal_shelves','max_bytes':MAX_BYTES,
            'input_directory':'work/external','filename_pattern':r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.json$',
            'source_path':'inputs/external-static-assembly.json','output_path':'engineering/static-assembly-scenario.json',
            'output_kind':'reviewed_static_assembly_scenario','output_authority':'ENGINEERING_DRAFT','units':'mm',
            'requires':'Complete reviewed material/joinery and resolved tolerance inputs; explicit reviewed dimension and shared pose candidates',
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def dec(value):
    return decimal_text(Decimal(str(value)))


def absolute_interval(record):
    return mm(record['lower_mm']),mm(record['upper_mm'])


def points(record):
    return [dec(record[k]) for k in AXES]


def snapped_entry(hole,part):
    point=[Decimal(str(hole['entry_mm'][k])) for k in AXES]
    direction=[hole['direction'][k] for k in AXES]
    require(sum(abs(x) for x in direction)==1 and all(x in (-1,0,1) for x in direction),'invalid reviewed hole direction')
    i=next(i for i,x in enumerate(direction) if x)
    plane=Decimal(str(part['origin_mm'][AXES[i]]))+(Decimal(str(part['size_mm'][AXES[i]])) if direction[i]<0 else 0)
    require(abs(point[i]-plane)<=Decimal('0.0000001'),'reviewed entry differs from panel plane')
    point[i]=plane
    return [decimal_text(x) for x in point],[dec(x) for x in direction]


def checked_inputs(ir,data):
    require(all(k in ir for k in ('nominal_geometry','assembly','material_plan','joinery_plan','joinery_model','tolerance_plan','fit_model')),
            'REVIEWED_JOINERY_AND_TOLERANCE_REQUIRED')
    geometry=ir['nominal_geometry'];joint=build_joinery_model(geometry,ir['assembly'],ir['material_plan'],ir['joinery_plan'])
    require(joint.pop('plan')==ir['joinery_plan'] and joint==ir['joinery_model'],'reviewed joinery reconstruction mismatch')
    fit=build_fit_model(geometry,ir['joinery_plan'],joint,ir['tolerance_plan'])
    require(fit.pop('plan')==ir['tolerance_plan'] and fit==ir['fit_model'],'reviewed tolerance reconstruction mismatch')
    parts={p['id']:p for p in geometry['parts']};pins={p['connector_id']:p for p in joint['connectors']};holes={h['hole_id']:h for h in joint['holes']}
    require(joint['status']=='NOMINAL_CONNECTIONS_COMPLETE' and 4<=len(parts)<=MAX_PARTS and 1<=len(pins)<=MAX_JOINTS,'complete reviewed joinery within static assembly limits required')
    require(fit['evaluated_count']==len(pins) and not fit['missing_connector_ids'],'resolved tolerance inputs required for every connector')
    rows={r['connector_id']:r for r in fit['results']};specs={(r['from'],r['to']):r['spec'] for r in ir['tolerance_plan']['contacts']}
    require(set(rows)==set(pins),'reviewed fit connector inventory mismatch')
    exact(data['dimensions'],pins,'one declared dimensional scenario per reviewed connector')
    result=[]
    with localcontext() as ctx:
        ctx.prec=64
        for cid,pin in sorted(pins.items()):
            s=data['dimensions'][cid];exact(s,(*JOINT_SIZES,'max_entry_offset_mm','max_axis_sine_squared','source_locator','applicability'),'assembly dimensions')
            known_text(s['source_locator']);known_text(s['applicability']);pids=pin['part_ids'];a,b=[holes[h] for h in pin['hole_ids']]
            require([a['part_id'],b['part_id']]==pids,'reviewed hole identity mismatch')
            f=rows[cid];tol=specs[tuple(pids)];spec=ir['joinery_plan']['connector_specs'][pin['hardware_item_id']]
            for key in JOINT_SIZES:
                x=mm(s[key]);field=key[:-3]
                require(x>0,'positive scenario dimension required')
                lo,hi=(actual(pin['embed_mm'][pids[0]],band(tol['from_embed'])) if field=='from_embed' else absolute_interval(f['input_intervals_mm'][field]))
                require(lo<=x<=hi,'scenario dimension outside reviewed interval: '+cid+' '+key)
            for pid,side in zip(pids,('from','to')):
                lo,hi=absolute_interval(f['input_intervals_mm'][side+'_stock_span']);span=Decimal(str(parts[pid]['size_mm'][pin['axis']]))
                require(lo<=span<=hi,'nominal stock span outside reviewed interval')
            # A tilted case uses an independently declared entry offset criterion, no looser than the existing parallel model's offset bound.
            require(0<=mm(s['max_entry_offset_mm'])<=mm(tol['max_relative_axis_offset_mm']),'scenario entry offset limit exceeds reviewed parallel-model bound')
            g0,g1=band(tol['face_gap']);g0=max(Decimal(0),g0);g1=min(g1,mm(tol['max_face_gap_mm']))
            require(g0<=g1,'no nonnegative gap inside reviewed face gap limits')
            pa,ua=snapped_entry(a,parts[pids[0]]);pb,ub=snapped_entry(b,parts[pids[1]])
            result.append({'id':cid,'part_ids':pids,'from_entry_mm':pa,'to_entry_mm':pb,'from_direction':ua,'to_direction':ub,
                           **{k:s[k] for k in (*JOINT_SIZES,'max_entry_offset_mm','max_axis_sine_squared')},**{k:spec[k] for k in JOINT_MINIMA},
                           'gap_limits_mm':[decimal_text(g0),decimal_text(g1)],
                           **{side+'_clearance_limits_mm':[decimal_text(v) for v in band(tol[side+'_clearance_limits'])] for side in ('from','to')}})
    return {'parts':[{'id':pid,'origin_mm':points(p['origin_mm']),'size_mm':points(p['size_mm'])} for pid,p in sorted(parts.items())],
            'joints':result,'anchor_part_id':data['anchor_part_id'],'candidates':data['candidates']},fit['status']


def validate(revision,ir,raw,source_sha256,provenance):
    require(0<len(raw)<=MAX_BYTES and hashlib.sha256(raw).hexdigest()==source_sha256,'static assembly scenario size or digest mismatch')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','scenario_authority','review','dimensions','anchor_part_id','candidates'),'static assembly scenario')
    require(data['schema_version']=='i2p-static-assembly/1.0' and data['revision_sha256']==revision and data['units']=='mm' and
            data['scenario_authority']=='REVIEWED_DESIGN_SCENARIO_NOT_MEASUREMENT','static assembly scenario identity or authority mismatch')
    review=data['review'];exact(review,('confirmed','user_answer'),'scenario review');answer=review['user_answer']
    require(review['confirmed'] is True and isinstance(answer,str) and trim(answer) and length(answer)<=4000,'actual explicit scenario review required')
    inputs,fit_status=checked_inputs(ir,data)
    solved=execute_standard(ALGORITHM,inputs);require(solved.get('route')=='result','registered static assembly calculation blocked')
    r=solved['result'];status=r['status']
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'scenario_status':status,
            'declared_design_fit_status':fit_status,'scenario_authority':data['scenario_authority'],'result':r,
            'algorithm':{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']},'provenance':provenance,
            'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'static_assembly_candidate_witness','status':'PASS' if status=='PASS' else 'NOT_RUN','method':'Exact rational finite pose and guarded seated cylinder/box certificates','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Scenario status: '+status+'. Conditional finite-pose witness only, not measured assembly or motion.',
                        'No witness does not prove continuous infeasibility. The independent reviewed parallel-axis design fit result is retained.',
                        'Nominal panel boxes, declared ideal sizes and source/approval assertions are not actual specimens or manufacturing authorization.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
