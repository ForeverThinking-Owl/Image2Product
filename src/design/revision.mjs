// Three-way reversal keeps edits made to other leaves since the selected revision.
import {isDeepStrictEqual as same} from 'node:util'
import {requireValue as check} from '../engineering/dimensions.mjs'
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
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
