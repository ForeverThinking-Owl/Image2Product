import { dimensionLimits } from './intent.mjs'
import { extractPartManufacturingSpecs } from './compile.mjs'
// Derived Product Working State (LivingProductState) backed by immutable DesignRevision
// records (store.mjs / journal.mjs) plus non-invasive exploration sidecar (.image2product/ai-native/).
import { advanceDraft,computeDraftDigest,validatePins } from './local-edit.mjs'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, unlink, writeFile, appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readHistory } from './store.mjs'
import { describe, locked, digest, bytesAt } from './journal.mjs'
import {
  extractConfirmedRequirements,
  extractProposedParameters,
  extractUnknowns,
  nowIso,
  stableHash
} from './intent.mjs'
import { loadAllDfmEvidence, evaluateSelectiveEvidenceValidity } from '../engineering/dfm-evidence.mjs'

export const LIVING_PRODUCT_SCHEMA = 'i2p-living-product/2'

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

export async function saveDraft(head,candidate,{invalidateGeometry=false,invalidateEngineering=true}={}){
  if (invalidateGeometry) candidate.geometry_check=null
  if (invalidateEngineering) {
    candidate.engineering_checks=[]
    candidate.checks_stale=true
  }
  advanceDraft(candidate)
  candidate.updated_at=nowIso()
  return saveCandidate(head,candidate)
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

// Idempotent repair of sidecar metadata from an already published human-approved
// immutable revision. Caller holds the project writer lock; never advances HEAD.
export async function reconcileCommit(head,item,candidate,decisions) {
  const {row,pin}=item,approval=row.approval
  if(!approval?.approved||approval.actor!=='workspace_user')return
  if(head.doc.head===pin&&candidate?.candidate_id===approval.candidate_id&&
      candidate.pending_proposal?.preview_sha256===row.preview_sha256&&
      candidate.draft_seq===approval.draft_seq&&computeDraftDigest(candidate)===approval.draft_digest){
    candidate.status='COMMITTED'
    candidate.committed_revision=row.revision
    candidate.committed_revision_sha256=pin
    candidate.pending_proposal=null
    candidate.last_local_failure=null
    candidate.updated_at=nowIso()
    await saveCandidate(head,candidate)
  }
  if(decisions.records.some(r=>r.revision_sha256===pin&&r.decision_ref===approval.decision_ref))return
  for(const d of decisions.pending){
    if(d.decision_id===approval.decision_ref&&d.preview_sha256===row.preview_sha256){
      d.status='ANSWERED';d.answered_at=nowIso()
    }
  }
  decisions.records.push({record_id:'APR-'+pin,kind:'APPROVAL_RECORD',decision_ref:approval.decision_ref,
    actor:approval.actor,approved:true,revision:row.revision,revision_sha256:pin,
    preview_sha256:row.preview_sha256,recorded_at:row.created})
  await saveDecisions(head,decisions)
  await appendWorkLoopEntry(head,{stage:'Execute',tool:'commit_revision',request_id:row.request_id,
    candidate_id:approval.candidate_id,new_revision:row.revision,new_revision_sha256:pin,outcome:'REVISION_COMMITTED'})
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

export async function readIdempotentResult(head,toolName,requestId,inputPayload,table) {
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9._:-]{3,96}$/.test(requestId))
    throw Error('VALID_REQUEST_ID_REQUIRED')
  const key=`${toolName}:${requestId}`
  const prior=(table??await loadIdempotency(head))[key]
  if(!prior)return null
  if(prior.input_sha256!==stableHash(inputPayload))throw Error('IDEMPOTENCY_CONFLICT '+key)
  return {...prior.result,replayed:true}
}
export async function checkOrRecordIdempotency(head, toolName, requestId, inputPayload, executor) {
  const table=await loadIdempotency(head)
  const replay=await readIdempotentResult(head,toolName,requestId,inputPayload,table)
  if(replay)return replay
  const key=`${toolName}:${requestId}`, inputSha=stableHash(inputPayload)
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
    const {id,...body}=rec??{}
    if(body.revision_sha256!==revisionSha||digest(body)!==id)throw Error('INVALID_EVIDENCE')
    {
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
 * Derives LivingProductState from (reconciling published approval receipts if needed):
 *   1. Formal immutable DesignRevision store (store.mjs / journal.mjs / evidence)
 *   2. Active exploration candidates (candidates/*.json)
 *   3. Structured ProductIntent, decisions, visual interface state, and recent workloop entries.
 * Never mutates HEAD or treats temporary exploration as an official DesignRevision.
 */
export async function deriveLivingProductState(runsRoot, projectId) {
  return locked(runsRoot, projectId, async head => {
    const history = await readHistory(head)
    const formal = await describe(head, false, history)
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

    if(history[0]?.row.approval)
      await reconcileCommit(head,history[0],candidates.find(c=>c.candidate_id===history[0].row.approval.candidate_id),decisions)

    // Also inspect prior revision evidence to explicitly surface evidence invalidation on revision changes
    const priorRow = history[1] ?? null
    const priorEvidence = priorRow ? await listRevisionEvidenceSlots(head, priorRow.pin) : []

    const activeCandidate =
      candidates.find(c => c.candidate_id === meta.active_candidate_id) ??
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
          joint_count: Object.keys(formal.inputs?.connections ?? {}).length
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

    const material_assignments = activeCandidate?.material_assignments ?? {}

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
      formal_review_blockers: formal.blockers ?? [],
      production_release: 'NONE'
    }

    const pending_decisions = (decisions.pending ?? []).filter(d => d.status === 'OPEN' &&
      (d.kind!=='COMMIT_REVISION_APPROVAL' || candidates.some(c=>c.candidate_id===d.candidate_id &&
        c.pending_proposal?.preview_sha256===d.preview_sha256 && c.pending_proposal?.expected_revision===currentRevNum)))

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
            base_revision: activeCandidate.base_revision,
            base_revision_sha256: activeCandidate.base_revision_sha256,
            checks_stale: Boolean(activeCandidate.checks_stale),
            pending_preview_sha256: activeCandidate.pending_proposal?.preview_sha256 ?? null,
            dimension_limits:activeCandidate.dimension_limits,
            pinned_parameters:activeCandidate.pinned_parameters,
            draft_seq: activeCandidate.draft_seq ?? 0,
            draft_digest: computeDraftDigest(activeCandidate),
            committed_revision_sha256: activeCandidate.committed_revision_sha256 ?? null,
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
      workspace_messages: meta.workspace_messages ?? [],
      history: history.map(({row,pin})=>({revision:row.revision,revision_sha256:pin})),
      visual_interface: visualState?.revision_id?.revision_sha256===currentRevSha ? visualState : null,
      recent_operations: recentOps,
    }

    const state_digest = createHash('sha256').update(JSON.stringify(core)).digest('hex')
    const committed = history[0] && activeCandidate?.status==='COMMITTED' && activeCandidate.committed_revision_sha256===currentRevSha
    const frozen = committed ? JSON.parse(await bytesAt(history[0],'design/delivery.json')) : null
    const report = committed ? JSON.parse(await bytesAt(history[0],'outputs/geometry.json')) : null
    return { candidate: activeCandidate, frozen, report, pendingLimits:meta.pending_limits?.review, history, state:{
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
    }}
  })
}

// Only immutable, relevant facts may cross the preview/commit boundary.
// Session timestamps, mutable status and pending approvals must not affect it.
export function captureDelivery(candidateId, authorization, preview) {
  return async (head, model) => {
    const c = await loadCandidate(head, candidateId)
    const { compileDesign } = await import('./compile.mjs')
    const graph = compileDesign(c.parameters)
    const { assertAssemblySupported } = await import('../engineering/part-cache.mjs')
    assertAssemblySupported(graph)
    if (preview) {
      const decisions = await loadDecisions(head)
      const approved = decisions.pending.some(d => d.status === 'OPEN' &&
        d.kind === 'COMMIT_REVISION_APPROVAL' && d.candidate_id === candidateId &&
        d.decision_id === authorization?.decision_ref && d.preview_sha256 === preview)
      if (c.pending_proposal?.draft_digest!==computeDraftDigest(c) ||
          c.pending_proposal?.draft_seq!==(c.draft_seq??0) || (await loadMeta(head)).active_candidate_id!==candidateId)
        throw Error('STALE_DRAFT_CONFLICT')
      if (!approved || !authorization?.approved || c.pending_proposal?.preview_sha256 !== preview)
        throw new Error('HUMAN_APPROVAL_REQUIRED for this preview')
    }
    const intent = await loadIntent(head)
    const limits=dimensionLimits(intent)
    const violation=validatePins({...c,dimension_limits:limits},{envelope_mm:model.dimensions_mm})
    if (violation) throw Error(violation.error+' '+violation.key)
    const specs=extractPartManufacturingSpecs(graph,{product_id:head.doc.project_id,
      revision_id:'cand:'+candidateId,geometry_ref:c.geometry_check?.step_sha256??null,
      part_overrides:c.part_manufacturing_overrides??{}}).parts
    const records=(await loadAllDfmEvidence(head.base)).filter(r=>r.revision_id==='cand:'+candidateId &&
      r.result?.geometry_ref && r.result.geometry_ref===c.geometry_check?.step_sha256)
    const dfm=evaluateSelectiveEvidenceValidity(records,specs).records
      .filter(r=>r.validity==='VALID' && r.material_id===specs[r.part_id]?.material_id).sort((a,b)=>a.check_id.localeCompare(b.check_id))
    return {
      draft_seq:c.draft_seq??0,draft_digest:computeDraftDigest(c),
      candidate_id: candidateId,
      parameters: c.parameters, material_assignments: c.material_assignments ?? {},
      engineering_checks: c.engineering_checks ?? [], checks_stale: Boolean(c.checks_stale),
      references:(intent?.media_attachments??[]).map(({stored_name,sha256})=>({stored_name,sha256})),
      cmf: graph.cmf_by_part,
      declaration:{display_name:graph.display_name,body_envelope_mm:graph.body_envelope_mm,
        interfaces:graph.interfaces,datums:graph.datums,tolerances:graph.tolerances,extra_metrics:graph.extra_metrics},

      unknowns: extractUnknowns(intent), dimension_limits:limits, manufacturing_specs:specs, dfm
    }
  }
}
