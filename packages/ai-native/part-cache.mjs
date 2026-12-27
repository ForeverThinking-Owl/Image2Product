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
import { buildParametricPart } from './occt-manufacturing.mjs'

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

function hasAdvancedParametricFeatures(partDef) {
  return Boolean(
    (Array.isArray(partDef?.hole_arrays) && partDef.hole_arrays.length > 0) ||
    (partDef?.fillet_mm && Number(partDef.fillet_mm) > 0) ||
    (partDef?.shell_spec && Number(partDef.shell_spec.wall_mm) > 0)
  )
}

// The single-part worker supports more operations than the assembly STEP writer.
// Never let a successful study masquerade as a feature-preserving assembly.
export function assertAssemblySupported(graph) {
  const partEntries = Object.entries(graph.inputs?.parts ?? {})
  // A one-part custom_product study is backed by the parametric single-part worker,
  // which does generate real fillets and hole arrays. Multi-part assemblies still
  // require a separate part study for these advanced features.
  if (graph.product_type === 'custom_product' && partEntries.length === 1 &&
      partEntries[0][1].profile?.type === 'bezier' && !partEntries[0][1].fillet_edges?.length) return
  for (const [id, spec] of partEntries) {
    if (hasAdvancedParametricFeatures(spec) || spec.fillet_edges?.length || spec.shell_spec)
      throw new Error('ASSEMBLY_FEATURE_UNSUPPORTED ' + id + ': hole arrays, edge fillets and shells require a separate part study')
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

  if (bypassCache) {
    assertAssemblySupported(compiledGraph)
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

  // Build ONLY missed parts via real OCCT WASM (1 batch call for standard misses + parametric worker for hole_arrays/fillet/shell)
  if (misses.length > 0) {
    const stdMisses = misses.filter(m => !hasAdvancedParametricFeatures(m.part))
    const advMisses = misses.filter(m => hasAdvancedParametricFeatures(m.part))

    if (stdMisses.length > 0) {
      const subsetPartsObj = {}
      for (const m of stdMisses) subsetPartsObj[m.part.id] = compiledGraph.inputs.parts[m.part.id]
      const subCad = await buildCadArtifacts(compiledGraph.method, { parts: subsetPartsObj }, undefined, false)
      const subTris = parseGlbMeshes(subCad.files['model.glb'])
      for (const m of stdMisses) {
        setCached(m.key, {
          part_id: m.part.id,
          key: m.key,
          triangles: subTris[m.part.id] ?? [],
          measurement: subCad.result.measurements?.[m.part.id] ?? null
        })
      }
    }

    for (const m of advMisses) {
      const res = await buildParametricPart({
        base: { type: 'box', origin: m.part.origin_mm, size: m.part.size_mm },
        holes: m.part.holes ?? [],
        hole_arrays: m.part.hole_arrays ?? [],
        fillet: m.part.fillet_mm ? { selection: 'vertical', radius_mm: Number(m.part.fillet_mm) } : null,
        shell: m.part.shell_spec ?? null
      })
      if (!res.ok) throw new Error(`PARAMETRIC_PART_BUILD_FAILED ${m.part.id}: ${res.error}`)
      setCached(m.key, {
        part_id: m.part.id,
        key: m.key,
        triangles: Array.from(res.mesh?.positions ?? []),
        measurement: {
          bounds_mm: res.step_roundtrip.bounds_mm,
          volume_mm3: res.step_roundtrip.volume_mm3
        }
      })
    }
  }

  // Assemble combined meshes & exact bounds across all parts in declaration order
  const triangles_by_part = {}
  const measurements = {}
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity

  for (const part of parts) {
    const key = computePartGeometryCacheKey(part)
    const entry = PART_CACHE.get(key)
    triangles_by_part[part.id] = entry?.triangles ?? []
    if (entry?.measurement) {
      measurements[part.id] = entry.measurement
      const b = entry.measurement.bounds_mm
      if (Array.isArray(b) && b.length === 6) {
        if (b[0] < minX) minX = b[0]; if (b[1] < minY) minY = b[1]; if (b[2] < minZ) minZ = b[2]
        if (b[3] > maxX) maxX = b[3]; if (b[4] > maxY) maxY = b[4]; if (b[5] > maxZ) maxZ = b[5]
      }
    }
  }

  const bounds_mm = Number.isFinite(minX)
    ? [+(maxX - minX).toFixed(3), +(maxY - minY).toFixed(3), +(maxZ - minZ).toFixed(3)]
    : compiledGraph.envelope_mm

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
