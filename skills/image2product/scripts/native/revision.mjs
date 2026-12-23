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
  // An explicit position is not the same instruction as automatic spacing.
  if(now.automatic_levels&&same(fabrication?.levels_mm,now.automatic_levels))delete fabrication.levels_mm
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
// Confirmation is structured and scoped. Never infer authorization from note text.
export function authorization(action,memo,revision){
  check(action?.approved===true,'APPROVAL_REQUIRED')
  const decision=memo.find(n=>n.id===action.source_ref&&n.kind==='decision'&&n.target==='model'&&n.revision===revision)
  check(decision,'NEW_DECISION_REQUIRED')
  return {approved:true,source_ref:decision.id,decision:decision.text,revision}
}

export function designLimit(old,data,confirmation,revision){
  const scope=data.fabrication?.scope
  const value=scope==='OPEN_CASEWORK'?data.inputs.deflection_limit_mm:
    scope==='PROFILE_ASSEMBLY'?data.fabrication.deflection_limit_mm:undefined
  const prior=old?.requirements?.deflection_limit_mm
  if(prior?.source==='user_requirement'){
    check(scope===prior.scope&&value!==undefined,'REQUIREMENT_SCOPE_CONFLICT')
    if(value!==prior.value&&!confirmation)return {blocked:true,prior,proposed:value}
  }
  if(value===undefined){
    check(confirmation===undefined,'NO_DEFLECTION_CHECK')
    return
  }
  const info={scope,field:'deflection_limit_mm',unit:'mm',value,revision}
  if(confirmation!==undefined){
    const receipt=authorization(confirmation,data.notes,revision)
    check(confirmation.value_mm===value,'LIMIT_VALUE_MISMATCH')
    if(prior)check(confirmation.previous_mm===prior.value,'LIMIT_BASE_MISMATCH')
    return {...info,...receipt,source:'user_requirement'}
  }
  if(prior?.scope===scope&&prior.value===value)return prior
  return {...info,source:'assumption'}
}

export function requestEffects(status,prior,revision,undo,restore,changed,chain){
  for(const [id,r] of Object.entries(status)){
    if(r.state!=='completed')continue
    const effect=(state,action)=>({state,revision,action})
    if(r.revision===revision)r.effect=effect('ACTIVE','complete')
    else if(undo===r.revision)r.effect=effect('REVERTED','undo')
    else if(chain?.at(-1)===r.revision){
      // Follow the actual inverse, not a coincidental match of dimensions.
      const known=r.effect?.revision===undo&&r.effect.action==='undo'
      const state=known&&r.effect.state==='REVERTED'?'ACTIVE':known&&r.effect.state==='ACTIVE'?'REVERTED':'REVIEW_REQUIRED'
      r.effect=effect(state,'undo')
    }else if(restore){
      const previous=prior.request_status?.[id]
      const state=previous?.effect?.state??(r.revision>restore?'REVERTED':'REVIEW_REQUIRED')
      r.effect=effect(state,'restore')
    }else if(changed&&r.effect?.state!=='REVERTED')r.effect=effect('REVIEW_REQUIRED','edit')
  }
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



// Only acceptance and applicability limits are pinned. Loads and measured properties can change.
const beamLimits=['max_deflection_mm','allowable_bending_MPa','allowable_shear_MPa','min_span_to_thickness','max_deflection_to_span']
const structural=['min_tipping_margin_mm','beam_required',...beamLimits,'normal_allowable_N','compression_allowable_N','tension_allowable_N','shear_allowable_N']
const standards={
  'cad.profile':['allowed_mm','max_exposure_mm','min_depth_mm'],
  'profile.design':['allowed_mm','max_exposure_mm','min_depth_mm'],
  'engineering.beam_sizing_ratios':['limit_mm'],
  'engineering.interface_envelope':['limits_mm','capacity_N'],
  'engineering.floor_equilibrium':['min_tipping_margin_mm'],
  'mechanics.beam':beamLimits,
  'mechanics.rigid_stability':['min_tipping_margin_mm'],
  'mechanics.vertical_strength':['allowable_compression_MPa','allowable_tension_MPa','elastic_compression_limit_MPa',
    'elastic_tension_limit_MPa','buckling_safety_factor','max_abs_axial_change_mm'],
  'mechanics.structural_load':structural,
  'mechanics.structural_stiffness':[...structural,'max_abs_engineering_shear_strain','max_slip_mm','max_displacement_mm',
    'max_corner_displacement_mm','max_rotation_rad','limit_mm']
}
const fit=['min_embed_mm','min_axial_clearance_mm','min_bottom_web_mm','min_edge_web_mm','min_between_holes_mm',
  'gap_limits_mm','from_clearance_limits_mm','to_clearance_limits_mm','max_entry_offset_mm','max_axis_sine_squared']
function acceptance(method,inputs){
  const keys=method==='assembly.pose'||method==='assembly.motion'?fit:standards[method]
  if(!keys)return {}
  function pick(value){
    const selected=Object.create(null)
    for(const [key,item] of Object.entries(value)){
      if(keys.includes(key))selected[key]=item
      else if(item&&typeof item==='object'){
        const child=pick(item)
        if(Object.keys(child).length)selected[key]=child
      }
    }
    return {...selected}
  }
  return pick(inputs)
}

export function revisedLimits(prior,patch,approved){
  const {limits,sources}=checkIdentity(prior)
  check(approved===true&&object(patch)&&Object.keys(patch).length>0,'LIMIT_APPROVAL_REQUIRED')
  const units={},origins={}
  for(const [k,value] of Object.entries(patch)){
    check(Object.hasOwn(limits,k)&&['number','string'].includes(typeof limits[k])&&typeof limits[k]===typeof value&&
      !object(prior.origins[k]),'INVALID_LIMIT_CHANGE')
    units[k]=k.endsWith('_mm')?'mm':k.endsWith('_MPa')?'MPa':k.endsWith('_N')?'N':'ratio'
    origins[k]=sources[k]
  }
  const to={...limits,...patch}
  check(!same(limits,to),'UNCHANGED_LIMIT')
  return {from:limits,to,units,origins,approved:true}
}

// A required check follows its meaning, not just the file name or last result.
export function checkIdentity(record){
  const {receipt,criterion,targets,dependencies,origins,use}=record
  const refs=dependencies.map(({type,id})=>[type,id]).sort()
  const bindings=Object.fromEntries(Object.entries(origins).filter(([,v])=>object(v)).map(([key,{spec}])=>
    [key,spec.picks?{picks:spec.picks.map(p=>p.mesh)}:spec]))
  const sources=Object.fromEntries(Object.entries(origins).map(([k,v])=>[k,object(v)?v.kind:v]))
  return {limits:acceptance(receipt.algorithm,record.inputs),method:receipt.algorithm,targets,sources,criterion:criterion??null,use:use??'operating',refs,bindings}
}
export function checkMatches(required,record){
  if(!required)return true
  const identity=checkIdentity(record)
  if(!required.limits&&!Object.keys(identity.limits).length)delete identity.limits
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

function consumed(data,id,m){
  const p=data.parts[id],board=data.assembly?.boards?.find(b=>b.id===id)
  if(!m||data.fabrication.scope!=='OPEN_CASEWORK'||p?.role!=='support'||!board||
    !same(data.assembly.plan.measured_stock?.[id],m)||m.nominal_mm!==data.inputs.thickness_mm||m.unit!=='mm')return false
  const t=m.actual_mm,axis=p.axes[2].findIndex(x=>Math.abs(x)===1),bounds=data.measurements[id]?.bounds_mm
  return axis>=0&&bounds&&Math.abs(bounds[axis+3]-bounds[axis]-t)<1e-5&&
    p.size_mm[2]===t&&board.finish[2]===t&&data.ir.parts[id].finished_mm[2]===t&&
    data.operations.some(op=>op.id==='CUT.'+id&&op.values.thick===t)
}

export function feedback(data){
  const stock=data.fabrication?.measured_stock??{}
  return (data.notes??[]).filter(n=>n.kind==='measurement').map(n=>{
    const m=stock[n.target]
    const applied=consumed(data,n.target,m)&&m.actual_mm===n.value&&m.source===n.source&&m.unit===n.unit&&m.batch===n.batch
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
