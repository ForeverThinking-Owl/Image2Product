// Generative Construction Loop:
// Understand -> Explore -> Plan -> Construct -> Execute -> Observe -> Evaluate -> Evolve
// AI plans and proposes; deterministic tools construct/compute; independent verifiers evaluate;
// critical choices, requirement conflicts, and unconfirmed engineering parameters pause for user decision.
import { randomUUID } from 'node:crypto'
import { locked } from '../../skills/image2product/scripts/native/journal.mjs'
import {
  buildProductIntent,
  confirmIntentField,
  extractUnknowns,
  nowIso,
  parseModificationRequest
} from './intent.mjs'
import { proposeSteppedCandidates } from './construction.mjs'
import {
  appendWorkLoopEntry,
  deriveLivingProductState,
  listCandidates,
  loadDecisions,
  loadIntent,
  loadMeta,
  saveDecisions,
  saveIntent,
  saveMeta
} from './state.mjs'

export const LOOP_STAGES = Object.freeze([
  'Understand',
  'Explore',
  'Plan',
  'Construct',
  'Execute',
  'Observe',
  'Evaluate',
  'Evolve'
])

export function createGenerativeConstructionLoop({ runtime, runsRoot, agentTools }) {
  if (!runtime || !runsRoot || !agentTools) {
    throw new Error('LOOP_DEPENDENCIES_REQUIRED')
  }
  const { tools } = agentTools

  /**
   * Stage 1-3: Understand -> Explore -> Plan
   * Extracts structured intent, flags blocking UNKNOWNs, creates >=2 parametric candidates,
   * and pauses with structured DecisionRequests when user choice / unconfirmed engineering params are required.
   */
  async function startFromNaturalLanguage({
    project_id,
    natural_language,
    visual_observations = [],
    sketch_notes = [],
    run_id = `run-${randomUUID().slice(0, 8)}`
  }) {
    const trace = []

    // 1. Understand
    const intent = await locked(runsRoot, project_id, async head => {
      const existing = await loadIntent(head)
      const built = buildProductIntent({
        natural_language,
        visual_observations,
        sketch_notes,
        existing_intent: existing,
        source_ref: `nl:${run_id}`
      })
      await saveIntent(head, built)
      await appendWorkLoopEntry(head, {
        run_id,
        stage: 'Understand',
        intent_version: built.intent_version,
        unknowns: extractUnknowns(built).map(u => u.field),
        outcome: 'INTENT_EXTRACTED'
      })
      return built
    })
    trace.push({ stage: 'Understand', intent_version: intent.intent_version, unknowns: extractUnknowns(intent).length })

    // 2. Explore (propose >=2 distinct parametric candidates without touching HEAD)
    const proposals = proposeSteppedCandidates(intent)
    const createdCandidates = []
    for (const [idx, prop] of proposals.entries()) {
      const res = await tools.create_candidate({
        project_id,
        request_id: `${run_id}-cand-${idx + 1}`,
        candidate_id: `opt-${idx + 1}`,
        label: prop.label,
        summary: prop.summary,
        tradeoffs: prop.tradeoffs,
        construction_family: prop.construction_family,
        parameters: prop.parameters,
        activate: idx === 0
      })
      createdCandidates.push(res.candidate)
    }
    trace.push({
      stage: 'Explore',
      candidates: createdCandidates.map(c => ({ id: c.candidate_id, label: c.label }))
    })

    // 3. Plan (open DecisionRequests for blocking unknowns and multi-option selection)
    const pendingDecisions = await locked(runsRoot, project_id, async head => {
      const decisions = await loadDecisions(head)
      const blockingUnknowns = extractUnknowns(intent).filter(u => u.blocking)

      if (blockingUnknowns.length) {
        const decId = `DEC_UNKNOWNS_${run_id}`
        decisions.pending.push({
          decision_id: decId,
          kind: 'CONFIRM_ENGINEERING_PARAMETERS',
          status: 'OPEN',
          question: 'Confirm missing engineering parameters before claiming verified load/deflection compliance.',
          fields: blockingUnknowns.map(u => ({
            field: u.field,
            unit: u.unit,
            why_it_matters: u.why_it_matters
          })),
          created_at: nowIso()
        })
      }

      const optDecId = `DEC_SELECT_OPTION_${run_id}`
      decisions.pending.push({
        decision_id: optDecId,
        kind: 'SELECT_DESIGN_CANDIDATE',
        status: 'OPEN',
        question: 'Choose which stepped 6-bay bookcase candidate to construct and verify.',
        options: createdCandidates.map(c => ({
          candidate_id: c.candidate_id,
          label: c.label,
          summary: c.summary,
          tradeoffs: c.tradeoffs,
          envelope_mm: c.compiled_summary.envelope_mm
        })),
        created_at: nowIso()
      })

      await saveDecisions(head, decisions)
      await appendWorkLoopEntry(head, {
        run_id,
        stage: 'Plan',
        opened_decisions: decisions.pending.filter(d => d.status === 'OPEN').map(d => d.decision_id),
        outcome: 'AWAITING_USER_DECISION'
      })
      return decisions.pending.filter(d => d.status === 'OPEN')
    })
    trace.push({ stage: 'Plan', pending_decisions: pendingDecisions.map(d => d.decision_id) })

    const state = await deriveLivingProductState(runsRoot, project_id)
    return {
      ok: true,
      run_id,
      stop_reason: 'AWAITING_DECISION',
      trace,
      pending_decisions: pendingDecisions,
      state
    }
  }

  /**
   * Records explicit user decisions (option selection + confirmed engineering parameters),
   * then executes Stage 4-7: Construct -> Execute -> Observe -> Evaluate.
   */
  async function confirmAndConstruct({
    project_id,
    selected_candidate_id,
    confirmed_parameters = {},
    actor = 'user',
    approve_commit = false,
    start_workspace = false,
    run_id = `run-${randomUUID().slice(0, 8)}`
  }) {
    const trace = []

    // Record explicit user decisions & promote confirmed parameters to USER_CONFIRMED
    await locked(runsRoot, project_id, async head => {
      const intent = await loadIntent(head)
      if (intent) {
        for (const [k, v] of Object.entries(confirmed_parameters)) {
          if (intent.fields[k]) {
            intent.fields[k] = confirmIntentField(intent.fields[k], { value: v, actor, source: 'decision_record' })
          }
        }
        intent.intent_version += 1
        intent.updated_at = nowIso()
        await saveIntent(head, intent)
      }

      const meta = await loadMeta(head)
      await saveMeta(head, { ...meta, active_candidate_id: selected_candidate_id })

      const decisions = await loadDecisions(head)
      for (const d of decisions.pending) {
        if (d.status === 'OPEN' && ['SELECT_DESIGN_CANDIDATE', 'CONFIRM_ENGINEERING_PARAMETERS'].includes(d.kind)) {
          d.status = 'ANSWERED'
          d.answered_at = nowIso()
        }
      }
      decisions.records.push({
        record_id: `DEC-${randomUUID().slice(0, 8)}`,
        kind: 'DESIGN_DECISION',
        actor,
        selected_candidate_id,
        confirmed_parameters,
        recorded_at: nowIso()
      })
      await saveDecisions(head, decisions)
    })

    // Apply confirmed parameters to selected candidate if any
    if (Object.keys(confirmed_parameters).length) {
      const beforeState = await deriveLivingProductState(runsRoot, project_id)
      await tools.update_parameter({
        project_id,
        candidate_id: selected_candidate_id,
        request_id: `${run_id}-apply-confirmed`,
        expected_revision: beforeState.current_revision.revision,
        expected_revision_sha256: beforeState.current_revision.revision_sha256 ?? '',
        changes: confirmed_parameters,
        user_confirmed: true,
        actor
      })
    }

    // 4. Construct (real OCCT WASM solid generation + verification on candidate)
    const stateBeforeGeom = await deriveLivingProductState(runsRoot, project_id)
    const geomRes = await tools.run_geometry_check({
      project_id,
      candidate_id: selected_candidate_id,
      request_id: `${run_id}-geom`,
      expected_revision: stateBeforeGeom.current_revision.revision,
      expected_revision_sha256: stateBeforeGeom.current_revision.revision_sha256 ?? ''
    })
    trace.push({ stage: 'Construct', geometry_verdict: geomRes.verdict, step_solids: geomRes.geometry.step_solids })

    // 5. Evaluate (engineering checks on candidate BEFORE committing)
    const engRes = await tools.run_engineering_check({
      project_id,
      candidate_id: selected_candidate_id,
      request_id: `${run_id}-eng-pre`,
      expected_revision: stateBeforeGeom.current_revision.revision,
      expected_revision_sha256: stateBeforeGeom.current_revision.revision_sha256 ?? '',
      persist_revision_evidence: false
    })
    trace.push({ stage: 'Evaluate', engineering_status: engRes.overall_status, checks: engRes.checks.length })

    // Propose formal revision (two-phase preview_sha256)
    const propRes = await tools.propose_revision({
      project_id,
      candidate_id: selected_candidate_id,
      request_id: `${run_id}-prop`,
      expected_revision: stateBeforeGeom.current_revision.revision,
      expected_revision_sha256: stateBeforeGeom.current_revision.revision_sha256 ?? ''
    })
    trace.push({ stage: 'Plan', preview_sha256: propRes.preview_sha256, decision_id: propRes.decision_id })

    if (!approve_commit) {
      const state = await deriveLivingProductState(runsRoot, project_id)
      return {
        ok: true,
        run_id,
        stop_reason: 'AWAITING_COMMIT_APPROVAL',
        trace,
        proposal: propRes,
        state
      }
    }

    // 6. Execute (formal immutable DesignRevision commit with explicit human authorization)
    const commitRes = await tools.commit_revision({
      project_id,
      candidate_id: selected_candidate_id,
      request_id: `${run_id}-commit`,
      expected_revision: stateBeforeGeom.current_revision.revision,
      expected_revision_sha256: stateBeforeGeom.current_revision.revision_sha256 ?? '',
      preview_sha256: propRes.preview_sha256,
      authorization: {
        approved: true,
        actor,
        decision_ref: propRes.decision_id,
        note: `User approved committing ${selected_candidate_id}`
      }
    })
    if (!commitRes.ok) return commitRes
    trace.push({ stage: 'Execute', revision: commitRes.revision, revision_sha256: commitRes.revision_sha256 })

    // Record revision-bound evidence slot on committed revision so future edits prove invalidation
    const revEngRes = await tools.run_engineering_check({
      project_id,
      candidate_id: selected_candidate_id,
      request_id: `${run_id}-eng-post`,
      expected_revision: commitRes.revision,
      expected_revision_sha256: commitRes.revision_sha256,
      persist_revision_evidence: true
    })

    // 7. Observe (real render_view + optional live workspace URL -> ProductVisualInterface)
    const viewRes = await tools.render_view({
      project_id,
      part_id: 'BK',
      view_preset: 'isometric',
      start_workspace,
      expected_revision: commitRes.revision,
      expected_revision_sha256: commitRes.revision_sha256
    })
    trace.push({
      stage: 'Observe',
      has_rendered_png: viewRes.has_rendered_png,
      workspace_url: viewRes.workspace_url
    })

    const state = await deriveLivingProductState(runsRoot, project_id)
    return {
      ok: true,
      run_id,
      stop_reason: revEngRes.overall_status === 'PASS' ? 'CONSTRUCTED_AND_VERIFIED' : 'PROTOTYPE_COMMITTED',
      trace,
      commit: commitRes,
      engineering: revEngRes,
      visual: viewRes,
      state
    }
  }

  /**
   * Stage 8: Evolve — accepts natural-language modification, mutates candidate,
   * re-constructs real geometry, re-verifies engineering checks, proposes & commits
   * a new immutable DesignRevision, and verifies prior revision evidence invalidation.
   */
  async function evolveFromNaturalLanguage({
    project_id,
    natural_language_edit,
    actor = 'user',
    approve_commit = false,
    start_workspace = false,
    expected_candidate_id = null, guard = {},
    run_id = `evolve-${randomUUID().slice(0, 8)}`
  }) {
    const trace = []
    const beforeState = await deriveLivingProductState(runsRoot, project_id)
    const candidateId = beforeState.active_candidate?.candidate_id
    if (!candidateId) throw new Error('NO_ACTIVE_CANDIDATE_TO_EVOLVE')
    if (expected_candidate_id && expected_candidate_id !== candidateId) throw new Error('STALE_CANDIDATE')
    let version = { expected_draft_seq: guard.expected_draft_seq, expected_draft_digest: guard.expected_draft_digest }

    const parsed = parseModificationRequest(natural_language_edit)
    if (!Object.keys(parsed.changes).length && !parsed.material_id) {
      throw new Error('NO_ACTIONABLE_MODIFICATION_PARSED')
    }
    trace.push({ stage: 'Evolve', parsed: parsed.summary })

    const baseRev = beforeState.current_revision.revision
    const baseSha = beforeState.current_revision.revision_sha256 ?? ''

    if (parsed.material_id) {
      const assigned = await tools.assign_material({
        ...version, project_id,
        candidate_id: candidateId,
        request_id: `${run_id}-mat`,
        expected_revision: baseRev,
        expected_revision_sha256: baseSha,
        material_id: parsed.material_id
      })
      version = { expected_draft_seq: assigned.draft_seq, expected_draft_digest: assigned.draft_digest }
    }

    const nonMaterialChanges = { ...parsed.changes }
    if (parsed.material_id) delete nonMaterialChanges.thickness_mm
    if (Object.keys(nonMaterialChanges).length) {
      await tools.update_parameter({
        project_id,
        candidate_id: candidateId,
        request_id: `${run_id}-param`,
        expected_revision: baseRev,
        expected_revision_sha256: baseSha,
        ...version, changes: nonMaterialChanges,
        user_confirmed: true,
        actor
      })
    }

    // Re-construct & verify geometry + engineering on updated candidate
    const geomRes = await tools.run_geometry_check({
      project_id,
      candidate_id: candidateId,
      request_id: `${run_id}-geom`,
      expected_revision: baseRev,
      expected_revision_sha256: baseSha
    })
    trace.push({ stage: 'Construct', geometry_verdict: geomRes.verdict, step_solids: geomRes.geometry.step_solids })

    const engPre = await tools.run_engineering_check({
      project_id,
      candidate_id: candidateId,
      request_id: `${run_id}-eng-pre`,
      expected_revision: baseRev,
      expected_revision_sha256: baseSha,
      persist_revision_evidence: false
    })
    trace.push({ stage: 'Evaluate', engineering_status: engPre.overall_status })

    const propRes = await tools.propose_revision({
      project_id,
      candidate_id: candidateId,
      request_id: `${run_id}-prop`,
      expected_revision: baseRev,
      expected_revision_sha256: baseSha
    })
    trace.push({ stage: 'Plan', preview_sha256: propRes.preview_sha256 })

    if (!approve_commit) {
      const state = await deriveLivingProductState(runsRoot, project_id)
      return { ok: true, run_id, stop_reason: 'AWAITING_COMMIT_APPROVAL', trace, proposal: propRes, state }
    }

    const commitRes = await tools.commit_revision({
      project_id,
      candidate_id: candidateId,
      request_id: `${run_id}-commit`,
      expected_revision: baseRev,
      expected_revision_sha256: baseSha,
      preview_sha256: propRes.preview_sha256,
      authorization: {
        approved: true,
        actor,
        decision_ref: propRes.decision_id,
        note: `User approved evolution: ${natural_language_edit}`
      }
    })
    if (!commitRes.ok) return commitRes
    trace.push({
      stage: 'Execute',
      new_revision: commitRes.revision,
      invalidated: commitRes.invalidated
    })

    // Check state immediately AFTER commit (before new revision evidence is saved)
    // to prove prior revision evidence is explicitly marked INVALIDATED_BY_NEW_REVISION.
    const postCommitStateBeforeReverify = await deriveLivingProductState(runsRoot, project_id)

    // Re-record fresh evidence bound to the NEW revision
    const engPost = await tools.run_engineering_check({
      project_id,
      candidate_id: candidateId,
      request_id: `${run_id}-eng-post`,
      expected_revision: commitRes.revision,
      expected_revision_sha256: commitRes.revision_sha256,
      persist_revision_evidence: true
    })

    const viewRes = await tools.render_view({
      project_id,
      part_id: 'H1',
      view_preset: 'isometric',
      start_workspace,
      expected_revision: commitRes.revision,
      expected_revision_sha256: commitRes.revision_sha256
    })
    trace.push({ stage: 'Observe', workspace_url: viewRes.workspace_url, has_rendered_png: viewRes.has_rendered_png })

    const finalState = await deriveLivingProductState(runsRoot, project_id)
    return {
      ok: true,
      run_id,
      stop_reason: engPost.overall_status === 'PASS' ? 'EVOLVED_AND_VERIFIED' : 'PROTOTYPE_COMMITTED',
      trace,
      commit: commitRes,
      prior_evidence_invalidation: postCommitStateBeforeReverify.verification_status.evidence_lifecycle,
      fresh_engineering: engPost,
      visual: viewRes,
      state: finalState
    }
  }

  return {
    stages: LOOP_STAGES,
    startFromNaturalLanguage,
    confirmAndConstruct,
    evolveFromNaturalLanguage
  }
}
