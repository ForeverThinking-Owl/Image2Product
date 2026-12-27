// Content-Hashed Part-Level Incremental OCCT Geometry & Mesh Cache (P0-03).
// Reuses the exact pinned OCCT WASM kernel (skills/image2product/scripts/native/cad.mjs)
// — zero second CAD kernel, zero fake geometry.
//
// Key covers: canonical part geometry spec, unit ('mm'), kernel version ('replicad-opencascadejs@1.2.1'),
// and schema version. Pure appearance/color changes hit 100% of cached parts (0 ms OCCT);
// local feature edits (e.g. moving a hole on 1 part) rebuild ONLY the affected part and reuse all
// untouched parts, then re-verify affected margins, assembly bounds, and interference.
import { createHash } from 'node:crypto'
import { artifacts as buildCadArtifacts } from '../../skills/image2product/scripts/native/cad.mjs'
import { meshes as parseGlbMeshes } from '../../skills/image2product/scripts/native/observe.mjs'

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

// Process-wide bounded LRU cache (part key -> { triangles, measurement, build_ms, glb_bytes })
const PART_CACHE = new Map()
const MAX_CACHE_ENTRIES = 256

function setCached(key, entry) {
  if (PART_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldest = PART_CACHE.keys().next().value
    if (oldest) PART_CACHE.delete(oldest)
  }
  PART_CACHE.set(key, entry)
}

export function clearPartGeometryCache() {
  PART_CACHE.clear()
}

export function getPartGeometryCacheStats() {
  return { entries: PART_CACHE.size, max_entries: MAX_CACHE_ENTRIES, kernel: PART_CACHE_KERNEL }
}

/**
 * Build or incrementally update a multi-part generic_assembly using content-hashed
 * per-part OCCT caching. When `bypassCache = true`, runs a clean full multi-part OCCT build
 * (used for exact parity verification!).
 */
export function measuredBounds(measurements, expectedIds) {
  if (!expectedIds.length || expectedIds.some(id => {
    const bounds = measurements?.[id]?.bounds_mm
    return !Array.isArray(bounds) || bounds.length !== 6 || !bounds.every(Number.isFinite)
  })) throw new Error('INCOMPLETE_PART_MEASUREMENTS')
  return computeAssemblyBoundsFromMeasurements(measurements)
}

function computeAssemblyBoundsFromMeasurements(measurements, fallback) {
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (const m of Object.values(measurements ?? {})) {
    const b = m?.bounds_mm
    if (!Array.isArray(b) || b.length !== 6) continue
    if (b[0] < minX) minX = b[0]; if (b[1] < minY) minY = b[1]; if (b[2] < minZ) minZ = b[2]
    if (b[3] > maxX) maxX = b[3]; if (b[4] > maxY) maxY = b[4]; if (b[5] > maxZ) maxZ = b[5]
  }
  return Number.isFinite(minX)
    ? [+(maxX - minX).toFixed(3), +(maxY - minY).toFixed(3), +(maxZ - minZ).toFixed(3)]
    : fallback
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

  // Support all non-bookcase multi-part object graphs (compiledGraph.inputs.parts as object map)
  if (compiledGraph.use_profile_assembly || !compiledGraph.inputs?.parts || typeof compiledGraph.inputs.parts !== 'object' || Array.isArray(compiledGraph.inputs.parts)) {
    const job = compiledGraph.use_profile_assembly ? compiledGraph.stage?.job : compiledGraph.inputs
    const cad = await buildCadArtifacts(compiledGraph.use_profile_assembly ? 'profile.design' : compiledGraph.method,
      job, undefined, Boolean(compiledGraph.use_profile_assembly))
    const tris = parseGlbMeshes(cad.files['model.glb'])
    return {
      ok: true,
      mode: 'full_fallback',
      rebuilt_parts: Object.keys(tris),
      reused_parts: [],
      invalidated_parts: Object.keys(tris),
      triangles_by_part: tris,
      measurements: cad.result.measurements ?? {},
      bounds_mm: computeAssemblyBoundsFromMeasurements(cad.result.measurements, compiledGraph.envelope_mm),
      cad,
      elapsed_ms: +(performance.now() - t0).toFixed(2)
    }
  }

  const partEntries = Object.entries(compiledGraph.inputs.parts)
  const parts = partEntries.map(([id, def]) => ({ ...def, id: def.id ?? id }))

  assertAssemblySupported(compiledGraph)
  if (bypassCache) {
    const cad = await buildCadArtifacts(compiledGraph.method, compiledGraph.inputs, compiledGraph.fabrication ?? null, false)
    const tris = parseGlbMeshes(cad.files['model.glb'])
    // Warm cache from full build measurements & meshes
    for (const part of parts) {
      const key = computePartGeometryCacheKey(part)
      if (tris[part.id]) {
        setCached(key, {
          part_id: part.id,
          key,
          triangles: tris[part.id],
          measurement: cad.result.measurements?.[part.id] ?? null
        })
      }
    }
    return {
      ok: true,
      mode: 'full_no_cache',
      rebuilt_parts: parts.map(p => p.id),
      reused_parts: [],
      invalidated_parts: parts.map(p => p.id),
      triangles_by_part: tris,
      measurements: cad.result.measurements ?? {},
      bounds_mm: computeAssemblyBoundsFromMeasurements(cad.result.measurements, compiledGraph.envelope_mm),
      cad,
      elapsed_ms: +(performance.now() - t0).toFixed(2)
    }
  }

  // Classify parts into cache hits vs cache misses
  const hits = []
  const misses = []
  for (const part of parts) {
    const key = computePartGeometryCacheKey(part)
    const cached = PART_CACHE.get(key)
    if (cached) hits.push({ part, key, cached })
    else misses.push({ part, key })
  }

  // Preview and delivery must agree on supported geometry. Never substitute a box study.
  if (misses.length) {
    const subset = Object.fromEntries(misses.map(({part}) => [part.id,part]))
    const cad = await buildCadArtifacts(compiledGraph.method, {parts:subset}, undefined, false)
    const tris = parseGlbMeshes(cad.files['model.glb'])
    for (const miss of misses) {
      const id = miss.part.id
      if (!tris[id]?.length || !cad.result.measurements?.[id]) throw Error('INCOMPLETE_PART_GEOMETRY ' + id)
      miss.cached = {part_id:id, key:miss.key, triangles:tris[id], measurement:cad.result.measurements[id]}
      setCached(miss.key,miss.cached)
    }
  }

  // Keep references for this request even if another assembly evicts a cached part.
  const entries = new Map([...hits,...misses].map(({ part,cached }) => [part.id,cached]))
  const triangles_by_part = {}
  const measurements = {}
  for (const {id} of parts) {
    const entry = entries.get(id)
    triangles_by_part[id] = entry.triangles
    measurements[id] = entry.measurement
  }
  const bounds_mm = measuredBounds(measurements,parts.map(p=>p.id))

  return {
    ok: true,
    mode: misses.length === 0 ? 'cache_hit_100pct' : (hits.length > 0 ? 'incremental_partial_rebuild' : 'cold_cache_fill'),
    rebuilt_parts: misses.map(m => m.part.id),
    reused_parts: hits.map(h => h.part.id),
    invalidated_parts: misses.map(m => m.part.id),
    triangles_by_part,
    measurements,
    bounds_mm,
    elapsed_ms: +(performance.now() - t0).toFixed(2)
  }
}

/**
 * Deterministic AABB interference check between rebuilt parts and cached parts so incremental
 * edits always re-verify spatial conflicts against untouched neighbors.
 */
export function checkIncrementalPairwiseBounds(measurements, rebuiltPartIds = [], expectedIds = Object.keys(measurements ?? {})) {
  const ids = [...new Set([...expectedIds, ...rebuiltPartIds])]
  const missing = ids.filter(id => {
    const b = measurements?.[id]?.bounds_mm
    return !Array.isArray(b) || b.length !== 6 || !b.every(Number.isFinite)
  })
  let compared = 0
  const overlaps = []
  for (const [i, rId] of ids.entries()) {
    const a = measurements[rId]?.bounds_mm
    if (!a) continue
    for (const oId of ids.slice(i + 1)) {
      if (oId === rId) continue
      const b = measurements[oId]?.bounds_mm
      if (!b) continue
      compared++
      const ox = Math.min(a[3], b[3]) - Math.max(a[0], b[0])
      const oy = Math.min(a[4], b[4]) - Math.max(a[1], b[1])
      const oz = Math.min(a[5], b[5]) - Math.max(a[2], b[2])
      // Strictly positive overlap beyond 0.5 mm seating contact
      if (ox > 0.5 && oy > 0.5 && oz > 0.5) {
        overlaps.push({ parts: [rId, oId], overlap_mm: [+ox.toFixed(3), +oy.toFixed(3), +oz.toFixed(3)] })
      }
    }
  }
  return { checked_rebuilt_parts: rebuiltPartIds, compared, expected_pairs: ids.length * (ids.length - 1) / 2,
    missing, status: missing.length || !ids.length ? 'INCOMPLETE' : overlaps.length ? 'REVIEW_REQUIRED' : 'CLEAR_WITHIN_AABB_SCOPE',
    overlap_count: overlaps.length, overlaps }
}
