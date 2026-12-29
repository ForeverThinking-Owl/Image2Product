import {implementation_sha256} from '../engineering/dispatch.mjs'
import {checkStore} from './storage.mjs'
import {judgment,checkIdentity,checkMatches,faceSpan} from './revision.mjs'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readdir,rename,rm,lstat} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {read,readHead,readHistory,directory,writeNew} from './store.mjs'
import {requireValue as check} from '../engineering/dimensions.mjs'
import {execute} from '../engineering/execute.mjs'
import {measuredBounds} from '../engineering/part-cache.mjs'
import {artifacts,hash,glb} from '../engineering/cad.mjs'

// No local paths, attachments, transcripts or credentials in nested open records.
import {validBezierPath} from './compile.mjs'
export function markStale(records){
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
  return records
}
export function clean(v,keys=[]){
  if(typeof v==='string')return !/^(?:data:|file:|[a-z]:[\\/]|\/|~\/|\\\\)/i.test(v)&&v.length<=8192
  if(!v||typeof v!=='object')return true
  return Object.entries(v).every(([k,item])=>{
    if(keys.length===5&&keys[0]==='rebuild'&&['inputs','changes'].includes(keys[1])&&keys[2]==='parts'&&keys[4]==='profile'&&k==='path'){
      return validBezierPath(item)
    }
    return !/(?:^|_)(?:image_path|path|file|files|base64|attachment|messages|conversation|history|password|token|secret|api_key)(?:_|$)/i.test(k)&&clean(item,[...keys,k])
  })
}

const encode=v=>Buffer.from(JSON.stringify(v))
const digest=v=>hash(encode(v))
export const implementation=digest(['./journal','./revision','./store','./compile','./axis-constraints','../engineering/cad','../engineering/dispatch',
  '../engineering/solid','../engineering/solid-worker','../engineering/joints','../engineering/materials','../engineering/processes']
  .map(k=>hash(readFileSync(new URL(k+'.mjs',import.meta.url))))
  .concat(implementation_sha256,hash(readFileSync(new URL('../engineering/data/materials.json',import.meta.url)))))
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
  if(!item||item.row.engine!=='i2p-design/2')return null
  const data=JSON.parse(await bytesAt(item,'design/model.json'))
  check(data.inputs&&data.method,'INVALID_MODEL')
  return data
}
function resume(doc){
  return {project_id:doc.project_id,expected_revision:doc.revision,expected_revision_sha256:doc.head??''}
}
export async function describe(head,history=false,rows=null){
  const {doc,folder}=head
  rows ??= await readHistory(head)
  const current=rows[0],data=await snapshot(current)
  const base={ok:true,execution:'local',project_id:doc.project_id,folder,brief:doc.brief,revision:doc.revision,
    revision_sha256:doc.head,guide:{resume:resume(doc)},production_release:'NONE'}
  if(history)base.history=rows.map(({row,pin})=>({revision:row.revision,revision_sha256:pin,method:row.method,changes:row.changes}))
  if(!data)return {...base,engineering_status:'NOT_EVALUATED'}
  return {...base,model:join(current.dir,'outputs','model.glb'),method:data.method,inputs:data.inputs,
    observed:current.row.observed,parts:Object.keys(data.parts),blockers:data.blockers,engineering_status:data.status}
}

async function derive(rows,a,signal){
  const {method,inputs}=a.rebuild
  check(method==='profile.design'&&clean(a),'INVALID_DECLARATION')
  const prior=await snapshot(rows[0])
  const {parts,result,files:cad,triangles}=await artifacts(method,inputs,signal)
  const operations=[],files={}
  for(const p of Object.values(parts))for(const op of [...(p.holes??[]),...(p.machining??[])])
    operations.push({id:p.id+'.'+operations.length,part_ids:[p.id],values:op})
  const blockers=[...result.report.collisions,...result.failed_connections]
  const status=blockers.length?'FAIL':'GEOMETRY_CHECKED'
  const diff={parts:[...new Set([...Object.keys(prior?.parts??{}),...Object.keys(parts)])]
    .filter(id=>digest(prior?.parts[id]??null)!==digest(parts[id]??null))}
  const dimensions_mm=measuredBounds(result.measurements,Object.keys(parts))
  const data={method,inputs,implementation,parts,dimensions_mm,operations,measurements:result.measurements,
    interfaces:result.report.interfaces,blockers,status}
  files['design/model.json']=encode(data)
  files['outputs/assembly.step']=cad['assembly.step']
  files['outputs/model.glb']=cad['model.glb']
  files['outputs/geometry.json']=encode(result)
  return {data,files,diff,triangles,result}
}
export async function mutateLocked(root,head,a,signal,{preview=false,previewHash,captureDelivery,approval}={}){
  check(safe(a.request_id)&&a.rebuild&&captureDelivery&&(preview||previewHash),'PREVIEW_REQUIRED')
  check(Object.keys(a).every(k=>['request_id','project_id','expected_revision','expected_revision_sha256','rebuild'].includes(k)),'UNSUPPORTED_EDIT_FIELD')
  const {doc,base}=head
  const rows=await readHistory(head)
  check(!rows.some(r=>r.row.request_id===a.request_id),'REQUEST_ID_CONFLICT')
  guard(doc,a)
  check(doc.revision<1000,'REVISION_LIMIT')
  const {files,data,diff,triangles,result}=await derive(rows,a,signal)
  // Capture under the same project lock as derive and publish. Bind preview to
  // manufacturing metadata as well as geometry, even for color-only edits.
  const delivery=await captureDelivery(head,data,rows[0],hash(files['outputs/assembly.step']))
  const oldCmf=rows[0]?JSON.parse(await bytesAt(rows[0],'design/delivery.json')).cmf:{}
  diff.appearance=Object.entries(delivery.cmf).filter(([id,v])=>oldCmf[id]&&digest(oldCmf[id])!==digest(v))
    .map(([id,after])=>({id,before:oldCmf[id],after}))
  files['design/delivery.json']=encode(delivery)
  const pin=digest({request:a,data,delivery})
  if(preview)return {ok:data.status!=='FAIL',error:data.status==='FAIL'?'GEOMETRY_FAILED':undefined,preview_sha256:pin,
    binding:{implementation,delivery:digest(delivery),step:hash(files['outputs/assembly.step']),dimensions_mm:data.dimensions_mm},
    changes:diff,blockers:data.blockers,status:data.status,part_ids:Object.keys(data.parts),
    dfm_failures:delivery.dfm.filter(r=>r.result.status==='FAIL').map(({part_id,check_id})=>({part_id,check_id}))}
  check(approval?.approved===true&&approval.actor==='workspace_user','HUMAN_APPROVAL_REQUIRED')
  check(previewHash===pin,'PREVIEW_CHANGED')
  const model=glb(triangles,delivery.cmf)
  files['outputs/model.glb']=model
  result.artifacts['model.glb']={bytes:model.length,sha256:hash(model)}
  files['outputs/geometry.json']=encode(result)
  check(data.status!=='FAIL','GEOMETRY_FAILED')
  const history=await directory(join(base,'history'))
  const stage=await mkdtemp(join(history,'.write-'))
  try{
    const row={engine:'i2p-design/2',project_id:doc.project_id,revision:doc.revision+1,previous:doc.head,created:new Date().toISOString(),
      method:data.method,tool:'Imagine2Product',unit:'m',model:'model.glb',source:'model.json',note:'',changes:diff,
      request_id:a.request_id,request_sha256:digest(a),files:{},preview_sha256:pin,approval,observed:{dimensions_mm:data.dimensions_mm}}
    for(const folder of ['design','outputs'])await mkdir(join(stage,folder))
    for(const [key,value] of Object.entries(files)){
      await writeNew(join(stage,key),value)
      row.files[key]=hash(value)
    }
    const raw=encode(row),id=hash(raw)
    await writeNew(join(stage,'manifest.json'),raw)
    signal?.throwIfAborted()
    guard((await readHead(root,doc.project_id)).doc,a)
    await rename(stage,join(history,id))
    await atomic(join(base,'project.json'),encode({...doc,head:id,revision:row.revision}))
    return {row,pin:id}
  }finally{await rm(stage,{recursive:true,force:true})}
}
export async function recent(root){
  const items=[]
  const entries=await readdir(root).catch(e=>{if(e.code==='ENOENT')return [];throw e})
  if(entries.length)await checkStore(root)
  for(const id of entries){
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
    markStale(records)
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
    const connections=data.inputs.connections??{}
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
