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
  let active=true,entered
  const refs=[],known=new Set(),sessions=[full]
  const trigger={projectId:project_id,bindingId:randomBytes(16).toString('hex'),epoch:1,current:()=>active,
    ...(!paired&&{mode:'session',userId:'user',deviceId:'device',sessionId:'session',destination:'test',
      cost:'offline',allowEdits,authenticate:p=>known.has(p)}),
    async submit(ref){
      refs.push(ref)
      entered?.resolve()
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
    entered=Promise.withResolvers()
    assert.ok((await post('chat',body)).ok)
    if(ws.drainWorkspace)await ws.drainWorkspace()
    else await entered.promise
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
