// A binding is offered by trusted code, selected in the workspace and checked again
// inside the same lock as the business write. Neither a ref nor an owner is a login.
import {AsyncLocalStorage} from 'node:async_hooks'
import {createHash,randomUUID} from 'node:crypto'
import {isAbsolute} from 'node:path'
import {locked} from '../design/journal.mjs'
import {loadMeta,saveMeta,loadCandidate,reconcileRequests} from '../design/state.mjs'

const scope=new AsyncLocalStorage()
const deny=()=>{throw Error('WORKSPACE_ACCESS_DENIED')}
const label=v=>typeof v==='string'&&v.trim()&&v.length<=256&&!/[\x00-\x1f]/.test(v)
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const open=item=>['SAVED','RECEIVED','PROCESSING'].includes(item.status)
const visible=item=>digest([item.status,item.delivery,item.answer_text,item.progress_text,item.clarification_options,
  item.outcome,item.op_id,item.decision_status,item.revision,item.claim_generation])

// A pre-paired in-process callback can run inline without publishing a resolver.
export function runPairedCallback(identity,ref,active,send){
  const check=(meta,record)=>record.bindingId===identity.bindingId&&record.epoch===identity.epoch&&
    !record.generation&&record.expires>Date.now()&&active()&&
    (!meta.workspace_binding||meta.workspace_binding.status==='UNBOUND')
  return scope.run({ref,projectId:identity.projectId,edit:true,check},send)
}

export function assertWorkspaceAccess(head,meta,item,input){
  const auth=scope.getStore()
  if(!item?.bound&&!item?.paired&&!auth)return
  const record=meta.workspace_delivery?.[auth?.ref]
  if(!auth||!(item?.bound||item?.paired)||record?.id!==item.request_id||head.doc.project_id!==auth.projectId||
    !auth.check(meta,record))deny()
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
  const offer={mode,destination,cost,edit,...(scheduled?{intervalMs,cwd}:{})}
  const key=digest([identity,userId,deviceId,sessionId,offer,options.transportKey])
  const principal=digest([userId,deviceId])
  const same=b=>b?.key===key&&b.epoch===epoch
  const enabled=(meta,record)=>same(meta.workspace_binding)&&meta.workspace_binding.status==='ACTIVE'&&
    (!record||record.generation===meta.workspace_binding.generation)&&active()
  const run=fn=>locked(root,projectId,async head=>fn(head,await loadMeta(head)))
  function describe(id,b){
    if(id!==projectId)return
    const status=!b||b.status==='UNBOUND'?'UNBOUND':same(b)?b.status:'OTHER'
    return {...offer,status,online:active(),token:digest([key,b?.generation,b?.status]),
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
      else if(action==='pause'&&b.status==='ACTIVE')b.status='PAUSED'
      else if(action==='resume'&&b.status==='PAUSED'&&active())b.status='ACTIVE'
      else if(action==='unbind'){
        b.status='UNBOUND'
        for(const item of meta.workspace_messages??[])if(item.bound&&open(item))item.delivery='REVOKED'
      }else{
        const item=meta.workspace_messages?.find(m=>m.request_id===request_id&&m.bound)
        const record=Object.values(meta.workspace_delivery??{}).find(r=>r.id===request_id)
        if(!item||!record)deny()
        if(action==='seen'){
          if(stamp!==visible(item)||record.seen===stamp)return {ok:true}
          record.seen=stamp;record.seenAt=Date.now()
        }else if(['cancel','reconcile'].includes(action)&&open(item)){
          await reconcileRequests(head,meta)
          const id=item.selection_context?.candidate_id
          const proof=id&&(await loadCandidate(head,id)).request_results?.[request_id]
          if(proof&&open(item)&&!item.next_action){
            Object.assign(item,{op_id:proof.op_id,outcome:proof.outcome,status:'DONE'})
          }else if(!proof&&open(item)&&action==='cancel'){
            Object.assign(item,{status:'FAILED',outcome:'CANCELLED',delivery:'CANCELLED'})
          }else if(open(item)&&item.delivery==='SENDING'&&record.deadline<=Date.now())item.delivery='UNKNOWN'
          else if(open(item)&&item.delivery==='RESERVED'&&record.expires<=Date.now())item.delivery='BLOCKED'
        }else deny()
      }
      await saveMeta(head,meta)
      return {ok:true}
    })
  }
  function connect(peer,definitions,call){
    const refs=new Map()
    let closed=false
    const authenticated=()=>!closed&&active()&&authenticate(peer,identity)===true
    if(!authenticated())deny()
    const names=edit?['workspace_receipt','assign_material','update_parameter']:['workspace_receipt']
    const tools=[{name:'resolve_workspace_request',description:'Read one authenticated, bound request.',
      inputSchema:{type:'object',properties:{ref:{type:'string',pattern:'^[a-f0-9]{32}$'}},required:['ref'],additionalProperties:false}},
      ...definitions.filter(t=>names.includes(t.name))]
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
        if(!names.includes(name)||input?.project_id!==projectId||!refs.has(input.request_id))deny()
        const ref=refs.get(input.request_id)
        const check=(meta,r)=>authenticated()&&enabled(meta,r)&&r.expires>Date.now()&&
          ['SENDING','ACCEPTED','SUBMITTED','UNKNOWN'].includes(meta.workspace_messages.find(m=>m.request_id===r.id)?.delivery)
        const result=await scope.run({ref,check,projectId,edit},()=>call(name,input))
        if(name==='workspace_receipt')return result
        const {ok,error,candidate_id,draft_seq,draft_digest,op_id,unchanged,replayed}=result
        return {ok,error,candidate_id,draft_seq,draft_digest,op_id,unchanged,replayed}
      },
      close(){closed=true;refs.clear()}
    }
  }
  const clicked=new WeakSet()
  async function dispatch(requestId,event){
    if(!active())deny()
    if(embedded){
      if(!event||clicked.has(event)||verifyClick(event,identity)!==true||event.isTrusted!==true||
        !['click','submit'].includes(event.type))deny()
      clicked.add(event)
    }else if(!scheduled)deny()
    const refs=await run((head,meta)=>{
      if(!enabled(meta))return []
      const pending=new Set(meta.workspace_messages?.filter(m=>m.bound&&m.delivery==='RESERVED'&&m.status==='SAVED').map(m=>m.request_id))
      return Object.entries(meta.workspace_delivery??{}).filter(([,r])=>pending.has(r.id)&&enabled(meta,r)&&
        (!embedded||r.id===requestId)).map(([ref])=>ref)
    })
    for(const ref of refs)await enqueue(ref,event)
    return refs.length
  }
  let polling=false
  const timer=scheduled&&setInterval(async()=>{
    if(polling)return
    polling=true
    try{await dispatch()}catch{options.onError?.('CHECK_WORKSPACE_DELIVERY')}finally{polling=false}
  },intervalMs)
  timer?.unref?.()
  return {enabled,describe,control,connect,visible,edit,defer:scheduled||embedded,intervalMs:scheduled?intervalMs:0,
    click:embedded?dispatch:undefined,close(){clearInterval(timer)}}
}
