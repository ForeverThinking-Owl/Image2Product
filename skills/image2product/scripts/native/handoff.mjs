import {judgment,checkMatches,faceSpan,feedback} from './revision.mjs'
import {pairSpec} from './pair.mjs'
import {join} from 'node:path'
import {readdir,mkdir,lstat} from 'node:fs/promises'
import {read,directory,readHead} from './store.mjs'
import {inbox,locked,pinned,safe,digest,atomic,bytesAt,guard,drawingRules as rules} from './journal.mjs'
import {requireValue as check} from './dimensions.mjs'

const put=(path,v)=>atomic(path,Buffer.from(JSON.stringify(v)))
const get=async path=>JSON.parse(await read(path,4*1024**2))
async function exists(path){
  try{await lstat(path);return true}catch(e){if(e.code==='ENOENT')return false;throw e}
}
// Keep only the last verified rendering. Every access first rechecks the on-disk digest.
let rendered
async function inspect(head,a){
  const {item,data,rows}=await pinned(head,a)
  for(const key of Object.keys(item.row.files))await bytesAt(item,key)
  const part=Object.values(data.parts)[0]
  const pair=!data.assembly&&data.method==='profile.design'?pairSpec(data):null
  const blockers=[...data.blockers]
  if(data.fabrication?.measured_stock!==undefined&&data.fabrication.scope!=='OPEN_CASEWORK')
    blockers.push({metric:'UNSUPPORTED_MEASURED_STOCK',status:'INCOMPLETE'})
  for(const n of feedback(data))if(n.state==='REBUILD_REQUIRED')blockers.push({metric:'MEASUREMENT_NOT_APPLIED',target:n.target,id:n.id,status:'INCOMPLETE'})
  if(data.assembly&&data.drawing_rules!==rules)blockers.push({metric:'REBUILD_DRAWING_RULES_CHANGED',status:'INCOMPLETE'})
  if(!data.assembly&&!pair&&(data.method!=='profile.design'||Object.keys(data.parts).length!==1||part.profile?.type!=='box'||
    part.drills?.length||part.machining?.length||!part.holes?.length||part.holes.length>2||part.holes.some(h=>h.face!=='A'||h.through||h.y!==part.holes[0].y)))
    blockers.push({metric:'UNSUPPORTED_DRAWING_SCOPE',status:'INCOMPLETE'})
  const evidence=[],assessments=[],slots=new Set()
  const dir=join(head.base,'evidence-'+item.pin)
  if(await exists(dir)){
    await directory(dir)
    const records=new Map()
    for(const f of (await readdir(dir)).sort()){
      const r=await get(join(dir,f))
      const {id,...body}=r
      check(id===digest(body)&&r.revision_sha256===item.pin,'INVALID_EVIDENCE')
      slots.add(r.slot)
      evidence.push(id)
      check(f===r.slot+'.json'&&r.targets.every(k=>k==='model'||Object.hasOwn(data.parts,k)),'STALE_TARGET')
      records.set(r.slot,r)
      const {engineering}=await import('./dispatch.mjs')
      const fresh=await engineering(r.receipt.algorithm,r.inputs)
      const assessment=judgment(fresh,r.criterion)
      const required=data.required_checks?.[r.slot]
      if(data.required_slots?.includes(r.slot)&&(!required||!checkMatches(required,r)))
        blockers.push({metric:'CHECK_IDENTITY_CONFLICT',slot:r.slot,status:'INCOMPLETE'})
      const spec=r.origins.span_mm?.spec
      const valid=digest(fresh)===digest(r.receipt)&&(!spec?.from||r.inputs.span_mm===faceSpan(data,spec,r.targets))
      assessments.push({slot:r.slot,method:r.receipt.algorithm,targets:r.targets,source_ref:r.source_ref,reproduced:valid,...assessment})
      if(!valid)blockers.push({metric:'REPLAY_MISMATCH',slot:r.slot,status:'INCOMPLETE'})
      if(!['PASS','WITHIN_ASSUMPTIONS','MEASUREMENT'].includes(assessment.status))
        blockers.push({metric:'REVIEW_RECORD',slot:r.slot,...assessment})
    }
    const valid=new Map()
    function fresh(r){
      if(valid.has(r.slot))return valid.get(r.slot)
      valid.set(r.slot,false)
      const ok=r.dependencies.every(d=>d.type!=='slot'||(records.get(d.id)?.id===d.digest&&fresh(records.get(d.id))))
      valid.set(r.slot,ok)
      return ok
    }
    for(const r of records.values())if(!fresh(r))blockers.push({metric:'STALE_UPSTREAM_RECORD',slot:r.slot,status:'INCOMPLETE'})
  }
  for(const slot of data.required_slots??[])if(!slots.has(slot))blockers.push({metric:'STALE_RECORD',slot,status:'INCOMPLETE'})
  const {pending}=await inbox(head,rows,data)
  const holds=pending.filter(p=>p.delivery==='pause'||p.delivery==='review')
  const delivery={state:holds.some(p=>p.delivery==='pause')?'PAUSED':holds.length?'REVIEW_REQUIRED':'CLEAR',holds}
  for(const p of holds)blockers.push({metric:p.delivery==='pause'?'DELIVERY_PAUSED':'DELIVERY_REVIEW_REQUIRED',
    id:p.id,target:p.mesh,revision:p.revision,status:'INCOMPLETE'})
  const source=data.source_type??'unknown'
  const mark=source==='simulation'?'测试复核，禁止下料  mm':source==='project'?'工程复核  mm':'来源待复核  mm'
  const binding=digest({rules,evidence,revision:item.pin,source,mark})
  return {delivery,part,pair,item,binding,assessments,source,mark,blockers,assembly:data.assembly,delta:data.delta,index:data.pages}
}
const summary=({item,binding,blockers,source,assessments,delivery})=>({ok:true,delivery,assessments,source_type:source,revision_sha256:item.pin,revision:item.row.revision,binding,blockers,
  status:blockers.length?'BLOCKED':'ELIGIBLE_FOR_DRAWING_REVIEW',production_release:'NONE'})
export async function handoff(root,a,{browser=false}={}){
  return locked(root,a.project_id,async head=>{
    const state=await inspect(head,a)
    const {item,part,pair,binding,blockers}=state
    const {action,ticket,sha256,approved}=a.handoff
    const {assembly,delta}=state
    const plan=assembly?{scope:assembly.plan.scope}:a.handoff.plan
    const result=summary(state)
    if(action==='verify')return result
    check(!blockers.length,'ENGINEERING_BLOCKED')
    const dir=join(head.base,'drawings')
    await mkdir(dir,{recursive:true})
    await directory(dir)
    const file=join(dir,'current.json')
    const current=await exists(file)?await get(file):null
    const input={mark:state.mark,revision:item.row.revision,part,pair,plan,assembly,delta}
    if(action==='prepare'){
      if(assembly)check(safe(a.request_id)&&(!a.handoff.plan||digest(plan)===digest(a.handoff.plan)),'USE_REVISION_PLAN')
      else check(safe(a.request_id)&&plan&&plan.material===part.material&&plan.process===part.process&&
        plan.scope===(pair?'FIXED_DOWEL_PAIR':'STANDALONE_FLAT_PLATE')&&plan.datum&&plan.tool&&plan.inspection&&plan.conditions,'PROCESS_PLAN_REQUIRED')
      check(!/https?:|[a-z]:[\\/]|[\\/]{2}|token=|<script/i.test(JSON.stringify(plan)),'INVALID_PLAN')
      const id=digest({binding,plan})
      const previous=join(dir,digest(a.request_id)+'.request')
      if(await exists(previous)){
        check((await get(previous)).id===id,'REQUEST_ID_CONFLICT')
        check(current?.ticket===id,'STALE_PROOF')
        await read(join(dir,id+'.pdf'),32*1024**2,current.sha256)
        return {...result,...current,replay:true}
      }
      if(current?.ticket===id){
        await read(join(dir,id+'.pdf'),32*1024**2,current.sha256)
        await put(previous,{id})
        return {...result,...current,replay:true}
      }
      const {book}=await import('./book.mjs')
      const {auditBook}=await import('./read-book.mjs')
      const {bytes,index}=assembly?await (await import(plan.scope==='PROFILE_ASSEMBLY'?'./profile-book.mjs':'./case-book.mjs')).caseBook(input):pair?await (await import('./pair-book.mjs')).pairBook(input):await book(input,false)
      const pages=[]
      let size=0
      const audit=await auditBook(bytes,input,(_,image)=>{
        size+=image.length
        if(size<=24*1024**2)pages.push(image.toString('base64'))
      },false)
      if(pages.length===index.length)rendered={ticket:id,sha256:audit.sha256,pages}
      const prepared={ticket:id,source_type:state.source,binding,sha256:audit.sha256,revision:item.row.revision,pages:index.length,confirmed:false}
      guard((await readHead(root,a.project_id)).doc,a)
      await atomic(join(dir,id+'.pdf'),bytes)
      await put(join(dir,id+'.audit'),{index,audit,input})
      await put(file,prepared)
      await put(previous,{id})
      return {...result,...prepared}
    }
    check(current?.binding===binding&&current.ticket===ticket&&current.sha256===sha256&&/^[a-f0-9]{64}$/.test(ticket),'STALE_PROOF')
    const bytes=await read(join(dir,ticket+'.pdf'),32*1024**2,current.sha256)
    const audit=await get(join(dir,ticket+'.audit'))
    check(audit.input.mark===state.mark&&current.source_type===state.source&&digest(audit.input.assembly??null)===digest(assembly??null)&&audit.input.delta===delta&&audit.input.revision===item.row.revision&&ticket===digest({binding,plan:audit.input.plan})&&digest(audit.input.pair)===digest(pair)&&digest(audit.input.part)===digest(part)&&audit.audit.sha256===sha256,'INVALID_PROOF')
    guard((await readHead(root,a.project_id)).doc,a)
    const cached=rendered?.ticket===ticket&&rendered.sha256===sha256?rendered.pages:null
    if(action==='preview'||action==='download'){
      check(browser,'WORKSPACE_ONLY')
      if(action==='download'){
        check(current.confirmed&&safe(current.confirmation),'CONFIRMATION_REQUIRED')
        const saved=await get(join(dir,digest(current.confirmation)+'.confirmation'))
        check(saved.ticket===ticket&&saved.sha256===sha256&&saved.binding===binding,'STALE_CONFIRMATION')
      }else{
        const {auditBook}=await import('./read-book.mjs')
        const pages=cached??[]
        if(!cached)await auditBook(bytes,audit.input,(_,image)=>pages.push(image.toString('base64')),false)
        if(!current.previewed)await put(file,{...current,previewed:true})
        return {pages}
      }
      return {bytes,revision:item.row.revision}
    }
    check(action==='confirm'&&browser&&approved===true&&current.previewed&&safe(a.request_id),'EXPLICIT_REVIEW_REQUIRED')
    const record=join(dir,digest(a.request_id)+'.confirmation')
    if(await exists(record))check(current.confirmation===a.request_id,'REQUEST_ID_CONFLICT')
    const {auditBook}=await import('./read-book.mjs')
    if(!cached)await auditBook(bytes,audit.input,null,false)
    const accepted={...current,confirmed:true,confirmation:a.request_id}
    await put(record,accepted)
    await put(file,accepted)
    return {...result,...accepted}
  })
}
export async function reviewState(head,a){
  const fresh=await inspect(head,a)
  const result=summary(fresh)
  return {...result,pdf:await candidate(head,fresh)}
}
async function candidate(head,fresh){
  const dir=join(head.base,'drawings')
  if(!await exists(dir))return null
  await directory(dir)
  const path=join(dir,'current.json')
  if(!await exists(path))return null
  const current=await get(path)
  if(current.revision!==head.doc.revision)return null
  return !fresh.blockers.length&&current.binding===fresh.binding?current:null
}
