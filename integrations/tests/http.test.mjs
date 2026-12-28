import test from 'node:test'
import assert from 'node:assert/strict'
import {createHttpSender} from '../adapters/http.mjs'
const ref='01'.repeat(16),secret='test-token-DUMMY'
const b={bindingId:'dev',epoch:2,paired:true,authorized:true,port:9754,loopbackProbe:true,
  remoteOptIn:true,pcProbe:true,scopes:['user.localassistant.invokable'],route:'workbuddy-assistant',
  agent:'cli',agentId:'dedicated',isolatedHook:true,cwd:process.cwd(),cwdVerified:true,sessionId:'session-a',apiOwned:true,
  apiVersion:2,promptSchema:'text',userPrompt:'DISALLOWED',token:'UNTRUSTED'}
const opts={getCredential:async()=>secret,revalidate:async(d,r)=>d.epoch===2&&r===ref}
const rows=[
  ['workbuddy-assistant','https://www.workbuddy.cn/openapi/v2/localassistant/message',{code:0,data:{message_id:'wb-ok'}},'wb-ok'],
  ['openclaw-hook','/hooks/agent',{ok:true,runId:'oc-ok'},'oc-ok'],
  ['codebuddy-jobs','/api/v1/jobs',{data:{id:'cb-ok'}},'cb-ok'],
  ['hermes-api','/v1/runs',{run_id:'hm-ok',session_id:'session-a'},'hm-ok'],
  ['opencode','/api/session/session-a/prompt',{id:'op-ok',sessionID:'session-a'},'op-ok']
]
for(const [route,path,receipt,id] of rows) {
  test('HTTP single authenticated delivery '+route,async()=>{
    const captured=[]
    const send=createHttpSender({...b,route},{...opts,fetchImpl:async(url,o)=>{
      captured.push([url,o])
      return Response.json(receipt)
    }})
    const [one,two]=await Promise.all([send(ref),send(ref)])
    assert.deepEqual(one,{state:'ACCEPTED',hostRef:id})
    assert.equal(two.reason,'ALREADY_ATTEMPTED')
    assert.equal(captured.length,1)
    const [url,opt]=captured[0], body=JSON.parse(opt.body)
    assert.equal(url,path.startsWith('/')?'http://127.0.0.1:9754'+path:path)
    assert.equal(opt.method,'POST')
    assert.equal(opt.redirect,'error')
    assert.equal(opt.credentials,'omit')
    assert.equal(opt.headers.Authorization,route==='opencode'?'Basic '+Buffer.from('opencode:'+secret).toString('base64'):'Bearer '+secret)
    assert.match(opt.body,/resolve_workspace_request/)
    assert(opt.body.includes(ref))
    assert.doesNotMatch(opt.body,/DISALLOWED|UNTRUSTED|DUMMY/)
    if(route==='workbuddy-assistant')assert.equal(body.msg_type,'text')
    if(route==='hermes-api'||route==='openclaw-hook')assert.equal(opt.headers['Idempotency-Key'],ref)
    if(route==='openclaw-hook')assert.equal(body.deliver,false)
    if(route==='codebuddy-jobs'){
      assert.equal(opt.headers['X-CodeBuddy-Request'],'1')
      assert.equal(body.permissionMode,'default')
      assert.equal(body.bash,false)
      assert.equal(body.agent,'cli')
    }
  })
}
test('Reject unsafe or unverified destinations before use',()=>{
  for(const bad of [{paired:false},{authorized:false},{epoch:0},{url:'http://arbitrary.invalid/'},
    {pcProbe:false},{scopes:[]},{remoteOptIn:false},{route:'hermes-api',apiOwned:false},
    {route:'opencode',sessionId:'../bad'},{route:'opencode',promptSchema:null},
    {route:'codebuddy-jobs',cwd:'../bad'},{route:'openclaw-hook',isolatedHook:false},
    {route:'openclaw-hook',port:'80/'},{route:'unsupported'}]) {
    assert.throws(()=>createHttpSender({...b,...bad},{...opts,fetchImpl:async()=>null}))
  }
})
test('No submission on expired binding, bad ref, or failed credential',async()=>{
  let calls=0
  for(const changes of [{revalidate:async()=>false},{getCredential:async()=>null},
    {getCredential:async()=>{throw Error(secret)}}]) {
    const send=createHttpSender(b,{...opts,...changes,fetchImpl:async()=>{calls++}})
    assert.equal((await send('danger')).reason,'BAD_REF')
    assert.equal((await send(ref)).state,'BLOCKED')
  }
  assert.equal(calls,0)
})
test('Transport ambiguity never replays or exposes response details',async()=>{
  for(const make of [()=>Response.json({code:4,data:{message_id:'bad'}}),
    ()=>new Response('not-json'),()=>Response.redirect('https://example.invalid/'),
    ()=>Response.json({code:0,data:{message_id:'x'.repeat(70000)}}),
    ()=>Response.json({},{status:500}),()=>Response.json({},{status:429}),
    ()=>{throw Error(secret)},()=>new Promise(()=>{})]){
    let count=0
    const send=createHttpSender(b,{...opts,fetchImpl:async()=>{count++;return make()},timeoutMs:25})
    const r=await send(ref)
    assert.equal(r.state,'UNKNOWN')
    assert(!JSON.stringify(r).includes(secret))
    assert.equal((await send(ref)).reason,'ALREADY_ATTEMPTED')
    assert.equal(count,1)
  }
})
test('Timeout during preflight cannot post after late resolution',async()=>{
  let calls=0,finish
  const send=createHttpSender(b,{...opts,timeoutMs:15,revalidate:()=>new Promise(resolve=>{finish=resolve}),
    fetchImpl:async()=>{calls++}})
  assert.equal((await send(ref)).reason,'NOT_SENT')
  finish(true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls,0)
})
test('Explicit permission refusal carries no secret',async()=>{
  const send=createHttpSender(b,{...opts,fetchImpl:async()=>new Response(secret,{status:403})})
  assert.deepEqual(await send(ref),{state:'BLOCKED',reason:'AUTH_DENIED'})
})
