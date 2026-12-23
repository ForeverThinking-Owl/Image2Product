// Three-way reversal keeps edits made to other leaves since the selected revision.
import {isDeepStrictEqual as same} from 'node:util'
import {requireValue as check} from './dimensions.mjs'
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
function inverse(before,after,now,key){
  if(same(before,after))return now
  if(key==='fabrication.levels_mm'&&[before,after,now].every(Array.isArray)&&before.length===after.length&&now.length===after.length)
    return now.map((v,i)=>inverse(before[i],after[i],v,key+'.'+i))
  if(object(before)&&object(after)&&object(now)){
    const copy={...now}
    for(const k of new Set([...Object.keys(before),...Object.keys(after)])){
      check(!['__proto__','constructor','prototype'].includes(k),'INVALID_KEY')
      const value=inverse(before[k],after[k],now[k],key+'.'+k)
      if(value===undefined)delete copy[k]
      else copy[k]=value
    }
    return copy
  }
  check(same(now,after),'UNDO_CONFLICT '+key.slice(0,65))
  return before
}
export function reverse(before,after,now,revision){
  check(before&&after&&now&&before.method===after.method&&now.method===after.method&&now.method!=='host.model'&&
    same(Object.keys(before.parts).sort(),Object.keys(after.parts).sort())&&same(before.reference_sha256,after.reference_sha256)&&
    same(before.selection,after.selection)&&same(before.source_link?.files,after.source_link?.files),'UNDO_REBIND_REQUIRED')
  for(const n of now.notes??[])check(n.depends_on!==revision,'UNDO_DECISION_CONFLICT '+n.id)
  const inputs=inverse(before.inputs,after.inputs,now.inputs,'inputs')
  const plan=m=>m.fabrication?.scope==='OPEN_CASEWORK'&&m.assembly?
    {...m.fabrication,levels_mm:m.assembly.boards.filter(p=>p.role==='divider').map(p=>p.origin_mm[2])}:m.fabrication
  const explicit=[before,after,now].some(m=>m.fabrication?.levels_mm)
  const resolve=m=>explicit?plan(m):m.fabrication
  const fabrication=inverse(resolve(before),resolve(after),resolve(now),'fabrication')
  check(!same(inputs,now.inputs)||!same(fabrication,resolve(now)),'NO_CHANGE_TO_REVERSE')
  return {inputs,fabrication}
}
const label=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(s)
export function notes(old,added=[],parts,revision){
  check(Array.isArray(added)&&added.length<=16,'NOTE_LIMIT')
  const active=[...(old?.notes??[])]
  for(const n of added){
    check(n&&Object.keys(n).every(k=>['id','kind','text','target','supersedes','depends_on','reason','value','unit','batch','source','field'].includes(k))&&
      label(n.id)&&!active.some(r=>r.id===n.id)&&['decision','question','measurement','proposal','intent'].includes(n.kind)&&
      typeof n.text==='string'&&n.text.trim()&&n.text.length<=320&&
      (n.target==='model'||Object.hasOwn(parts,n.target))&&
      (!n.depends_on||Number.isInteger(n.depends_on)&&n.depends_on>0&&n.depends_on<revision),'INVALID_NOTE')
    if(n.kind==='measurement')check(Number.isFinite(n.value)&&label(n.unit)&&label(n.batch)&&label(n.source),'MEASUREMENT_SOURCE_REQUIRED')
    if(n.field!==undefined)check(n.kind==='measurement'&&n.field==='thickness_mm'&&n.unit==='mm'&&n.value>0&&n.target!=='model','INVALID_MEASURED_FIELD')
    if(n.supersedes){
      const i=active.findIndex(r=>r.id===n.supersedes&&r.target===n.target)
      check(i>=0&&typeof n.reason==='string'&&n.reason.trim()&&n.reason.length<=160,'DECISION_CONFLICT')
      active.splice(i,1)
    }
    active.push({...n,revision})
  }
  check(active.length<=64&&JSON.stringify(active).length<32000,'NOTE_LIMIT')
  return active.map(n=>({...n,missing_target:n.target!=='model'&&!Object.hasOwn(parts,n.target)}))
}
export function pageChanges(old,data,diff){
  const index=(pages=[])=>{
    const count=new Map()
    return new Map(pages.map(p=>{
      const key=[p.kind,p.id??p.title].join('/')
      const n=count.get(key)??0
      count.set(key,n+1)
      return [key+'/'+n,p]
    }))
  }
  const before=index(old?.pages),after=index(data.pages)
  const result={changed:[],renumbered:[],removed:[],recheck:[]}
  const affectedStock=new Set(diff.stock_changes.map(v=>v.id))
  const processChanged=diff.changed_fields.some(k=>k.startsWith('fabrication.')&&!['fabrication.measured_stock','fabrication.levels_mm'].includes(k))
  const loadChanged=diff.changed_fields.some(k=>/load_N|elastic_modulus|density|deflection_limit/.test(k))||
    !same(old?.inputs.openings?.map(o=>o.load_N),data.inputs.openings?.map(o=>o.load_N))
  for(const [key,p] of after){
    const prev=before.get(key)
    if(!prev||p.parts.some(id=>affectedStock.has(id))||((loadChanged||processChanged)&&p.parts.length>1)||!same(prev.parts,p.parts)||p.parts.some(id=>diff.parts.includes(id))||
      p.connections?.some(id=>diff.connections.includes(id)))result.changed.push(p.page)
    else if(prev.page!==p.page&&!diff.fabrication_changed)result.renumbered.push([prev.page,p.page])
    else result.recheck.push(p.page)
  }
  for(const [key,p] of before)if(!after.has(key))result.removed.push(p.page)
  return result
}



// A required check follows its meaning, not just the file name or last result.
export function checkIdentity(record){
  const {receipt,criterion,targets,dependencies,origins,use}=record
  const refs=dependencies.map(({type,id})=>[type,id]).sort()
  const bindings=Object.fromEntries(Object.entries(origins).filter(([,v])=>object(v)).map(([key,{spec}])=>
    [key,spec.picks?{picks:spec.picks.map(p=>p.mesh)}:spec]))
  const sources=Object.fromEntries(Object.entries(origins).map(([k,v])=>[k,object(v)?v.kind:v]))
  return {method:receipt.algorithm,targets,sources,criterion:criterion??null,use:use??'operating',refs,bindings}
}
export function checkMatches(required,record){
  if(!required)return true
  const identity=checkIdentity(record)
  return Object.keys(identity).every(key=>same(required[key],identity[key]))
}

// Measure a single span between opposing, overlapping planar faces of rectangular stock.
export function faceSpan(data,spec,targets){
  const axis=['x','y','z'].indexOf(spec.axis)
  const {from,to}=spec
  check(axis>=0&&from?.face==='max'&&to?.face==='min'&&from.mesh!==to.mesh&&
    same(targets,[from.mesh,to.mesh]),'INVALID_FACE_PAIR')
  const limits=[from.mesh,to.mesh].map(id=>{
    const p=data.parts[id]
    check(p?.profile?.type==='box'&&p.axes?.every(row=>row.every(x=>[-1,0,1].includes(x))),'PLANAR_STOCK_REQUIRED')
    return data.measurements[id].bounds_mm
  })
  const [a,b]=limits
  for(const i of [0,1,2])if(i!==axis)
    check(Math.min(a[i+3],b[i+3])-Math.max(a[i],b[i])>1e-6,'FACES_DO_NOT_OVERLAP')
  const distance=b[axis]-a[axis+3]
  check(distance>1e-6,'NO_POSITIVE_FACE_SPAN')
  return distance
}

export function feedback(data){
  const stock=data.fabrication?.measured_stock??{}
  return (data.notes??[]).filter(n=>n.kind==='measurement').map(n=>{
    const m=stock[n.target]
    const applied=m&&m.actual_mm===n.value&&m.source===n.source&&m.unit===n.unit&&m.batch===n.batch
    const state=n.field!=='thickness_mm'?'RECORDED':applied?'APPLIED':'REBUILD_REQUIRED'
    return {id:n.id,target:n.target,state,value:n.value,unit:n.unit,source:n.source,batch:n.batch}
  })
}

export function judgment(receipt,criterion){
  const {result,algorithm}=receipt
  if(criterion!==undefined){
    const actual=result.value_mm
    check(algorithm==='geometry.even_openings'&&Number.isFinite(actual)&&criterion&&
      ['min','max','equal'].includes(criterion.direction)&&Number.isFinite(criterion.target_mm)&&
      Number.isFinite(criterion.tolerance_mm)&&criterion.tolerance_mm>=0,'INVALID_CRITERION')
    const delta=actual-criterion.target_mm
    const gap=Math.max(0,(criterion.direction==='min'?-delta:criterion.direction==='max'?delta:Math.abs(delta))-criterion.tolerance_mm)
    return {status:gap?'FAIL':'PASS',actual_mm:actual,gap_mm:gap,...{criterion}}
  }
  if(result.status)return {status:result.status}
  if(['geometry.centered_row','geometry.even_openings'].includes(algorithm))return {status:'MEASUREMENT'}
  return {status:'UNASSESSED'}
}
