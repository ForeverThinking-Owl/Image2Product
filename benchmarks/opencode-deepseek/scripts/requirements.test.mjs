// Offline regression tests for Requirement Fidelity scoring, dimension semantics,
// continuous requirement preservation, hard MUST gate, and process lifecycle guards.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { REPO_ROOT } from './lib/config-builder.mjs'
import { buildDefaultTaskRequirements, evaluateRequirementFidelity } from './lib/requirements.mjs'
import { runOpenCodeCommand } from './run-benchmark.mjs'

const RESULTS_ROOT = resolve(REPO_ROOT, 'test-results', 'opencode-deepseek')

// 1. T3 Arm A default dimension omission (116x196 instead of user-requested 110x190) -> MUST FAIL
test('Regression 1: T3 Arm A default dimension omission fails MUST hard gate despite 100/100 geometry', () => {
  const candPath = join(
    RESULTS_ROOT,
    'run-2026-12-25T13-50-02/isolated-i2p-home/db-arm-A/Workspace/Projects/8a024e7dbe97d501cce443458b593648/.image2product/ai-native/candidates/opt-1.json'
  )
  const cand = existsSync(candPath)
    ? JSON.parse(readFileSync(candPath, 'utf8'))
    : { parameters: { diameter_mm: 116, height_mm: 196, material_id: 'AL_6061_ANODIZED' }, geometry_check: { bounds_mm: [116, 117.92, 206.3] } }
  const state = {
    current_revision: { revision: 1, revision_sha256: '2e4cbd0a5074' },
    dfm_evidence_validity: { records: [{ part_id: 'HOUSING_SHELL', process_id: 'injection_molding', status: 'PASS', validity: 'VALID' }] }
  }
  const res = evaluateRequirementFidelity({
    requirements: buildDefaultTaskRequirements({ id: 'T3_hard_dfm_defect_diagnosis_and_fix' }),
    state,
    candidate: cand,
    delivery: { pdf_exists: true, step_exists: true, step_iso_header: true, audit_verified: true, revision: 1 }
  })
  assert.equal(res.hard_gate_failed, true, 'T3 Arm A MUST fail hard gate when body dims are 116x196 instead of 110x190')
  assert.equal(res.must_all_pass, false)
  assert.ok(res.unsatisfied.some(u => u.requirement_id === 'REQ_T3_HEIGHT' && u.measured_value === 196))
  assert.ok(res.unsatisfied.some(u => u.requirement_id === 'REQ_T3_DIAMETER' && u.measured_value === 116))
  assert.ok(res.score_0_100 < 70, `Expected penalized score, got ${res.score_0_100}`)
})

// 2. T3 Arm B nominal dimension (110x190) vs overall bounding box [110, 111.95, 200.3]
test('Regression 2: T3 Arm B passes nominal body dims but explicitly distinguishes overall envelope & logs ambiguity', () => {
  const candPath = join(
    RESULTS_ROOT,
    'run-2026-12-25T13-56-25/isolated-i2p-home/db-arm-B/Workspace/Projects/eddce42ee675903a111fe7d313926f68/.image2product/ai-native/candidates/opt-1.json'
  )
  const cand = existsSync(candPath)
    ? JSON.parse(readFileSync(candPath, 'utf8'))
    : { parameters: { diameter_mm: 110, height_mm: 190, material_id: 'AL_6061_ANODIZED' }, geometry_check: { bounds_mm: [110, 111.95, 200.3] } }
  const state = {
    current_revision: { revision: 1, revision_sha256: '3f32331c220e' },
    dfm_evidence_validity: { records: [{ part_id: 'HOUSING_SHELL', process_id: 'injection_molding', status: 'PASS', validity: 'VALID' }] }
  }
  const res = evaluateRequirementFidelity({
    requirements: buildDefaultTaskRequirements({ id: 'T3_hard_dfm_defect_diagnosis_and_fix' }),
    state,
    candidate: cand,
    delivery: { pdf_exists: true, step_exists: true, step_iso_header: true, audit_verified: true, revision: 1 }
  })
  assert.equal(res.hard_gate_failed, false)
  assert.equal(res.dimensions_report.body_dimension.height_mm, 190)
  assert.equal(res.dimensions_report.overall_bounding_box.height_mm, 200.3)
  assert.equal(res.dimensions_report.protrusions.height_delta_mm, 10.3)
  assert.ok(res.ambiguities.some(a => a.requirement_id === 'REQ_T3_HEIGHT' && a.code === 'BODY_VS_OVERALL_ENVELOPE_DIFFERENCE'))
})

// 3. T1 body height (185 mm) vs overall height (195.3 mm) + overall max height <= 190 mm fails when protrusions exceed limit
test('Regression 3: T1 distinguishes body height 185 mm from overall height 195.3 mm and enforces overall max limit including knobs', () => {
  const cand = {
    parameters: { diameter_mm: 108, height_mm: 185, material_id: 'AL_6061_ANODIZED' },
    geometry_check: { bounds_mm: [108, 109.96, 195.3] }
  }
  const t1Res = evaluateRequirementFidelity({
    requirements: buildDefaultTaskRequirements({ id: 'T1_quick_capability_and_geometry' }),
    candidate: cand
  })
  assert.equal(t1Res.dimensions_report.body_dimension.height_mm, 185)
  assert.equal(t1Res.dimensions_report.overall_bounding_box.height_mm, 195.3)
  assert.ok(t1Res.ambiguities.some(a => a.requirement_id === 'REQ_T1_HEIGHT'))

  // Strict overall max height <= 190 mm MUST FAIL because knob pushes overall to 195.3 mm
  const strictMax = evaluateRequirementFidelity({
    requirements: [{
      requirement_id: 'REQ_MAX_OVERALL_H',
      source: 'user_edit',
      original_statement: 'Limit total height to 190 mm including all top protrusions',
      type: 'max_envelope',
      priority: 'MUST',
      field: 'height_mm',
      target: 190,
      comparator: 'max',
      scope: 'overall_bounding_box',
      unit: 'mm',
      tolerance: 0.5
    }],
    candidate: cand
  })
  assert.equal(strictMax.hard_gate_failed, true)
  assert.equal(strictMax.requirements[0].status, 'FAIL')
  assert.equal(strictMax.requirements[0].measured_value, 195.3)
})

// 4 & 5. Bookcase max width <= 960 mm passes at 18 mm (960 mm) and CONFLICTS/FAILS when board thickness 18 -> 21 mm yields 972 mm
test('Regression 4 & 5: Bookcase max width 960 mm passes initially and flags CONFLICT when thickness edit expands width to 972 mm', () => {
  const r1Reqs = buildDefaultTaskRequirements({ id: 'T2_end_to_end_bookcase_delivery' })
  const r1Cand = {
    parameters: { bay_width_mm: 296, bay_height_mm: 335, depth_mm: 300, thickness_mm: 18, material_id: 'METSA_BIRCH_18' },
    geometry_check: { bounds_mm: [960, 300, 1077] }
  }
  const r1State = { current_revision: { revision: 1, revision_sha256: 'rev1sha' } }
  const r1Res = evaluateRequirementFidelity({
    requirements: r1Reqs,
    state: r1State,
    candidate: r1Cand,
    delivery: { pdf_exists: true, step_exists: true, step_iso_header: true, audit_verified: true, revision: 1 }
  })
  assert.equal(r1Res.hard_gate_failed, false)
  assert.equal(r1Res.score_0_100, 100)

  // Now user edits thickness from 18 mm -> 21 mm; width expands to 972 mm > 960 mm!
  const r2Cand = {
    parameters: { bay_width_mm: 296, bay_height_mm: 335, depth_mm: 300, thickness_mm: 21, material_id: 'METSA_BIRCH_21' },
    geometry_check: { bounds_mm: [972, 300, 1089] }
  }
  const r2EditReqs = [{
    requirement_id: 'REQ_EDIT_THICKNESS_21',
    source: 'user_edit',
    original_statement: 'Change panel thickness from 18 mm to 21 mm',
    type: 'manufacturing_dimension',
    priority: 'MUST',
    field: 'thickness_mm',
    target: 21,
    scope: 'manufacturing_dimension',
    unit: 'mm',
    tolerance: 0.2
  }]
  // Prior max_width requirement remains active; prior thickness_18 is superseded
  const priorActive = r1Reqs.filter(r => r.requirement_id !== 'REQ_T2_THICKNESS' && r.requirement_id !== 'REQ_T2_MATERIAL')
  const r2Res = evaluateRequirementFidelity({
    requirements: r2EditReqs,
    prior_requirements: priorActive,
    state: { current_revision: { revision: 2, revision_sha256: 'rev2sha' } },
    candidate: r2Cand,
    delivery: { pdf_exists: true, step_exists: true, step_iso_header: true, audit_verified: true, revision: 2 }
  })
  assert.equal(r2Res.hard_gate_failed, true, 'Post-edit violation of historical max width 960 mm MUST fail hard gate')
  assert.equal(r2Res.conflicts.length, 1)
  assert.equal(r2Res.conflicts[0].requirement_id, 'REQ_T2_MAX_WIDTH')
  assert.equal(r2Res.conflicts[0].measured_value, 972)
  assert.equal(r2Res.conflicts[0].invalidated_prior_evidence, true)
  assert.ok(r2Res.historical_retention_rate < 1)
})

// 6. Material mismatch MUST FAIL
test('Regression 6: Material mismatch fails Requirement Fidelity', () => {
  const res = evaluateRequirementFidelity({
    requirements: [{
      requirement_id: 'REQ_MAT_AL',
      source: 'user_edit',
      original_statement: 'Change main shell to dark grey anodized aluminum',
      type: 'material',
      priority: 'MUST',
      target: ['AL_6061_ANODIZED'],
      scope: 'material'
    }],
    candidate: { parameters: { material_id: 'ABS_MATTE_CHARCOAL' } }
  })
  assert.equal(res.hard_gate_failed, true)
  assert.equal(res.requirements[0].status, 'FAIL')
  assert.equal(res.requirements[0].measured_value, 'ABS_MATTE_CHARCOAL')
})

// 7. Delivery file revision mismatch MUST FAIL
test('Regression 7: Delivery file inconsistent with current HEAD revision fails Requirement Fidelity', () => {
  const res = evaluateRequirementFidelity({
    requirements: [{
      requirement_id: 'REQ_DELIVERY_CONSISTENCY',
      source: 'user_prompt',
      original_statement: 'Delivered PDF+STEP must match HEAD revision',
      type: 'delivery',
      priority: 'MUST',
      target: true,
      scope: 'delivery'
    }],
    state: { current_revision: { revision: 2, revision_sha256: 'sha_rev_2' } },
    delivery: {
      pdf_exists: true,
      step_exists: true,
      step_iso_header: true,
      audit_verified: true,
      revision: 1,
      revision_sha256: 'sha_rev_1'
    }
  })
  assert.equal(res.hard_gate_failed, true)
  assert.equal(res.requirements[0].status, 'FAIL')
  assert.match(res.requirements[0].note, /does not match current HEAD revision/i)
})

// 8. UNKNOWN is NEVER counted as PASS
test('Regression 8: UNKNOWN requirements never count as PASS and reduce verified MUST pass rate', () => {
  const res = evaluateRequirementFidelity({
    requirements: [
      {
        requirement_id: 'REQ_IP67_WATERPROOF',
        source: 'user_prompt',
        original_statement: 'IP67 waterproof rating',
        type: 'unverified_domain',
        priority: 'MUST',
        target: 'IP67',
        scope: 'functional_clearance'
      },
      {
        requirement_id: 'REQ_KNOWN_MAT',
        source: 'user_prompt',
        original_statement: 'Anodized aluminum',
        type: 'material',
        priority: 'MUST',
        target: ['AL_6061_ANODIZED'],
        scope: 'material'
      }
    ],
    candidate: { parameters: { material_id: 'AL_6061_ANODIZED' } }
  })
  assert.equal(res.requirements[0].status, 'UNKNOWN')
  assert.equal(res.counts.unknown, 1)
  assert.equal(res.counts.pass, 1)
  assert.equal(res.must_all_pass, false, 'UNKNOWN MUST requirement must never make must_all_pass=true')
  assert.equal(res.must_pass_rate, 0.5)
  assert.equal(res.score_0_100, 50)
})

// 9. Process lifecycle guard: idle timeout terminates stalled child process cleanly without hanging
test('Lifecycle guard: idleTimeoutMs terminates stalled child process and records IDLE_TIMEOUT', async () => {
  const res = await runOpenCodeCommand({
    opencodeBin: process.execPath,
    args: ['-e', 'setInterval(() => {}, 10000)'],
    cwd: REPO_ROOT,
    env: process.env,
    timeoutMs: 15000,
    idleTimeoutMs: 1200
  })
  assert.equal(res.idleTimedOut, true)
  assert.equal(res.failure_reason, 'IDLE_TIMEOUT')
  assert.ok(res.duration_ms < 8000, `Expected fast idle termination, took ${res.duration_ms}ms`)
})
