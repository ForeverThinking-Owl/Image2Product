// No host name, marketplace, credential, or agent-specific assumptions in the coordinator.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID,randomBytes} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {createSession} from '../src/agent/session.mjs'

async function fixture(t,send,{timeoutMs=30000}={}){
  const dir=await mkdtemp(join(tmpdir(),'i2p-transport-'))
  const env={...process.env,I2P_HOME:dir,I2P_RUNS_ROOT:join(dir,'runs'),I2P_OFFLINE:'1'}
  const s=await createSession({env})
  const {project_id}=await s.call('start_product',{brief:'Fixture'})
  let active=true,ref,count=0
  const b={projectId:project_id,bindingId:randomBytes(16).toString('hex'),epoch:1,timeoutMs,
    current:()=>active,submit:(value,signal)=>{ref=value;count++;return send(value,ws,signal)}}
  const ws=await createSession({env,workspaceTrigger:b})
  t.after(async()=>{await ws.close();await s.close();await rm(dir,{recursive:true,force:true,maxRetries:4})})
  const {workspace_url}=await ws.call('open_living_workspace',{project_id})
  const post=async(path,data={})=>(await fetch(new URL(path,workspace_url),{method:'POST',headers:{
    origin:new URL(workspace_url).origin},body:JSON.stringify({project_id,...data})})).json()
  const payload={message:'Question',request_id:randomUUID(),selection_context:{
    revision:0,revision_sha256:'',scope:'product',intent:'consultation'}}
  const submit=()=>post('chat',payload)
  const expect=async status=>{
    for(let i=0;i<200;i++){
      const row=(await post('state')).state?.workspace_messages?.[0]
      if(row&&row.delivery===status)return row
      await wait(15)
    }
    throw Error('missing delivery '+status)
  }
  return {ws,env,b,payload,submit,expect,get ref(){return ref},get count(){return count},revoke:()=>{active=false}}
}
test('a new host receives one opaque reference after persistence and reports through existing receipts',async t=>{
  let done
  const f=await fixture(t,async(ref,ws)=>{
    assert.match(ref,/^[a-f0-9]{32}$/)
    const {message,request_id,project_id}=await ws.resolveWorkspaceRequest(ref)
    assert.equal(message,'Question')
    const owner=randomUUID()
    const send=(status,more={})=>ws.call('workspace_receipt',{project_id,request_id,owner,status,...more})
    const {claim_generation}=(await send('RECEIVED')).item
    await send('PROCESSING',{claim_generation})
    await assert.rejects(send('PROCESSING',{claim_generation,answer_text:'invalid'}),/INVALID_ANSWER/)
    done=await send('ANSWERED',{claim_generation,answer_text:'Scoped answer'})
    await assert.rejects(send('ANSWERED',{claim_generation,answer_text:'other'}),/REQUEST_ID_CONFLICT/)
    return {state:'ACCEPTED'}
  })
  const responses=await Promise.all([f.submit(),f.submit()])
  assert.ok(responses.every(r=>r.ok))
  const row=await f.expect('ACCEPTED')
  assert.equal(f.count,1)
  assert.equal(row.status,'DONE')
  assert.equal(row.answer_text,'Scoped answer')
  assert.equal(done.item.outcome,'CONSULTATION_ANSWERED')
  assert.ok(!JSON.stringify([responses,row]).includes(f.ref))
  await assert.rejects(f.ws.resolveWorkspaceRequest(f.ref),/UNAVAILABLE_REQUEST/)
})
test('an ACK alone leaves SAVED, wrong binding and revoked connections cannot resolve',async t=>{
  const f=await fixture(t,async()=>({state:'ACCEPTED'}))
  await f.submit()
  assert.equal((await f.expect('ACCEPTED')).status,'SAVED')
  const wrong=await createSession({env:f.env,workspaceTrigger:{...f.b,epoch:2}})
  try{await assert.rejects(wrong.resolveWorkspaceRequest(f.ref),/UNAVAILABLE_REQUEST/)}
  finally{await wrong.close()}
  f.revoke()
  await assert.rejects(f.ws.resolveWorkspaceRequest(f.ref),/UNAVAILABLE_REQUEST/)
  await f.submit()
  assert.equal(f.count,1)
})
test('a timeout does not retry or create a second turn',async t=>{
  const f=await fixture(t,()=>new Promise(()=>{}),{timeoutMs:50})
  await f.submit()
  assert.equal((await f.expect('UNKNOWN')).status,'SAVED')
  await f.submit()
  assert.equal(f.count,1)
})
test('an inactive connection keeps the manual inbox',async t=>{
  const f=await fixture(t,()=>{throw Error('unexpected')})
  f.revoke()
  assert.equal((await f.submit()).ok,true)
  assert.equal((await f.expect(undefined)).status,'SAVED')
  assert.equal(f.count,0)
})
