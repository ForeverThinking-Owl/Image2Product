// Synthetic integration fixtures. Workspace decisions here are test inputs only.
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {createSession,hostResult} from '../src/agent/session.mjs'

const dir=await mkdtemp(join(tmpdir(),'i2p-continuity-'))
const env={...process.env,I2P_HOME:dir,I2P_RUNS_ROOT:join(dir,'Workspace','Projects'),I2P_OFFLINE:'1'}
let session=await createSession({env})
let project_id,ws
const candidate_id='trial'
const target=()=>({project_id,candidate_id})
const state=async()=> (await session.call('get_product_state',{project_id})).state
async function guard(op){
  const {active_candidate:c,current_revision:r}=await state()
  return {expected_draft_seq:c.draft_seq,expected_draft_digest:c.draft_digest,
    ...(op==='selective_undo'?{expected_revision:r.revision,expected_revision_sha256:r.revision_sha256??''}:{})}
}
async function run(name,args={}){
  return session.call(name,{...target(),request_id:randomUUID(),...args})
}
const edit=async local_op=>run('update_parameter',{...await guard(local_op.op),local_op})
const update=async changes=>run('update_parameter',{...await guard(),changes})
const material=async args=>run('assign_material',{...await guard(),...args})
async function post(op,data={}){
  return (await fetch(new URL(op,ws),{method:'POST',headers:{Origin:ws.origin,'Content-Type':'application/json'},
    body:JSON.stringify({...target(),...data})})).json()
}
async function open(){
  ws=new URL((await session.call('open_living_workspace',{project_id})).workspace_url)
}
async function reopen(){
  await session.close()
  session=await createSession({env})
  await open()
}
async function preview(){
  const mesh=await post('mesh',{live_draft:true})
  const stamp={expected_revision:mesh.revision,expected_revision_sha256:mesh.revision_sha256,
    expected_draft_seq:mesh.draft_seq,expected_draft_digest:mesh.draft_digest}
  const pr=await post('preview-draft',stamp)
  assert.ok(pr.ok,JSON.stringify(pr))
  assert.equal(typeof pr.geometry_reused,'boolean')
  return {...stamp,preview_sha256:pr.preview_sha256,decision_id:pr.decision_id}
}
async function fixtureRevision(recover=false){
  const args={...await preview(),confirmed:true}
  const sidecar=join(env.I2P_RUNS_ROOT,project_id,'.imagine2product','ai-native')
  const candidateFile=join(sidecar,'candidates',candidate_id+'.json'),decisionsFile=join(sidecar,'decisions.json')
  const previous=recover?await Promise.all([readFile(candidateFile),readFile(decisionsFile)]):null
  const res=await post('commit-draft',args)
  assert.ok(res.ok,JSON.stringify(res).slice(0,300))
  if(recover){
    // Simulate interruption after publishing HEAD, before either sidecar write.
    await session.close()
    await writeFile(candidateFile,previous[0]);await writeFile(decisionsFile,previous[1])
    session=await createSession({env})
    await open()
    const recovered=await state()
    assert.equal(recovered.active_candidate.status,'COMMITTED')
    assert.equal(recovered.current_revision.revision_sha256,res.commit.revision_sha256)
    assert.equal(recovered.decision_records.filter(r=>r.revision_sha256===res.commit.revision_sha256).length,1)
    const replay=await post('commit-draft',args)
    assert.ok(replay.ok&&replay.commit.replayed)
    assert.equal(replay.commit.revision_sha256,res.commit.revision_sha256)
    assert.equal((await post('commit-draft',{...args,expected_draft_seq:args.expected_draft_seq+1})).error,'APPROVAL_REPLAY_CONFLICT')
    assert.equal((await state()).decision_records.filter(r=>r.revision_sha256===res.commit.revision_sha256).length,1)
  }
  const pkg=await session.call('export_pdf_package',{project_id,output_dir:join(dir,'packages')})
  assert.ok(pkg.ok,JSON.stringify(pkg).slice(0,300))
  const manifest=JSON.parse(await readFile(pkg.manifest_path))
  const files=manifest.deliverables
  assert.ok(pkg.audit.dfm_verified)
  assert.equal(pkg.audit.dfm_rows,manifest.manufacturing_evidence.length)
  return {revision:manifest.revision,sha:manifest.revision_sha256,dimensions:manifest.dimensions_mm,
    output_dir:pkg.output_dir,material:manifest.bom[0].material_id,step:files.machine_files.step_brep.sha256,
    glb:files.machine_files.glb_mesh.sha256,pdf:files.pdf_document.sha256,dfm:manifest.manufacturing_evidence.map(({check_id,validity,material_id,result})=>({check_id,validity,material_id,status:result.status}))}
}
async function start(){
  project_id=(await session.call('start_product',{brief:'Synthetic continuity test'})).project_id
  await open()
}
const limit=(v,status='USER_STATED')=>session.call('ingest_multimodal_intent',{project_id,request_id:randomUUID(),
  natural_language:v+' cm',requirements:{max_width_mm:{value:v*10,unit:'mm',source_value:v,source_unit:'cm',quote:v+' cm',status}}})
const evidence={}
try {
  await start()
  await run('create_candidate',{candidate_id:'inactive',label:'Inactive',activate:false,parameters:{parts_spec:[{id:'block',shape:'box',size_mm:[10,10,10]}]}})
  assert.equal((await state()).active_candidate,null)
  assert.equal((await session.call('inspect_part',{project_id,candidate_id:'inactive',part_id:'block'})).source,'inactive_candidate')
  const inactive=await post('mesh',{candidate_id:'inactive',preview_candidate:true})
  assert.ok((await post('select-candidate',{candidate_id:'inactive',previous_candidate_id:null,expected_revision:inactive.revision,expected_revision_sha256:inactive.revision_sha256,expected_draft_seq:inactive.draft_seq,expected_draft_digest:inactive.draft_digest})).ok)
  assert.equal((await state()).active_candidate.candidate_id,'inactive')
  await start()
  const part_id='p_'+randomUUID().slice(0,8)
  const holes=[20,60,100].map(x=>({id:randomUUID().slice(0,8),x,y:20,diameter:4}))
  const feature_id=holes[1].id
  const feature={part_id,feature_id}
  const part={id:part_id,shape:'rounded_box',corner_radius_mm:6,size_mm:[120,40,4],holes:holes.sort(()=>Math.random()-.5)}
  part.cmf={roughness:0.23,metalness:0.72,finish:'brushed',color_hex:'#bbaa88'}
  await run('create_candidate',{label:'plate',parameters:{parts_spec:[part]}})
  const x=async()=> (await state()).features_by_part[part_id].features.find(f=>f.feature_id===feature_id).local_xy_mm[0]
  const coord=[await x()]
  const move={op:'move_feature',target:feature,delta_mm:[-5,0],op_id:'left'}
  await assert.rejects(run('update_parameter',{local_op:move}),/MISSING_INPUT/)
  assert.ok((await edit(move)).ok)
  coord.push(await x())
  await run('construct_geometry')
  const paint=(op_id,color_hex)=>edit({op:'set_appearance',target:{part_id},op_id,color_hex})
  assert.ok((await paint('red','#ff0000')).ok)
  assert.equal((await session.call('run_geometry_check',{...target()})).status,'PASS')
  await reopen()
  const undo=target_op_id=>edit({op:'selective_undo',target_op_id})
  assert.ok((await undo('left')).ok)
  coord.push(await x())
  assert.deepEqual(coord,[60,55,60])
  const appearance=(await state()).cmf_by_part[part_id]
  assert.equal(appearance.color_hex,'#FF0000')
  for (const key of ['roughness','metalness','finish']) assert.equal(appearance[key],part.cmf[key])
  await assert.rejects(session.call('run_geometry_check',target()),/CONSTRUCT_GEOMETRY_REQUIRED/)
  await paint('blue','#0000ff')
  assert.equal((await undo('red')).error,'UNDO_APPEARANCE_CONFLICT')
  await material({part_id,process_id:'cnc_machining'})
  assert.equal((await undo('blue')).error,'UNDO_APPEARANCE_CONFLICT')
  assert.equal((await state()).part_manufacturing_specs[part_id].process_id,'cnc_machining')
  assert.equal((await state()).cmf_by_part[part_id].color_hex,'#0000FF')
  evidence.three_holes=coord
  await update({part_patches:{},parts_spec:[{...part,corner_radius_mm:10,size_mm:[80,50,4],holes:[{id:feature_id,x:40,y:20,diameter:4}]}]})
  const bad=await edit({...move,op_id:'corner',delta_mm:[-35,-15],min_edge_margin_mm:2})
  assert.equal(bad.ok,false)
  assert.equal(bad.conflicts[0].min_edge_margin_mm,.929)
  evidence.corner=bad.conflicts[0]
  await start()
  await run('create_candidate',{label:'array constraints',parameters:{parts_spec:[{
    id:'array',shape:'box',size_mm:[80,50,10],holes:[{id:'blind',x:65,y:35,diameter:4,depth:3,through:false,face:'B'}],
    hole_arrays:[{id:'row',rows:1,cols:3,pitch_x:12,origin_2d:[20,20],diameter_mm:4,min_web_mm:6,min_margin_mm:5}]
  }]}})
  const arrayState=await state()
  const features=arrayState.features_by_part.array.features
  assert.deepEqual(features.find(h=>h.feature_id==='row_0_0').world_exit_mm,[20,20,0])
  assert.deepEqual(features.find(h=>h.feature_id==='blind').world_bottom_mm,[65,35,3])
  assert.equal(features.find(h=>h.feature_id==='blind').world_exit_mm,null)
  const compact=(await session.call('get_product_state',{project_id,detail_level:'local_compact',focus_part_id:'array'})).state
  assert.equal(compact.expected_revision_sha256,'')
  assert.deepEqual(compact.focused_parts.map(p=>p.part_id),['array'])
  const arrayStamp=await guard()
  assert.equal(compact.draft_digest,arrayStamp.expected_draft_digest)
  const byFeature=(await session.call('get_product_state',{project_id,detail_level:'local_compact',focus_feature_id:'row_0_1'})).state
  assert.equal(byFeature.focused_parts[0].features[0].feature_id,'row_0_1')
  const tooClose=await edit({op:'move_feature',target:{part_id:'array',feature_id:'row_0_0'},delta_mm:[5,0]})
  assert.equal(tooClose.error,'HOLE_ARRAY_WEB')
  assert.deepEqual(await guard(),arrayStamp)
  await assert.rejects(run('construct_geometry',{expected_draft_seq:arrayStamp.expected_draft_seq+1,expected_draft_digest:arrayStamp.expected_draft_digest}),/STALE_DRAFT/)
  await assert.rejects(run('propose_revision',{expected_draft_digest:arrayStamp.expected_draft_digest}),/DRAFT_VERSION_REQUIRED/)
  await start()
  await run('create_candidate',{label:'pending edits',parameters:{parts_spec:[part]}})
  const stamp={expected_revision:0,expected_revision_sha256:'',...await guard()}
  const propose=()=>run('propose_revision',{request_id:'retry-preview'})
  const prepared=await propose()
  assert.ok(prepared.ok && (await propose()).replayed)
  assert.equal((await edit({...move,delta_mm:[999,0]})).ok,false)
  assert.equal((await state()).active_candidate.pending_preview_sha256,null)
  assert.equal((await post('commit-draft',{...stamp,confirmed:true,decision_id:prepared.decision_id,
    preview_sha256:prepared.preview_sha256})).error,'STALE_OR_MISSING_PROPOSAL')
  await assert.rejects(propose(),/UNRESOLVED_LOCAL_EDIT/)
  assert.ok((await edit({...move,target:{feature_id,part_id}})).ok)
  assert.equal((await state()).active_candidate.last_local_failure,null)
  await assert.rejects(propose(),/STALE_OR_MISSING_PROPOSAL/)
  const accepted=await preview()
  assert.ok((await post('commit-draft',{...accepted,confirmed:true})).ok)
  for(const [name,extra] of [['assign_material',{material_id:'ABS'}],['update_parameter',{changes:{width_scale:2}}],
    ['update_parameter',{local_op:{op:'add_note',text:'late'}}]]) {
    await assert.rejects(run(name,{...stamp,...await guard(),...extra}),/STALE_REVISION/)
  }
  assert.equal((await state()).active_candidate.status,'COMMITTED')
  await start()
  const tenon={id:'base',shape:'box',size_mm:[40,30,5],
    machining:[{kind:'tenon',center_mm:[20,15],size_mm:[8,6],face:'z_max',depth_mm:3}]}
  await run('create_candidate',{label:'tenon',parameters:{parts_spec:[tenon]}})
  await run('construct_geometry')
  for(const detail_level of ['summary','local_compact']){
    const {state:s}=await session.call('get_product_state',{project_id,detail_level})
    assert.deepEqual(s.envelope_mm??s.active_candidate.compiled_summary.envelope_mm,[40,30,8])
  }
  const tighter=await session.call('ingest_multimodal_intent',{project_id,natural_language:'Height at most 6 mm',
    requirements:{max_height_mm:{status:'USER_STATED',value:6,unit:'mm',quote:'6 mm'}}})
  assert.equal(tighter.pending_review.affected[0].exceeds_limit,true)
  assert.ok((await post('review-limits',{review_id:tighter.pending_review.id,accept:true})).applied)
  assert.equal((await session.call('run_geometry_check',target())).status,'FAIL')
  assert.equal((await state()).verification_status.active_candidate_geometry,'FAIL')
  await start()
  await limit(96)
  const frame=(t,w)=>({parts_spec:Array.from({length:4},(_,i)=>({id:'upright'+i,shape:'box',
    origin_mm:[(w+t)*i,0,0],size_mm:[t,50,100]}))})
  await run('create_candidate',{label:'width',parameters:frame(18,296)})
  const snapshot=async()=>{const s=await state();return [s.active_candidate,s.cmf_by_part]}
  for(const manual of [false,true]){
    if (manual) assert.ok((await edit({op:'pin_parameter',key:'overall_width_mm',max:960})).ok)
    const before=await snapshot()
    const input={...target(),request_id:randomUUID(),expected_revision:0,expected_revision_sha256:'',...await guard(),changes:frame(21,296)}
    const cli=spawnSync(process.execPath,['src/cli.mjs','call','update_parameter'],{env,input:JSON.stringify(input),encoding:'utf8'})
    assert.match(cli.stdout,/PINNED_PARAMETER_VIOLATION/)
    const mcp=spawnSync(process.execPath,['src/cli.mjs','mcp'],{env,encoding:'utf8',
      input:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'update_parameter',arguments:input}})+'\n'})
    assert.match(mcp.stdout,/PINNED_PARAMETER_VIOLATION/)
    assert.match((await post('update-param',input)).error,/PINNED_PARAMETER_VIOLATION/)
    assert.deepEqual(await snapshot(),before)
    const ok=await post('update-param',{expected_revision:0,expected_revision_sha256:'',...await guard(),changes:frame(21,292)})
    assert.ok(ok.ok,JSON.stringify(ok).slice(0,300))
    assert.deepEqual((await post('state')).active_candidate_full.geometry_check.bounds_mm,[960,50,100])
  }
  evidence.limit={blocked:972,accepted:960,transports:['cli','mcp','workspace']}
  await start()
  const piece={id:'unit',shape:'box',size_mm:[90,40,10],material_id:'ABS'}
  await limit(8,'AI_PROPOSED')
  await run('create_candidate',{label:'revisions',parameters:{parts_spec:[piece]}})
  for(const [cm,accept,expected] of [[10,true,100],[11,true,110],[8,false,110],[9,true,90]]){
    const change=await limit(cm)
    const review=change.pending_review
    assert.ok(review?.id)
    assert.equal((await post('review-limits',{review_id:review.id,accept})).applied,accept)
    await reopen()
    assert.equal((await state()).active_candidate.dimension_limits.max_width_mm.value,expected)
  }
  await assert.rejects(update({width_scale:1.1}),/PINNED/)
  await start()
  await run('create_candidate',{label:'bend risk',parameters:{parts_spec:[
    {...piece,size_mm:[91,41,2],material_id:'AL_6061_T6'}]}})
  await material({part_id:'unit',process_id:'sheet_metal',manufacturing_constraints:{
    sheet_thickness_mm:2,bends:[{angle_deg:177,inner_radius_mm:5}]}})
  await run('construct_geometry')
  const checkBend=()=>run('run_engineering_check',{scope:'all',part_id:'unit'})
  await checkBend()
  await material({part_id:'unit',material_id:'SS_304'})
  await run('construct_geometry')
  await assert.rejects(run('propose_revision'),/DFM_RECHECK_REQUIRED unit/)
  await checkBend()
  assert.ok((await run('propose_revision')).dfm_failures.some(f=>f.check_id==='dfm.sm.bend_interference'))
  if (process.argv.includes('--pdf')){
    await start()
    await limit(8,'AI_PROPOSED')
    await run('create_candidate',{label:'revisions',parameters:{parts_spec:[piece]}})
    await material({part_id:'unit',process_id:'cnc_machining'})
    await run('construct_geometry')
    const dfmArgs={scope:'dfm',part_id:'unit',request_id:'dfm-replay'}
    const proof=await run('run_engineering_check',dfmArgs)
    const replay=await run('run_engineering_check',dfmArgs)
    assert.equal(replay.replayed,true)
    assert.deepEqual(replay.dfm_report,proof.dfm_report)
    await assert.rejects(run('run_engineering_check',{...dfmArgs,scope:'all'}),/IDEMPOTENCY_CONFLICT/)
    const allArgs={scope:'all',part_id:'unit',request_id:'dfm-all-replay'}
    const combined=await run('run_engineering_check',allArgs)
    assert.ok(combined.dfm.dfm_report)
    assert.deepEqual((await run('run_engineering_check',allArgs)).dfm,combined.dfm)
    assert.ok(proof.saved_evidence_count>0)
    const prepared=await post('mesh',{live_draft:true})
    const reused=await post('preview-draft',{expected_revision:prepared.revision,expected_revision_sha256:prepared.revision_sha256,
      expected_draft_seq:prepared.draft_seq,expected_draft_digest:prepared.draft_digest})
    assert.ok(reused.ok&&reused.geometry_reused)
    const one=await fixtureRevision(true)
    assert.ok(one.dfm.length>0 && one.dfm.every(r=>r.material_id==='ABS' && r.validity==='VALID'))
    assert.equal(one.material,'ABS')
    assert.ok((await state()).dfm_evidence_validity.records.some(r=>r.validity==='VALID'))
    const formal=()=>session.call('inspect_part',{project_id,part_id:'unit'})
    assert.equal((await formal()).manufacturing_spec.material_id,'ABS')
    await material({part_id:'unit',material_id:'PP'})
    await reopen()
    assert.equal((await state()).active_candidate.status,'EXPLORING')
    assert.equal((await state()).part_manufacturing_specs.unit.material_id,'PP')
    assert.equal((await formal()).manufacturing_spec.material_id,'ABS')
    assert.ok((await formal()).dfm_evidence.every(r=>r.material_id==='ABS'&&r.validity==='VALID'))
    assert.equal((await post('mesh',{live_draft:true})).cmf_by_part.unit.material_id,'PP')
    assert.equal((await post('mesh',{revision_sha256:one.sha})).cmf_by_part.unit.material_id,'ABS')
    assert.ok((await post('reject-draft',await preview())).rejected)
    assert.equal((await state()).current_revision.revision,1)
    const two=await fixtureRevision()
    assert.equal(two.dfm.length,0)
    assert.equal(two.material,'PP')
    assert.equal(two.revision,2)
    assert.notEqual(two.output_dir,one.output_dir)
    const archived=JSON.parse(await readFile(join(one.output_dir,'package-manifest.json')))
    assert.equal(archived.revision_sha256,one.sha)
    assert.equal(archived.deliverables.machine_files.step_brep.sha256,one.step)
    const repeated=await session.call('export_pdf_package',{project_id,export_revision_sha256:one.sha,output_dir:join(dir,'packages')})
    assert.ok(repeated.ok)
    assert.notEqual(repeated.output_dir,one.output_dir)
    assert.equal(repeated.step_sha256,one.step)
    const response=await fetch(new URL('download/'+project_id+'/step?revision='+one.sha,ws))
    assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),one.step)
    evidence.revisions=[one,two].map(({output_dir,...r})=>r)
    await start()
    const longIds=['A'.repeat(56),'B'.repeat(58),'C'.repeat(58)]
    const ids=['unit',...longIds]
    await run('create_candidate',{label:'CNC risk',parameters:{parts_spec:ids.map((id,i)=>({
      ...piece,id,origin_mm:[i*100,0,0],material_id:'AL_6061_T6'}))}})
    await material({process_id:'cnc_machining',temper:'T6',surface_treatment:'anodized',coating_thickness_um:12,
      manufacturing_constraints:{pockets:[{width_mm:10,depth_mm:9}],min_tool_diameter_mm:1}})
    await run('construct_geometry')
    const original=await fixtureRevision()
    assert.equal(original.dfm.length,0)
    const spec=(await formal()).manufacturing_spec.canonical_material
    assert.deepEqual([spec.temper,spec.surface_treatment,spec.coating_thickness_um],['T6','anodized',12])
    const cnc=await run('run_engineering_check',{scope:'all',part_id:'unit'})
    for(const id of longIds)await run('run_engineering_check',{scope:'dfm',part_id:id})
    const failed=cnc.dfm.dfm_report.checks.find(c=>c.status==='FAIL').check_id
    const summary=(await session.call('get_product_state',{project_id,detail_level:'summary'})).state
    assert.equal(summary.verification_status.active_candidate_engineering,'FAIL')
    assert.ok(summary.dfm_summary.statuses.some(c=>c.check_id===failed&&c.status==='FAIL'&&c.validity==='VALID'))
    const review=await post('preview-draft',{...await guard(),expected_revision:1,expected_revision_sha256:original.sha})
    assert.ok(review.dfm_failures.some(f=>f.check_id===failed))
    assert.equal(review.engineering_status,'FAIL')
    const withRisk=await fixtureRevision()
    assert.equal(withRisk.revision,2)
    assert.equal(withRisk.dfm.length,ids.length*cnc.dfm.dfm_report.checks.length)
    assert.equal(JSON.parse(await readFile(join(original.output_dir,'package-manifest.json'))).manufacturing_evidence.length,0)
    assert.ok(withRisk.dfm.some(c=>c.check_id===failed&&c.status==='FAIL'&&c.validity==='VALID'))
    assert.equal((await state()).verification_status.active_candidate_engineering,'FAIL')
  }
  await visualLoop()
  console.log(JSON.stringify(evidence))
} finally {
  await session.close()
  await rm(dir,{recursive:true,force:true})
}

async function visualLoop(){
  await start()
  const ingest=args=>session.call('ingest_multimodal_intent',{project_id,request_id:randomUUID(),...args})
  const view=(view_preset,options={})=>session.call('render_view',{...target(),view_preset,...options})
  const parameters={parts_spec:[{id:'unit',shape:'box',size_mm:[44,18,7]}]}
  await run('create_candidate',{label:'Draft',parameters})
  const front=await view('front'),iso=await view('iso')
  assert.equal(front.visual_review.status,'NO_REFERENCE')
  const observations=[{field:'finish',target:'one',scope:'outside',value:'brushed'},
    {field:'finish',target:'two',scope:'inside',value:'matte'}]
  const first=await ingest({images:[{path:front.image_path}],visual_observations:observations,
    natural_language:'polished',requirements:{finish:{value:'polished',quote:'polished',status:'USER_STATED'}}})
  const obs=first.intent.observations
  assert.deepEqual(obs.map(o=>o.value),['brushed','matte'])
  assert.equal(first.intent.fields.finish.value,'polished')
  assert.equal(first.conflicts.length,2)
  const retry=await ingest({images:[{path:front.image_path}],visual_observations:observations.toReversed()})
  assert.deepEqual(retry.intent.observations,obs)
  assert.equal(retry.intent.media_attachments.length,1)
  const reference_sha256=front.image_sha256
  const firstView=await view('front',{include_images:true,reference_sha256})
  assert.deepEqual(firstView.images.map(i=>i.kind),['REFERENCE','MODEL'])
  const content=hostResult('render_view',firstView).content
  assert.deepEqual(content.map(c=>c.type),['text','image','image'])
  assert.ok(!content[0].text.includes('image_data'))
  const secondView=await view('iso')
  const before=await guard()
  const ids=[firstView.view_id,secondView.view_id]
  const findings=obs.map(o=>({observation_id:o.id,part_ids:['unit'],status:'MATCH',difference:'No visible gap',action:'Retain'}))
  const review=(rows=findings,views=ids)=>ingest({visual_review:{candidate_id,view_ids:views,findings:rows}})
  const isolated=await view('side',{part_id:'unit'})
  assert.equal(isolated.view_id,undefined)
  await assert.rejects(review(findings,[ids[0],ids[0]]),/DISTINCT/)
  await assert.rejects(review(findings,[ids[0],isolated.image_sha256]),/STALE_OR_UNKNOWN/)
  await assert.rejects(review(findings.slice(1)),/REVIEW_EACH/)
  await assert.rejects(review([findings[0],findings[0]]),/REVIEW_EACH/)
  await assert.rejects(review([{...findings[0],status:'ACCEPTED'},findings[1]]),/INVALID_VISUAL/)
  await assert.rejects(review([{...findings[0],part_ids:['absent']},findings[1]]),/INVALID_FEATURE_PARTS/)
  await assert.rejects(update({feature_mapping:[{part_ids:['absent']}]}),/INVALID_FEATURE_PARTS/)
  await assert.rejects(update({feature_mapping:[{observation_id:'absent',part_ids:['unit']}]}),/UNKNOWN_OBSERVATION/)
  await assert.rejects(update({feature_mapping:[{source_status:'OBSERVED',part_ids:['unit']}]}),/OBSERVATION_REQUIRED/)
  const gap={...findings[1],part_ids:[],status:'UNMODELED',difference:'Missing surface',action:'Refine'}
  const submission={request_id:'review',visual_review:{candidate_id,view_ids:ids,findings:[findings[0],gap]}}
  assert.equal((await ingest(submission)).visual_review.open,1)
  assert.ok((await ingest(submission)).replayed)
  await ingest({images:[{path:front.image_path}],visual_observations:observations})
  await reopen()
  assert.deepEqual(await guard(),before)
  assert.equal((await state()).visual_review.status,'HOST_REVIEW_WITH_GAPS')
  await update({parts_spec:[{...parameters.parts_spec[0],shape:'rounded_box',corner_radius_mm:3}]})
  assert.equal((await state()).visual_review.status,'STALE')
  await assert.rejects(review(),/STALE_OR_UNKNOWN/)
  await assert.rejects(ingest(submission),/STALE_VISUAL_REVIEW/)
  const newIds=[(await view('front')).view_id,(await view('iso')).view_id]
  await assert.rejects(review(findings,[newIds[0],ids[1]]),/STALE_OR_UNKNOWN/)
  const imageFile=(await view('front')).image_path
  const actual=await readFile(imageFile)
  await writeFile(imageFile,'tampered')
  await assert.rejects(review(findings,newIds),/DIGEST_MISMATCH/)
  await writeFile(imageFile,actual)
  assert.equal((await review(findings,newIds)).visual_review.status,'HOST_REVIEWED')
  await run('construct_geometry')
  const accepted=await post('commit-draft',{...await preview(),confirmed:true})
  assert.ok(accepted.ok,JSON.stringify(accepted).slice(0,300))
  const revision_sha256=accepted.commit.revision_sha256
  const added=await ingest({images:[{path:iso.image_path}],visual_observations:[observations[0]]})
  assert.equal(added.intent.observations.length,3)
  assert.equal((await state()).visual_review.status,'STALE')
  const r1=await post('mesh',{candidate_id:null,revision_sha256})
  assert.equal(r1.references.length,1)
  assert.equal(r1.visual_review.status,'HOST_REVIEWED')
  const pinned=await session.call('render_view',{project_id,reference_sha256})
  assert.equal(pinned.revision_sha256,revision_sha256)
  assert.equal(pinned.view_id,undefined)
  await assert.rejects(session.call('render_view',{project_id,reference_sha256:iso.image_sha256}),/INVALID_REFERENCE/)
  await run('create_candidate',{candidate_id:'other',label:'Other',parameters})
  const inactive=await post('mesh',{preview_candidate:true})
  assert.equal(inactive.references.length,2)
  assert.equal(inactive.visual_review.status,'STALE')
  const a=await view('front'),b=await view('iso',{candidate_id:'other'})
  await assert.rejects(review([...findings,{...gap,observation_id:added.intent.observations.at(-1).id}],[a.view_id,b.view_id]),/STALE_OR_UNKNOWN/)
  assert.equal((await state()).active_candidate.candidate_id,'other')
  assert.equal((await state()).visual_review.status,'NOT_REVIEWED')
}
