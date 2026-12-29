// Optional trusted input channel. Never accept a binding, endpoint, or credentials from /chat.
// The project lock serializes reservations. A transport result cannot modify business status.
import {managedBinding,runPairedCallback} from './workspace-binding.mjs'
import {randomBytes} from 'node:crypto'
import {locked} from '../design/journal.mjs'
import {loadMeta,saveMeta,loadCandidate} from '../design/state.mjs'
import {computeDraftDigest} from '../design/local-edit.mjs'

const valid=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)
const states=new Set(['ACCEPTED','SUBMITTED','BLOCKED','UNKNOWN'])
const fresh=async(head,meta,item)=>{
  const ctx=item.selection_context
  if(!ctx||ctx.revision!==head.doc.revision||ctx.revision_sha256!==(head.doc.head??'')||
      (ctx.candidate_id??null)!==(meta.active_candidate_id??null))return false
  if(ctx.candidate_id==null)return true
  const c=await loadCandidate(head,ctx.candidate_id)
  return ctx.draft_seq===(c.draft_seq??0)&&ctx.draft_digest===computeDraftDigest(c)
}

export function createWorkspaceTrigger(root,options){
  if(options==null)return
  const {projectId,bindingId,epoch,current,submit,timeoutMs=120000}=options
  if(!valid(projectId)||!valid(bindingId)||!Number.isSafeInteger(epoch)||epoch<1||
     typeof current!=='function'||typeof submit!=='function'||!Number.isSafeInteger(timeoutMs)||
     timeoutMs<10||timeoutMs>300000)throw Error('INVALID_WORKSPACE_BINDING')
  let closed=false,tail=Promise.resolve()
  const binding=Object.freeze({projectId,bindingId,epoch})
  const active=()=>{
    try{return !closed&&current(binding)===true}catch{return false}
  }
  const managed=options.mode==null?null:managedBinding(root,options,binding,active,resolve,enqueue)
  function stage(meta,id,item){
    if(id!==projectId||!active()||item.status!=='SAVED')return
    if(managed){
      if(!managed.enabled(meta)||item.purpose==='TARGETED'&&!managed.edit||item.purpose==='CMF'&&!managed.propose)return
      item.bound=true
    }else if(item.purpose==='CMF'||meta.workspace_binding&&meta.workspace_binding.status!=='UNBOUND')return
    else item.paired=true
    const records=meta.workspace_delivery??={}
    const ref=randomBytes(16).toString('hex')
    if(Object.hasOwn(records,ref))throw Error('DELIVERY_CONFLICT')
    records[ref]={bindingId,epoch,id:item.request_id,expires:Date.now()+300000+(managed?.intervalMs??0),generation:managed?meta.workspace_binding.generation:undefined}
    item.delivery='RESERVED'
    return ref
  }
  async function visit(ref,work){
    if(!valid(ref))throw Error('UNAVAILABLE_REQUEST')
    return locked(root,projectId,async head=>{
      const meta=await loadMeta(head),record=meta.workspace_delivery?.[ref]
      if(record?.bindingId!==bindingId||record?.epoch!==epoch)throw Error('UNAVAILABLE_REQUEST')
      const item=meta.workspace_messages?.find(m=>m.request_id===record.id)
      if(!item||Boolean(item.bound)!==Boolean(managed))throw Error('UNAVAILABLE_REQUEST')
      return work(head,meta,item,record)
    })
  }
  // Expose only on the already authenticated per-binding connection, never as a global tool.
  async function resolve(ref,authenticated){
    return visit(ref,async(head,meta,item,record)=>{
      const allowed=()=>active()&&(managed?authenticated?.()===true&&managed.enabled(meta,record):
        !meta.workspace_binding||meta.workspace_binding.status==='UNBOUND')
      if(!allowed()||!(record.expires>Date.now())||!['SENDING','ACCEPTED','SUBMITTED','UNKNOWN'].includes(item.delivery)||
        !(managed?['SAVED','RECEIVED','PROCESSING'].includes(item.status):item.status==='SAVED')||
        !await fresh(head,meta,item)||!allowed()||!(record.expires>Date.now()))throw Error('UNAVAILABLE_REQUEST')
      // A receiver can resolve before claiming. Fence a contradictory pre-send
      // report under this same lock before disclosing the request to the peer.
      if(item.delivery==='SENDING'&&!record.resolved){
        record.resolved=true
        await saveMeta(head,meta)
        if(!allowed()||!(record.expires>Date.now()))throw Error('UNAVAILABLE_REQUEST')
      }
      return {project_id:projectId,request_id:item.request_id,message:item.message,
        selection_context:item.selection_context,purpose:item.purpose}
    })
  }
  async function deliver(ref,event,pauseCount){
    const deadline=await visit(ref,async(head,meta,item,record)=>{
      if(item.delivery!=='RESERVED'||item.status!=='SAVED')return false
      // A pause leaves the unsent reservation intact. Revocation and cancellation
      // fence it permanently. No sender runs while holding the project lock.
      if(managed&&meta.workspace_binding?.status==='PAUSED')return false
      if(managed?.defer&&pauseCount!==(meta.workspace_binding?.pauseCount??0))return false
      let currentDraft=false
      try{currentDraft=await fresh(head,meta,item)}catch{}
      const allowed=managed?managed.enabled(meta,record):active()&&
        (!meta.workspace_binding||meta.workspace_binding.status==='UNBOUND')
      const now=Date.now()
      if(!allowed||!(record.expires>now)||!currentDraft){
        item.delivery='BLOCKED'
        item.delivery_reason=!allowed?'AUTHORIZATION_LOST':!(record.expires>now)?'REFERENCE_EXPIRED':'STALE_SELECTION'
        item.next_action=!allowed?'REAUTHORIZE':!(record.expires>now)?'RECONCILE':'RESELECT'
        await saveMeta(head,meta)
        return false
      }
      record.deadline=now+timeoutMs
      if(!record.idleRetry)record.expires=now+300000
      item.delivery='SENDING'
      delete item.delivery_reason
      delete item.next_action
      delete record.report
      await saveMeta(head,meta)
      return record.deadline
    })
    if(!deadline)return
    let timer,result={state:'BLOCKED',sent:false,reason:'AUTHORIZATION_LOST'}
    const controller=new AbortController()
    try{
      if(active()&&Date.now()<deadline){
        const limit=new Promise(done=>{timer=setTimeout(()=>{
          done({state:'UNKNOWN',reason:'SEND_TIMEOUT'})
          controller.abort()
        },deadline-Date.now())})
        const sendOnce=()=>submit(ref,controller.signal,event)
        result=await Promise.race([managed?sendOnce():runPairedCallback(binding,ref,active,sendOnce),limit])
      }
    }catch{result={state:'UNKNOWN',reason:'TRANSPORT_ERROR'}}finally{clearTimeout(timer)}
    if(Date.now()>=deadline)result={state:'UNKNOWN',reason:'SEND_TIMEOUT'}
    const retry=await visit(ref,async(head,meta,item,record)=>{
      if(item.delivery!=='SENDING')return
      const reported=result?.state??result?.status
      let state=states.has(reported)?reported:'UNKNOWN'
      if(result?.status!==undefined&&result.status!==reported)state='UNKNOWN'
      const sent=result?.sent
      const reason=result?.permissionDenied?'PERMISSION_BLOCKED':result?.cancelRequested?'CANCELLED':
        typeof result?.reason==='string'&&/^[A-Z][A-Z0-9_]{0,63}$/.test(result.reason)?result.reason:
        ['cancelled','refusal','max_tokens','max_turn_requests'].includes(result?.stopReason)?result.stopReason.toUpperCase():undefined
      // Keep the adapter's evidence private and distinct from the effective
      // delivery state. Do not persist arbitrary transport payloads or errors.
      record.report={state,reason}
      if(typeof sent==='boolean')record.report.sent=sent
      if(typeof result?.permissionDenied==='boolean')record.report.permissionDenied=result.permissionDenied
      if(typeof result?.stopReason==='string'&&/^[a-z_]{1,64}$/.test(result.stopReason))
        record.report.stopReason=result.stopReason
      // Resolution or a claim contradicts a report of no delivery.
      const conflict=reported==='BLOCKED'&&(record.resolved||item.status!=='SAVED')
      if(conflict||state==='BLOCKED'&&sent!==false)state='UNKNOWN'
      item.delivery=state
      if(item.status==='SAVED'&&['BLOCKED','UNKNOWN'].includes(state)){
        item.delivery_reason=conflict?'DELIVERY_CONFLICT':reason??state
        item.next_action=state==='BLOCKED'&&reason==='WAIT_IDLE'&&managed?.idle&&!record.idleRetry&&
          result.permissionDenied!==true&&!result.stopReason?'WAIT_FOR_IDLE':'RECONCILE'
      }
      const ready=managed?.afterReport(ref,meta,item,record)
      await saveMeta(head,meta)
      return ready
    })
    // Re-enter preflight after releasing the lock, once per proven refusal.
    if(retry)await deliver(ref)
  }
  function enqueue(ref,event,pauseCount){
    // A failed or interrupted send must be reconciled manually. No blind restart replay.
    tail=tail.then(()=>deliver(ref,event,pauseCount)).catch(()=>{
      try{options.onError?.('CHECK_WORKSPACE_DELIVERY')}catch{}
    })
    return tail
  }
  async function reserved(ref){
    return visit(ref,async(head,meta,item,record)=>item.delivery==='SENDING'&&item.status==='SAVED'&&!record.resolved&&
      await fresh(head,meta,item)&&managed?.enabled(meta,record)===true&&record.deadline>Date.now()&&record.expires>Date.now())
  }
  return {stage,enqueue,resolve,managed,reserved,drain:()=>tail,close(){closed=true;managed?.close()}}
}
