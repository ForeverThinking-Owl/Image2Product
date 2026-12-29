// Connected transports only. No auto-start, credentials, approval relay or host selection.
// Binding, transport, policy and callbacks must be supplied by the trusted integration.
// For embedded UIs the backend enforces authorization; the page is NOT a trust boundary.
export const sessionRoutes = Object.freeze([
  'qoder-app', 'doubao-app', 'codebuddy-web', 'pi', 'claude-channel', 'codebuddy-channel',
  'openclaw', 'codex', 'qoder-sdk', 'hermes'
])
const validId = s => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_:.@/-]{0,255}$/.test(s)
const callable = fn => typeof fn === 'function'
const blocked = reason => ({state:'BLOCKED', reason})
const unknown = reason => ({state:'UNKNOWN', reason})
const submitted = () => ({state:'SUBMITTED'})
const accepted = hostRef => hostRef === undefined ? {state:'ACCEPTED'} :
  validId(hostRef) ? {state:'ACCEPTED', hostRef} : unknown('MISSING_HOST_REFERENCE')
const lost = Symbol('timeout')
async function limit(p, ms) {
  let id
  try {
    return await Promise.race([p, new Promise(resolve => { id=setTimeout(()=>resolve(lost),ms) })])
  } finally { clearTimeout(id) }
}

// An AsyncIterable for query({prompt: inbox, ...}). Never buffer work for a later SDK session.
export function createQoderInput() {
  let receiver, closed=false
  return Object.freeze({
    [Symbol.asyncIterator]() { return this },
    next() {
      if (closed) return Promise.resolve({done:true})
      if (receiver) return Promise.reject(new Error('Concurrent stream readers'))
      return new Promise(resolve=>{receiver=resolve})
    },
    ready() { return !!receiver && !closed },
    offer(value) {
      if (!receiver || closed) return false
      const resolve=receiver
      receiver=undefined
      resolve({done:false,value})
      return true
    },
    async return() {
      closed=true
      receiver?.({done:true})
      receiver=undefined
      return {done:true}
    }
  })
}

function capable(b,c) {
  switch (b.route) {
    case 'doubao-app':
    case 'qoder-app':
    case 'codebuddy-web':
      return b.embedded===true && !!c.getHostCapabilities?.()?.message && callable(c.sendMessage) &&
        (b.route==='doubao-app' ? b.verifiedEnvelope===true && b.projectReachable===true : b.local===true)
    case 'pi':
      return callable(c.sendUserMessage)
    case 'claude-channel':
    case 'codebuddy-channel':
      return b.channelApproved===true && b.enabledHere===true && callable(c.notification)
    case 'openclaw':
      return b.paired===true && Array.isArray(b.scopes) && b.scopes.includes('operator.write') &&
        validId(b.agentId) && validId(b.sessionKey) && validId(b.sessionId) && callable(c.request) &&
        (b.leaf===undefined || b.leaf===null || validId(b.leaf))
    case 'codex':
      return b.managed===true && validId(b.threadId) && callable(c.request)
    case 'qoder-sdk':
      return b.managed===true && c.ready?.()===true && callable(c.offer)
    case 'hermes':
      // Version-gated. No session creation, resume, steering, history rewrite or approval here.
      return b.boundExclusive===true && b.verifiedSubmitSchema===true && validId(b.sessionId) && callable(c.request)
    default: return false
  }
}

async function submit(b,c,ref,busy) {
  const text='Imagine2Product. Call resolve_workspace_request with ref '+ref+'. Only handle this bound request.'
  const content=[{type:'text',text}]
  switch (b.route) {
    case 'doubao-app':
    case 'qoder-app':
    case 'codebuddy-web': {
      const _meta=b.route==='doubao-app' ? {'doubao/message':{target:'active',send:true}} :
        b.route==='qoder-app' ? {'qoder/message':{target:'active',send:true}} :
        {'codebuddy.ai/sendMessageMode':'send'}
      const reply=await c.sendMessage({role:'user',content,_meta})
      if (reply?.isError===true || reply?.error || reply?.success===false) return unknown('CHECK_HOST')
      if (reply && typeof reply==='object' && !Array.isArray(reply) && Object.keys(reply).length===0)
        return accepted()
      return submitted()
    }
    case 'pi':
      if (busy) await c.sendUserMessage(text,{deliverAs:'followUp'})
      else await c.sendUserMessage(text)
      return submitted()
    case 'claude-channel':
    case 'codebuddy-channel':
      await c.notification({method:'notifications/claude/channel',params:{content:text,meta:{source:'imagine2product'}}})
      return submitted()
    case 'openclaw': {
      const r=await c.request('chat.send',{agentId:b.agentId, sessionKey:b.sessionKey,
        expectedSessionId:b.sessionId, ...(b.leaf===undefined?{}:{expectedLeafEntryId:b.leaf}),
        message:text, queueMode:'followup', idempotencyKey:ref})
      return !r?.error && validId(r?.runId) && ['accepted','ok','in_flight','started'].includes(r.status)
        ? accepted(r.runId) : unknown('CHECK_GATEWAY')
    }
    case 'codex': {
      const r=await c.request('turn/start',{threadId:b.threadId,input:content})
      return !r?.error && validId(r?.turn?.id) && !['failed','interrupted'].includes(r.turn.status)
        ? accepted(r.turn.id) : unknown('CHECK_TURN')
    }
    case 'qoder-sdk':
      return c.offer({type:'user',message:{role:'user',content},parent_tool_use_id:null,priority:'later'})
        ? submitted() : blocked('STREAM_UNAVAILABLE')
    case 'hermes': {
      const r=await c.request('prompt.submit',{session_id:b.sessionId,text,submission_id:ref})
      return r && typeof r==='object' && !r.error && r.ok!==false ? submitted() : unknown('CHECK_GATEWAY')
    }
    default: return blocked('NO_ROUTE')
  }
}

// authorize must atomically persist a unique SENDING reservation and verify the binding.
// current must synchronously check that this specific authenticated connection is still bound.
// Authorization is separate from any permission to run a host tool or commit a product change.
export function createSessionSender(binding, connected, {authorize,current,timeoutMs=10000}={}) {
  const b=Object.freeze({...binding,scopes:Array.isArray(binding?.scopes)?[...binding.scopes]:[]})
  if (!sessionRoutes.includes(b.route)||!validId(b.bindingId)||!Number.isSafeInteger(b.epoch)||b.epoch<0||
      !callable(authorize)||!callable(current)||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000)
    throw Error('Invalid binding or policy')
  const embedded=['qoder-app','doubao-app','codebuddy-web'].includes(b.route)
  const seen=new Set(), clicks=new WeakSet()
  let sending=false, disposed=false
  const send=async(ref,{event}={})=>{
    if (typeof ref!=='string'||!/^[0-9a-f]{32}$/.test(ref)) return blocked('INVALID_REFERENCE')
    if (disposed) return blocked('CLOSED')
    if (seen.has(ref)) return blocked('ALREADY_ATTEMPTED')
    if (sending) return blocked('WAIT_PENDING')
    if (embedded) {
      if (event?.isTrusted!==true || !['click','submit'].includes(event.type) || clicks.has(event))
        return blocked('EXPLICIT_ACTION_REQUIRED')
      clicks.add(event)
    }
    const token=Object.freeze({bindingId:b.bindingId,epoch:b.epoch,route:b.route,ref})
    sending=true
    let phase='CHECK'
    try {
      if (current(token)!==true || !capable(b,connected)) return blocked('NOT_READY')
      // Limit local replay hints; a durable backend guard remains mandatory after reconnect.
      if (seen.size>=4096) return blocked('ROTATE_SENDER')
      seen.add(ref)
      phase='RESERVE'
      const grant=await limit(authorize(token),timeoutMs)
      if (grant===lost) return unknown('RESERVATION_TIMEOUT')
      if (grant?.reserved!==true || grant.bindingId!==b.bindingId || grant.epoch!==b.epoch ||
          grant.route!==b.route || grant.ref!==ref || typeof grant.busy!=='boolean')
        return blocked('NO_MATCHING_RESERVATION')
      phase='RECHECK'
      if (disposed || current(token)!==true || !capable(b,connected)) return blocked('BINDING_CHANGED')
      if (grant.busy && !['openclaw','pi','qoder-sdk'].includes(b.route)) return blocked('WAIT_IDLE')
      phase='SEND'
      const result=await limit(submit(b,connected,ref,grant.busy),timeoutMs)
      return result===lost ? unknown('SEND_TIMEOUT') : result
    } catch (e) {
      if (phase==='CHECK'||phase==='RECHECK') return blocked('NOT_READY')
      if (phase==='SEND' && b.route==='openclaw' &&
         ['session-incarnation-changed','active-leaf-changed'].includes(e?.details?.reason))
        return blocked('REBIND_REQUIRED')
      return unknown('RECONCILE_REQUIRED')
    } finally { sending=false }
  }
  send.dispose=()=>{disposed=true}
  return send
}
