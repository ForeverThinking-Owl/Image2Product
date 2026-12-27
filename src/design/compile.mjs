import {resolveAnyMaterial} from '../engineering/materials.mjs'
import {machineAssembly} from '../engineering/joints.mjs'
import { compute } from '../engineering/dispatch.mjs'
import { createPartManufacturingSpec, getProcessProfile } from '../engineering/processes.mjs'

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
  const job = { parts, connections }
  if (Object.keys(connections).length) {
    const built=machineAssembly(job)
    for(const [id,p] of Object.entries(built.parts)) if(!Object.hasOwn(parts,id)){
      cmfMap[id]={...resolveAnyMaterial(p.material),material_id:p.material}
      partsList.push({...p,cmf:cmfMap[id]})
    }
  }

  // Compute approximate overall & body-only envelopes + mass from part specs for pre-OCCT preview
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  let bMinX = Infinity, bMinY = Infinity, bMinZ = Infinity
  let bMaxX = -Infinity, bMaxY = -Infinity, bMaxZ = -Infinity
  for (const p of partsList) {
    const ux = p.axes[0], uy = p.axes[1], uz = p.axes[2]
    const corners = []
    for (const a of [0, p.size_mm[0]]) {
      for (const b of [0, p.size_mm[1]]) {
        for (const c of [0, p.size_mm[2]]) {
          corners.push([
            p.origin_mm[0] + a * ux[0] + b * uy[0] + c * uz[0],
            p.origin_mm[1] + a * ux[1] + b * uy[1] + c * uz[1],
            p.origin_mm[2] + a * ux[2] + b * uy[2] + c * uz[2]
          ])
        }
      }
    }
    const loX = Math.min(...corners.map(c => c[0])), hiX = Math.max(...corners.map(c => c[0]))
    const loY = Math.min(...corners.map(c => c[1])), hiY = Math.max(...corners.map(c => c[1]))
    const loZ = Math.min(...corners.map(c => c[2])), hiZ = Math.max(...corners.map(c => c[2]))
    minX = Math.min(minX, loX); maxX = Math.max(maxX, hiX)
    minY = Math.min(minY, loY); maxY = Math.max(maxY, hiY)
    minZ = Math.min(minZ, loZ); maxZ = Math.max(maxZ, hiZ)
    if (!p.is_protrusion) {
      bMinX = Math.min(bMinX, loX); bMaxX = Math.max(bMaxX, hiX)
      bMinY = Math.min(bMinY, loY); bMaxY = Math.max(bMaxY, hiY)
      bMinZ = Math.min(bMinZ, loZ); bMaxZ = Math.max(bMaxZ, hiZ)
    }
  }

  const envelope_mm = [r3(maxX - minX), r3(maxY - minY), r3(maxZ - minZ)]
  const body_envelope_mm = Number.isFinite(bMinX)
    ? [r3(bMaxX - bMinX), r3(bMaxY - bMinY), r3(bMaxZ - bMinZ)]
    : [...envelope_mm]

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
      declared_interfaces:interfaces.length, declared_connections:Object.keys(connections).length,
      envelope_mm,
      body_envelope_mm,
      material_id: default_material_id,
      ...extraMetrics
    }
  }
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
  interfaces: [],
  tolerances: [],
  datums: [],

}

const partFields=new Set(['id','shape','role','size_mm','origin_mm','orientation','axes','profile','points_mm','material_id','process',
  'cmf','corner_radius_mm','corner_radius_ratio','holes','hole_arrays','hole_positions','is_protrusion','machining','drills','fillet_edges','fillet_mm','shell_spec'])

export function compileDesign(raw = {}) {
  for (const key of Object.keys(raw)) if (!Object.hasOwn(defaults,key)) throw Error('UNSUPPORTED_PARAMETER '+key)
  const p = { ...defaults, ...raw }
  const rawSpecs = Array.isArray(p.parts_spec) ? p.parts_spec : []
  if (!rawSpecs.length) {
    throw new Error('PARTS_SPEC_REQUIRED: Provide at least one declarative OCCT part in parts_spec')
  }
  if (rawSpecs.length > 128) {
    throw new Error('MAX_128_PARTS_EXCEEDED')
  }

  const defaultMat = resolveAnyMaterial(p.material_id || 'UNSPECIFIED')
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

  if (mergedSpecs.length > 128) throw new Error('MAX_128_PARTS_EXCEEDED')
  for (const sp of mergedSpecs) {
    for (const key of Object.keys(sp)) if (!partFields.has(key)) throw Error('UNSUPPORTED_PART_FIELD '+key)
    if (sp.process && sp.process!=='UNSPECIFIED' && !getProcessProfile(sp.process)) throw Error('UNKNOWN_PROCESS '+sp.process)
    if (!Array.isArray(sp.size_mm) || sp.size_mm.length !== 3 || !sp.size_mm.every(v => Number.isFinite(v) && v > 0))
      throw new Error('INVALID_PART_SIZE ' + sp.id)
    if (sp.origin_mm != null && (!Array.isArray(sp.origin_mm) || sp.origin_mm.length !== 3 || !sp.origin_mm.every(Number.isFinite)))
      throw new Error('INVALID_PART_ORIGIN ' + sp.id)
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
    const rawPartPatchCmf = patches[id]?.cmf && typeof patches[id].cmf === 'object' ? patches[id].cmf : null
    const cmfOverride = {
      ...(p.default_cmf ?? {}),
      ...(sp.cmf && typeof sp.cmf === 'object' ? sp.cmf : {}),
      ...(rawPartPatchCmf ? rawPartPatchCmf : {})
    }
    const finalCmf = { ...resolvedMat, ...cmfOverride, material_id: resolvedMat.id }

    const axes = resolveOrientationAxes(sp.orientation, sp.axes)
    const rawO = (sp.origin_mm ?? [0, 0, 0]).map(Number)
    const rawS = (sp.size_mm).map(Number)
    const shape = String(sp.shape ?? '').toLowerCase()
    if (!shape) throw Error('PART_SHAPE_REQUIRED '+id)
    // A nonuniform world transform may shear a rotated part. Never approximate it.
    const vectors=axes.map(v=>v.map((x,i)=>x*scale[i]))
    const factors=vectors.map(v=>Math.hypot(...v))
    const scaledAxes=vectors.map((v,i)=>v.map(x=>x/factors[i]))
    resolveOrientationAxes(null,scaledAxes)
    const o=rawO.map((x,i)=>r3(x*scale[i]))
    const s=rawS.map((x,i)=>r3(x*factors[i]))
    if (s.some(x=>!Number.isFinite(x)||x<=0)) throw Error('INVALID_SCALED_SIZE '+id)
    let profile
    if (shape === 'rounded_box') {
      const radius = sp.corner_radius_mm ?? (Math.min(s[0],s[1]) * sp.corner_radius_ratio)
      if (!(radius > 0 && radius < Math.min(s[0],s[1])/2)) throw new Error('INVALID_CORNER_RADIUS')
      profile = { type: 'box', corner_radius_mm: radius }
    } else if (shape === 'bezier') {
      if (!Array.isArray(sp.profile?.path)) throw new Error('BEZIER_PATH_REQUIRED')
      profile = { type: 'bezier', path: sp.profile.path }
    } else if (shape === 'cylinder') {
      profile = { type: 'cylinder' }
      if (rawS[0]!==rawS[1] || s[0]!==s[1]) throw Error('CYLINDER_DIAMETERS_MUST_MATCH '+id)
    } else if (shape === 'polygon') {
      const pts = sp.points_mm ?? sp.profile?.points_mm
      if (!Array.isArray(pts) || pts.length < 3) throw new Error(`INVALID_POLYGON_PART ${id}`)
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
    for (const arr of sp.hole_arrays ?? []) {
      const { rows=1, cols=1, pitch_x=0, pitch_y=0, origin_2d, diameter_mm } = arr
      if (!arr.id || ![rows,cols].every(v => Number.isInteger(v) && v>0) || rows*cols>128 ||
          !Array.isArray(origin_2d) || origin_2d.length!==2 || !origin_2d.every(Number.isFinite) ||
          ![arr.min_web_mm??0,arr.min_margin_mm??0].every(v=>Number.isFinite(v)&&v>=0) ||
          (rows>1 && pitch_y < diameter_mm + (arr.min_web_mm ?? 0)) ||
          (cols>1 && pitch_x < diameter_mm + (arr.min_web_mm ?? 0))) throw new Error('INVALID_HOLE_ARRAY')
      for (let row=0; row<rows; row++) for (let col=0; col<cols; col++) {
        const x=origin_2d[0]+col*pitch_x, y=origin_2d[1]+row*pitch_y
        if (arr.skip_regions?.some(b=>x>=b.x_min && x<=b.x_max && y>=b.y_min && y<=b.y_max)) continue
        if (Math.min(x,y,rawS[0]-x,rawS[1]-y)-diameter_mm/2 < (arr.min_margin_mm ?? 0))
          throw new Error('HOLE_ARRAY_MARGIN')
        const generatedId=`${arr.id}_${row}_${col}`
        arrayLimits.set(generatedId,{margin:arr.min_margin_mm??0,web:arr.min_web_mm??0})
        holes.push({id: generatedId, x,y,diameter: diameter_mm,
          face:arr.face, through: arr.through ?? true, depth: arr.depth_mm})
      }
    }
    if (holes.length > 128) throw new Error('HOLE_LIMIT')
    const ids = new Set()
    if (holes.length) {
      const hx=s[0]/rawS[0], hy=s[1]/rawS[1]
      partObj.holes = holes.map((h,i) => {
        const id=String(h.id ?? 'H'+(i+1)), diameter=h.diameter ?? h.d ?? h.diameter_mm
        const pos=sp.hole_positions?.[id]
        if (pos) h={...h,x:pos.x,y:pos.y}
        const through=h.through ?? (h.depth == null && h.depth_mm == null)
        const depth=through ? s[2] : r3((h.depth ?? h.depth_mm)*s[2]/rawS[2])
        if (!id || ids.has(id) || ![h.x,h.y,diameter,depth].every(Number.isFinite) || diameter<=0 ||
            depth<=0 || (!through && depth>=s[2])) throw new Error('INVALID_HOLE ' + id)
        ids.add(id)
        return { ...h,id,x:r3(h.x*hx),y:r3(h.y*hy),diameter:r3(diameter*Math.min(1,hx,hy)),depth,through,face:h.face ?? 'A' }
      })
    }
    for(const h of partObj.holes??[]){
      const limits=arrayLimits.get(h.id)
      if(!limits)continue
      const radius=profile.type==='box'?profile.corner_radius_mm??0:0
      const qx=Math.abs(h.x-s[0]/2)-s[0]/2+radius,qy=Math.abs(h.y-s[1]/2)-s[1]/2+radius
      const edge=radius-Math.hypot(Math.max(qx,0),Math.max(qy,0))-Math.min(Math.max(qx,qy),0)-h.diameter/2
      if(edge+0.001<limits.margin)throw Error('HOLE_ARRAY_MARGIN '+h.id)
      if((partObj.holes??[]).some(other=>other.id!==h.id &&
        Math.hypot(h.x-other.x,h.y-other.y)-(h.diameter+other.diameter)/2+0.001<limits.web))
        throw Error('HOLE_ARRAY_WEB '+h.id)
    }
    if (Object.keys(sp.hole_positions??{}).some(id=>!ids.has(id))) throw Error('MISSING_MOVED_HOLE '+id)
    if (Array.isArray(sp.fillet_edges) && sp.fillet_edges.length) partObj.fillet_edges = sp.fillet_edges
    if (shape !== 'rounded_box' && sp.fillet_mm) partObj.fillet_mm = sp.fillet_mm
    if (sp.shell_spec && typeof sp.shell_spec === 'object') partObj.shell_spec = sp.shell_spec
    if (Array.isArray(sp.machining) && sp.machining.length) partObj.machining = sp.machining
    if (Array.isArray(sp.drills) && sp.drills.length) partObj.drills = sp.drills
    return partObj
  })

  const featureMapping = Array.isArray(p.feature_mapping) ? p.feature_mapping : []
  const { interfaces, tolerances, datums } = p
  if (!Array.isArray(interfaces)||interfaces.some(v=>!Array.isArray(v?.parts)||v.parts.length<2||
      new Set(v.parts).size!==v.parts.length||v.parts.some(id=>!partIds.has(id)))) throw Error('INVALID_INTERFACE_PARTS')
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
      appearance_color_hex: ov.color_hex ?? partCmf.color_hex ?? null,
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

export function runGenericEngineeringChecks(graph,assembly) {
  const checks = []
  const declared=Object.keys(graph.inputs.connections).length
  if(declared)checks.push({check_id:'CONNECTION_FIT',target:'assembly',declared_connections:declared,
    checked_connections:assembly?.checked_connections??0,failures:assembly?.failed_connections??[],
    status:assembly?.failed_connections?.length?'FAIL':assembly?.checked_connections===declared?'PASS':'INCOMPLETE'})
  if (graph.floor_check_inputs) {
    const receipt = compute('engineering.floor_equilibrium', graph.floor_check_inputs)
    const cases = receipt.result.load_cases
    const fails = Object.entries(cases).filter(([, c]) => c.status !== 'WITHIN_ASSUMPTIONS')
    checks.push({
      check_id: 'FLOOR_EQUILIBRIUM',
      target: 'floor',
      algorithm: receipt.algorithm,
      status: fails.length ? 'FAIL' : 'PASS',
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
