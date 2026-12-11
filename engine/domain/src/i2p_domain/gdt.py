"""Restricted cabinet datum and hole-group inspection; no full GD&T certification."""
import json
from decimal import Decimal, localcontext
from .contracts import require
from .material_plan import exact, known_text, code
from i2p_math.tolerance import mm, decimal_text
from i2p_math.position import ALGORITHM
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE = 'cabinet_hole_group_inspection_json'
MAX_BYTES = 1024*1024
DATUM = 'PANEL_LOCAL_MIN_CORNER_ABC'
REALIZATION = 'EXTERNALLY_REALIZED_FIXED_DATUM'
LOCAL = ('u','v','n')
GLOBAL = ('x','y','z')
FACES = tuple(k+s for k in LOCAL for s in ('_min','_max'))
SCOPE = ('Declared straight fitted axes over the nominal inspection sections in an externally realized fixed panel datum. '
         'No datum simulation, best fit, full bore form, sampled surface flatness, material-condition modifier, '
         'composite position, measured size, assembly feasibility or standards certification.')


def describe():
    return {'artifact_type':TYPE,'tool':'i2p_external_artifact_import',
            'provider':{'id':'image2project.external_hole_inspection','version':'1.0.0','transport':'file_exchange'},
            'capability_id':'validation.dfm','profile_id':'frameless_open_equal_shelves','max_bytes':MAX_BYTES,
            'input_directory':'work/external','filename_pattern':r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.json$',
            'source_path':'inputs/external-hole-inspection.json','output_path':'engineering/hole-inspection-evidence.json',
            'output_kind':'declared_hole_inspection_evidence','output_authority':'EXTERNAL_REFERENCE',
            'units':'mm','requires':'Reviewed gdt_plan; externally realized fixed panel datum and declared straight fitted axes',
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def nominal(value):
    return mm(format(Decimal(str(value)),'f'))


def as_mm(value, positive=False):
    n=mm(value)
    require(abs(n)<=100000 and (n>0 if positive else n>=0), 'invalid inspection limit')
    return decimal_text(n)


def frame(part):
    axes=part['local_axes']; signed=[axes[k] for k in ('u','v','normal')]
    require(all(a in ('+x','-x','+y','-y','+z','-z') for a in signed) and len({a[1] for a in signed})==3,
            'invalid nominal datum axes')
    basis=[[int(a[0]+'1') if a[1]==k else 0 for k in GLOBAL] for a in signed]
    u,v,n=basis
    require([u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]==n,'datum frame must be right handed')
    origin={k:nominal(part['origin_mm'][k]) for k in GLOBAL}
    extent={k:nominal(part['size_mm'][k]) for k in GLOBAL}
    require(all(x>0 for x in extent.values()),'invalid datum part extent')
    for a in signed:
        if a[0]=='-':origin[a[1]]+=extent[a[1]]
    return {'frame_id':'datum:'+part['id'],'part_id':part['id'],'datum':DATUM,
            'datum_order':[{'label':'A','face':'n_min'},{'label':'B','face':'u_min'},{'label':'C','face':'v_min'}],
            'origin_global_mm':{k:decimal_text(v) for k,v in origin.items()},
            'basis_global':dict(zip(LOCAL,basis)),'extent_local_mm':{k:decimal_text(extent[a[1]]) for k,a in zip(LOCAL,signed)}}


def build_gdt_model(geometry, joinery_model, gdt_plan):
    with localcontext() as ctx:
        ctx.prec=64
        require(geometry.get('profile_id')=='frameless_open_equal_shelves' and isinstance(joinery_model,dict) and
                joinery_model.get('schema_version')=='i2p-cabinet-joinery/1.0','REVIEWED_JOINERY_REQUIRED')
        parts={p['id']:p for p in geometry['parts']}; holes=joinery_model['holes']
        require(isinstance(holes,list) and len(holes)<=1024 and len(holes)==joinery_model['hole_count'],'invalid hole inventory')
        groups={};seen=set()
        for h in holes:
            pid,face,ident=h['part_id'],h['entry_face'],h['hole_id']
            require(pid in parts and face in FACES and ident not in seen and h['kind']=='BLIND_CYLINDRICAL','invalid nominal hole identity')
            seen.add(ident);groups.setdefault(pid,{}).setdefault(face,[]).append(h)
        exact(gdt_plan,('parts',),'GD&T plan');exact(gdt_plan['parts'],groups,'drilled part declarations')
        normalized={};frames={};targets={};missing=[];controlled=0
        for pid,faces in sorted(groups.items()):
            f=frame(parts[pid]);frames[pid]=f; spec=gdt_plan['parts'][pid]
            if spec is not None:
                exact(spec,('datum','source_locator','applicability','groups'),'datum declaration')
                require(spec['datum']==DATUM,'unsupported datum convention')
                exact(spec['groups'],faces,'hole-face groups')
                normalized[pid]={'datum':DATUM,'source_locator':known_text(spec['source_locator']),
                                 'applicability':known_text(spec['applicability']),'groups':{}}
            else:normalized[pid]=None
            for face,rows in sorted(faces.items()):
                zone=spec['groups'][face] if spec is not None else None
                if zone is not None:
                    exact(zone,('position_diameter_mm','orientation_diameter_mm'),'hole group zone')
                    zone={k:as_mm(v,True) for k,v in zone.items()}
                if spec is not None:normalized[pid]['groups'][face]=zone
                axis=face[0];sign=1 if face.endswith('_min') else -1;transverse=[k for k in LOCAL if k!=axis]
                for h in sorted(rows,key=lambda r:r['hole_id']):
                    ident=h['hole_id'];entry={k:nominal(h['local_entry_mm'][k]) for k in LOCAL}
                    require(h['local_direction']=={k:sign if k==axis else 0 for k in LOCAL},'nominal hole direction disagrees with face')
                    limits={k:mm(v) for k,v in f['extent_local_mm'].items()}
                    start=Decimal(0) if sign>0 else limits[axis];depth=nominal(h['depth_mm']);end=start+sign*depth
                    # Existing nominal geometry uses doubles; do not turn tiny numerical face noise into a tolerance.
                    require(abs(entry[axis]-start)<=Decimal('0.0000001') and depth>0 and 0<end<limits[axis] and
                            all(0<entry[k]<limits[k] for k in transverse),'nominal bore outside datum part')
                    targets[ident]={'hole_id':ident,'part_id':pid,'frame_id':f['frame_id'],'face':face,'axis':axis,
                                    'transverse_axes':transverse,'nominal_transverse_mm':[decimal_text(entry[k]) for k in transverse],
                                    'start_section_mm':decimal_text(start),'end_section_mm':decimal_text(end),'zone':zone}
                    if zone is None:missing.append(ident)
                    else:controlled+=1
        complete=bool(holes) and not missing and joinery_model['status']=='NOMINAL_CONNECTIONS_COMPLETE'
        return {'schema_version':'i2p-cabinet-gdt/1.0','status':'REQUIREMENTS_DECLARED' if complete else 'INCOMPLETE',
                'plan':{'parts':normalized},'frames':frames,'targets':targets,'hole_count':len(holes),'controlled_count':controlled,
                'unresolved_hole_ids':sorted(missing),'algorithm':{'id':ALGORITHM,'version':lookup(ALGORITHM)['version']},
                'measurement_status':'NOT_RUN','scope':SCOPE,'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def unique(pairs):
    result={}
    for k,v in pairs:
        require(k not in result,'duplicate inspection JSON key');result[k]=v
    return result


def invalid_number(value):
    raise ValueError('inspection numbers must be decimal strings')


def aggregate(states):
    if 'FAIL' in states:return 'FAIL'
    if not states or 'INCOMPLETE' in states:return 'INCOMPLETE'
    if 'INDETERMINATE' in states:return 'INDETERMINATE'
    return 'PASS'


def validate(revision, ir, raw, source_sha256, provenance):
    require('gdt_plan' in ir and 'gdt_model' in ir,'REVIEWED_GDT_PLAN_REQUIRED')
    model=build_gdt_model(ir['nominal_geometry'],ir.get('joinery_model'),ir['gdt_plan'])
    require(model.pop('plan')==ir['gdt_plan'] and model==ir['gdt_model'],'reviewed GD&T model differs from reconstruction')
    require(0<len(raw)<=MAX_BYTES,'inspection file size limit')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,
                    parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','specimen_set_id','parts'),'inspection evidence')
    require(data['schema_version']=='i2p-hole-inspection/1.0' and data['revision_sha256']==revision and data['units']=='mm',
            'inspection revision, schema or unit mismatch')
    set_id=code(data['specimen_set_id']);targets=model['targets'];part_data=data['parts']
    require(isinstance(part_data,dict) and set(part_data)<=set(model['frames']),'unknown inspection part')
    specimens=set();setups={};measurements={}
    for pid,row in sorted(part_data.items()):
        exact(row,('specimen_id','setup_id','frame_id','realization','source_locator','axis_segments'),'inspection part')
        specimen=code(row['specimen_id']);setup=code(row['setup_id'])
        require(specimen not in specimens and row['frame_id']==model['frames'][pid]['frame_id'] and row['realization']==REALIZATION,
                'inspection specimen or datum mismatch')
        specimens.add(specimen);setups[pid]={'specimen_id':specimen,'setup_id':setup,'frame_id':row['frame_id'],
                                          'realization':REALIZATION,'source_locator':known_text(row['source_locator'])}
        segments=row['axis_segments'];require(isinstance(segments,dict) and len(segments)<=1024,'invalid axis segments')
        for ident,segment in segments.items():
            require(ident in targets and targets[ident]['part_id']==pid and ident not in measurements and targets[ident]['zone'] is not None,
                    'unknown, wrong-part or uncontrolled inspection hole')
            exact(segment,('start_mm','end_mm','endpoint_error_bound_mm'),'straight fitted axis segment')
            target=targets[ident];axis=target['axis'];transverse=target['transverse_axes'];pts=[]
            for k,section in [('start_mm','start_section_mm'),('end_mm','end_section_mm')]:
                p=segment[k];exact(p,LOCAL,'axis section point')
                require(mm(p[axis])==mm(target[section]),'wrong inspection section or reversed axis: '+ident)
                pts.append([decimal_text(mm(p[a])) for a in transverse])
            error=as_mm(segment['endpoint_error_bound_mm']);r=execute_standard(ALGORITHM,{'nominal_mm':target['nominal_transverse_mm'],
                            'start_mm':pts[0],'end_mm':pts[1],**target['zone'],'endpoint_error_bound_mm':error})
            require(r.get('route')=='result','registered position calculation blocked')
            metrics=r['result'];measurements[ident]={'status':aggregate([metrics['position_status'],metrics['orientation_status']]),
                                                  'endpoint_error_bound_mm':error,**metrics}
    groups={};results=[]
    for ident,target in sorted(targets.items()):
        row={**target,**measurements.get(ident,{'status':'INCOMPLETE','reason':'MISSING_MEASUREMENT_OR_REQUIREMENT'})}
        results.append(row);groups.setdefault((target['part_id'],target['face']),[]).append(row)
    summaries=[{'part_id':pid,'face':face,'frame_id':model['frames'][pid]['frame_id'],'hole_count':len(rows),
                'status':aggregate([r['status'] for r in rows])} for (pid,face),rows in sorted(groups.items())]
    states=[r['status'] for r in summaries]
    if model['status']!='REQUIREMENTS_DECLARED':states.append('INCOMPLETE')
    status=aggregate(states)
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'specimen_set_id':set_id,
            'inspection_status':status,'datum_setups':setups,'groups':summaries,'holes':results,
            'algorithm':model['algorithm'],'provenance':provenance,'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'declared_hole_group_inspection','status':status if status in ('PASS','FAIL') else 'NOT_RUN',
                       'method':'Fixed-datum straight axis endpoint squared distances with declared radial error bound','scope':SCOPE},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside contract','scope':'No measured physical qualification or release.'}],
            'warnings':['Inspection calculation status: '+status+'. Successful intake is not inspection acceptance.',
                        'Specimen identities, datum realization, axis fitting and deterministic uncertainty bounds are externally declared, not independently verified.',
                        'No per-hole or group best fit; no GD&T standard compliance or manufacturing release.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
