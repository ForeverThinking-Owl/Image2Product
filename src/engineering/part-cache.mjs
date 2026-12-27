// Preview geometry is scoped to the current process. Full validation always uses the complete assembly.
import { machineAssembly } from './joints.mjs'
import { meshCoordinateBudget,previewSolids } from './solid.mjs'
import { candidatePairs } from './broad-phase.mjs'
import { createHash } from 'node:crypto'
import { artifacts as buildCadArtifacts } from './cad.mjs'
import { meshes as parseGlbMeshes } from './mesh.mjs'

export const PART_CACHE_SCHEMA = 'i2p-part-geometry-cache/1.0'
export const PART_CACHE_KERNEL = 'replicad-opencascadejs@1.2.1'

function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonicalStringify).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}'
}

/**
 * Strip pure display/CMF fields (color_hex, finish, roughness, etc.) from a part's
 * geometry cache key so pure color edits achieve 100% OCCT cache hits!
 */
export function computePartGeometryCacheKey(partDef) {
  const geomOnly = {
    schema: PART_CACHE_SCHEMA,
    kernel: PART_CACHE_KERNEL,
    unit: 'mm',
    id: partDef.id,
    origin_mm: partDef.origin_mm,
    size_mm: partDef.size_mm,
    axes: partDef.axes,
    profile: partDef.profile,
    holes: partDef.holes ?? null,
    hole_arrays: partDef.hole_arrays ?? null,
    fillet_edges: partDef.fillet_edges ?? null,
    fillet_mm: partDef.fillet_mm ?? null,
    shell_spec: partDef.shell_spec ?? null,
    machining: partDef.machining ?? null,
    drills: partDef.drills ?? null
  }
  return createHash('sha256').update(canonicalStringify(geomOnly)).digest('hex').slice(0, 24)
}

// Bound the LRU by geometry volume so a large collection of simple instances can stay warm.
const cache=new Map()
let cachedCoordinates=0
function remember(key,entry) {
  cachedCoordinates-=cache.get(key)?.triangles.length??0
  cache.delete(key)
  cache.set(key,entry)
  cachedCoordinates+=entry.triangles.length
  while(cachedCoordinates>meshCoordinateBudget) {
    const oldest=cache.keys().next().value
    cachedCoordinates-=cache.get(oldest).triangles.length
    cache.delete(oldest)
  }
}

export function measuredBounds(measurements, expectedIds) {
  const all=Object.values(measurements??{}).map(m=>m?.bounds_mm)
  if (!expectedIds.length || expectedIds.some(id=>!measurements?.[id]) ||
      all.some(b=>!Array.isArray(b)||b.length!==6||!b.every(Number.isFinite)||[0,1,2].some(i=>b[i+3]<=b[i])))
    throw new Error('INCOMPLETE_PART_MEASUREMENTS')
  return [0,1,2].map(i=>+(Math.max(...all.map(b=>b[i+3]))-Math.min(...all.map(b=>b[i]))).toFixed(8))
}

export function assertAssemblySupported(graph) {
  const partEntries = Object.entries(graph.inputs?.parts ?? {})
  for (const [id, spec] of partEntries) {
    if (spec.hole_arrays?.length || Number(spec.fillet_mm)>0 || spec.fillet_edges?.length || spec.shell_spec)
      throw new Error('ASSEMBLY_FEATURE_UNSUPPORTED ' + id + ': unexpanded arrays, arbitrary fillets and shells cannot be delivered')
  }
}

export async function buildAssemblyIncremental(compiledGraph, { bypassCache = false } = {}) {
  const t0 = performance.now()

  assertAssemblySupported(compiledGraph)
  const {inputs,method}=compiledGraph
  if (bypassCache) {
    const cad=await buildCadArtifacts(method,inputs)
    const measurements=cad.result.measurements
    const ids=compiledGraph.parts_manifest.map(p=>p.id)
    return {ok:true,mode:'full_no_cache',rebuilt_parts:ids,reused_parts:[],invalidated_parts:ids,
      triangles_by_part:parseGlbMeshes(cad.files['model.glb']),measurements,
      bounds_mm:measuredBounds(measurements,ids),cad,elapsed_ms:performance.now()-t0}
  }

  // Resolve dependent cuts and pins before hashing. A joint edit invalidates all
  // affected shapes, while unrelated subassemblies keep their cached geometry.
  const {parts}=machineAssembly(inputs)
  const groups=new Map(),pending={},rebuilt_parts=[],reused_parts=[]
  const instances=Object.values(parts).map(part=>{
    const {id,origin_mm}=part
    if (!/^[A-Za-z][\w-]{0,63}$/.test(id)||!Array.isArray(origin_mm)||origin_mm.length!==3||
        !origin_mm.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e6)) throw Error('INVALID_PREVIEW_PART')
    // Drill starts are world coordinates. Keep those jobs in the original frame.
    const offset=part.drills?.length?[0,0,0]:origin_mm
    const local=part.drills?.length?part:{...part,origin_mm:[0,0,0]}
    const key=computePartGeometryCacheKey({...local,id:null})
    let group=groups.get(key)
    if (!group) {
      group={id,key,entry:cache.get(key)}
      groups.set(key,group)
      if (!group.entry) {
        pending[id]=local
        rebuilt_parts.push(id)
      } else remember(key,group.entry)
    }
    if (group.entry || group.id!==id) reused_parts.push(id)
    return {id,offset,group}
  })
  if (rebuilt_parts.length) {
    const {triangles,report}=await previewSolids(pending)
    const byId=new Map(report.map(r=>[r.id,r]))
    for (const group of groups.values()) if (!group.entry) {
      const {id,key}=group
      group.entry={triangles:triangles[id],measurement:byId.get(id)}
      remember(key,group.entry)
    }
  }

  let remaining=meshCoordinateBudget
  const triangles_by_part={},measurements={}
  for (const {id,offset,group} of instances) {
    const {triangles,measurement}=group.entry
    if ((remaining-=triangles.length)<0) throw Error('MESH_LIMIT')
    triangles_by_part[id]=Array.from(triangles,(x,i)=>x+offset[i%3])
    measurements[id]={...measurement,id,bounds_mm:measurement.bounds_mm.map((x,i)=>x+offset[i%3])}
  }
  return {ok:true,mode:!rebuilt_parts.length?'cache_hit_100pct':groups.size===rebuilt_parts.length?'cold_cache_fill':'incremental_partial_rebuild',
    rebuilt_parts,reused_parts,invalidated_parts:rebuilt_parts,unique_shapes:groups.size,
    bounds_mm:measuredBounds(measurements,compiledGraph.parts_manifest.map(p=>p.id)),
    measurements,triangles_by_part,elapsed_ms:+(performance.now()-t0).toFixed(2)}
}

// AABB screening is advisory. Include cached neighbors even on a complete cache hit.
export function checkIncrementalPairwiseBounds(measurements, rebuiltPartIds = [], expectedIds = Object.keys(measurements ?? {})) {
  const ids=[...new Set([...expectedIds,...rebuiltPartIds])]
  const rows=[],missing=[],overlaps=[]
  for (const id of ids) {
    const b=measurements?.[id]?.bounds_mm
    if (!Array.isArray(b)||b.length!==6||!b.every(Number.isFinite)||[0,1,2].some(i=>b[i]>=b[i+3])) missing.push(id)
    else rows.push({id,bounds_mm:b})
  }
  // Count every overlap but bound the detail retained in the project journal.
  let overlap_count=0,remaining=256*1024
  for (const [a,b] of candidatePairs(rows)) {
    const overlap=[0,1,2].map(i=>Math.min(a.bounds_mm[i+3],b.bounds_mm[i+3])-Math.max(a.bounds_mm[i],b.bounds_mm[i]))
    if (!overlap.every(n=>n>0.5)) continue
    overlap_count++
    if (remaining>0) {
      const row={parts:[a.id,b.id],overlap_mm:overlap.map(n=>+n.toFixed(3))}
      remaining-=Buffer.byteLength(JSON.stringify(row))+1
      if (remaining>=0) overlaps.push(row)
    }
  }
  const compared=rows.length*(rows.length-1)/2
  return { checked_rebuilt_parts: rebuiltPartIds, compared, expected_pairs: ids.length * (ids.length - 1) / 2,
    missing, status: missing.length || !ids.length ? 'INCOMPLETE' : overlap_count ? 'REVIEW_REQUIRED' : 'CLEAR_WITHIN_AABB_SCOPE',
    overlap_count, details_truncated:overlap_count>overlaps.length, overlaps }
}
