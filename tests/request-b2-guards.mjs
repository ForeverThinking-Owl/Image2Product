// Fixture-only edits and decisions. Never use an existing project.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSession} from '../src/agent/session.mjs'
import {bytesAt,locked} from '../src/design/journal.mjs'
import {readHead,readHistory} from '../src/design/store.mjs'
import {listCandidates,loadCandidate,saveCandidate,loadDecisions,saveDecisions} from '../src/design/state.mjs'
import {assertAllStockThickness,computeDraftDigest} from '../src/design/local-edit.mjs'
import {compileDesign} from '../src/design/compile.mjs'
import {listAllMaterials} from '../src/engineering/materials.mjs'

const stock=listAllMaterials().find(m=>m.thickness_mm===18)
const undo=target_op_id=>({op:'selective_undo',target_op_id})

async function fixture(t,{material_id='ABS',orientation='Z',empty=false}={}){
  const home=await mkdtemp(join(tmpdir(),'i2p-guard-'))
  const env={...process.env,I2P_HOME:home,I2P_RUNS_ROOT:join(home,'projects'),I2P_OFFLINE:'1'}
  let session=await createSession({env})
  t.after(async()=>{await session.close();await rm(home,{recursive:true,force:true,maxRetries:4})})
  const reopen=async()=>{await session.close();session=await createSession({env})}
  const call=(...args)=>session.call(...args)
  const {project_id}=await call('start_product',{brief:'Guarded edits'})
  const part_id='P'+randomUUID().slice(0,8),candidate_id='plate'
  const panel={id:part_id,shape:'box',material_id,orientation,origin_mm:[20,0,0],size_mm:[80,30,18]}
  const fixed={id:'Fixed',shape:'box',origin_mm:[0,0,0],size_mm:[20,30,18]}
  const parts_spec=[fixed,panel]
  const create=(parameters,request_id=randomUUID())=>call('create_candidate',{project_id,candidate_id,request_id,label:'Trial',parameters})
  if(!empty)await create({parts_spec})
  const read=async(detail_level='local_compact')=>(await call('get_product_state',{project_id,detail_level})).state
  const guard=async()=>{
    const {expected_revision,expected_revision_sha256,draft_seq,draft_digest}=await read()
    return {project_id,candidate_id,expected_revision,expected_revision_sha256,expected_draft_seq:draft_seq,expected_draft_digest:draft_digest}
  }
  const update=args=>call('update_parameter',args)
  const change=async data=>update({...await guard(),request_id:randomUUID(),...data})
  const local=local_op=>change({local_op})
  const paint=(target,color_hex)=>local({op:'set_appearance',target:{part_id:target},color_hex})
  const dir=join(env.I2P_RUNS_ROOT,project_id,'.imagine2product','ai-native')
  const snapshot=()=>Promise.all(['candidates/'+candidate_id+'.json','idempotency.json'].map(file=>readFile(join(dir,file),'utf8')))
  return {root:env.I2P_RUNS_ROOT,project_id,create,part_id,panel,fixed,call,guard,update,change,local,paint,read,reopen,snapshot}
}

for(const path of ['assign_material','set_appearance'])test('B2 '+path+' inverse rechecks current stock thickness',async t=>{
  const {local,change,call,guard,read,part_id}=await fixture(t,{material_id:stock.id})
  const material_id='ABS'
  if(path==='assign_material')await call(path,{...await guard(),request_id:randomUUID(),part_id,material_id})
  else await local({op:path,target:{part_id},material_id})
  await change({changes:{part_patches:{[part_id]:{size_mm:[80,30,5]}}}})
  const before=await guard()
  const [entry]=(await read('edit_history')).items
  const result=await local(undo(entry.op_id))
  assert.equal(result.ok,false)
  assert.equal(result.error,'MATERIAL_THICKNESS_MISMATCH '+part_id)
  assert.equal(entry.undo_available,false)
  assert.equal(entry.undo_blocker,result.error)
  assert.deepEqual(await guard(),before)
  assert.equal((await read('full')).cmf_by_part[part_id].material_id,material_id)
  await assert.rejects(call('assign_material',{...before,request_id:randomUUID(),part_id,material_id:stock.id}),/MATERIAL_THICKNESS_MISMATCH/)
  await change({changes:{part_patches:{[part_id]:{size_mm:[80,30,18]}}}})
  assert.equal((await read('edit_history')).items[0].undo_available,true)
  assert.equal((await local(undo(entry.op_id))).ok,true)
  assert.equal((await read('full')).cmf_by_part[part_id].material_id,stock.id)
})

test('B2 history predicts an underlying material conflict, including after reopen',async t=>{
  const {paint,part_id,panel,fixed,change,reopen,read,local,guard}=await fixture(t)
  const {op_id}=await paint(part_id,'#00FF00')
  await change({changes:{parts_spec:[fixed,{...panel,material_id:'PP'}]}})
  await reopen()
  const before=await guard()
  const [entry]=(await read('edit_history')).items
  const result=await local(undo(op_id))
  assert.equal(result.error,'UNDO_APPEARANCE_CONFLICT')
  assert.equal(entry.undo_blocker,result.error)
  assert.equal(entry.undo_available,false)
  assert.deepEqual(await guard(),before)
  assert.equal((await read('full')).cmf_by_part[part_id].color_hex,'#00FF00')
})

test('B2 selective undo requires complete R0 and R1 guards and replays only identical requests',async t=>{
  const {call,paint,part_id,fixed,read,guard,update,snapshot,reopen}=await fixture(t)
  const original=(await read('full')).cmf_by_part[part_id].color_hex
  const {op_id}=await paint(part_id,'#BBAA00')
  await paint(fixed.id,'#CC1122')
  const r0=await guard()
  const payload={...r0,local_op:undo(op_id),request_id:randomUUID()}
  const incomplete=async stamp=>{
    const before=await snapshot()
    for(const field of Object.keys(stamp)){
      const args={...payload,...stamp}
      delete args[field]
      await assert.rejects(update(args),/MISSING_INPUT|REVISION_REQUIRED/,field)
    }
    assert.deepEqual(await snapshot(),before)
  }
  await incomplete(r0)
  const {workspace_url}=await call('open_living_workspace',{project_id:r0.project_id})
  const post=async(path,data={})=>{
    const res=await fetch(new URL(path,workspace_url),{method:'POST',headers:{origin:new URL(workspace_url).origin},
      body:JSON.stringify({...r0,...data})})
    const out=await res.json()
    assert.ok(out.ok,out.error)
    return out
  }
  const {decision_id,preview_sha256}=await post('preview-draft')
  await post('commit-draft',{decision_id,preview_sha256,confirmed:true})
  await reopen()
  const r1=await guard()
  assert.equal(r1.expected_revision,1)
  assert.equal(r1.expected_draft_seq,r0.expected_draft_seq)
  await incomplete(r1)
  const before=await snapshot()
  await assert.rejects(update(payload),/STALE_REVISION/)
  for(const [field,value,error] of [
    ['project_id','invalid',/INVALID_PROJECT_ID/],['candidate_id','missing',/CANDIDATE_NOT_FOUND/],
    ['expected_revision_sha256','',/STALE_REVISION_SHA256/],['expected_draft_seq',0,/STALE_DRAFT/],
    ['expected_draft_digest','wrong',/STALE_DRAFT/]
  ])await assert.rejects(update({...payload,...r1,[field]:value}),error)
  assert.deepEqual(await snapshot(),before)
  const valid={...payload,...r1}
  assert.equal((await update(valid)).ok,true)
  const after=await snapshot()
  assert.equal((await update(valid)).replayed,true)
  await assert.rejects(update({...valid,local_op:undo('other')}),/IDEMPOTENCY_CONFLICT/)
  assert.deepEqual(await snapshot(),after)
  const state=await read('full')
  assert.equal(state.cmf_by_part[part_id].color_hex,original)
  assert.equal(state.cmf_by_part[fixed.id].color_hex,'#CC1122')
})

const layout=part_id=>({target_span_mm:95,layout:{frame:'world',unit:'mm',axis:'x',start_mm:0,span_mm:100,min_edge_mm:1,segments:[
  {id:'a',after:null,gap_mm:0,part_ids:['Fixed'],size_mm:20,lock_position:true},
  {id:'b',after:'a',gap_mm:0,part_ids:[part_id],min_size_mm:10,lock_position:false}
]}})
test('B2 confirmed dimension invalidates an axis preview even if draft stamps are unchanged',async t=>{
  const {call,part_id,guard,change,snapshot}=await fixture(t)
  const stamp=await guard(),axis_preview=layout(part_id)
  const preview=async()=>(await call('get_product_state',{...stamp,axis_preview})).axis_preview
  const old=await preview()
  await call('ingest_multimodal_intent',{project_id:stamp.project_id,request_id:randomUUID(),natural_language:'Matte',
    requirements:{finish:{value:'Matte',status:'USER_STATED',quote:'Matte'},overall_width_mm:{value:98,status:'AI_PROPOSED',unit:'mm'}}})
  assert.equal((await preview()).preview_sha256,old.preview_sha256)
  await call('ingest_multimodal_intent',{project_id:stamp.project_id,request_id:randomUUID(),natural_language:'Width 95 mm',
    requirements:{overall_width_mm:{value:95,status:'USER_STATED',quote:'95 mm',unit:'mm'}}})
  assert.deepEqual(await guard(),stamp)
  const apply=preview_sha256=>change({axis_apply:{...axis_preview,preview_sha256}})
  const before=await snapshot()
  await assert.rejects(apply(old.preview_sha256),/STALE_AXIS_PREVIEW/)
  assert.deepEqual(await snapshot(),before)
  const current=await preview()
  assert.notEqual(current.preview_sha256,old.preview_sha256)
  assert.equal(current.members.find(m=>m.part_id==='Fixed').action,'KEEP')
  assert.deepEqual(current.measured_envelope_after_mm,[95,30,18])
  assert.equal((await apply(current.preview_sha256)).ok,true)
})

test('B2 rotated stock remains unsupported for axis previews',async t=>{
  const {call,part_id,guard,snapshot}=await fixture(t,{orientation:'Y_POS'})
  const before=await snapshot()
  await assert.rejects(call('get_product_state',{...await guard(),axis_preview:layout(part_id)}),/AXIS_UNSUPPORTED_FRAME_OR_SHAPE/)
  assert.deepEqual(await snapshot(),before)
})

test('B2 changing only local depth cannot keep incompatible fixed stock',async t=>{
  const {call,guard,change,part_id,snapshot,read}=await fixture(t,{material_id:stock.id})
  const resize=(depth,extra={})=>change({changes:{part_patches:{[part_id]:{size_mm:[74,30,depth],...extra}}}})
  const propose=async()=>call('propose_revision',{...await guard(),request_id:randomUUID()})
  assert.ok((await resize(stock.thickness_mm)).ok)
  assert.ok((await propose()).ok)
  const before=await snapshot()
  const depth=stock.thickness_mm/2
  const mismatch={message:'MATERIAL_THICKNESS_MISMATCH '+part_id}
  await assert.rejects(resize(depth),mismatch)
  assert.deepEqual(await snapshot(),before)
  assert.ok((await resize(depth,{material_id:'ABS'})).ok)
  assert.ok((await propose()).ok)
  const after=await snapshot()
  await assert.rejects(call('assign_material',{...await guard(),request_id:randomUUID(),part_id,material_id:stock.id}),mismatch)
  assert.deepEqual(await snapshot(),after)
  assert.equal((await read('full')).cmf_by_part[part_id].material_id,'ABS')
})

test('B2 creation checks effective stock before saving or reserving the request',async t=>{
  const {call,guard,snapshot,part_id}=await fixture(t)
  const initial=await guard(),before=await snapshot()
  const args={project_id:initial.project_id,candidate_id:'next',label:'Next',request_id:randomUUID()}
  const create=parameters=>call('create_candidate',{...args,parameters})
  const part={id:part_id,shape:'box',size_mm:[86,34,5],material_id:stock.id}
  const mismatch={message:'MATERIAL_THICKNESS_MISMATCH '+part_id}
  await assert.rejects(create({parts_spec:[part]}),mismatch)
  const floor_check_inputs={
    bodies:[{id:part_id,mass_kg:'0.0099416',center_of_mass_mm:['43','17','2.5']}],
    supports:[[0,0],[86,0],[86,34],[0,34]].map(([x,y],i)=>({id:'S'+i,part_id,point_mm:[String(x),String(y),'0']})),
    gravity_m_s2:'9.81',friction_coefficient:'0.4',min_tipping_margin_mm:'5',load_cases:[{id:'static',point_loads:[]}]
  }
  const full={...part,size_mm:[86,34,stock.thickness_mm]}
  await assert.rejects(create({parts_spec:[full],part_patches:{[part_id]:{size_mm:part.size_mm}},floor_check_inputs}),mismatch)
  assert.deepEqual(await guard(),initial)
  assert.deepEqual(await snapshot(),before)
  assert.ok((await create({parts_spec:[full]})).ok)
  assert.ok((await call('propose_revision',{...await guard(),candidate_id:args.candidate_id,request_id:randomUUID()})).ok)
})

for(const generated of [false,true])test('B2 an existing stock conflict blocks confirmation and preview replay until repaired: '+
  (generated?'generated':'authored'),async t=>{
  const f=await fixture(t,{material_id:stock.id,empty:generated})
  const {root,call,guard,reopen,change}=f
  const part_id=generated?'Pin_J':f.part_id
  if(generated)await f.create(dowel(stock.id,[9,9]))
  const {project_id,candidate_id}=await guard()
  const propose=(request_id=randomUUID())=>call('propose_revision',{project_id,candidate_id,request_id})
  const request_id=randomUUID()
  const {decision_id,preview_sha256}=await propose(request_id)
  // Model a pre-guard draft on disk with its open decision and matching draft stamps.
  await locked(root,project_id,async head=>{
    const c=await loadCandidate(head,candidate_id)
    if(generated)c.parameters.connections.J.engagement_mm=[5,5]
    else c.parameters.parts_spec.find(p=>p.id===part_id).size_mm[2]=5
    c.draft_digest=computeDraftDigest(c)
    c.pending_proposal.draft_digest=c.draft_digest
    const ledger=await loadDecisions(head)
    ledger.pending.find(d=>d.decision_id===decision_id).draft_digest=c.draft_digest
    await saveCandidate(head,c)
    await saveDecisions(head,ledger)
  })
  await reopen()
  const stamp=await guard(),error='MATERIAL_THICKNESS_MISMATCH '+part_id
  const {workspace_url}=await call('open_living_workspace',{project_id})
  const response=await fetch(new URL('commit-draft',workspace_url),{method:'POST',headers:{origin:new URL(workspace_url).origin},
    body:JSON.stringify({...stamp,decision_id,preview_sha256,confirmed:true})})
  assert.equal(response.status,409)
  assert.deepEqual(await response.json(),{ok:false,error})
  await assert.rejects(propose(request_id),{message:error})
  await assert.rejects(propose(),{message:error})
  assert.deepEqual(await guard(),stamp)
  const head=await readHead(root,project_id)
  assert.equal((await readHistory(head)).length,0)
  assert.equal((await loadDecisions(head)).pending.find(d=>d.decision_id===decision_id).status,'OPEN')
  const changes=generated?{connections:dowel(stock.id,[8,10]).connections}:{part_patches:{[part_id]:{material_id:'ABS'}}}
  assert.ok((await change({changes})).ok)
  const repaired=await propose()
  assert.ok(repaired.ok)
  assert.notEqual(repaired.decision_id,decision_id)
})

function dowel(material,engagement_mm,id='J'){
  const parts_spec=[0,12].map((z,i)=>({
    id:'P'+i,shape:'box',size_mm:[55,42,12],origin_mm:[0,0,z],material_id:'ABS'
  }))
  const joint={id,method:'dowel',parts:['P0','P1'],faces:['z_max','z_min'],anchor_mm:[22,20],
    diameter_mm:4,side_gap_mm:0.25,bottom_gap_mm:0.4,tolerance_mm:0.05,material,engagement_mm}
  return {parts_spec,connections:{[id]:joint}}
}

test('B2 generated PP dowel survives a guarded width edit and fresh preview',async t=>{
  const {create,guard,change,call}=await fixture(t,{empty:true})
  await create(dowel('PP',[5,5]))
  const before=await guard()
  const edit=await change({changes:{part_patches:{P0:{size_mm:[57,42,12]}}}})
  assert.ok(edit.ok)
  assert.equal(edit.draft_seq,before.expected_draft_seq+1)
  assert.notEqual(edit.draft_digest,before.expected_draft_digest)
  const preview=await call('propose_revision',{...await guard(),request_id:randomUUID()})
  assert.ok(preview.ok)
  assert.ok(preview.part_ids.includes('Pin_J'))
  assert.deepEqual(preview.blockers,[])
})

test('B2 generated stock dowel checks both engagement lengths on create, edit, replay and commit',async t=>{
  const {create,guard,change,call,root,project_id,reopen,snapshot}=await fixture(t,{empty:true})
  const material='METSA_BIRCH_18'
  await create(dowel(material,[9,9]))
  const stamp=await guard(),args={...stamp,request_id:randomUUID()}
  const preview=await call('propose_revision',args)
  assert.ok(preview.ok)
  const before=await snapshot()
  await assert.rejects(change({changes:{connections:dowel(material,[5,5]).connections}}),
    {message:'MATERIAL_THICKNESS_MISMATCH Pin_J'})
  assert.deepEqual(await snapshot(),before)
  await reopen()
  const replay=await call('propose_revision',args)
  assert.equal(replay.replayed,true)
  assert.equal(replay.preview_sha256,preview.preview_sha256)
  const {workspace_url}=await call('open_living_workspace',{project_id})
  const {decision_id,preview_sha256}=preview
  const res=await fetch(new URL('commit-draft',workspace_url),{method:'POST',headers:{origin:new URL(workspace_url).origin},
    body:JSON.stringify({...stamp,decision_id,preview_sha256,confirmed:true})})
  const result=await res.json()
  assert.ok(result.ok,result.error)
  const history=await readHistory(await readHead(root,project_id))
  assert.equal(history.length,1)
  const frozen=JSON.parse(await bytesAt(history[0],'design/delivery.json'))
  assert.equal(frozen.cmf.Pin_J.thickness_mm,18)
  assert.deepEqual(frozen.manufacturing_specs.Pin_J.dimensional_constraints.size_mm,[4,4,18])
})

test('B2 generated short stock dowel refuses creation without consuming the request',async t=>{
  const {create,root,project_id,call,guard,change}=await fixture(t,{empty:true})
  const request_id=randomUUID()
  await assert.rejects(create(dowel('METSA_BIRCH_18',[5,5]),request_id),
    {message:'MATERIAL_THICKNESS_MISMATCH Pin_J'})
  const head=await readHead(root,project_id)
  assert.deepEqual(await listCandidates(head),[])
  assert.deepEqual(await readHistory(head),[])
  assert.ok((await create(dowel('PP',[5,5]),request_id)).ok)
  const before=await guard()
  await assert.rejects(change({changes:{connections:dowel('METSA_BIRCH_18',[5,5]).connections}}),
    {message:'MATERIAL_THICKNESS_MISMATCH Pin_J'})
  assert.deepEqual(await guard(),before)
  assert.ok((await change({changes:{connections:dowel('METSA_BIRCH_18',[8,10],'Other').connections}})).ok)
  const preview=await call('propose_revision',{...await guard(),request_id:randomUUID()})
  assert.ok(preview.ok)
  assert.ok(preview.part_ids.includes('Pin_Other'))
})

test('B2 missing generated geometry fails closed in either edit snapshot',()=>{
  const graph=compileDesign(dowel('PP',[5,5]))
  const missing=structuredClone(graph)
  missing.inputs.connections={}
  const error={message:'INVALID_PART_GEOMETRY Pin_J'}
  assert.throws(()=>assertAllStockThickness(missing),error)
  assert.throws(()=>assertAllStockThickness(graph,missing),error)
  assert.throws(()=>assertAllStockThickness(missing,graph),error)
})
