import test from 'node:test'
import assert from 'node:assert/strict'
import {createSessionSender,createQoderInput,sessionRoutes} from '../adapters/sessions.mjs'

const ref='abcd'.repeat(8),nextRef='1234'.repeat(8)
const capture=(route,extra={},callbacks={},methods={})=>{
  const entries=[]
  const b={bindingId:'example',epoch:3,route,embedded:true,local:true,enabledHere:true,channelApproved:true,
    sessionId:'sess',sessionKey:'agent:lab:worker',threadId:'thread',agentId:'lab',leaf:'leaf',managed:true,
    scopes:['operator.write'],paired:true,boundExclusive:true,verifiedSubmitSchema:true,projectReachable:true,
    verifiedEnvelope:true,secret:'NEVER_FORWARD',...extra}
  const c={
    getHostCapabilities:()=>({message:{}}),
    sendMessage:async (...args)=>{entries.push(args);return {}},
    sendUserMessage:(...args)=>{entries.push(args)},
    notification:async (...args)=>{entries.push(args)},
    request:async (...args)=>{entries.push(args);return {runId:'run',status:'ok',turn:{id:'turn'}}},
    ...methods
  }
  const opts={current:()=>true,authorize:async t=>({...t,reserved:true,busy:false}),...callbacks}
  return {send:createSessionSender(b,c,opts),entries}
}
const click=()=>({event:{type:'click',isTrusted:true}}) // Synthetic host event for tests only.
const busy={authorize:t=>({...t,reserved:true,busy:true})}
for (const [route,field,payload] of [
  ['qoder-app','qoder/message',{target:'active',send:true}],
  ['doubao-app','doubao/message',{target:'active',send:true}],
  ['codebuddy-web','codebuddy.ai/sendMessageMode','send']
]){
  test(route+' requires explicit action, fresh binding and message capability',async()=>{
    const {send,entries}=capture(route)
    assert.equal((await send(ref)).state,'BLOCKED')
    assert.equal((await send(ref,{event:{type:'click',isTrusted:false}})).state,'BLOCKED')
    const action=click()
    assert.equal((await send(ref,action)).state,'ACCEPTED')
    assert.equal((await send(nextRef,action)).state,'BLOCKED')
    assert.equal(entries.length,1)
    const [[m]]=entries
    assert.deepEqual(m._meta,{[field]:payload})
    assert.equal(m.role,'user')
    assert(m.content[0].text.endsWith(ref+'. Only handle this bound request.'))
    assert(!JSON.stringify(m).includes('NEVER_FORWARD'))
    assert.equal((await capture(route,{}, {},{getHostCapabilities:()=>({})}).send(ref,click())).state,'BLOCKED')
    const disabled=route==='doubao-app'?{verifiedEnvelope:false}:{local:false}
    assert.equal((await capture(route,disabled).send(ref,click())).state,'BLOCKED')
  })
}
test('Pi sends only the bound reference to an idle session',async()=>{
  const {send,entries}=capture('pi')
  assert.equal((await send(ref)).state,'SUBMITTED')
  assert.equal(entries[0].length,1)
  assert.ok(entries[0][0].includes(ref))
})
for(const route of ['claude-channel','codebuddy-channel']){
  test(route+' no ACK or automatic tool permission',async()=>{
    const {send,entries}=capture(route)
    assert.equal((await send(ref)).state,'SUBMITTED')
    assert.equal(entries[0][0].method,'notifications/claude/channel')
    assert.equal((await capture(route,{channelApproved:false}).send(ref)).state,'BLOCKED')
  })
}
test('OpenClaw protects physical session, branch and idempotency',async()=>{
  const {send,entries}=capture('openclaw')
  assert.deepEqual(await send(ref),{state:'ACCEPTED',hostRef:'run'})
  const [[method,p]]=entries
  assert.equal(method,'chat.send')
  assert.equal(p.idempotencyKey,ref)
  assert.equal(p.queueMode,'followup')
  assert.equal(p.expectedSessionId,'sess')
  assert.equal(p.expectedLeafEntryId,'leaf')
  assert.equal((await capture('openclaw',{scopes:[]}).send(ref)).state,'BLOCKED')
  const stale=capture('openclaw',{}, {},{request:async()=>{throw {details:{reason:'active-leaf-changed'}}}})
  assert.equal((await stale.send(ref)).reason,'REBIND_REQUIRED')
})
test('Codex input is a new turn only in a managed idle thread',async()=>{
  const {send,entries}=capture('codex')
  assert.deepEqual(await send(ref),{state:'ACCEPTED',hostRef:'turn'})
  assert.equal(entries[0][0],'turn/start')
  assert.equal(entries[0][1].threadId,'thread')
  assert.equal((await capture('codex',{},busy).send(ref)).state,'BLOCKED')
  assert.equal((await capture('codex',{managed:false}).send(ref)).state,'BLOCKED')
})
test('Qoder SDK active consumer gets the expected shape and no silent buffering',async()=>{
  const queue=createQoderInput()
  const send=createSessionSender({bindingId:'sdk',epoch:1,route:'qoder-sdk',managed:true},queue,{current:()=>true,authorize:t=>({...t,reserved:true,busy:false})})
  assert.equal((await send(ref)).state,'BLOCKED')
  const first=queue.next()
  assert.equal((await send(ref)).state,'SUBMITTED')
  const {value}=await first
  assert.equal(value.priority,'later')
  assert.equal(value.message.role,'user')
  assert.equal(value.parent_tool_use_id,null)
  assert.equal(value.type,'user')
  await queue.return()
  assert.equal((await queue.next()).done,true)
  assert.equal((await send(nextRef)).state,'BLOCKED')
})
test('Hermes requires installed protocol verification, idle and exclusive binding',async()=>{
  const {send,entries}=capture('hermes')
  assert.equal((await send(ref)).state,'SUBMITTED')
  assert.equal(entries[0][0],'prompt.submit')
  assert.deepEqual(Object.keys(entries[0][1]).sort(),['session_id','submission_id','text'])
  assert.equal((await capture('hermes',{verifiedSubmitSchema:false}).send(ref)).state,'BLOCKED')
  assert.equal((await capture('hermes',{},busy).send(ref)).state,'BLOCKED')
})
test('refuses forged payloads, stale reservation and binding changes before I/O',async()=>{
  assert.equal(sessionRoutes.length,10)
  const stale=capture('pi',{}, {authorize:t=>({...t,epoch:1,reserved:true,busy:false})})
  assert.equal((await stale.send(42)).state,'BLOCKED')
  assert.equal((await stale.send('f'.repeat(32)+' ')).state,'BLOCKED')
  assert.equal((await stale.send(ref)).state,'BLOCKED')
  assert.equal(stale.entries.length,0)
  let calls=0
  const race=capture('pi',{}, {current:()=>++calls===1})
  assert.equal((await race.send(ref)).reason,'BINDING_CHANGED')
  assert.equal(race.entries.length,0)
})
test('timeout, duplicate and dispose do not replay',async()=>{
  let sends=0
  const {send}=capture('qoder-app',{}, {timeoutMs:15},{sendMessage:()=>{sends++;return new Promise(()=>{})}})
  const first=send(ref,click())
  assert.equal((await send(ref,click())).state,'BLOCKED')
  assert.equal((await first).state,'UNKNOWN')
  assert.equal((await send(ref,click())).state,'BLOCKED')
  send.dispose()
  assert.equal((await send(nextRef,click())).state,'BLOCKED')
  assert.equal(sends,1)
})
test('request errors are redacted and never authorize a retry',async()=>{
  const {send}=capture('codex',{}, {},{request:async()=>{throw Error('NEVER_FORWARD')}})
  assert.deepEqual(await send(ref),{state:'UNKNOWN',reason:'RECONCILE_REQUIRED'})
  assert.equal((await send(ref)).state,'BLOCKED')
})

for(const route of ['pi','openclaw','qoder-sdk']){
  test(route+' does not enqueue or consume the reference while busy',async()=>{
    let busy=true
    const {send,entries}=capture(route,{}, {authorize:t=>({...t,reserved:true,busy})},
      {ready:()=>true,offer:msg=>{entries.push(msg);return true}})
    assert.deepEqual(await send(ref),{state:'BLOCKED',reason:'WAIT_IDLE',sent:false})
    assert.equal(entries.length,0)
    busy=false
    assert.ok(['SUBMITTED','ACCEPTED'].includes((await send(ref)).state))
    assert.equal((await send(ref)).reason,'ALREADY_ATTEMPTED')
    assert.equal(entries.length,1)
  })
}
