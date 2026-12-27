// Deterministic Local Feature Editing, Compact Context Derivation, Pinned-Parameter Guard,
// Feasibility/Conflict Diagnostics, and Selective Undo Engine (P0-01, P0-04, P0-05).
// Single authoritative write path shared by Workspace UI and MCP Product Agent.
import { createHash, randomUUID } from 'node:crypto'
import { compileProductGraph, resolveAnyMaterial } from './construction-graph.mjs'
import { resolveCanonicalMaterialRecord } from './manufacturing-profiles.mjs'

const r3 = v => +Number(v).toFixed(3)

function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonicalStringify).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}'
}

export function computeDraftDigest(candidate) {
  return createHash('sha256')
    .update(canonicalStringify({
      construction_family: candidate?.construction_family ?? null,
      parameters: candidate?.parameters ?? {},
      material_assignments: candidate?.material_assignments ?? null,
      part_manufacturing_overrides: candidate?.part_manufacturing_overrides ?? {},
      pinned_parameters: candidate?.pinned_parameters ?? {}
    }))
    .digest('hex')
    .slice(0, 16)
}

function hexToRgb255(hex) {
  const s = String(hex || '').replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]
}

export function colorRgbDelta(hexA, hexB) {
  const a = hexToRgb255(hexA)
  const b = hexToRgb255(hexB)
  if (!a || !b) return 999
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function resolveAxesForPart(part) {
  if (Array.isArray(part?.axes) && part.axes.length === 3) return part.axes
  const o = String(part?.orientation || 'Z').toUpperCase()
  if (o === 'Y_NEG') return [[1, 0, 0], [0, 0, 1], [0, -1, 0]]
  if (o === 'Y_POS') return [[-1, 0, 0], [0, 0, 1], [0, 1, 0]]
  if (o === 'X_POS') return [[0, 1, 0], [0, 0, 1], [1, 0, 0]]
  if (o === 'X_NEG') return [[0, -1, 0], [0, 0, 1], [-1, 0, 0]]
  return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
}

/**
 * Derive stable, deterministic feature descriptors (holes, hole arrays, fillets) from a compiled
 * part & its raw spec so screen picks, UI controls, and Agent patches share exact IDs and frames.
 */
export function extractPartFeatures(partSpec, compiledPart = null) {
  const src = compiledPart ?? partSpec ?? {}
  const partId = src.id ?? partSpec?.id
  const origin = (src.origin_mm ?? partSpec?.origin_mm ?? [0, 0, 0]).map(Number)
  const size = (src.size_mm ?? partSpec?.size_mm ?? [20, 20, 20]).map(Number)
  const axes = resolveAxesForPart(src)
  const holes = src.holes ?? partSpec?.holes ?? []

  const localToWorld = (lx, ly, lz) => [
    r3(origin[0] + axes[0][0] * lx + axes[1][0] * ly + axes[2][0] * lz),
    r3(origin[1] + axes[0][1] * lx + axes[1][1] * ly + axes[2][1] * lz),
    r3(origin[2] + axes[0][2] * lx + axes[1][2] * ly + axes[2][2] * lz)
  ]

  const features = []
  holes.forEach((h, idx) => {
    const fid = h.id ? String(h.id) : `H${idx + 1}`
    const x = Number(h.x)
    const y = Number(h.y)
    const d = Number(h.diameter ?? h.d ?? h.diameter_mm ?? 6)
    const r = d / 2
    const depth = Number(h.depth ?? size[2])
    const face = String(h.face || 'A').toUpperCase()
    const zEntry = face === 'A' ? size[2] : 0
    const zMid = face === 'A' ? size[2] - depth / 2 : depth / 2

    const edgeMargins = {
      left_mm: r3(x - r),
      right_mm: r3(size[0] - (x + r)),
      bottom_mm: r3(y - r),
      top_mm: r3(size[1] - (y + r))
    }
    const minEdge = Math.min(edgeMargins.left_mm, edgeMargins.right_mm, edgeMargins.bottom_mm, edgeMargins.top_mm)

    features.push({
      feature_id: fid,
      global_id: `${partId}::${fid}`,
      part_id: partId,
      kind: 'hole',
      hole_index: idx,
      face,
      local_xy_mm: [r3(x), r3(y)],
      diameter_mm: r3(d),
      depth_mm: r3(depth),
      through: Boolean(h.through ?? depth >= size[2] - 0.01),
      world_center_mm: localToWorld(x, y, zMid),
      world_entry_mm: localToWorld(x, y, zEntry),
      world_exit_mm: localToWorld(x, y, face === 'B' ? 0 : size[2]),
      face_frame: {
        origin_mm: origin,
        u_x: axes[0],
        u_y: axes[1],
        u_n: axes[2]
      },
      edge_margins_mm: edgeMargins,
      min_edge_margin_mm: r3(minEdge),
      editable_params: ['x', 'y', 'd', 'depth']
    })
  })

  // Compute sibling hole web clearances
  for (let i = 0; i < features.length; i++) {
    const fi = features[i]
    const siblings = []
    for (let j = 0; j < features.length; j++) {
      if (i === j) continue
      const fj = features[j]
      const c2c = Math.hypot(fi.local_xy_mm[0] - fj.local_xy_mm[0], fi.local_xy_mm[1] - fj.local_xy_mm[1])
      const web = c2c - (fi.diameter_mm + fj.diameter_mm) / 2
      siblings.push({
        feature_id: fj.feature_id,
        center_distance_mm: r3(c2c),
        web_clearance_mm: r3(web)
      })
    }
    fi.sibling_clearances = siblings
    fi.min_sibling_web_mm = siblings.length ? r3(Math.min(...siblings.map(s => s.web_clearance_mm))) : null
  }

  return features
}

export function extractAllFeaturesByPart(candidate, compiledGraph = null) {
  const compiled = compiledGraph ?? (candidate ? compileProductGraph(candidate.construction_family, candidate.parameters) : null)
  if (!compiled) return {}
  const out = {}
  const rawParts = new Map()
  if (candidate?.construction_family === 'custom_product') {
    const patches = candidate.parameters?.part_patches ?? {}
    for (const sp of candidate.parameters?.parts_spec ?? []) {
      const p = patches[sp.id]
      if (p?._remove) continue
      rawParts.set(sp.id, p ? { ...sp, ...p } : sp)
    }
  }
  for (const part of compiled.parts_manifest ?? []) {
    const raw = rawParts.get(part.id) ?? part
    const feats = extractPartFeatures(raw, part)
    const axes = resolveAxesForPart(part)
    out[part.id] = {
      part_id: part.id,
      role: part.role ?? 'PART',
      origin_mm: part.origin_mm,
      size_mm: part.size_mm,
      axes,
      face_frame: { origin_mm: part.origin_mm, u_x: axes[0], u_y: axes[1], u_n: axes[2] },
      features: feats
    }
  }
  return out
}

/**
 * Build a compact, low-token neighborhood summary for P0-01:
 * sends ONLY focus part, adjacent/connected neighbors, active MUST constraints,
 * pinned parameters, recent edit log, and allowed declarative local operations.
 */
export function buildCompactLocalSummary(fullState, fullCandidate, { focus_part_id = null, focus_feature_id = null } = {}) {
  const compiled = fullCandidate ? compileProductGraph(fullCandidate.construction_family, fullCandidate.parameters) : null
  const featuresByPart = extractAllFeaturesByPart(fullCandidate, compiled)
  const allParts = compiled?.parts_manifest ?? []

  let neighborIds = new Set()
  if (focus_part_id) {
    neighborIds.add(focus_part_id)
    for (const iface of compiled?.interfaces ?? []) {
      const pts = iface.parts ?? []
      if (pts.includes(focus_part_id)) {
        for (const p of pts) neighborIds.add(p)
      }
    }
  } else {
    for (const p of allParts.slice(0, 6)) neighborIds.add(p.id)
  }

  const partsCompact = allParts
    .filter(p => neighborIds.has(p.id))
    .map(p => ({
      part_id: p.id,
      role: p.role,
      material_id: p.material,
      color_hex: fullState.cmf_by_part?.[p.id]?.color_hex ?? null,
      origin_mm: p.origin_mm,
      size_mm: p.size_mm,
      face_frame: featuresByPart[p.id]?.face_frame ?? null,
      features: (featuresByPart[p.id]?.features ?? []).map(f => ({
        feature_id: f.feature_id,
        kind: f.kind,
        local_xy_mm: f.local_xy_mm,
        world_center_mm: f.world_center_mm,
        diameter_mm: f.diameter_mm,
        min_edge_margin_mm: f.min_edge_margin_mm,
        min_sibling_web_mm: f.min_sibling_web_mm
      }))
    }))

  const editLog = Array.isArray(fullCandidate?.edit_log) ? fullCandidate.edit_log : []
  return {
    schema: 'i2p-compact-local-context/1.0',
    project_id: fullState.product_id,
    candidate_id: fullCandidate?.candidate_id ?? null,
    expected_revision: fullState.current_revision?.revision ?? 0,
    expected_revision_sha256: fullState.current_revision?.revision_sha256 ?? null,
    draft_seq: Number(fullCandidate?.draft_seq ?? 0),
    draft_digest: fullCandidate?.draft_digest ?? computeDraftDigest(fullCandidate),
    product_type: fullState.product_type,
    envelope_mm: compiled?.envelope_mm ?? fullCandidate?.geometry_check?.bounds_mm ?? null,
    body_envelope_mm: compiled?.body_envelope_mm ?? null,
    must_constraints: fullState.confirmed_requirements ?? [],
    pinned_parameters: fullCandidate?.pinned_parameters ?? {},
    notes: (fullCandidate?.notes ?? []).slice(-5),
    focus: {
      part_id: focus_part_id,
      feature_id: focus_feature_id
    },
    part_count_total: allParts.length,
    focused_parts: partsCompact,
    recent_edits: editLog.slice(-5).map(e => ({
      op_id: e.op_id,
      seq: e.seq,
      op: e.op,
      target: e.target,
      summary: e.summary,
      undone: Boolean(e.undone)
    })),
    allowed_ops: ['move_feature', 'set_appearance', 'pin_parameter', 'unpin_parameter', 'add_note', 'selective_undo']
  }
}

/**
 * Evaluate feasibility of moving a hole feature by delta_mm along face_local or world coordinates.
 * Never mutates the candidate; if infeasible, computes exact feasible alternatives!
 */
export function evaluateHoleMoveFeasibility(partSpec, compiledPart, featureId, {
  frame = 'face_local',
  delta_mm = [0, 0],
  min_edge_margin_mm = 2.0,
  min_web_mm = 2.0
} = {}) {
  const feats = extractPartFeatures(partSpec, compiledPart)
  const target = feats.find(f => f.feature_id === featureId || f.global_id === featureId)
  if (!target) {
    return {
      ok: false,
      error: 'FEATURE_NOT_FOUND',
      part_id: partSpec.id,
      feature_id: featureId,
      available_features: feats.map(f => f.feature_id)
    }
  }
  const axes = target.face_frame
  const size = (compiledPart?.size_mm ?? partSpec.size_mm).map(Number)
  let dx = Number(delta_mm[0] ?? 0)
  let dy = Number(delta_mm[1] ?? 0)
  if (frame === 'world') {
    const wd = [Number(delta_mm[0] ?? 0), Number(delta_mm[1] ?? 0), Number(delta_mm[2] ?? 0)]
    dx = wd[0] * axes.u_x[0] + wd[1] * axes.u_x[1] + wd[2] * axes.u_x[2]
    dy = wd[0] * axes.u_y[0] + wd[1] * axes.u_y[1] + wd[2] * axes.u_y[2]
  }
  const curX = target.local_xy_mm[0]
  const curY = target.local_xy_mm[1]
  const newX = r3(curX + dx)
  const newY = r3(curY + dy)
  const r = target.diameter_mm / 2

  const edgeMargins = {
    left_mm: r3(newX - r),
    right_mm: r3(size[0] - (newX + r)),
    bottom_mm: r3(newY - r),
    top_mm: r3(size[1] - (newY + r))
  }
  const minEdge = Math.min(edgeMargins.left_mm, edgeMargins.right_mm, edgeMargins.bottom_mm, edgeMargins.top_mm)

  const conflicts = []
  if (minEdge < min_edge_margin_mm) {
    conflicts.push({
      kind: 'EDGE_MARGIN_VIOLATION',
      min_edge_margin_mm: r3(minEdge),
      required_mm: min_edge_margin_mm,
      edge_margins_mm: edgeMargins
    })
  }

  const siblingResults = []
  for (const other of feats) {
    if (other.feature_id === target.feature_id) continue
    const c2c = Math.hypot(newX - other.local_xy_mm[0], newY - other.local_xy_mm[1])
    const web = c2c - (target.diameter_mm + other.diameter_mm) / 2
    siblingResults.push({
      feature_id: other.feature_id,
      center_distance_mm: r3(c2c),
      web_clearance_mm: r3(web)
    })
    if (web < min_web_mm) {
      conflicts.push({
        kind: 'SIBLING_HOLE_COLLISION_OR_THIN_WEB',
        sibling_feature_id: other.feature_id,
        web_clearance_mm: r3(web),
        required_mm: min_web_mm
      })
    }
  }

  const worldDelta = [
    r3(axes.u_x[0] * dx + axes.u_y[0] * dy),
    r3(axes.u_x[1] * dx + axes.u_y[1] * dy),
    r3(axes.u_x[2] * dx + axes.u_y[2] * dy)
  ]

  // If infeasible, compute exact maximum feasible movement along the requested direction!
  const alternatives = []
  if (conflicts.length > 0) {
    const dirLen = Math.hypot(dx, dy)
    if (dirLen > 1e-6) {
      const ux = dx / dirLen
      const uy = dy / dirLen
      let maxSafeDist = 0
      for (let step = 0.5; step <= dirLen; step += 0.5) {
        const tx = curX + ux * step
        const ty = curY + uy * step
        const te = Math.min(tx - r, size[0] - (tx + r), ty - r, size[1] - (ty + r))
        if (te < min_edge_margin_mm) break
        let okSib = true
        for (const other of feats) {
          if (other.feature_id === target.feature_id) continue
          const web = Math.hypot(tx - other.local_xy_mm[0], ty - other.local_xy_mm[1]) - (target.diameter_mm + other.diameter_mm) / 2
          if (web < min_web_mm) { okSib = false; break }
        }
        if (!okSib) break
        maxSafeDist = step
      }
      if (maxSafeDist >= 0.5) {
        alternatives.push({
          alternative_id: 'ALT_CLAMP_SAFE_SHIFT',
          description: `Move ${target.feature_id} by ${r3(maxSafeDist)} mm along the same direction (preserves >= ${min_web_mm} mm web and >= ${min_edge_margin_mm} mm edge margin).`,
          op: {
            op: 'move_feature',
            target: { part_id: partSpec.id, feature_id: target.feature_id },
            frame: 'face_local',
            delta_mm: [r3(ux * maxSafeDist), r3(uy * maxSafeDist)]
          },
          max_safe_shift_mm: r3(maxSafeDist)
        })
      }
      // Also check opposite direction if requested shift was blocked
      const oppSafe = Math.min(5, dirLen)
      const ox = curX - ux * oppSafe
      const oy = curY - uy * oppSafe
      const oe = Math.min(ox - r, size[0] - (ox + r), oy - r, size[1] - (oy + r))
      const oppOk = oe >= min_edge_margin_mm && feats.every(other =>
        other.feature_id === target.feature_id ||
        Math.hypot(ox - other.local_xy_mm[0], oy - other.local_xy_mm[1]) - (target.diameter_mm + other.diameter_mm) / 2 >= min_web_mm
      )
      if (oppOk) {
        alternatives.push({
          alternative_id: 'ALT_OPPOSITE_DIRECTION',
          description: `Move ${target.feature_id} by ${r3(oppSafe)} mm in the opposite direction where clearance is available.`,
          op: {
            op: 'move_feature',
            target: { part_id: partSpec.id, feature_id: target.feature_id },
            frame: 'face_local',
            delta_mm: [r3(-ux * oppSafe), r3(-uy * oppSafe)]
          }
        })
      }
    }
  }

  return {
    ok: conflicts.length === 0,
    error: conflicts.length ? 'FEATURE_COLLISION_OR_MARGIN_VIOLATION' : null,
    part_id: partSpec.id,
    feature_id: target.feature_id,
    hole_index: target.hole_index,
    before_local_xy_mm: target.local_xy_mm,
    after_local_xy_mm: [newX, newY],
    face_local_delta_mm: [r3(dx), r3(dy)],
    world_delta_mm: worldDelta,
    before_world_center_mm: target.world_center_mm,
    after_world_center_mm: [
      r3(target.world_center_mm[0] + worldDelta[0]),
      r3(target.world_center_mm[1] + worldDelta[1]),
      r3(target.world_center_mm[2] + worldDelta[2])
    ],
    edge_margins_mm: edgeMargins,
    min_edge_margin_mm: r3(minEdge),
    sibling_clearances: siblingResults,
    conflicts,
    feasible_alternatives: alternatives
  }
}

/**
 * Find the mutable merged part spec for a custom_product part_id without altering parts_spec order.
 */
function getMergedCustomPartSpec(candidate, partId) {
  const raw = (candidate.parameters?.parts_spec ?? []).find(p => p.id === partId)
  const patch = candidate.parameters?.part_patches?.[partId]
  if (!raw && !patch) return null
  if (patch?._remove) return null
  return { ...(raw ?? {}), ...(patch ?? {}) }
}

/**
 * Execute a declarative local operation on a candidate draft (mutating a cloned copy first
 * so failures NEVER corrupt the stored candidate!).
 */
export function applyLocalEditOnCandidate(candidateIn, operation, {
  expected_draft_seq = null,
  expected_draft_digest = null,
  actor = 'user',
  allow_override_pinned = false
} = {}) {
  const curSeq = Number(candidateIn.draft_seq ?? 0)
  const curDigest = candidateIn.draft_digest ?? computeDraftDigest(candidateIn)

  if (expected_draft_seq !== null && expected_draft_seq !== undefined && Number(expected_draft_seq) !== curSeq) {
    return {
      ok: false,
      error: 'STALE_DRAFT_CONFLICT',
      reason: `Expected draft_seq=${expected_draft_seq} but current draft_seq=${curSeq}. Late/stale response rejected to protect newer edits.`,
      current_draft_seq: curSeq,
      current_draft_digest: curDigest
    }
  }
  if (expected_draft_digest && expected_draft_digest !== curDigest) {
    return {
      ok: false,
      error: 'STALE_DRAFT_CONFLICT',
      reason: `Expected draft_digest=${expected_draft_digest} but current draft_digest=${curDigest}.`,
      current_draft_seq: curSeq,
      current_draft_digest: curDigest
    }
  }

  const cand = structuredClone(candidateIn)
  cand.pinned_parameters = cand.pinned_parameters ?? {}
  cand.notes = cand.notes ?? []
  cand.edit_log = cand.edit_log ?? []
  cand.part_manufacturing_overrides = cand.part_manufacturing_overrides ?? {}

  const op = operation?.op
  const opId = operation?.op_id ?? `op-${curSeq + 1}-${randomUUID().slice(0, 6)}`
  const compiledBefore = compileProductGraph(cand.construction_family, cand.parameters)

  const checkPinnedGuards = graph => validatePins(cand, graph)

  if (op === 'pin_parameter' || op === 'unpin_parameter') {
    const key = operation.key
    if (!['overall_width_mm','overall_depth_mm','overall_height_mm'].includes(key)) return { ok: false, error: 'PIN_KEY_REQUIRED' }
    if (cand.pinned_parameters[key]?.source==='intent') return {ok:false,error:'USER_CONSTRAINT_LOCKED'}
    if (op === 'pin_parameter') {
      if (![operation.min,operation.max,operation.value].some(Number.isFinite)) return {ok:false,error:'PIN_LIMIT_REQUIRED'}
      cand.pinned_parameters[key] = {
        locked: true,
        ...(operation.value !== undefined ? { value: operation.value } : {}),
        ...(operation.max !== undefined ? { max: Number(operation.max) } : {}),
        ...(operation.min !== undefined ? { min: Number(operation.min) } : {}),
        actor,
        pinned_at: new Date().toISOString()
      }
    } else {
      if (cand.pinned_parameters[key]) cand.pinned_parameters[key].locked = false
    }
    const invalid = validatePins(cand,compiledBefore)
    if (invalid) return invalid
    cand.draft_seq = curSeq + 1
    cand.draft_digest = computeDraftDigest(cand)
    return {
      ok: true,
      op,
      op_id: opId,
      candidate: cand,
      rebuild_required: false,
      affected_parts: [],
      diff: { pinned_parameters: cand.pinned_parameters },
      draft_seq: cand.draft_seq,
      draft_digest: cand.draft_digest
    }
  }

  if (op === 'add_note') {
    cand.notes.push({ text: String(operation.text ?? ''), actor, at: new Date().toISOString() })
    cand.draft_seq = curSeq + 1
    cand.draft_digest = computeDraftDigest(cand)
    return {
      ok: true,
      op,
      op_id: opId,
      candidate: cand,
      rebuild_required: false,
      affected_parts: [],
      diff: { note_added: operation.text },
      draft_seq: cand.draft_seq,
      draft_digest: cand.draft_digest
    }
  }

  if (op === 'move_feature') {
    const partId = operation.target?.part_id
    const featureId = operation.target?.feature_id
    if (!partId || !featureId) {
      return { ok: false, error: 'TARGET_PART_AND_FEATURE_REQUIRED', available_parts: (compiledBefore.parts_manifest ?? []).map(p => p.id) }
    }
    if (cand.construction_family !== 'custom_product') {
      return { ok: false, error: 'LOCAL_FEATURE_MOVE_REQUIRES_DECLARATIVE_PART_SPEC', construction_family: cand.construction_family }
    }
    if (!Array.isArray(operation.delta_mm) || ![2,3].includes(operation.delta_mm.length) ||
        !operation.delta_mm.every(Number.isFinite) || !['face_local','world'].includes(operation.frame??'face_local') ||
        ![operation.min_edge_margin_mm??2,operation.min_web_mm??2].every(v=>Number.isFinite(v)&&v>=0))
      return {ok:false,error:'INVALID_MOVE'}
    const partSpec = getMergedCustomPartSpec(cand, partId)
    const compiledPart = (compiledBefore.parts_manifest ?? []).find(p => p.id === partId)
    if (!partSpec || !compiledPart) {
      return {
        ok: false,
        error: 'PART_NOT_FOUND',
        part_id: partId,
        available_parts: (compiledBefore.parts_manifest ?? []).map(p => p.id)
      }
    }
    const feas = evaluateHoleMoveFeasibility(partSpec, compiledPart, featureId, {
      frame: operation.frame ?? 'face_local',
      delta_mm: operation.delta_mm ?? [0, 0],
      min_edge_margin_mm: operation.min_edge_margin_mm ?? 2.0,
      min_web_mm: operation.min_web_mm ?? 2.0
    })
    if (!feas.ok) {
      return {
        ...feas,
        model_preserved: true,
        current_draft_seq: curSeq,
        current_draft_digest: curDigest
      }
    }
    // Expand arrays for individual editing. Persist unscaled coordinates.
    const [sx,sy,sz] = compiledPart.size_mm.map((v,i)=>v/partSpec.size_mm[i])
    const beforeHoles = compiledPart.holes.map(h=>({...h,x:h.x/sx,y:h.y/sy,
      diameter:h.diameter/Math.min(1,sx,sy),depth:h.depth/sz}))
    const afterHoles = structuredClone(beforeHoles)
    afterHoles[feas.hole_index] = {
      ...afterHoles[feas.hole_index],
      x: feas.after_local_xy_mm[0]/sx,
      y: feas.after_local_xy_mm[1]/sy
    }
    cand.parameters.part_patches = cand.parameters.part_patches ?? {}
    cand.parameters.part_patches[partId] = {
      ...(cand.parameters.part_patches[partId] ?? {}),
      hole_arrays: [], holes: afterHoles
    }
    const compiledAfter = compileProductGraph(cand.construction_family, cand.parameters)
    const guard = checkPinnedGuards(compiledAfter)
    if (guard) return { ...guard, model_preserved: true }

    cand.compiled_summary = compiledAfter.summary
    cand.checks_stale = true
    cand.draft_seq = curSeq + 1
    cand.draft_digest = computeDraftDigest(cand)
    const logEntry = {
      op_id: opId,
      seq: cand.draft_seq,
      op: 'move_feature',
      target: { part_id: partId, feature_id: feas.feature_id, hole_index: feas.hole_index },
      actor,
      before_slice: { part_id: partId, hole_index: feas.hole_index, x: beforeHoles[feas.hole_index].x, y: beforeHoles[feas.hole_index].y, feature_id: featureId },
      after_slice: { part_id: partId, hole_index: feas.hole_index, x: afterHoles[feas.hole_index].x, y: afterHoles[feas.hole_index].y },
      summary: `Moved ${partId}::${feas.feature_id} by face_local [${feas.face_local_delta_mm.join(', ')}] mm (world [${feas.world_delta_mm.join(', ')}] mm)`,
      applied_at: new Date().toISOString(),
      undone: false
    }
    cand.edit_log.push(logEntry)

    return {
      ok: true,
      op: 'move_feature',
      op_id: opId,
      candidate: cand,
      rebuild_required: true,
      affected_parts: [partId],
      reused_parts: (compiledAfter.parts_manifest ?? []).map(p => p.id).filter(id => id !== partId),
      measurement: feas,
      diff: {
        part_id: partId,
        feature_id: feas.feature_id,
        before_local_xy_mm: feas.before_local_xy_mm,
        after_local_xy_mm: feas.after_local_xy_mm,
        world_delta_mm: feas.world_delta_mm,
        overall_bounds_mm: compiledAfter.envelope_mm,
        overall_height_preserved: compiledAfter.envelope_mm[2] === compiledBefore.envelope_mm[2]
      },
      draft_seq: cand.draft_seq,
      draft_digest: cand.draft_digest
    }
  }

  if (op === 'set_appearance') {
    const targetPartId = operation.target?.part_id ?? null
    if (targetPartId && !Object.hasOwn(compiledBefore.cmf_by_part,targetPartId)) return {ok:false,error:'PART_NOT_FOUND'}
    if (!targetPartId && cand.construction_family==='custom_product') return {ok:false,error:'TARGET_PART_REQUIRED'}
    const matId = operation.material_id ?? compiledBefore.cmf_by_part?.[targetPartId]?.material_id ?? cand.parameters?.material_id ?? 'UNSPECIFIED'
    const mat = resolveAnyMaterial(matId)
    const nextColor = operation.color_hex ?? operation.cmf_color_hex ?? mat.color_hex
    const nextFinish = operation.finish ?? mat.finish
    const housingCmfEntry = cand.material_assignments
    const prevColor = targetPartId
      ? (compiledBefore.cmf_by_part?.[targetPartId]?.color_hex ?? null)
      : (cand.parameters?.housing_cmf_override?.color_hex ?? housingCmfEntry?.color_hex ?? cand.material_assignments?.color_hex ?? null)

    const deltaRgb = colorRgbDelta(prevColor, nextColor)
    if (operation.require_distinct && deltaRgb < 15) {
      return {
        ok: false,
        error: 'NO_OP_APPEARANCE_CHANGE',
        reason: `Requested color ${nextColor} is visually indistinguishable from current ${prevColor} (deltaRGB=${r3(deltaRgb)} < 15). Choose a visibly distinct supported finish.`,
        current_color_hex: prevColor,
        requested_color_hex: nextColor
      }
    }

    const beforeSlice = {
      target_part_id: targetPartId,
      previous_override: structuredClone(cand.part_manufacturing_overrides[targetPartId]),
      patch_material: cand.parameters.part_patches?.[targetPartId]?.material_id,
      material_id: targetPartId ? (cand.part_manufacturing_overrides?.[targetPartId]?.material_id ?? null) : (cand.parameters?.material_id ?? null),
      housing_cmf_override: structuredClone(cand.parameters?.housing_cmf_override ?? null),
      material_assignments: structuredClone(cand.material_assignments ?? null),
      part_patch_cmf: targetPartId ? structuredClone(cand.parameters?.part_patches?.[targetPartId]?.cmf ?? null) : null
    }

    const prevMatId = targetPartId
      ? (cand.part_manufacturing_overrides?.[targetPartId]?.material_id ?? compiledBefore.cmf_by_part?.[targetPartId]?.material_id ?? null)
      : (housingCmfEntry?.material_id ?? cand.parameters?.material_id ?? null)
    const prevMat = prevMatId ? (() => { try { return resolveAnyMaterial(prevMatId) } catch { return null } })() : null
    const prevCanon = resolveCanonicalMaterialRecord(prevMat?.id ?? prevMatId)
    const nextCanon = resolveCanonicalMaterialRecord(mat.id)
    const samePhysical = prevCanon.base_alloy === nextCanon.base_alloy &&
      prevCanon.temper === nextCanon.temper &&
      prevCanon.coating_thickness_um === nextCanon.coating_thickness_um

    if (targetPartId && cand.construction_family === 'custom_product') {
      cand.parameters.part_patches = cand.parameters.part_patches ?? {}
      const pp = cand.parameters.part_patches[targetPartId] ?? {}
      cand.parameters.part_patches[targetPartId] = {
        ...pp,
        material_id: mat.id,
        cmf: { ...(pp.cmf ?? {}), color_hex: nextColor, finish: nextFinish, roughness: mat.roughness, metalness: mat.metalness }
      }
      cand.part_manufacturing_overrides[targetPartId] = {
        ...(cand.part_manufacturing_overrides[targetPartId] ?? {}),
        material_id: mat.id,
        color_hex: nextColor,
        finish: nextFinish
      }
    } else {
      cand.parameters.material_id = mat.id
      if (cand.construction_family === 'custom_product') {
        cand.parameters.override_housing_material = true
        cand.parameters.housing_cmf_override = {
          ...(cand.parameters.housing_cmf_override ?? {}),
          color_hex: nextColor,
          finish: nextFinish,
          roughness: mat.roughness,
          metalness: mat.metalness
        }
      }
      cand.material_assignments = {
        ...(cand.material_assignments ?? {}),
        default_material_id: mat.id,
        name: mat.name,
        base_alloy: nextCanon.base_alloy,
        temper: nextCanon.temper,
        surface_treatment: nextCanon.surface_treatment,
        coating_thickness_um: nextCanon.coating_thickness_um,
        finish: nextFinish,
        color_hex: nextColor,
        roughness: mat.roughness,
        metalness: mat.metalness,
        source: mat.source
      }
    }

    const compiledAfter = compileProductGraph(cand.construction_family, cand.parameters)
    cand.compiled_summary = compiledAfter.summary
    if (!samePhysical) cand.checks_stale = true
    cand.draft_seq = curSeq + 1
    cand.draft_digest = computeDraftDigest(cand)

    const logEntry = {
      op_id: opId,
      seq: cand.draft_seq,
      op: 'set_appearance',
      target: { part_id: targetPartId ?? 'HOUSING_ALL' },
      actor,
      before_slice: beforeSlice,
      after_slice: { material_id: mat.id, color_hex: nextColor, finish: nextFinish },
      summary: `Changed ${targetPartId ?? 'housing'} appearance ${prevColor ?? 'default'} -> ${nextColor} (${mat.id}, deltaRGB=${r3(deltaRgb)})`,
      applied_at: new Date().toISOString(),
      undone: false
    }
    cand.edit_log.push(logEntry)

    return {
      ok: true,
      op: 'set_appearance',
      op_id: opId,
      candidate: cand,
      appearance_only: samePhysical,
      rebuild_required: false,
      affected_parts: [],
      reused_parts: (compiledAfter.parts_manifest ?? []).map(p => p.id),
      diff: {
        target: targetPartId ?? 'HOUSING_ALL',
        material_id: mat.id,
        before_color_hex: prevColor,
        after_color_hex: nextColor,
        color_delta_rgb: r3(deltaRgb),
        temper: nextCanon.temper,
        physical_checks_invalidated: !samePhysical
      },
      draft_seq: cand.draft_seq,
      draft_digest: cand.draft_digest
    }
  }

  if (op === 'selective_undo') {
    const wantedOpId = operation.target_op_id ?? null
    const wantedOpType = operation.target_op_type ?? null
    // Find latest matching non-undone op
    let targetEntry = null
    for (let i = cand.edit_log.length - 1; i >= 0; i--) {
      const e = cand.edit_log[i]
      if (e.undone) continue
      if (wantedOpId && e.op_id !== wantedOpId) continue
      if (wantedOpType && e.op !== wantedOpType) continue
      targetEntry = e
      break
    }
    if (!targetEntry) {
      return {
        ok: false,
        error: 'NO_MATCHING_OPERATION_TO_UNDO',
        wanted_op_id: wantedOpId,
        wanted_op_type: wantedOpType,
        available_ops: cand.edit_log.filter(e => !e.undone).map(e => ({ op_id: e.op_id, op: e.op, summary: e.summary }))
      }
    }

    const affectedParts = []
    let rebuildRequired = false

    if (targetEntry.op === 'move_feature') {
      const { part_id, hole_index, x, y } = targetEntry.before_slice
      const partSpec = getMergedCustomPartSpec(cand, part_id)
      if (!partSpec || !Array.isArray(partSpec.holes) || !partSpec.holes[hole_index]) {
        return { ok: false, error: 'UNDO_TARGET_FEATURE_MISSING', part_id, hole_index }
      }
      const current = partSpec.holes[hole_index]
      if (targetEntry.before_slice.feature_id && (current.id !== targetEntry.before_slice.feature_id ||
          Math.abs(current.x-targetEntry.after_slice.x)>0.001 || Math.abs(current.y-targetEntry.after_slice.y)>0.001))
        return {ok:false,error:'UNDO_TARGET_CHANGED'}
      const nextHoles = structuredClone(partSpec.holes)
      nextHoles[hole_index] = { ...nextHoles[hole_index], x, y }
      cand.parameters.part_patches = cand.parameters.part_patches ?? {}
      cand.parameters.part_patches[part_id] = {
        ...(cand.parameters.part_patches[part_id] ?? {}),
        holes: nextHoles
      }
      affectedParts.push(part_id)
      rebuildRequired = true
      cand.checks_stale = true
    } else if (targetEntry.op === 'set_appearance') {
      const b = targetEntry.before_slice
      if (b.target_part_id) {
        if (cand.parameters.part_patches?.[b.target_part_id]) {
          cand.parameters.part_patches[b.target_part_id].cmf = b.part_patch_cmf ?? undefined
          cand.parameters.part_patches[b.target_part_id].material_id = b.patch_material
          if (b.previous_override) cand.part_manufacturing_overrides[b.target_part_id] = b.previous_override
          else delete cand.part_manufacturing_overrides[b.target_part_id]
        }
      } else {
        if (b.material_id) cand.parameters.material_id = b.material_id
        cand.parameters.housing_cmf_override = b.housing_cmf_override
        cand.material_assignments = b.material_assignments
      }
      rebuildRequired = false
    } else {
      return { ok: false, error: `UNSUPPORTED_SELECTIVE_UNDO_OP ${targetEntry.op}` }
    }

    targetEntry.undone = true
    targetEntry.undone_at = new Date().toISOString()
    const compiledAfter = compileProductGraph(cand.construction_family, cand.parameters)
    cand.compiled_summary = compiledAfter.summary
    cand.draft_seq = curSeq + 1
    cand.draft_digest = computeDraftDigest(cand)
    cand.edit_log.push({
      op_id: opId,
      seq: cand.draft_seq,
      op: 'selective_undo',
      target: { undone_op_id: targetEntry.op_id, undone_op: targetEntry.op },
      actor,
      summary: `Selectively undid ${targetEntry.op} (${targetEntry.op_id}) while preserving orthogonal edits`,
      applied_at: new Date().toISOString(),
      undone: false
    })

    const preservedOps = cand.edit_log
      .filter(e => !e.undone && e.op !== 'selective_undo' && e.seq > targetEntry.seq)
      .map(e => ({ op_id: e.op_id, op: e.op, summary: e.summary }))

    return {
      ok: true,
      op: 'selective_undo',
      op_id: opId,
      candidate: cand,
      undone_op: { op_id: targetEntry.op_id, op: targetEntry.op, summary: targetEntry.summary },
      preserved_subsequent_ops: preservedOps,
      rebuild_required: rebuildRequired,
      affected_parts: affectedParts,
      reused_parts: (compiledAfter.parts_manifest ?? []).map(p => p.id).filter(id => !affectedParts.includes(id)),
      diff: {
        undone_op_id: targetEntry.op_id,
        restored_slice: targetEntry.before_slice,
        preserved_housing_color_hex: cand.parameters?.housing_cmf_override?.color_hex ?? cand.material_assignments?.color_hex ?? null,
        overall_bounds_mm: compiledAfter.envelope_mm
      },
      draft_seq: cand.draft_seq,
      draft_digest: cand.draft_digest
    }
  }

  return { ok: false, error: `UNSUPPORTED_LOCAL_OP ${op}` }
}

export function validatePins(candidate,graph){
  for(const [i,key] of ['overall_width_mm','overall_depth_mm','overall_height_mm'].entries()){
    const pin=candidate.pinned_parameters?.[key]
    if(!pin?.locked) continue
    const actual=graph.envelope_mm?.[i]
    if(!Number.isFinite(actual) || (pin.max!=null && !(actual<=pin.max+0.001)) ||
      (pin.min!=null && !(actual>=pin.min-0.001)) ||
      (pin.value!=null && !(Math.abs(actual-pin.value)<=0.001)))
      return {ok:false,error:'PINNED_PARAMETER_VIOLATION',key,actual,reason:'Locked dimension '+key+' violated'}
  }
  return null
}
