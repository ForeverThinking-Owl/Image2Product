// Phase 1 End-to-End Verification: AI-Native Product Creation Loop on a real parametric
// stepped 6-bay bookcase (3-2-1 staircase bays) reusing existing OCCT WASM, journal,
// store, dispatch, observe, and loopback web workspace.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRuntime } from '../skills/image2product/scripts/runtime.mjs'
import {
  createProductAgentTools,
  createGenerativeConstructionLoop,
  deriveLivingProductState,
  validateSelectionNotStale,
  THREE_JS_VIEWER_AUDIT
} from '../packages/ai-native/index.mjs'

const home = mkdtempSync(join(tmpdir(), 'i2p-ai-native-p1-'))
let agentTools = null

try {
  const runtime = await createRuntime({
    probe: true,
    env: { ...process.env, I2P_HOME: home, I2P_LOCAL_WEB: '0', I2P_OFFLINE: '1' }
  })

  agentTools = createProductAgentTools({ runtime, runsRoot: runtime.paths.runs })
  const { tools } = agentTools
  const loop = createGenerativeConstructionLoop({ runtime, runsRoot: runtime.paths.runs, agentTools })

  // 0. Capability inspection (real 36 local methods + OCCT + catalog + visual audit)
  const caps = await tools.inspect_product_capabilities()
  assert.equal(caps.ok, true)
  assert.equal(caps.local_methods_count, 36)
  assert.ok(caps.catalog_materials.some(m => m.id === 'METSA_BIRCH_18'))
  assert.ok(caps.catalog_materials.some(m => m.id === 'METSA_BIRCH_21'))
  assert.equal(caps.visual_audit.three_version_pinned, THREE_JS_VIEWER_AUDIT.three_version_pinned)
  assert.equal(agentTools.list().length, 12)

  // Start an isolated project via existing runtime tool
  const started = await runtime.call('i2p_project_start', {
    brief: 'Stepped 6-bay bookcase beside desk for 32 cm binders',
    source_type: 'simulation',
    request_id: 'p1-e2e-start'
  })
  assert.equal(started.ok, true)
  const project_id = started.project_id

  // 1-4. Understand -> Explore -> Plan from natural language + visual observation
  const phaseA = await loop.startFromNaturalLanguage({
    project_id,
    natural_language: '帮我设计一个阶梯六格书架，放在书桌旁，能竖放 32 cm 高的文件夹，总宽不超过 960 mm，深度 300 mm，用 18 mm 桦木多层板。',
    visual_observations: [
      {
        field: 'silhouette_style',
        value: 'staircase_3_2_1_open_front',
        source: 'reference_photo:stepped_shelf',
        confidence: 0.9,
        scope: 'visual_reference',
        note: 'Observed 3 bottom bays, 2 middle bays, 1 top bay with stepped back panel'
      }
    ],
    run_id: 'run1'
  })
  assert.equal(phaseA.ok, true)
  assert.equal(phaseA.stop_reason, 'AWAITING_DECISION')

  // Verify exploration stayed strictly separate from formal DesignRevision
  assert.equal(phaseA.state.current_revision.revision, 0)
  assert.equal(phaseA.state.current_revision.revision_sha256, null)
  assert.equal(phaseA.state.candidate_count, 2)

  // Verify strict epistemic separation: USER_STATED / VISUALLY_OBSERVED / AI_PROPOSED / UNKNOWN
  const f = phaseA.state.user_intent.fields
  assert.equal(f.target_item_height_mm.status, 'USER_STATED')
  assert.equal(f.target_item_height_mm.value, 320)
  assert.equal(f.depth_mm.status, 'USER_STATED')
  assert.equal(f.depth_mm.value, 300)
  assert.equal(f.thickness_mm.status, 'USER_STATED')
  assert.equal(f.thickness_mm.value, 18)
  assert.equal(f.material_preference.status, 'USER_STATED')
  assert.equal(f.material_preference.value, 'METSA_BIRCH_18')
  assert.equal(f.silhouette_style.status, 'VISUALLY_OBSERVED')
  assert.equal(f.bay_height_mm.status, 'AI_PROPOSED')
  assert.equal(f.shelf_load_N.status, 'UNKNOWN')
  assert.equal(f.deflection_limit_mm.status, 'UNKNOWN')

  // AI_PROPOSED must NEVER appear in confirmed_requirements
  assert.equal(Object.hasOwn(phaseA.state.confirmed_requirements, 'bay_height_mm'), false)
  assert.equal(Object.hasOwn(phaseA.state.confirmed_requirements, 'bay_width_mm'), false)
  assert.equal(Object.hasOwn(phaseA.state.confirmed_requirements, 'target_item_height_mm'), true)
  assert.ok(phaseA.state.unknowns.some(u => u.field === 'shelf_load_N' && u.blocking))
  assert.ok(phaseA.state.unknowns.some(u => u.field === 'deflection_limit_mm' && u.blocking))
  assert.equal(phaseA.pending_decisions.length, 2)

  // Verify unconfirmed load/deflection engineering check explicitly reports INCOMPLETE (not PASS)
  const preConfirmEng = await tools.run_engineering_check({
    project_id,
    candidate_id: 'opt-1',
    request_id: 'pre-confirm-eng',
    expected_revision: 0,
    expected_revision_sha256: ''
  })
  assert.equal(preConfirmEng.overall_status, 'INCOMPLETE')
  assert.ok(preConfirmEng.checks.some(c => c.algorithm === 'engineering.shelf_beam' && c.status === 'INCOMPLETE'))

  // Verify idempotency replay and conflict guard
  const replayedEng = await tools.run_engineering_check({
    project_id,
    candidate_id: 'opt-1',
    request_id: 'pre-confirm-eng',
    expected_revision: 0,
    expected_revision_sha256: ''
  })
  assert.equal(replayedEng.replayed, true)
  await assert.rejects(
    () => tools.run_engineering_check({
      project_id,
      candidate_id: 'opt-2',
      request_id: 'pre-confirm-eng',
      expected_revision: 0,
      expected_revision_sha256: ''
    }),
    /IDEMPOTENCY_CONFLICT/
  )

  // 5-7. Confirm candidate opt-1 + missing engineering parameters, construct real OCCT WASM geometry,
  // run geometry & engineering checks, and propose R1 (pause before commit to verify negative approval guards)
  const proposedR1 = await loop.confirmAndConstruct({
    project_id,
    selected_candidate_id: 'opt-1',
    confirmed_parameters: { shelf_load_N: 100, deflection_limit_mm: 2.0 },
    actor: 'test_engineer',
    approve_commit: false,
    run_id: 'run2'
  })
  assert.equal(proposedR1.stop_reason, 'AWAITING_COMMIT_APPROVAL')
  assert.equal(proposedR1.state.current_revision.revision, 0) // Still not committed!
  assert.equal(proposedR1.state.user_intent.fields.shelf_load_N.status, 'USER_CONFIRMED')
  assert.equal(proposedR1.state.user_intent.fields.deflection_limit_mm.status, 'USER_CONFIRMED')
  assert.equal(proposedR1.state.verification_status.active_candidate_geometry, 'PASS')
  assert.equal(proposedR1.state.verification_status.active_candidate_engineering, 'PASS_WITHIN_ASSUMPTIONS')

  // Negative policy checks on commit_revision
  await assert.rejects(
    () => tools.commit_revision({
      project_id,
      candidate_id: 'opt-1',
      request_id: 'bad-commit-no-auth',
      expected_revision: 0,
      expected_revision_sha256: '',
      preview_sha256: proposedR1.proposal.preview_sha256
    }),
    /HUMAN_APPROVAL_REQUIRED/
  )
  await assert.rejects(
    () => tools.commit_revision({
      project_id,
      candidate_id: 'opt-1',
      request_id: 'bad-commit-ai-self',
      expected_revision: 0,
      expected_revision_sha256: '',
      preview_sha256: proposedR1.proposal.preview_sha256,
      authorization: { approved: true, actor: 'ai_agent', decision_ref: proposedR1.proposal.decision_id }
    }),
    /AI_SELF_APPROVAL_FORBIDDEN/
  )

  // Inspect a real stepped back panel on candidate before commit
  const candPart = await tools.inspect_part({ project_id, part_id: 'BK', candidate_id: 'opt-1' })
  assert.equal(candPart.part.role, 'BACK')
  assert.equal(candPart.part.outline_points, 8)
  assert.ok(candPart.part.drill_count >= 9)

  // 8. Commit Revision 1 with explicit human approval + record revision-bound evidence + render_view
  const commitR1 = await tools.commit_revision({
    project_id,
    candidate_id: 'opt-1',
    request_id: 'commit-r1',
    expected_revision: 0,
    expected_revision_sha256: '',
    preview_sha256: proposedR1.proposal.preview_sha256,
    authorization: {
      approved: true,
      actor: 'test_engineer',
      decision_ref: proposedR1.proposal.decision_id,
      note: 'Approved R1 stepped 6-bay bookcase'
    }
  })
  assert.equal(commitR1.ok, true)
  assert.equal(commitR1.revision, 1)
  const r1Sha = commitR1.revision_sha256

  // Save real revision-bound evidence on R1
  const r1Eng = await tools.run_engineering_check({
    project_id,
    candidate_id: 'opt-1',
    request_id: 'r1-eng-record',
    expected_revision: 1,
    expected_revision_sha256: r1Sha,
    persist_revision_evidence: true
  })
  assert.equal(r1Eng.overall_status, 'PASS')
  assert.equal(r1Eng.recorded_evidence_slots.length, 1)
  assert.equal(r1Eng.recorded_evidence_slots[0].revision_sha256, r1Sha)

  // Render real preview + live loopback workspace URL via ProductVisualInterface
  const r1View = await tools.render_view({
    project_id,
    part_id: 'BK',
    view_preset: 'isometric',
    start_workspace: true,
    expected_revision: 1,
    expected_revision_sha256: r1Sha
  })
  assert.equal(r1View.ok, true)
  assert.equal(r1View.has_rendered_png, true)
  assert.ok(r1View.workspace_url.startsWith('http://127.0.0.1:'))
  assert.equal(r1View.visual_interface.schema_version, 'i2p-visual-interface/1.0')
  assert.equal(r1View.visual_interface.part_id, 'BK')
  assert.equal(r1View.visual_interface.visual_representation.part_count, 14)

  // Verify live loopback workspace responds 200 OK for the committed stepped bookcase
  const wsRes = await fetch(r1View.workspace_url + 'health')
  assert.equal(wsRes.status, 200)

  // Inspect committed part via journal.mjs:detail
  const rev1Part = await tools.inspect_part({ project_id, part_id: 'H1' })
  assert.equal(rev1Part.source, 'committed_revision')
  assert.equal(rev1Part.revision, 1)

  // 9-11. Natural-language modification -> new Revision 2 + verify old R1 evidence invalidation
  const evolved = await loop.evolveFromNaturalLanguage({
    project_id,
    natural_language_edit: '把每格净高加到 350 mm，每格净宽改为 292 mm，换成 21 mm 桦木多层板',
    actor: 'test_engineer',
    approve_commit: true,
    start_workspace: true,
    run_id: 'evolve1'
  })
  assert.equal(evolved.ok, true)
  assert.equal(evolved.stop_reason, 'EVOLVED_AND_VERIFIED')
  assert.equal(evolved.commit.revision, 2)
  const r2Sha = evolved.commit.revision_sha256
  assert.notEqual(r2Sha, r1Sha)

  // Verify stale revision guard rejects R1 after R2 commit
  await assert.rejects(
    () => tools.update_parameter({
      project_id,
      candidate_id: 'opt-1',
      request_id: 'stale-edit',
      expected_revision: 1,
      expected_revision_sha256: r1Sha,
      changes: { depth_mm: 320 }
    }),
    /STALE_REVISION/
  )

  // Verify stale visual selection from R1 is rejected against R2
  const stalePickCheck = validateSelectionNotStale(r1View.visual_interface, r2Sha)
  assert.equal(stalePickCheck.valid, false)
  assert.equal(stalePickCheck.error, 'STALE_VISUAL_SELECTION')

  // Verify old R1 evidence was explicitly marked INVALIDATED_BY_NEW_REVISION before R2 re-verification
  assert.equal(evolved.prior_evidence_invalidation.prior_revision, 1)
  assert.equal(evolved.prior_evidence_invalidation.prior_revision_sha256, r1Sha)
  assert.deepEqual(evolved.prior_evidence_invalidation.invalidated_categories, ['evidence', 'picks', 'drawings', 'approval'])
  assert.equal(evolved.prior_evidence_invalidation.prior_evidence_slots.length, 1)
  assert.equal(evolved.prior_evidence_invalidation.prior_evidence_slots[0].validity, 'INVALIDATED_BY_NEW_REVISION')
  assert.equal(evolved.prior_evidence_invalidation.current_revision_evidence_slots.length, 0)

  // Verify fresh R2 evidence is now recorded and bound to R2
  assert.equal(evolved.state.verification_status.evidence_lifecycle.current_revision_evidence_slots.length, 1)
  assert.equal(evolved.state.verification_status.evidence_lifecycle.current_revision_evidence_slots[0].revision_sha256, r2Sha)
  assert.equal(evolved.state.material_assignments.default_material_id, 'METSA_BIRCH_21')
  assert.equal(evolved.state.material_assignments.thickness_mm, 21)

  // Verify existing store.mjs snapshotAudit still passes 100% cleanly across R1 & R2!
  const auditRes = await runtime.call('i2p_project_continue', {
    project_id,
    expected_revision: 2,
    expected_revision_sha256: r2Sha,
    reply: 'audit'
  })
  assert.equal(auditRes.ok, true)
  assert.equal(auditRes.schema_version, 'i2p-snapshot-audit/1')
  assert.equal(auditRes.history.length, 2)

  // 12. Cold-start reopen & recover LivingProductState from disk using a fresh runtime instance
  const freshRuntime = await createRuntime({
    probe: true,
    env: { ...process.env, I2P_HOME: home, I2P_LOCAL_WEB: '0', I2P_OFFLINE: '1' }
  })
  const recovered = await deriveLivingProductState(freshRuntime.paths.runs, project_id)

  // Verify all 13 required LivingProductState fields and exact state_digest match
  for (const field of [
    'product_id',
    'current_revision',
    'active_candidate',
    'user_intent',
    'confirmed_requirements',
    'proposed_parameters',
    'product_structure',
    'material_assignments',
    'known_issues',
    'unknowns',
    'verification_status',
    'pending_decisions',
    'next_actions'
  ]) {
    assert.ok(Object.hasOwn(recovered, field), `Missing LivingProductState field: ${field}`)
  }
  assert.equal(recovered.state_digest, evolved.state.state_digest)
  assert.equal(recovered.current_revision.revision, 2)
  assert.equal(recovered.current_revision.revision_sha256, r2Sha)
  assert.equal(recovered.product_structure.committed.part_ids.length, 14)
  assert.equal(recovered.decision_records.length, 3)

  console.log(JSON.stringify({
    ok: true,
    test: 'ai-native-phase1-stepped-bookcase-e2e',
    project_id,
    r1: { revision: 1, sha256: r1Sha, dimensions_mm: commitR1.dimensions_mm },
    r2: { revision: 2, sha256: r2Sha, dimensions_mm: evolved.commit.dimensions_mm, material: 'METSA_BIRCH_21' },
    parts: recovered.product_structure.committed.part_ids.length,
    bays: 6,
    candidates_explored: recovered.candidate_count,
    r1_evidence_invalidated: true,
    r2_evidence_reverified: true,
    snapshot_audit_revisions: auditRes.history.length,
    cold_start_digest_match: recovered.state_digest === evolved.state.state_digest,
    visual_interface_schema: evolved.visual.visual_interface.schema_version,
    production_release: recovered.verification_status.production_release
  }))
} finally {
  if (agentTools) await agentTools.closeWorkspace()
  rmSync(home, { recursive: true, force: true })
}
