// A binding is offered by trusted code, selected in the workspace and checked again
// inside the same lock as the business write. Neither a ref nor an owner is a login.
import {cmfRequest,proposalTools} from './cmf-request.mjs'
import {AsyncLocalStorage} from 'node:async_hooks'
import {createHash,randomUUID} from 'node:crypto'
import {isAbsolute} from 'node:path'
import {locked} from '../design/journal.mjs'
import {loadMeta,saveMeta,loadCandidate,reconcileRequests,recoverDelivery} from '../design/state.mjs'

const scope=new AsyncLocalStorage()
const clicked=new WeakSet()
const deny=()=>{throw Error('WORKSPACE_ACCESS_DENIED')}
const label=v=>typeof v==='string'&&v.trim()&&v.length<=256&&!/[\x00-\x1f]/.test(v)
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const open=item=>['SAVED','RECEIVED','PROCESSING'].includes(item.status)
const visible=item=>digest([item.status,item.delivery,item.answer_text,item.progress_text,item.clarification_options,
  item.outcome,item.op_id,item.decision_id,item.decision_status,item.revision,item.claim_generation,item.answer_version??(item.answer_text?1:null),item.delivery_reason,item.next_action])

// A restarted viewer may lack the original transport's trusted idle hook.
// Keep that viewer's fallback separate from the durable send evidence.
export function effectiveRequest(item,view,canSignalIdle){
  if(item.next_action!=='WAIT_FOR_IDLE')return item
  if(!view?.online||!['ACTIVE','PAUSED'].includes(view.status))
    return {...item,delivery_reason:'AUTHORIZATION_LOST',next_action:'REAUTHORIZE'}
  return canSignalIdle?item:{...item,next_action:'RECONCILE'}
}

// A pre-paired in-process callback can run inline without publishing a resolver.
export function runPairedCallback(identity,ref,active,send){
  const check=(meta,record)=>record.bindingId===identity.bindingId&&record.epoch===identity.epoch&&
    !record.generation&&active()&&
    (!meta.workspace_binding||meta.workspace_binding.status==='UNBOUND')
  return scope.run({ref,projectId:identity.projectId,edit:true,check},send)
}

export function assertWorkspaceAccess(head,meta,item,input){
  const auth=scope.getStore()
  if(!item?.bound&&!item?.paired&&!auth)return
  const record=meta.workspace_delivery?.[auth?.ref]
  if(!auth||!(item?.bound||item?.paired)||record?.id!==item.request_id||head.doc.project_id!==auth.projectId||
    !auth.check(meta,record)||!['SENDING','ACCEPTED','SUBMITTED','UNKNOWN'].includes(item.delivery))deny()
  // The expiry fences new resolutions. A previous resolution still needs a
  // live lease and the runtime verifies its owner and generation on every call.
  const now=Date.now(),lease=meta.claims?.[item.request_id]
  if(!(record.expires>now||lease?.until>now&&lease.generation===item.claim_generation))deny()
  if(input){
    const ctx=item.selection_context
    if(!auth.edit||item.purpose!=='TARGETED'||!input.request_owner||!Number.isSafeInteger(input.claim_generation)||
       input.expected_revision!==ctx.revision||input.expected_revision_sha256!==(ctx.revision_sha256??'')||
       input.expected_draft_seq!==ctx.draft_seq||input.expected_draft_digest!==ctx.draft_digest)deny()
  }
}

export function managedBinding(root,options,identity,active,resolve,enqueue){
  const {mode,userId,deviceId,sessionId,destination,cost,authenticate,intervalMs,cwd,verifyClick}=options
  const {projectId,epoch}=identity,edit=options.allowEdits===true
  const scheduled=mode==='schedule',embedded=mode==='embedded'
  if(!['session','task','schedule','embedded'].includes(mode)||![userId,deviceId,sessionId,destination,cost].every(label)||
     typeof authenticate!=='function'||embedded&&typeof verifyClick!=='function'||
     scheduled&&(!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>2147483647||!label(cwd)||!isAbsolute(cwd)))
    throw Error('INVALID_WORKSPACE_POLICY')
  const propose=options.allowProposals===true
  const offer={mode,destination,cost,edit,...(propose?{propose}:{}),...(scheduled?{intervalMs,cwd}:{})}
  const key=digest([identity,userId,deviceId,sessionId,offer,options.transportKey])
  const principal=digest([userId,deviceId])
  const same=b=>b?.key===key&&b.epoch===epoch
  const enabled=(meta,record)=>same(meta.workspace_binding)&&meta.workspace_binding.status==='ACTIVE'&&
    (!record||record.generation===meta.workspace_binding.generation)&&active()
  function pending(meta,requestId){
    if(!enabled(meta))return []
    const ids=new Set(meta.workspace_messages?.filter(m=>m.bound&&m.delivery==='RESERVED'&&m.status==='SAVED').map(m=>m.request_id))
    return Object.entries(meta.workspace_delivery??{}).filter(([,r])=>ids.has(r.id)&&enabled(meta,r)&&
      (!embedded||r.id===requestId)).map(([ref])=>ref)
  }
  const run=fn=>locked(root,projectId,async head=>fn(head,await loadMeta(head)))
  function describe(id,b){
    if(id!==projectId)return
    const status=!b||b.status==='UNBOUND'?'UNBOUND':same(b)?b.status:'OTHER'
    return {...offer,status,online:active(),token:digest([key,b?.generation,b?.status,b?.pauseCount]),
      canRelease:status==='OTHER'&&b.principal===principal&&epoch>b.epoch&&active(),
      canBind:status==='UNBOUND'&&(!b||epoch>b.epoch)}
  }
  async function control({project_id,action,token,request_id,stamp}){
    if(project_id!==projectId)deny()
    return run(async(head,meta)=>{
      const b=meta.workspace_binding,view=describe(projectId,b)
      if(token!==view.token)throw Error('STALE_BINDING')
      if(action==='bind'&&view.canBind&&active()){
        meta.workspace_binding={principal,key,epoch,status:'ACTIVE',generation:randomUUID()}
      }else if((!same(b)&&!(view.canRelease&&action==='unbind'))||b.status==='UNBOUND'&&!['reconcile','cancel'].includes(action))deny()
      else if(action==='pause'&&b.status==='ACTIVE'){
        b.status='PAUSED'
        b.pauseCount=(b.pauseCount??0)+1
      }else if(action==='resume'&&b.status==='PAUSED'){
        if(!active()){
          for(const item of meta.workspace_messages??[])if(item.bound&&item.status==='SAVED'&&item.delivery==='RESERVED')
            Object.assign(item,{delivery:'BLOCKED',delivery_reason:'AUTHORIZATION_LOST',next_action:'REAUTHORIZE'})
          await saveMeta(head,meta)
          deny()
        }
        b.status='ACTIVE'
      }else if(action==='unbind'){
        b.status='UNBOUND'
        for(const item of meta.workspace_messages??[])if(item.bound&&open(item)){
          item.delivery='REVOKED'
          item.delivery_reason='BINDING_REVOKED'
          if(item.next_action!=='REVIEW_REQUEST_EVIDENCE_MANUALLY')item.next_action='RECONCILE'
        }
      }else{
        const item=meta.workspace_messages?.find(m=>m.request_id===request_id&&m.bound)
        const record=Object.values(meta.workspace_delivery??{}).find(r=>r.id===request_id)
        if(!item||!record||record.generation!==b.generation)deny()
        if(action==='seen'){
          if(stamp!==visible(effectiveRequest(item,view,options.canSignalIdle===true))||record.seen===stamp)return {ok:true}
          record.seen=stamp;record.seenAt=Date.now()
        }else if(['cancel','reconcile'].includes(action)&&open(item)){
          await reconcileRequests(head,meta)
          const id=item.selection_context?.candidate_id
          recoverDelivery(meta,item,record,id?await loadCandidate(head,id):null,action)
        }else deny()
      }
      await saveMeta(head,meta)
      // Enqueue only. Dispatch takes a fresh lock after control releases it.
      if(action==='resume'&&!scheduled&&!embedded)for(const ref of pending(meta))enqueue(ref)
      return {ok:true}
    })
  }
  function connect(peer,definitions,call){
    const refs=new Map()
    let closed=false
    const authenticated=()=>!closed&&active()&&authenticate(peer,identity)===true
    if(!authenticated())deny()
    const names=edit?['workspace_receipt','assign_material','update_parameter']:['workspace_receipt']
    if(propose)names.push(...proposalTools.map(t=>t.name))
    const tools=[...(propose?proposalTools:[]),{name:'resolve_workspace_request',description:'Read one authenticated, bound request.',
      inputSchema:{type:'object',properties:{ref:{type:'string',pattern:'^[a-f0-9]{32}$'}},required:['ref'],additionalProperties:false}},
      ...structuredClone(definitions.filter(t=>names.includes(t.name)))]
    const update=tools.find(t=>t.name==='update_parameter')
    if(update){
      delete update.inputSchema.properties.axis_apply
      update.description='Edit only the frozen selection using part_patches, move_feature or set_appearance.'
    }
    return {
      list(){if(!authenticated())deny();return structuredClone(tools)},
      async call(name,args){
        if(!authenticated())deny()
        const input=structuredClone(args)
        if(name==='resolve_workspace_request'&&input&&Object.keys(input).length===1){
          const data=await resolve(input.ref,authenticated)
          refs.set(data.request_id,input.ref)
          return data
        }
        if(!names.includes(name)||input?.project_id!==projectId||!refs.has(input.request_id)||
           Object.hasOwn(input,'axis_apply')||Object.hasOwn(input,'axis_preview'))deny()
        const ref=refs.get(input.request_id)
        const check=(meta,r)=>authenticated()&&enabled(meta,r)
        if(propose&&proposalTools.some(t=>t.name===name))return run((head,meta)=>cmfRequest(head,meta,ref,name,input,check))
        const result=await scope.run({ref,check,projectId,edit},()=>call(name,input))
        if(name==='workspace_receipt')return result
        const {ok,error,candidate_id,draft_seq,draft_digest,op_id,unchanged,replayed}=result
        return {ok,error,candidate_id,draft_seq,draft_digest,op_id,unchanged,replayed}
      },
      close(){closed=true;refs.clear()}
    }
  }
  async function dispatch(requestId,event){
    if(!active())deny()
    if(embedded){
      if(!event||clicked.has(event)||verifyClick(event,identity,requestId)!==true||event.isTrusted!==true||
        !['click','submit'].includes(event.type))deny()
      clicked.add(event)
    }else if(!scheduled)deny()
    const {refs,pauseCount}=await run((head,meta)=>({
      refs:pending(meta,requestId),pauseCount:meta.workspace_binding?.pauseCount??0
    }))
    for(const ref of refs)await enqueue(ref,event,pauseCount)
    return refs.length
  }
  // Only the trusted backend can report idle. A click, timer, reconnect or
  // workspace message cannot turn an uncertain delivery back into a reservation.
  let earlyIdle
  const idleSource=(b,r)=>same(b)&&active()&&['ACTIVE','PAUSED'].includes(b.status)&&
    r?.generation===b.generation&&r?.bindingId===identity.bindingId&&r.epoch===epoch
  const sendNow=(meta,item,r)=>item.delivery==='RESERVED'&&!embedded&&!scheduled&&enabled(meta,r)
  function reserveIdle(item,r){
    if(!item?.bound||item.status!=='SAVED'||item.delivery!=='BLOCKED'||item.delivery_reason!=='WAIT_IDLE'||
       item.next_action!=='WAIT_FOR_IDLE'||r.report?.sent!==false||r.report.state!=='BLOCKED'||
       r.report.reason!=='WAIT_IDLE'||r.report.permissionDenied||r.report.stopReason||r.resolved||r.idleRetry)return false
    r.idleRetry=r.report
    if(!(r.expires>Date.now())){
      item.delivery_reason='REFERENCE_EXPIRED'
      item.next_action='RECONCILE'
    }else{
      item.delivery='RESERVED'
      delete item.delivery_reason
      delete item.next_action
      if(embedded)item.next_action='CLICK_TO_SEND'
      if(scheduled)item.next_action='WAIT_FOR_SCHEDULE'
    }
    return true
  }
  // A session serializes deliveries. A trusted idle edge can race the busy
  // report, but it never constitutes proof that the transport did not send.
  function afterReport(ref,meta,item,r){
    if(earlyIdle!==ref)return false
    earlyIdle=undefined
    return idleSource(meta.workspace_binding,r)&&reserveIdle(item,r)&&sendNow(meta,item,r)
  }
  async function idle(ref){
    if(!active()||typeof ref!=='string'||!/^[a-f0-9]{32}$/.test(ref))deny()
    const dispatchNow=await run(async(head,meta)=>{
      const b=meta.workspace_binding,r=meta.workspace_delivery?.[ref]
      if(!idleSource(b,r))deny()
      const item=meta.workspace_messages?.find(m=>m.request_id===r.id)
      if(item?.bound&&item.status==='SAVED'&&item.delivery==='SENDING'&&!r.idleRetry&&r.deadline>Date.now()){
        earlyIdle=ref
        return false
      }
      if(!reserveIdle(item,r))return false
      await saveMeta(head,meta)
      return sendNow(meta,item,r)
    })
    if(dispatchNow)await enqueue(ref)
  }
  let polling=false
  const timer=scheduled&&setInterval(async()=>{
    if(polling)return
    polling=true
    try{await dispatch()}catch{options.onError?.('CHECK_WORKSPACE_DELIVERY')}finally{polling=false}
  },intervalMs)
  timer?.unref?.()
  const status=()=>run((head,meta)=>describe(projectId,meta.workspace_binding))
  return {enabled,describe,control,connect,visible,edit,propose,status,afterReport,defer:scheduled||embedded,intervalMs:scheduled?intervalMs:0,
    click:embedded?dispatch:undefined,idle:options.canSignalIdle===true?idle:undefined,close(){clearInterval(timer)}}
}
