import {locked} from '../src/design/journal.mjs'
import {loadMeta,loadCandidate,saveCandidate} from '../src/design/state.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID,randomBytes} from 'node:crypto'
import {createSession} from '../src/agent/session.mjs'

async function fixture(t,{paired,send,allowEdits=true}={}){
  const root=await mkdtemp(join(tmpdir(),'receipt-'))
  const env={...process.env,I2P_HOME:root,I2P_RUNS_ROOT:join(root,'runs'),I2P_OFFLINE:'1'}
  const full=await createSession({env})
  const {project_id}=await full.call('start_product',{brief:'Receipt test'})
  const candidate_id='draft',target={project_id,candidate_id}
  await full.call('create_candidate',{...target,request_id:randomUUID(),label:'draft',parameters:{
    parts_spec:['A','B'].map((id,i)=>({id,shape:'box',size_mm:[30,25,9],origin_mm:[40*i,0,0]}))}})
  let active=true
  const refs=[],known=new Set(),sessions=[full]
  const trigger={projectId:project_id,bindingId:randomBytes(16).toString('hex'),epoch:1,current:()=>active,
    ...(!paired&&{mode:'session',userId:'user',deviceId:'device',sessionId:'session',destination:'test',
      cost:'offline',allowEdits,authenticate:p=>known.has(p)}),
    async submit(ref){
      refs.push(ref)
      return send?send(ref,ws):{state:'ACCEPTED'}
    }}
  const open=async()=>{
    const session=await createSession({env,workspaceTrigger:trigger})
    sessions.push(session)
    const {workspace_url}=await session.call('open_living_workspace',{project_id})
    const origin=new URL(workspace_url).origin
    const post=async(path,data={})=>(await fetch(new URL(path,workspace_url),{method:'POST',headers:{origin},
      body:JSON.stringify({project_id,...data})})).json()
    const state=()=>post('state')
    const connect=()=>{const p={};known.add(p);return session.connectWorkspace(p)}
    return {session,post,state,connect,events:key=>fetch(new URL('events?'+key,workspace_url),{headers:{origin}})}
  }
  t.after(async()=>{for(const s of sessions.reverse())await s.close();await rm(root,{recursive:true,force:true,maxRetries:3})})
  const api=await open(),{session:ws,post,state}=api
  if(!paired)assert.ok((await post('binding',{action:'bind',token:(await state()).binding.token})).ok)
  const {draft_seq,draft_digest}=await state()
  const guard={...target,expected_revision:0,expected_revision_sha256:'',expected_draft_seq:draft_seq,expected_draft_digest:draft_digest}
  const payload=(ctx={})=>({request_id:randomUUID(),message:'Question',selection_context:{
    candidate_id,revision:0,revision_sha256:'',draft_seq,draft_digest,scope:'part',part_id:'A',intent:'consultation',...ctx}})
  async function submit(ctx){
    const body=payload(ctx)
    assert.ok((await post('chat',body)).ok)
    if(!paired)await ws.drainWorkspace()
    return body
  }
  return {...api,env,full,refs,open,guard,payload,submit,revoke(){active=false}}
}

async function resolve(peer,ref){
  const {project_id,request_id}=await peer.call('resolve_workspace_request',{ref})
  const owner=randomUUID()
  const receipt=(status,extra={})=>peer.call('workspace_receipt',{project_id,request_id,owner,status,...extra})
  const {claim_generation}=(await receipt('RECEIVED')).item
  const auth={request_id,request_owner:owner,claim_generation}
  return {auth,receipt:(status,extra)=>receipt(status,{claim_generation,...extra})}
}

const answer={answer_text:'Choose a spacing',clarification_options:['Wide','Narrow']}
async function checkAnswer(receipt){
  for(const input of [{},{answer_text:''},{answer_text:'  '}]){
    await assert.rejects(receipt('ANSWERED',input),/INVALID_ANSWER/)
  }
  await assert.rejects(receipt('DONE'),/INVALID_ANSWER/)
  const result=await receipt('ANSWERED',answer)
  assert.equal(result.item.answer_version,1)
  assert.deepEqual(await receipt('ANSWERED',answer),result)
  for(const change of [{answer_text:'other'},{clarification_options:['other']},{owner:randomUUID()},{claim_generation:9}])
    await assert.rejects(receipt('ANSWERED',{...answer,...change}),/CONFLICT|CLAIM|ACCESS/)
}

test('S01 S02 S04 bound answers are visible, immutable and read only',async t=>{
  const f=await fixture(t)
  await f.submit()
  const peer=f.connect(),{receipt,auth}=await resolve(peer,f.refs[0])
  for(const tool of ['update_parameter','assign_material']){
    const args={...f.guard,...auth,...(tool==='assign_material'?{part_id:'A',finish:'matte'}:{changes:{height_scale:2}})}
    await assert.rejects(peer.call(tool,args),/ACCESS_DENIED/)
    await assert.rejects(peer.call(tool,{...args,request_id:randomUUID()}),/ACCESS_DENIED/)
  }
  await checkAnswer(receipt)
  const view=await f.state()
  assert.equal(view.draft_seq,0)
  assert.equal(view.state.current_revision.revision,0)
})

test('S01 S02 paired callback also requires a visible answer',async t=>{
  const done=Promise.withResolvers()
  const f=await fixture(t,{paired:true,async send(ref,ws){
    try{
      const {project_id,request_id}=await ws.resolveWorkspaceRequest(ref)
      const owner=randomUUID()
      const receipt=(status,extra={})=>ws.call('workspace_receipt',{project_id,request_id,owner,status,...extra})
      const {claim_generation}=(await receipt('RECEIVED')).item
      await checkAnswer((status,extra)=>receipt(status,{claim_generation,...extra}))
      done.resolve()
    }catch(e){done.resolve(e)}
    return {state:'ACCEPTED'}
  }})
  await f.submit()
  const error=await done.promise
  if(error)throw error
  assert.equal((await f.state()).draft_seq,0)
})

const appearance=part_id=>({op:'set_appearance',target:{part_id},color_hex:'#224466'})
test('S03 S04 scoped edit requires write evidence and cannot hide or repeat it',async t=>{
  const f=await fixture(t)
  await f.submit({intent:'edit',status:'PART_ONLY'})
  const peer=f.connect(),{auth,receipt}=await resolve(peer,f.refs[0])
  const write=local_op=>peer.call('update_parameter',{...f.guard,...auth,local_op})
  await assert.rejects(receipt('DONE'),/NO_RECORDED_EDIT/)
  await assert.rejects(write(appearance('B')),/SELECTION/)
  await assert.rejects(write({op:'move_feature',target:{part_id:'A',feature_id:'unknown'}}),/SELECTION/)
  const op=appearance('A')
  assert.ok((await write(op)).ok)
  await assert.rejects(receipt('FAILED'),/ALREADY_APPLIED/)
  assert.ok((await write(op)).replayed)
  assert.equal((await receipt('DONE')).item.outcome,'DRAFT_WRITTEN')
  assert.equal((await f.state()).edit_log.length,1)
})


function clock(t){
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  return value=>{now=value}
}
const inspect=f=>locked(f.env.I2P_RUNS_ROOT,f.guard.project_id,head=>loadMeta(head))
const messages=async f=>(await f.state()).state.workspace_messages

for(const state of ['ACCEPTED','SUBMITTED'])test('S05 '+state+' without a claim expires at the reference boundary',async t=>{
  const at=clock(t),f=await fixture(t,{send:()=>({status:state})})
  await f.submit()
  const {expires}=(await inspect(f)).workspace_delivery[f.refs[0]]
  for(const delta of [-1,0,1]){
    at(expires+delta)
    const [item]=await messages(f)
    assert.equal(item.status,'SAVED')
    assert.equal(item.delivery,state)
    assert.equal(item.delivery_reason,delta<0?undefined:'REFERENCE_EXPIRED')
    assert.equal(item.next_action,delta<0?undefined:'RECONCILE')
    if(delta>=0)await assert.rejects(f.connect().call('resolve_workspace_request',{ref:f.refs[0]}))
  }
  assert.equal(f.refs.length,1)
})

test('S06 late owner renews a lease without renewing the private reference',async t=>{
  const at=clock(t),f=await fixture(t)
  await f.submit()
  const ref=f.refs[0],{expires}=(await inspect(f)).workspace_delivery[ref]
  at(expires-10000)
  const {receipt}=await resolve(f.connect(),ref)
  at(expires+5000)
  const {item}=await receipt('PROCESSING')
  assert.equal(item.lease_until,Date.now()+120000)
  assert.equal((await inspect(f)).workspace_delivery[ref].expires,expires)
  await assert.rejects(f.connect().call('resolve_workspace_request',{ref}),/UNAVAILABLE/)
  assert.equal((await messages(f))[0].delivery_reason,undefined)
  f.revoke()
  await assert.rejects(receipt('ANSWERED',answer),/DENIED/)
})

test('S07 lease boundary, takeover and late generation cannot write',async t=>{
  const at=clock(t),f=await fixture(t)
  await f.submit({intent:'edit'})
  const peer=f.connect(),old=await resolve(peer,f.refs[0])
  const until=(await messages(f))[0].lease_until
  at(until-1)
  assert.equal((await messages(f))[0].delivery_reason,undefined)
  await assert.rejects(resolve(f.connect(),f.refs[0]),/ALREADY_CLAIMED/)
  at(until)
  assert.equal((await messages(f))[0].delivery_reason,'CLAIM_EXPIRED')
  const next=f.connect(),current=await resolve(next,f.refs[0])
  at(until+1)
  assert.equal(current.auth.claim_generation,2)
  await assert.rejects(old.receipt('PROCESSING'))
  await assert.rejects(old.receipt('ANSWERED',answer))
  const write=(p,a)=>p.call('update_parameter',{...f.guard,...a,local_op:appearance('A')})
  await assert.rejects(write(peer,old.auth),/LEASE/)
  assert.equal((await f.state()).draft_seq,0)
  assert.ok((await write(next,current.auth)).ok)
  assert.equal((await current.receipt('DONE')).item.next_action,undefined)
  assert.equal((await f.state()).edit_log.length,1)
})

test('S08 S12 a reopened in-flight request times out once without replay',async t=>{
  const at=clock(t),gate=Promise.withResolvers(),started=Promise.withResolvers()
  const f=await fixture(t,{send:()=>{started.resolve();return gate.promise}})
  try{
    await f.post('chat',f.payload())
    await started.promise
    const fresh=await f.open(),{deadline}=(await inspect(f)).workspace_delivery[f.refs[0]]
    for(const d of [-1,0,1]){
      at(deadline+d)
      const [item]=await messages(fresh)
      assert.equal(item.delivery,d<0?'SENDING':'UNKNOWN')
      if(d>=0)assert.equal(item.next_action,'RECONCILE')
    }
    gate.resolve({state:'ACCEPTED'})
    await f.session.drainWorkspace()
    assert.equal((await messages(fresh))[0].delivery,'UNKNOWN')
    assert.equal(f.refs.length,1)
  }finally{gate.resolve({state:'UNKNOWN'})}
})

for(const damaged of [false,true])test('S08 restart after draft persistence, inconsistent proof='+damaged,async t=>{
  const at=clock(t),f=await fixture(t)
  await f.submit({intent:'edit'})
  const peer=f.connect(),{auth}=await resolve(peer,f.refs[0])
  assert.ok((await peer.call('update_parameter',{...f.guard,...auth,local_op:appearance('A')})).ok)
  if(damaged)await locked(f.env.I2P_RUNS_ROOT,f.guard.project_id,async head=>{
    const c=await loadCandidate(head,f.guard.candidate_id)
    c.request_results[auth.request_id].op_id=randomUUID()
    await saveCandidate(head,c)
  })
  const until=(await inspect(f)).claims[auth.request_id].until
  at(until+1)
  const fresh=await f.open(),[item]=await messages(fresh)
  if(damaged){
    assert.equal(item.next_action,'REVIEW_REQUEST_EVIDENCE_MANUALLY')
    assert.notEqual(item.status,'DONE')
  }else{
    assert.equal(item.status,'DONE')
    assert.equal(item.outcome,'DRAFT_WRITTEN')
    assert.equal(item.decision_status,undefined)
  }
  assert.equal((await fresh.state()).edit_log.length,1)
})

test('S14 S15 I01 two fast HTTP replies survive a disconnected event stream and old seen',async t=>{
  const f=await fixture(t)
  const initial=await f.state()
  const first=(await f.events(initial.subscription)).body.getReader()
  assert.match(new TextDecoder().decode((await first.read()).value),/resync/)
  await first.cancel()
  const ids=[]
  for(let i=0;i<2;i++){
    const {request_id}=await f.submit()
    ids.push(request_id)
    const {receipt}=await resolve(f.connect(),f.refs[i])
    await receipt('ANSWERED',{answer_text:'reply '+i})
  }
  const again=await f.events(initial.subscription)
  const reader=again.body.getReader()
  try{
    const data=new TextDecoder().decode((await reader.read()).value)
    assert.match(data,/resync/)
    if(!data.includes('changed'))assert.match(new TextDecoder().decode((await reader.read()).value),/changed/)
    const snapshot=await f.state()
    assert.equal(snapshot.binding.status,'ACTIVE')
    assert.deepEqual(snapshot.state.workspace_messages.map(m=>[m.request_id,m.status,m.answer_text,m.answer_version]),
      ids.map((id,i)=>[id,'DONE','reply '+i,1]))
    assert.deepEqual((await f.state()).seen,snapshot.seen)
    assert.equal(f.refs.length,2)
    assert.equal((await f.full.call('get_product_state',{project_id:f.guard.project_id,detail_level:'inbox'})).items.length,0)
  }finally{await reader.cancel()}
  const {request_id}=await f.submit()
  const {receipt}=await resolve(f.connect(),f.refs.at(-1))
  const old=await f.state()
  await receipt('ANSWERED',answer)
  const latest=await f.state(),token=latest.binding.token
  const seen=stamp=>f.post('binding',{action:'seen',token,request_id,stamp})
  const stale=old.seen.at(-1)[1],fresh=latest.seen.at(-1)[1]
  assert.notEqual(stale,fresh)
  await seen(stale)
  const record=async()=>(await inspect(f)).workspace_delivery[f.refs.at(-1)]
  assert.equal((await record()).seen,undefined)
  assert.ok((await seen(fresh)).ok)
  const receiptAt=(await record()).seenAt
  await seen(stale);await seen(fresh)
  assert.equal((await record()).seenAt,receiptAt)
  assert.equal((await record()).seen,fresh)
  assert.equal((await f.state()).state.current_revision.revision,0)
})

test('S16 a clarification is a distinct same-scope question on the original binding',async t=>{
  const f=await fixture(t)
  const {request_id:parent_request_id}=await f.submit()
  const {receipt}=await resolve(f.connect(),f.refs[0])
  await receipt('ANSWERED',answer)
  const chat=body=>f.post('chat',body)
  for(const message of [answer.clarification_options[0],'A custom choice']){
    const child={...f.payload({parent_request_id}),message}
    assert.ok((await chat(child)).ok)
    assert.ok((await chat(child)).ok)
    assert.equal((await chat({...child,message:'other'})).error,'REQUEST_ID_CONFLICT')
    for(const change of [{parent_request_id:randomUUID()},{intent:'edit'},{request_kind:'cmf_compare'}])
      assert.equal((await chat({...child,selection_context:{...child.selection_context,...change}})).error,'REQUEST_ID_CONFLICT')
  }
  assert.equal((await messages(f)).length,3)
  assert.equal((await chat({...f.payload({parent_request_id}),message:'  '})).error,'INVALID_MESSAGE')
  for(const change of [{parent_request_id:randomUUID()},{part_id:'B'},{intent:'edit'},
    {scope:'parts',part_id:undefined,part_ids:['A','B']},{project_id:randomBytes(16).toString('hex')},
    {scope:'product',part_id:undefined}]){
    assert.equal((await chat(f.payload({parent_request_id,...change}))).ok,false)
  }
  const other=await fixture(t)
  assert.equal((await other.post('chat',other.payload({parent_request_id}))).ok,false)
  f.revoke()
  assert.equal((await chat(f.payload({parent_request_id}))).ok,false)
  assert.equal((await messages(f)).length,3)
})

for(const switchCandidate of [true,false])test('S17 reject a stale answer after '+(switchCandidate?'switch':'edit'),async t=>{
  const f=await fixture(t)
  await f.submit()
  const {receipt}=await resolve(f.connect(),f.refs[0])
  if(switchCandidate){
    const {project_id}=f.guard
    await f.full.call('create_candidate',{project_id,candidate_id:'other',label:'new',request_id:randomUUID(),
      parameters:{parts_spec:[{id:'Q',shape:'box',origin_mm:[0,0,0],size_mm:[5,6,7]}]}})
  }else await f.full.call('update_parameter',{...f.guard,request_id:randomUUID(),local_op:appearance('B')})
  await assert.rejects(receipt('ANSWERED',answer),/STALE_SELECTION/)
  assert.equal((await messages(f))[0].answer_text,undefined)
})

test('S08 reopening a pending decision after expiry cannot approve or replay it',async t=>{
  const at=clock(t),f=await fixture(t)
  await f.submit({intent:'edit'})
  const peer=f.connect(),{auth}=await resolve(peer,f.refs[0])
  const result=await peer.call('update_parameter',{...f.guard,...auth,local_op:appearance('A')})
  const preview=await f.post('preview-draft',{...f.guard,
    expected_draft_seq:result.draft_seq,expected_draft_digest:result.draft_digest})
  assert.ok(preview.decision_id)
  at((await inspect(f)).workspace_delivery[f.refs[0]].expires+1)
  const fresh=await f.open(),state=await fresh.state()
  const [row]=state.state.workspace_messages
  assert.equal(row.status,'AWAITING_CONFIRMATION')
  assert.equal(row.decision_id,preview.decision_id)
  assert.equal(row.preview_sha256,preview.preview_sha256)
  assert.equal(state.state.current_revision.revision,0)
  assert.equal(state.edit_log.length,1)
  assert.equal(state.state.decision_records.length,0)
  assert.equal(f.refs.length,1)
})

test('S04 whole-design consultations grant no implicit target and no history',async t=>{
  const f=await fixture(t)
  await f.submit({scope:'product',part_id:undefined})
  const peer=f.connect(),{auth,receipt}=await resolve(peer,f.refs[0])
  await assert.rejects(peer.call('get_product_state',{...f.guard,detail_level:'edit_history'}),/ACCESS_DENIED/)
  await assert.rejects(peer.call('update_parameter',{...f.guard,...auth,local_op:appearance('A')}),/ACCESS_DENIED/)
  await receipt('ANSWERED',answer)
  assert.equal((await f.state()).draft_seq,0)
})

for(const paired of [false,true])test('manual counts and cursors hide '+(paired?'paired':'bound')+' requests',async t=>{
  const f=await fixture(t,{paired})
  const {request_id}=await f.submit()
  const state=(detail_level,extra={})=>f.full.call('get_product_state',{project_id:f.guard.project_id,detail_level,...extra})
  const compact=(await state('local_compact')).state
  assert.deepEqual(compact.workspace_messages,[])
  assert.equal(compact.workspace_message_count,0)
  await assert.rejects(state('inbox',{after_request_id:request_id}),/INVALID_PAGE/)
  assert.equal((await messages(f))[0].request_id,request_id)
})
