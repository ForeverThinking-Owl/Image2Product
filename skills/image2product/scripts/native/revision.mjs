// Three-way reversal keeps edits made to other leaves since the selected revision.
import {isDeepStrictEqual as same} from 'node:util'
import {requireValue as check} from './dimensions.mjs'
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
function inverse(before,after,now,key){
  if(same(before,after))return now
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
    same(before.selection,after.selection)&&same(before.notes,after.notes)&&same(before.source_link?.files,after.source_link?.files),'UNDO_REBIND_REQUIRED')
  for(const n of now.notes??[])check(n.depends_on!==revision,'UNDO_DECISION_CONFLICT '+n.id)
  const inputs=inverse(before.inputs,after.inputs,now.inputs,'inputs')
  const fabrication=inverse(before.fabrication,after.fabrication,now.fabrication,'fabrication')
  check(!same(inputs,now.inputs)||!same(fabrication,now.fabrication),'NO_CHANGE_TO_REVERSE')
  return {inputs,fabrication}
}
const label=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(s)
export function notes(old,added=[],parts,revision){
  check(Array.isArray(added)&&added.length<=16,'NOTE_LIMIT')
  const active=[...(old?.notes??[])]
  for(const n of added){
    check(n&&Object.keys(n).every(k=>['id','kind','text','target','supersedes','depends_on','reason','value','unit','batch','source'].includes(k))&&
      label(n.id)&&!active.some(r=>r.id===n.id)&&['decision','question','measurement','proposal','intent'].includes(n.kind)&&
      typeof n.text==='string'&&n.text.trim()&&n.text.length<=320&&
      (n.target==='model'||Object.hasOwn(parts,n.target))&&
      (!n.depends_on||Number.isInteger(n.depends_on)&&n.depends_on>0&&n.depends_on<revision),'INVALID_NOTE')
    if(n.kind==='measurement')check(Number.isFinite(n.value)&&label(n.unit)&&label(n.batch)&&label(n.source),'MEASUREMENT_SOURCE_REQUIRED')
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
  for(const [key,p] of after){
    const prev=before.get(key)
    if(!prev||!same(prev.parts,p.parts)||p.parts.some(id=>diff.parts.includes(id))||
      p.connections?.some(id=>diff.connections.includes(id)))result.changed.push(p.page)
    else if(prev.page!==p.page&&!diff.fabrication_changed)result.renumbered.push([prev.page,p.page])
    else result.recheck.push(p.page)
  }
  for(const [key,p] of before)if(!after.has(key))result.removed.push(p.page)
  return result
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
