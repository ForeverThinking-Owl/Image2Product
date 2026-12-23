import {pairSpec} from './pair.mjs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readdir,rename,rm,writeFile,lstat} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {read,readHead,readHistory,directory} from './store.mjs'
import {requireValue as check} from './dimensions.mjs'
import {compute} from './dispatch.mjs'
import {execute} from './execute.mjs'
import {analyze} from './panel.mjs'
import {artifacts,panelBodies,hash,bounds} from './cad.mjs'

const encode=v=>Buffer.from(JSON.stringify(v))
const digest=v=>hash(encode(v))
const safe=k=>typeof k==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,90}$/.test(k)&&!k.endsWith('.')&&!/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(k)
const guard=(doc,a)=>check(doc.project_id===a.project_id&&doc.revision===a.expected_revision&&(doc.head??'')===a.expected_revision_sha256,'STALE_REVISION')
export async function atomic(file,bytes){
  const tmp=file+'.'+randomUUID()
  await writeFile(tmp,bytes,{flag:'wx',mode:0o600,flush:true})
  try{await rename(tmp,file)}finally{await rm(tmp,{force:true})}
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
    model:join(dir,'outputs','model.glb'),source:join(dir,'design','model.json'),observed:row.observed,changes:row.changes,
    method:data.method,inputs:data.inputs,review_state:'REVIEW',engineering_status:data.status,blockers:data.blockers,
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
  const metrics=d=>d&&({operations:d.operations.length,applications:d.bindings.length,spans:Object.fromEntries(
    Object.entries(d.ir?.loads??{}).map(([id,r])=>[id,{span_mm:r.inputs.span_mm,deflection_mm:r.result?.max_deflection_mm}]))})
  const joints=Object.entries(data.inputs.connections??{}).filter(([id,j])=>digest(old?.inputs.connections?.[id]??null)!==digest(j))
  const targets=new Set(joints.map(([k])=>k))
  for(const op of data.operations)if(targets.has(op.values.joint)&&!affected.includes(op.id))affected.push(op.id)
  return {parts,connections:[...targets],operations:affected,before:metrics(old),after:metrics(data),previous_dimensions_mm:old?.dimensions_mm,dimensions_mm:data.dimensions_mm,
    invalidated:['evidence','picks','drawings','approval'],recalculation:'FULL'}
}
async function derive(head,rows,a,signal){
  const current=rows[0],old=await snapshot(current)
  if(current)for(const k of Object.keys(current.row.files))await bytesAt(current,k)
  const basis=a.restore_revision?rows.find(r=>r.row.revision===a.restore_revision):current
  const prior=basis===current?old:await snapshot(basis)
  if(a.restore_revision)check(prior,'UNSUPPORTED_RESTORE')
  const recipe=a.design_result?{method:'host.model',inputs:a.design_result,assets:a.design_result.assets?.length?a.design_result.assets:null}:a.rebuild??{}
  check(Object.keys(recipe).every(k=>['method','inputs','changes','assets','protected'].includes(k)),'UNSUPPORTED_REBUILD_FIELD')
  if(!a.restore_revision)check(!!recipe.inputs!==!!recipe.changes,'USE_INPUTS_OR_CHANGES')
  const method=recipe.method??prior?.method
  check((['panel.analyze','profile.design'].includes(method)||method==='host.model'&&(a.design_result||a.restore_revision))&&(!recipe.changes||prior?.method===method),'INVALID_REBUILD_METHOD')
  const inputs=recipe.changes?merge(prior.inputs,recipe.changes):recipe.inputs??prior.inputs
  check(encode(inputs).length<900000,'INPUT_LIMIT')
  const files={}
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
  if(method==='panel.analyze'){
    const p=analyze(inputs,compute)
    ir=p.ir;bindings=p.bindings;operations=ir.operations;blockers=p.summary.blockers
    job={parts:panelBodies(ir)}
  }
  signal?.throwIfAborted()
  const imported=method==='host.model'
  if(imported)blockers.push({metric:'HOST_MODEL_GEOMETRY_ONLY',status:'INCOMPLETE'})
  const cad=imported?await (await import('./import.mjs')).captureModel(head,inputs,files,a.restore_revision?key=>bytesAt(basis,key):null):await artifacts(method==='panel.analyze'?'cad.profile':method,job,signal)
  const {parts,result}=cad
  if(result.failed_connections?.length)blockers.push(...result.failed_connections)
  if(result.report.collisions.length)blockers.push(...result.report.collisions)
  if(method==='profile.design'){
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
  const data={method,inputs,parts,interfaces:result.report.interfaces,bindings,operations,blockers,ir,dimensions_mm,measurements:result.measurements,
    reference_sha256,protected:protectedIds,status:result.report.collisions.length||result.failed_connections?.length?'FAIL':ir?.engineering_status??(blockers.length?'INCOMPLETE':'GEOMETRY_CHECKED')}
  const previousEvidence=current&&join(head.base,'evidence-'+current.pin)
  const oldSlots=previousEvidence?await readdir(previousEvidence).catch(e=>{if(e.code==='ENOENT')return [];throw e}):[]
  data.required_slots=[...new Set([...(old?.required_slots??[]),...oldSlots.filter(k=>k.endsWith('.json')).map(k=>k.slice(0,-5))])]
  const diff=changes(old,data)
  if(a.restore_revision)check(digest(prior.parts)===digest(parts)&&prior.reference_sha256===reference_sha256,'RESTORE_MISMATCH')
  files['design/model.json']=encode(data)
  if(!imported)files['outputs/assembly.step']=cad.files['assembly.step']
  files['outputs/model.glb']=cad.files['model.glb']
  files['outputs/geometry.json']=encode(result)
  return {data,files,diff,restored_from:a.restore_revision}
}
export async function mutate(root,a,signal,{preview=false,previewHash}={}){
  check(safe(a.request_id)&&Number(!!a.design_result)+Number(!!a.rebuild)+Number(!!a.restore_revision)===1,'REQUEST_AND_SINGLE_EDIT_REQUIRED')
  check(Object.keys(a).every(k=>['request_id','project_id','expected_revision','expected_revision_sha256','design_result','rebuild','restore_revision'].includes(k)),'UNSUPPORTED_EDIT_FIELD')
  return locked(root,a.project_id,async head=>{
    const {doc,base}=head
    const rows=await readHistory(head)
    const duplicate=rows.find(r=>r.row.request_id===a.request_id)
    if(duplicate){
      check(duplicate.row.request_sha256===digest(a),'REQUEST_ID_CONFLICT')
      return {...await describe(head),replayed_revision:duplicate.row.revision}
    }
    guard(doc,a)
    check(doc.revision<1000,'REVISION_LIMIT')
    if(rows.length)check(rows[0].row.engine==='native/1','HISTORICAL_READ_ONLY')
    const {files,data,diff,restored_from}=await derive(head,rows,a,signal)
    const pin=digest({request:a,data})
    if(preview)return {ok:true,preview_sha256:pin,changes:diff,blockers:data.blockers,status:data.status}
    if(previewHash!==undefined)check(previewHash===pin,'PREVIEW_CHANGED')
    const history=await directory(join(base,'history'))
    const stage=await mkdtemp(join(history,'.write-'))
    try{
      const previewPage=Buffer.from('<!doctype html><meta charset="utf-8"><title>Image2Project</title><p>Open this revision from the local Image2Project workspace.</p>')
      const row={engine:'native/1',project_id:doc.project_id,revision:doc.revision+1,previous:doc.head,created:new Date().toISOString(),
        method:data.method,tool:'Image2Project',unit:'m',model:'model.glb',source:'model.json',note:'',changes:diff,restored_from,
        request_id:a.request_id,request_sha256:digest(a),files:{},preview_sha256:hash(previewPage),observed:{dimensions_mm:data.dimensions_mm}}
      for(const folder of ['assets','design','outputs'])await mkdir(join(stage,folder))
      for(const [key,value] of Object.entries(files)){
        await writeFile(join(stage,key),value,{flag:'wx',flush:true})
        row.files[key]=hash(value)
      }
      const raw=encode(row),id=hash(raw)
      await writeFile(join(stage,'preview.html'),previewPage,{flag:'wx',flush:true})
      await writeFile(join(stage,'manifest.json'),raw,{flag:'wx',flush:true})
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
      const {doc}=await readHead(root,id)
      items.push({project_id:id,brief:doc.brief,revision:doc.revision,created:doc.created})
    }catch{items.push({project_id:id,brief:'Unreadable project',damaged:true})}
  }
  return items.sort((a,b)=>String(b.created).localeCompare(String(a.created)))
}
export async function pinned(head,a){
  guard(head.doc,a)
  const [item]=await readHistory(head),data=await snapshot(item)
  check(data,'CAPTURE_A_MODEL_FIRST')
  return {item,data}
}
export async function evidence(root,a,signal){
  return locked(root,a.project_id,async head=>{
    const {item,data}=await pinned(head,a)
    const dir=join(head.base,'evidence-'+item.pin)
    await mkdir(dir,{recursive:true});await directory(dir)
    const list=async()=>Promise.all((await readdir(dir)).filter(k=>k.endsWith('.json')).map(async k=>JSON.parse(await read(join(dir,k),4*1024**2))))

    if(a.action!=='list')check(safe(a.slot),'INVALID_SLOT')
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
      if(spec.picks){
        const {observe}=await import('./observe.mjs')
        const measured=await observe(head,{...a,observation:{operation:'measure',picks:spec.picks}})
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
    const valid={part:Object.keys(data.parts),connection:Object.keys(connections),feature:Object.values(data.parts).flatMap(p=>[...(p.features??[]),...(p.holes??[]).map(h=>h.id)]),
      operation:data.operations.map(p=>p.id),parameter:Object.keys(data.inputs)}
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
    check(encode(rec).length<4*1024**2,'EVIDENCE_LIMIT')
    const record={...rec,id:digest(rec)}
    await atomic(name,encode(record))
    return {ok:true,record}
  })
}
export {bytesAt,resume,guard,digest,safe}
