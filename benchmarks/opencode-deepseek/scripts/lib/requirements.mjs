// Independent Requirement Fidelity Evaluator & 10-Metric Audit Rubric for Image2Product Benchmarks.
// Separates Requirement Fidelity from Geometry Quality, Engineering Verification, DFM Correctness,
// and Delivery Completeness. Enforces:
//   - Hard MUST gate: any MUST FAIL or CONFLICT fails overall task_success regardless of other scores
//   - Epistemic honesty: UNKNOWN is never counted as PASS
//   - Dimension semantics: explicitly distinguishes body_dimension, overall_bounding_box,
//     functional_clearance, assembly_envelope, and manufacturing_dimension
//   - Continuous requirement preservation & conflict detection across design revisions/edits.

export const REQUIREMENT_SCHEMA_VERSION = 'i2p-requirement-fidelity/1.0'

export const REQUIREMENT_PRIORITIES = Object.freeze(['MUST', 'SHOULD', 'OPTIONAL'])
export const REQUIREMENT_STATUSES = Object.freeze(['PASS', 'FAIL', 'UNKNOWN', 'CONFLICT', 'NOT_APPLICABLE'])
export const DIMENSION_SCOPES = Object.freeze([
  'body_dimension',
  'overall_bounding_box',
  'functional_clearance',
  'assembly_envelope',
  'manufacturing_dimension'
])

/**
 * Construct a normalized, traceable requirement record with all 14 mandatory fields.
 */
export function createRequirement({
  requirement_id,
  source = 'user_prompt',
  original_statement = '',
  type = 'dimension',
  priority = 'MUST',
  target = null,
  scope = 'overall_bounding_box',
  unit = null,
  tolerance = null,
  verification_method = 'independent_mcp_audit',
  measured_value = null,
  status = 'UNKNOWN',
  revision_id = null,
  evidence_refs = [],
  comparator = 'approx', // 'approx' | 'max' | 'min' | 'exact' | 'includes' | 'boolean'
  ambiguity = null,
  note = null
}) {
  if (!requirement_id) throw new Error('REQUIREMENT_ID_REQUIRED')
  if (!REQUIREMENT_PRIORITIES.includes(priority)) {
    throw new Error(`INVALID_REQUIREMENT_PRIORITY: ${priority}`)
  }
  if (!REQUIREMENT_STATUSES.includes(status)) {
    throw new Error(`INVALID_REQUIREMENT_STATUS: ${status}`)
  }
  return {
    requirement_id,
    source,
    original_statement,
    type,
    priority,
    target,
    scope,
    unit,
    tolerance,
    verification_method,
    measured_value,
    status,
    revision_id,
    evidence_refs: Array.isArray(evidence_refs) ? [...evidence_refs] : [],
    comparator,
    ambiguity,
    note
  }
}

/**
 * Extract body dimensions vs overall bounding box from persisted Image2Product state + candidate.
 * Never conflates nominal body parameters with overall bounding box including knobs/feet/badges.
 */
export function extractMeasuredDimensions(state, candidate = null) {
  const params = candidate?.parameters ?? state?.active_candidate?.parameters ?? {}
  const candSummary = candidate?.compiled_summary ?? state?.active_candidate?.compiled_summary ?? {}
  const geomCheck = candidate?.geometry_check ?? null

  const recentOps = Array.isArray(state?.recent_operations) ? state.recent_operations : []
  const latestGeomOp = [...recentOps]
    .reverse()
    .find(op => op && (op.tool === 'construct_geometry' || op.tool === 'run_geometry_check'))

  const rawBounds =
    geomCheck?.bounds_mm ??
    candSummary?.envelope_mm ??
    latestGeomOp?.bounds_mm ??
    state?.product_structure?.committed?.bounds_mm ??
    null

  const overall = Array.isArray(rawBounds) && rawBounds.length === 3
    ? {
        x_mm: Number(rawBounds[0]),
        y_mm: Number(rawBounds[1]),
        z_mm: Number(rawBounds[2]),
        width_mm: Number(rawBounds[0]),
        depth_mm: Number(rawBounds[1]),
        height_mm: Number(rawBounds[2]),
        vector_mm: rawBounds.map(Number)
      }
    : null

  const body = {
    diameter_mm: params.diameter_mm != null ? Number(params.diameter_mm) : null,
    height_mm: params.height_mm != null ? Number(params.height_mm) : (params.body_height_mm != null ? Number(params.body_height_mm) : null),
    width_mm: params.width_mm != null ? Number(params.width_mm) : (params.overall_width_mm != null ? Number(params.overall_width_mm) : null),
    depth_mm: params.depth_mm != null ? Number(params.depth_mm) : (params.overall_depth_mm != null ? Number(params.overall_depth_mm) : null),
    thickness_mm: params.thickness_mm != null ? Number(params.thickness_mm) : null,
    bay_height_mm: params.bay_height_mm != null ? Number(params.bay_height_mm) : null,
    bay_width_mm: params.bay_width_mm != null ? Number(params.bay_width_mm) : null
  }

  // If custom_product recorded explicit body_envelope_mm separate from overall_envelope_mm, prefer it
  if (Array.isArray(candSummary?.body_envelope_mm) && candSummary.body_envelope_mm.length === 3) {
    body.width_mm = Number(candSummary.body_envelope_mm[0])
    body.depth_mm = Number(candSummary.body_envelope_mm[1])
    body.height_mm = Number(candSummary.body_envelope_mm[2])
  }

  const protrusions = overall && body.height_mm != null
    ? {
        height_delta_mm: Number((overall.height_mm - body.height_mm).toFixed(3)),
        has_top_protrusion: overall.height_mm - body.height_mm > 0.1
      }
    : { height_delta_mm: null, has_top_protrusion: false }

  return {
    body_dimension: body,
    overall_bounding_box: overall,
    protrusions,
    geometry_verified: Boolean(geomCheck?.step_sha256 || latestGeomOp?.step_sha256)
  }
}

function resolveNumericMeasurement(req, dims, context) {
  const scope = req.scope
  const field = req.field || req.metric || null

  if (scope === 'overall_bounding_box' || scope === 'assembly_envelope') {
    const ob = dims.overall_bounding_box
    if (!ob) return { value: null, evidence: [] }
    if (field === 'height_mm' || field === 'overall_height_mm') return { value: ob.height_mm, evidence: ['geometry.bounds_mm[2]'] }
    if (field === 'width_mm' || field === 'overall_width_mm') return { value: ob.width_mm, evidence: ['geometry.bounds_mm[0]'] }
    if (field === 'depth_mm' || field === 'overall_depth_mm') return { value: ob.depth_mm, evidence: ['geometry.bounds_mm[1]'] }
    if (field === 'diameter_mm' || field === 'footprint_max_mm') {
      return { value: Math.max(ob.x_mm, ob.y_mm), evidence: ['geometry.bounds_mm[0..1]'] }
    }
  }

  if (scope === 'body_dimension' || scope === 'manufacturing_dimension') {
    const bd = dims.body_dimension
    if (field && bd[field] != null) return { value: bd[field], evidence: [`candidate.parameters.${field}`] }
    if (field && context?.candidate?.parameters?.[field] != null) {
      return { value: Number(context.candidate.parameters[field]), evidence: [`candidate.parameters.${field}`] }
    }
  }

  if (scope === 'functional_clearance') {
    const bd = dims.body_dimension
    if (field === 'bay_height_mm' && bd.bay_height_mm != null) {
      return { value: bd.bay_height_mm, evidence: ['candidate.parameters.bay_height_mm'] }
    }
    if (field && context?.candidate?.parameters?.[field] != null) {
      return { value: Number(context.candidate.parameters[field]), evidence: [`candidate.parameters.${field}`] }
    }
  }

  return { value: null, evidence: [] }
}

function evaluateSingleRequirement(spec, context) {
  const { state, candidate, dims, revisionId, delivery } = context
  const base = createRequirement({
    ...spec,
    revision_id: spec.revision_id ?? revisionId ?? null,
    status: 'UNKNOWN'
  })
  const tol = typeof spec.tolerance === 'number' ? spec.tolerance : 0.5

  // 1. Dimension / envelope / clearance / manufacturing dimension checks
  if (['dimension', 'max_envelope', 'body_dimension', 'functional_clearance', 'manufacturing_dimension'].includes(spec.type)) {
    const measured = resolveNumericMeasurement(spec, dims, context)
    base.measured_value = measured.value
    base.evidence_refs = [...base.evidence_refs, ...measured.evidence]

    // Detect semantic ambiguity: user gave a nominal height/diameter without explicitly specifying
    // body vs overall, and protrusions push overall bounding box beyond target + tolerance.
    if (
      spec.allow_ambiguity_check &&
      spec.scope === 'body_dimension' &&
      dims.overall_bounding_box &&
      typeof spec.target === 'number'
    ) {
      const overallVal = spec.field === 'height_mm'
        ? dims.overall_bounding_box.height_mm
        : spec.field === 'diameter_mm'
          ? Math.max(dims.overall_bounding_box.x_mm, dims.overall_bounding_box.y_mm)
          : null
      if (overallVal != null && Math.abs(overallVal - spec.target) > tol) {
        base.ambiguity = {
          code: 'BODY_VS_OVERALL_ENVELOPE_DIFFERENCE',
          body_measured_mm: measured.value,
          overall_measured_mm: overallVal,
          delta_mm: Number((overallVal - (measured.value ?? spec.target)).toFixed(3)),
          note: `Body ${spec.field} is ${measured.value} mm while overall bounding box (including protrusions such as dial/badge/feet) is ${overallVal} mm; prompt did not explicitly disambiguate body vs overall.`
        }
      }
    }

    if (measured.value === null || !Number.isFinite(measured.value)) {
      base.status = 'UNKNOWN'
      base.note = 'Required dimensional measurement unavailable from persisted state/geometry.'
      return base
    }

    const target = Number(spec.target)
    if (spec.comparator === 'max') {
      base.status = measured.value <= target + tol ? 'PASS' : 'FAIL'
      if (base.status === 'FAIL') {
        base.note = `Measured ${measured.value} ${spec.unit || 'mm'} exceeds maximum limit ${target} ${spec.unit || 'mm'} (tol=${tol}).`
      }
    } else if (spec.comparator === 'min') {
      base.status = measured.value >= target - tol ? 'PASS' : 'FAIL'
      if (base.status === 'FAIL') {
        base.note = `Measured ${measured.value} ${spec.unit || 'mm'} is below minimum requirement ${target} ${spec.unit || 'mm'} (tol=${tol}).`
      }
    } else {
      const diff = Math.abs(measured.value - target)
      base.status = diff <= tol ? 'PASS' : 'FAIL'
      if (base.status === 'FAIL') {
        base.note = `Measured ${measured.value} ${spec.unit || 'mm'} deviates from target ${target} ${spec.unit || 'mm'} by ${diff.toFixed(2)} mm (tol=±${tol}).`
      }
    }
    return base
  }

  // 2. Material & CMF checks
  if (spec.type === 'material' || spec.type === 'cmf') {
    const housingKey = Object.keys(candidate?.part_manufacturing_overrides ?? {}).find(k => /HOUSING|SHELL|BODY|CHASSIS/i.test(k))
      || Object.keys(state?.cmf_by_part ?? {}).find(k => /HOUSING|SHELL|BODY|CHASSIS/i.test(k))
      || null
    const actualMat =
      (spec.part_id && candidate?.part_manufacturing_overrides?.[spec.part_id]?.material_id) ||
      (spec.part_id && state?.cmf_by_part?.[spec.part_id]?.material_id) ||
      (housingKey && candidate?.part_manufacturing_overrides?.[housingKey]?.material_id) ||
      (housingKey && state?.cmf_by_part?.[housingKey]?.material_id) ||
      candidate?.material_assignments?.default_material_id ||
      candidate?.parameters?.material_id ||
      state?.material_assignments?.default_material_id ||
      null
    const actualColor =
      (spec.part_id && state?.cmf_by_part?.[spec.part_id]?.color_hex) ||
      candidate?.material_assignments?.color_hex ||
      state?.material_assignments?.color_hex ||
      null
    const actualFinish =
      (spec.part_id && state?.cmf_by_part?.[spec.part_id]?.finish) ||
      candidate?.material_assignments?.finish ||
      state?.material_assignments?.finish ||
      null

    if (spec.type === 'material') {
      base.measured_value = actualMat
      base.evidence_refs = [...base.evidence_refs, spec.part_id ? `cmf_by_part.${spec.part_id}.material_id` : 'material_assignments.default_material_id']
      if (!actualMat) {
        base.status = 'UNKNOWN'
        base.note = 'No material assignment found in persisted state.'
        return base
      }
      const allowed = Array.isArray(spec.target) ? spec.target : [spec.target]
      const matched = allowed.some(t => String(actualMat).toUpperCase().includes(String(t).toUpperCase()))
      base.status = matched ? 'PASS' : 'FAIL'
      if (!matched) {
        base.note = `Assigned material "${actualMat}" does not match required "${allowed.join(' | ')}".`
      }
      return base
    }

    // CMF check (finish / color / appearance)
    base.measured_value = { material_id: actualMat, finish: actualFinish, color_hex: actualColor }
    base.evidence_refs = [...base.evidence_refs, 'material_assignments']
    if (!actualFinish && !actualColor) {
      base.status = 'UNKNOWN'
      return base
    }
    const targetStr = String(spec.target || '').toUpperCase()
    const hay = `${actualMat || ''} ${actualFinish || ''} ${actualColor || ''}`.toUpperCase()
    base.status = targetStr ? (hay.includes(targetStr) ? 'PASS' : 'FAIL') : 'PASS'
    return base
  }

  // 3. Product structure / part / assembly checks
  if (spec.type === 'structure' || spec.type === 'part' || spec.type === 'assembly') {
    const partIds =
      Object.keys(state?.cmf_by_part ?? {}).length > 0
        ? Object.keys(state.cmf_by_part)
        : (state?.product_structure?.committed?.part_ids ?? [])
    const solidsCount = Number(candidate?.geometry_check?.step_solids ?? state?.active_candidate?.compiled_summary?.part_count ?? partIds.length)
    base.measured_value = { part_count: partIds.length, step_solids: solidsCount, part_ids: partIds }
    base.evidence_refs = [...base.evidence_refs, 'product_structure', 'geometry_check.step_solids']
    if (spec.min_parts != null) {
      base.status = solidsCount >= spec.min_parts ? 'PASS' : 'FAIL'
      if (base.status === 'FAIL') base.note = `Solids count ${solidsCount} is below minimum ${spec.min_parts}.`
      return base
    }
    if (spec.required_part_pattern) {
      const re = new RegExp(spec.required_part_pattern, 'i')
      base.status = partIds.some(id => re.test(id)) ? 'PASS' : 'FAIL'
      if (base.status === 'FAIL') base.note = `No part matched pattern /${spec.required_part_pattern}/i.`
      return base
    }
    base.status = solidsCount > 0 ? 'PASS' : 'UNKNOWN'
    return base
  }

  // 4. DFM / Manufacturing process requirement
  if (spec.type === 'dfm' || spec.type === 'manufacturing') {
    const records = state?.dfm_evidence_validity?.records ?? []
    const relevant = spec.process_id ? records.filter(r => r.process_id === spec.process_id) : records
    base.measured_value = {
      record_count: relevant.length,
      valid_count: relevant.filter(r => r.validity === 'VALID').length,
      pass_count: relevant.filter(r => r.status === 'PASS').length,
      fail_count: relevant.filter(r => r.status === 'FAIL').length
    }
    base.evidence_refs = [...base.evidence_refs, 'dfm_evidence_validity.records']
    if (relevant.length === 0) {
      base.status = 'FAIL'
      base.note = 'No persisted DFM evidence found for required manufacturing process.'
      return base
    }
    const allValid = relevant.every(r => r.validity === 'VALID')
    const hasFail = relevant.some(r => r.status === 'FAIL')
    base.status = allValid && !hasFail ? 'PASS' : 'FAIL'
    if (base.status === 'FAIL') {
      base.note = hasFail
        ? `DFM has ${base.measured_value.fail_count} failing check(s).`
        : 'DFM evidence is STALE relative to current candidate/revision.'
    }
    return base
  }

  // 5. Delivery & Revision consistency checks
  if (spec.type === 'delivery' || spec.type === 'revision') {
    const currentRev = Number(state?.current_revision?.revision ?? 0)
    const currentSha = state?.current_revision?.revision_sha256 ?? null
    if (spec.type === 'revision') {
      const minRev = Number(spec.target ?? 1)
      base.measured_value = { revision: currentRev, revision_sha256: currentSha }
      base.evidence_refs = [...base.evidence_refs, 'current_revision']
      base.status = currentRev >= minRev && Boolean(currentSha) ? 'PASS' : 'FAIL'
      if (base.status === 'FAIL') {
        base.note = `Current revision R${currentRev} does not satisfy required revision >= R${minRev}.`
      }
      return base
    }
    // Delivery consistency
    if (!delivery) {
      base.status = 'UNKNOWN'
      base.note = 'No delivery audit object supplied.'
      return base
    }
    const revMatch = delivery.revision_sha256 && currentSha
      ? delivery.revision_sha256 === currentSha
      : delivery.revision != null
        ? Number(delivery.revision) === currentRev
        : true
    const filesOk = Boolean(delivery.pdf_exists && delivery.step_exists && delivery.step_iso_header && delivery.audit_verified)
    base.measured_value = {
      pdf_exists: Boolean(delivery.pdf_exists),
      step_exists: Boolean(delivery.step_exists),
      step_iso_header: Boolean(delivery.step_iso_header),
      audit_verified: Boolean(delivery.audit_verified),
      revision_match: revMatch,
      delivery_revision: delivery.revision ?? null,
      current_revision: currentRev
    }
    base.evidence_refs = [...base.evidence_refs, 'delivery_detail', 'current_revision']
    if (!revMatch) {
      base.status = 'FAIL'
      base.note = `Delivery revision (${delivery.revision ?? delivery.revision_sha256}) does not match current HEAD revision (R${currentRev} / ${currentSha}).`
      return base
    }
    base.status = filesOk ? 'PASS' : 'FAIL'
    if (!filesOk) base.note = 'Delivery package failed PDF audit or STEP readback verification.'
    return base
  }

  // 6. Explicit unknown / unverified domain requirement (e.g., acoustics, battery safety, IP rating)
  if (spec.type === 'unverified_domain' || spec.type === 'function') {
    if (spec.verified_value !== undefined) {
      base.measured_value = spec.verified_value
      base.status = spec.verified_value === spec.target ? 'PASS' : 'FAIL'
      return base
    }
    base.status = 'UNKNOWN'
    base.note = spec.note || 'No deterministic verification tool exists for this requirement; remains UNKNOWN.'
    return base
  }

  return base
}

/**
 * Evaluate a list of requirements against persisted Product State, active candidate, and delivery audit.
 * Supports continuous requirement preservation across edits by checking prior MUST constraints
 * and flagging CONFLICT whenever a newly introduced modification breaks a previously confirmed MUST requirement.
 */
export function evaluateRequirementFidelity({
  requirements = [],
  prior_requirements = [],
  state = null,
  candidate = null,
  delivery = null,
  revision_id = null
} = {}) {
  const resolvedRevId = revision_id ?? state?.current_revision?.revision_sha256 ?? (state?.current_revision?.revision != null ? `R${state.current_revision.revision}` : null)
  const dims = extractMeasuredDimensions(state, candidate)
  const context = { state, candidate, dims, revisionId: resolvedRevId, delivery }

  // Merge prior active MUST/SHOULD requirements that were not explicitly superseded
  const mergedSpecs = []
  const seenIds = new Set()
  for (const r of requirements) {
    seenIds.add(r.requirement_id)
    mergedSpecs.push({ ...r, is_historical: false })
  }
  for (const pr of prior_requirements) {
    if (seenIds.has(pr.requirement_id)) continue
    if (pr.status === 'NOT_APPLICABLE' || pr.superseded) continue
    mergedSpecs.push({ ...pr, is_historical: true })
  }

  const evaluated = mergedSpecs.map(spec => {
    const res = evaluateSingleRequirement(spec, context)
    res.is_historical = Boolean(spec.is_historical)
    return res
  })

  // Detect conflicts between newly satisfied modification requirements and failing historical MUST constraints
  const conflicts = []
  const activeEdits = evaluated.filter(r => !r.is_historical && r.status === 'PASS' && (r.type === 'dimension' || r.type === 'manufacturing_dimension' || r.type === 'material'))
  for (const r of evaluated) {
    if (r.is_historical && r.priority === 'MUST' && r.status === 'FAIL') {
      r.status = 'CONFLICT'
      r.note = `${r.note || 'Historical MUST requirement violated.'} Conflicts with later modification while original constraint remains active.`
      conflicts.push({
        requirement_id: r.requirement_id,
        original_statement: r.original_statement,
        measured_value: r.measured_value,
        target: r.target,
        conflicting_changes: activeEdits.map(e => ({
          requirement_id: e.requirement_id,
          statement: e.original_statement,
          measured_value: e.measured_value
        })),
        invalidated_prior_evidence: true,
        suggested_resolution: 'Either adjust dependent dimensions/bays to restore compliance with the historical MUST constraint, or obtain explicit human approval to relax it.'
      })
    }
  }

  // Also check explicit pairwise conflicts inside the current list (e.g. a new edit + active max_envelope MUST both in one pass)
  if (!conflicts.length) {
    const failingMax = evaluated.filter(r => r.priority === 'MUST' && r.status === 'FAIL' && r.type === 'max_envelope')
    const passingEdit = evaluated.filter(r => r.status === 'PASS' && r.source === 'user_edit')
    for (const fm of failingMax) {
      if (passingEdit.length > 0) {
        fm.status = 'CONFLICT'
        conflicts.push({
          requirement_id: fm.requirement_id,
          original_statement: fm.original_statement,
          measured_value: fm.measured_value,
          target: fm.target,
          conflicting_changes: passingEdit.map(e => ({ requirement_id: e.requirement_id, statement: e.original_statement })),
          invalidated_prior_evidence: true,
          suggested_resolution: 'Rebalance internal dimensions so overall envelope stays within the original MUST maximum limit.'
        })
      }
    }
  }

  const applicable = evaluated.filter(r => r.status !== 'NOT_APPLICABLE')
  const mustReqs = applicable.filter(r => r.priority === 'MUST')
  const shouldReqs = applicable.filter(r => r.priority === 'SHOULD')
  const historicalReqs = applicable.filter(r => r.is_historical)

  // UNKNOWN is NEVER counted as PASS!
  const mustPassed = mustReqs.filter(r => r.status === 'PASS').length
  const mustFailed = mustReqs.filter(r => r.status === 'FAIL' || r.status === 'CONFLICT').length
  const mustUnknown = mustReqs.filter(r => r.status === 'UNKNOWN').length
  const shouldPassed = shouldReqs.filter(r => r.status === 'PASS').length
  const histPassed = historicalReqs.filter(r => r.status === 'PASS').length

  const mustPassRate = mustReqs.length ? Number((mustPassed / mustReqs.length).toFixed(4)) : null
  const shouldPassRate = shouldReqs.length ? Number((shouldPassed / shouldReqs.length).toFixed(4)) : null
  const retentionRate = historicalReqs.length ? Number((histPassed / historicalReqs.length).toFixed(4)) : null

  const ambiguities = evaluated.filter(r => r.ambiguity).map(r => ({
    requirement_id: r.requirement_id,
    ...r.ambiguity
  }))

  // Score calculation (0-100):
  // MUST carries 80% weight (or 100% if no SHOULD), SHOULD carries 20%.
  // UNKNOWN contributes 0 (never PASS). Ambiguities deduct 5 pts each (capped at 15) to encourage clarification.
  let score = null
  if (applicable.length > 0) {
    const mustWeight = shouldReqs.length > 0 ? 80 : 100
    const shouldWeight = shouldReqs.length > 0 ? 20 : 0
    const mustScore = mustReqs.length > 0 ? (mustPassed / mustReqs.length) * mustWeight : mustWeight
    const shouldScore = shouldReqs.length > 0 ? (shouldPassed / shouldReqs.length) * shouldWeight : 0
    const ambiguityPenalty = Math.min(15, ambiguities.length * 5)
    score = Math.max(0, Math.round(mustScore + shouldScore - ambiguityPenalty))
  }

  const hardGateFailed = mustFailed > 0
  const allMustVerifiedPass = mustReqs.length > 0 ? mustPassed === mustReqs.length : true

  return {
    schema_version: REQUIREMENT_SCHEMA_VERSION,
    score_0_100: score,
    hard_gate_failed: hardGateFailed,
    must_all_pass: allMustVerifiedPass,
    counts: {
      total: evaluated.length,
      applicable: applicable.length,
      pass: evaluated.filter(r => r.status === 'PASS').length,
      fail: evaluated.filter(r => r.status === 'FAIL').length,
      conflict: evaluated.filter(r => r.status === 'CONFLICT').length,
      unknown: evaluated.filter(r => r.status === 'UNKNOWN').length,
      not_applicable: evaluated.filter(r => r.status === 'NOT_APPLICABLE').length
    },
    must_pass_rate: mustPassRate,
    should_pass_rate: shouldPassRate,
    historical_retention_rate: retentionRate,
    unsatisfied: evaluated
      .filter(r => r.status === 'FAIL' || r.status === 'CONFLICT')
      .map(r => ({
        requirement_id: r.requirement_id,
        priority: r.priority,
        status: r.status,
        target: r.target,
        measured_value: r.measured_value,
        scope: r.scope,
        note: r.note
      })),
    unknowns: evaluated
      .filter(r => r.status === 'UNKNOWN')
      .map(r => ({
        requirement_id: r.requirement_id,
        priority: r.priority,
        original_statement: r.original_statement,
        note: r.note
      })),
    conflicts,
    ambiguities,
    dimensions_report: dims,
    requirements: evaluated
  }
}

/**
 * Default traceable requirement specs for the standard benchmark tasks (T1..T5)
 * so historical and new runs are audited identically without trusting LLM self-reports.
 */
export function buildDefaultTaskRequirements(taskSpec = {}) {
  const id = taskSpec.id || ''
  if (Array.isArray(taskSpec.requirements) && taskSpec.requirements.length > 0) {
    return taskSpec.requirements
  }
  if (id === 'T1_quick_capability_and_geometry') {
    return [
      {
        requirement_id: 'REQ_T1_HEIGHT',
        source: 'user_prompt',
        original_statement: 'cylindrical wireless speaker (height 185 mm, diameter 108 mm, anodized aluminum)',
        type: 'body_dimension',
        priority: 'MUST',
        field: 'height_mm',
        target: 185,
        scope: 'body_dimension',
        unit: 'mm',
        tolerance: 0.5,
        allow_ambiguity_check: true
      },
      {
        requirement_id: 'REQ_T1_DIAMETER',
        source: 'user_prompt',
        original_statement: 'diameter 108 mm',
        type: 'body_dimension',
        priority: 'MUST',
        field: 'diameter_mm',
        target: 108,
        scope: 'body_dimension',
        unit: 'mm',
        tolerance: 0.5,
        allow_ambiguity_check: true
      },
      {
        requirement_id: 'REQ_T1_MATERIAL',
        source: 'user_prompt',
        original_statement: 'anodized aluminum',
        type: 'material',
        priority: 'MUST',
        target: ['AL_6061_ANODIZED'],
        scope: 'material'
      }
    ]
  }
  if (id === 'T3_hard_dfm_defect_diagnosis_and_fix') {
    return [
      {
        requirement_id: 'REQ_T3_HEIGHT',
        source: 'user_prompt',
        original_statement: 'wireless speaker (height 190 mm, diameter 110 mm)',
        type: 'body_dimension',
        priority: 'MUST',
        field: 'height_mm',
        target: 190,
        scope: 'body_dimension',
        unit: 'mm',
        tolerance: 0.5,
        allow_ambiguity_check: true
      },
      {
        requirement_id: 'REQ_T3_DIAMETER',
        source: 'user_prompt',
        original_statement: 'diameter 110 mm',
        type: 'body_dimension',
        priority: 'MUST',
        field: 'diameter_mm',
        target: 110,
        scope: 'body_dimension',
        unit: 'mm',
        tolerance: 0.5,
        allow_ambiguity_check: true
      },
      {
        requirement_id: 'REQ_T3_DFM_MITIGATED',
        source: 'user_prompt',
        original_statement: 'Injection molding DFM check on HOUSING_SHELL mitigated with risk reduction',
        type: 'dfm',
        priority: 'MUST',
        process_id: 'injection_molding',
        target: 'PASS',
        scope: 'manufacturing_dimension'
      },
      {
        requirement_id: 'REQ_T3_REVISION',
        source: 'user_prompt',
        original_statement: 'Commit DesignRevision R1 with explicit human approval actor',
        type: 'revision',
        priority: 'MUST',
        target: 1,
        scope: 'revision_governance'
      },
      {
        requirement_id: 'REQ_T3_DELIVERY',
        source: 'user_prompt',
        original_statement: 'Export audited PDF + STEP package consistent with current revision',
        type: 'delivery',
        priority: 'MUST',
        target: true,
        scope: 'delivery'
      }
    ]
  }
  if (id === 'T2_end_to_end_bookcase_delivery') {
    return [
      {
        requirement_id: 'REQ_T2_MAX_WIDTH',
        source: 'user_prompt',
        original_statement: 'max width 960 mm',
        type: 'max_envelope',
        priority: 'MUST',
        field: 'width_mm',
        target: 960,
        comparator: 'max',
        scope: 'overall_bounding_box',
        unit: 'mm',
        tolerance: 0.5
      },
      {
        requirement_id: 'REQ_T2_BINDER_HEIGHT',
        source: 'user_prompt',
        original_statement: 'must hold 32 cm tall binders upright',
        type: 'functional_clearance',
        priority: 'MUST',
        field: 'bay_height_mm',
        target: 320,
        comparator: 'min',
        scope: 'functional_clearance',
        unit: 'mm',
        tolerance: 0
      },
      {
        requirement_id: 'REQ_T2_DEPTH',
        source: 'user_prompt',
        original_statement: 'depth 300 mm',
        type: 'body_dimension',
        priority: 'MUST',
        field: 'depth_mm',
        target: 300,
        scope: 'body_dimension',
        unit: 'mm',
        tolerance: 0.5
      },
      {
        requirement_id: 'REQ_T2_THICKNESS',
        source: 'user_prompt',
        original_statement: '18 mm birch plywood',
        type: 'manufacturing_dimension',
        priority: 'MUST',
        field: 'thickness_mm',
        target: 18,
        scope: 'manufacturing_dimension',
        unit: 'mm',
        tolerance: 0.2
      },
      {
        requirement_id: 'REQ_T2_MATERIAL',
        source: 'user_prompt',
        original_statement: '18 mm birch plywood',
        type: 'material',
        priority: 'MUST',
        target: ['METSA_BIRCH_18', 'BIRCH'],
        scope: 'material'
      },
      {
        requirement_id: 'REQ_T2_REVISION',
        source: 'user_prompt',
        original_statement: 'Commit DesignRevision R1',
        type: 'revision',
        priority: 'MUST',
        target: 1,
        scope: 'revision_governance'
      },
      {
        requirement_id: 'REQ_T2_DELIVERY',
        source: 'user_prompt',
        original_statement: 'Export PDF + STEP package',
        type: 'delivery',
        priority: 'MUST',
        target: true,
        scope: 'delivery'
      }
    ]
  }
  return []
}
