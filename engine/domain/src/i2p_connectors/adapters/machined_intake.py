"""Bounded local machined STEP execution and independent receipt recheck."""
import re
import subprocess
import tempfile
import time
from pathlib import Path

from i2p_application.revisions import RevisionService, decode, is_digest, sha
from i2p_storage.revisions import FileRevisionRepository
from i2p_domain.contracts import require
from i2p_domain.joinery import build_joinery_model
from i2p_domain.fit import build_fit_model
from .cadquery_adapter import candidates, regular, run_process, parse_report, write_json

ENGINE = Path(__file__).with_name('machined_step.py')
MODE = 'machined_joinery'
RUNTIME = {'cadquery':'2.8.0','ocp':'7.9.3.1'}
MAX_FILE = 16*1024*1024
MAX_TOTAL = 64*1024*1024
MAX_CONNECTORS = 64
PREFIX = 'engineering/machined/'
SCRIPT = 'scripts/machined_step.py'
REPORT = 'reports/machined-step-validation.json'
FIT_REPORT = 'engineering/fit-analysis.json'
JOB = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')
CHECKS = [
    {'id':'machined_step_roundtrip','status':'PASS','method':'Fresh OCCT readback of each part, dowel and complete assembly; independent nominal cylinder wall, void, envelope, volume and assembly interference checks','scope':'Reviewed nominal drilled geometry in global mm coordinates; not physical fit or machining tolerance.'},
    {'id':'engineering_release','status':'NOT_RUN','method':'Requires material, hardware, joint fit, tooling, assembly and load validation','scope':'No production release.'}
]
WARNINGS = ['Nominal cylindrical dowels only; no manufacturer-specific threads, grooves, chamfers or tolerances.',
            'Machined STEP files use global cabinet axes; no local tool coordinates, CNC program, Web preview or print prototype is generated.',
            'Digital geometry only; no physical fit, assembly-motion, load or manufacturing approval.']


def job_inputs(root,run_id,job_id,revision):
    require(isinstance(job_id,str) and JOB.fullmatch(job_id) and is_digest(revision), 'invalid machined STEP job identity')
    repository=FileRevisionRepository(root,run_id); service=RevisionService(repository,run_id)
    doc=service.revision(revision); job=repository.root/'industrial'/'jobs'/job_id
    # Fixed paths and no symlink/reparse components from the trusted project root.
    names=('inputs/product-ir.json','inputs/request.json','inputs/design-review.json')
    archived,request,review=[regular(repository.root,job.relative_to(repository.root)/p) for p in names]
    ir=doc['product_ir']; req=decode(request)
    service.validate_review(decode(review),revision)
    require(sha(archived)==revision and decode(archived)==doc and req.get('run_id')==run_id and
            req.get('revision_sha256')==revision and req.get('product_ir')==ir and req.get('cad_mode')==MODE and
            'print_scale' not in req, 'machined STEP input binding mismatch')
    require(ir.get('schema_version')=='i2p-product/1.0' and ir.get('profile_id')=='frameless_open_equal_shelves', 'unsupported machined STEP profile')
    require(isinstance(ir.get('joinery_model'),dict) and ir['joinery_model'].get('status')=='NOMINAL_CONNECTIONS_COMPLETE', 'complete reviewed nominal joinery required')
    rebuilt=build_joinery_model(ir['nominal_geometry'],ir['assembly'],ir.get('material_plan'),ir.get('joinery_plan'))
    require(rebuilt.pop('plan')==ir['joinery_plan'] and rebuilt==ir['joinery_model'], 'reviewed joinery model differs from reconstruction')
    parts=ir['nominal_geometry']['parts']; connectors=rebuilt['connectors']
    require(4<=len(parts)<=55 and 1<=len(connectors)<=MAX_CONNECTORS, 'machined STEP inventory outside supported range')
    members=[]
    for p in parts:
        pid=p['id'];require(isinstance(pid,str) and re.fullmatch(r'[A-Za-z0-9_-]{1,60}',pid),'invalid part identifier')
        members.append(('parts/'+pid+'.step',pid,'MACHINED_STEP_PART'))
    members.extend((f'connectors/pin-{i:03d}.step',c['connector_id'],'STEP_NOMINAL_DOWEL') for i,c in enumerate(connectors,1))
    require(len({m[0] for m in members})==len(members),'duplicate member path')
    return repository.root,job,ir,members,dict(zip(names,(archived,request,review)))


def select_python(configuration,script,folder):
    deadline=time.monotonic()+30
    for python in candidates(configuration):
        remaining=deadline-time.monotonic()
        if remaining<=0:break
        try:
            out,_=run_process(python,script,['--probe'],min(15,remaining),cwd=str(folder))
            probe=parse_report(out)
            if probe.get('ok') is True and probe.get('runtime')==RUNTIME:return python
        except (OSError,ValueError,IndexError,UnicodeError,subprocess.TimeoutExpired):continue
    return None


def write_bytes(target,data):
    with target.open('xb') as stream:stream.write(data)


def collect(root,folder,members):
    data={};total=0
    for name in ['assembly.step',*[m[0] for m in members]]:
        raw=regular(root,folder.relative_to(root)/name,MAX_FILE);total+=len(raw)
        require(raw and total<=MAX_TOTAL,'empty or oversized machined STEP set')
        data[name]=raw
    return data


def fit_evidence(ir,run_id,job_id,revision):
    if 'tolerance_plan' not in ir:
        require('fit_model' not in ir,'fit model without declaration')
        return None
    model=build_fit_model(ir['nominal_geometry'],ir['joinery_plan'],ir['joinery_model'],ir['tolerance_plan'])
    require(model.pop('plan')==ir['tolerance_plan'] and model==ir.get('fit_model'),'reviewed fit model differs from reconstruction')
    return {'schema_version':'i2p-fit-analysis/1.0','run_id':run_id,'job_id':job_id,'revision_sha256':revision,
            'tolerance_plan':ir['tolerance_plan'],'fit_model':model,'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def run(root,run_id,job_id,revision_sha256,configuration,recheck=False):
    root,job,ir,members,inputs=job_inputs(root,run_id,job_id,revision_sha256)
    fit=fit_evidence(ir,run_id,job_id,revision_sha256)
    if fit is not None and recheck:
        require(decode(regular(root,job.relative_to(root)/FIT_REPORT))==fit,'archived fit analysis mismatch')
    engine=ENGINE.read_bytes();script_sha=sha(engine)
    previous=None
    if recheck:
        require(regular(root,job.relative_to(root)/SCRIPT)==engine,'machined validator version differs from archived script')
        previous=decode(regular(root,job.relative_to(root)/REPORT))
        data=collect(root,job/'engineering/machined',members)
    with tempfile.TemporaryDirectory(prefix='i2p-machined-') as name:
        temp=Path(name);script=temp/'worker.py';script.write_bytes(engine)
        python=select_python(configuration,script,temp)
        if python is None:return {'blocked':'Reviewed CadQuery 2.8.0/OCP 7.9.3.1 required for machined STEP; no automatic installation.'}
        request={'revision_sha256':revision_sha256,'product_ir':ir};write_json(temp/'request.json',request)
        request_raw=(temp/'request.json').read_bytes();folder=temp/'machined'
        if recheck:
            (folder/'parts').mkdir(parents=True);(folder/'connectors').mkdir()
            for rel,raw in data.items():write_bytes(folder/rel,raw)
        else:
            out,_=run_process(python,script,['--generate'],90,cwd=str(temp));generated=parse_report(out)
            require(generated.get('ok') is True and generated.get('runtime')==RUNTIME,str(generated.get('error','machined STEP generation failed'))[:500])
            data=collect(temp,folder,members)
        # A separate process reads actual STEP files; never trust the generator's success alone.
        out,_=run_process(python,script,['--verify'],120,cwd=str(temp));result=parse_report(out)
        require(result.get('ok') is True,str(result.get('error','machined STEP readback failed'))[:500])
        require(script.read_bytes()==engine and (temp/'request.json').read_bytes()==request_raw and collect(temp,folder,members)==data,'machined STEP verification input changed')
    require(result.get('runtime')==RUNTIME and result.get('revision_sha256')==revision_sha256 and result.get('units')=='mm' and
            result.get('production_release')=='NONE' and result.get('assembly_sha256')==sha(data['assembly.step']) and
            result.get('panel_count')==len(ir['nominal_geometry']['parts']) and result.get('connector_count')==ir['joinery_model']['connector_count'] and
            result.get('hole_count')==ir['joinery_model']['hole_count'] and result.get('assembly_solids')==len(members) and result.get('assembly_interference',{}).get('status')=='PASS','machined STEP report binding mismatch')
    rows=result.get('members');require(isinstance(rows,list) and len(rows)==len(members),'machined STEP report member count mismatch')
    for row,(rel,ident,_) in zip(rows,members):
        require(row.get('id')==ident and row.get('path')==rel and row.get('sha256')==sha(data[rel]),'machined STEP report member binding mismatch')
    report={**result,'schema_version':'i2p-machined-step/1.0','run_id':run_id,'job_id':job_id,'cad_mode':MODE,
            'validator_script_sha256':script_sha,'authority':'ENGINEERING_DRAFT','scope':'Nominal cylindrical dowels and flat-bottom blind bores only.'}
    if fit is not None:
        report['declared_fit_status']=fit['fit_model']['status']
    require(all(regular(root,job.relative_to(root)/p)==raw for p,raw in inputs.items()),'machined STEP archived inputs changed')
    if recheck:
        require(previous==report and decode(regular(root,job.relative_to(root)/REPORT))==report and
                regular(root,job.relative_to(root)/SCRIPT)==engine and collect(root,job/'engineering/machined',members)==data,'machined STEP archived result or report changed')
    else:
        for directory in ('scripts','reports','engineering','engineering/machined','engineering/machined/parts','engineering/machined/connectors'):
            (job/directory).mkdir()
        write_bytes(job/SCRIPT,engine)
        for rel,raw in data.items():write_bytes(job/PREFIX/rel,raw)
        write_json(job/REPORT,report)
        if fit is not None:write_json(job/FIT_REPORT,fit)
    files=[[PREFIX+'assembly.step','MACHINED_STEP_ASSEMBLY','ENGINEERING_DRAFT'],
           *[[PREFIX+rel,kind,'ENGINEERING_DRAFT'] for rel,_,kind in members],
           [SCRIPT,'rebuild_adapter','ENGINEERING_DRAFT'],[REPORT,'machined_step_validation','VERIFIED_DIGITAL_ARTIFACT']]
    checks=list(CHECKS); warnings=list(WARNINGS)
    if fit is not None:
        if recheck:require(decode(regular(root,job.relative_to(root)/FIT_REPORT))==fit,'archived fit analysis changed')
        status=fit['fit_model']['status']
        files.append([FIT_REPORT,'declared_fit_analysis','ENGINEERING_DRAFT'])
        checks.append({'id':'declared_worst_case_fit','status':'NOT_RUN' if status=='INCOMPLETE' else status,
                       'method':'Exact independent linear intervals and declared parallel-axis offset bound',
                       'scope':fit['fit_model']['scope'],'report_artifact_id':FIT_REPORT})
        warnings.append('Declared fit analysis: '+status+'. Geometry success is not fit approval; unresolved or failed limits remain blockers.')
    return {'ok':True,'version':RUNTIME['cadquery'],'files':files,'checks':checks,'warnings':warnings}
