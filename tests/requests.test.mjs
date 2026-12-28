import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createSession} from '../src/agent/session.mjs'

async function fixture(t){
  const base=await mkdtemp(join(tmpdir(),'i2p-receipt-'))
  const env={...process.env,I2P_HOME:base,I2P_RUNS_ROOT:join(base,'store'),I2P_OFFLINE:'1'}
  const s=await createSession({env})
  t.after(async()=>{await s.close();await rm(base,{recursive:true,force:true,maxRetries:4})})
  const {project_id}=await s.call('start_product',{brief:'Isolation'})
  const candidate_id='draft',target={project_id,candidate_id}
  await s.call('create_candidate',{...target,request_id:randomUUID(),label:'draft',parameters:{
    parts_spec:['A','B'].map((id,i)=>({id,role:'member',shape:'box',size_mm:[30,25,9],origin_mm:[40*i,0,0],cmf:{color_hex:'#997755'}}))}})
  const {workspace_url}=await s.call('open_living_workspace',{project_id})
  const post=async(path,data={})=>(await fetch(new URL(path,workspace_url),{method:'POST',headers:{origin:new URL(workspace_url).origin},body:JSON.stringify({project_id,...data})})).json()
  const {draft_seq,draft_digest}=await post('state')
  const guard={expected_revision:0,expected_revision_sha256:'',expected_draft_seq:draft_seq,expected_draft_digest:draft_digest}
  async function message(){
    const request_id=randomUUID(),owner=randomUUID()
    const body={request_id,message:'edit',selection_context:{candidate_id,revision:0,revision_sha256:'',draft_seq,draft_digest,scope:'part',part_id:'A'}}
    assert.ok((await post('chat',body)).ok)
    assert.ok((await post('chat',body)).ok)
    assert.equal((await post('chat',{...body,message:'other'})).error,'REQUEST_ID_CONFLICT')
    const receipt=(status,extra={})=>s.call('workspace_receipt',{project_id,request_id,owner,status,...extra})
    const args={...target,...guard,request_id,request_owner:owner}
    const edit=(color_hex='#224466',extra={})=>s.call('update_parameter',{...args,local_op:{op:'set_appearance',target:{part_id:'A'},color_hex},...extra})
    return {receipt,args,edit,owner}
  }
  return {s,post,message,guard,env,...await message()}
}
test('unclaimed edits are rejected',async t=>{
  const {edit}=await fixture(t)
  await assert.rejects(edit(),/REQUEST_LEASE_REQUIRED/)
})
test('satisfied request has a durable proof and no edit',async t=>{
  const {edit,receipt,post}=await fixture(t)
  await receipt('RECEIVED')
  await assert.rejects(receipt('DONE'),/NO_RECORDED_EDIT/)
  assert.ok((await edit('#997755')).unchanged)
  assert.equal((await receipt('DONE')).item.outcome,'SATISFIED')
  const state=await post('state')
  assert.equal(state.draft_seq,0);assert.deepEqual(state.edit_log,[])
})
test('scope is checked across operations, conflicts are not modeling failures',async t=>{
  const {s,args,receipt,edit,post}=await fixture(t)
  await receipt('RECEIVED')
  await assert.rejects(s.call('assign_material',{...args,part_id:'B',cmf_color_hex:'#112233'}),/SELECTION/)
  await assert.rejects(s.call('update_parameter',{...args,changes:{width_scale:2}}),/SELECTION/)
  await assert.rejects(edit(undefined,{local_op:{op:'set_appearance',target:{part_id:'B'},color_hex:'#112233'}}),/SELECTION/)
  assert.equal((await post('state')).last_local_failure,null)
  const material={...args,part_id:'A',cmf_color_hex:'#112233'}
  assert.ok((await s.call('assign_material',material)).ok)
  await assert.rejects(edit(),/CONFLICT/)
  assert.equal((await receipt('DONE')).item.outcome,'DRAFT_WRITTEN')
  assert.equal((await post('state')).state.cmf_by_part.B.color_hex,'#997755')
})
test('waiting needs a preview, generations fence expired claims',async t=>{
  const {receipt,edit}=await fixture(t)
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  await receipt('RECEIVED')
  await assert.rejects(receipt('AWAITING_CONFIRMATION'),/PREVIEW_REQUIRED/)
  t.mock.timers.tick(120001)
  await assert.rejects(edit(),/LEASE_REQUIRED/)
  const owner=randomUUID()
  const {item}=await receipt('RECEIVED',{owner})
  assert.equal(item.claim_generation,2)
  await assert.rejects(edit(),/LEASE_REQUIRED/)
  await assert.rejects(edit(undefined,{request_owner:owner,claim_generation:1}),/LEASE_REQUIRED/)
  await edit(undefined,{request_owner:owner,claim_generation:2})
})
test('interrupted receipt, stale sibling, and changes replay',async t=>{
  const {s,receipt,args,post,message,env}=await fixture(t)
  const sibling=await message()
  await receipt('RECEIVED');await sibling.receipt('RECEIVED')
  const change={...args,changes:{part_patches:{A:{cmf:{color_hex:'#553311'}}}}}
  assert.ok((await s.call('update_parameter',change)).ok)
  const other=await createSession({env})
  try{
    assert.ok((await other.call('update_parameter',change)).replayed)
    await assert.rejects(sibling.edit(),/STALE/)
    assert.equal((await receipt('DONE')).item.outcome,'DRAFT_WRITTEN')
    const state=await post('state')
    assert.equal(state.edit_log.length,1);assert.equal(state.last_local_failure,null)
  }finally{await other.close()}
})

test('waiting remains bound to the user decision after lease expiry',async t=>{
  const {receipt,edit,args,post}=await fixture(t)
  await receipt('RECEIVED')
  await receipt('PROCESSING')
  assert.equal((await receipt('RECEIVED')).item.status,'PROCESSING')
  const changed=await edit()
  const guard={candidate_id:args.candidate_id,expected_revision:0,expected_revision_sha256:'',
    expected_draft_seq:changed.draft_seq,expected_draft_digest:changed.draft_digest}
  const {decision_id,preview_sha256}=await post('preview-draft',guard)
  assert.ok(decision_id)
  await assert.rejects(receipt('AWAITING_CONFIRMATION',{decision_id,preview_sha256:'wrong'}),/PREVIEW_REQUIRED/)
  await receipt('AWAITING_CONFIRMATION',{decision_id,preview_sha256})
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  t.mock.timers.tick(121000)
  await assert.rejects(receipt('RECEIVED',{owner:randomUUID()}),/AWAITING_USER/)
  await assert.rejects(receipt('DONE'),/AWAITING_USER/)
  // This workspace belongs only to fixture(t), never to an installed client.
  assert.ok((await post('reject-draft',{...guard,decision_id,preview_sha256,reason:'test'})).rejected)
  await assert.rejects(receipt('DONE'),/AWAITING_USER/)
  assert.equal((await receipt('FAILED')).item.decision_status,'REJECTED')
})
test('simultaneous claims, changed arguments and nested property order',async t=>{
  const {receipt,args,s}=await fixture(t)
  const owners=[args.request_owner,randomUUID()]
  const claims=await Promise.allSettled(owners.map(owner=>receipt('RECEIVED',{owner})))
  assert.equal(claims.filter(x=>x.status==='fulfilled').length,1)
  const request_owner=owners[claims.findIndex(x=>x.status==='fulfilled')]
  const write=cmf=>s.call('update_parameter',{...args,request_owner,local_op:{op:'set_appearance',target:{part_id:'A'},cmf}})
  await write({roughness:.7,color_hex:'#123456'})
  assert.ok((await write({color_hex:'#123456',roughness:.7})).replayed)
  await assert.rejects(write({color_hex:'#123456',roughness:.8}),/CONFLICT/)
  const inbox=await s.call('get_product_state',{project_id:args.project_id,detail_level:'inbox'})
  assert.equal(inbox.items[0].result.outcome,'DRAFT_WRITTEN')
  assert.equal(inbox.items[0].result.draft_seq,1)
})
