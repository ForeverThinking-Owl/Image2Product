// Loopback HTTP and an authenticated fixture transport. Decisions are simulated.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID,randomBytes} from 'node:crypto'
import {createSession} from '../src/agent/session.mjs'
import {locked} from '../src/design/journal.mjs'
import {loadCandidate,saveCandidate,loadMeta,loadDecisions,saveDecisions} from '../src/design/state.mjs'

const busy={state:'BLOCKED',sent:false,reason:'WAIT_IDLE'}
const ack={state:'ACCEPTED'}

async function fixture(t,submit=()=>ack){
  let now=Date.now(),online=true,host,url
  t.mock.method(Date,'now',()=>now)
  const root=await mkdtemp(join(tmpdir(),'i2p-recover-'))
  const env={...process.env,I2P_HOME:root,I2P_RUNS_ROOT:join(root,'runs'),I2P_OFFLINE:'1'}
  const session=await createSession({env})
  t.after(async()=>{await host?.close();await session.close();await rm(root,{recursive:true,force:true,maxRetries:3})})
  const {project_id}=await session.call('start_product',{brief:'Recovery'})
  const candidate_id='fixture',request_id=randomUUID(),owner=randomUUID(),refs=[],peer={}
  await session.call('create_candidate',{project_id,candidate_id,request_id:randomUUID(),label:'Fixture',
    parameters:{parts_spec:[{id:'panel',shape:'box',size_mm:[24,20,3],origin_mm:[0,0,0]}]}})
  const trigger={projectId:project_id,bindingId:randomBytes(16).toString('hex'),epoch:1,mode:'session',
    userId:randomUUID(),deviceId:randomUUID(),sessionId:randomUUID(),destination:'fixture',cost:'offline',allowEdits:true,
    current:()=>online,authenticate:p=>p===peer,submit(ref){refs.push(ref);return submit(host,ref,refs.length,peer)}}
  async function open(canSignalIdle=true){
    await host?.close()
    host=await createSession({env,workspaceTrigger:{...trigger,canSignalIdle}})
    url=new URL((await host.call('open_living_workspace',{project_id})).workspace_url)
  }
  await open()
  const post=async(path,data={})=>{
    const r=await fetch(new URL(path,url),{method:'POST',headers:{origin:url.origin},body:JSON.stringify({project_id,...data})})
    const body=await r.json()
    assert.ok(body.ok,body.error)
    return body
  }
  const state=()=>post('state')
  await post('binding',{action:'bind',token:(await state()).binding.token})
  const {draft_seq,draft_digest}=await state()
  await post('chat',{request_id,message:'Recolor',selection_context:{project_id,candidate_id,draft_seq,draft_digest,
    revision:0,revision_sha256:'',intent:'edit',scope:'part',part_id:'panel'}})
  await host.drainWorkspace()
  let conn
  const receipt=(status,extra={})=>conn.call('workspace_receipt',{project_id,request_id,owner,status,claim_generation:1,...extra})
  const claim=async()=>{
    conn=host.connectWorkspace(peer)
    await conn.call('resolve_workspace_request',{ref:refs[0]})
    await receipt('RECEIVED')
    await receipt('PROCESSING',{progress_text:'working'})
  }
  const edit=async()=>{
    await claim()
    const guard={project_id,candidate_id,expected_revision:0,expected_revision_sha256:''}
    const changed=await conn.call('update_parameter',{...guard,request_id,claim_generation:1,request_owner:owner,
      expected_draft_seq:draft_seq,expected_draft_digest:draft_digest,local_op:{op:'set_appearance',
        target:{part_id:'panel'},cmf:{color_hex:'#485971'}}})
    return {...guard,expected_draft_seq:changed.draft_seq,expected_draft_digest:changed.draft_digest}
  }
  return {refs,post,claim,receipt,edit,state,open,request_id,candidate_id,get host(){return host},advance(ms){now+=ms},
    revoke(){online=false},inspect:fn=>locked(env.I2P_RUNS_ROOT,project_id,fn),
    events:key=>fetch(new URL('events?'+key,url),{headers:{origin:url.origin}}),
    item:async()=>(await state()).state.workspace_messages[0]}
}

for(const claimed of [false,true])test('idle subscriber sees '+(claimed?'claim':'reference')+' expiry without a state poll',async t=>{
  const f=await fixture(t)
  if(claimed)await f.claim()
  const before=await f.state()
  const reader=(await f.events(before.subscription)).body.getReader()
  const changed=async()=>{
    let text=''
    while(!text.includes('"type":"changed"')){
      const {done,value}=await reader.read()
      assert.ok(!done)
      text+=new TextDecoder().decode(value)
    }
    return text
  }
  let timeout
  try{
    assert.ok((await changed()).includes(before.stamp))
    f.advance(claimed?120000:300000)
    const notice=await Promise.race([changed(),new Promise((_,reject)=>{
      timeout=setTimeout(()=>reject(Error('No expiry notification')),6500)
    })])
    assert.ok(!notice.includes(before.stamp))
    const item=await f.item()
    assert.equal(item.delivery_reason,claimed?'CLAIM_EXPIRED':'REFERENCE_EXPIRED')
    assert.equal(item.next_action,'RECONCILE')
    const stable=(await f.state()).stamp
    f.advance(300000)
    assert.equal((await f.post('stamp')).stamp,stable)
    assert.equal(f.refs.length,1)
  }finally{clearTimeout(timeout);await reader.cancel()}
})

for(const outcome of [busy,ack,{state:'UNKNOWN'}, {...busy,permissionDenied:true}])
  test('trusted idle during send waits for proof: '+(outcome.permissionDenied?'denied':outcome.state),async t=>{
    const f=await fixture(t,async(host,ref,n)=>{
      if(n>1)return ack
      await host.dispatchIdle(ref)
      return outcome
    })
    assert.equal(f.refs.length,outcome===busy?2:1)
    if(outcome===busy)assert.equal((await f.item()).delivery,'ACCEPTED')
    await f.host.dispatchIdle(f.refs[0])
    assert.equal(f.refs.length,outcome===busy?2:1)
  })

for(const timing of ['early','late'])test('resolved request contradicts unsent report even before claim, '+timing+' idle',async t=>{
  let resolved
  const f=await fixture(t,async(host,ref,n,peer)=>{
    if(n!==1)return ack
    resolved=await host.connectWorkspace(peer).call('resolve_workspace_request',{ref})
    if(timing==='early')await host.dispatchIdle(ref)
    return busy
  })
  assert.equal(resolved.request_id,f.request_id)
  assert.equal(resolved.message,'Recolor')
  if(timing==='late')await f.open()
  await f.host.dispatchIdle(f.refs[0])
  assert.equal(f.refs.length,1)
  const item=await f.item()
  assert.equal(item.status,'SAVED')
  assert.equal(item.delivery,'UNKNOWN')
  assert.equal(item.next_action,'RECONCILE')
  assert.notEqual(item.delivery_reason,'WAIT_IDLE')
  const record=(await f.inspect(loadMeta)).workspace_delivery[f.refs[0]]
  assert.deepEqual(record.report,busy)
  assert.equal(record.idleRetry,undefined)
  await f.claim()
  assert.equal((await f.item()).status,'PROCESSING')
  assert.equal(f.refs.length,1)
})

test('loss of idle support and authorization do not leave an automatic retry promise',async t=>{
  const f=await fixture(t,()=>busy)
  assert.equal((await f.item()).next_action,'WAIT_FOR_IDLE')
  await f.open(false)
  assert.equal((await f.item()).next_action,'RECONCILE')
  assert.equal(f.host.dispatchIdle,undefined)
  await f.open()
  f.revoke()
  await assert.rejects(f.host.dispatchIdle(f.refs[0]),/DENIED/)
  assert.notEqual((await f.item()).next_action,'WAIT_FOR_IDLE')
  assert.equal(f.refs.length,1)
})

for(const order of ['preview-first','expired','reconciled','done','accepted'])
  test('recorded write and decision survive '+order,async t=>{
    const f=await fixture(t),guard=await f.edit()
    if(order==='expired')f.advance(120000)
    if(order==='reconciled')await f.post('binding',{action:'reconcile',request_id:f.request_id,token:(await f.state()).binding.token})
    if(['done','accepted'].includes(order))await f.receipt('DONE')
    if(order!=='preview-first')assert.equal((await f.item()).outcome,'DRAFT_WRITTEN')
    const {decision_id,preview_sha256}=await f.post('preview-draft',guard)
    if(order==='preview-first')f.advance(120000)
    const waiting=await f.item()
    assert.equal(waiting.status,'AWAITING_CONFIRMATION')
    assert.equal(waiting.decision_id,decision_id)
    assert.equal(waiting.preview_sha256,preview_sha256)
    assert.equal(waiting.delivery_reason,undefined)
    const accepted=order==='accepted'
    await f.post(accepted?'commit-draft':'reject-draft',{...guard,decision_id,preview_sha256,confirmed:true,reason:'fixture'})
    const late={decision_id,preview_sha256}
    await assert.rejects(f.receipt('AWAITING_CONFIRMATION',{...late,owner:randomUUID()}),/CLAIM_REQUIRED/)
    const {item}=await f.receipt('AWAITING_CONFIRMATION',late)
    assert.equal(item.decision_status,accepted?'ANSWERED':'REJECTED')
    assert.equal(item.outcome,'DRAFT_WRITTEN')
    assert.equal(item.decision_id,decision_id)
    const final=await f.state()
    assert.deepEqual(final.state.workspace_messages[0],item)
    assert.equal(final.state.current_revision.revision,Number(accepted))
    assert.equal(final.edit_log.length,1)
    assert.equal(f.refs.length,1)
  })

for(const fault of ['missing','duplicate','ambiguous','stale'])
  test('completed write does not borrow a decision when evidence is '+fault,async t=>{
    const f=await fixture(t),guard=await f.edit()
    await f.receipt('DONE')
    if(fault==='stale'){
      const {draft_digest,draft_seq}=await f.post('local-edit',{...guard,local_op:{op:'set_appearance',target:{part_id:'panel'},cmf:{color_hex:'#384756'}}})
      Object.assign(guard,{expected_draft_seq:draft_seq,expected_draft_digest:draft_digest})
    }
    if(fault==='missing'||fault==='duplicate')await f.inspect(async head=>{
      const c=await loadCandidate(head,f.candidate_id)
      if(fault==='missing')delete c.request_results[f.request_id]
      else c.edit_log.push({...c.edit_log.at(-1),op_id:randomUUID()})
      await saveCandidate(head,c)
    })
    if(fault==='ambiguous')await f.inspect(async head=>{
      const d=await loadDecisions(head)
      d.pending.push({kind:'COMMIT_REVISION_APPROVAL',candidate_id:f.candidate_id,decision_id:randomUUID(),status:'SUPERSEDED',
        expected_revision:0,expected_revision_sha256:'',draft_seq:guard.expected_draft_seq,draft_digest:guard.expected_draft_digest})
      await saveDecisions(head,d)
    })
    await f.post('preview-draft',guard)
    const item=await f.item()
    assert.equal(item.decision_id,undefined)
    assert.equal(item.outcome,'DRAFT_WRITTEN')
    assert.equal(item.decision_status,undefined)
    assert.equal((await f.inspect(loadMeta)).workspace_messages[0].decision_id,undefined)
  })
