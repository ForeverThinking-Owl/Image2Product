import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {acpProfiles,connectAcpV1,launchAcpV1} from '../adapters/acp.mjs'

const ref='8d'.repeat(16)
function fixture(t,{v=1,timeoutMs=2000}={}){
  const proc=new EventEmitter(),sent=[],updates=[]
  proc.stdout=new PassThrough()
  proc.stdin=new PassThrough()
  const host=m=>proc.stdout.write(JSON.stringify({jsonrpc:'2.0',...m})+'\n')
  proc.stdin.on('data',chunk=>{
    const m=JSON.parse(chunk)
    sent.push(m)
    if(m.method==='initialize')host({id:m.id,result:{protocolVersion:v,agentCapabilities:{}}})
    if(m.method==='session/new')host({id:m.id,result:{sessionId:'bound'}})
  })
  const client=connectAcpV1(proc,{cwd:process.cwd(),mcp:{command:process.execPath,args:['fixture']},timeoutMs,onProgress:event=>updates.push(event)})
  t.after(()=>client.dispose())
  const finish=stopReason=>host({id:sent.findLast(m=>m.method==='session/prompt').id,result:{stopReason}})
  return {client,proc,sent,updates,host,finish}
}
test('trusted launch profiles and opt-in transport only',()=>{
  assert.equal(Object.keys(acpProfiles).length>=12,true)
  assert.throws(()=>launchAcpV1({profile:'qoder',executable:'relative.sh',cwd:process.cwd()}),{code:'BAD_LAUNCH'})
  assert.throws(()=>launchAcpV1({profile:'dsh',executable:process.execPath,cwd:process.cwd()}),{code:'BAD_LAUNCH'})
  assert.throws(()=>launchAcpV1({profile:'other',executable:process.execPath,cwd:process.cwd()}),{code:'BAD_LAUNCH'})
})
test('ACP v1 initializes an isolated session, filters updates, emits one bounded ref, queues no replay',async t=>{
  const {client,sent,proc,updates,host,finish}=fixture(t)
  await assert.rejects(client.submit(ref),{code:'NEW'})
  assert.deepEqual(await client.open(),{sessionId:'bound',protocolVersion:1})
  assert.deepEqual(sent.map(m=>m.method),['initialize','session/new'])
  assert.deepEqual(sent[0].params.clientCapabilities,{})
  assert.equal(sent[1].params.mcpServers.length,1)
  await assert.rejects(client.submit(ref+'\nmessage'),{code:'BAD_REF'})
  const promise=client.submit(ref)
  await assert.rejects(client.submit('3'.repeat(32)),{code:'BUSY'})
  assert.equal(sent[2].params.sessionId,'bound')
  assert.equal(sent[2].params.prompt[0].text.endsWith(ref),true)
  host({method:'session/update',params:{sessionId:'other'}})
  const notice=Buffer.from(JSON.stringify({jsonrpc:'2.0',method:'session/update',params:{sessionId:'bound',update:{kind:'中文'}}})+'\n')
  for(const b of notice)proc.stdout.write(Buffer.from([b]))
  assert.deepEqual(updates,['SESSION_UPDATE'])
  finish('end_turn')
  assert.deepEqual(await promise,{status:'ACCEPTED',stopReason:'end_turn',permissionDenied:false,cancelRequested:false,reconcile:true})
  await assert.rejects(client.submit(ref),{code:'DUPLICATE'})
  assert.equal(sent.length,3)
})
test('permission request never grants access, including unknown methods and unbound sessions',async t=>{
  const {client,sent,host,finish}=fixture(t);await client.open()
  const pending=client.submit(ref)
  const params={sessionId:'bound',options:[{kind:'allow_once',optionId:'yes'},{kind:'reject_once',optionId:'no'}]}
  host({method:'session/request_permission',id:21,params})
  assert.deepEqual(sent.at(-1).result.outcome,{outcome:'selected',optionId:'no'})
  host({method:'session/request_permission',id:22,params:{...params,sessionId:'wrong'}})
  assert.equal(sent.at(-1).result.outcome.outcome,'cancelled')
  host({method:'fs/read_text_file',id:23,params})
  assert.equal(sent.at(-1).error.code,-32601)
  finish('refusal')
  assert.equal((await pending).permissionDenied,true)
})
test('cancel sends one notification only during an in-flight prompt and waits for settlement',async t=>{
  const {client,sent,host,finish}=fixture(t);await client.open()
  assert.equal(client.cancel(),false)
  const pending=client.submit(ref)
  assert.equal(client.cancel(),true)
  assert.equal(client.cancel(),false)
  assert.deepEqual(sent.at(-1),{jsonrpc:'2.0',method:'session/cancel',params:{sessionId:'bound'}})
  host({method:'session/request_permission',id:73,params:{sessionId:'bound',options:[{kind:'allow_once',optionId:'yes'}]}})
  assert.equal(sent.at(-1).result.outcome.outcome,'cancelled')
  finish('cancelled')
  assert.equal((await pending).cancelRequested,true)
  assert.equal(client.cancel(),false)
})
test('v2 fails before session creation',async t=>{
  const {client,sent}=fixture(t,{v:2})
  await assert.rejects(client.open(),{code:'NOT_V1'})
  assert.equal(sent.length,1)
})
for(const [mode,code] of [['timeout','ACP_TIMEOUT'],['exit','ACP_EXIT'],['error','ACP_RPC_ERROR'],['bad-json','BAD_FRAME'],['unknown-stop','UNKNOWN_STOP']]){
  test(mode+' after dispatch means unknown, with no retry and no second session',async t=>{
    const {client,proc,sent,host,finish}=fixture(t,{timeoutMs:mode==='timeout'?30:1000});await client.open()
    const pending=client.submit(ref)
    if(mode==='exit')proc.emit('exit',1)
    if(mode==='error')host({id:sent.at(-1).id,error:{code:-32603,message:'may still be queued'}})
    if(mode==='bad-json')proc.stdout.write('bad frame\n')
    if(mode==='unknown-stop')finish('new-value')
    await assert.rejects(pending,{code,status:'UNKNOWN'})
    await assert.rejects(client.submit(ref),{code:'CLOSED'})
    assert.equal(sent.length,3)
  })
}
test('real stdio to isolated Node fixture, no model or host credentials',async t=>{
  const {spawn}=await import('node:child_process')
  const {fileURLToPath}=await import('node:url')
  const proc=spawn(process.execPath,[fileURLToPath(new URL('./fixtures/acp-agent.mjs',import.meta.url))],
    {shell:false,env:{},stdio:['pipe','pipe','ignore']})
  const updates=[]
  const client=connectAcpV1(proc,{cwd:process.cwd(),mcp:{command:process.execPath,args:['unused']},timeoutMs:5000,onProgress:v=>updates.push(v)})
  t.after(()=>client.dispose())
  assert.equal((await client.open()).sessionId,'fixture-bound')
  assert.equal((await client.submit(ref)).stopReason,'end_turn')
  assert.deepEqual(updates,['SESSION_UPDATE'])
})
