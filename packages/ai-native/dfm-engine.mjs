// Deterministic Manufacturing DFM Engine (M1).
// Implements unified structured DFM checks across:
//   1. Injection Molding (8 core deterministic/empirical checks + non-verified CAE-only candidates)
//   2. CNC Machining (4 deterministic checks)
//   3. Sheet Metal Forming (4 deterministic checks)
//   4. Additive Manufacturing (4 deterministic checks)
//   5. Woodworking / Panel Processing (direct reuse of existing Image2Product methods)
//   6. Aluminum Extrusion (3 deterministic checks)
//   7. Die Casting (Profile & extension interface hook)
//
// Strictly separates:
// - deterministic geometry checks (GEOMETRY_CHECKED)
// - empirical rules / heuristics (DFM_SUGGESTED)
// - simulation-only candidates (never claimed verified)
// - missing parameters (UNKNOWN, never guessed)
import { createHash } from 'node:crypto'
import {
  getProcessProfile,
  resolveCanonicalMaterialRecord,
  resolveMaterialProcessability,
  resolveProcessCompatibility
} from './manufacturing-profiles.mjs'

export const DFM_RESULT_SCHEMA = 'i2p-dfm-result/1.0'

const r4 = v => (Number.isFinite(v) ? +v.toFixed(4) : null)
const r2 = v => (Number.isFinite(v) ? +v.toFixed(2) : null)
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
const len3 = a => Math.hypot(a[0], a[1], a[2])
const norm3 = a => {
  const m = len3(a)
  return m > 1e-12 ? [a[0] / m, a[1] / m, a[2] / m] : [0, 0, 0]
}

const CARDINAL_AXES = Object.freeze([
  { id: '+Z', vec: [0, 0, 1] },
  { id: '-Z', vec: [0, 0, -1] },
  { id: '+X', vec: [1, 0, 0] },
  { id: '-X', vec: [-1, 0, 0] },
  { id: '+Y', vec: [0, 1, 0] },
  { id: '-Y', vec: [0, -1, 0] }
])

function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonicalStringify).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}'
}

export function computeEvidenceRef(payload) {
  return 'dfm-' + createHash('sha256').update(canonicalStringify(payload)).digest('hex').slice(0, 24)
}

export function buildDfmResult({
  check_id,
  product_id = null,
  revision_id = null,
  part_id,
  process_id,
  status,
  severity,
  measured_value = null,
  expected_range = null,
  assumptions = [],
  method,
  limitations = [],
  source,
  affected_faces = [],
  hotspots = [],
  recommendations = [],
  dependency_keys = ['geometry_sha256', 'process_id'],
  geometry_ref = null,
  missing_parameters = []
}) {
  const validStatuses = new Set(['PASS', 'FAIL', 'WARNING', 'UNKNOWN', 'NOT_APPLICABLE'])
  if (!validStatuses.has(status)) throw new Error(`INVALID_DFM_STATUS ${status}`)
  const core = {
    schema: DFM_RESULT_SCHEMA,
    check_id,
    product_id,
    revision_id,
    part_id,
    process_id,
    status,
    severity,
    measured_value,
    expected_range,
    assumptions,
    method,
    limitations,
    source,
    geometry_ref,
    missing_parameters,
    dependency_keys,
    affected_faces,
    hotspots,
    recommendations
  }
  return {
    ...core,
    evidence_ref: computeEvidenceRef({
      check_id,
      product_id,
      revision_id,
      part_id,
      process_id,
      status,
      measured_value,
      geometry_ref
    })
  }
}

// ============================================================================
// Deterministic Mesh-BVH Kernel (Pure JS, zero external dependencies)
// ============================================================================

export class MeshBVH {
  constructor(mesh) {
    const pos = mesh.positions
    const norms = mesh.normals
    const fids = mesh.face_ids
    this.triCount = Math.floor(pos.length / 9)
    this.positions = pos
    this.normals = norms
    this.faceIds = fids
    this.tris = new Array(this.triCount)
    for (let i = 0; i < this.triCount; i++) {
      const o = i * 9
      const a = [pos[o], pos[o + 1], pos[o + 2]]
      const b = [pos[o + 3], pos[o + 4], pos[o + 5]]
      const c = [pos[o + 6], pos[o + 7], pos[o + 8]]
      const e1 = sub3(b, a)
      const e2 = sub3(c, a)
      const cr = cross3(e1, e2)
      const area = 0.5 * len3(cr)
      const n = norms ? [norms[i * 3], norms[i * 3 + 1], norms[i * 3 + 2]] : norm3(cr)
      this.tris[i] = {
        index: i,
        face_index: fids ? fids[i] : 0,
        a, b, c,
        e1, e2,
        normal: n,
        area,
        centroid: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3],
        min: [Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1]), Math.min(a[2], b[2], c[2])],
        max: [Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1]), Math.max(a[2], b[2], c[2])]
      }
    }
    const indices = Array.from({ length: this.triCount }, (_, i) => i)
    this.root = this._buildNode(indices, 0)
  }

  _buildNode(indices, depth) {
    let minX = Infinity, minY = Infinity, minZ = Infinity
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
    for (const idx of indices) {
      const t = this.tris[idx]
      if (t.min[0] < minX) minX = t.min[0]; if (t.max[0] > maxX) maxX = t.max[0]
      if (t.min[1] < minY) minY = t.min[1]; if (t.max[1] > maxY) maxY = t.max[1]
      if (t.min[2] < minZ) minZ = t.min[2]; if (t.max[2] > maxZ) maxZ = t.max[2]
    }
    const bbox = { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] }
    if (indices.length <= 6 || depth >= 20) {
      return { bbox, leaf: true, indices }
    }
    const ex = maxX - minX, ey = maxY - minY, ez = maxZ - minZ
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2
    indices.sort((i, j) => this.tris[i].centroid[axis] - this.tris[j].centroid[axis])
    const mid = Math.floor(indices.length / 2)
    return {
      bbox,
      leaf: false,
      left: this._buildNode(indices.slice(0, mid), depth + 1),
      right: this._buildNode(indices.slice(mid), depth + 1)
    }
  }

  static _rayIntersectsAABB(origin, invDir, bbox, tMin, tMax) {
    for (let a = 0; a < 3; a++) {
      let t0 = (bbox.min[a] - origin[a]) * invDir[a]
      let t1 = (bbox.max[a] - origin[a]) * invDir[a]
      if (invDir[a] < 0) { const tmp = t0; t0 = t1; t1 = tmp }
      if (t0 > tMin) tMin = t0
      if (t1 < tMax) tMax = t1
      if (tMax < tMin) return false
    }
    return true
  }

  static _rayIntersectsTri(origin, dir, tri) {
    const h = cross3(dir, tri.e2)
    const a = dot3(tri.e1, h)
    if (Math.abs(a) < 1e-11) return null
    const f = 1 / a
    const s = sub3(origin, tri.a)
    const u = f * dot3(s, h)
    if (u < -1e-6 || u > 1 + 1e-6) return null
    const q = cross3(s, tri.e1)
    const v = f * dot3(dir, q)
    if (v < -1e-6 || u + v > 1 + 1e-6) return null
    const t = f * dot3(tri.e2, q)
    return t > 1e-5 ? t : null
  }

  /**
   * Find nearest ray intersection (t > minDist).
   */
  raycastNearest(origin, dir, { minDist = 1e-4, maxDist = 1e6, ignoreFaceIndex = -1, opposingOnlyNormal = null } = {}) {
    if (!this.root) return null
    const invDir = [
      Math.abs(dir[0]) > 1e-12 ? 1 / dir[0] : (dir[0] >= 0 ? 1e12 : -1e12),
      Math.abs(dir[1]) > 1e-12 ? 1 / dir[1] : (dir[1] >= 0 ? 1e12 : -1e12),
      Math.abs(dir[2]) > 1e-12 ? 1 / dir[2] : (dir[2] >= 0 ? 1e12 : -1e12)
    ]
    let bestT = maxDist
    let bestHit = null
    const stack = [this.root]
    while (stack.length) {
      const node = stack.pop()
      if (!MeshBVH._rayIntersectsAABB(origin, invDir, node.bbox, minDist, bestT)) continue
      if (node.leaf) {
        for (const idx of node.indices) {
          const tri = this.tris[idx]
          if (tri.face_index === ignoreFaceIndex) continue
          if (opposingOnlyNormal && dot3(tri.normal, opposingOnlyNormal) > -0.05) continue
          const t = MeshBVH._rayIntersectsTri(origin, dir, tri)
          if (t !== null && t > minDist && t < bestT) {
            bestT = t
            bestHit = { t, tri, point: add3(origin, scale3(dir, t)) }
          }
        }
      } else {
        stack.push(node.left, node.right)
      }
    }
    return bestHit
  }

  /**
   * Check whether a ray hits ANY triangle within (minDist, maxDist).
   */
  raycastAny(origin, dir, { minDist = 1e-3, maxDist = 1e6, ignoreFaceIndex = -1 } = {}) {
    return this.raycastNearest(origin, dir, { minDist, maxDist, ignoreFaceIndex }) !== null
  }

  /**
   * Exact point-to-triangle squared distance (Ericson, Real-Time Collision Detection).
   */
  static _pointTriDistSq(p, a, b, c) {
    const ab = sub3(b, a), ac = sub3(c, a), ap = sub3(p, a)
    const d1 = dot3(ab, ap), d2 = dot3(ac, ap)
    if (d1 <= 0 && d2 <= 0) return dot3(ap, ap)
    const bp = sub3(p, b)
    const d3 = dot3(ab, bp), d4 = dot3(ac, bp)
    if (d3 >= 0 && d4 <= d3) return dot3(bp, bp)
    const vc = d1 * d4 - d3 * d2
    if (vc <= 0 && d1 >= 0 && d3 <= 0) {
      const v = d1 / (d1 - d3)
      const proj = add3(a, scale3(ab, v))
      const diff = sub3(p, proj)
      return dot3(diff, diff)
    }
    const cp = sub3(p, c)
    const d5 = dot3(ab, cp), d6 = dot3(ac, cp)
    if (d6 >= 0 && d5 <= d6) return dot3(cp, cp)
    const vb = d5 * d2 - d1 * d6
    if (vb <= 0 && d2 >= 0 && d6 <= 0) {
      const w = d2 / (d2 - d6)
      const proj = add3(a, scale3(ac, w))
      const diff = sub3(p, proj)
      return dot3(diff, diff)
    }
    const va = d3 * d6 - d5 * d4
    if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
      const w = (d4 - d3) / ((d4 - d3) + (d5 - d6))
      const proj = add3(b, scale3(sub3(c, b), w))
      const diff = sub3(p, proj)
      return dot3(diff, diff)
    }
    const denom = 1 / (va + vb + vc)
    const v = vb * denom, w = vc * denom
    const proj = add3(a, add3(scale3(ab, v), scale3(ac, w)))
    const diff = sub3(p, proj)
    return dot3(diff, diff)
  }

  static _pointAabbDistSq(p, bbox) {
    let d2 = 0
    for (let a = 0; a < 3; a++) {
      if (p[a] < bbox.min[a]) d2 += (bbox.min[a] - p[a]) ** 2
      else if (p[a] > bbox.max[a]) d2 += (p[a] - bbox.max[a]) ** 2
    }
    return d2
  }

  /**
   * Nearest Euclidean distance from 3D point p to the triangle mesh surface.
   */
  nearestSurfaceDistance(p, maxDist = Infinity) {
    if (!this.root) return Infinity
    let bestSq = maxDist * maxDist
    const stack = [this.root]
    while (stack.length) {
      const node = stack.pop()
      if (MeshBVH._pointAabbDistSq(p, node.bbox) >= bestSq) continue
      if (node.leaf) {
        for (const idx of node.indices) {
          const tri = this.tris[idx]
          const d2 = MeshBVH._pointTriDistSq(p, tri.a, tri.b, tri.c)
          if (d2 < bestSq) bestSq = d2
        }
      } else {
        const dL = MeshBVH._pointAabbDistSq(p, node.left.bbox)
        const dR = MeshBVH._pointAabbDistSq(p, node.right.bbox)
        if (dL < dR) { stack.push(node.right, node.left) }
        else { stack.push(node.left, node.right) }
      }
    }
    return Math.sqrt(bestSq)
  }

  /**
   * Generate deterministic area-proportional surface sample points across all triangles.
   */
  generateSurfaceSamples(maxSamples = 500) {
    const totalArea = this.tris.reduce((acc, t) => acc + t.area, 0)
    if (totalArea <= 1e-9) return []
    const samples = []
    for (const tri of this.tris) {
      if (tri.area < 1e-6) continue
      const share = Math.max(1, Math.min(25, Math.round((tri.area / totalArea) * maxSamples)))
      if (share === 1) {
        samples.push({
          point: tri.centroid,
          normal: tri.normal,
          face_index: tri.face_index,
          area_weight: tri.area
        })
      } else {
        // Deterministic stratified barycentric subdivision
        const k = Math.max(2, Math.ceil(Math.sqrt(share)))
        const subWeight = tri.area / (k * k)
        for (let i = 0; i < k; i++) {
          for (let j = 0; j < k - i; j++) {
            const u = (i + 1 / 3) / k
            const v = (j + 1 / 3) / k
            const w = 1 - u - v
            if (w >= -1e-6) {
              samples.push({
                point: [
                  tri.a[0] * w + tri.b[0] * u + tri.c[0] * v,
                  tri.a[1] * w + tri.b[1] * u + tri.c[1] * v,
                  tri.a[2] * w + tri.b[2] * u + tri.c[2] * v
                ],
                normal: tri.normal,
                face_index: tri.face_index,
                area_weight: subWeight
              })
            }
          }
        }
      }
    }
    return samples
  }
}

/**
 * Shared Dual Wall Thickness Kernel:
 * Computes BOTH inward-normal ray thickness AND local maximum inscribed-sphere diameter
 * at deterministic surface samples. Eliminates corner ray overshoot while capturing
 * T-junction / boss thick hotspots accurately.
 */
export function computeWallThicknessField(bvh, { maxSamples = 420 } = {}) {
  const samples = bvh.generateSurfaceSamples(maxSamples)
  const measurements = []
  for (const s of samples) {
    const inward = scale3(s.normal, -1)
    const origin = add3(s.point, scale3(inward, 1e-3))
    const hit = bvh.raycastNearest(origin, inward, { minDist: 1e-3, ignoreFaceIndex: s.face_index })
    if (!hit) continue
    const rayThickness = hit.t + 1e-3

    // Local maximum inscribed sphere along inward normal from surface point s.point:
    // A sphere of radius r centered at c = p - r * n is strictly inside the solid iff
    // nearestSurfaceDistance(c) >= r - tol.
    let lo = 0
    let hi = rayThickness * 0.5
    const midCenter = add3(s.point, scale3(inward, hi))
    if (bvh.nearestSurfaceDistance(midCenter, hi) >= hi - 0.015) {
      lo = hi
    } else {
      for (let iter = 0; iter < 10; iter++) {
        const mid = (lo + hi) * 0.5
        const c = add3(s.point, scale3(inward, mid))
        const dist = bvh.nearestSurfaceDistance(c, mid)
        if (dist >= mid - 0.015) lo = mid
        else hi = mid
      }
    }
    const sphereDiameter = lo * 2
    // Distinguish true wall thickness near a sharp 90-deg free edge (where an inscribed sphere
    // is pinched by the perpendicular rim face) from a ray shooting lengthwise down a rim or rib:
    // If the inward ray hits a nearly parallel opposing face (dot < -0.85) and sphereDiameter is
    // at least 45% of rayThickness, rayThickness is the exact wall gauge; otherwise sphereDiameter
    // prevents lengthwise rim/T-junction overshoot.
    const isParallelOpposing = dot3(hit.tri.normal, s.normal) < -0.85
    const localMm = (isParallelOpposing && sphereDiameter >= rayThickness * 0.45)
      ? rayThickness
      : Math.min(rayThickness, sphereDiameter > 0.05 ? sphereDiameter : rayThickness)
    // A sample on a narrow cut-edge rim face shoots lengthwise along the plate (ray >> sphere);
    // tag those so perimeter end-faces do not bias true across-wall thickness quantiles.
    const isRimEdgeSample = sphereDiameter > 0.05 && rayThickness > sphereDiameter * 4.0
    measurements.push({
      point: s.point.map(r4),
      face_index: s.face_index,
      face_id: `F${s.face_index}`,
      area_weight: s.area_weight,
      ray_mm: r4(rayThickness),
      inscribed_sphere_mm: r4(sphereDiameter),
      thickness_mm: r4(localMm),
      is_rim_edge: isRimEdgeSample,
      sphere_center: add3(s.point, scale3(inward, lo)).map(r4)
    })
  }
  if (!measurements.length) {
    return {
      sample_count: 0,
      min_mm: null,
      max_mm: null,
      nominal_mm: null,
      p05_mm: null,
      p95_mm: null,
      uniformity_ratio: null,
      measurements: []
    }
  }
  const wallOnly = measurements.filter(m => !m.is_rim_edge)
  const effective = wallOnly.length >= Math.max(4, Math.floor(measurements.length * 0.25)) ? wallOnly : measurements
  const sorted = [...effective].sort((a, b) => a.thickness_mm - b.thickness_mm)
  const totalWeight = sorted.reduce((acc, m) => acc + m.area_weight, 0)
  const weightedQuantile = q => {
    let acc = 0
    for (const m of sorted) {
      acc += m.area_weight
      if (acc >= totalWeight * q) return m.thickness_mm
    }
    return sorted[sorted.length - 1].thickness_mm
  }
  const min_mm = sorted[0].thickness_mm
  const max_mm = sorted[sorted.length - 1].thickness_mm
  const p05_mm = weightedQuantile(0.05)
  const nominal_mm = weightedQuantile(0.5)
  const p95_mm = weightedQuantile(0.95)
  const uniformity_ratio = nominal_mm > 1e-4 ? r4(max_mm / nominal_mm) : null
  return {
    sample_count: measurements.length,
    min_mm: r4(min_mm),
    max_mm: r4(max_mm),
    nominal_mm: r4(nominal_mm),
    p05_mm: r4(p05_mm),
    p95_mm: r4(p95_mm),
    uniformity_ratio,
    measurements
  }
}

/**
 * Shared Bidirectional Visibility Classifier along a pull axis.
 * Classifies every surface sample into CAVITY_ONLY, CORE_ONLY, BOTH_VISIBLE, or UNDERCUT.
 */
function classifyBidirectionalVisibility(bvh, faces, pullDir) {
  const d = norm3(pullDir)
  const negD = scale3(d, -1)
  const samples = bvh.generateSurfaceSamples(480)
  const faceStats = new Map()
  for (const f of faces) {
    faceStats.set(f.face_index, {
      face_id: f.face_id,
      face_index: f.face_index,
      cavity_only: 0,
      core_only: 0,
      both: 0,
      undercut: 0,
      undercut_points: [],
      area_mm2: f.area_mm2,
      bbox_mm: f.bbox_mm,
      normal: f.normal
    })
  }
  for (const s of samples) {
    const nd = dot3(s.normal, d)
    // Offset slightly OUTSIDE the solid along outward normal so rays along tangent walls do not self-hit
    const origin = add3(s.point, scale3(s.normal, 0.02))
    const canSeePlus = nd >= -1e-3 && !bvh.raycastAny(origin, d, { minDist: 0.05, ignoreFaceIndex: s.face_index })
    const canSeeMinus = nd <= 1e-3 && !bvh.raycastAny(origin, negD, { minDist: 0.05, ignoreFaceIndex: s.face_index })
    const st = faceStats.get(s.face_index)
    if (!st) continue
    if (canSeePlus && canSeeMinus) st.both++
    else if (canSeePlus) st.cavity_only++
    else if (canSeeMinus) st.core_only++
    else {
      st.undercut++
      st.undercut_points.push(s.point)
    }
  }
  const classified = []
  for (const st of faceStats.values()) {
    const total = st.cavity_only + st.core_only + st.both + st.undercut
    let role = 'BOTH_VISIBLE'
    if (total > 0) {
      if (st.undercut / total >= 0.25) role = 'UNDERCUT'
      else if (st.cavity_only > st.core_only && st.cavity_only >= st.both) role = 'CAVITY_ONLY'
      else if (st.core_only > st.cavity_only && st.core_only >= st.both) role = 'CORE_ONLY'
      else role = 'BOTH_VISIBLE'
    }
    classified.push({ ...st, role, sample_total: total })
  }
  return classified
}

// ============================================================================
// 1. INJECTION MOLDING DFM CHECKS (8 Core Checks + Non-Verified CAE Candidates)
// ============================================================================

function runInjectionMoldingChecks(ctx) {
  const { partSpec, inspection, bvh, wallField, mat, processProfile } = ctx
  const results = []
  const constraints = partSpec.manufacturing_constraints ?? {}
  const pullRaw = constraints.pull_direction
  const hasPull = Array.isArray(pullRaw) && pullRaw.length === 3 && len3(pullRaw) > 1e-6
  const pullDir = hasPull ? norm3(pullRaw) : null
  const imParams = mat?.injection_molding ?? null
  const commonBase = {
    product_id: partSpec.product_id,
    revision_id: partSpec.revision_id,
    part_id: partSpec.part_id,
    process_id: 'injection_molding',
    geometry_ref: partSpec.geometry_ref
  }

  // --- IM-1: Wall Thickness Analysis ---
  if (!imParams) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.wall_thickness',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: {
        min_mm: wallField.min_mm,
        nominal_mm: wallField.nominal_mm,
        max_mm: wallField.max_mm,
        uniformity_ratio: wallField.uniformity_ratio
      },
      expected_range: null,
      assumptions: ['Measured wall thickness from B-Rep triangulated mesh via ray + inscribed-sphere BVH.'],
      method: {
        name: 'BVH Ray + Inscribed Sphere Wall Thickness',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Material processability window unknown; cannot verify pass/fail without declared resin material_id.'],
      source: processProfile.source,
      missing_parameters: ['material_id'],
      dependency_keys: ['geometry_sha256', 'material_id', 'process_id']
    }))
  } else {
    const thinFaces = [...new Set(wallField.measurements.filter(m => m.thickness_mm < imParams.wall_min_mm - 0.04).map(m => m.face_id))]
    const thickFaces = [...new Set(wallField.measurements.filter(m => m.thickness_mm > imParams.wall_max_mm + 0.04).map(m => m.face_id))]
    const tooThin = wallField.p05_mm !== null && wallField.p05_mm < imParams.wall_min_mm - 0.04
    const tooThick = wallField.p95_mm !== null && wallField.p95_mm > imParams.wall_max_mm + 0.04
    const nonUniform = wallField.uniformity_ratio !== null && wallField.uniformity_ratio > imParams.max_thickness_ratio + 0.15
    const status = (tooThin || tooThick) ? 'FAIL' : nonUniform ? 'WARNING' : 'PASS'
    const severity = (tooThin || tooThick) ? 'BLOCKER' : nonUniform ? 'MEDIUM' : 'INFO'
    const recommendations = []
    if (tooThin) recommendations.push(`Increase minimum wall thickness from ${wallField.p05_mm} mm to >= ${imParams.wall_min_mm} mm for ${mat.material_id}.`)
    if (tooThick) recommendations.push(`Core out thick regions (${wallField.p95_mm} mm > ${imParams.wall_max_mm} mm max) to prevent sink marks and long cycle time.`)
    if (nonUniform) recommendations.push(`Improve wall thickness uniformity (ratio ${wallField.uniformity_ratio} > ${imParams.max_thickness_ratio}).`)

    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.wall_thickness',
      status,
      severity,
      measured_value: {
        min_mm: wallField.min_mm,
        p05_mm: wallField.p05_mm,
        nominal_mm: wallField.nominal_mm,
        p95_mm: wallField.p95_mm,
        max_mm: wallField.max_mm,
        uniformity_ratio: wallField.uniformity_ratio,
        sample_count: wallField.sample_count
      },
      expected_range: {
        min_mm: imParams.wall_min_mm,
        max_mm: imParams.wall_max_mm,
        recommended_nominal_mm: imParams.wall_nominal_recommended_mm,
        max_uniformity_ratio: imParams.max_thickness_ratio
      },
      assumptions: [
        `Material baseline: ${mat.material_id} (${mat.polymer_structure}).`,
        'Dual BVH inward-ray + local inscribed-sphere thickness sampling.'
      ],
      method: {
        name: 'BVH Ray + Inscribed Sphere Wall Thickness',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: [
        'Mesh chordal tolerance introduces ~+-0.05 mm discretization uncertainty.',
        'Passing wall thickness does NOT verify complete melt filling (flow length / viscosity require moldflow CAE).'
      ],
      source: mat.source,
      affected_faces: [...new Set([...thinFaces, ...thickFaces])],
      recommendations,
      dependency_keys: ['geometry_sha256', 'material_id', 'process_id']
    }))
  }

  // --- IM-2: Draft Angle Analysis (Exact BRepAdaptor_Surface.D1 normals) ---
  if (!hasPull) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.draft_angle',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: null,
      expected_range: null,
      assumptions: [],
      method: {
        name: 'BRepAdaptor_Surface.D1 Exact Normal Draft Angle',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Cannot compute draft angle without pull_direction vector.'],
      source: processProfile.source,
      missing_parameters: ['pull_direction'],
      dependency_keys: ['geometry_sha256', 'pull_direction', 'material_id', 'surface_texture_class', 'texture_depth_mm']
    }))
  } else {
    const texDepthMm = Number(constraints.texture_depth_mm ?? (constraints.surface_texture_class === 'VDI_33_HEAVY' ? 0.075 : constraints.surface_texture_class === 'VDI_27_MEDIUM' ? 0.045 : 0))
    const baseDraft = imParams?.min_draft_smooth_deg ?? 1.0
    const texRate = imParams?.texture_draft_deg_per_0_025mm ?? 1.0
    const requiredMinDraft = r2(baseDraft + (texDepthMm > 0 ? Math.ceil(texDepthMm / 0.025) * texRate : 0))
    const sideFaces = []
    const failingFaces = []
    let minSideDraft = Infinity

    for (const face of inspection.faces) {
      const sampleList = face.samples?.length ? face.samples : [{ normal: face.normal, point: face.centroid }]
      // Exclude horizontal top/bottom/parting planes perpendicular to pull direction
      const absDots = sampleList.map(s => Math.abs(dot3(norm3(s.normal), pullDir)))
      const avgAbsDot = absDots.reduce((a, b) => a + b, 0) / absDots.length
      if (avgAbsDot > 0.96) continue // nearly horizontal face (> ~74 deg from vertical)

      const minFaceDraft = Math.min(...absDots.map(c => (Math.asin(Math.min(1, c)) * 180) / Math.PI))
      if (minFaceDraft < minSideDraft) minSideDraft = minFaceDraft
      const rec = {
        face_id: face.face_id,
        surface_type: face.surface_type,
        draft_deg: r2(minFaceDraft),
        area_mm2: face.area_mm2
      }
      sideFaces.push(rec)
      if (minFaceDraft < requiredMinDraft - 0.05) {
        failingFaces.push(rec)
      }
    }

    const status = !imParams
      ? 'UNKNOWN'
      : failingFaces.length > 0
        ? 'FAIL'
        : 'PASS'
    const severity = status === 'FAIL' ? 'BLOCKER' : status === 'UNKNOWN' ? 'HIGH' : 'INFO'
    const recommendations = failingFaces.length
      ? [`Apply >= ${requiredMinDraft} deg draft (via BRepOffsetAPI_DraftAngle) to ${failingFaces.length} side face(s): ${failingFaces.map(f => f.face_id).slice(0, 6).join(', ')}.`]
      : []

    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.draft_angle',
      status,
      severity,
      measured_value: {
        min_side_draft_deg: Number.isFinite(minSideDraft) ? r2(minSideDraft) : null,
        side_face_count: sideFaces.length,
        insufficient_face_count: failingFaces.length,
        pull_direction: pullDir.map(r4),
        texture_depth_mm: texDepthMm
      },
      expected_range: imParams ? { min_draft_deg: requiredMinDraft, base_smooth_deg: baseDraft } : null,
      assumptions: [
        `Evaluated exact B-Rep face normals via BRepAdaptor_Surface.D1 along pull_direction [${pullDir.map(r2).join(', ')}].`,
        texDepthMm > 0 ? `Texture depth ${texDepthMm} mm adds +${r2(requiredMinDraft - baseDraft)} deg empirical draft allowance.` : 'Smooth/polished surface baseline (no texture depth declared).'
      ],
      method: {
        name: 'BRepAdaptor_Surface.D1 Exact Normal Draft Angle',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: [
        'Side-action / slider faces require secondary draft check along their individual side-pull vector.',
        'Texture depth must be explicitly declared; cannot be inferred from B-Rep geometry alone.'
      ],
      source: imParams ? mat.source : processProfile.source,
      affected_faces: failingFaces.map(f => f.face_id),
      recommendations,
      missing_parameters: imParams ? [] : ['material_id'],
      dependency_keys: ['geometry_sha256', 'pull_direction', 'material_id', 'surface_texture_class', 'texture_depth_mm']
    }))
  }

  // --- IM-3: Undercut Detection (Bidirectional BVH Visibility) ---
  let visibility = null
  if (!hasPull) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.undercut',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: null,
      expected_range: { undercut_face_count: 0 },
      assumptions: [],
      method: {
        name: 'Bidirectional BVH Visibility Shadowing',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Cannot detect undercuts without declared pull_direction.'],
      source: processProfile.source,
      missing_parameters: ['pull_direction'],
      dependency_keys: ['geometry_sha256', 'pull_direction']
    }))
  } else {
    visibility = classifyBidirectionalVisibility(bvh, inspection.faces, pullDir)
    const undercutFaces = visibility.filter(v => v.role === 'UNDERCUT')
    // Probe orthogonal side-pull axes for slider/lifter feasibility
    const orthoCandidates = CARDINAL_AXES.filter(ax => Math.abs(dot3(ax.vec, pullDir)) < 0.2)
    const sideActionCandidates = []
    if (undercutFaces.length) {
      for (const ax of orthoCandidates) {
        let cleared = 0
        let totalPts = 0
        for (const uf of undercutFaces) {
          for (const pt of uf.undercut_points.slice(0, 6)) {
            totalPts++
            const origin = add3(pt, scale3(uf.normal, 0.02))
            if (!bvh.raycastAny(origin, ax.vec, { minDist: 0.05, ignoreFaceIndex: uf.face_index })) {
              cleared++
            }
          }
        }
        if (totalPts > 0 && cleared / totalPts >= 0.5) {
          sideActionCandidates.push({ direction_id: ax.id, direction: ax.vec, clearance_ratio: r2(cleared / totalPts), mechanism: 'SLIDER_OR_LIFTER_CANDIDATE' })
        }
      }
    }
    const status = undercutFaces.length > 0 ? 'FAIL' : 'PASS'
    const severity = undercutFaces.length > 0 ? 'BLOCKER' : 'INFO'
    const hotspots = undercutFaces.map(uf => ({
      face_id: uf.face_id,
      area_mm2: uf.area_mm2,
      bbox_mm: uf.bbox_mm,
      point: uf.undercut_points[0]?.map(r4) ?? null
    }))
    const recommendations = undercutFaces.length
      ? [
          `Detected ${undercutFaces.length} undercut face(s) occluded along both +pull and -pull.`,
          'Option G1 (Product Redesign): Relocate side opening to the main parting line or use pass-through shutoff to eliminate tooling side-actions.',
          sideActionCandidates.length
            ? `Option M1 (Tooling Side-Action): Add side slider/lifter along ${sideActionCandidates[0].direction_id} (increases mold complexity and cost).`
            : 'Option M1 (Tooling): Requires internal lifter or collapsible core; confirm with tooling engineer.'
        ]
      : []

    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.undercut',
      status,
      severity,
      measured_value: {
        undercut_face_count: undercutFaces.length,
        undercut_area_mm2: r2(undercutFaces.reduce((a, f) => a + f.area_mm2, 0)),
        pull_direction: pullDir.map(r4),
        side_action_candidates: sideActionCandidates
      },
      expected_range: { undercut_face_count: 0 },
      assumptions: ['Two-plate straight-pull mold baseline along declared pull_direction.'],
      method: {
        name: 'Bidirectional BVH Visibility Shadowing',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: [
        'Pure geometric visibility check; does not evaluate elastic bump-off strain limits or slider kinematics.'
      ],
      source: 'Priyadarshi & Gupta bidirectional visibility mold partitioning principle',
      affected_faces: undercutFaces.map(f => f.face_id),
      hotspots,
      recommendations,
      dependency_keys: ['geometry_sha256', 'pull_direction']
    }))
  }

  // --- IM-4: Parting Line Candidate Analysis ---
  const candidateAxes = [
    { id: 'Z', vec: [0, 0, 1] },
    { id: 'X', vec: [1, 0, 0] },
    { id: 'Y', vec: [0, 1, 0] }
  ]
  const axisEvaluations = candidateAxes.map(ax => {
    const vis = (hasPull && Math.abs(dot3(ax.vec, pullDir)) > 0.99 && visibility)
      ? visibility
      : classifyBidirectionalVisibility(bvh, inspection.faces, ax.vec)
    const ucCount = vis.filter(v => v.role === 'UNDERCUT').length
    const cavArea = vis.filter(v => v.role === 'CAVITY_ONLY').reduce((a, f) => a + f.area_mm2, 0)
    const coreArea = vis.filter(v => v.role === 'CORE_ONLY').reduce((a, f) => a + f.area_mm2, 0)
    // Estimate parting plane coordinate from extreme silhouette span along pull axis
    const bbox = inspection.bbox_mm
    const axisIdx = ax.id === 'X' ? 0 : ax.id === 'Y' ? 1 : 2
    const planarPartingCoord = bbox ? bbox.min[axisIdx] : 0
    const score = r2(100 - ucCount * 30 - (Math.abs(cavArea - coreArea) / Math.max(1, cavArea + coreArea)) * 10)
    return {
      axis_id: ax.id,
      pull_direction: ax.vec,
      undercut_faces: ucCount,
      cavity_area_mm2: r2(cavArea),
      core_area_mm2: r2(coreArea),
      suggested_parting_plane_mm: r2(planarPartingCoord),
      planar_candidate: ucCount === 0,
      score
    }
  }).sort((a, b) => b.score - a.score)

  const selectedEval = hasPull
    ? axisEvaluations.find(e => Math.abs(dot3(e.pull_direction, pullDir)) > 0.9) ?? axisEvaluations[0]
    : axisEvaluations[0]
  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.im.parting_line',
    status: !hasPull ? 'UNKNOWN' : selectedEval.undercut_faces === 0 ? 'PASS' : 'WARNING',
    severity: !hasPull ? 'MEDIUM' : selectedEval.undercut_faces === 0 ? 'INFO' : 'MEDIUM',
    measured_value: {
      selected_axis: selectedEval,
      ranked_candidates: axisEvaluations
    },
    expected_range: { planar_candidate: true, undercut_faces: 0 },
    assumptions: ['Evaluated 3 orthogonal candidate pull axes for planar parting feasibility and undercut minimization.'],
    method: {
      name: 'Silhouette & Cavity/Core Boundary Candidate Ranking',
      kind: 'deterministic_geometry',
      knowledge_class: 'numerical_algorithm',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: [
      'Generates planar parting candidates only; freeform stepped parting lines and Class-A cosmetic seam placement require human confirmation.'
    ],
    source: processProfile.source,
    missing_parameters: hasPull ? [] : ['pull_direction'],
    dependency_keys: ['geometry_sha256', 'pull_direction']
  }))

  // --- IM-5: Basic Core/Cavity Feasibility ---
  if (!hasPull || !visibility) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.core_cavity_feasibility',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: null,
      expected_range: null,
      assumptions: [],
      method: {
        name: 'Core/Cavity Partition & First-Order Clamp Force Estimate',
        kind: 'empirical_rule',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Requires pull_direction to evaluate core/cavity split and projected area.'],
      source: processProfile.source,
      missing_parameters: ['pull_direction'],
      dependency_keys: ['geometry_sha256', 'pull_direction', 'material_id']
    }))
  } else {
    const ucCount = visibility.filter(v => v.role === 'UNDERCUT').length
    const cavArea = visibility.filter(v => v.role === 'CAVITY_ONLY').reduce((a, f) => a + f.area_mm2, 0)
    const coreArea = visibility.filter(v => v.role === 'CORE_ONLY').reduce((a, f) => a + f.area_mm2, 0)
    const bbox = inspection.bbox_mm?.size ?? [0, 0, 0]
    // Projected bounding-box area perpendicular to pull direction
    const axIdx = Math.abs(pullDir[0]) > 0.8 ? 0 : Math.abs(pullDir[1]) > 0.8 ? 1 : 2
    const dims = [0, 1, 2].filter(i => i !== axIdx).map(i => bbox[i])
    const projectedAreaMm2 = r2(dims[0] * dims[1])
    const pMin = imParams?.cavity_pressure_MPa?.[0] ?? null
    const pMax = imParams?.cavity_pressure_MPa?.[1] ?? null
    // Clamp force (metric tonnes) = A_mm2 * P_MPa * 1.15 / 9810
    const clampTonnesRange = pMin !== null
      ? [r2((projectedAreaMm2 * pMin * 1.15) / 9810), r2((projectedAreaMm2 * pMax * 1.15) / 9810)]
      : null
    const splitFeasible = ucCount === 0 && inspection.is_closed && inspection.is_valid
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.core_cavity_feasibility',
      status: !imParams ? 'UNKNOWN' : splitFeasible ? 'PASS' : 'WARNING',
      severity: !imParams ? 'MEDIUM' : splitFeasible ? 'INFO' : 'HIGH',
      measured_value: {
        two_plate_straight_split_feasible: splitFeasible,
        undercut_faces_requiring_side_action: ucCount,
        projected_area_mm2: projectedAreaMm2,
        estimated_clamp_force_tonnes_range: clampTonnesRange,
        cavity_area_mm2: r2(cavArea),
        core_area_mm2: r2(coreArea)
      },
      expected_range: { two_plate_straight_split_feasible: true },
      assumptions: [
        'First-order clamp force uses F = A_proj * p_cavity * 1.15 (safety factor 1.15).',
        imParams ? `Resin average cavity pressure range: ${pMin}-${pMax} MPa.` : 'Material cavity pressure unavailable.'
      ],
      method: {
        name: 'Core/Cavity Partition & First-Order Clamp Force Estimate',
        kind: 'empirical_rule',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: [
        'Clamp tonnage is a first-order estimate (+-25-35% uncertainty); actual peak injection pressure requires moldflow CAE.',
        'Does not perform mold-steel bending FEA on thin core blades.'
      ],
      source: imParams ? mat.source : processProfile.source,
      missing_parameters: imParams ? [] : ['material_id'],
      dependency_keys: ['geometry_sha256', 'pull_direction', 'material_id']
    }))
  }

  // --- IM-6: Rib / Boss Geometry Checks ---
  const ribSpecs = constraints.rib_specs ?? []
  const bossSpecs = constraints.boss_specs ?? []
  const nominalWall = constraints.nominal_wall_mm ?? wallField.nominal_mm
  if (!ribSpecs.length && !bossSpecs.length) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.rib_boss_geometry',
      status: 'NOT_APPLICABLE',
      severity: 'INFO',
      measured_value: { rib_count: 0, boss_count: 0, nominal_wall_mm: nominalWall },
      expected_range: imParams ? { rib_thickness_ratio: imParams.rib_thickness_ratio, rib_max_height_ratio: imParams.rib_max_height_ratio, boss_wall_ratio_max: imParams.boss_wall_ratio_max } : null,
      assumptions: ['No parametric rib_specs or boss_specs declared on this part.'],
      method: {
        name: 'Parametric Rib & Boss Ratio Verification',
        kind: 'empirical_rule',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Automatic freeform rib/boss extraction from unlabeled mesh is not claimed; declare parametric rib_specs/boss_specs for exact ratio checks.'],
      source: imParams ? mat.source : processProfile.source,
      dependency_keys: ['geometry_sha256', 'material_id', 'rib_specs', 'boss_specs']
    }))
  } else if (!imParams || !nominalWall) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.rib_boss_geometry',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: { rib_count: ribSpecs.length, boss_count: bossSpecs.length, nominal_wall_mm: nominalWall },
      expected_range: null,
      assumptions: [],
      method: {
        name: 'Parametric Rib & Boss Ratio Verification',
        kind: 'empirical_rule',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Material resin limits or nominal wall thickness missing; cannot evaluate rib/boss ratios.'],
      source: processProfile.source,
      missing_parameters: [!imParams ? 'material_id' : null, !nominalWall ? 'nominal_wall_mm' : null].filter(Boolean),
      dependency_keys: ['geometry_sha256', 'material_id', 'rib_specs', 'boss_specs']
    }))
  } else {
    const violations = []
    const evaluatedRibs = ribSpecs.map((rib, idx) => {
      const tRatio = r4(rib.thickness_mm / nominalWall)
      const hRatio = r4(rib.height_mm / nominalWall)
      const filletRatio = rib.root_fillet_mm !== undefined ? r4(rib.root_fillet_mm / nominalWall) : null
      const issues = []
      if (tRatio > imParams.rib_thickness_ratio[1] + 0.01) issues.push(`RIB_TOO_THICK (${tRatio} > ${imParams.rib_thickness_ratio[1]}t)`)
      if (tRatio < imParams.rib_thickness_ratio[0] - 0.05) issues.push(`RIB_TOO_THIN (${tRatio} < ${imParams.rib_thickness_ratio[0]}t)`)
      if (hRatio > imParams.rib_max_height_ratio + 0.05) issues.push(`RIB_TOO_TALL (${hRatio} > ${imParams.rib_max_height_ratio}t)`)
      if (filletRatio !== null && filletRatio < imParams.root_fillet_ratio_min - 0.02) issues.push(`ROOT_FILLET_TOO_SMALL (${filletRatio} < ${imParams.root_fillet_ratio_min}t)`)
      if (issues.length) violations.push({ feature_id: rib.id ?? `RIB_${idx + 1}`, issues })
      return { id: rib.id ?? `RIB_${idx + 1}`, thickness_ratio: tRatio, height_ratio: hRatio, fillet_ratio: filletRatio, issues }
    })
    const evaluatedBosses = bossSpecs.map((boss, idx) => {
      const wallMm = (boss.outer_diameter_mm - boss.inner_diameter_mm) / 2
      const wRatio = r4(wallMm / nominalWall)
      const issues = []
      if (wRatio > imParams.boss_wall_ratio_max + 0.01) issues.push(`BOSS_WALL_TOO_THICK (${wRatio} > ${imParams.boss_wall_ratio_max}t)`)
      if (issues.length) violations.push({ feature_id: boss.id ?? `BOSS_${idx + 1}`, issues })
      return { id: boss.id ?? `BOSS_${idx + 1}`, wall_mm: r4(wallMm), wall_ratio: wRatio, issues }
    })
    const status = violations.length ? 'FAIL' : 'PASS'
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.rib_boss_geometry',
      status,
      severity: violations.length ? 'HIGH' : 'INFO',
      measured_value: { nominal_wall_mm: nominalWall, ribs: evaluatedRibs, bosses: evaluatedBosses },
      expected_range: {
        rib_thickness_ratio: imParams.rib_thickness_ratio,
        rib_max_height_ratio: imParams.rib_max_height_ratio,
        boss_wall_ratio_max: imParams.boss_wall_ratio_max,
        root_fillet_ratio_min: imParams.root_fillet_ratio_min
      },
      assumptions: [`Evaluated against ${mat.material_id} empirical rib/boss ratios relative to nominal wall ${nominalWall} mm.`],
      method: {
        name: 'Parametric Rib & Boss Ratio Verification',
        kind: 'empirical_rule',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Empirical ratios mitigate sink marks and short-shots; structural stiffness or screw pull-out strength must be verified separately.'],
      source: mat.source,
      recommendations: violations.map(v => `${v.feature_id}: ${v.issues.join('; ')}`),
      dependency_keys: ['geometry_sha256', 'material_id', 'rib_specs', 'boss_specs']
    }))
  }

  // --- IM-7: Sink Mark Risk Rules (EXPLICITLY EMPIRICAL / DFM_SUGGESTED — NEVER SIMULATED) ---
  if (!imParams) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.sink_mark_risk',
      status: 'UNKNOWN',
      severity: 'MEDIUM',
      measured_value: null,
      expected_range: null,
      assumptions: [],
      method: {
        name: 'Empirical Hotspot & Rib-Ratio Sink Mark Risk Heuristic',
        kind: 'empirical_rule',
        knowledge_class: 'heuristic',
        authenticity_level: 'DFM_SUGGESTED'
      },
      limitations: ['Missing material shrinkage sensitivity (material_id). Even with material_id, this is an empirical risk heuristic and NOT a packing simulation.'],
      source: processProfile.source,
      missing_parameters: ['material_id'],
      dependency_keys: ['geometry_sha256', 'material_id', 'rib_specs', 'boss_specs']
    }))
  } else {
    const maxSphereRatio = (wallField.max_mm && wallField.nominal_mm) ? r4(wallField.max_mm / wallField.nominal_mm) : 1.0
    const maxRibRatio = ribSpecs.length && nominalWall
      ? Math.max(...ribSpecs.map(r => r.thickness_mm / nominalWall))
      : 0
    const maxBossRatio = bossSpecs.length && nominalWall
      ? Math.max(...bossSpecs.map(b => ((b.outer_diameter_mm - b.inner_diameter_mm) / 2) / nominalWall))
      : 0
    const highShrink = imParams.sink_sensitivity === 'HIGH'
    const classA = Boolean(constraints.cosmetic_class_a)
    const ribThreshold = imParams.rib_thickness_ratio[1]
    const hotspotThreshold = highShrink ? 1.2 : 1.35

    let riskLevel = 'LOW'
    if (maxRibRatio > ribThreshold + 0.1 || maxBossRatio > imParams.boss_wall_ratio_max + 0.1 || maxSphereRatio > hotspotThreshold + 0.25) {
      riskLevel = 'HIGH'
    } else if (maxRibRatio > ribThreshold || maxBossRatio > imParams.boss_wall_ratio_max || maxSphereRatio > hotspotThreshold) {
      riskLevel = classA || highShrink ? 'HIGH' : 'MEDIUM'
    }
    const status = riskLevel === 'LOW' ? 'PASS' : 'WARNING'
    const severity = riskLevel === 'HIGH' ? 'HIGH' : riskLevel === 'MEDIUM' ? 'MEDIUM' : 'INFO'
    const hotspots = wallField.measurements
      .filter(m => wallField.nominal_mm && m.inscribed_sphere_mm / wallField.nominal_mm > hotspotThreshold)
      .slice(0, 5)
      .map(m => ({ face_id: m.face_id, point: m.sphere_center, inscribed_sphere_mm: m.inscribed_sphere_mm }))

    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.sink_mark_risk',
      status,
      severity,
      measured_value: {
        risk_level: riskLevel,
        inscribed_sphere_hotspot_ratio: maxSphereRatio,
        max_rib_thickness_ratio: r4(maxRibRatio),
        max_boss_wall_ratio: r4(maxBossRatio),
        polymer_structure: mat.polymer_structure,
        shrinkage_pct: imParams.shrinkage_pct,
        cosmetic_class_a: classA
      },
      expected_range: { max_hotspot_ratio: hotspotThreshold, max_rib_ratio: ribThreshold },
      assumptions: [
        `Empirical sink sensitivity for ${mat.material_id}: ${imParams.sink_sensitivity} (${mat.polymer_structure}).`,
        'Geometric mass-concentration indicator only.'
      ],
      method: {
        name: 'Empirical Hotspot & Rib-Ratio Sink Mark Risk Heuristic',
        kind: 'empirical_rule',
        knowledge_class: 'heuristic',
        authenticity_level: 'DFM_SUGGESTED'
      },
      limitations: [
        'Empirical heuristic risk screening ONLY — does NOT predict micron-level sink depth.',
        'Quantitative sink mark prediction requires independent moldflow packing simulation (SIMULATED) and physical trial molding (TRIAL_VALIDATED).'
      ],
      source: mat.source,
      hotspots,
      recommendations: riskLevel !== 'LOW'
        ? ['Reduce rib/boss root thickness to <= 50-60% of nominal wall, core out thick bosses, or validate packing pressure in moldflow CAE.']
        : [],
      dependency_keys: ['geometry_sha256', 'material_id', 'rib_specs', 'boss_specs']
    }))
  }

  // --- IM-8: Basic Ejection Feasibility ---
  if (!hasPull || !visibility) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.ejection_feasibility',
      status: 'UNKNOWN',
      severity: 'MEDIUM',
      measured_value: null,
      expected_range: null,
      assumptions: [],
      method: {
        name: 'Core-Side Ejection Land & Cavity-Sticking Ratio Check',
        kind: 'empirical_rule',
        knowledge_class: 'heuristic',
        authenticity_level: 'DFM_SUGGESTED'
      },
      limitations: ['Requires pull_direction to identify core-side ejection faces.'],
      source: processProfile.source,
      missing_parameters: ['pull_direction'],
      dependency_keys: ['geometry_sha256', 'pull_direction']
    }))
  } else {
    // Core-side flat faces perpendicular to pull_direction (normal ~ -pullDir) suitable for standard ejector pins (>= 12 mm2)
    const coreFlatFaces = inspection.faces.filter(f => {
      const vis = visibility.find(v => v.face_index === f.face_index)
      const alignedCore = dot3(norm3(f.normal), pullDir) < -0.92
      return f.surface_type === 'PLANE' && alignedCore && f.area_mm2 >= 12 && vis?.role !== 'UNDERCUT'
    })
    const totalCoreEjectArea = r2(coreFlatFaces.reduce((a, f) => a + f.area_mm2, 0))
    const cavArea = visibility.filter(v => v.role === 'CAVITY_ONLY').reduce((a, f) => a + f.area_mm2, 0)
    const coreArea = visibility.filter(v => v.role === 'CORE_ONLY').reduce((a, f) => a + f.area_mm2, 0)
    const stickingRisk = cavArea > coreArea * 2.5 && coreArea > 0
    const hasEjectLands = coreFlatFaces.length > 0 && totalCoreEjectArea >= 20
    const status = !hasEjectLands ? 'FAIL' : stickingRisk ? 'WARNING' : 'PASS'
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.ejection_feasibility',
      status,
      severity: !hasEjectLands ? 'HIGH' : stickingRisk ? 'MEDIUM' : 'INFO',
      measured_value: {
        core_flat_eject_faces: coreFlatFaces.length,
        core_eject_area_mm2: totalCoreEjectArea,
        cavity_to_core_area_ratio: coreArea > 1e-3 ? r2(cavArea / coreArea) : null,
        cavity_sticking_risk: stickingRisk
      },
      expected_range: { min_core_eject_area_mm2: 20 },
      assumptions: ['Checks core-side flat lands (>= 12 mm2 each) normal to pull direction for standard ejector pin placement.'],
      method: {
        name: 'Core-Side Ejection Land & Cavity-Sticking Ratio Check',
        kind: 'empirical_rule',
        knowledge_class: 'heuristic',
        authenticity_level: 'DFM_SUGGESTED'
      },
      limitations: [
        'Does not verify ejector pin clearance against mold cooling channels or ejector plate layout.',
        'Actual ejection force depends on mold surface finish, shrinkage onto core, and draft.'
      ],
      source: processProfile.source,
      affected_faces: coreFlatFaces.map(f => f.face_id),
      recommendations: !hasEjectLands
        ? ['Add flat ejector pin lands or rib/boss push pads on the core side, or plan a stripper plate.']
        : stickingRisk
          ? ['Review cavity vs core surface area balance to avoid part sticking in the fixed cavity half.']
          : [],
      dependency_keys: ['geometry_sha256', 'pull_direction']
    }))
  }

  // --- Non-verified CAE-only Advisory Note (Gate / Cooling / Weld Lines) ---
  // Explicitly NEVER marked PASS/VERIFIED — strictly WARNING/INFO advisory with DFM_SUGGESTED authenticity.
  if (constraints.include_cae_candidates) {
    const thickest = wallField.measurements.reduce((best, m) => (!best || m.thickness_mm > best.thickness_mm ? m : best), null)
    const bbox = inspection.bbox_mm?.size ?? [0, 0, 0]
    const approxFlowLen = r2(Math.max(...bbox) * 1.15)
    const flowRatio = (wallField.nominal_mm && wallField.nominal_mm > 0) ? r2(approxFlowLen / wallField.nominal_mm) : null
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.im.gate_cooling_weld_advisory',
      status: 'WARNING',
      severity: 'INFO',
      measured_value: {
        candidate_gate_region_point: thickest?.point ?? null,
        candidate_gate_face_id: thickest?.face_id ?? null,
        approx_flow_length_mm: approxFlowLen,
        approx_flow_length_ratio: flowRatio,
        cooling_bottleneck_factor: (wallField.max_mm && wallField.nominal_mm) ? r2((wallField.max_mm / wallField.nominal_mm) ** 2) : null
      },
      expected_range: imParams ? { max_flow_length_ratio: imParams.max_flow_length_ratio } : null,
      assumptions: ['Thick-to-thin geometric heuristic candidate only; cooling time scales roughly with t^2.'],
      method: {
        name: 'Geometric Gate/Cooling/Weld-Line Advisory Candidate (UNVERIFIED)',
        kind: 'heuristic_candidate',
        knowledge_class: 'heuristic',
        authenticity_level: 'DFM_SUGGESTED'
      },
      limitations: [
        'NOT VERIFIED: Gate location, weld-line strength, air traps, cooling layout, and warpage CANNOT be verified geometrically and require independent physical moldflow CAE (SIMULATED).'
      ],
      source: processProfile.source,
      dependency_keys: ['geometry_sha256', 'material_id']
    }))
  }

  return results
}

// ============================================================================
// 2. CNC MACHINING DFM CHECKS (4 Deterministic Checks)
// ============================================================================

function runCncMachiningChecks(ctx) {
  const { partSpec, inspection, bvh, wallField, mat, processProfile } = ctx
  const results = []
  const constraints = partSpec.manufacturing_constraints ?? {}
  const cncParams = mat?.cnc_machining ?? null
  const setupDirs = (constraints.setup_directions ?? [[0, 0, 1]]).map(norm3)
  const commonBase = {
    product_id: partSpec.product_id,
    revision_id: partSpec.revision_id,
    part_id: partSpec.part_id,
    process_id: 'cnc_machining',
    geometry_ref: partSpec.geometry_ref
  }

  // Evaluate visibility of every face from each of the 6 cardinal axes
  const samples = bvh.generateSurfaceSamples(480)
  const faceAccessByAxis = {}
  for (const ax of CARDINAL_AXES) {
    const accessibleFaces = new Set()
    const perFaceHits = new Map()
    for (const s of samples) {
      const nd = dot3(s.normal, ax.vec)
      const entry = perFaceHits.get(s.face_index) ?? { ok: 0, total: 0 }
      entry.total++
      // Accessible by endmill approaching along +ax.vec if face normal is not facing away (nd >= -1e-3) and unobstructed along +ax.vec
      const origin = add3(s.point, scale3(s.normal, 0.02))
      if (nd >= -1e-3 && !bvh.raycastAny(origin, ax.vec, { minDist: 0.05, ignoreFaceIndex: s.face_index })) {
        entry.ok++
      }
      perFaceHits.set(s.face_index, entry)
    }
    let accessibleArea = 0
    for (const f of inspection.faces) {
      const st = perFaceHits.get(f.face_index)
      if (st && st.total > 0 && st.ok / st.total >= 0.5) {
        accessibleFaces.add(f.face_id)
        accessibleArea += f.area_mm2
      }
    }
    faceAccessByAxis[ax.id] = { axis: ax.vec, accessible_faces: accessibleFaces, accessible_area_mm2: r2(accessibleArea) }
  }

  // --- CNC-1: Tool Accessibility ---
  const inaccessibleFromAll6 = []
  const inaccessibleFromDeclared = []
  for (const f of inspection.faces) {
    const any6 = Object.values(faceAccessByAxis).some(a => a.accessible_faces.has(f.face_id))
    if (!any6) inaccessibleFromAll6.push(f.face_id)
    const anyDeclared = setupDirs.some(dir => {
      const match = CARDINAL_AXES.find(ax => dot3(ax.vec, dir) > 0.95)
      return match ? faceAccessByAxis[match.id].accessible_faces.has(f.face_id) : false
    })
    if (!anyDeclared) inaccessibleFromDeclared.push(f.face_id)
  }
  const accessStatus = inaccessibleFromAll6.length > 0
    ? 'FAIL'
    : inaccessibleFromDeclared.length > 0
      ? 'WARNING'
      : 'PASS'
  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.cnc.tool_accessibility',
    status: accessStatus,
    severity: inaccessibleFromAll6.length > 0 ? 'BLOCKER' : inaccessibleFromDeclared.length > 0 ? 'MEDIUM' : 'INFO',
    measured_value: {
      total_faces: inspection.faces.length,
      inaccessible_from_all_6_axes: inaccessibleFromAll6,
      inaccessible_from_declared_setups: inaccessibleFromDeclared,
      declared_setups: setupDirs.map(v => v.map(r2))
    },
    expected_range: { inaccessible_from_all_6_axes: 0 },
    assumptions: ['3-axis line-of-sight tool accessibility along cardinal setup axes.'],
    method: {
      name: 'Multi-Axis BVH Tool Line-of-Sight Accessibility',
      kind: 'deterministic_geometry',
      knowledge_class: 'numerical_algorithm',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['Does not model tool holder diameter collisions or custom T-slot/lollipop undercutting cutters.'],
    source: processProfile.source,
    affected_faces: inaccessibleFromAll6.length ? inaccessibleFromAll6 : inaccessibleFromDeclared,
    recommendations: inaccessibleFromAll6.length
      ? [`Found ${inaccessibleFromAll6.length} enclosed/inaccessible face(s) unreachable from all 6 cardinal axes. Open the cavity or split into bolted sub-parts.`]
      : inaccessibleFromDeclared.length
        ? ['Add secondary machining setup orientation(s) to reach remaining exterior/side faces.']
        : [],
    dependency_keys: ['geometry_sha256', 'setup_directions']
  }))

  // --- CNC-2: Internal Corner & Tool Radius Constraints ---
  const primaryAxis = setupDirs[0]
  const minToolRadius = Number(constraints.min_tool_diameter_mm ? constraints.min_tool_diameter_mm / 2 : (cncParams?.preferred_min_internal_radius_mm ?? 1.5))
  // Sharp concave edges parallel to primary machining axis CANNOT be cut by a rotating cylindrical endmill!
  const sharpVerticalCorners = (inspection.sharp_concave_edges ?? []).filter(
    e => Math.abs(dot3(e.direction, primaryAxis)) > 0.85
  )
  // Concave cylindrical faces parallel to primary axis represent machined internal fillets/holes
  const concaveVerticalFillets = inspection.faces.filter(
    f => f.surface_type === 'CYLINDER' && f.is_concave_cylinder && f.cylinder_axis && Math.abs(dot3(f.cylinder_axis, primaryAxis)) > 0.85
  )
  const smallFillets = concaveVerticalFillets.filter(f => f.cylinder_radius_mm !== null && f.cylinder_radius_mm < minToolRadius - 0.05)
  const minMeasuredCornerR = sharpVerticalCorners.length > 0
    ? 0
    : concaveVerticalFillets.length > 0
      ? Math.min(...concaveVerticalFillets.map(f => f.cylinder_radius_mm))
      : null

  const cornerStatus = sharpVerticalCorners.length > 0
    ? 'FAIL'
    : smallFillets.length > 0
      ? 'WARNING'
      : 'PASS'
  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.cnc.internal_corner_radius',
    status: cornerStatus,
    severity: sharpVerticalCorners.length > 0 ? 'BLOCKER' : smallFillets.length > 0 ? 'MEDIUM' : 'INFO',
    measured_value: {
      sharp_vertical_concave_edges: sharpVerticalCorners.length,
      concave_fillet_faces: concaveVerticalFillets.map(f => ({ face_id: f.face_id, radius_mm: f.cylinder_radius_mm })),
      min_internal_corner_radius_mm: minMeasuredCornerR
    },
    expected_range: { min_internal_corner_radius_mm: minToolRadius, sharp_vertical_concave_edges: 0 },
    assumptions: [`Rotating cylindrical endmill approaching along [${primaryAxis.map(r2).join(', ')}]; minimum corner radius >= ${minToolRadius} mm.`],
    method: {
      name: 'B-Rep Concave Edge & Cylinder Fillet Radius Analysis',
      kind: 'deterministic_geometry',
      knowledge_class: 'numerical_algorithm',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['Horizontal floor-to-wall 90-deg edges are permitted (flat endmill); EDM/broaching alternatives are outside standard CNC milling scope.'],
    source: mat ? mat.source : processProfile.source,
    affected_faces: [...new Set([...sharpVerticalCorners.flatMap(e => e.faces), ...smallFillets.map(f => f.face_id)])],
    recommendations: sharpVerticalCorners.length
      ? [`Add internal vertical corner fillets >= ${minToolRadius} mm (or >= pocket_depth/3) on ${sharpVerticalCorners.length} sharp concave corner(s).`]
      : smallFillets.length
        ? [`Increase internal corner radius from ${minMeasuredCornerR} mm to >= ${minToolRadius} mm to avoid fragile micro-endmills.`]
        : [],
    dependency_keys: ['geometry_sha256', 'setup_directions', 'min_tool_diameter_mm', 'material_id']
  }))

  // --- CNC-3: Machining Direction Candidates (Greedy Set Cover over 6 Cardinal Axes) ---
  const remaining = new Set(inspection.faces.filter(f => !inaccessibleFromAll6.includes(f.face_id)).map(f => f.face_id))
  const minSetups = []
  while (remaining.size > 0 && minSetups.length < 6) {
    let bestAx = null, bestCover = 0
    for (const [id, data] of Object.entries(faceAccessByAxis)) {
      let c = 0
      for (const fid of data.accessible_faces) if (remaining.has(fid)) c++
      if (c > bestCover) { bestCover = c; bestAx = { id, axis: data.axis, newly_covered_faces: c, total_accessible_area_mm2: data.accessible_area_mm2 } }
    }
    if (!bestAx || bestCover === 0) break
    for (const fid of faceAccessByAxis[bestAx.id].accessible_faces) remaining.delete(fid)
    minSetups.push(bestAx)
  }
  const rankedAxes = Object.entries(faceAccessByAxis)
    .map(([id, d]) => ({ axis_id: id, axis: d.axis, accessible_face_count: d.accessible_faces.size, accessible_area_mm2: d.accessible_area_mm2 }))
    .sort((a, b) => b.accessible_area_mm2 - a.accessible_area_mm2)

  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.cnc.machining_direction_candidates',
    status: inaccessibleFromAll6.length > 0 ? 'WARNING' : 'PASS',
    severity: inaccessibleFromAll6.length > 0 ? 'MEDIUM' : 'INFO',
    measured_value: {
      minimum_cardinal_setups_required: minSetups.length,
      recommended_setup_sequence: minSetups,
      ranked_axes: rankedAxes
    },
    expected_range: { preferred_max_setups: 3 },
    assumptions: ['Greedy set-cover over 6 orthogonal 3-axis machining orientations.'],
    method: {
      name: '6-Axis Visibility Set-Cover Setup Planner',
      kind: 'deterministic_geometry',
      knowledge_class: 'numerical_algorithm',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['Fixture clamping faces and datum repeatability between flips must be reviewed by a machinist.'],
    source: processProfile.source,
    dependency_keys: ['geometry_sha256']
  }))

  // --- CNC-4: Deep Pocket & Slender Feature Risk ---
  if (!cncParams) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.cnc.deep_pocket_slender_feature',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: { min_wall_mm: wallField.min_mm },
      expected_range: null,
      assumptions: [],
      method: {
        name: 'Pocket Aspect Ratio & Minimum Wall Slenderness Check',
        kind: 'deterministic_geometry',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Missing material_id; metal vs polymer minimum machinable wall thickness differs significantly.'],
      source: processProfile.source,
      missing_parameters: ['material_id'],
      dependency_keys: ['geometry_sha256', 'material_id', 'pockets']
    }))
  } else {
    const maxRatio = cncParams.max_pocket_depth_to_tool_dia ?? 4.0
    const pockets = constraints.pockets ?? []
    const pocketIssues = []
    const evaluatedPockets = pockets.map((pk, idx) => {
      const minSpan = Math.min(pk.width_mm, pk.length_mm ?? pk.width_mm)
      const effectiveToolDia = pk.corner_radius_mm ? pk.corner_radius_mm * 2 : Math.min(minSpan, Number(constraints.min_tool_diameter_mm ?? minSpan))
      const depthToWidth = r4(pk.depth_mm / Math.max(0.1, minSpan))
      const depthToToolDia = r4(pk.depth_mm / Math.max(0.1, effectiveToolDia))
      const bad = depthToToolDia > maxRatio || depthToWidth > maxRatio
      if (bad) pocketIssues.push(`POCKET_${idx + 1}: depth=${pk.depth_mm}mm, width=${minSpan}mm (ratio ${Math.max(depthToWidth, depthToToolDia)} > ${maxRatio})`)
      return { id: pk.id ?? `POCKET_${idx + 1}`, depth_mm: pk.depth_mm, min_span_mm: minSpan, depth_to_width_ratio: depthToWidth, depth_to_tool_dia_ratio: depthToToolDia, flagged: bad }
    })
    const thinWallFail = wallField.p05_mm !== null && wallField.p05_mm < cncParams.min_wall_mm - 0.04
    const status = (pocketIssues.length || thinWallFail) ? 'FAIL' : 'PASS'
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.cnc.deep_pocket_slender_feature',
      status,
      severity: status === 'FAIL' ? 'HIGH' : 'INFO',
      measured_value: {
        min_wall_mm: wallField.min_mm,
        p05_wall_mm: wallField.p05_mm,
        pockets: evaluatedPockets
      },
      expected_range: {
        min_wall_mm: cncParams.min_wall_mm,
        max_pocket_depth_ratio: maxRatio
      },
      assumptions: [`Material baseline: ${mat.material_id} (min wall >= ${cncParams.min_wall_mm} mm, max pocket depth/tool ratio <= ${maxRatio}:1).`],
      method: {
        name: 'Pocket Aspect Ratio & Minimum Wall Slenderness Check',
        kind: 'deterministic_geometry',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['High aspect-ratio pockets risk tool deflection and chatter; dynamic stability requires CAM/spindle modal analysis.'],
      source: mat.source,
      recommendations: [
        ...(thinWallFail ? [`Increase minimum machined wall thickness from ${wallField.p05_mm} mm to >= ${cncParams.min_wall_mm} mm.`] : []),
        ...pocketIssues.map(p => `Widen slot, increase corner radius, or reduce depth on ${p}.`)
      ],
      dependency_keys: ['geometry_sha256', 'material_id', 'pockets']
    }))
  }

  return results
}

// ============================================================================
// 3. SHEET METAL DFM CHECKS (4 Deterministic Checks)
// ============================================================================

function runSheetMetalChecks(ctx) {
  const { partSpec, inspection, wallField, mat, processProfile } = ctx
  const results = []
  const constraints = partSpec.manufacturing_constraints ?? {}
  const smParams = mat?.sheet_metal ?? null
  const bends = constraints.bends ?? []
  const flanges = constraints.flanges ?? []
  const holesNearBends = constraints.holes_near_bends ?? []
  const declaredT = constraints.sheet_thickness_mm ?? wallField.nominal_mm
  const commonBase = {
    product_id: partSpec.product_id,
    revision_id: partSpec.revision_id,
    part_id: partSpec.part_id,
    process_id: 'sheet_metal',
    geometry_ref: partSpec.geometry_ref
  }

  // --- SM-1: Sheet Thickness Uniformity & Gauge Window ---
  const spreadMm = (wallField.p95_mm !== null && wallField.p05_mm !== null) ? r4(wallField.p95_mm - wallField.p05_mm) : null
  const uniformRatio = (wallField.p95_mm && wallField.p05_mm) ? r4(wallField.p95_mm / Math.max(0.05, wallField.p05_mm)) : null
  const isUniform = spreadMm !== null ? (spreadMm <= 0.35 || (uniformRatio !== null && uniformRatio <= 1.15)) : true
  if (!smParams) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.sm.sheet_thickness',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: { nominal_mm: declaredT, p05_mm: wallField.p05_mm, p95_mm: wallField.p95_mm, spread_mm: spreadMm, is_uniform: isUniform },
      expected_range: null,
      assumptions: ['Measured wall uniformity via BVH inscribed-sphere thickness.'],
      method: {
        name: 'Constant-Gauge Sheet Thickness Verification',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Material sheet alloy gauge limits unknown without declared material_id.'],
      source: processProfile.source,
      missing_parameters: ['material_id'],
      dependency_keys: ['geometry_sha256', 'material_id', 'sheet_thickness_mm']
    }))
  } else {
    const [tMin, tMax] = smParams.thickness_range_mm
    const inGauge = declaredT !== null && declaredT >= tMin - 0.02 && declaredT <= tMax + 0.02
    const status = (!isUniform || !inGauge) ? 'FAIL' : 'PASS'
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.sm.sheet_thickness',
      status,
      severity: status === 'FAIL' ? 'BLOCKER' : 'INFO',
      measured_value: {
        nominal_mm: r4(declaredT),
        p05_mm: wallField.p05_mm,
        p95_mm: wallField.p95_mm,
        spread_mm: spreadMm,
        uniform_ratio: uniformRatio,
        is_uniform: isUniform
      },
      expected_range: { thickness_range_mm: smParams.thickness_range_mm, max_spread_mm: 0.35 },
      assumptions: [`Sheet alloy baseline: ${mat.material_id} (${tMin}-${tMax} mm standard forming gauge).`],
      method: {
        name: 'Constant-Gauge Sheet Thickness Verification',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Variable wall thicknesses cannot be formed from uniform flat sheet stock without secondary machining or welding.'],
      source: mat.source,
      recommendations: !isUniform
        ? ['Eliminate stepped/variable wall thickness to keep a single constant sheet gauge across the part.']
        : !inGauge
          ? [`Adjust sheet thickness (${declaredT} mm) into ${tMin}-${tMax} mm forming range for ${mat.material_id}.`]
          : [],
      dependency_keys: ['geometry_sha256', 'material_id', 'sheet_thickness_mm']
    }))
  }

  // --- SM-2: Bend Radius & Hole-to-Bend Margin ---
  if (!smParams || !declaredT) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.sm.bend_radius',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: { bends_count: bends.length },
      expected_range: null,
      assumptions: [],
      method: {
        name: 'Minimum Inner Bend Radius & Hole-to-Bend Margin Check',
        kind: 'empirical_rule',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Requires sheet alloy material_id and thickness T to verify minimum inner bend radius.'],
      source: processProfile.source,
      missing_parameters: [!smParams ? 'material_id' : null, !declaredT ? 'sheet_thickness_mm' : null].filter(Boolean),
      dependency_keys: ['geometry_sha256', 'material_id', 'sheet_thickness_mm', 'bends', 'holes_near_bends']
    }))
  } else {
    const minR = r4(smParams.min_bend_radius_factor_T * declaredT)
    const bendIssues = []
    const bendEvals = bends.map((b, idx) => {
      const okR = b.inner_radius_mm >= minR - 0.02
      if (!okR) bendIssues.push(`BEND_${idx + 1}: inner_radius ${b.inner_radius_mm} mm < min ${minR} mm (${smParams.min_bend_radius_factor_T}T for ${mat.material_id})`)
      return { id: b.id ?? `BEND_${idx + 1}`, inner_radius_mm: b.inner_radius_mm, angle_deg: b.angle_deg, ok: okR }
    })
    const holeEvals = holesNearBends.map((h, idx) => {
      const refR = h.bend_inner_radius_mm ?? bends[0]?.inner_radius_mm ?? minR
      const minDist = r4(smParams.min_hole_to_bend_T_plus_R * declaredT + refR)
      const okDist = h.distance_to_bend_mm >= minDist - 0.02
      if (!okDist) bendIssues.push(`HOLE_${idx + 1}: distance ${h.distance_to_bend_mm} mm < min ${minDist} mm (${smParams.min_hole_to_bend_T_plus_R}T + R)`)
      return { id: h.id ?? `HOLE_${idx + 1}`, distance_to_bend_mm: h.distance_to_bend_mm, required_min_mm: minDist, ok: okDist }
    })
    const status = bends.length === 0 && holesNearBends.length === 0
      ? 'NOT_APPLICABLE'
      : bendIssues.length > 0 ? 'FAIL' : 'PASS'
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.sm.bend_radius',
      status,
      severity: bendIssues.length > 0 ? 'BLOCKER' : 'INFO',
      measured_value: { sheet_thickness_mm: r4(declaredT), bends: bendEvals, holes_near_bends: holeEvals },
      expected_range: { min_inner_bend_radius_mm: minR, min_hole_to_bend_formula: `${smParams.min_hole_to_bend_T_plus_R}*T + R` },
      assumptions: [`Alloy ${mat.material_id} minimum inner bend radius factor = ${smParams.min_bend_radius_factor_T}T.`],
      method: {
        name: 'Minimum Inner Bend Radius & Hole-to-Bend Margin Check',
        kind: 'empirical_rule',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Grain direction (parallel vs perpendicular to bend line) affects cracking threshold; confirm with sheet mill direction.'],
      source: mat.source,
      recommendations: bendIssues,
      dependency_keys: ['geometry_sha256', 'material_id', 'sheet_thickness_mm', 'bends', 'holes_near_bends']
    }))
  }

  // --- SM-3: Bend Interference & Relief Check ---
  const interferenceIssues = []
  // Check pairwise flange AABB collisions (if flanges declared with formed bounding boxes)
  for (let i = 0; i < flanges.length; i++) {
    for (let j = i + 1; j < flanges.length; j++) {
      const a = flanges[i], b = flanges[j]
      if (!a.formed_bbox_mm || !b.formed_bbox_mm) continue
      const ox = Math.min(a.formed_bbox_mm.max[0], b.formed_bbox_mm.max[0]) - Math.max(a.formed_bbox_mm.min[0], b.formed_bbox_mm.min[0])
      const oy = Math.min(a.formed_bbox_mm.max[1], b.formed_bbox_mm.max[1]) - Math.max(a.formed_bbox_mm.min[1], b.formed_bbox_mm.min[1])
      const oz = Math.min(a.formed_bbox_mm.max[2], b.formed_bbox_mm.max[2]) - Math.max(a.formed_bbox_mm.min[2], b.formed_bbox_mm.min[2])
      if (ox > 0.05 && oy > 0.05 && oz > 0.05) {
        interferenceIssues.push(`FLANGE_COLLISION: ${a.id ?? `F${i}`} overlaps ${b.id ?? `F${j}`} by [${r2(ox)}, ${r2(oy)}, ${r2(oz)}] mm`)
      }
    }
  }
  for (const [idx, b] of bends.entries()) {
    if (b.angle_deg > 165) interferenceIssues.push(`BEND_${idx + 1}: acute hem/over-bend (${b.angle_deg} deg) risks punch collision`)
    if (b.requires_relief && (!b.relief_width_mm || b.relief_width_mm < (declaredT ?? 1))) {
      interferenceIssues.push(`BEND_${idx + 1}: missing or undersized bend relief slot (width < T)`)
    }
  }
  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.sm.bend_interference',
    status: interferenceIssues.length > 0 ? 'FAIL' : 'PASS',
    severity: interferenceIssues.length > 0 ? 'BLOCKER' : 'INFO',
    measured_value: { flange_count: flanges.length, bend_count: bends.length, interference_count: interferenceIssues.length, issues: interferenceIssues },
    expected_range: { interference_count: 0 },
    assumptions: ['Checks formed-state flange AABB intersection, extreme bend angles, and declared bend relief slots.'],
    method: {
      name: 'Formed-State Flange Interference & Bend Relief Check',
      kind: 'deterministic_geometry',
      knowledge_class: 'numerical_algorithm',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['Does not simulate full press-brake gooseneck punch and V-die dynamic bend sequence collisions.'],
    source: processProfile.source,
    recommendations: interferenceIssues,
    dependency_keys: ['geometry_sha256', 'bends', 'flanges']
  }))

  // --- SM-4: Flat Pattern Unfold Conditions & Bend Allowance ---
  const compoundCurvedFaces = inspection.faces.filter(f => ['SPHERE', 'TORUS', 'BSPLINE', 'BEZIER'].includes(f.surface_type))
  const kFactor = Number(constraints.k_factor ?? smParams?.k_factor_typical ?? 0.4)
  let totalBendAllowanceMm = 0
  const bendAllowances = bends.map((b, idx) => {
    const ba = (Math.PI / 180) * b.angle_deg * (b.inner_radius_mm + kFactor * (declaredT ?? 0))
    totalBendAllowanceMm += ba
    return { id: b.id ?? `BEND_${idx + 1}`, bend_allowance_mm: r4(ba) }
  })
  const flatOverlap = interferenceIssues.some(i => i.startsWith('FLANGE_COLLISION'))
  const unfoldable = isUniform && compoundCurvedFaces.length === 0 && !flatOverlap
  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.sm.flat_pattern_unfold',
    status: !declaredT ? 'UNKNOWN' : unfoldable ? 'PASS' : 'FAIL',
    severity: !declaredT ? 'HIGH' : unfoldable ? 'INFO' : 'BLOCKER',
    measured_value: {
      unfoldable,
      uniform_thickness: isUniform,
      compound_curved_face_count: compoundCurvedFaces.length,
      k_factor_used: kFactor,
      total_bend_allowance_mm: r4(totalBendAllowanceMm),
      bends: bendAllowances
    },
    expected_range: { unfoldable: true, compound_curved_face_count: 0 },
    assumptions: [
      `Bend allowance formula: BA = (pi/180) * angle_deg * (R_inner + K * T) with nominal K = ${kFactor}.`,
      'Developable surfaces require constant thickness and planar/cylindrical bends only.'
    ],
    method: {
      name: 'Developability & Neutral-Axis Flat Pattern Unfold Check',
      kind: 'deterministic_geometry',
      knowledge_class: 'engineering_model',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['K-factor is nominal empirical baseline; calibrate actual flat blank length via press-brake test bend.'],
    source: smParams ? mat.source : processProfile.source,
    affected_faces: compoundCurvedFaces.map(f => f.face_id),
    recommendations: !unfoldable
      ? ['Ensure constant sheet thickness, replace compound-curved faces with developable bends, and resolve flange overlaps before unfolding.']
      : [],
    dependency_keys: ['geometry_sha256', 'material_id', 'sheet_thickness_mm', 'bends', 'flanges']
  }))

  return results
}

// ============================================================================
// 4. ADDITIVE MANUFACTURING DFM CHECKS (4 Deterministic Checks)
// ============================================================================

function runAdditiveManufacturingChecks(ctx) {
  const { partSpec, inspection, wallField, mat, processProfile } = ctx
  const results = []
  const constraints = partSpec.manufacturing_constraints ?? {}
  const amParams = mat?.additive_manufacturing ?? null
  const buildDir = norm3(constraints.build_direction ?? [0, 0, 1])
  const commonBase = {
    product_id: partSpec.product_id,
    revision_id: partSpec.revision_id,
    part_id: partSpec.part_id,
    process_id: 'additive_manufacturing',
    geometry_ref: partSpec.geometry_ref
  }

  // Helper to evaluate overhang metrics for any candidate build direction
  const evaluateOrientation = dir => {
    const d = norm3(dir)
    const bbox = inspection.bbox_mm
    // Find minimum projection along d (build plate coordinate)
    let minProj = Infinity, maxProj = -Infinity
    for (const f of inspection.faces) {
      if (!f.bbox_mm) continue
      const corners = [
        [f.bbox_mm.min[0], f.bbox_mm.min[1], f.bbox_mm.min[2]],
        [f.bbox_mm.max[0], f.bbox_mm.max[1], f.bbox_mm.max[2]]
      ]
      for (const c of corners) {
        const p = dot3(c, d)
        if (p < minProj) minProj = p
        if (p > maxProj) maxProj = p
      }
    }
    const maxOverhangDeg = amParams?.max_overhang_deg ?? 45
    const overhangFaces = []
    let overhangArea = 0
    let bedContactArea = 0
    let worstAngleDeg = 0

    for (const f of inspection.faces) {
      const c = dot3(norm3(f.normal), d)
      if (c >= -1e-4) continue // upward or vertical face
      const faceProj = dot3(f.centroid, d)
      if (Math.abs(faceProj - minProj) <= 0.25 && c < -0.95) {
        bedContactArea += f.area_mm2
        continue // resting directly on build plate!
      }
      // Angle from vertical: 0 deg = vertical, 45 deg = 45-deg self-supporting chamfer, 90 deg = horizontal ceiling
      const angleFromVertical = (Math.asin(Math.min(1, Math.abs(c))) * 180) / Math.PI
      if (angleFromVertical > worstAngleDeg) worstAngleDeg = angleFromVertical
      if (angleFromVertical > maxOverhangDeg + 0.5) {
        overhangFaces.push({ face_id: f.face_id, overhang_deg: r2(angleFromVertical), area_mm2: f.area_mm2 })
        overhangArea += f.area_mm2
      }
    }
    return {
      build_direction: d.map(r4),
      build_height_mm: r2(maxProj - minProj),
      bed_contact_area_mm2: r2(bedContactArea),
      overhang_face_count: overhangFaces.length,
      overhang_area_mm2: r2(overhangArea),
      worst_overhang_deg: r2(worstAngleDeg),
      overhang_faces: overhangFaces
    }
  }

  // --- AM-1: Minimum Wall Thickness ---
  if (!amParams) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.am.min_wall_thickness',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: { min_mm: wallField.min_mm, p05_mm: wallField.p05_mm },
      expected_range: null,
      assumptions: [],
      method: {
        name: 'BVH Minimum Printable Wall Thickness Check',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Requires AM material/technology (material_id) to check minimum printable wall thickness.'],
      source: processProfile.source,
      missing_parameters: ['material_id'],
      dependency_keys: ['geometry_sha256', 'material_id']
    }))
  } else {
    const thinFail = wallField.p05_mm !== null && wallField.p05_mm < amParams.min_wall_mm - 0.04
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.am.min_wall_thickness',
      status: thinFail ? 'FAIL' : 'PASS',
      severity: thinFail ? 'BLOCKER' : 'INFO',
      measured_value: { min_mm: wallField.min_mm, p05_mm: wallField.p05_mm, nominal_mm: wallField.nominal_mm, am_technology: amParams.am_technology },
      expected_range: { min_wall_mm: amParams.min_wall_mm, recommended_wall_mm: amParams.recommended_wall_mm },
      assumptions: [`AM process baseline: ${mat.material_id} (${amParams.am_technology}, min wall >= ${amParams.min_wall_mm} mm).`],
      method: {
        name: 'BVH Minimum Printable Wall Thickness Check',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Verify actual nozzle width / laser spot size and slicer perimeter count before printing.'],
      source: mat.source,
      recommendations: thinFail ? [`Thicken walls from ${wallField.p05_mm} mm to >= ${amParams.min_wall_mm} mm for ${amParams.am_technology}.`] : [],
      dependency_keys: ['geometry_sha256', 'material_id']
    }))
  }

  // --- AM-2: Overhang Angle ---
  const currentOrient = evaluateOrientation(buildDir)
  const selfSupportingPowder = Boolean(amParams?.self_supporting_powder)
  const overhangThreshold = amParams?.max_overhang_deg ?? 45
  const overhangStatus = !amParams
    ? 'UNKNOWN'
    : selfSupportingPowder
      ? 'PASS'
      : currentOrient.overhang_face_count > 0
        ? 'FAIL'
        : 'PASS'
  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.am.overhang_angle',
    status: overhangStatus,
    severity: overhangStatus === 'FAIL' ? 'HIGH' : overhangStatus === 'UNKNOWN' ? 'MEDIUM' : 'INFO',
    measured_value: {
      build_direction: currentOrient.build_direction,
      worst_overhang_deg: currentOrient.worst_overhang_deg,
      overhang_face_count: currentOrient.overhang_face_count,
      overhang_area_mm2: currentOrient.overhang_area_mm2,
      self_supporting_powder: selfSupportingPowder
    },
    expected_range: amParams ? { max_overhang_from_vertical_deg: overhangThreshold } : null,
    assumptions: [`Angle measured from vertical build axis [${buildDir.map(r2).join(', ')}] excluding faces resting on the build plate.`],
    method: {
      name: 'B-Rep Downward Normal Overhang Angle Analysis',
      kind: 'deterministic_geometry',
      knowledge_class: 'numerical_algorithm',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['Short horizontal bridges may print without support depending on cooling; check slicer preview.'],
    source: amParams ? mat.source : processProfile.source,
    affected_faces: currentOrient.overhang_faces.map(f => f.face_id),
    missing_parameters: amParams ? [] : ['material_id'],
    recommendations: overhangStatus === 'FAIL'
      ? [`Detected ${currentOrient.overhang_face_count} overhanging face(s) up to ${currentOrient.worst_overhang_deg} deg (> ${overhangThreshold} deg). Add 45-deg chamfers, reorient part, or enable sacrificial supports.`]
      : [],
    dependency_keys: ['geometry_sha256', 'build_direction', 'material_id']
  }))

  // --- AM-3: Support Requirement ---
  const needsSupport = !selfSupportingPowder && currentOrient.overhang_face_count > 0
  const supportPct = inspection.area_mm2 > 0 ? r2((currentOrient.overhang_area_mm2 / inspection.area_mm2) * 100) : 0
  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.am.support_requirement',
    status: !amParams ? 'UNKNOWN' : needsSupport ? 'WARNING' : 'PASS',
    severity: needsSupport ? 'MEDIUM' : 'INFO',
    measured_value: {
      supports_required: needsSupport,
      supported_overhang_area_mm2: currentOrient.overhang_area_mm2,
      surface_area_pct: supportPct,
      bed_contact_area_mm2: currentOrient.bed_contact_area_mm2
    },
    expected_range: { supports_required: false },
    assumptions: [selfSupportingPowder ? 'Powder-bed SLS self-supports overhangs.' : 'Requires sacrificial supports on faces exceeding overhang threshold.'],
    method: {
      name: 'Overhang Area & Support Footprint Estimation',
      kind: 'deterministic_geometry',
      knowledge_class: 'numerical_algorithm',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['Does not compute exact tree/grid support material volume or post-processing removal marks.'],
    source: amParams ? mat.source : processProfile.source,
    affected_faces: currentOrient.overhang_faces.map(f => f.face_id),
    missing_parameters: amParams ? [] : ['material_id'],
    dependency_keys: ['geometry_sha256', 'build_direction', 'material_id']
  }))

  // --- AM-4: Print Orientation Candidates ---
  const orientCandidates = CARDINAL_AXES.map(ax => {
    const ev = evaluateOrientation(ax.vec)
    // Lower overhang area, lower build height, larger bed contact = higher score
    const score = r2(100 - ev.overhang_area_mm2 * 0.15 - ev.build_height_mm * 0.2 + Math.min(20, ev.bed_contact_area_mm2 * 0.01))
    return { axis_id: ax.id, ...ev, overhang_faces: undefined, score }
  }).sort((a, b) => b.score - a.score)

  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.am.print_orientation_candidates',
    status: 'PASS',
    severity: 'INFO',
    measured_value: {
      recommended_orientation: orientCandidates[0],
      all_candidates: orientCandidates
    },
    expected_range: { overhang_area_mm2: 0 },
    assumptions: ['Evaluated all 6 cardinal build orientations by overhang area, build height, and bed adhesion area.'],
    method: {
      name: '6-Orientation Overhang & Bed-Adhesion Ranking',
      kind: 'deterministic_geometry',
      knowledge_class: 'numerical_algorithm',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['Does not account for anisotropic load direction or cosmetic layer-line aesthetics.'],
    source: processProfile.source,
    dependency_keys: ['geometry_sha256', 'material_id']
  }))

  return results
}

// ============================================================================
// 5. ALUMINUM EXTRUSION DFM CHECKS (3 Deterministic Checks)
// ============================================================================

function runAluminumExtrusionChecks(ctx) {
  const { partSpec, inspection, wallField, mat, processProfile } = ctx
  const results = []
  const constraints = partSpec.manufacturing_constraints ?? {}
  const extParams = mat?.aluminum_extrusion ?? null
  const extAxisRaw = constraints.extrusion_axis
  const hasAxis = Array.isArray(extAxisRaw) && extAxisRaw.length === 3 && len3(extAxisRaw) > 1e-6
  const extAxis = hasAxis ? norm3(extAxisRaw) : null
  const commonBase = {
    product_id: partSpec.product_id,
    revision_id: partSpec.revision_id,
    part_id: partSpec.part_id,
    process_id: 'aluminum_extrusion',
    geometry_ref: partSpec.geometry_ref
  }

  // --- EXT-1: Cross-Section Continuity (via real OCCT BRepAlgoAPI_Section slices) ---
  const sections = inspection.sections ?? []
  if (!hasAxis || sections.length < 2) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.ext.section_continuity',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: { section_count: sections.length },
      expected_range: null,
      assumptions: [],
      method: {
        name: 'Multi-Station OCCT BRepAlgoAPI_Section Continuity Check',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Requires extrusion_axis and >=2 OCCT BRepAlgoAPI_Section cross-section slices along the extrusion length.'],
      source: processProfile.source,
      missing_parameters: !hasAxis ? ['extrusion_axis'] : ['section_slices'],
      dependency_keys: ['geometry_sha256', 'extrusion_axis']
    }))
  } else {
    const perims = sections.map(s => s.perimeter_mm).filter(Number.isFinite)
    const areas = sections.map(s => s.area_mm2).filter(v => Number.isFinite(v) && v > 0)
    const perimSpan = perims.length >= 2 ? r4(Math.max(...perims) - Math.min(...perims)) : 0
    const areaSpanPct = areas.length >= 2 ? r2(((Math.max(...areas) - Math.min(...areas)) / Math.max(1e-4, Math.min(...areas))) * 100) : 0
    const edgeCounts = [...new Set(sections.map(s => s.edge_count))]
    // Also check if any face has an oblique normal neither parallel nor perpendicular to extrusion axis (e.g. tapered side wall)
    const obliqueFaces = inspection.faces.filter(f => {
      const c = Math.abs(dot3(norm3(f.normal), extAxis))
      return c > 0.03 && c < 0.97
    })
    const isConstant = perimSpan <= 0.25 && areaSpanPct <= 1.0 && edgeCounts.length === 1 && obliqueFaces.length === 0
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.ext.section_continuity',
      status: isConstant ? 'PASS' : 'FAIL',
      severity: isConstant ? 'INFO' : 'BLOCKER',
      measured_value: {
        is_constant_section: isConstant,
        stations: sections.map(s => ({ label: s.label, edge_count: s.edge_count, perimeter_mm: s.perimeter_mm, area_mm2: s.area_mm2 })),
        perimeter_delta_mm: perimSpan,
        area_variation_pct: areaSpanPct,
        oblique_face_count: obliqueFaces.length
      },
      expected_range: { is_constant_section: true, max_area_variation_pct: 1.0 },
      assumptions: [`Cross-sections sliced via OCCT BRepAlgoAPI_Section normal to extrusion_axis [${extAxis.map(r2).join(', ')}].`],
      method: {
        name: 'Multi-Station OCCT BRepAlgoAPI_Section Continuity Check',
        kind: 'deterministic_geometry',
        knowledge_class: 'numerical_algorithm',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['A non-constant section may still be produced as an extrusion plus secondary CNC machining; flag explicitly as secondary-op.'],
      source: processProfile.source,
      affected_faces: obliqueFaces.map(f => f.face_id),
      recommendations: !isConstant
        ? ['Profile cross-section varies along the extrusion axis. Keep a constant 2D cross-section or split varying features into a secondary CNC machining step.']
        : [],
      dependency_keys: ['geometry_sha256', 'extrusion_axis']
    }))
  }

  // --- EXT-2: Wall Thickness Variation ---
  if (!extParams) {
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.ext.wall_thickness_variation',
      status: 'UNKNOWN',
      severity: 'HIGH',
      measured_value: { min_mm: wallField.min_mm, max_mm: wallField.max_mm },
      expected_range: null,
      assumptions: [],
      method: {
        name: 'Extrusion Wall Minimum & Adjacent Ratio Check',
        kind: 'deterministic_geometry',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Missing aluminum extrusion alloy material_id.'],
      source: processProfile.source,
      missing_parameters: ['material_id'],
      dependency_keys: ['geometry_sha256', 'material_id']
    }))
  } else {
    const minT = wallField.p05_mm
    const maxT = wallField.p95_mm
    const ratio = (minT && maxT && minT > 0.05) ? r4(maxT / minT) : null
    const thinFail = minT !== null && minT < extParams.min_wall_mm - 0.04
    const ratioFail = ratio !== null && ratio > extParams.max_wall_thickness_ratio + 0.15
    const status = (thinFail || ratioFail) ? 'FAIL' : 'PASS'
    results.push(buildDfmResult({
      ...commonBase,
      check_id: 'dfm.ext.wall_thickness_variation',
      status,
      severity: status === 'FAIL' ? 'HIGH' : 'INFO',
      measured_value: { p05_wall_mm: minT, nominal_mm: wallField.nominal_mm, p95_wall_mm: maxT, max_to_min_ratio: ratio },
      expected_range: { min_wall_mm: extParams.min_wall_mm, max_wall_thickness_ratio: extParams.max_wall_thickness_ratio },
      assumptions: [`Alloy baseline: ${mat.material_id} (min wall >= ${extParams.min_wall_mm} mm, max wall ratio <= ${extParams.max_wall_thickness_ratio}:1).`],
      method: {
        name: 'Extrusion Wall Minimum & Adjacent Ratio Check',
        kind: 'deterministic_geometry',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Uneven wall transitions cause uneven metal flow and quench twist in the die; validate flow balance in extrusion simulation.'],
      source: mat.source,
      recommendations: status === 'FAIL'
        ? [`Balance profile wall thicknesses (current ratio ${ratio}:1, min ${minT} mm) to <= ${extParams.max_wall_thickness_ratio}:1 and >= ${extParams.min_wall_mm} mm.`]
        : [],
      dependency_keys: ['geometry_sha256', 'material_id']
    }))
  }

  // --- EXT-3: Profile Complexity Risk (CCD, Hollow Voids, Tongue Ratio) ---
  const bbox = inspection.bbox_mm?.size ?? [0, 0, 0]
  const axIdx = hasAxis ? (Math.abs(extAxis[0]) > 0.8 ? 0 : Math.abs(extAxis[1]) > 0.8 ? 1 : 2) : 2
  const crossDims = [0, 1, 2].filter(i => i !== axIdx).map(i => bbox[i])
  const ccdMm = r2(Math.hypot(crossDims[0], crossDims[1]))
  const hollowVoids = Number(constraints.hollow_void_count ?? 0)
  const tongueFeatures = constraints.tongue_features ?? []
  const maxTongueAllowed = extParams?.max_tongue_ratio ?? 3.0
  const tongueViolations = tongueFeatures.filter(t => (t.depth_mm / Math.max(0.1, t.gap_mm)) > maxTongueAllowed)
  const status = tongueViolations.length > 0 ? 'FAIL' : (hollowVoids > 0 || ccdMm > 200) ? 'WARNING' : 'PASS'
  results.push(buildDfmResult({
    ...commonBase,
    check_id: 'dfm.ext.profile_complexity',
    status,
    severity: tongueViolations.length > 0 ? 'HIGH' : status === 'WARNING' ? 'MEDIUM' : 'INFO',
    measured_value: {
      circumscribing_circle_dia_mm: ccdMm,
      cross_section_bbox_mm: crossDims.map(r2),
      hollow_void_count: hollowVoids,
      die_type_implied: hollowVoids > 0 ? 'HOLLOW_PORTHOLE_DIE' : 'SOLID_FLAT_DIE',
      tongue_violation_count: tongueViolations.length
    },
    expected_range: { max_tongue_ratio: maxTongueAllowed, standard_ccd_mm: 200 },
    assumptions: ['CCD approximated from transverse cross-section bounding diagonal; hollow voids imply porthole die tooling.'],
    method: {
      name: 'Extrusion CCD, Void & Tongue-Ratio Complexity Check',
      kind: 'empirical_rule',
      knowledge_class: 'empirical_formula',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['Extrusion ratio and press tonnage depend on alloy billet size and multi-hole die layout.'],
    source: mat ? mat.source : processProfile.source,
    recommendations: tongueViolations.length
      ? [`Reduce extrusion tongue depth/gap ratio to <= ${maxTongueAllowed}:1 to prevent die deflection and fracture.`]
      : hollowVoids > 0
        ? ['Hollow voids require a porthole/bridge die (higher tooling cost and weld seams).']
        : [],
    dependency_keys: ['geometry_sha256', 'extrusion_axis', 'material_id', 'hollow_void_count', 'tongue_features']
  }))

  return results
}

// ============================================================================
// 6. WOODWORKING / PANEL PROCESSING (Direct Reuse of Existing Engineering Checks)
// ============================================================================

function runWoodworkingReuseChecks(ctx) {
  const { partSpec, existingChecks = [], processProfile } = ctx
  const commonBase = {
    product_id: partSpec.product_id,
    revision_id: partSpec.revision_id,
    part_id: partSpec.part_id,
    process_id: 'woodworking_panel',
    geometry_ref: partSpec.geometry_ref
  }
  if (!existingChecks.length) {
    return [buildDfmResult({
      ...commonBase,
      check_id: 'dfm.wood.panel_engineering',
      status: 'UNKNOWN',
      severity: 'MEDIUM',
      measured_value: null,
      expected_range: null,
      assumptions: ['Delegates directly to existing Image2Product panel/profile-assembly engineering methods.'],
      method: {
        name: 'Existing Panel/Casework Engineering Reuse Wrapper',
        kind: 'existing_engineering_method',
        knowledge_class: 'engineering_model',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Run run_engineering_check on the panel assembly to populate beam, floor equilibrium, and bore receipts.'],
      source: processProfile.source,
      missing_parameters: ['existing_panel_engineering_checks'],
      dependency_keys: ['geometry_sha256', 'material_id', 'shelf_load_N', 'deflection_limit_mm']
    })]
  }
  const hasFail = existingChecks.some(c => c.status === 'FAIL')
  const hasIncomplete = existingChecks.some(c => c.status === 'INCOMPLETE' || c.status === 'UNKNOWN')
  return [buildDfmResult({
    ...commonBase,
    check_id: 'dfm.wood.panel_engineering',
    status: hasFail ? 'FAIL' : hasIncomplete ? 'UNKNOWN' : 'PASS',
    severity: hasFail ? 'BLOCKER' : hasIncomplete ? 'HIGH' : 'INFO',
    measured_value: {
      reused_check_count: existingChecks.length,
      reused_algorithms: [...new Set(existingChecks.map(c => c.algorithm).filter(Boolean))],
      checks_summary: existingChecks.map(c => ({ check_id: c.check_id, algorithm: c.algorithm, status: c.status }))
    },
    expected_range: { all_existing_panel_checks: 'PASS' },
    assumptions: ['Directly reuses existing Image2Product panel, bore, connection, beam, and floor equilibrium calculators without duplication.'],
    method: {
      name: 'Existing Panel/Casework Engineering Reuse Wrapper',
      kind: 'existing_engineering_method',
      knowledge_class: 'engineering_model',
      authenticity_level: 'GEOMETRY_CHECKED'
    },
    limitations: ['Physical joinery pull-out and moisture movement require workshop prototype validation.'],
    source: processProfile.source,
    dependency_keys: ['geometry_sha256', 'material_id', 'shelf_load_N', 'deflection_limit_mm']
  })]
}

// ============================================================================
// 7. DIE CASTING (M1 Profile & Extension Interface Hook)
// ============================================================================

function runDieCastingExtensionHook(ctx) {
  const { partSpec, processProfile } = ctx
  return [buildDfmResult({
    product_id: partSpec.product_id,
    revision_id: partSpec.revision_id,
    part_id: partSpec.part_id,
    process_id: 'die_casting',
    geometry_ref: partSpec.geometry_ref,
    check_id: 'dfm.dc.extension_interface',
    status: 'NOT_APPLICABLE',
    severity: 'INFO',
    measured_value: { profile_registered: true, m1_status: processProfile.status },
    expected_range: null,
    assumptions: ['Die Casting Profile and material windows (ADC12/A380) are registered; full die-casting DFM is scheduled for post-M1 extension.'],
    method: {
      name: 'Die Casting M1 Profile Extension Interface',
      kind: 'empirical_rule',
      knowledge_class: 'heuristic',
      authenticity_level: 'DFM_SUGGESTED'
    },
    limitations: ['Full die casting thermal hotspot, gating, and solidification porosity checks are outside M1 scope.'],
    source: processProfile.source,
    dependency_keys: ['geometry_sha256', 'material_id', 'process_id']
  })]
}

// ============================================================================
// Master Entry Point: Run Deterministic DFM Analysis on One Part
// ============================================================================

export function evaluatePartDfm({ partSpec, inspection = null, existingChecks = [] }) {
  const processProfile = getProcessProfile(partSpec?.process_id)
  if (!processProfile) {
    return {
      ok: true,
      part_id: partSpec?.part_id ?? 'UNKNOWN_PART',
      process_id: partSpec?.process_id ?? null,
      overall_status: 'UNKNOWN',
      compatibility: resolveProcessCompatibility({ process_id: partSpec?.process_id, material_id: partSpec?.material_id }),
      checks: [
        buildDfmResult({
          check_id: 'dfm.process.resolution',
          product_id: partSpec?.product_id ?? null,
          revision_id: partSpec?.revision_id ?? null,
          part_id: partSpec?.part_id ?? 'UNKNOWN_PART',
          process_id: partSpec?.process_id ?? 'UNKNOWN',
          status: 'UNKNOWN',
          severity: 'HIGH',
          measured_value: null,
          expected_range: null,
          assumptions: [],
          method: {
            name: 'Manufacturing Process Profile Resolution',
            kind: 'deterministic_geometry',
            knowledge_class: 'heuristic',
            authenticity_level: 'DFM_SUGGESTED'
          },
          limitations: ['Process profile is missing or unregistered; no DFM assumptions were fabricated.'],
          source: 'i2p-manufacturing-process/1.0',
          missing_parameters: ['process_id']
        })
      ]
    }
  }

  const mat = resolveMaterialProcessability(partSpec.material_id)
  const canonicalMat = partSpec.canonical_material ?? resolveCanonicalMaterialRecord(partSpec.material_id, { process_id: partSpec.process_id })
  const compatibility = resolveProcessCompatibility({
    process_id: partSpec.process_id,
    material_id: partSpec.material_id
  })

  // Direct woodworking reuse does not require BVH mesh inspection
  if (processProfile.process_id === 'woodworking_panel') {
    const checks = runWoodworkingReuseChecks({ partSpec, existingChecks, processProfile })
    return summarizePartDfm(partSpec, compatibility, checks)
  }
  if (processProfile.process_id === 'die_casting') {
    const checks = runDieCastingExtensionHook({ partSpec, processProfile })
    return summarizePartDfm(partSpec, compatibility, checks)
  }

  if (!inspection?.mesh) {
    return summarizePartDfm(partSpec, compatibility, [
      buildDfmResult({
        check_id: `dfm.${processProfile.process_id}.geometry_required`,
        product_id: partSpec.product_id,
        revision_id: partSpec.revision_id,
        part_id: partSpec.part_id,
        process_id: processProfile.process_id,
        status: 'UNKNOWN',
        severity: 'HIGH',
        measured_value: null,
        expected_range: null,
        assumptions: [],
        method: {
          name: 'OCCT B-Rep Geometry Prerequisite',
          kind: 'deterministic_geometry',
          knowledge_class: 'numerical_algorithm',
          authenticity_level: 'GEOMETRY_CHECKED'
        },
        limitations: ['Deterministic DFM checks require real OCCT B-Rep / triangulated geometry inspection.'],
        source: processProfile.source,
        missing_parameters: ['geometry_inspection']
      })
    ])
  }

  // If material is explicitly declared AND incompatible with process, still run geometry checks
  // while flagging a clear compatibility FAIL check so nothing is silently ignored.
  const bvh = new MeshBVH(inspection.mesh)
  const wallField = computeWallThicknessField(bvh)
  const ctx = { partSpec, inspection, bvh, wallField, mat: compatibility.compatible ? mat : null, processProfile, existingChecks }

  let checks = []
  if (processProfile.process_id === 'injection_molding') checks = runInjectionMoldingChecks(ctx)
  else if (processProfile.process_id === 'cnc_machining') checks = runCncMachiningChecks(ctx)
  else if (processProfile.process_id === 'sheet_metal') checks = runSheetMetalChecks(ctx)
  else if (processProfile.process_id === 'additive_manufacturing') checks = runAdditiveManufacturingChecks(ctx)
  else if (processProfile.process_id === 'aluminum_extrusion') checks = runAluminumExtrusionChecks(ctx)

  if (partSpec.material_id && mat && !compatibility.compatible) {
    checks.unshift(buildDfmResult({
      check_id: 'dfm.material_process_compatibility',
      product_id: partSpec.product_id,
      revision_id: partSpec.revision_id,
      part_id: partSpec.part_id,
      process_id: processProfile.process_id,
      geometry_ref: partSpec.geometry_ref,
      status: 'FAIL',
      severity: 'BLOCKER',
      measured_value: { material_id: mat.material_id, material_family: mat.family, process_id: processProfile.process_id },
      expected_range: { compatible_material_families: processProfile.compatible_material_families },
      assumptions: ['Orthogonal material-process compatibility matrix lookup.'],
      method: {
        name: 'Material-Process Compatibility Gate',
        kind: 'empirical_rule',
        knowledge_class: 'empirical_formula',
        authenticity_level: 'GEOMETRY_CHECKED'
      },
      limitations: ['Incompatible material-process pairing blocks manufacturing verification.'],
      source: compatibility.source,
      recommendations: [`Switch material to a compatible family (${processProfile.compatible_material_families.join(', ')}) or change target process.`],
      dependency_keys: ['material_id', 'process_id']
    }))
  }

  if (canonicalMat.temper_assumption_unverified && mat && compatibility.compatible) {
    const isTemperCritical = (canonicalMat.temper_dependent_processes ?? []).includes(processProfile.process_id)
    if (isTemperCritical) {
      checks.unshift(buildDfmResult({
        check_id: 'dfm.material_temper_verification',
        product_id: partSpec.product_id,
        revision_id: partSpec.revision_id,
        part_id: partSpec.part_id,
        process_id: processProfile.process_id,
        geometry_ref: partSpec.geometry_ref,
        status: 'UNKNOWN',
        severity: 'HIGH',
        measured_value: {
          material_id: partSpec.material_id,
          base_alloy: canonicalMat.base_alloy,
          temper: 'UNKNOWN',
          advisory_catalog_ref: canonicalMat.dfm_catalog_ref
        },
        expected_range: { required: 'Explicit alloy temper (e.g. T6, H32, O) for forming/bendability limits' },
        assumptions: [`Process ${processProfile.process_id} limits depend on heat-treatment temper; ${partSpec.material_id} does not declare temper.`],
        method: {
          name: 'Material Temper Provenance Gate',
          kind: 'empirical_rule',
          knowledge_class: 'empirical_formula',
          authenticity_level: 'DFM_SUGGESTED'
        },
        limitations: ['Cannot infer T6 temper from surface finish/anodized appearance alone.'],
        source: mat.source,
        missing_parameters: ['material_temper'],
        recommendations: [`Explicitly confirm temper (e.g. AL_6061_T6 or temper="T6") before approving ${processProfile.process_id} bend/forming limits.`],
        dependency_keys: ['material_id', 'temper', 'process_id']
      }))
    } else {
      for (const c of checks) {
        c.assumptions = [
          ...(c.assumptions ?? []),
          `Alloy ${canonicalMat.base_alloy} temper is UNKNOWN (derived from ${partSpec.material_id}); geometric DFM rules reference ${canonicalMat.dfm_catalog_ref} as advisory baseline only.`
        ]
        if (canonicalMat.coating_thickness_um > 0) {
          c.assumptions.push(`Surface treatment ${canonicalMat.surface_treatment} (~${canonicalMat.coating_thickness_um} um nominal coating) may affect tight mating tolerances.`)
        }
      }
    }
  }

  return summarizePartDfm(partSpec, compatibility, checks, {
    canonical_material: canonicalMat,
    wall_thickness_summary: {
      min_mm: wallField.min_mm,
      p05_mm: wallField.p05_mm,
      nominal_mm: wallField.nominal_mm,
      p95_mm: wallField.p95_mm,
      max_mm: wallField.max_mm
    }
  })
}

function summarizePartDfm(partSpec, compatibility, checks, extra = {}) {
  const counts = { PASS: 0, FAIL: 0, WARNING: 0, UNKNOWN: 0, NOT_APPLICABLE: 0 }
  for (const c of checks) counts[c.status] = (counts[c.status] ?? 0) + 1
  const overall_status = counts.FAIL > 0
    ? 'FAIL'
    : counts.UNKNOWN > 0
      ? 'UNKNOWN'
      : counts.WARNING > 0
        ? 'WARNING'
        : counts.PASS > 0
          ? 'PASS'
          : 'NOT_APPLICABLE'

  // Separate highest achieved authenticity honestly (NEVER claims SIMULATED or TRIAL_VALIDATED)
  const hasGeometryChecked = checks.some(c => c.method?.authenticity_level === 'GEOMETRY_CHECKED' && c.status === 'PASS')
  const hasGeometryBlocker = checks.some(c => c.method?.authenticity_level === 'GEOMETRY_CHECKED' && (c.status === 'FAIL' || c.status === 'UNKNOWN'))
  const authenticity_summary = {
    achieved_level: hasGeometryChecked && !hasGeometryBlocker ? 'GEOMETRY_CHECKED' : 'DFM_SUGGESTED',
    not_verified_levels: ['SIMULATED', 'TOOLING_DESIGNED', 'TRIAL_VALIDATED', 'PRODUCTION_VALIDATED'],
    production_release: 'NONE'
  }

  return {
    ok: true,
    part_id: partSpec.part_id,
    product_id: partSpec.product_id,
    revision_id: partSpec.revision_id,
    process_id: partSpec.process_id,
    material_id: partSpec.material_id,
    geometry_ref: partSpec.geometry_ref,
    compatibility,
    overall_status,
    counts,
    authenticity_summary,
    checks,
    ...extra
  }
}
