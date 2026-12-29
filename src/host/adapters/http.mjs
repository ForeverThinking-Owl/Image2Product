// Node 24. Construct only inside a trusted backend, never from a UI request.
// Caller owns durable attempt reservation, reconciliation and authorization.
import {isAbsolute} from 'node:path'

const scope = 'user.localassistant.invokable'
const blocked = reason => ({state:'BLOCKED',reason})
const unknown = reason => ({state:'UNKNOWN',reason})
const key = s => typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,191}$/.test(s)
const guard = ok => { if(!ok) throw Error('INVALID_HTTP_BINDING') }
const message = ref => 'Imagine2Product: use resolve_workspace_request for the bound request only. Ref '+ref

function makeRequest(b, ref) {
  const text=message(ref)
  const headers={Accept:'application/json','Content-Type':'application/json'}
  if(b.route==='workbuddy-assistant') {
    guard(b.remoteOptIn===true && b.pcProbe===true && b.scopes?.includes(scope))
    return {url:'https://www.workbuddy.cn/openapi/v2/localassistant/message',headers,
            body:{msg_type:'text',content:text},receipt:r=>r.code===0 && r.data?.message_id}
  }
  guard(Number.isSafeInteger(b.port) && b.port>0 && b.port<=65535 && b.loopbackProbe===true)
  const local='http://127.0.0.1:'+b.port
  switch(b.route) {
    case 'openclaw-hook':
      guard(key(b.agentId) && b.isolatedHook===true)
      headers['Idempotency-Key']=ref
      return {url:local+'/hooks/agent',headers,body:{message:text,agentId:b.agentId,deliver:false},
              receipt:r=>r.ok===true && r.runId}
    case 'codebuddy-jobs':
      guard(key(b.agent) && typeof b.cwd==='string' && isAbsolute(b.cwd) && !/[\0\r\n]/.test(b.cwd) && b.cwdVerified===true)
      headers['X-CodeBuddy-Request']='1'
      return {url:local+'/api/v1/jobs',headers,body:{prompt:text,cwd:b.cwd,agent:b.agent,permissionMode:'default',bash:false},
              receipt:r=>!r.error && (r.data?.id ?? r.data?.job?.id ?? r.data?.jobId)}
    case 'hermes-api':
      guard(key(b.sessionId) && b.apiOwned===true)
      headers['Idempotency-Key']=ref
      return {url:local+'/v1/runs',headers,body:{input:text,session_id:b.sessionId},
              receipt:r=>!r.error && (!r.session_id || r.session_id===b.sessionId) && r.run_id}
    case 'opencode': {
      // Require an explicitly matched schema from this installation. Never try multiple POSTs.
      guard(key(b.sessionId) && b.apiVersion===2 && ['text','parts'].includes(b.promptSchema))
      const body=b.promptSchema==='text'?{text}:{parts:[{type:'text',text}]}
      return {url:local+'/api/session/'+encodeURIComponent(b.sessionId)+'/prompt',headers,body,
              receipt:r=>!r.error && r.sessionID===b.sessionId && r.id}
    }
    default:throw Error('INVALID_HTTP_BINDING')
  }
}

async function jsonSmall(response) {
  guard(response.body && !response.redirected)
  guard(/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type')??''))
  const chunks=[]
  let bytes=0
  for await(const chunk of response.body) {
    bytes+=chunk.length
    guard(bytes<=65536)
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

// revalidate must verify the current server-side binding and the reserved attempt for this ref.
export function createHttpSender(binding,{getCredential,revalidate,fetchImpl=globalThis.fetch,timeoutMs=20000}={}) {
  guard(typeof getCredential==='function' && typeof revalidate==='function' && typeof fetchImpl==='function')
  guard(Number.isInteger(timeoutMs) && timeoutMs>=1 && timeoutMs<=120000)
  guard(key(binding?.bindingId) && Number.isSafeInteger(binding.epoch) && binding.epoch>0)
  guard(binding.paired===true && binding.authorized===true)
  guard(!['url','origin','host','endpoint','headers','baseURL','baseUrl'].some(k=>k in binding))
  const b=Object.freeze({...binding,scopes:Array.isArray(binding.scopes)?Object.freeze([...binding.scopes]):null})
  makeRequest(b,'0'.repeat(32))
  const descriptor=Object.freeze({bindingId:b.bindingId,epoch:b.epoch,route:b.route})
  const used=new Set()
  return async function send(ref) {
    if(typeof ref!=='string'||!/^[0-9a-f]{32}$/.test(ref)) return blocked('BAD_REF')
    if(used.has(ref)) return blocked('ALREADY_ATTEMPTED')
    if(used.size>=4096) return blocked('REOPEN_BINDING')
    used.add(ref)
    const ctrl=new AbortController()
    let sent=false, timer
    const task=async()=>{
      const {url,headers,body,receipt}=makeRequest(b,ref)
      const credential=await getCredential(descriptor,ctrl.signal)
      if(typeof credential!=='string'||!/^[\x21-\x7e]{1,8192}$/.test(credential)) return blocked('NEED_CREDENTIAL')
      if(ctrl.signal.aborted || await revalidate(descriptor,ref,ctrl.signal)!==true || ctrl.signal.aborted)
        return blocked('BINDING_CHANGED')
      headers.Authorization=b.route==='opencode'?'Basic '+Buffer.from('opencode:'+credential).toString('base64'):'Bearer '+credential
      sent=true
      const response=await fetchImpl(url,{method:'POST',headers,body:JSON.stringify(body),
        redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:ctrl.signal})
      if(!response.ok || response.redirected) {
        response.body?.cancel().catch(()=>{})
        return !response.redirected && [401,403].includes(response.status)?blocked('AUTH_DENIED'):unknown('CHECK_DELIVERY')
      }
      const hostRef=receipt(await jsonSmall(response))
      if(!key(hostRef)||hostRef.includes(credential)||hostRef.includes(ref)) return unknown('MISSING_RECEIPT')
      return {state:'ACCEPTED',hostRef}
    }
    const limit=new Promise(resolve=>{
      timer=setTimeout(()=>{
        ctrl.abort()
        resolve(sent?unknown('DEADLINE'):blocked('NOT_SENT'))
      },timeoutMs)
    })
    try {return await Promise.race([task(),limit])}
    catch {return sent?unknown('CHECK_DELIVERY'):blocked('PREFLIGHT_FAILED')}
    finally {clearTimeout(timer);ctrl.abort()}
  }
}
