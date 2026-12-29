import {stableHash} from './intent.mjs'
import {mm} from '../engineering/dimensions.mjs'
import {verifyAxis} from './axis-constraints.mjs'
import {holeDepth} from '../engineering/hole.mjs'
import {resolveAnyMaterial,visualFields} from '../engineering/materials.mjs'
import {machineAssembly} from '../engineering/joints.mjs'
import {measuredBounds} from '../engineering/part-cache.mjs'
import { compute } from '../engineering/dispatch.mjs'
import { createPartManufacturingSpec, getProcessProfile, resolveMaterialProcessability, sheetGauge } from '../engineering/processes.mjs'

export const CONSTRUCTION_GRAPH_SCHEMA = 'i2p-construction-graph/1.0'
const AXES = Object.freeze([[1, 0, 0], [0, 1, 0], [0, 0, 1]])
const r3 = v => +Number(v).toFixed(3)

const AXES_Y_NEG = Object.freeze([[1, 0, 0], [0, 0, 1], [0, -1, 0]])
const AXES_Y_POS = Object.freeze([[-1, 0, 0], [0, 0, 1], [0, 1, 0]])
const AXES_X_POS = Object.freeze([[0, 1, 0], [0, 0, 1], [1, 0, 0]])
const AXES_X_NEG = Object.freeze([[0, -1, 0], [0, 0, 1], [-1, 0, 0]])
const axesTiltedXZ = deg => {
  const rad = (deg * Math.PI) / 180
  const c = Math.cos(rad), s = Math.sin(rad)
  return [[c, 0, -s], [0, 1, 0], [s, 0, c]]
}
const axesTiltedYZ = deg => {
  const rad = (deg * Math.PI) / 180
  const c = Math.cos(rad), s = Math.sin(rad)
  return [[1, 0, 0], [0, c, s], [0, -s, c]]
}

function resolveOrientationAxes(orientation, explicitAxes) {
  if (explicitAxes != null) {
    if (!Array.isArray(explicitAxes) || explicitAxes.length!==3 ||
        explicitAxes.some(v=>!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite)) ||
        explicitAxes.some((a,i)=>explicitAxes.some((b,j)=>
          Math.abs(a.reduce((s,x,n)=>s+x*b[n],0)-Number(i===j))>1e-6))) throw Error('INVALID_PART_AXES')
    return explicitAxes
  }
  const o = String(orientation || 'Z').toUpperCase()
  if (o === 'Y_NEG') return AXES_Y_NEG
  if (o === 'Y_POS') return AXES_Y_POS
  if (o === 'X_POS') return AXES_X_POS
  if (o === 'X_NEG') return AXES_X_NEG
  const mXZ = /^TILT_XZ:(-?\d+(?:\.\d+)?)$/.exec(o)
  if (mXZ) return axesTiltedXZ(Number(mXZ[1]))
  const mYZ = /^TILT_YZ:(-?\d+(?:\.\d+)?)$/.exec(o)
  if (mYZ) return axesTiltedYZ(Number(mYZ[1]))
  if (o !== 'Z') throw new Error('UNSUPPORTED_ORIENTATION')
  return AXES
}

// Extrema of a projected cubic are its endpoints and interior zeros of its derivative.
function cubicMax(a,b,c,d) {
  const u=d-3*c+3*b-a, v=2*(c-2*b+a), w=b-a
  let max=Math.max(a,d)
  const disc=v*v-4*u*w
  if(disc<0)return max
  const q=-(v+(v<0?-1:1)*Math.sqrt(disc))/2
  for(const t of [q/u,w/q])if(t>0&&t<1){
    const s=1-t
    max=Math.max(max,a*s**3+3*b*s*s*t+3*c*s*t*t+d*t**3)
  }
  return max
}

// Support of a full revolution in direction (radial, axial). Linear in
// (r,z), so cubic extrema can be evaluated without tessellating the solid.
function sectionSupport(profile,r,z) {
  const dot=([a,b])=>r*a+z*b
  const p=profile.section_mm
  let high=-Infinity
  for(let i=0;i<p.length-1;i++){
    const a=dot(p[i]),b=dot(p[i+1]),c=profile.controls_mm[i]
    high=Math.max(high,c?cubicMax(a,dot(c[0]),dot(c[1]),b):Math.max(a,b))
  }
  return high
}

export function validBezierPath(path){
  return Array.isArray(path)&&path.length>=7&&path.length<=64&&path.length%3===1&&
    path.every(p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=1))&&
    path.at(-1).every((x,j)=>x===path[0][j])
}
function revolution(sp,factors,size) {
  const fail=msg=>{throw Error('INVALID_REVOLVE '+sp.id+' profile.section_mm '+msg)}
  const {section_mm:points,controls_mm:handles={}}=sp.profile??{}
  if(Object.keys(sp.profile??{}).some(k=>!['section_mm','controls_mm'].includes(k)))fail('field')
  if(!Array.isArray(points)||points.length<4||points.length>513)fail('length')
  if(Math.abs(factors[0]-factors[1])>1e-10||size[0]!==size[1])fail('radial scale')
  const scale=p=>{
    if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<0)fail('finite nonnegative radius')
    return [p[0]*factors[0],p[1]*factors[2]]
  }
  const section_mm=points.map(scale),controls_mm={}
  if(!handles||typeof handles!=='object'||Array.isArray(handles))fail('controls_mm')
  for(const [k,c] of Object.entries(handles)){
    if(!/^(0|[1-9]\d*)$/.test(k)||+k>=points.length-1||!Array.isArray(c)||c.length!==2)fail('control index '+k)
    controls_mm[k]=c.map(scale)
  }
  const profile={type:'revolve',section_mm,controls_mm}
  if(section_mm[0].some((v,i)=>v!==section_mm.at(-1)[i]))fail('open')
  if(Math.abs(sectionSupport(profile,1,0)*2-size[0])>1e-6 ||
    Math.abs(sectionSupport(profile,0,1)-size[2])>1e-6 || Math.abs(sectionSupport(profile,0,-1))>1e-6)fail('local bounds')
  const flat=[section_mm[0]]
  const mid=(a,b)=>a.map((x,i)=>(x+b[i])/2)
  const turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
  function flatten(a,b,c,d,depth=0){
    if(flat.length>4096||depth>18)fail('curve complexity')
    if(dist(a,b)+dist(b,c)+dist(c,d)-dist(a,d)<1e-7){flat.push(d);return}
    const ab=mid(a,b),bc=mid(b,c),cd=mid(c,d),u=mid(ab,bc),v=mid(bc,cd),m=mid(u,v)
    flatten(a,ab,u,m,depth+1);flatten(m,v,cd,d,depth+1)
  }
  for(let i=0;i<section_mm.length-1;i++){
    const a=section_mm[i],b=section_mm[i+1],c=controls_mm[i]
    if(dist(a,b)<1e-7)fail('zero edge '+i)
    if(c)flatten(a,...c,b)
    else flat.push(b)
  }
  let area=0
  for(let i=0,n=flat.length-1;i<n;i++){
    const a=flat[i],b=flat[i+1],prev=flat[(i+n-1)%n]
    if(a[0]===0 && b[0]>0 && prev[0]>0)fail('point contact on axis')
    if(Math.abs(turn(prev,a,b))<1e-12&&(prev[0]-a[0])*(b[0]-a[0])+(prev[1]-a[1])*(b[1]-a[1])>0)fail('backtrack')
    area+=turn([0,0],a,b)
    for(let j=i+2;j<n;j++){
      if(i===0&&j===n-1)continue
      const c=flat[j],d=flat[j+1]
      if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.max(c[0],d[0])<Math.min(a[0],b[0])||
         Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.max(c[1],d[1])<Math.min(a[1],b[1]))continue
      if(turn(a,b,c)*turn(a,b,d)<=0&&turn(c,d,a)*turn(c,d,b)<=0)fail('intersection')
    }
  }
  if(Math.abs(area)<1e-9)fail('zero area')
  return profile
}

// Project the extruded profile and added material onto each signed world axis.
// This preflight works before loading OCCT. Final checks measure the STEP solid.
function profileBounds({size_mm:[w,h,d],axes,origin_mm,profile,machining=[]}) {
  return [0,1,2,0,1,2].map((axis,i)=>{
    const sign=i<3?-1:1
    const [x,y,z]=axes.map(v=>v[axis]*sign)
    if(profile.type==='revolve')return origin_mm[axis]+sign*((x*w+y*h)/2+sectionSupport(profile,Math.hypot(x,y),z))
    let xy
    if(profile.type==='polygon')xy=Math.max(...profile.points_mm.map(([a,b])=>a*x+b*y))
    else if(profile.type==='bezier'){
      const p=profile.path.map(([a,b])=>a*w*x+b*h*y)
      xy=-Infinity
      for(let k=0;k+3<p.length;k+=3)xy=Math.max(xy,cubicMax(p[k],p[k+1],p[k+2],p[k+3]))
    }else{
      const r=profile.type==='cylinder'?w/2:profile.corner_radius_mm??0
      xy=(x*w+y*h)/2+Math.abs(x)*(w/2-r)+Math.abs(y)*(h/2-r)+r*Math.hypot(x,y)
    }
    let end=xy+Math.max(0,z*d)
    for(const op of machining)if(op.kind==='tenon'){
      const [a,b]=op.center_mm,[u,v]=op.size_mm
      const zEnd=op.face==='z_max'?z*d+Math.max(0,z*op.depth_mm):Math.max(0,-z*op.depth_mm)
      end=Math.max(end,x*a+y*b+(Math.abs(x*u)+Math.abs(y*v))/2+zEnd)
    }
    return origin_mm[axis]+sign*end
  })
}

function finalizeGenericGraph({
  display_name,
  parameters,
  default_material_id,
  partsList,
  interfaces,
  tolerances,
  datums,
  extraMetrics = {}
}) {
  const parts = {}
  const cmfMap = {}
  for (const p of partsList) {
    const { cmf, role, is_protrusion, ...cadSpec } = p
    parts[p.id] = cadSpec
    cmfMap[p.id] = {
      role,
      material_id: p.material,
      is_protrusion: Boolean(is_protrusion),
      ...(cmf ?? resolveAnyMaterial(p.material))
    }
  }
  const {connections}=parameters
  if (!connections || Array.isArray(connections) || typeof connections!=='object' ||
      Object.entries(connections).some(([id,c])=>!/^[A-Za-z][\w-]{0,58}$/.test(id) || !c || !Array.isArray(c.parts) || !Array.isArray(c.faces)))
    throw Error('INVALID_CONNECTIONS')
  const relations=interfaces.filter(i=>['coaxial','contact'].includes(i.kind))
  const job = { parts, connections, ...(relations.length?{relations}:{}) }
  const built=effectiveParts(job)
  for(const [id,p] of Object.entries(built)) if(!Object.hasOwn(parts,id)){
    cmfMap[id]={...resolveAnyMaterial(p.material),material_id:p.material}
    partsList.push({...p,cmf:cmfMap[id]})
  }
  const projected=Object.fromEntries(partsList.map(p=>[p.id,{bounds_mm:profileBounds(built[p.id])}]))
  const body=Object.fromEntries(partsList.filter(p=>!p.is_protrusion).map(p=>[p.id,projected[p.id]]))
  const envelope_mm=measuredBounds(projected,Object.keys(built))
  const body_envelope_mm=Object.keys(body).length?measuredBounds(body,Object.keys(body)):envelope_mm

  return {
    schema_version: CONSTRUCTION_GRAPH_SCHEMA,
    display_name,
    method: 'profile.design',
    parameters,
    default_material_id,
    inputs: job,
    cmf_by_part: cmfMap,
    parts_manifest: partsList,
    interfaces,
    tolerances,
    datums,
    envelope_mm,
    body_envelope_mm,
    floor_check_inputs: parameters.floor_check_inputs,
    extra_metrics: extraMetrics,
    summary: {
      part_count: partsList.length,
      subassembly_count: parameters.subassemblies.length,
      declared_interfaces:interfaces.length, declared_connections:Object.keys(connections).length,
      envelope_mm,
      body_envelope_mm,
      material_id: default_material_id,
      ...extraMetrics
    }
  }
}

// Signed distance to the actual outer contour, less the cutter radius.
export function edgeClearance(profile,[w,h],x,y,r) {
  if(profile?.type==='polygon'){
    let inside=false, nearest=Infinity
    const pts=profile.points_mm
    for(let i=0;i<pts.length;i++){
      const [a,b]=pts[i],[c,d]=pts[(i+1)%pts.length]
      const dx=c-a,dy=d-b,len2=dx*dx+dy*dy
      if(!len2)continue
      const t=Math.min(1,Math.max(0,((x-a)*dx+(y-b)*dy)/len2))
      nearest=Math.min(nearest,Math.hypot(x-a-t*dx,y-b-t*dy))
      if((b>y)!==(d>y) && x<a+(y-b)*dx/dy)inside=!inside
    }
    return (inside?nearest:-nearest)-r
  }
  if(profile?.type==='cylinder')return w/2-Math.hypot(x-w/2,y-h/2)-r
  if(profile?.type!=='box')return null
  const radius=profile.corner_radius_mm??0
  const qx=Math.abs(x-w/2)-w/2+radius,qy=Math.abs(y-h/2)-h/2+radius
  return radius-Math.hypot(Math.max(qx,0),Math.max(qy,0))-Math.min(Math.max(qx,qy),0)-r
}

const defaults = {
  connections: {},
  display_name: '',
  design_intent: '',
  form_style: 'custom',
  material_id: 'UNSPECIFIED',
  default_cmf: null,
  max_overall_height_mm: null,
  max_overall_width_mm: null,
  max_overall_depth_mm: null,
  height_scale: 1.0,
  width_scale: 1.0,
  depth_scale: 1.0,
  floor_check_inputs: null,
  feature_mapping: [],
  parts_spec: [],
  part_patches: {},
  subassemblies: [],
  interfaces: [],
  tolerances: [],
  datums: [],

}

const partFields=new Set(['id','shape','role','size_mm','origin_mm','orientation','axes','profile','points_mm','material_id','process',
  'cmf','corner_radius_mm','corner_radius_ratio','holes','hole_arrays','hole_positions','is_protrusion','machining','drills'])

export function implicitArrayDepth(a){
  return a!=null&&!Object.hasOwn(a,'through')&&(a.depth!==undefined||a.depth_mm!==undefined)
}
export function compileDesign(raw = {}) {
  for (const key of Object.keys(raw)) if (key!=='axis_layout'&&!Object.hasOwn(defaults,key)) throw Error('UNSUPPORTED_PARAMETER '+key)
  const p = { ...defaults, ...raw }
  // Persist an explicit interpretation only on newly compiled declarations.
  const explicit=part=>part?.hole_arrays?.some(implicitArrayDepth)?
    {...part,hole_arrays:part.hole_arrays.map(a=>implicitArrayDepth(a)?{...a,through:false}:a)}:part
  if(Array.isArray(p.parts_spec))p.parts_spec=p.parts_spec.map(explicit)
  if(p.part_patches)p.part_patches=Object.fromEntries(Object.entries(p.part_patches).map(([k,v])=>[k,explicit(v)]))
  const rawSpecs = Array.isArray(p.parts_spec) ? p.parts_spec : []
  if (!rawSpecs.length) {
    throw new Error('PARTS_SPEC_REQUIRED: Provide at least one declarative OCCT part in parts_spec')
  }
  const defaultMat = resolveAnyMaterial(p.material_id || 'UNSPECIFIED')
  const defaultVisual=visualFields(p.default_cmf)
  const patches = p.part_patches && typeof p.part_patches === 'object' ? p.part_patches : {}

  // Apply part-level patches (modify/remove/add parts cleanly across natural-language edits)
  const mergedSpecs = []
  const seenIds = new Set()
  for (const spec of rawSpecs) {
    if (typeof spec?.id!=='string'||!spec.id||spec.id!==spec.id.trim()) throw Error('INVALID_PART_ID')
    if (seenIds.has(spec.id) || Object.hasOwn(Object.prototype, spec.id)) throw new Error('INVALID_OR_DUPLICATE_PART_ID')
    seenIds.add(spec.id)
    const patch = patches[spec.id]
    if (patch?.id && patch.id !== spec.id) throw new Error('IMMUTABLE_PART_ID')
    if (patch && patch._remove) continue
    const next = patch ? { ...spec, ...patch } : { ...spec }
    const replaced=patch?.material_id&&patch.material_id!==(spec.material_id??defaultMat.id)
    next.cmf={...(!replaced?visualFields(spec.cmf):{}),...visualFields(patch?.cmf)}
    seenIds.add(next.id)
    mergedSpecs.push(next)
  }
  for (const [patchId, patch] of Object.entries(patches)) {
    if (!patch || patch._remove || seenIds.has(patchId)) continue
    if (!patch.shape && !patch.size_mm) throw Error('PART_NOT_FOUND '+patchId)
    {
      if (Object.hasOwn(Object.prototype, patchId) || (patch.id && patch.id !== patchId)) throw new Error('INVALID_PATCH_ID')
      mergedSpecs.push({ ...patch, id: patchId })
      seenIds.add(patchId)
    }
  }
  if (!mergedSpecs.length) throw new Error('EMPTY_AFTER_PATCHES')

  for (const sp of mergedSpecs) {
    for(const field of ['shell_spec','fillet_edges','fillet_mm'])
      if(Object.hasOwn(sp,field)||Object.hasOwn(sp.profile??{},field))throw Error('ASSEMBLY_FEATURE_UNSUPPORTED '+sp.id+' '+field)
    for (const key of Object.keys(sp)) if (!partFields.has(key)) throw Error('UNSUPPORTED_PART_FIELD '+key)
    if (sp.process && sp.process!=='UNSPECIFIED' && !getProcessProfile(sp.process)) throw Error('UNKNOWN_PROCESS '+sp.process)
    if (!Array.isArray(sp.size_mm) || sp.size_mm.length !== 3 || !sp.size_mm.every(v => Number.isFinite(v) && v > 0))
      throw new Error('INVALID_PART_SIZE ' + sp.id)
    if (sp.origin_mm != null && (!Array.isArray(sp.origin_mm) || sp.origin_mm.length !== 3 || !sp.origin_mm.every(Number.isFinite)))
      throw new Error('INVALID_PART_ORIGIN ' + sp.id)
  }

  // One level of rigid translation. Keep member IDs stable for edits and verification.
  if (!Array.isArray(p.subassemblies)) throw Error('INVALID_SUBASSEMBLY')
  const offsets=new Map(),groupIds=new Set(),members=new Set(mergedSpecs.map(s=>s.id))
  for (const group of p.subassemblies) {
    const {id,part_ids,translation_mm:v}=group??{}
    if (typeof id!=='string'||!/^[A-Za-z][\w-]{0,63}$/.test(id)||groupIds.has(id)||members.has(id)||
        Object.keys(group).some(k=>!['id','part_ids','translation_mm'].includes(k))||
        !Array.isArray(part_ids)||!part_ids.length||!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))
      throw Error('INVALID_SUBASSEMBLY')
    groupIds.add(id)
    for (const part of part_ids) {
      if (!members.has(part)||offsets.has(part)) throw Error('INVALID_SUBASSEMBLY_MEMBER')
      offsets.set(part,v)
    }
  }

  const scale=[p.width_scale,p.depth_scale,p.height_scale]
  if (!scale.every(v=>Number.isFinite(v)&&v>0)) throw Error('INVALID_SCALE')
  const partIds = new Set()
  const partsList = mergedSpecs.map(sp => {
    const id=sp.id
    if (partIds.has(id) || typeof id!=='string') throw Error('INVALID_OR_DUPLICATE_PART_ID')
    partIds.add(id)
    if (!/^[A-Za-z][\w-]{0,63}$/.test(id)) throw new Error(`INVALID_PART_ID ${id}`)
    const role = String(sp.role || 'PART').toUpperCase()
    const baseMatId = sp.material_id ?? defaultMat.id
    const resolvedMat = resolveAnyMaterial(baseMatId)
    const cmfOverride = {
      ...(sp.material_id==null?defaultVisual:{}),
      ...visualFields(sp.cmf)
    }
    const finalCmf = { ...resolvedMat, ...cmfOverride, material_id: resolvedMat.id }
    if(cmfOverride.color_hex)finalCmf.color_source='DECLARED'
    if(!/^#[0-9a-f]{6}$/i.test(finalCmf.color_hex)||[finalCmf.roughness,finalCmf.metalness].some(x=>x!=null&&(!Number.isFinite(x)||x<0||x>1)))
      throw Error('INVALID_PART_APPEARANCE '+id)

    const axes = resolveOrientationAxes(sp.orientation, sp.axes)
    const offset=offsets.get(id)
    if (offset && sp.drills?.length) throw Error('WORLD_DRILLS_IN_SUBASSEMBLY')
    const rawO = (sp.origin_mm ?? [0, 0, 0]).map((x,i)=>offset?x+offset[i]:x)
    const rawS = (sp.size_mm).map(Number)
    const shape = String(sp.shape ?? '').toLowerCase()
    if (!shape) throw Error('PART_SHAPE_REQUIRED '+id)
    // A nonuniform world transform may shear a rotated part. Never approximate it.
    const vectors=axes.map(v=>v.map((x,i)=>x*scale[i]))
    const factors=vectors.map(v=>Math.hypot(...v))
    const scaledAxes=vectors.map((v,i)=>v.map(x=>x/factors[i]))
    resolveOrientationAxes(null,scaledAxes)
    const o=rawO.map((x,i)=>x*scale[i])
    const s=rawS.map((x,i)=>x*factors[i])
    if (s.some(x=>!Number.isFinite(x)||x<=0)) throw Error('INVALID_SCALED_SIZE '+id)
    let profile
    if(shape==='revolve'){
      if(sp.holes?.length||sp.hole_arrays?.length||sp.drills?.length||sp.machining?.length||sp.corner_radius_mm!=null||sp.corner_radius_ratio!=null||sp.points_mm!=null)
        throw Error('UNSUPPORTED_REVOLVE_OPERATION '+id)
      profile=revolution(sp,factors,s)
    } else if (shape === 'rounded_box') {
      const radius = sp.corner_radius_mm ?? (Math.min(s[0],s[1]) * sp.corner_radius_ratio)
      if (!Number.isFinite(radius) || !(radius > 0 && radius < Math.min(s[0],s[1])/2)) throw new Error('INVALID_CORNER_RADIUS')
      profile = { type: 'box', corner_radius_mm: radius }
    } else if (shape === 'bezier') {
      const path=sp.profile?.path
      if (!validBezierPath(path)) throw new Error('BEZIER_PATH_REQUIRED')
      profile = { type: 'bezier', path }
    } else if (shape === 'cylinder') {
      profile = { type: 'cylinder' }
      if (rawS[0]!==rawS[1] || s[0]!==s[1]) throw Error('CYLINDER_DIAMETERS_MUST_MATCH '+id)
    } else if (shape === 'polygon') {
      const pts = sp.points_mm ?? sp.profile?.points_mm
      if (!Array.isArray(pts) || pts.length < 3 || pts.length>1024) throw new Error(`INVALID_POLYGON_PART ${id}`)
      if (!pts.every(v=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite))) throw Error('INVALID_POLYGON_PART '+id)
      const normPts=pts.map(v=>v.map((x,i)=>r3(x*factors[i])))
      for (const i of [0,1]) {
        const axis=normPts.map(v=>v[i])
        if (Math.min(...axis)!==0 || Math.max(...axis)!==s[i]) throw Error('POLYGON_LOCAL_BOUNDS_MISMATCH '+id)
      }
      profile = { type: 'polygon', points_mm: normPts }
    } else {
      if (shape !== 'box') throw new Error('UNSUPPORTED_SHAPE ' + shape)
      profile = { type: 'box' }
    }

    const partObj = {
      id,
      role,
      material: resolvedMat.id,
      process: sp.process || 'UNSPECIFIED',
      origin_mm: o,
      size_mm: s,
      axes: scaledAxes,
      profile,
      cmf: finalCmf,
      is_protrusion: Boolean(sp.is_protrusion)
    }
    const holes = [...(sp.holes ?? [])], arrayLimits=new Map()
    for (const [index,arr] of (sp.hole_arrays ?? []).entries()) {
      const cut=holeDepth(arr,rawS[2],id+'.hole_arrays['+index+']')
      const { rows=1, cols=1, pitch_x=0, pitch_y=0, origin_2d, diameter_mm } = arr
      if (!arr.id || ![rows,cols].every(v => Number.isInteger(v) && v>0) || rows*cols>128 ||
          !Array.isArray(origin_2d) || origin_2d.length!==2 || !origin_2d.every(Number.isFinite) ||
          ![arr.min_web_mm??0,arr.min_margin_mm??0].every(v=>Number.isFinite(v)&&v>=0) ||
          ![pitch_x,pitch_y,diameter_mm].every(Number.isFinite)||diameter_mm<=0||
          (rows>1 && pitch_y<=0) || (cols>1 && pitch_x<=0)) throw new Error('INVALID_HOLE_ARRAY')
      for (let row=0; row<rows; row++) for (let col=0; col<cols; col++) {
        const x=origin_2d[0]+col*pitch_x, y=origin_2d[1]+row*pitch_y
        if (arr.skip_regions?.some(b=>x>=b.x_min && x<=b.x_max && y>=b.y_min && y<=b.y_max)) continue
        const generatedId=`${arr.id}_${row}_${col}`
        arrayLimits.set(generatedId,{margin:arr.min_margin_mm??0,web:arr.min_web_mm??0})
        holes.push({id: generatedId, x,y,diameter: diameter_mm,
          ...cut})
      }
    }
    if (holes.length > 128) throw new Error('HOLE_LIMIT')
    const ids = new Set()
    if (holes.length) {
      const hx=s[0]/rawS[0], hy=s[1]/rawS[1]
      partObj.holes = holes.map((h,i) => {
        const {through,depth:localDepth}=holeDepth(h,rawS[2],sp.id+'.holes['+i+']')
        const id=String(h.id ?? 'H'+(i+1)), diameter=h.diameter ?? h.d ?? h.diameter_mm
        if (Object.hasOwn(sp.hole_positions??{},id)) {
          const pos=sp.hole_positions[id]
          h={...h,x:pos?.x,y:pos?.y}
        }
        const depth=through ? s[2] : r3(localDepth*s[2]/rawS[2])
        if (!id || ids.has(id) || ![h.x,h.y,diameter,depth].every(Number.isFinite) || diameter<=0 ||
            depth<=0 || (!through && depth>=s[2])) throw new Error('INVALID_HOLE ' + id)
        ids.add(id)
        const {depth_mm,...rest}=h
        return { ...rest,id,x:r3(h.x*hx),y:r3(h.y*hy),diameter:r3(diameter*Math.min(1,hx,hy)),depth,through,face:h.face ?? 'A' }
      })
    }
    for(const h of partObj.holes??[]){
      const limits=arrayLimits.get(h.id)
      if(!limits)continue
      const edge=edgeClearance(profile,s,h.x,h.y,h.diameter/2)
      if(edge==null)throw Error('EDGE_MARGIN_UNVERIFIED '+h.id)
      if(edge+0.001<limits.margin)throw Error('HOLE_ARRAY_MARGIN '+h.id)
      if((partObj.holes??[]).some(other=>other.id!==h.id &&
        Math.hypot(h.x-other.x,h.y-other.y)-(h.diameter+other.diameter)/2+0.001<limits.web))
        throw Error('HOLE_ARRAY_WEB '+h.id)
    }
    if (Object.keys(sp.hole_positions??{}).some(id=>!ids.has(id))) throw Error('MISSING_MOVED_HOLE '+id)
    if (Array.isArray(sp.machining) && sp.machining.length) partObj.machining = sp.machining
    if (Array.isArray(sp.drills) && sp.drills.length) partObj.drills = sp.drills
    return partObj
  })

  if (!Array.isArray(p.feature_mapping)) throw Error('INVALID_FEATURE_MAPPING')
  const featureMapping = p.feature_mapping.map(m=>{
    const ids=m?.part_ids ?? (m?.part_id?[m.part_id]:[])
    if (!Array.isArray(ids)||!ids.length||ids.some(id=>!partIds.has(id))||
        (m.part_id!=null&&(!ids.includes(m.part_id)||ids.length!==1))) throw Error('INVALID_FEATURE_PARTS')
    return {...m,part_ids:ids}
  })
  const { interfaces, tolerances, datums } = p
  if (!Array.isArray(interfaces)||interfaces.some(v=>!Array.isArray(v?.parts)||v.parts.length<2||
      new Set(v.parts).size!==v.parts.length||v.parts.some(id=>!partIds.has(id)))) throw Error('INVALID_INTERFACE_PARTS')
  for(const item of interfaces){
    if(!['coaxial','contact'].includes(item.kind))continue
    if(item.parts.length!==2||item.require_contact!=null&&typeof item.require_contact!=='boolean'||
      item.tolerance_mm!=null&&(!Number.isFinite(item.tolerance_mm)||item.tolerance_mm<0))
      throw Error('INVALID_INTERFACE_CONSTRAINT')
  }
  if (![tolerances,datums].every(Array.isArray)) throw Error('INVALID_DECLARATIONS')
  const graph = finalizeGenericGraph({
    display_name: p.display_name || 'Design',
    parameters: p,
    default_material_id: defaultMat.id,
    partsList,
    interfaces,
    tolerances,
    datums,
    extraMetrics: {
      form_style: p.form_style || 'custom',
      mapped_visual_features: featureMapping.length,
    }
  })
  for (const [axis, name] of ['width','depth','height'].entries()) {
    const limit = p[`max_overall_${name}_mm`]
    if (limit != null && (!Number.isFinite(limit)||limit<=0||graph.envelope_mm[axis]>limit+0.001)) throw Error('ENVELOPE_LIMIT '+name+' measured_mm='+graph.envelope_mm.join('x')+' limit_mm='+limit)
  }
  if(Object.hasOwn(p,'axis_layout'))verifyAxis(graph,p.axis_layout,edgeClearance)
  graph.feature_mapping = featureMapping
  return graph
}
/**
 * Derive orthogonal PartManufacturingSpec records for every part in a compiled construction graph.
 * Explicit partOverrides take precedence; unknown/undeclared process stays null (never guessed).
 */
export function extractPartManufacturingSpecs(compiledGraph, {
  product_id = null,
  revision_id = null,
  geometry_ref = null,
  part_overrides = {}
} = {}) {
  const specs = {}
  for (const part of compiledGraph.parts_manifest ?? []) {
    const common=part_overrides.__DEFAULT__ ?? {}
    const local=part_overrides[part.id] ?? {}
    const ov={...common,...local,manufacturing_constraints:{...common.manufacturing_constraints,...local.manufacturing_constraints}}
    const partCmf = compiledGraph.cmf_by_part?.[part.id] ?? {}
    specs[part.id] = createPartManufacturingSpec({
      part_id: part.id,
      product_id,
      revision_id,
      functional_role: part.role ?? null,
      material_id: part.material ?? compiledGraph.default_material_id ?? null,
      process_id: local.process_id ?? getProcessProfile(part.process)?.process_id ?? common.process_id ?? null,
      geometry_ref: geometry_ref ?? ov.geometry_ref,
      temper: ov.temper ?? null,
      surface_treatment: ov.surface_treatment ?? partCmf.surface_treatment ?? null,
      coating_thickness_um: ov.coating_thickness_um ?? partCmf.coating_thickness_um ?? null,
      appearance_color_hex: partCmf.color_hex ?? ov.color_hex ?? null,
      dimensional_constraints: {
        size_mm: part.size_mm ?? null,
        ...(ov.dimensional_constraints ?? {})
      },
      manufacturing_constraints: {
        ...(ov.manufacturing_constraints ?? {})
      }
    })
  }
  return { parts: specs }
}

// A flat plate's local extrusion is a useful preflight. Formed profiles
// require independent wall measurements, never the size of a bounding box.
export function checkSheetDeclarations(graph, specs) {
  for (const spec of Object.values(specs)) {
    if (spec.process_id !== 'sheet_metal') continue
    const part = graph.inputs.parts[spec.part_id]
    const flat = part && part.profile.type !== 'revolve' &&
      (part.profile.type !== 'polygon' || part.size_mm[2] <= Math.min(...part.size_mm.slice(0,2)))
    const thickness = flat ? part.size_mm[2] : null
    const range = resolveMaterialProcessability(spec.material_id)?.sheet_metal?.thickness_range_mm
    const gauge = sheetGauge(spec.manufacturing_constraints, thickness, range)
    if ([gauge.matches_nominal, gauge.nominal_in_range, gauge.measured_in_range].includes(false))
      throw Error('SHEET_THICKNESS_CONFLICT ' + spec.part_id)
  }
}

// Resolve generated parts without adding them to the authored CAD inputs.
export function effectiveParts(inputs) {
  return Object.keys(inputs.connections).length ? machineAssembly(inputs).parts : inputs.parts
}

// Bind each declared body to its own physical inputs. Changing a load, margin,
// body order or decimal spelling must not refresh an unrelated stale body.
function bodyBinding(part, candidate, body) {
  const overrides = candidate.part_manufacturing_overrides
  const local = overrides?.[part.id], common = overrides?.__DEFAULT__
  const treatment = ['temper','surface_treatment','coating_thickness_um'].map(k=>local?.[k] ?? common?.[k] ?? null)
  const {origin_mm,axes,material,...shape} = part
  const scalar = value => String(mm(value))
  return {
    mass: { input: scalar(body.mass_kg), basis: stableHash([shape,material,treatment]) },
    center: { input: body.center_of_mass_mm.map(scalar).join(','), basis: stableHash([shape,origin_mm,axes]) }
  }
}

export function bindFloorInputs(candidate, graph) {
  const inputs = graph.floor_check_inputs
  if (!inputs) return
  if (!Array.isArray(inputs.bodies) || !Array.isArray(inputs.supports) || inputs.bodies.length>64 || inputs.supports.length>64)
    throw Error('INVALID_FLOOR_INPUTS')
  const before = candidate.floor_bindings ?? {}
  const parts = effectiveParts(graph.inputs)
  candidate.floor_bindings = Object.fromEntries(inputs.bodies.map(body=>{
    const id = body.id
    if (!Array.isArray(body.center_of_mass_mm) || body.center_of_mass_mm.length!==3) throw Error('INVALID_FLOOR_BODY')
    if (!Object.hasOwn(parts,id)) return [id,null]
    const binding = bodyBinding(parts[id],candidate,body)
    for (const key of ['mass','center']) {
      if (before[id]?.[key]?.input === binding[key].input) binding[key] = before[id][key]
    }
    return [id,binding]
  }))
}

// Only certify support locations on known horizontal end faces. An envelope
// alone includes empty space around cylinders, at rounded corners and in bores.
function supportsFloor(part, point) {
  const {axes,origin_mm,profile,size_mm,holes=[]} = part
  if (!axes || Math.abs(axes[2][2]) !== 1 || part.drills?.length || part.machining?.length) return false
  const high = axes[2][2] < 0
  const [x,y,z] = axes.map(axis=>axis.reduce((s,k,i)=>s+k*(Number(point[i])-origin_mm[i]),0))
  if (Math.abs(z-(high?size_mm[2]:0))>1e-6) return false
  const edge = edgeClearance(profile,size_mm,x,y,0)
  return edge !== null && edge >= -1e-6 && !holes.some(h=>
    (h.through || h.face===(high?'A':'B')) && Math.hypot(x-h.x,y-h.y) < h.diameter/2)
}

function floorInputsCurrent(graph, candidate) {
  const {bodies, supports, load_cases} = graph.floor_check_inputs
  const parts = effectiveParts(graph.inputs)
  if (bodies.length !== Object.keys(parts).length || !Array.isArray(load_cases)) return false
  // These bounds can disprove a point attachment, not establish contact.
  const boundsByPart = new Map()
  const contains = (bounds, point) => bounds && Array.isArray(point) && point.length===3 &&
    point.every((v,i)=>Number(v)>=bounds[i]-1e-6 && Number(v)<=bounds[i+3]+1e-6)
  for (const body of bodies) {
    if (!Object.hasOwn(parts,body.id)) return false
    const part = parts[body.id], bounds = profileBounds(part)
    if (bounds[2]<-1e-6 || !contains(bounds,body.center_of_mass_mm)) return false
    boundsByPart.set(body.id,bounds)
    const current = bodyBinding(part,candidate,body)
    const bound = candidate?.floor_bindings?.[body.id]
    for (const key of ['mass','center']) {
      if (bound?.[key]?.input !== current[key].input || bound[key].basis !== current[key].basis) return false
    }
  }
  for (const load of load_cases) {
    if (!Array.isArray(load?.point_loads) ||
        load.point_loads.some(p=>!contains(boundsByPart.get(p?.part_id),p?.point_mm))) return false
  }
  return supports.every(s=>Array.isArray(s?.point_mm) && s.point_mm.length===3 &&
    Object.hasOwn(parts,s.part_id) && supportsFloor(parts[s.part_id],s.point_mm))
}

function staleFloor() {
  return {check_id:'FLOOR_EQUILIBRIUM',target:'floor',status:'INCOMPLETE',reason:'FLOOR_INPUTS_REQUIRE_REVIEW',
    note:'Refresh mass, center of mass and supports for the current parts and materials before rechecking.'}
}

// Preserve historical files but never import an unbound result as a current pass.
export function checkStoredFloor(candidate) {
  if (candidate.floor_bindings || !candidate.engineering_checks?.some(c=>c.check_id==='FLOOR_EQUILIBRIUM')) return
  candidate.engineering_checks = candidate.engineering_checks.map(c=>c.check_id==='FLOOR_EQUILIBRIUM'?staleFloor():c)
  candidate.checks_stale = true
}

export function runGenericEngineeringChecks(graph,assembly,candidate) {
  const checks = []
  const declared=Object.keys(graph.inputs.connections).length
  if(declared)checks.push({check_id:'CONNECTION_FIT',target:'assembly',declared_connections:declared,
    checked_connections:assembly?.checked_connections??0,failures:assembly?.failed_connections??[],
    status:assembly?.failed_connections?.length?'FAIL':assembly?.checked_connections===declared?'PASS':'INCOMPLETE'})
  if (graph.floor_check_inputs && !floorInputsCurrent(graph,candidate)) {
    checks.push(staleFloor())
  } else if (graph.floor_check_inputs) {
    const receipt = compute('engineering.floor_equilibrium', graph.floor_check_inputs)
    const cases = receipt.result.load_cases
    const status = receipt.result.status
    checks.push({
      check_id: 'FLOOR_EQUILIBRIUM',
      target: 'floor',
      algorithm: receipt.algorithm,
      status: status === 'WITHIN_ASSUMPTIONS' ? 'PASS' : status,
      load_cases: Object.fromEntries(
        Object.entries(cases).map(([k, v]) => [k, { status: v.status, min_edge_mm: v.minimum_edge_distance_mm }])
      ),
      input_sha256: receipt.input_sha256,
      result_sha256: receipt.result_sha256,
      implementation_sha256: receipt.backend.implementation_sha256
    })
  }
  if (!graph.floor_check_inputs || graph.interfaces.length || graph.tolerances.length || graph.datums.length) {
    checks.push({check_id:'ENGINEERING_SCOPE',target:'assembly',status:'INCOMPLETE',
      note:'Provide explicit load cases for equilibrium. Declared interfaces, datums and tolerances need separate evidence.'})
  }
  return checks
}

export function evaluateCompletionState(livingState) {
  const hasCommittedRev = (livingState?.current_revision?.revision ?? 0) > 0 && Boolean(livingState?.current_revision?.revision_sha256)
  const hasParts = (livingState?.product_structure?.committed?.part_ids?.length ?? 0) > 0
  const geomPass = livingState?.verification_status?.active_candidate_geometry === 'PASS'
  const engStatus = livingState?.verification_status?.active_candidate_engineering
  const blockingUnknowns = (livingState?.unknowns ?? []).filter(u => u.blocking)
  const blockingIssues = (livingState?.known_issues ?? []).filter(i => i.severity === 'BLOCKER' && i.status === 'FAIL')
  const active=livingState?.active_candidate
  if (!hasCommittedRev || !hasParts || !geomPass || active?.status!=='COMMITTED' ||
      active.committed_revision_sha256!==livingState.current_revision.revision_sha256) {
    return {
      state: 'IN_PROGRESS',
      label: 'In Progress (Exploration)',
      prototype_complete: false,
      engineering_complete: false,
      production_ready: false,
      reasons: ['Requires committed parametric DesignRevision with verified OCCT geometry']
    }
  }

  {
    const reasons = []
    if (blockingUnknowns.length) reasons.push(`${blockingUnknowns.length} blocking UNKNOWN engineering parameter(s)`)
    if (blockingIssues.length) reasons.push(`${blockingIssues.length} failing engineering/geometry blocker(s)`)
    if (engStatus !== 'PASS_WITHIN_ASSUMPTIONS') reasons.push(`Engineering verification status is ${engStatus ?? 'INCOMPLETE'}`)
    return {
      state: 'PROTOTYPE_COMPLETE',
      label: 'Prototype Complete',
      prototype_complete: true,
      engineering_complete: false,
      production_ready: false,
      reasons: [...reasons,'Prototype scope only. Production qualification requires separate evidence.']
    }
  }
}
