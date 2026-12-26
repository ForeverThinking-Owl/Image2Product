import {reverse,designLimit,authorization,notes,requestEffects,revisedLimits,pageChanges,judgment,checkIdentity,checkMatches,faceSpan,feedback} from './revision.mjs'
import {readFileSync} from 'node:fs'
import {bindStock,validateLocks} from './source-binding.mjs'
import {casework,evaluateCasework} from './casework.mjs'
import {pairSpec} from './pair.mjs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readdir,rename,rm,lstat} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {read,readHead,readHistory,directory,writeNew} from './store.mjs'
import {requireValue as check} from './dimensions.mjs'
import {compute} from './dispatch.mjs'
import {execute} from './execute.mjs'
import {analyze} from './panel.mjs'
import {artifacts,panelBodies,hash,bounds} from './cad.mjs'

// No local paths, attachments, transcripts or credentials in nested open records.
export function clean(v,keys=[]){
  if(typeof v==='string')return !/^(?:data:|file:|[a-z]:[\\/]|\/|~\/|\\\\)/i.test(v)&&v.length<=8192
  if(!v||typeof v!=='object')return true
  return Object.entries(v).every(([k,item])=>{
    if(keys.length===5&&keys[0]==='rebuild'&&['inputs','changes'].includes(keys[1])&&keys[2]==='parts'&&keys[4]==='profile'&&k==='path'){
      return Array.isArray(item)&&item.length>=7&&item.length<=49&&item.length%3===1&&
        item.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=1))
    }
    return !/(?:^|_)(?:image_path|path|file|files|base64|attachment|messages|conversation|history|password|token|secret|api_key)(?:_|$)/i.test(k)&&clean(item,[...keys,k])
  })
}

const encode=v=>Buffer.from(JSON.stringify(v))
const digest=v=>hash(encode(v))
export const drawingRules=digest(['revision','source-binding','profile-plan','profile-assembly','profile-book','casework','case-book','book','pair','pair-book','read-book','sheet','solid-worker','joints','journal','handoff','dispatch','dimensions','panel','cad','mechanics','structure','assembly','spatial','solid','execute','compute-worker','import','review','pdf-deps'].map(k=>
  hash(readFileSync(new URL('./'+k+'.mjs',import.meta.url)))).concat(hash(readFileSync(new URL('../i2p_domain/supply_catalog.json',import.meta.url)))))
const safe=k=>typeof k==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,90}$/.test(k)&&!k.endsWith('.')&&!/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(k)
const guard=(doc,a)=>check(doc.project_id===a.project_id&&doc.revision===a.expected_revision&&(doc.head??'')===a.expected_revision_sha256,'STALE_REVISION')
export async function atomic(file,bytes){
  const tmp=file+'.'+randomUUID()
  try{await writeNew(tmp,bytes);await rename(tmp,file)}finally{await rm(tmp,{force:true})}
}
export async function locked(root,id,work){
  const {base}=await readHead(root,id)
  // An OS-owned exclusive transaction is released on process termination.
  const {DatabaseSync}=await import('node:sqlite')
  const file=join(base,'writer.sqlite')
  const info=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
  check(!info||info.isFile()&&info.nlink===1,'INVALID_LOCK')
  const db=new DatabaseSync(file)
  try{
    for(let n=0;;n++){
      try{db.exec('BEGIN IMMEDIATE');break}
      catch(e){if(e.errcode!==5||n>=500)throw Error('PROJECT_BUSY');await delay(30)}
    }
    return await work(await readHead(root,id))
  }finally{db.close()}
}
async function bytesAt(item,key){
  check(/^(design|outputs|assets)\/[^/]+$/.test(key)&&safe(key.split('/')[1])&&Object.hasOwn(item.row.files,key),'INVALID_SNAPSHOT_PATH')
  await directory(join(item.dir,key.split('/')[0]))
  return read(join(item.dir,key),96*1024**2,item.row.files[key])
}
export async function snapshot(item){
  if(!item||item.row.engine!=='native/1')return null
  const data=JSON.parse(await bytesAt(item,'design/model.json'))
  check(data.inputs&&data.method,'INVALID_MODEL')
  return data
}
function resume(doc){
  return {project_id:doc.project_id,expected_revision:doc.revision,expected_revision_sha256:doc.head??''}
}
export async function describe(head,history=false){
  const {doc,folder}=head
  const rows=await readHistory(head)
  const current=rows[0],data=await snapshot(current)
  const base={ok:true,execution:'local',project_id:doc.project_id,folder,brief:doc.brief,revision:doc.revision,
    revision_sha256:doc.head,guide:{resume:resume(doc)},production_release:'NONE'}
  if(history)base.history=rows.map(({row,pin})=>({revision:row.revision,revision_sha256:pin,method:row.method,changes:row.changes}))
  if(!data)return {...base,engineering_status:'NOT_EVALUATED',review_state:current?'HISTORICAL_READ_ONLY':'AWAITING_MODEL'}
  const {row,dir}=current
  return {...base,design:join(folder,'design'),assets:join(folder,'assets'),outputs:join(folder,'outputs'),
    requirements:data.requirements,undo_chain:data.undo_chain,request_status:data.request_status,feedback:feedback(data),notes:(data.notes??[]).map(n=>({...n,recorded_at:rows.find(r=>r.row.revision===n.revision)?.row.created})),updated:row.created,
    source_type:data.source_type??'unknown',model:join(dir,'outputs','model.glb'),source:join(dir,'design','model.json'),observed:row.observed,changes:row.changes,
    adaptation:data.assembly?.adaptation,selection:data.selection,supply:data.assembly?.supply,assembly_path:data.assembly?.path,
    openings:data.assembly?.cells?.map(({id,span,height,result,support})=>({id,span,height,support,deflection_mm:result.max_deflection_mm})),
    clear_heights_mm:data.assembly?.openings,
    levels_mm:data.assembly?.boards.filter(p=>p.role==='divider').map(p=>p.origin_mm[2]),
    method:data.method,inputs:data.inputs,fabrication:data.fabrication,source_link:data.source_link,locks:data.locks,drawing_pages:data.pages,review_state:'REVIEW',engineering_status:data.status,blockers:data.blockers,
    restored_from:row.restored_from,reference_sha256:data.reference_sha256,protected:data.protected,
    interfaces:data.interfaces,parts:Object.keys(data.parts),calculations:data.bindings.length,operations:data.operations.length}
}
function merge(old,patch){
  check(patch&&typeof patch==='object'&&!Array.isArray(patch),'INVALID_EDIT')
  const copy=structuredClone(old)
  for(const [k,v] of Object.entries(patch)){
    check(Object.hasOwn(copy,k)&&!['__proto__','constructor','prototype'].includes(k),'UNKNOWN_EDIT_TARGET '+k)
    copy[k]=v&&typeof v==='object'&&!Array.isArray(v)?merge(copy[k],v):v
  }
  return copy
}
function changes(old,data){
  const before=old?.parts??{},after=data.parts
  const keys=new Set([...Object.keys(before),...Object.keys(after)])
  const parts=[...keys].filter(k=>digest(before[k]??null)!==digest(after[k]??null))
  const previous=new Map((old?.operations??[]).map(op=>[op.id,op]))
  const affected=data.operations.filter(op=>op.part_ids.some(k=>parts.includes(k))||digest(op)!==digest(previous.get(op.id)??null)).map(r=>r.id)
  const metrics=d=>d&&({operations:d.operations.length,applications:d.bindings.length,openings:d.assembly?.cells?.map(c=>[c.id,c.span,c.height,c.result.max_deflection_mm]),spans:Object.fromEntries(
    Object.entries(d.ir?.loads??{}).map(([id,r])=>[id,{span_mm:r.nominal_span_mm??r.inputs.span_mm,deflection_mm:r.result?.max_deflection_mm}]))})
  const joints=d=>d?.ir?.connections??d?.inputs.connections??{}
  const prev=joints(old),now=joints(data)
  const targets=new Set([...new Set([...Object.keys(prev),...Object.keys(now)])].filter(id=>
    digest(prev[id]??null)!==digest(now[id]??null)||(now[id]?.parts??[]).some(p=>parts.includes(p))))
  const next=new Set(data.operations.map(op=>op.id))
  for(const k of previous.keys())if(!next.has(k))affected.push(k)
  for(const op of data.operations)if(targets.has(op.values.joint)&&!affected.includes(op.id))affected.push(op.id)
  const removed_operations=[...previous.keys()].filter(k=>!next.has(k))
  const changed_connections=[...targets].filter(k=>digest(prev[k]??null)!==digest(now[k]??null))
  const fields=(a={},b={})=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>digest(a[k]??null)!==digest(b[k]??null))
  const stock=d=>d?.fabrication?.measured_stock??{}
  const stock_changes=fields(stock(old),stock(data)).map(id=>({id,before:stock(old)[id],after:stock(data)[id]}))
  const changed_fields=old?[...fields(old.inputs,data.inputs),...fields(old.fabrication,data.fabrication).map(k=>'fabrication.'+k)]:[]
  const fits=d=>new Map((d?.operations??[]).filter(o=>o.values?.joint&&o.values.point).map(o=>[o.values.joint,o.values]))
  const positions=d=>new Map([...Array.from(fits(d),([id,v])=>[id,v.point]),...(d?.interfaces??[]).filter(j=>j.point_mm).map(j=>[j.id,j.point_mm])])
  const from=positions(old),to=positions(data)
  const moved_connections=[...to].filter(([id,p])=>from.has(id)&&digest(from.get(id))!==digest(p)).map(([id,point])=>({id,from:from.get(id),to:point}))
  const specs=d=>new Map([...Array.from(fits(d),([id,v])=>[id,v.spec]),...(d?.assembly?.interfaces??[]).map(j=>[j.id,{parts:j.parts,hardware:d.fabrication.hardware[j.hardware]}])])
  const previousSpecs=specs(old)
  const changed_specs=[...specs(data)].filter(([id,s])=>previousSpecs.has(id)&&digest(s)!==digest(previousSpecs.get(id))).map(([id])=>id)
  return {stock_changes,changed_fields,moved_connections,changed_specs,parts,removed_operations,changed_connections,fabrication_changed:digest(old?.fabrication??null)!==digest(data.fabrication??null),connections:[...targets],operations:affected,before:metrics(old),after:metrics(data),previous_dimensions_mm:old?.dimensions_mm,dimensions_mm:data.dimensions_mm,
    invalidated:['evidence','picks','drawings','approval'],recalculation:'FULL'}
}
async function derive(head,rows,a,signal){
  const current=rows[0],old=await snapshot(current)
  if(current)for(const k of Object.keys(current.row.files))await bytesAt(current,k)
  const basis=a.restore_revision?rows.find(r=>r.row.revision===a.restore_revision):current
  const prior=basis===current?old:await snapshot(basis)
  if(a.restore_revision)check(prior,'UNSUPPORTED_RESTORE')
  const files={}
  let engineered=a.design_result?.engineering
  if(engineered?.recipe_name!==undefined){
    const {recipe_name:file,sha256}=engineered
    check(Object.keys(engineered).length===2&&safe(file)&&file.endsWith('.json')&&/^[a-f0-9]{64}$/.test(sha256),'PIN_RECIPE_JSON')
    const raw=await read(join(await directory(join(head.folder,'design')),file),900000,sha256)
    files['design/host-recipe.bin']=raw
    try{engineered=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))}catch{throw Error('INVALID_RECIPE_JSON')}
    check(engineered?.method&&engineered.inputs&&!engineered.assets&&clean(engineered),'ENGINEERING_RECIPE_REQUIRED')
  }
  if(engineered)check(!['promote','confirm_limit','revise_check','adapt','undo_revision'].some(k=>Object.hasOwn(engineered,k)),'USE_PREVIEWED_REBUILD')
  const undo=a.rebuild?.undo_revision
  let reversed,undo_chain
  if(undo!==undefined){
    check(Number.isInteger(undo)&&undo>1&&undo<=head.doc.revision&&Object.keys(a.rebuild).length===1,'INVALID_UNDO')
    const at=head.doc.revision-undo
    const target=await snapshot(rows[at])
    reversed=reverse(await snapshot(rows[at+1]),target,old,undo)
    undo_chain=[undo,...(target.undo_chain??(target.undo_revision?[target.undo_revision]:[]))]
  }
  const recipe=reversed??(engineered?{...engineered,assets:a.design_result.assets?.length?a.design_result.assets:null}:a.design_result?{method:'host.model',inputs:a.design_result,assets:a.design_result.assets?.length?a.design_result.assets:null}:a.rebuild??{})
  check(Object.keys(recipe).every(k=>['method','inputs','changes','assets','protected','fabrication','locks','adapt','selection','notes','confirm_limit','revise_check','request_updates','promote'].includes(k)),'UNSUPPORTED_REBUILD_FIELD')
  if(!a.restore_revision)check(Number(!!recipe.inputs)+Number(!!recipe.changes)+Number(!!recipe.adapt)===1,'USE_INPUTS_OR_CHANGES')
  if(recipe.adapt)check(!recipe.fabrication&&!recipe.method&&!recipe.assets,'ISOLATE_ADAPTATION')
  const proposal=recipe.adapt?(await import('./profile-plan.mjs')).adaptOpening(prior,recipe.adapt):null
  if(engineered)check(['panel.analyze','profile.design'].includes(engineered.method)&&engineered.inputs,'ENGINEERING_RECIPE_REQUIRED')
  const method=recipe.method??prior?.method
  check((['panel.analyze','profile.design'].includes(method)||method==='host.model'&&(a.design_result||a.restore_revision))&&(!recipe.changes||prior?.method===method),'INVALID_REBUILD_METHOD')
  const inputs=proposal?proposal.inputs:recipe.changes?merge(prior.inputs,recipe.changes):recipe.inputs??prior.inputs
  check(encode(inputs).length<900000,'INPUT_LIMIT')
  let reference_sha256=null
  if(recipe.assets){
    check(Array.isArray(recipe.assets)&&recipe.assets.length===1&&safe(recipe.assets[0]),'ONE_REFERENCE_REQUIRED')
    const bytes=await read(join(await directory(join(head.folder,'assets')),recipe.assets[0]),12*1024**2)
    check(bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'||bytes.subarray(0,3).toString('hex')==='ffd8ff','INVALID_REFERENCE')
    files['assets/reference.bin']=bytes
    reference_sha256=hash(bytes)
  }else if(prior?.reference_sha256){
    const bytes=await bytesAt(basis,'assets/reference.bin')
    check(hash(bytes)===prior.reference_sha256,'REFERENCE_CHANGED')
    files['assets/reference.bin']=bytes
    reference_sha256=prior.reference_sha256
  }
  if(old?.reference_sha256)check(old.reference_sha256===reference_sha256,'PROTECTED_REFERENCE')
  let job=inputs,bindings=[],operations=[],blockers=[],ir
  let fabrication=recipe.fabrication??prior?.fabrication
  if(fabrication?.measured_stock!==undefined)check(fabrication.scope==='OPEN_CASEWORK','UNSUPPORTED_MEASURED_STOCK')
  const selection=recipe.selection??prior?.selection
  if(recipe.fabrication&&prior?.fabrication&&!a.restore_revision){
    for(const id of Object.keys(prior.fabrication.outlines??{}))
      check(Object.hasOwn(fabrication.outlines??{},id),'PROFILE_REMOVAL_REQUIRES_REDESIGN')
  }
  let stage,assembly,profiles
  const profiled=fabrication?.scope==='PROFILE_ASSEMBLY'
  let promotion
  if(recipe.promote!==undefined){
    const map=recipe.promote
    check(prior?.fabrication?.scope==='PROFILE_PROPOSAL'&&profiled&&recipe.inputs&&recipe.fabrication&&
      map&&typeof map==='object'&&!Array.isArray(map),'INVALID_PROMOTION')
    const ids=Object.keys(prior.parts),mapped=Object.values(map)
    check(ids.length===mapped.length&&new Set(mapped).size===ids.length&&ids.every(id=>Object.hasOwn(map,id)&&
      typeof map[id]==='string'&&Object.hasOwn(inputs.panels??{},map[id])),'INCOMPLETE_PART_MAPPING')
    promotion={from:prior.fabrication.support,mapping:map,added:Object.keys(inputs.panels).filter(id=>!mapped.includes(id)),
      prior_revision:head.doc.revision,reference_sha256}
  }
  if(prior?.fabrication&&!a.restore_revision&&!promotion)check(prior.fabrication.scope===fabrication.scope,'SCOPE_MISMATCH')
  if(selection||proposal)check(profiled,'PROFILE_PLAN_REQUIRED')
  if(profiled){
    check(method==='profile.design','FABRICATION_METHOD_MISMATCH')
    if(!a.restore_revision&&!promotion&&prior?.fabrication&&['material','density_kg_m3','elastic_modulus_MPa','thickness_mm'].some(k=>prior.fabrication[k]!==fabrication[k]))
      check(prior.fabrication.basis!==fabrication.basis,'REFRESH_MATERIAL_BASIS')
    profiles=await import('./profile-assembly.mjs')
    if(selection){
      const result=(await import('./profile-plan.mjs')).selectSupply(inputs,fabrication,selection,profiles.profileAssembly)
      stage=result.stage
      fabrication=result.fabrication
      stage.supply=result.supply
    }else stage=profiles.profileAssembly(inputs,fabrication)
    stage.adaptation=proposal?.record??(a.restore_revision?prior.assembly?.adaptation:undefined)
    if(proposal){
      for(const prev of prior.assembly.cells){
        const cell=stage.cells.find(c=>c.id===prev.id)
        check(cell?.span===prev.span&&Math.abs(cell.height-(prev.id===recipe.adapt.opening?proposal.record.target_mm:prev.height))<1e-6,'OPENING_REDESIGN_MISMATCH')
      }
    }
    ;({ir,bindings,operations,job}=stage)
    if(old?.assembly?.cells)validateLocks(old,{assembly:stage,parts:job.parts,dimensions_mm:old.dimensions_mm,inputs})
  }else if(fabrication?.scope==='PROFILE_PROPOSAL'){
    check(method==='profile.design'&&!engineered,'PROFILE_PROPOSAL_ONLY')
    ;({job,ir,operations,blockers}=(await import('./profile-assembly.mjs')).proposal(inputs,fabrication))
  }else if(fabrication){
    check(method==='panel.analyze','FABRICATION_METHOD_MISMATCH')
    if(!a.restore_revision&&prior?.fabrication&&['material','density_kg_m3','elastic_modulus_MPa','thickness_mm'].some(k=>prior.inputs[k]!==inputs[k]))
      check(recipe.fabrication&&digest(fabrication.basis)!==digest(prior.fabrication.basis),'REFRESH_MATERIAL_BASIS')
    if(!a.restore_revision)for(const id of Object.keys(old?.fabrication?.measured_stock??{}))
      check(fabrication.measured_stock?.[id],'MEASUREMENT_DROPPED '+id)
    stage=casework(inputs,fabrication)
    ir=stage.ir;bindings=stage.bindings;operations=stage.operations;job=stage.job
  }else if(method==='panel.analyze'){
    const p=analyze(inputs,compute)
    ir=p.ir;bindings=p.bindings;operations=ir.operations;blockers=p.summary.blockers
    job={parts:panelBodies(ir)}
  }
  let source_link=prior?.source_link
  if(engineered){
    const captured=await (await import('./import.mjs')).captureModel(head,a.design_result,files)
    source_link=bindStock(captured,job.parts,files,stage?.rings)
    source_link.linked_revision=head.doc.revision+1
  }else if(source_link){
    // Keep the captured source even after a parametric edit. Never label a derived part as a new mesh match.
    for(const [key,pin] of Object.entries(source_link.files)){
      const raw=await bytesAt(basis,key)
      check(hash(raw)===pin,'SOURCE_LINK_MISMATCH')
      files[key]=raw
    }
  }
  if(source_link){
    const ancestry={...source_link.ancestry}
    if(proposal){
      const {parent,children}=proposal.record
      for(const id of children)ancestry[id]=ancestry[parent]??parent
      delete ancestry[parent]
    }
    const ids=Object.keys(job.parts??{})
    check(Object.keys(ancestry).every(id=>ids.includes(id))&&ids.every(id=>!Object.values(ancestry).includes(id)),'RELINK_REQUIRED')
    const mapped=new Set(ids.map(id=>ancestry[id]??id))
    check(mapped.size===Object.keys(source_link.links).length&&[...mapped].every(id=>Object.hasOwn(source_link.links,id)),'RELINK_REQUIRED')
    source_link={...source_link,ancestry,derived:ids.filter(id=>ancestry[id]||source_link.links[id].stock_sha256!==digest(job.parts[id])||
      source_link.links[id].through_sha256!==(stage?.rings?.[id]?digest(stage.rings[id]):undefined))}
  }
  signal?.throwIfAborted()
  const imported=method==='host.model'
  if(imported)blockers.push({metric:'HOST_MODEL_GEOMETRY_ONLY',status:'INCOMPLETE'})
  const cad=imported?await (await import('./import.mjs')).captureModel(head,inputs,files,a.restore_revision?key=>bytesAt(basis,key):null):await artifacts(method==='panel.analyze'?'cad.profile':method,job,signal,profiled)
  const {parts,result}=cad
  if(stage){
    const evaluated=(profiled?profiles.evaluateProfiles:evaluateCasework)(stage,inputs,fabrication,cad)
    assembly=evaluated.drawing
    blockers=evaluated.blockers
  }
  if(result.failed_connections?.length)blockers.push(...result.failed_connections)
  if(result.report.collisions.length)blockers.push(...result.report.collisions)
  if(method==='profile.design'&&!fabrication){
    for(const p of Object.values(parts))for(const op of [...(p.holes??[]),...(p.machining??[])])
      operations.push({id:p.id+'.'+operations.length,part_ids:[p.id],values:op})
    if((Object.keys(parts).length!==1||inputs.connections&&Object.keys(inputs.connections).length)&&!pairSpec({inputs,parts,interfaces:result.report.interfaces}))
      blockers.push({metric:'assembly_and_process_evidence',status:'INCOMPLETE'})
  }
  const protectedIds=[...new Set([...(old?.protected??[]),...(recipe.protected??prior?.protected??[])])]
  for(const id of protectedIds){
    check(Object.hasOwn(parts,id),'PROTECTED_PART_MISSING')
    if(old?.protected.includes(id))check(digest(parts[id])===digest(old.parts[id]),'PROTECTED_PART_CHANGED '+id)
  }
  const limits=Object.values(result.measurements).map(p=>p.bounds_mm)
  const dimensions_mm=[0,1,2].map(i=>Math.max(...limits.map(b=>b[i+3]))-Math.min(...limits.map(b=>b[i])))
  const mapping=promotion?.mapping??prior?.promotion_mapping
  let remap=promotion?.mapping
  if(a.restore_revision&&old.fabrication?.scope!==prior.fabrication?.scope&&
     [old.fabrication?.scope,prior.fabrication?.scope].includes('PROFILE_PROPOSAL')){
    remap=profiled?mapping:old.promotion_mapping&&Object.fromEntries(Object.entries(old.promotion_mapping).map(([a,b])=>[b,a]))
    check(remap,'RESTORE_REBIND_REQUIRED')
  }
  const active=old?.notes?.filter(n=>!(
    (undo===n.revision||a.restore_revision&&n.revision>a.restore_revision)&&n.kind==='intent'&&!n.supersedes))
    .map(n=>remap&&Object.hasOwn(remap,n.target)?{...n,target:remap[n.target]}:n)
  const memo=notes({notes:active},recipe.notes,parts,head.doc.revision+1)
  const data={notes:memo,undo_chain,undo_revision:undo,source_type:prior?.source_type??head.doc.source_type??'unknown',method,inputs,fabrication,selection,assembly,parts,interfaces:result.report.interfaces,bindings,operations,blockers,ir,dimensions_mm,measurements:result.measurements,
    reference_sha256,protected:protectedIds,status:result.report.collisions.length||result.failed_connections?.length?'FAIL':ir?.engineering_status??(blockers.length?'INCOMPLETE':'GEOMETRY_CHECKED')}
  if(proposal)check(dimensions_mm.every((x,i)=>Math.abs(x-prior.dimensions_mm[i])<.00001),'ENVELOPE_CHANGED')
  const constraint=designLimit(old,data,recipe.confirm_limit,head.doc.revision+1)
  if(constraint?.blocked){
    data.requirements=old.requirements
    data.blockers.push({metric:'LIMIT_APPROVAL_REQUIRED',target:'deflection_limit_mm',status:'FAIL',limit:constraint.prior.value,proposed:constraint.proposed,unit:'mm'})
    data.status='FAIL'
  }else if(constraint)data.requirements={deflection_limit_mm:constraint}
  data.promotion_mapping=mapping
  if(fabrication?.scope==='OPEN_CASEWORK'&&fabrication.levels_mm&&prior?.assembly){
    data.automatic_levels=prior.automatic_levels??(!prior.fabrication.levels_mm?
      prior.assembly.boards.filter(p=>p.role==='divider').map(p=>p.origin_mm[2]):undefined)
  }
  data.request_status=await resolveRequests(head,rows,old,recipe.request_updates,memo)
  data.source_link=source_link
  data.locks=validateLocks(old,data,recipe.locks??prior?.locks)
  const previousEvidence=current&&join(head.base,'evidence-'+current.pin)
  const oldSlots=previousEvidence?await readdir(previousEvidence).catch(e=>{if(e.code==='ENOENT')return [];throw e}):[]
  const required=new Set(old?.required_slots??[])
  const requirements=structuredClone(old?.required_checks??{})
  // Older snapshots stored slot names only. Recover identity from pinned evidence, never from a new submission.
  const missing=new Set([...required].filter(slot=>!requirements[slot]?.limits))
  for(const row of rows.slice(1)){
    if(!missing.size)break
    const dir=join(head.base,'evidence-'+row.pin)
    const names=await readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e})
    for(const slot of missing){
      if(!safe(slot)||!names.includes(slot+'.json'))continue
      await directory(dir)
      const {id,...r}=JSON.parse(await read(join(dir,slot+'.json'),4*1024**2))
      check(id===digest(r)&&r.slot===slot&&r.revision_sha256===row.pin,'INVALID_EVIDENCE')
      if(judgment(r.receipt,r.criterion).status==='MEASUREMENT')continue
      const existing=requirements[slot]
      if(existing&&id!==existing.record_id)continue
      requirements[slot]=existing?{...existing,limits:checkIdentity(r).limits}:{...checkIdentity(r),record_id:id}
      missing.delete(slot)
    }
  }
  let priorCheck
  for(const file of oldSlots.filter(k=>k.endsWith('.json'))){
    const {id,...record}=JSON.parse(await read(join(previousEvidence,file),4*1024**2))
    check(id===digest(record)&&file===record.slot+'.json'&&record.revision_sha256===current.pin,'INVALID_EVIDENCE')
    if(judgment(record.receipt,record.criterion).status!=='MEASUREMENT'){
      check(checkMatches(requirements[record.slot],record),'CHECK_IDENTITY_CONFLICT')
      requirements[record.slot]={...checkIdentity(record),record_id:id}
      required.add(record.slot)
      if(recipe.revise_check?.slot===record.slot)priorCheck=record
    }
  }
  if(remap){
    const map=id=>Object.hasOwn(remap,id)?remap[id]:id
    for(const req of Object.values(requirements)){
      req.targets=req.targets.map(map)
      req.refs=req.refs.map(([type,id])=>[type,type==='part'?map(id):id]).sort()
      for(const binding of Object.values(req.bindings)){
        if(binding.mesh)binding.mesh=map(binding.mesh)
        if(binding.picks)binding.picks=binding.picks.map(map)
        if(binding.from)for(const endpoint of [binding.from,binding.to])endpoint.mesh=map(endpoint.mesh)
      }
    }
  }
  data.required_slots=[...required]
  if(remap)for(const req of Object.values(requirements))
    check(req.targets.every(id=>id==='model'||Object.hasOwn(parts,id))&&req.refs.every(([type,id])=>type!=='part'||Object.hasOwn(parts,id)),'RESTORE_REBIND_REQUIRED')
  if(recipe.revise_check){
    const {slot,previous_id,criterion,limits,reason,approved}=recipe.revise_check
    check(priorCheck&&requirements[slot]?.record_id===previous_id&&typeof reason==='string'&&reason.trim()&&reason.length<=240&&
      (criterion!==undefined)!==(limits!==undefined),'INVALID_CHECK_REVISION')
    if(limits!==undefined)check(approved===true,'LIMIT_APPROVAL_REQUIRED')
    const change={slot,previous_id,reason,previous_revision_sha256:current.pin,
      ...authorization(recipe.revise_check,memo,head.doc.revision+1)}
    if(limits!==undefined){
      const delta=revisedLimits(priorCheck,limits,approved)
      const trial=await execute('i2p_compute',{method:priorCheck.receipt.algorithm,inputs:{...priorCheck.inputs,...limits}},signal)
      check(trial?.ok,'INVALID_LIMIT_CHANGE')
      data.check_change={...change,...delta}
      requirements[slot]={...requirements[slot],limits:delta.to}
    }else{
      check(priorCheck.criterion&&criterion,'INVALID_CHECK_REVISION')
      judgment(priorCheck.receipt,criterion)
      data.check_change={...change,unit:'mm',targets:priorCheck.targets,from:priorCheck.criterion,to:criterion}
      requirements[slot]={...requirements[slot],criterion}
    }
  }
  data.required_checks=requirements
  const diff=changes(old,data)
  requestEffects(data.request_status,prior,head.doc.revision+1,undo,a.restore_revision,diff.changed_fields.length>0||diff.parts.length>0,undo_chain)
  if(undo_chain)diff.undo_chain=undo_chain
  if(constraint&&constraint!==old?.requirements?.deflection_limit_mm)
    diff.limit_change={from:old?.requirements?.deflection_limit_mm,to:constraint}
  if(promotion)diff.promotion={...promotion,invalidated_slots:oldSlots.filter(k=>k.endsWith('.json')).map(k=>k.slice(0,-5))}
  if(data.check_change)diff.check_change=data.check_change
  if(recipe.request_updates)diff.request_updates=recipe.request_updates
  if(assembly){
    const {pageMap}=profiled?await import('./profile-book.mjs'):await import('./case-book.mjs')
    data.drawing_rules=drawingRules
    data.pages=pageMap(assembly)
    diff.page_changes=pageChanges(old,data,diff)
    diff.pages=data.pages.filter(p=>p.parts.length>1||p.parts.some(id=>diff.parts.includes(id))||diff.fabrication_changed).map(p=>p.page)
    const sameEnvelope=old&&digest(data.dimensions_mm)===digest(old.dimensions_mm)
    data.delta=a.restore_revision?'恢复 R'+a.restore_revision:!old?'初版':profiled?'R'+head.doc.revision+'    关联变更 '+diff.parts.length+' 件    接头 '+diff.connections.length+' 组':sameEnvelope?'外包尺寸不变    '+(diff.parts.filter(id=>!id.startsWith('Pin_')).join(' ')||'复核输入与工艺'):old.assembly?
      'R'+head.doc.revision+'    '+old.dimensions_mm.map(x=>+x.toFixed(3)).join(' × ')+' → '+[inputs.width_mm,inputs.depth_mm,inputs.height_mm].join(' × '):'工程关联'
  }
  if(a.restore_revision)check(digest(prior.parts)===digest(parts)&&prior.reference_sha256===reference_sha256,'RESTORE_MISMATCH')
  files['design/model.json']=encode(data)
  if(!imported)files['outputs/assembly.step']=cad.files['assembly.step']
  files['outputs/model.glb']=cad.files['model.glb']
  files['outputs/geometry.json']=encode(result)
  return {data,files,diff,restored_from:a.restore_revision}
}
export async function mutate(root,a,signal,{preview=false,previewHash,captureDelivery}={}){
  check(safe(a.request_id)&&Number(!!a.design_result)+Number(!!a.rebuild)+Number(!!a.restore_revision)===1,'REQUEST_AND_SINGLE_EDIT_REQUIRED')
  check(Object.keys(a).every(k=>['request_id','project_id','expected_revision','expected_revision_sha256','design_result','rebuild','restore_revision'].includes(k)),'UNSUPPORTED_EDIT_FIELD')
  return locked(root,a.project_id,async head=>{
    const {doc,base}=head
    const rows=await readHistory(head)
    const duplicate=rows.find(r=>r.row.request_id===a.request_id)
    if(duplicate){
      check(!preview,'REQUEST_ID_CONFLICT')
      check(duplicate.row.request_sha256===digest(a),'REQUEST_ID_CONFLICT')
      return {...await describe(head),replayed_revision:duplicate.row.revision}
    }
    guard(doc,a)
    check(doc.revision<1000,'REVISION_LIMIT')
    if(rows.length)check(rows[0].row.engine==='native/1','HISTORICAL_READ_ONLY')
    if(a.rebuild?.adapt||a.rebuild?.undo_revision||a.rebuild?.promote||a.rebuild?.revise_check||(rows.length&&a.rebuild?.confirm_limit)||a.rebuild?.request_updates?.some?.(r=>r.approved===true))check(preview||previewHash,'PREVIEW_REQUIRED')
    const {files,data,diff,restored_from}=await derive(head,rows,a,signal)
    // Capture under the same project lock as derive and publish. Bind preview to
    // manufacturing metadata as well as geometry, even for color-only edits.
    const delivery=captureDelivery ? await captureDelivery(head,data) : undefined
    if(delivery)files['design/delivery.json']=encode(delivery)
    const pin=digest(delivery ? {request:a,data,delivery} : {request:a,data})
    if(preview)return {ok:true,preview_sha256:pin,feedback:feedback(data),required_slots:data.required_slots,changes:diff,blockers:data.blockers,status:data.status,
      adaptation:data.assembly?.adaptation,supply:data.assembly?.supply,assembly_path:data.assembly?.path}
    if(data.blockers.some(b=>b.metric==='LIMIT_APPROVAL_REQUIRED'))return {ok:false,error:'LIMIT_APPROVAL_REQUIRED',blockers:data.blockers,guide:{resume:resume(doc)}}
    if(data.assembly&&data.blockers.length)return {ok:false,error:'CASEWORK_REVIEW_FAILED',blockers:data.blockers,guide:{resume:resume(doc)}}
    if(previewHash!==undefined)check(previewHash===pin,'PREVIEW_CHANGED')
    const history=await directory(join(base,'history'))
    const stage=await mkdtemp(join(history,'.write-'))
    try{
      const previewPage=Buffer.from('<!doctype html><meta charset="utf-8"><title>Image2Product</title><p>Open this revision from the local Image2Product workspace.</p>')
      const row={engine:'native/1',project_id:doc.project_id,revision:doc.revision+1,previous:doc.head,created:new Date().toISOString(),
        method:data.method,tool:'Image2Product',unit:'m',model:'model.glb',source:'model.json',note:'',changes:diff,restored_from,
        request_id:a.request_id,request_sha256:digest(a),files:{},preview_sha256:hash(previewPage),observed:{dimensions_mm:data.dimensions_mm}}
      for(const folder of ['assets','design','outputs'])await mkdir(join(stage,folder))
      for(const [key,value] of Object.entries(files)){
        await writeNew(join(stage,key),value)
        row.files[key]=hash(value)
      }
      const raw=encode(row),id=hash(raw)
      await writeNew(join(stage,'preview.html'),previewPage)
      await writeNew(join(stage,'manifest.json'),raw)
      signal?.throwIfAborted()
      guard((await readHead(root,doc.project_id)).doc,a)
      await rename(stage,join(history,id))
      await atomic(join(base,'project.json'),encode({...doc,head:id,revision:row.revision}))
      return describe(await readHead(root,doc.project_id))
    }finally{await rm(stage,{recursive:true,force:true})}
  })
}
export async function recent(root){
  const items=[]
  for(const id of await readdir(root)){
    if(!/^[a-f0-9]{32}$/.test(id))continue
    try{
      const head=await readHead(root,id),{doc}=head
      const [last]=await readHistory(head)
      items.push({project_id:id,brief:doc.brief,revision:doc.revision,created:doc.created,updated:last?.row.created??doc.created,
        revision_sha256:doc.head,dimensions_mm:last?.row.observed?.dimensions_mm})
    }catch{items.push({project_id:id,brief:'Unreadable project',damaged:true})}
  }
  return items.sort((a,b)=>String(b.updated).localeCompare(String(a.updated)))
}
export async function pinned(head,a){
  guard(head.doc,a)
  const rows=await readHistory(head),item=rows[0],data=await snapshot(item)
  check(data,'CAPTURE_A_MODEL_FIRST')
  return {item,data,rows}
}
export async function evidence(root,a,signal){
  return locked(root,a.project_id,async head=>{
    const {item,data}=await pinned(head,a)
    const dir=join(head.base,'evidence-'+item.pin)
    await mkdir(dir,{recursive:true});await directory(dir)
    const list=async()=>Promise.all((await readdir(dir)).filter(k=>k.endsWith('.json')).map(async k=>JSON.parse(await read(join(dir,k),4*1024**2))))

    if(a.action!=='list')check(safe(a.slot)&&!Object.hasOwn(Object.prototype,a.slot),'INVALID_SLOT')
    const name=join(dir,a.slot+'.json')
    const records=await list()
    for(const {id,...body} of records)check(body.revision_sha256===item.pin&&digest(body)===id,'INVALID_EVIDENCE')
    const byId=new Map(records.map(r=>[r.id,r]))
    function stale(r,stack=new Set()){
      if(r.stale!==undefined)return r.stale
      if(stack.has(r.id))return true
      stack.add(r.id)
      const result=r.dependencies.some(ref=>ref.type==='slot'&&(!byId.has(ref.digest)||stale(byId.get(ref.digest),stack)))
      stack.delete(r.id)
      return r.stale=result
    }
    for(const r of records)stale(r)
    if(a.action==='list')return {ok:true,records}
    check(!records.some(r=>r.slot!==a.slot&&r.slot.toLowerCase()===a.slot.toLowerCase()),'SLOT_CONFLICT')
    const previous=records.find(r=>r.slot===a.slot)
    if(a.action==='get'){check(previous,'UNKNOWN_SLOT');return {ok:true,record:previous}}
    check(a.action==='save'&&previous?.id===a.previous_id,'SLOT_CONFLICT')
    check(Array.isArray(a.targets)&&a.targets.length&&a.targets.every(k=>k==='model'||Object.hasOwn(data.parts,k)),'UNKNOWN_TARGET')
    const inputs={...a.inputs},origins={...a.inputs_origin}
    const allowed=['assumption','host_proposal','user_requirement','material_catalog','external_measurement']
    check(Object.keys(inputs).every(k=>allowed.includes(origins[k]))&&Object.keys(origins).every(k=>Object.hasOwn(inputs,k)),'INPUT_SOURCE_REQUIRED')
    const refs=[]
    for(const [field,spec] of Object.entries(a.geometry_inputs??{})){
      check(field.endsWith('_mm')&&!Object.hasOwn(inputs,field),'INVALID_GEOMETRY_BINDING')
      if(spec.from||spec.to){
        check(!spec.mesh&&!spec.picks,'INVALID_FACE_PAIR')
        check(field==='span_mm'&&a.method==='geometry.even_openings'&&inputs.divider_count===0,'USE_SINGLE_FACE_SPAN')
        inputs[field]=faceSpan(data,spec,a.targets)
        refs.push(...a.targets.map(id=>({type:'part',id})))
      }else if(spec.picks){
        const {observe}=await import('./observe.mjs')
        const measured=await observe(head,{...a,observation:{operation:'measure',picks:spec.picks}})
        check(measured.picks.every((p,i)=>p.mesh===spec.picks[i].mesh),'PICK_MESH_MISMATCH')
        inputs[field]=measured.distance_mm
        refs.push(...measured.picks.map(p=>({type:'part',id:p.mesh})))
      }else{
        const i=['x','y','z'].indexOf(spec.axis),p=data.measurements[spec.mesh]
        check(i>=0&&p?.bounds_mm,'INVALID_GEOMETRY_BINDING')
        inputs[field]=p.bounds_mm[i+3]-p.bounds_mm[i]
        refs.push({type:'part',id:spec.mesh})
      }
      origins[field]={kind:'display_geometry',spec}
    }
    const connections=data.ir?.connections??data.inputs.connections??{}
    const valid={part:Object.keys(data.parts),connection:Object.keys(connections),feature:Object.values(data.parts).flatMap(p=>[...(p.features??[]),...(p.holes??[]).map(h=>h.id),...(p.machining??[]).map(h=>p.id+'.'+h.joint)]),
      operation:data.operations.map(p=>p.id),parameter:[...Object.keys(data.inputs),...Object.keys(data.fabrication??{}).map(k=>'fabrication.'+k)]}
    const active=new Set([a.slot]),visited=new Set()
    function validate(ref){
      const {type,id}=ref
      if(type!=='slot'){
        check(Object.hasOwn(valid,type)&&valid[type].includes(id),'DANGLING_REFERENCE')
        return {type,id}
      }
      check(!active.has(id),'DEPENDENCY_CYCLE')
      const parent=records.find(r=>r.slot===id)
      check(parent&&(!ref.digest||ref.digest===parent.id),'STALE_UPSTREAM_RECORD')
      if(!visited.has(id)){
        active.add(id)
        for(const child of parent.dependencies)validate(child)
        active.delete(id)
        visited.add(id)
      }
      return {type,id,digest:parent.id}
    }
    const dependencies=[...refs,...(a.dependencies??[])].map(validate)
    const result=await execute('i2p_compute',{method:a.method,inputs},signal)
    check(result?.ok,'COMPUTE_FAILED')
    const rec={slot:a.slot,targets:a.targets,inputs,origins,dependencies,use:a.use??'operating',revision_sha256:item.pin,receipt:result.receipt}
    const constraint=data.criteria_by_slot?.[a.slot]
    if(constraint)check(digest(constraint.criterion)===digest(a.criterion??null)&&digest(constraint.targets)===digest(a.targets),'CRITERION_CONFLICT')
    if(a.source_ref!==undefined)check(safe(a.source_ref),'INVALID_SOURCE_REF')
    const assessment=judgment(rec.receipt,a.criterion)
    if(assessment.status==='MEASUREMENT')check(!data.required_slots?.includes(a.slot)&&
      (!previous||judgment(previous.receipt,previous.criterion).status==='MEASUREMENT'),'REQUIRED_CHECK_MISSING')
    Object.assign(rec,{criterion:a.criterion,source_ref:a.source_ref,previous_id:previous?.id,assessment})
    const required=data.required_checks?.[a.slot]
    if(previous&&judgment(previous.receipt,previous.criterion).status!=='MEASUREMENT')
      check(checkMatches(checkIdentity(previous),rec),'CHECK_IDENTITY_CONFLICT')
    if(data.required_slots?.includes(a.slot))check(required&&checkMatches(required,rec),'CHECK_IDENTITY_CONFLICT')
    check(encode(rec).length<4*1024**2,'EVIDENCE_LIMIT')
    const record={...rec,id:digest(rec)}
    await atomic(name,encode(record))
    return {ok:true,record}
  })
}
export {bytesAt,resume,guard,digest,safe}


// Requests carry text and identity across revisions, never an actionable old pick.
export async function inbox(head,rows,data){
  const batches=new Set(await readdir(head.base)),pending=[],past=[]
  const closed=data.request_status??{}
  const {shared}=await import('./observe.mjs')
  let selection
  for(const {pin,row} of rows){
    const name='shared-'+pin+'.json'
    if(!batches.has(name))continue
    const batch=await shared(join(head.base,name))
    check(batch?.revision_sha256===pin,'INVALID_SHARED_BATCH')
    const stale=pin!==head.doc.head
    if(stale)past.push(row.revision)
    else selection=batch.mesh
    for(const [index,r] of (batch.requests??[batch]).entries()){
      const id=r.id??pin+'-'+index
      if(!Object.hasOwn(closed,id))pending.push({id,mesh:r.mesh,request:r.request,delivery:r.delivery,revision:row.revision,reselect:stale})
    }
  }
  return {pending_requests:pending.length,pending,selection,previous_request_batches:past}
}
async function resolveRequests(head,rows,old,updates,memo){
  const status=structuredClone(old?.request_status??{})
  if(updates===undefined)return status
  check(old&&Array.isArray(updates)&&updates.length>0&&updates.length<=64,'INVALID_REQUEST_UPDATES')
  const {pending}=await inbox(head,rows,old)
  const ids=new Set(pending.map(p=>p.id))
  for(const update of updates){
    const {id,state,replacement,reason}=update
    check(ids.delete(id)&&['completed','withdrawn','superseded'].includes(state)&&
      typeof reason==='string'&&reason.trim()&&reason.length<=240,'INVALID_REQUEST_UPDATE')
    if(state==='superseded')check(ids.has(replacement)&&!updates.some(u=>u.id===replacement),'INVALID_REPLACEMENT')
    else check(replacement===undefined,'UNEXPECTED_REPLACEMENT')
    const {request,mesh,revision,delivery}=pending.find(p=>p.id===id)
    let release
    if(delivery==='pause'||delivery==='review'){
      check(state!=='superseded','RESOLVE_DELIVERY_HOLD')
      release=authorization(update,memo,head.doc.revision+1)
    }
    status[id]={state,reason,replacement,delivery,release,revision:head.doc.revision+1,request,original_mesh:mesh,requested_at:revision}
  }
  return status
}
// The head pins immutable revision files. Evidence, inbox and PDF approval can
// still change in place. Hash their bytes under the same writer lock as summary.
export async function pageStamp({doc,base}){
  const names=await readdir(base)
  const evidence='evidence-'+doc.head
  const files=names.filter(k=>/^shared-[a-f0-9]{64}\.json$/.test(k))
  if(names.includes(evidence)){
    const dir=await directory(join(base,evidence))
    for(const name of await readdir(dir))files.push(join(evidence,name))
  }
  if(names.includes('drawings')){
    const dir=await directory(join(base,'drawings'))
    if((await readdir(dir)).includes('current.json'))files.push(join('drawings','current.json'))
  }
  const entries=[]
  files.sort()
  for(let i=0;i<files.length;i+=8)entries.push(...await Promise.all(files.slice(i,i+8).map(async file=>
    [file,hash(await read(join(base,file),4*1024**2))])))
  return digest([doc.head,entries])
}
export async function detail(head,args){
  const {reply}=args
  check(Object.keys(args).every(k=>['project_id','expected_revision','expected_revision_sha256','reply'].includes(k)),'READ_ONLY')
  if(reply==='summary'&&args.expected_revision===undefined&&args.expected_revision_sha256===undefined)
    args={...args,...resume(head.doc)}
  const {item,data}=await pinned(head,args)
  const [kind,key,extra]=reply.split(' ')
  const base={ok:true,project_id:head.doc.project_id,revision:item.row.revision,revision_sha256:item.pin,guide:{resume:resume(head.doc)}}
  if(kind==='summary'){
    const {changes,created}=item.row
    const {pdf,...review}=await (await import('./handoff.mjs')).reviewState(head,args)
    const queue=await inbox(head,await readHistory(head),data)
    const summary={...base,requirements:data.requirements,undo_chain:data.undo_chain,restored_from:item.row.restored_from,undo_revision:data.undo_revision,brief:head.doc.brief,updated:created,dimensions_mm:data.dimensions_mm,method:data.method,
      locks:data.locks,protected:data.protected,source_type:data.source_type??'unknown',notes:data.notes,parts:Object.keys(data.parts),
      ...queue,request_status:data.request_status,
      openings:data.assembly?.openings??data.assembly?.cells?.map(c=>[c.id,c.span,c.height]),
      ...review,drawing:pdf?{sha256:pdf.sha256,confirmed:pdf.confirmed,pages:pdf.pages}:null,required_slots:data.required_slots,required_checks:data.required_checks,check_change:data.check_change,
      changed:changes.parts,connections:changes.changed_connections,moved_connections:changes.moved_connections,changed_specs:changes.changed_specs,
      feedback:feedback(data),measured_stock:data.fabrication?.measured_stock,stock_changes:changes.stock_changes,changed_fields:changes.changed_fields,
      removed_operations:changes.removed_operations,invalidated:changes.invalidated,page_changes:changes.page_changes,
      next:review.blockers.length?'Resolve listed blockers and recheck missing or stale evidence for this revision.':'Read part ID, joint ID, chunk 1 or observe selection with guide.resume. Verify handoff before requesting drawings.'}
    if(encode(summary).length>28000)Object.defineProperty(summary,'pageStamp',{value:await pageStamp(head)})
    return summary
  }
  check(key&&!extra,'INVALID_DETAIL')
  if(kind==='chunk'){
    const body=JSON.stringify(data),pieces=body.match(/.{1,5000}/gsu)
    check(/^[1-9]\d*$/.test(key)&&Number(key)<=pieces.length,'INVALID_CHUNK')
    return {...base,index:Number(key),count:pieces.length,sha256:digest(data),fragment:pieces[Number(key)-1]}
  }
  if(kind==='revision'){
    const past=(await readHistory(head)).find(r=>r.row.revision===Number(key))
    const saved=await snapshot(past)
    check(saved,'UNKNOWN_BASE_REVISION')
    return {...base,historical:past.pin!==item.pin,prior:{revision:past.row.revision,revision_sha256:past.pin,
      method:saved.method,inputs:saved.inputs,fabrication:saved.fabrication,notes:saved.notes,reference_sha256:saved.reference_sha256,
      blockers:saved.blockers,parts:Object.keys(saved.parts),changes:past.row.changes}}
  }
  if(kind==='requests'){
    const past=(await readHistory(head)).find(r=>r.row.revision===Number(key))
    check(past,'UNKNOWN_BASE_REVISION')
    const {shared}=await import('./observe.mjs')
    return {...base,historical:past.pin!==item.pin,request_status:data.request_status,selection:await shared(join(head.base,'shared-'+past.pin+'.json'))}
  }
  if(kind==='joint'){
    const joint=data.interfaces.find(j=>j.id===key)
    check(joint,'UNKNOWN_JOINT')
    return {...base,joint,bores:data.assembly?.boards.flatMap(b=>b.bores.filter(h=>(h.id??h.joint)===key).map(h=>({part:b.id,...h})))}
  }
  check(Object.hasOwn(data.parts,key),'UNKNOWN_PART')
  return {...base,part:data.parts[key],measurement:data.measurements[key],
    operations:data.operations.filter(o=>o.part_ids.includes(key)).map(o=>o.id),
    interfaces:data.interfaces.filter(j=>j.parts?.includes(key)),pages:data.pages?.filter(p=>p.parts.includes(key)).map(p=>p.page)}
}
