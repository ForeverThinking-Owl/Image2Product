import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSession} from '../src/agent/session.mjs'

const accepted={state:'ACCEPTED'}
const busy={status:'BLOCKED',reason:'WAIT_IDLE',sent:false}

async function fixture(t,send,options={}){
  const dir=await mkdtemp(join(tmpdir(),'i2p-dispatch-'))
  const env={...process.env,I2P_HOME:dir,I2P_RUNS_ROOT:join(dir,'runs'),I2P_OFFLINE:'1'}
  const core=await createSession({env})
  const {project_id}=await core.call('start_product',{brief:'Isolation'})
  const candidate_id='fixture'
  const create=id=>core.call('create_candidate',{project_id,candidate_id:id,label:'Sample',request_id:randomUUID(),
    parameters:{parts_spec:[{id:'P',shape:'box',size_mm:[20,14,9],origin_mm:[0,0,0]}]}})
  await create(candidate_id)
  const peer={},calls=[]
  let online=true,host,url
  const binding={mode:'session',userId:randomUUID(),deviceId:randomUUID(),sessionId:randomUUID(),projectId:project_id,
    bindingId:randomBytes(16).toString('hex'),epoch:1,current:()=>online,allowEdits:true,canSignalIdle:true,
    destination:randomUUID(),cost:'Fixture',authenticate:p=>p===peer,...options,
    submit(ref,signal,event){calls.push(ref);return send(ref,signal,event)}}
  const start=async(overrides={})=>{
    await host?.close()
    host=await createSession({env,workspaceTrigger:{...binding,...overrides}})
    url=(await host.call('open_living_workspace',{project_id})).workspace_url
  }
  t.after(async()=>{await host.close();await core.close();await rm(dir,{recursive:true,force:true,maxRetries:4})})
  await start()
  const post=async(path,body={})=>(await fetch(new URL(path,url),{method:'POST',
    headers:{origin:new URL(url).origin},body:JSON.stringify({project_id,...body})})).json()
  const state=()=>post('state')
  const messages=async()=>(await state()).state.workspace_messages
  const control=async(action,request_id,token)=>post('binding',{token:token??(await state()).binding.token,action,request_id})
  assert.ok((await control('bind')).ok)
  const {draft_digest}=await state()
  const request=(intent='consultation')=>({message:randomUUID(),request_id:randomUUID(),selection_context:{
    revision:0,revision_sha256:'',draft_digest,draft_seq:0,candidate_id,scope:'part',part_id:'P',intent}})
  const submit=async(payload=request())=>{
    const result=await post('chat',payload)
    assert.ok(result.ok,JSON.stringify(result))
    return result.request_id
  }
  const patch={project_id,candidate_id,expected_draft_seq:0,expected_draft_digest:draft_digest,
    expected_revision:0,expected_revision_sha256:'',
    local_op:{op:'set_appearance',target:{part_id:'P'},cmf:{color_hex:'#334455'}}}
  return {core,project_id,create,patch,request,submit,calls,state,control,messages,start,post,
    online(value){online=value},get host(){return host},connect:()=>host.connectWorkspace(peer)}
}

async function pauseQueue(t){
  const entered=Promise.withResolvers(),release=Promise.withResolvers()
  const f=await fixture(t,()=>{
    if(f.calls.length===1){entered.resolve();return release.promise}
    return accepted
  })
  const a=await f.submit()
  await entered.promise
  const b=await f.submit()
  assert.deepEqual((await f.messages()).map(m=>m.delivery),['SENDING','RESERVED'])
  assert.ok((await f.control('pause')).ok)
  release.resolve(accepted)
  await f.host.drainWorkspace()
  assert.deepEqual((await f.messages()).map(m=>m.delivery),['ACCEPTED','RESERVED'])
  assert.equal(f.calls.length,1)
  return Object.assign(f,{a,b})
}

test('S09 pause after reservation, drain, race resume and keep sending',async t=>{
  const f=await pauseQueue(t)
  const {token}=(await f.state()).binding
  const results=await Promise.all([f.control('resume',undefined,token),f.control('resume',undefined,token)])
  assert.ok(results.some(r=>r.ok))
  const c=await f.submit()
  await f.host.drainWorkspace()
  assert.equal(f.calls.length,3)
  const api=f.connect()
  const ids=[]
  for(const ref of f.calls){
    const {project_id,request_id}=await api.call('resolve_workspace_request',{ref})
    ids.push(request_id)
    const receipt={project_id,request_id,owner:randomUUID()}
    const {item}=await api.call('workspace_receipt',{...receipt,status:'RECEIVED'})
    assert.equal(item.claim_generation,1)
    await api.call('workspace_receipt',{...receipt,status:'ANSWERED',claim_generation:1,answer_text:'OK'})
  }
  assert.deepEqual(ids,[f.a,f.b,c])
  assert.equal((await f.state()).draft_seq,0)
})

test('S11 busy is recoverable once only after a trusted idle notification',async t=>{
  const f=await fixture(t,()=>busy)
  await f.submit()
  await f.host.drainWorkspace()
  const [first]=await f.messages()
  assert.equal(first.delivery_reason,'WAIT_IDLE')
  assert.equal(first.next_action,'WAIT_FOR_IDLE')
  await Promise.all([f.host.dispatchIdle(f.calls[0]),f.host.dispatchIdle(f.calls[0])])
  await f.host.dispatchIdle(f.calls[0])
  assert.equal(f.calls.length,2)
  assert.equal((await f.messages())[0].next_action,'RECONCILE')
})

for(const [change,reason] of Object.entries({
  draft:'STALE_SELECTION',candidate:'STALE_SELECTION',cancel:'CANCELLED',
  revoke:'BINDING_REVOKED',rebind:'BINDING_REVOKED',offline:'AUTHORIZATION_LOST',expire:'REFERENCE_EXPIRED'
}))test('S10 reservation fenced after '+change,async t=>{
  if(change==='expire')t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const f=await pauseQueue(t)
  if(change==='draft')assert.ok((await f.core.call('update_parameter',{...f.patch,request_id:randomUUID()})).ok)
  if(change==='candidate')await f.create('alternative')
  if(change==='cancel')assert.ok((await f.control('cancel',f.b)).ok)
  if(change==='expire')t.mock.timers.tick(300000)
  if(change==='offline')f.online(false)
  if(change==='revoke'||change==='rebind'){
    assert.ok((await f.control('unbind')).ok)
    if(change==='rebind'){
      await f.start({epoch:2})
      assert.ok((await f.control('bind')).ok)
    }
  }else assert.equal((await f.control('resume')).ok,change!=='offline')
  await f.host.drainWorkspace()
  const row=(await f.messages())[1]
  assert.equal(row.delivery_reason??row.outcome,reason)
  if(change!=='cancel')assert.ok(row.next_action)
  assert.equal(f.calls.length,1)
})

test('S11 concurrent idle, resume and peer reconnect produce only one additional send',async t=>{
  const f=await fixture(t,()=>f.calls.length===1?busy:accepted)
  await f.submit()
  await f.host.drainWorkspace()
  const [ref]=f.calls
  await assert.rejects(f.host.dispatchIdle(randomBytes(16).toString('hex')),/ACCESS_DENIED/)
  assert.ok((await f.control('pause')).ok)
  await f.start()
  const {token}=(await f.state()).binding
  const results=await Promise.all([f.control('resume',undefined,token),f.host.dispatchIdle(ref),
    f.host.dispatchIdle(ref),Promise.resolve().then(f.connect)])
  assert.ok(results[0].ok)
  await f.host.drainWorkspace()
  assert.deepEqual(f.calls,[ref,ref])
  assert.equal((await f.messages())[0].delivery,'ACCEPTED')
  await results[3].call('resolve_workspace_request',{ref})
})

test('S11 stale busy reservation and transports without idle support require explicit action',async t=>{
  const f=await fixture(t,()=>busy)
  await f.submit()
  await f.host.drainWorkspace()
  await f.core.call('update_parameter',{...f.patch,request_id:randomUUID()})
  await f.host.dispatchIdle(f.calls[0])
  assert.equal((await f.messages())[0].next_action,'RESELECT')
  assert.equal(f.calls.length,1)
  const other=await fixture(t,()=>busy,{canSignalIdle:false})
  await other.submit()
  await other.host.drainWorkspace()
  assert.equal(other.host.dispatchIdle,undefined)
  assert.equal((await other.messages())[0].next_action,'RECONCILE')
})

test('S12 incomplete, contradictory, denied and uncertain reports never trigger retry',async t=>{
  const reports=[null,{...busy,sent:undefined},{...busy,sent:true},{...busy,state:'UNKNOWN'},
    {...busy,permissionDenied:true},{...busy,stopReason:'cancelled'},{...busy,state:'BLOCKED',status:'ACCEPTED'}]
  const f=await fixture(t,()=>{
    if(!reports.length)throw Error('offline')
    return reports.shift()
  })
  const total=reports.length+1
  for(let i=0;i<total;i++){
    await f.submit()
    await f.host.drainWorkspace()
    await f.host.dispatchIdle(f.calls[i])
    assert.equal((await f.messages())[i].next_action,'RECONCILE')
  }
  assert.equal(f.calls.length,total)
})

test('S12 cancellation fences late ACK, timeout fences a late pre-send report',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const entered=Promise.withResolvers(),release=Promise.withResolvers()
  const f=await fixture(t,()=>{
    if(f.calls.length===1){entered.resolve();return release.promise}
    t.mock.timers.tick(10000)
    return busy
  },{timeoutMs:10000})
  const id=await f.submit()
  await entered.promise
  assert.ok((await f.control('cancel',id)).ok)
  release.resolve(accepted)
  await f.submit()
  await f.host.drainWorkspace()
  await f.host.dispatchIdle(f.calls[1])
  const [a,b]=await f.messages()
  assert.equal(a.delivery,'CANCELLED')
  assert.equal(b.delivery,'UNKNOWN')
  assert.equal(b.delivery_reason,'SEND_TIMEOUT')
  assert.equal(f.calls.length,2)
})

test('S13 embedded retries require another verified click for that request',async t=>{
  const clicks=new Map(),click=id=>{
    const event={type:'click',isTrusted:true}
    clicks.set(event,id)
    return event
  }
  const f=await fixture(t,()=>f.calls.length===1?busy:accepted,{
    mode:'embedded',verifyClick:(event,identity,id)=>clicks.get(event)===id
  })
  const a=await f.submit(),b=await f.submit(),event=click(a)
  await assert.rejects(f.host.dispatchClick(b,event),/ACCESS_DENIED/)
  await f.host.dispatchClick(a,event)
  await f.host.dispatchIdle(f.calls[0])
  await f.control('pause')
  const pausedClick=click(a)
  assert.equal(await f.host.dispatchClick(a,pausedClick),0)
  const {token}=(await f.state()).binding
  await f.control('resume')
  await f.control('pause')
  assert.equal((await f.control('resume',undefined,token)).ok,false)
  await f.control('resume')
  await f.host.drainWorkspace()
  assert.equal(f.calls.length,1)
  await f.start()
  for(const used of [pausedClick,event])await assert.rejects(f.host.dispatchClick(a,used),/ACCESS_DENIED/)
  await f.host.dispatchClick(a,click(a))
  assert.deepEqual(f.calls,[f.calls[0],f.calls[0]])
  assert.equal((await f.messages())[1].delivery,'RESERVED')
})

test('S13 scheduled reservations wait for the tick, paused submissions remain manual',async t=>{
  t.mock.timers.enable({apis:['setInterval']})
  const entered=Promise.withResolvers()
  const f=await fixture(t,()=>{entered.resolve();return accepted},{mode:'schedule',cwd:tmpdir(),intervalMs:1000})
  await f.submit()
  assert.ok((await f.control('pause')).ok)
  const id=await f.submit()
  assert.ok((await f.control('resume')).ok)
  t.mock.timers.tick(999)
  await f.host.drainWorkspace()
  assert.equal(f.calls.length,0)
  t.mock.timers.tick(1)
  await entered.promise
  await f.host.drainWorkspace()
  assert.equal(f.calls.length,1)
  const inbox=await f.core.call('get_product_state',{project_id:f.project_id,detail_level:'inbox'})
  assert.deepEqual(inbox.items.map(m=>m.request_id),[id])
})

test('I03 one candidate fences duplicate, stale, disconnected and revoked writers',async t=>{
  const f=await fixture(t,()=>accepted)
  const first=f.request('edit'),second=f.request('edit')
  await Promise.all([f.submit(first),f.submit(first)])
  await f.submit(second)
  await f.host.drainWorkspace()
  assert.equal(f.calls.length,2)
  const api=f.connect(),project_id=f.project_id
  const update=api.list().find(tool=>tool.name==='update_parameter')
  assert.ok(!Object.hasOwn(update.inputSchema.properties,'axis_apply'))
  assert.ok(Object.hasOwn(f.host.list().find(tool=>tool.name==='update_parameter').inputSchema.properties,'axis_apply'))
  const edits=[]
  for(const ref of f.calls){
    const {request_id}=await api.call('resolve_workspace_request',{ref})
    const owner=randomUUID()
    await api.call('workspace_receipt',{project_id,request_id,owner,status:'RECEIVED'})
    edits.push({...f.patch,request_id,request_owner:owner,claim_generation:1})
  }
  const write=args=>api.call('update_parameter',args)
  await assert.rejects(write({...edits[0],axis_apply:{}}),/ACCESS_DENIED/)
  const results=await Promise.allSettled(edits.map(write))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.match(results.find(r=>r.status==='rejected').reason.message,/STALE/)
  const winner=edits[results.findIndex(r=>r.status==='fulfilled')]
  assert.ok((await write(winner)).replayed)
  const receipt={project_id,request_id:winner.request_id,owner:winner.request_owner,claim_generation:1,status:'FAILED'}
  await assert.rejects(api.call('workspace_receipt',receipt),/ALREADY_APPLIED|CLOSED/)
  const {candidate_id,expected_revision,expected_revision_sha256,expected_draft_seq,expected_draft_digest}=winner
  const stale=await f.post('preview-draft',{candidate_id,expected_revision,expected_revision_sha256,expected_draft_seq,expected_draft_digest})
  assert.equal(stale.ok,false)
  assert.equal(stale.error,'STALE_DRAFT_CONFLICT')
  api.close()
  await assert.rejects(write(winner),/ACCESS_DENIED/)
  assert.ok((await f.control('unbind')).ok)
  await assert.rejects(f.connect().call('resolve_workspace_request',{ref:f.calls[0]}),/UNAVAILABLE_REQUEST/)
  const state=await f.state()
  assert.equal(state.draft_seq,1)
  assert.equal(state.edit_log.length,1)
  assert.equal(state.state.decision_records.length,0)
})
