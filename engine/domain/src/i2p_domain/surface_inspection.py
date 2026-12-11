"""Reviewed sampled panel surfaces and ordered fitted datum evidence."""
import json
import math
from decimal import localcontext
from fractions import Fraction
from .contracts import require
from .material_plan import exact, known_text, code
from .gdt import frame, unique, invalid_number, aggregate, as_mm, LOCAL, FACES
from i2p_math.tolerance import mm, decimal_text
from i2p_math.surface import FIT, ZONE, point, cloud, dot, cross, unit, width_squared
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_surface_inspection_json'
MAX_BYTES=1024*1024
MAX_TOTAL_POINTS=8192
METHOD='ORDERED_LS_PANEL_ABC'
DATUM_FACES=('n_min','u_min','v_min')
SCOPE=('Unweighted measured surface samples; ordered least-squares computational datum; sampled flatness bounds '
       'and fixed-direction orientation zones with declared error bounds. No physical datum simulator, full-surface '
       'coverage proof, automatic feature extraction, calibration, GD&T standard certification or production release.')


def describe():
    return {'artifact_type':TYPE,'tool':'i2p_external_artifact_import',
            'provider':{'id':'image2project.external_surface_inspection','version':'1.0.0','transport':'file_exchange'},
            'capability_id':'validation.dfm','profile_id':'frameless_open_equal_shelves','max_bytes':MAX_BYTES,
            'input_directory':'work/external','filename_pattern':r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.json$',
            'source_path':'inputs/external-surface-inspection.json','output_path':'engineering/surface-inspection-evidence.json',
            'output_kind':'declared_surface_point_evidence','output_authority':'EXTERNAL_REFERENCE','units':'mm',
            'requires':'Reviewed surface_plan and actual labelled face samples in a common instrument frame',
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def build_surface_model(geometry,surface_plan):
    require(geometry.get('profile_id')=='frameless_open_equal_shelves','unsupported surface profile')
    parts={p['id']:p for p in geometry['parts']}
    require(4<=len(parts)<=55 and len(parts)==len(geometry['parts']),'invalid surface part inventory')
    exact(surface_plan,('parts',),'surface plan');exact(surface_plan['parts'],parts,'surface part declarations')
    normalized={};frames={};controlled=0
    for pid,p in sorted(parts.items()):
        frames[pid]=frame(p);spec=surface_plan['parts'][pid]
        if spec is None:normalized[pid]=None;continue
        exact(spec,('datum_method','source_locator','applicability','min_span_fraction','faces'),'surface declaration')
        require(spec['datum_method']==METHOD,'unsupported datum fit method')
        fraction=mm(spec['min_span_fraction']);require(0<fraction<=1,'invalid minimum sampled span fraction')
        exact(spec['faces'],FACES,'surface face requirements');faces={}
        for face,z in sorted(spec['faces'].items()):
            if z is None:faces[face]=None;continue
            exact(z,('flatness_limit_mm','orientation_limit_mm'),'surface limits')
            require((z['orientation_limit_mm'] is None)==(face=='n_min'),'primary datum has no self-orientation limit; other faces require a limit')
            faces[face]={'flatness_limit_mm':as_mm(z['flatness_limit_mm'],True),
                         'orientation_limit_mm':None if face=='n_min' else as_mm(z['orientation_limit_mm'],True)}
            controlled+=1
        normalized[pid]={'datum_method':METHOD,'source_locator':known_text(spec['source_locator']),
                         'applicability':known_text(spec['applicability']),'min_span_fraction':decimal_text(fraction),'faces':faces}
    return {'schema_version':'i2p-cabinet-surface/1.0','status':'REQUIREMENTS_DECLARED' if controlled==6*len(parts) else 'INCOMPLETE',
            'plan':{'parts':normalized},'nominal_frames':frames,'face_count':6*len(parts),'controlled_count':controlled,
            'measurement_status':'NOT_RUN','algorithms':[{'id':a,'version':lookup(a)['version']} for a in (FIT,ZONE)],
            'scope':SCOPE,'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def calculate(algorithm,inputs):
    r=execute_standard(algorithm,inputs);require(r.get('route')=='result','registered surface calculation blocked')
    return r['result']


def sub(a,b):return [x-y for x,y in zip(a,b)]


def signed_normal(fit,hint,error):
    n=fit['normal'];d=dot(sub(hint,fit['centroid_mm']),n)
    if abs(d)<=float(error)+1e-7:return None
    return n if d>0 else [-x for x in n]


def fitted_frame(fits,hint,errors):
    if any(k not in fits or fits[k]['fit_status']!='FITTED' for k in DATUM_FACES):return None,'MISSING_OR_DEGENERATE_DATUM'
    normals=[signed_normal(fits[k],hint,errors[k]) for k in DATUM_FACES]
    if any(n is None for n in normals):return None,'AMBIGUOUS_INWARD_HINT'
    n,b,c=normals;projection=[x-dot(b,n)*y for x,y in zip(b,n)]
    if math.sqrt(dot(projection,projection))<0.25:return None,'ILL_CONDITIONED_SECONDARY_DATUM'
    u=unit(projection);v=unit(cross(n,u));u=unit(cross(v,n))
    if dot(c,v)<0.25:return None,'INCONSISTENT_TERTIARY_DATUM'
    a0,b0,c0=[fits[k]['centroid_mm'] for k in DATUM_FACES]
    du=dot(sub(b0,a0),u);dv=dot(sub(c0,a0),v)
    origin=[math.fsum((x,du*y,dv*z)) for x,y,z in zip(a0,u,v)]
    if any(dot(sub(hint,origin),axis)<=1e-7 for axis in (u,v,n)):return None,'INCONSISTENT_INTERIOR_HINT'
    return {'method':METHOD,'origin_instrument_mm':origin,'basis_instrument':dict(zip(LOCAL,(u,v,n))),
            'fitted_inward_normals':dict(zip(DATUM_FACES,normals)),
            'raw_normal_angles_deg':{'A_B':math.degrees(math.acos(max(-1,min(1,dot(n,b))))),
                                     'A_C':math.degrees(math.acos(max(-1,min(1,dot(n,c))))),
                                     'B_C':math.degrees(math.acos(max(-1,min(1,dot(b,c)))))},
            'transform':'local[k] = dot(instrument_point - origin_instrument_mm, basis_instrument[k])'},None


def inspect_part(pid,row,spec,nominal_frame):
    exact(row,('specimen_id','setup_id','frame_id','source_locator','inside_hint_mm','datum_projection_error_bound_mm','faces'),'surface specimen')
    require(row['frame_id']==nominal_frame['frame_id'],'surface datum frame mismatch')
    identity={'specimen_id':code(row['specimen_id']),'setup_id':code(row['setup_id']),'frame_id':row['frame_id'],
              'source_locator':known_text(row['source_locator'])}
    hint=[float(x) for x in point(row['inside_hint_mm'])]
    datum_error=mm(as_mm(row['datum_projection_error_bound_mm']))
    require(isinstance(row['faces'],dict) and set(row['faces'])<=set(FACES),'unknown measured face')
    fits={};clouds={};errors={};raw_points={}
    for face,measurement in sorted(row['faces'].items()):
        require(spec is not None and spec['faces'][face] is not None,'measurement has no reviewed surface requirement')
        exact(measurement,('points_mm','point_error_bound_mm'),'surface point evidence')
        points=measurement['points_mm'];clouds[face]=cloud(points);raw_points[face]=points
        error=mm(as_mm(measurement['point_error_bound_mm']));errors[face]=error
        fits[face]=calculate(FIT,{'points_mm':points,'flatness_limit_mm':spec['faces'][face]['flatness_limit_mm'],
                                  'point_error_bound_mm':decimal_text(error)})
    measured_frame,reason=fitted_frame(fits,hint,errors)
    results={}
    for face in sorted(FACES):
        z=spec['faces'][face] if spec is not None else None
        r={'face':face,'requirement':z,'status':'INCOMPLETE'};results[face]=r
        if face not in fits:r['reason']='MISSING_MEASUREMENT_OR_REQUIREMENT';continue
        fit=fits[face];r['fit']=fit
        if fit['fit_status']!='FITTED':r['reason']='DEGENERATE_SAMPLES';continue
        if measured_frame is None:
            r['status']=aggregate([fit['flatness_status'],'INCOMPLETE']);r['reason']=reason;continue
        axes=measured_frame['basis_instrument'];axis=face[0];tangent=[k for k in LOCAL if k!=axis]
        error=errors[face]+datum_error
        fraction=Fraction(mm(spec['min_span_fraction']));coverage={}
        for k in tangent:
            required=Fraction(mm(nominal_frame['extent_local_mm'][k]))*fraction
            span2=width_squared(clouds[face],axes[k]);lower_required=required+2*Fraction(error)
            coverage[k]={'sample_span_mm':math.sqrt(float(span2)),'required_span_mm':float(required),
                         'status':'PASS' if span2>=lower_required**2 else 'INCOMPLETE'}
        # This sign check helps detect a mislabeled face; it is not a size measurement.
        side=dot(sub(hint,fit['centroid_mm']),axes[axis])*(1 if face.endswith('_min') else -1)
        association='PASS' if side>float(error)+1e-7 else 'INCOMPLETE'
        r.update(coverage=coverage,face_side_status=association)
        states=[fit['flatness_status'],association,*[v['status'] for v in coverage.values()]]
        if face=='n_min':r['orientation_status']='NOT_APPLICABLE'
        else:
            zone=calculate(ZONE,{'points_mm':raw_points[face],'normal':axes[axis],'limit_mm':z['orientation_limit_mm'],
                                 'error_bound_mm':decimal_text(error)})
            relation='PARALLEL_TO_A' if axis=='n' else 'PERPENDICULAR_TO_A_FIXED_B_DIRECTION' if axis=='u' else 'PERPENDICULAR_TO_A_AND_B_FIXED_C_DIRECTION'
            r.update(orientation_relation=relation,orientation=zone,orientation_status=zone['status']);states.append(zone['status'])
        r['status']=aggregate(states)
    frame_status=aggregate([results[k]['status'] for k in DATUM_FACES]) if measured_frame is not None else 'INCOMPLETE'
    if frame_status!='PASS':
        for face,r in results.items():
            if face not in DATUM_FACES and 'orientation' in r:
                r['orientation_status']='INCOMPLETE';r['reason']='DATUM_NOT_ESTABLISHED_WITHIN_DECLARED_CHECKS'
                r['status']=aggregate([r['fit']['flatness_status'],'INCOMPLETE'])
    return {**identity,'datum_projection_error_bound_mm':decimal_text(datum_error),'fitted_frame':measured_frame,
            'frame_status':frame_status,'frame_reason':reason,'faces':results,
            'status':aggregate([frame_status,*[r['status'] for r in results.values()]])}


def validate(revision,ir,raw,source_sha256,provenance):
    require('surface_plan' in ir and 'surface_model' in ir,'REVIEWED_SURFACE_PLAN_REQUIRED')
    model=build_surface_model(ir['nominal_geometry'],ir['surface_plan'])
    require(model.pop('plan')==ir['surface_plan'] and model==ir['surface_model'],'reviewed surface model differs from reconstruction')
    require(0<len(raw)<=MAX_BYTES,'surface evidence file limit')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','specimen_set_id','parts'),'surface evidence')
    require(data['schema_version']=='i2p-surface-inspection/1.0' and data['revision_sha256']==revision and data['units']=='mm','surface revision, schema or units mismatch')
    set_id=code(data['specimen_set_id']);rows=data['parts'];plan=ir['surface_plan']['parts']
    require(isinstance(rows,dict) and set(rows)<=set(plan),'unknown surface specimen part')
    count=0
    for row in rows.values():
        require(isinstance(row,dict) and isinstance(row.get('faces'),dict),'invalid surface specimen')
        for m in row['faces'].values():
            require(isinstance(m,dict) and isinstance(m.get('points_mm'),list),'invalid measured cloud')
            count+=len(m['points_mm']);require(count<=MAX_TOTAL_POINTS,'surface total point limit')
    results={};specimens=set()
    with localcontext() as ctx:
        ctx.prec=64
        for pid in sorted(plan):
            if pid not in rows:results[pid]={'status':'INCOMPLETE','reason':'MISSING_SPECIMEN'};continue
            require(plan[pid] is not None,'uncontrolled surface specimen')
            r=inspect_part(pid,rows[pid],plan[pid],model['nominal_frames'][pid]);require(r['specimen_id'] not in specimens,'duplicate physical specimen')
            specimens.add(r['specimen_id']);results[pid]=r
    status=aggregate([r['status'] for r in results.values()]+([] if model['status']=='REQUIREMENTS_DECLARED' else ['INCOMPLETE']))
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'specimen_set_id':set_id,
            'inspection_status':status,'point_count':count,'parts':results,'algorithms':model['algorithms'],
            'provenance':provenance,'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'declared_sampled_surface_inspection','status':status if status in ('PASS','FAIL') else 'NOT_RUN',
                       'method':'Ordered least-squares datum and guarded sampled plane-zone checks','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No physical qualification or release.'}],
            'warnings':['Inspection calculation status: '+status+'. Successful intake is not inspection acceptance.',
                        'Sampling, face association, specimen identities, measurement and frame error bounds are host-declared.',
                        'Sample checks do not certify unmeasured surface regions or a physical datum simulator. No standards compliance or production release.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
