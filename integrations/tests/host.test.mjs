import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve as absolute} from 'node:path'
import {randomUUID,randomBytes} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {createSession} from '../../src/agent/session.mjs'
import {attachHost} from '../host.mjs'

async function fixture(t,settings={},transport){
  const dir=await mkdtemp(join(tmpdir(),'i2p-private-'))
  const env={...process.env,I2P_HOME:dir,I2P_RUNS_ROOT:join(dir,'runs'),I2P_OFFLINE:'1'}
  const core=await createSession({env})
  const {project_id}=await core.call('start_product',{brief:'Isolated'})
  const candidate_id='fixture'
  await core.call('create_candidate',{project_id,candidate_id,label:'Sample',request_id:randomUUID(),
    parameters:{parts_spec:['P','Q'].map((id,i)=>({id,shape:'box',size_mm:[20,14,9],origin_mm:[i*30,0,0]}))}})
  const peer={},refs=[]
  let online=true,open,connect,disposeCount=0
  const policy={mode:'session',userId:randomUUID(),deviceId:randomUUID(),sessionId:randomUUID(),projectId:project_id,
    bindingId:randomBytes(16).toString('hex'),epoch:1,current:()=>online,allowEdits:true,
    destination:randomUUID(),cost:'Fixture only',authenticate:p=>p===peer,...settings}
  const attach=async (p=policy)=>attachHost({env,policy:p,
    transport:transport??{kind:'callback',connected:{submit(ref){refs.push(ref);return {state:'ACCEPTED'}}}},
    register:async o=>{connect=o.connect;return ()=>{disposeCount++}}})
  let host=await attach()
  const start=async()=>{open=(await host.open()).workspace_url}
  t.after(async()=>{await host.close();await core.close();await rm(dir,{recursive:true,force:true,maxRetries:4})})
  await start()
  const post=async(path,body={})=>(await fetch(new URL(path,open),{method:'POST',
    headers:{origin:new URL(open).origin},body:JSON.stringify({project_id,...body})})).json()
  const state=()=>post('state')
  const control=async(action,request_id,token)=>
    post('binding',{token:token??(await state()).binding.token,action,request_id})
  const {draft_digest,binding}=await state()
  assert.equal(binding.status,'UNBOUND')
  assert.equal((await control('bind')).ok,true)
  assert.equal((await control('unbind',undefined,binding.token)).ok,false)
  assert.throws(()=>connect({}),/ACCESS_DENIED/)
  const api=connect(peer)
  const msg=(selection={})=>({message:randomUUID(),request_id:randomUUID(),selection_context:{
    revision:0,revision_sha256:'',draft_digest,draft_seq:0,candidate_id,scope:'part',part_id:'P',...selection}})
  const send=async payload=>{
    const ret=await post('chat',payload)
    assert.ok(ret.ok,JSON.stringify(ret))
    return ret
  }
  const resolve=async(i=0)=>{
    for(let j=0;j<250&&!refs[i];j++)await wait(15)
    return api.call('resolve_workspace_request',{ref:refs[i]})
  }
  const owner=randomUUID()
  const claim=(request_id,status='RECEIVED',extra={})=>api.call('workspace_receipt',{project_id,request_id,owner,status,...extra})
  const write=(request_id,extra={})=>api.call('update_parameter',JSON.parse(JSON.stringify({project_id,candidate_id,request_id,request_owner:owner,
    expected_draft_seq:0,expected_draft_digest:draft_digest,expected_revision:0,expected_revision_sha256:'',claim_generation:1,
    local_op:{op:'set_appearance',target:{part_id:'P'},color_hex:'#332255'},...extra})))
  return {project_id,owner,api,core,post,state,refs,control,msg,send,claim,write,resolve,
    click:host.click,offline(){online=false},async restart(p={}){
      await host.close();assert.ok(disposeCount);host=await attach({...policy,...p});await start()
    }}
}

test('private connection scopes calls to one ref and separates selection from intent',async t=>{
  const f=await fixture(t)
  assert.deepEqual(f.api.list().map(x=>x.name).sort(),['assign_material','resolve_workspace_request','update_parameter','workspace_receipt'])
  await assert.rejects(f.api.call('get_product_state',{project_id:f.project_id}),/ACCESS_DENIED/)
  for(const selection of [{},{part_id:undefined,part_ids:['P','Q'],scope:'parts'}]){
    const payload=f.msg({...selection,intent:'consultation'}),id=payload.request_id,i=f.refs.length
    await Promise.all([f.send(payload),f.send(payload)])
    await assert.rejects(f.claim(id),/ACCESS_DENIED/)
    assert.equal((await f.resolve(i)).purpose,'CONSULTATION')
    assert.equal(f.refs.length,i+1)
    await assert.rejects(f.core.call('workspace_receipt',{project_id:f.project_id,request_id:id,status:'RECEIVED',owner:randomUUID()}),/ACCESS_DENIED/)
    assert.equal((await f.core.call('get_product_state',{project_id:f.project_id,detail_level:'inbox'})).items.length,0)
    await f.claim(id)
    await assert.rejects(f.write(id),/ACCESS_DENIED|CONSULTATION/)
    await assert.rejects(f.claim(id,'PROCESSING'),/CLAIM_REQUIRED/)
    await f.claim(id,'PROCESSING',{claim_generation:1,progress_text:'Inspecting'})
    const reply={answer_text:'Review',clarification_options:['Detail','Summary'],claim_generation:1}
    await f.claim(id,'ANSWERED',reply)
    await assert.rejects(f.claim(id,'ANSWERED',{...reply,clarification_options:['Changed']}),/CONFLICT/)
    const snapshot=await f.state()
    assert.equal(snapshot.draft_seq,0)
    assert.deepEqual(snapshot.state.workspace_messages.at(-1).clarification_options,reply.clarification_options)
  }
})

test('pause and unbind fence an existing claim, missing stamps denied, replay once, reconcile after restart',async t=>{
  const f=await fixture(t)
  const {request_id:id}=await f.send(f.msg())
  await f.resolve();await f.claim(id)
  assert.ok((await f.control('pause')).ok)
  await assert.rejects(f.write(id),/ACCESS_DENIED/)
  assert.ok((await f.control('resume')).ok)
  await assert.rejects(f.write(id,{expected_revision_sha256:undefined}),/ACCESS_DENIED/)
  await assert.rejects(f.write(id,{expected_revision:4}),/ACCESS_DENIED|CONFLICT/)
  assert.ok((await f.write(id)).ok)
  assert.ok((await f.write(id)).replayed)
  await f.restart()
  await assert.rejects(f.write(id),/ACCESS_DENIED/)
  assert.ok((await f.control('reconcile',id)).ok)
  const s=await f.state()
  assert.equal(s.draft_seq,1)
  assert.equal(s.state.workspace_messages[0].outcome,'DRAFT_WRITTEN')
  assert.equal(f.refs.length,1)
  assert.ok((await f.control('unbind')).ok)
  assert.equal((await f.control('bind')).ok,false)
  await f.restart({epoch:2})
  assert.ok((await f.control('bind')).ok)
})

test('one authorized schedule only visits new work, cancellation blocks later claims',async t=>{
  const f=await fixture(t,{mode:'schedule',cwd:tmpdir(),intervalMs:1000})
  const {request_id:id}=await f.send(f.msg())
  await f.resolve()
  assert.ok((await f.control('cancel',id)).ok)
  await assert.rejects(f.claim(id),/ACCESS_DENIED/)
  await wait(1100)
  assert.equal(f.refs.length,1)
})

test('embedded dispatch rejects synthetic flags and never uses the background path',async t=>{
  const f=await fixture(t,{mode:'embedded',verifyClick:()=>false})
  const {request_id}=await f.send(f.msg())
  await assert.rejects(f.click(request_id,{isTrusted:true,type:'click'}),/ACCESS_DENIED/)
  assert.equal(f.refs.length,0)
  assert.ok((await f.control('unbind')).ok)
  assert.equal((await f.state()).state.workspace_messages[0].delivery,'REVOKED')
})

test('SDK transport requires a live peer and fences a revoked session',async t=>{
  const sent=[]
  const f=await fixture(t,{}, {kind:'session',binding:{route:'pi'},connected:{sendUserMessage:text=>sent.push(text)}})
  const message=f.msg()
  await f.send(message)
  for(let i=0;i<100&&!sent.length;i++)await wait(15)
  assert.equal(sent.length,1)
  assert.ok(!sent[0].includes(message.message))
  f.refs.push(sent[0].match(/[a-f0-9]{32}/)[0])
  await f.resolve()
  f.offline()
  await assert.rejects(f.claim(message.request_id),/ACCESS_DENIED/)
})

test('HTTP credentials stay inside transport and a successful ACK alone never claims work',async t=>{
  const messages=[]
  const f=await fixture(t,{mode:'task'},{kind:'http',binding:{
    route:'workbuddy-assistant',authorized:true,paired:true,remoteOptIn:true,pcProbe:true,
    scopes:['user.localassistant.invokable']},options:{
    getCredential:async()=>randomUUID(),fetchImpl:async(url,opts)=>{
      messages.push(JSON.parse(opts.body).content)
      return Response.json({code:0,data:{message_id:randomUUID()}})
    }}})
  const msg=f.msg()
  await f.send(msg)
  for(let n=0;n<100&&!messages.length;n++)await wait(15)
  assert.equal(messages.length,1)
  assert.ok(!messages[0].includes(msg.message))
  f.refs.push(messages[0].match(/[a-f0-9]{32}/)[0])
  assert.equal((await f.resolve()).message,msg.message)
  const row=(await f.state()).state.workspace_messages[0]
  assert.equal(row.status,'SAVED')
  assert.equal(row.delivery,'ACCEPTED')
})

test('wake bridge binds the verified session before one CLI send',async t=>{
  const calls=[]
  const f=await fixture(t,{mode:'task',sessionId:'sess_test'},{kind:'wake',binding:{
    binary:process.execPath,cwd:tmpdir(),env:{},wakerId:'isolated'},options:{
    cursorFrom:()=>1,verify:({target})=>target.sessionId==='sess_test',
    execute:async(_,argv)=>{calls.push(argv);return {stdout:'{}'}}
  }})
  await f.send(f.msg())
  for(let n=0;n<100&&calls.length<3;n++)await wait(15)
  assert.equal(calls.length,3)
  f.refs.push(calls[2].join(' ').match(/[a-f0-9]{32}/)[0])
  assert.equal((await f.resolve()).project_id,f.project_id)
})

test('unregistered ACP process negotiates v1 then prompts only its dedicated session',async t=>{
  const {EventEmitter}=await import('node:events')
  const {PassThrough}=await import('node:stream')
  const connected=new EventEmitter(),calls=[]
  connected.stdout=new PassThrough()
  connected.stdin=new PassThrough()
  connected.stdin.on('data',data=>{
    const m=JSON.parse(data)
    calls.push(m)
    const result=m.method==='initialize'?{protocolVersion:1}:m.method==='session/new'?{sessionId:'private'}:{stopReason:'end_turn'}
    connected.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\n')
  })
  const f=await fixture(t,{mode:'task'},{kind:'acp',connected,
    options:{restricted:true,cwd:tmpdir(),mcp:{command:process.execPath,args:['fixture']}}})
  await f.send(f.msg())
  for(let i=0;i<100&&calls.length<3;i++)await wait(15)
  assert.deepEqual(calls.map(c=>c.method),['initialize','session/new','session/prompt'])
  assert.equal(calls[2].params.sessionId,'private')
  f.refs.push(calls[2].params.prompt[0].text.match(/[a-f0-9]{32}/)[0])
  assert.equal((await f.resolve()).project_id,f.project_id)
})

async function delivery(f,q,expected){
  for(let i=0;i<200;i++){
    const row=(await f.state()).state.workspace_messages.find(r=>r.request_id===q.request_id)
    if(row?.delivery===expected)return row
    await wait(15)
  }
  assert.fail('Missing delivery '+expected)
}

test('resume drains only unsent work across an in-flight barrier, expired ACK needs review',async t=>{
  const first=Promise.withResolvers(),gate=Promise.withResolvers(),refs=[]
  const f=await fixture(t,{}, {kind:'callback',connected:{async submit(ref){
    refs.push(ref);first.resolve();await gate.promise;return {state:'ACCEPTED'}
  }}})
  const [a,b,c]=Array.from({length:3},()=>f.msg({intent:'consultation'}))
  try{
    await f.send(a)
    await first.promise
    await f.send(b)
    await f.control('pause')
  }finally{gate.resolve()}
  await delivery(f,a,'ACCEPTED')
  await f.control('resume')
  await f.send(b)
  await f.send(c)
  await delivery(f,c,'ACCEPTED')
  await delivery(f,b,'ACCEPTED')
  assert.equal(new Set(refs).size,3)
  assert.equal(refs.length,3)
  const now=Date.now
  try{
    Date.now=()=>now()+310000
    await f.control('reconcile',b.request_id)
    const expired=await delivery(f,b,'ACCEPTED')
    assert.equal(expired.status,'SAVED')
    assert.equal(expired.delivery_reason,'REFERENCE_EXPIRED')
    assert.equal(expired.next_action,'RECONCILE')
  }finally{Date.now=now}
})

test('busy session recovers once, blank consultations never count as an answer',async t=>{
  let busy=true,calls=0,idle,ref
  const f=await fixture(t,{allowEdits:false},{kind:'session',binding:{route:'codex',managed:true,threadId:randomUUID()},
    busy:token=>{ref=token.ref;return busy},subscribeIdle:({onIdle})=>{idle=onIdle;return ()=>{idle=null}},connected:{async request(){calls++;return {turn:{id:randomUUID()}}}}})
  const q=f.msg({intent:'consultation'})
  await f.send(q)
  const pending=await delivery(f,q,'BLOCKED')
  assert.equal(pending.delivery_reason,'WAIT_IDLE')
  assert.equal(pending.next_action,'WAIT_FOR_IDLE')
  assert.match(ref,/^[a-f0-9]{32}$/)
  assert.equal(calls,0)
  busy=false
  await f.control('pause')
  await f.control('resume')
  assert.equal(calls,0)
  await idle(ref)
  await idle(ref)
  await delivery(f,q,'ACCEPTED')
  await f.send(q)
  assert.equal(calls,1)
  const g=await fixture(t,{allowEdits:false})
  const a=g.msg({intent:'consultation'})
  await g.send(a)
  await g.resolve()
  const {item:{claim_generation}}=await g.claim(a.request_id)
  for(const status of ['ANSWERED','DONE']){
    await assert.rejects(g.claim(a.request_id,status,{claim_generation}),/INVALID_ANSWER/)
    await assert.rejects(g.claim(a.request_id,status,{claim_generation,answer_text:' '}),/INVALID_ANSWER/)
  }
  assert.equal((await g.claim(a.request_id,'ANSWERED',{claim_generation,answer_text:'Ready'})).item.status,'DONE')
})

test('discovery before failed ACP pairing exposes names only and always unregisters',async()=>{
  const {EventEmitter}=await import('node:events')
  const {PassThrough}=await import('node:stream')
  const connected=new EventEmitter(),order=[]
  connected.stdout=new PassThrough()
  connected.stdin=new PassThrough()
  connected.stdin.on('data',data=>{
    const {method,id}=JSON.parse(data)
    order.push(method)
    connected.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...(method==='initialize'?
      {result:{protocolVersion:1}}:{error:{code:-32603,message:'pairing failure'}})})+'\n')
  })
  await assert.rejects(attachHost({policy:{mode:'session',allowProposals:true,current:()=>true},
    register:()=>{order.push('unexpected')},transport:{kind:'acp',connected,options:{restricted:true,cwd:tmpdir(),
      mcp:{command:process.execPath,args:['fixture']},prepare:info=>{
        assert.deepEqual(Object.keys(info),['names'])
        assert.ok(info.names.includes('cmf_context')&&!info.names.includes('update_parameter'))
        order.push('prepare')
        return ()=>order.push('dispose')
      }}}}))
  assert.deepEqual(order,['prepare','initialize','session/new','dispose'])
})

test('private CMF proposals require the selected evidence, exact claim, unique options and unchanged basis',async t=>{
  const f=await fixture(t,{allowEdits:false,allowProposals:true})
  const {project_id,owner,api}=f
  const ingest=changes=>f.core.call('ingest_multimodal_intent',{project_id,request_id:randomUUID(),...changes})
  await ingest({images:[{path:absolute('src/workspace/assets/imagine2product.png')}]})
  const {reference_images,draft_digest}=await f.state()
  const image_sha256=reference_images[0].sha256
  const q=f.msg({intent:'cmf',image_sha256})
  await f.send(q)
  await f.resolve()
  const {request_id}=q
  const {item:{claim_generation}}=await f.claim(request_id)
  const a={project_id,request_id,owner,claim_generation}
  await assert.rejects(api.call('cmf_context',{...a,claim_generation:claim_generation+1}),/CLAIM_REQUIRED/)
  const read=await api.call('cmf_context',a)
  assert.deepEqual(read.image_sha256,[image_sha256])
  assert.ok(!JSON.stringify(read).includes('stored_name'))
  const option={part_ids:['P'],source:'image_estimate',image_sha256,subject:'icon',region:'background',
    method:'fixture',assumptions:'no physical inference',reason:'test',preserve:'dimensions',verify:'sample',cmf:{color_hex:'#FFFFFF'}}
  const proposal_id=randomUUID()
  const send=options=>api.call('propose_cmf',{...a,basis_ref:read.basis_ref,proposal_id,answer_text:'Estimated',options})
  await assert.rejects(send([{...option,image_sha256:'0'.repeat(64)}]),/INVALID_COLOR_SOURCE/)
  await assert.rejects(send([{...option,material_id:randomUUID()}]),/UNKNOWN_MATERIAL/)
  await assert.rejects(send([option,option]),/DUPLICATE_CMF_OPTION/)
  await assert.rejects(f.write(request_id),/ACCESS_DENIED/)
  await ingest({natural_language:'New contextual evidence'})
  await assert.rejects(send([option]),/STALE_CMF_OPTIONS/)
  const current=await api.call('cmf_context',a)
  assert.notEqual(current.basis_ref,read.basis_ref)
  read.basis_ref=current.basis_ref
  assert.equal((await send([option])).count,1)
  assert.equal((await send([option])).replayed,true)
  await assert.rejects(send([{...option,reason:'changed'}]),/REQUEST_ID_CONFLICT/)
  await f.restart()
  const state=await f.state()
  assert.equal(state.draft_digest,draft_digest)
  assert.equal(state.state.cmf_options.proposal_id,proposal_id)
  assert.equal(state.state.workspace_messages[0].outcome,'PROPOSAL_SAVED')
})

for(const scenario of ['early','duplicate','uncertain','revoked','offline','restart','manual']){
  test('unregistered callback with trusted busy gate: '+scenario,async t=>{
    let busy=true,ref,idle,calls=0,unsubscribed=0,edge
    const transport={kind:'callback',
      busy(token){
        ref=token.ref
        if(busy&&scenario==='early'){
          busy=false
          edge=idle(ref)
          return true
        }
        return busy
      },
      connected:{submit(key){
        calls++
        assert.equal(key,ref)
        if(scenario==='uncertain')throw Error('lost acknowledgement')
        return {status:'ACCEPTED'}
      }}}
    if(scenario!=='manual')transport.subscribeIdle=({onIdle})=>{
      idle=onIdle
      return ()=>{unsubscribed++}
    }
    const f=await fixture(t,{allowEdits:false},transport)
    const q=f.msg({intent:'consultation'})
    await f.send(q)
    if(scenario==='early'){
      await delivery(f,q,'ACCEPTED')
      await edge
      assert.equal(calls,1)
      return
    }
    const pending=await delivery(f,q,'BLOCKED')
    assert.equal(pending.delivery_reason,'WAIT_IDLE')
    assert.equal(calls,0)
    if(scenario==='manual'){
      assert.equal(pending.next_action,'RECONCILE')
      return
    }
    assert.equal(pending.next_action,'WAIT_FOR_IDLE')
    busy=false
    if(scenario==='offline'){
      f.offline()
      await idle(ref)
      assert.equal((await delivery(f,q,'BLOCKED')).next_action,'REAUTHORIZE')
      assert.equal(calls,0)
      return
    }
    if(scenario==='revoked'){
      await f.control('unbind')
      await assert.rejects(idle(ref),/ACCESS_DENIED/)
      assert.equal(calls,0)
      return
    }
    if(scenario==='restart'){
      const stale=idle
      delete transport.subscribeIdle
      await f.restart()
      assert.equal(unsubscribed,1)
      await stale(ref)
      assert.equal((await delivery(f,q,'BLOCKED')).next_action,'RECONCILE')
      assert.equal(calls,0)
      return
    }
    await Promise.all([idle(ref),idle(ref)])
    const row=await delivery(f,q,scenario==='uncertain'?'UNKNOWN':'ACCEPTED')
    if(scenario==='uncertain')assert.equal(row.next_action,'RECONCILE')
    await idle(ref)
    await f.send(q)
    assert.equal(calls,1)
  })
}
