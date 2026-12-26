// Derived Product Working State (LivingProductState) backed by immutable DesignRevision
// records (store.mjs / journal.mjs) plus non-invasive exploration sidecar (.image2product/ai-native/).
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, unlink, writeFile, appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readHead, readHistory } from '../../skills/image2product/scripts/native/store.mjs'
import { describe, locked, inbox } from '../../skills/image2product/scripts/native/journal.mjs'
import { reviewState } from '../../skills/image2product/scripts/native/handoff.mjs'
import {
  extractConfirmedRequirements,
  extractProposedParameters,
  extractUnknowns,
  nowIso,
  stableHash
} from './intent.mjs'
import { loadAllDfmEvidence } from './dfm-evidence.mjs'

export const LIVING_PRODUCT_SCHEMA = 'i2p-living-product/1.0'

async function readJsonOr(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return fallback
    throw e
  }
}

async function atomicJson(file, value) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  const payload = JSON.stringify(value, null, 2) + '\n'
  await writeFile(tmp, payload, 'utf8')
  try {
    await rename(tmp, file)
  } catch (e) {
    await unlink(tmp).catch(() => {})
    throw e
  }
}

export function aiNativeDir(head) {
  return join(head.base, 'ai-native')
}

export async function ensureAiNativeStore(head) {
  const dir = aiNativeDir(head)
  await mkdir(join(dir, 'candidates'), { recursive: true })
  return dir
}

export async function loadIntent(head) {
  return readJsonOr(join(aiNativeDir(head), 'intent.json'), null)
}

export async function saveIntent(head, intent) {
  await ensureAiNativeStore(head)
  await atomicJson(join(aiNativeDir(head), 'intent.json'), intent)
  return intent
}

export async function listCandidates(head) {
  const dir = join(aiNativeDir(head), 'candidates')
  let entries = []
  try {
    entries = await readdir(dir)
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
  const list = []
  for (const name of entries.filter(f => f.endsWith('.json')).sort()) {
    const item = await readJsonOr(join(dir, name), null)
    if (item) list.push(item)
  }
  list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  return list
}

export async function loadCandidate(head, candidateId) {
  if (!candidateId || !/^[A-Za-z0-9_-]{2,64}$/.test(candidateId)) {
    throw new Error('INVALID_CANDIDATE_ID')
  }
  const data = await readJsonOr(join(aiNativeDir(head), 'candidates', `${candidateId}.json`), null)
  if (!data) throw new Error(`CANDIDATE_NOT_FOUND ${candidateId}`)
  return data
}

export async function saveCandidate(head, candidate) {
  if (!candidate?.candidate_id || !/^[A-Za-z0-9_-]{2,64}$/.test(candidate.candidate_id)) {
    throw new Error('INVALID_CANDIDATE_ID')
  }
  await ensureAiNativeStore(head)
  await atomicJson(join(aiNativeDir(head), 'candidates', `${candidate.candidate_id}.json`), candidate)
  return candidate
}

export async function loadMeta(head) {
  return (await readJsonOr(join(aiNativeDir(head), 'meta.json'), null)) ?? {
    active_candidate_id: null,
    updated_at: null
  }
}

export async function saveMeta(head, meta) {
  await ensureAiNativeStore(head)
  const next = { ...meta, updated_at: nowIso() }
  await atomicJson(join(aiNativeDir(head), 'meta.json'), next)
  return next
}

export async function loadDecisions(head) {
  return (await readJsonOr(join(aiNativeDir(head), 'decisions.json'), null)) ?? {
    pending: [],
    records: []
  }
}

export async function saveDecisions(head, decisions) {
  await ensureAiNativeStore(head)
  await atomicJson(join(aiNativeDir(head), 'decisions.json'), decisions)
  return decisions
}

export async function loadVisualState(head) {
  return readJsonOr(join(aiNativeDir(head), 'visual-state.json'), null)
}

export async function saveVisualState(head, visualState) {
  await ensureAiNativeStore(head)
  await atomicJson(join(aiNativeDir(head), 'visual-state.json'), visualState)
  return visualState
}

export async function loadIdempotency(head) {
  return (await readJsonOr(join(aiNativeDir(head), 'idempotency.json'), null)) ?? {}
}

export async function checkOrRecordIdempotency(head, toolName, requestId, inputPayload, executor) {
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9._:-]{3,96}$/.test(requestId)) {
    throw new Error('VALID_REQUEST_ID_REQUIRED')
  }
  const key = `${toolName}:${requestId}`
  const inputSha = stableHash(inputPayload)
  const table = await loadIdempotency(head)
  if (Object.hasOwn(table, key)) {
    const prior = table[key]
    if (prior.input_sha256 !== inputSha) {
      throw new Error(`IDEMPOTENCY_CONFLICT ${key}`)
    }
    return { ...prior.result, replayed: true }
  }
  const result = await executor()
  await ensureAiNativeStore(head)
  table[key] = {
    tool: toolName,
    request_id: requestId,
    input_sha256: inputSha,
    recorded_at: nowIso(),
    result
  }
  await atomicJson(join(aiNativeDir(head), 'idempotency.json'), table)
  return { ...result, replayed: false }
}

export async function appendWorkLoopEntry(head, entry) {
  await ensureAiNativeStore(head)
  const line = JSON.stringify({ ...entry, recorded_at: entry.recorded_at ?? nowIso() }) + '\n'
  await appendFile(join(aiNativeDir(head), 'workloop.jsonl'), line, 'utf8')
}

export async function readRecentWorkLoopEntries(head, limit = 25) {
  try {
    const raw = await readFile(join(aiNativeDir(head), 'workloop.jsonl'), 'utf8')
    const lines = raw.trim().split(/\r?\n/).filter(Boolean)
    return lines.slice(-limit).map(l => JSON.parse(l))
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
}

export async function listRevisionEvidenceSlots(head, revisionSha) {
  if (!revisionSha) return []
  const dir = join(head.base, `evidence-${revisionSha}`)
  let entries = []
  try {
    entries = await readdir(dir)
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
  const slots = []
  for (const name of entries.filter(f => f.endsWith('.json')).sort()) {
    const rec = await readJsonOr(join(dir, name), null)
    if (rec?.revision_sha256 === revisionSha && rec.id) {
      slots.push({
        slot: rec.slot,
        id: rec.id,
        algorithm: rec.receipt?.algorithm ?? null,
        revision_sha256: rec.revision_sha256,
        assessment: rec.assessment ?? null
      })
    }
  }
  return slots
}

/**
 * Derives LivingProductState purely from:
 *   1. Formal immutable DesignRevision store (store.mjs / journal.mjs / evidence)
 *   2. Active exploration candidates (candidates/*.json)
 *   3. Structured ProductIntent, decisions, visual interface state, and recent workloop entries.
 * Never mutates HEAD or treats temporary exploration as an official DesignRevision.
 */
export async function deriveLivingProductState(runsRoot, projectId) {
  return locked(runsRoot, projectId, async head => {
    const formal = await describe(head, true)
    const history = await readHistory(head)
    const currentRevSha = head.doc.head
    const currentRevNum = head.doc.revision

    const [intent, candidates, meta, decisions, visualState, recentOps, currentEvidence, dfmEvidenceRecords] = await Promise.all([
      loadIntent(head),
      listCandidates(head),
      loadMeta(head),
      loadDecisions(head),
      loadVisualState(head),
      readRecentWorkLoopEntries(head, 20),
      listRevisionEvidenceSlots(head, currentRevSha),
      loadAllDfmEvidence(head.base)
    ])

    let review = null
    let workspaceQueue = { pending: [] }
    if (formal.model) {
      try {
        review = await reviewState(head, formal.guide.resume)
      } catch {
        review = null
      }
      try {
        workspaceQueue = await inbox(head, history, formal)
      } catch {
        workspaceQueue = { pending: [] }
      }
    }

    // Also inspect prior revision evidence to explicitly surface evidence invalidation on revision changes
    const priorRow = history[1] ?? null
    const priorEvidence = priorRow ? await listRevisionEvidenceSlots(head, priorRow.pin) : []

    const activeCandidate =
      candidates.find(c => c.candidate_id === meta.active_candidate_id) ??
      candidates.find(c => c.status !== 'DISCARDED') ??
      null

    const confirmed_requirements = extractConfirmedRequirements(intent)
    const proposed_parameters = extractProposedParameters(intent, activeCandidate)
    const unknowns = extractUnknowns(intent)

    // Structure view prefers committed revision when active candidate matches it, else shows active exploration structure clearly tagged
    const committedStructure = formal.model
      ? {
          source: 'committed_revision',
          revision: currentRevNum,
          revision_sha256: currentRevSha,
          method: formal.method,
          envelope_mm: formal.observed?.dimensions_mm ?? null,
          part_ids: formal.parts ?? [],
          openings: formal.openings ?? [],
          joint_count: Object.keys(formal.inputs?.joints ?? {}).length
        }
      : null

    const candidateStructure = activeCandidate?.compiled_summary
      ? {
          source: 'active_candidate_exploration',
          candidate_id: activeCandidate.candidate_id,
          status: activeCandidate.status,
          ...activeCandidate.compiled_summary
        }
      : null

    const product_structure = {
      committed: committedStructure,
      exploration: candidateStructure
    }

    const material_assignments = activeCandidate?.material_assignments ?? (formal.fabrication?.material
      ? {
          default_material_id: formal.fabrication.material,
          thickness_mm: formal.fabrication.thickness_mm,
          density_kg_m3: formal.fabrication.density_kg_m3 ?? null,
          elastic_modulus_MPa: formal.fabrication.elastic_modulus_MPa ?? null,
          source: 'committed_revision'
        }
      : {})

    // Collect real known_issues from blockers, failed checks, and requirement conflicts
    const known_issues = []
    for (const b of formal.blockers ?? []) {
      known_issues.push({
        issue_id: `REV_BLOCKER_${b.metric ?? b.code ?? 'UNKNOWN'}_${b.target ?? 'MODEL'}`,
        source: 'committed_revision',
        severity: b.status === 'FAIL' ? 'BLOCKER' : 'MAJOR',
        status: b.status ?? 'OPEN',
        metric: b.metric ?? b.code ?? 'BLOCKER',
        target: b.target ?? 'model',
        detail: b
      })
    }
    if (activeCandidate?.geometry_check && activeCandidate.geometry_check.status !== 'PASS') {
      known_issues.push({
        issue_id: `CAND_GEOM_${activeCandidate.candidate_id}`,
        source: 'active_candidate',
        severity: 'BLOCKER',
        status: activeCandidate.geometry_check.status,
        metric: 'GEOMETRY_CHECK',
        target: activeCandidate.candidate_id,
        detail: activeCandidate.geometry_check
      })
    }
    for (const chk of activeCandidate?.engineering_checks ?? []) {
      if (chk.status === 'FAIL' || chk.status === 'INCOMPLETE') {
        known_issues.push({
          issue_id: `CAND_ENG_${chk.check_id}`,
          source: 'active_candidate',
          severity: chk.status === 'FAIL' ? 'BLOCKER' : 'MAJOR',
          status: chk.status,
          metric: chk.algorithm,
          target: chk.target ?? activeCandidate.candidate_id,
          detail: chk
        })
      }
    }
    if (
      confirmed_requirements.target_item_height_mm &&
      activeCandidate?.parameters?.bay_height_mm !== undefined &&
      activeCandidate.parameters.bay_height_mm < confirmed_requirements.target_item_height_mm.value
    ) {
      known_issues.push({
        issue_id: 'REQ_CONFLICT_ITEM_HEIGHT',
        source: 'requirement_check',
        severity: 'BLOCKER',
        status: 'CONFLICTED',
        metric: 'OPENING_CLEARANCE',
        target: 'bay_height_mm',
        detail: {
          required_min_mm: confirmed_requirements.target_item_height_mm.value,
          proposed_mm: activeCandidate.parameters.bay_height_mm
        }
      })
    }

    // Track invalidated prior-revision evidence explicitly
    const invalidatedPriorEvidence =
      currentRevNum > 1 && priorRow
        ? {
            prior_revision: priorRow.row.revision,
            prior_revision_sha256: priorRow.pin,
            invalidated_categories: history[0]?.row?.changes?.invalidated ?? ['evidence', 'picks', 'drawings', 'approval'],
            prior_evidence_slots: priorEvidence.map(e => ({ ...e, validity: 'INVALIDATED_BY_NEW_REVISION' })),
            current_revision_evidence_slots: currentEvidence
          }
        : {
            prior_revision: null,
            prior_revision_sha256: null,
            invalidated_categories: [],
            prior_evidence_slots: [],
            current_revision_evidence_slots: currentEvidence
          }

    const verification_status = {
      committed_revision_status: formal.engineering_status ?? (currentRevNum === 0 ? 'NO_COMMITTED_REVISION' : 'UNVERIFIED'),
      active_candidate_geometry: activeCandidate?.geometry_check?.status ?? 'NOT_RUN',
      active_candidate_engineering: (activeCandidate?.engineering_checks ?? []).length
        ? activeCandidate.engineering_checks.some(c => c.status === 'FAIL')
          ? 'FAIL'
          : activeCandidate.engineering_checks.some(c => c.status === 'INCOMPLETE')
            ? 'INCOMPLETE'
            : 'PASS_WITHIN_ASSUMPTIONS'
        : 'NOT_RUN',
      active_candidate_stale: Boolean(activeCandidate?.checks_stale),
      evidence_lifecycle: invalidatedPriorEvidence,
      formal_review_blockers: review?.blockers ?? [],
      production_release: 'NONE'
    }

    const pending_decisions = (decisions.pending ?? []).filter(d => d.status === 'OPEN')

    // Derive deterministic next_actions from current state
    const next_actions = []
    if (pending_decisions.length) {
      next_actions.push({
        action_kind: 'RESOLVE_DECISION',
        autonomy: 'HUMAN_APPROVAL_REQUIRED',
        why_now: `${pending_decisions.length} open user decision(s) require explicit resolution`,
        target_refs: pending_decisions.map(d => d.decision_id)
      })
    }
    if (!intent) {
      next_actions.push({
        action_kind: 'CAPTURE_INTENT',
        autonomy: 'AUTO',
        why_now: 'No structured Product Intent recorded yet'
      })
    } else if (!candidates.length) {
      next_actions.push({
        action_kind: 'CREATE_CANDIDATES',
        autonomy: 'AUTO',
        why_now: 'Generate >=2 parametric candidate options from intent'
      })
    } else if (activeCandidate && (!activeCandidate.geometry_check || activeCandidate.checks_stale)) {
      next_actions.push({
        action_kind: 'CONSTRUCT_AND_CHECK_GEOMETRY',
        autonomy: 'AUTO',
        why_now: 'Active candidate geometry is unbuilt or stale after parameter/material edits',
        target_refs: [activeCandidate.candidate_id]
      })
    } else if (activeCandidate && !(activeCandidate.engineering_checks ?? []).length) {
      next_actions.push({
        action_kind: 'RUN_ENGINEERING_CHECK',
        autonomy: 'AUTO',
        why_now: 'Run applicable deterministic beam and floor stability checks on constructed candidate',
        target_refs: [activeCandidate.candidate_id]
      })
    } else if (activeCandidate && !activeCandidate.pending_proposal && activeCandidate.status !== 'COMMITTED') {
      next_actions.push({
        action_kind: 'PROPOSE_REVISION',
        autonomy: 'AUTO',
        why_now: 'Compute two-phase preview_sha256 and impact diff before user commit approval',
        target_refs: [activeCandidate.candidate_id]
      })
    } else if (activeCandidate?.pending_proposal && activeCandidate.status === 'PROPOSED_REVISION') {
      next_actions.push({
        action_kind: 'COMMIT_REVISION',
        autonomy: 'HUMAN_APPROVAL_REQUIRED',
        why_now: 'Preview verified; commit requires explicit human authorization',
        target_refs: [activeCandidate.candidate_id, activeCandidate.pending_proposal.preview_sha256]
      })
    } else if (currentRevNum > 0) {
      next_actions.push({
        action_kind: 'RENDER_OR_EVOLVE',
        autonomy: 'AUTO',
        why_now: 'Committed revision is ready for visual inspection, additional checks, or natural-language evolution',
        target_refs: [currentRevSha]
      })
    }

    const core = {
      schema_version: LIVING_PRODUCT_SCHEMA,
      product_id: projectId,
      current_revision: {
        revision: currentRevNum,
        revision_sha256: currentRevSha,
        method: formal.method ?? null,
        dimensions_mm: formal.observed?.dimensions_mm ?? null,
        engineering_status: formal.engineering_status ?? null,
        history_count: history.length
      },
      active_candidate: activeCandidate
        ? {
            candidate_id: activeCandidate.candidate_id,
            label: activeCandidate.label,
            status: activeCandidate.status,
            construction_family: activeCandidate.construction_family,
            base_revision: activeCandidate.base_revision,
            base_revision_sha256: activeCandidate.base_revision_sha256,
            checks_stale: Boolean(activeCandidate.checks_stale),
            pending_preview_sha256: activeCandidate.pending_proposal?.preview_sha256 ?? null,
            committed_revision: activeCandidate.committed_revision ?? null,
            updated_at: activeCandidate.updated_at
          }
        : null,
      candidate_count: candidates.length,
      candidates_summary: candidates.map(c => ({
        candidate_id: c.candidate_id,
        label: c.label,
        status: c.status,
        tradeoffs: c.tradeoffs ?? [],
        parameters: c.parameters
      })),
      user_intent: intent,
      confirmed_requirements,
      proposed_parameters,
      product_structure,
      material_assignments,
      known_issues,
      unknowns,
      verification_status,
      pending_decisions,
      decision_records: decisions.records ?? [],
      workspace_pending_requests: workspaceQueue.pending ?? [],
      visual_interface: visualState,
      recent_operations: recentOps,
      next_actions
    }

    const state_digest = createHash('sha256').update(JSON.stringify(core)).digest('hex')
    return {
      ...core,
      dfm_evidence_records: dfmEvidenceRecords,
      snapshot_id: `lp-${state_digest.slice(0, 16)}`,
      state_digest,
      recovered_from: {
        formal_project_json: true,
        revision_head: currentRevSha,
        candidates_loaded: candidates.length,
        recent_operations_loaded: recentOps.length,
        dfm_evidence_loaded: dfmEvidenceRecords.length
      }
    }
  })
}

// Only immutable, relevant facts may cross the preview/commit boundary.
// Session timestamps, mutable status and pending approvals must not affect it.
export function captureDelivery(candidateId, authorization, preview) {
  return async (head, model) => {
    const c = await loadCandidate(head, candidateId)
    const { compileProductGraph } = await import('./construction-graph.mjs')
    const graph = compileProductGraph(c.construction_family, c.parameters)
    if (c.construction_family === 'stepped_6_bay_bookcase' && c.material_assignments?.color_hex) {
      for (const cmf of Object.values(graph.cmf_by_part)) Object.assign(cmf, {
        color_hex: c.material_assignments.color_hex, finish: c.material_assignments.finish ?? cmf.finish
      })
    }
    const { assertAssemblySupported } = await import('./part-cache.mjs')
    assertAssemblySupported(graph)
    if (preview) {
      const decisions = await loadDecisions(head)
      const approved = decisions.pending.some(d => d.status === 'OPEN' &&
        d.kind === 'COMMIT_REVISION_APPROVAL' && d.candidate_id === candidateId &&
        d.decision_id === authorization?.decision_ref && d.preview_sha256 === preview)
      if (!approved || !authorization?.approved || c.pending_proposal?.preview_sha256 !== preview)
        throw new Error('HUMAN_APPROVAL_REQUIRED for this preview')
    }
    const intent = await loadIntent(head)
    const limit = intent?.fields?.max_width_mm?.value
    if (limit != null && model.dimensions_mm[0] > Number(limit) + 0.001) {
      const t = c.parameters.thickness_mm
      const alternative = c.construction_family === 'stepped_6_bay_bookcase'
        ? ' proposed_bay_width_mm=' + Math.floor((limit - 4 * t) / 3) : ''
      throw new Error('MAX_WIDTH_EXCEEDED measured_mm=' + model.dimensions_mm[0] +
        ' max_mm=' + limit + alternative + ' confirmation_required')
    }
    return {
      candidate_id: candidateId, construction_family: c.construction_family,
      parameters: c.parameters, material_assignments: c.material_assignments ?? {},
      engineering_checks: c.engineering_checks ?? [], checks_stale: Boolean(c.checks_stale),
      cmf: graph.cmf_by_part,
      unknowns: extractUnknowns(intent), max_width_mm: limit ?? null,
      // The model is authoritative. A trial on another shape is never a release check.
      dfm: (await loadAllDfmEvidence(head.base)).filter(r =>
        r.revision_id === 'cand:' + candidateId && r.result?.geometry_ref &&
        r.result.geometry_ref === c.geometry_check?.step_sha256).sort((a,b) => a.check_id.localeCompare(b.check_id))
    }
  }
}
