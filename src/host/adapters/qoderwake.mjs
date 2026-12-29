// Node-only QoderWake bridge. All configuration and callbacks come from the trusted host.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {isAbsolute} from 'node:path'

const run=promisify(execFile)
const valid=s=>typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/.test(s)
const blocked=reason=>({state:'BLOCKED',reason})
const unknown=()=>({state:'UNKNOWN',reason:'RECONCILE_BEFORE_RETRY'})

// verify and cursorFrom must match the installed CLI's --json schema.
// The trusted current callback is synchronous. Never expose CLI stdout to the model or UI.
export function createQoderWake({binary,cwd,env,sessionId,wakerId,projectId,bindingId,epoch},
  {current,verify,authorize,cursorFrom,execute=run,timeoutMs=8000}={}) {
  if (!isAbsolute(binary)||!isAbsolute(cwd)||/\.(bat|cmd|ps1)$/i.test(binary)||
      ![sessionId,wakerId,projectId,bindingId].every(valid)||!/^sess_.+/.test(sessionId)||
      !Number.isSafeInteger(epoch)||epoch<0||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000||
      ![current,verify,authorize,cursorFrom,execute].every(fn=>typeof fn==='function')||
      !env||typeof env!=='object'||Array.isArray(env))
    throw Error('Invalid QoderWake binding')
  const opts={cwd,env:{...env},timeout:timeoutMs,killSignal:'SIGKILL',windowsHide:true,
    maxBuffer:1024*1024,shell:false,encoding:'utf8'}
  const target=Object.freeze({route:'qoderwake',sessionId,wakerId,projectId,bindingId,epoch})
  const args=['--session-id',sessionId]
  const seen=new Set()
  let disposed=false,busy=false
  const active=()=>!disposed&&current(target)===true
  const read=async argv=>{
    if (!active()) throw Error('Inactive')
    const result=await execute(binary,[...argv,'--json'],opts)
    return JSON.parse(result.stdout)
  }
  const probe=async()=>{
    try {
      const status=await read(['status'])
      const detail=await read(['session','detail',...args])
      return verify({target,status,detail})===true && active()
        ? {state:'READY'} : blocked('UNVERIFIED_SESSION')
    } catch { return blocked('PROBE_FAILED') }
  }
  const send=async ref=>{
    if (typeof ref!=='string'||!/^[0-9a-f]{32}$/.test(ref)) return blocked('INVALID_REF')
    if (busy||seen.has(ref)||seen.size>=4096) return blocked('PENDING_OR_DUPLICATE')
    busy=true
    try {
      if ((await probe()).state!=='READY') return blocked('PROBE_FAILED')
      const key=Object.freeze({...target,ref})
      seen.add(ref)
      const grant=await authorize(key)
      if (grant?.reserved!==true||grant.busy!==false||Object.keys(key).some(k=>key[k]!==grant[k]))
        return blocked('NO_RESERVATION')
      if (!active()) return blocked('BINDING_CHANGED')
      const text='Imagine2Product. Call resolve_workspace_request with ref '+ref+'. Only handle this bound request.'
      await execute(binary,['session','send',...args,'--message',text],opts)
      return {state:'SUBMITTED'}
    } catch { return unknown() }
    finally { busy=false }
  }
  const reconcile=async (after=0)=>{
    if (!Number.isSafeInteger(after)||after<0) return blocked('INVALID_CURSOR')
    if ((await probe()).state!=='READY') return blocked('PROBE_FAILED')
    try {
      const data=await read(['session','events',...args,'--after-sequence-num',String(after),'--limit','50'])
      const cursor=cursorFrom({target,after,data})
      if (!Number.isSafeInteger(cursor)||cursor<after||!active()) return unknown()
      // A cursor is an observation hint only; it is not application state.
      return {state:'OBSERVED',cursor,changed:cursor>after}
    } catch {return unknown()}
  }
  return {probe,send,reconcile,dispose(){disposed=true}}
}
