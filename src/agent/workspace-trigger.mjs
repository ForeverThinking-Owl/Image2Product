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
      if(!managed.enabled(meta)||item.purpose==='TARGETED'&&!managed.edit)return
      item.bound=true
    }else if(meta.workspace_binding&&meta.workspace_binding.status!=='UNBOUND')return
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
        !await fresh(head,meta,item)||!allowed())throw Error('UNAVAILABLE_REQUEST')
      return {project_id:projectId,request_id:item.request_id,message:item.message,
        selection_context:item.selection_context,purpose:item.purpose}
    })
  }
  async function deliver(ref,event){
    const send=await visit(ref,async(head,meta,item,record)=>{
      if(item.delivery!=='RESERVED'||item.status!=='SAVED')return false
      if(managed?!managed.enabled(meta,record):meta.workspace_binding&&meta.workspace_binding.status!=='UNBOUND')return false
      let validNow=false
      try{validNow=record.expires>Date.now()&&await fresh(head,meta,item)&&active()}catch{}
      if(validNow){
        record.deadline=Date.now()+timeoutMs
        record.expires=Date.now()+300000
      }
      item.delivery=validNow?'SENDING':'BLOCKED'
      await saveMeta(head,meta)
      return validNow
    })
    if(!send)return
    let timer,state='BLOCKED'
    const controller=new AbortController()
    try{
      if(active()){
        const limit=new Promise(done=>{timer=setTimeout(()=>{controller.abort();done({state:'UNKNOWN'})},timeoutMs)})
        const sendOnce=()=>submit(ref,controller.signal,event)
        const result=await Promise.race([managed?sendOnce():runPairedCallback(binding,ref,active,sendOnce),limit])
        const reported=result?.state??result?.status
        state=states.has(reported)?reported:'UNKNOWN'
      }
    }catch{state='UNKNOWN'}finally{clearTimeout(timer)}
    await visit(ref,async(head,meta,item)=>{
      if(item.delivery!=='SENDING')return
      item.delivery=state
      await saveMeta(head,meta)
    })
  }
  function enqueue(ref,event){
    // A failed or interrupted send must be reconciled manually. No blind restart replay.
    tail=tail.then(()=>deliver(ref,event)).catch(()=>{
      try{options.onError?.('CHECK_WORKSPACE_DELIVERY')}catch{}
    })
    return tail
  }
  async function reserved(ref){
    return visit(ref,async(head,meta,item,record)=>item.delivery==='SENDING'&&item.status==='SAVED'&&
      record.deadline>Date.now()&&await fresh(head,meta,item)&&managed?.enabled(meta,record)===true)
  }
  return {stage,enqueue,resolve,managed,reserved,close(){closed=true;managed?.close()}}
}
