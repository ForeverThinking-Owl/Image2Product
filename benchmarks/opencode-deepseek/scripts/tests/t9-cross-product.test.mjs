import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRuntime } from '../../../../skills/image2product/scripts/runtime.mjs'
import { createProductAgentRuntime } from '../../../../packages/ai-native/runtime.mjs'
import { evaluateRequirementFidelity } from '../lib/requirements.mjs'
import { locked } from '../../../../skills/image2product/scripts/native/journal.mjs'
import { loadCandidate } from '../../../../packages/ai-native/state.mjs'

test('T9 Cross-Product: Stepped 6-Bay Bookcase <= 960 mm constraint catches 18->21 mm thickness expansion (972 mm MUST NOT silently pass)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'i2p-t9-book-'))
  const env = { ...process.env, I2P_HOME: dir, I2P_RUNS_ROOT: join(dir, 'Workspace', 'Projects'), I2P_OFFLINE: '1' }
  const core = await createRuntime({ probe: true, env })
  const rt = createProductAgentRuntime({ coreRuntime: core, runsRoot: core.paths.runs })
  try {
    const started = await rt.callTool('start_product', { brief: 'Stepped 6-bay bookcase max width 960 mm' })
    const pid = started.project_id
    await rt.callTool('ingest_multimodal_intent', { project_id: pid, auto_create_candidates: false,
      natural_language: '阶梯六格书架，总宽不超过 960 mm，厚度 18 mm' })
    const c = await rt.callTool('create_candidate', {
      project_id: pid,
      request_id: 't9-book-c1',
      label: '960mm Bookcase',
      construction_family: 'stepped_6_bay_bookcase',
      parameters: { bay_width_mm: 296, bay_height_mm: 335, depth_mm: 300, thickness_mm: 18 }
    })
    const cid = c.candidate.candidate_id
    const g1 = await rt.callTool('construct_geometry', { project_id: pid, candidate_id: cid, request_id: 't9-book-g1' })
    assert.equal(g1.ok, true)
    assert.equal(g1.geometry.bounds_mm[0], 960)

    // User changes thickness 18 -> 21 mm (width expands to 3*296 + 4*21 = 972 mm > 960 mm MUST limit!)
    await rt.callTool('update_parameter', {
      project_id: pid,
      candidate_id: cid,
      request_id: 't9-book-u21',
      changes: { thickness_mm: 21 }
    })
    const g2 = await rt.callTool('construct_geometry', { project_id: pid, candidate_id: cid, request_id: 't9-book-g2' })
    assert.equal(g2.geometry.bounds_mm[0], 972)

    await assert.rejects(rt.callTool('propose_revision', { project_id: pid, candidate_id: cid, request_id: 'too-wide' }),
      /MAX_WIDTH_EXCEEDED.*972.*960.*292/)
    assert.equal((await rt.enrichState(pid)).current_revision.revision, 0)
    // Requirement Fidelity evaluator MUST fail the historical max_width <= 960 mm MUST requirement!
    const reqs = [{
      requirement_id: 'REQ_MAX_W_960',
      source: 'user_initial',
      original_statement: 'Maximum overall width must not exceed 960 mm',
      type: 'max_envelope',
      priority: 'MUST',
      field: 'width_mm',
      comparator: 'max',
      target: 960,
      scope: 'overall_bounding_box',
      unit: 'mm',
      tolerance: 0.5,
      verification_method: 'occt_bounds_mm'
    }]
    const st972 = await rt.enrichState(pid)
    const cand972 = await locked(core.paths.runs, pid, h => loadCandidate(h, cid))
    const eval972 = evaluateRequirementFidelity({ requirements: reqs, state: st972, candidate: cand972 })
    assert.equal(eval972.hard_gate_failed, true)
    assert.equal(eval972.counts.fail, 1)

    // Recover by reducing bay_width_mm to 292 mm -> 3*292 + 4*21 = 960 mm -> PASS!
    await rt.callTool('update_parameter', {
      project_id: pid,
      candidate_id: cid,
      request_id: 't9-book-fix',
      changes: { bay_width_mm: 292 }
    })
    const g3 = await rt.callTool('construct_geometry', { project_id: pid, candidate_id: cid, request_id: 't9-book-g3' })
    assert.equal(g3.geometry.bounds_mm[0], 960)
    assert.equal((await rt.callTool('propose_revision', { project_id: pid, candidate_id: cid, request_id: 'width-ok' })).ok, true)
    const st960 = await rt.enrichState(pid)
    const cand960 = await locked(core.paths.runs, pid, h => loadCandidate(h, cid))
    const eval960 = evaluateRequirementFidelity({ requirements: reqs, state: st960, candidate: cand960 })
    assert.equal(eval960.hard_gate_failed, false)
    assert.equal(eval960.counts.fail, 0)
  } finally {
    await rt.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('T9 Cross-Product: 3rd product family (desk_lamp) full create -> construct -> edit -> commit + main-body-OK/protrusion-OOB anti-example', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'i2p-t9-lamp-'))
  const env = { ...process.env, I2P_HOME: dir, I2P_RUNS_ROOT: join(dir, 'Workspace', 'Projects'), I2P_OFFLINE: '1' }
  const core = await createRuntime({ probe: true, env })
  const rt = createProductAgentRuntime({ coreRuntime: core, runsRoot: core.paths.runs })
  try {
    // 1. 3rd product family: desk_lamp
    const started = await rt.callTool('start_product', { brief: 'Articulated aluminum desk lamp prototype', product_type: 'desk_lamp' })
    const pid = started.project_id
    const c = await rt.callTool('create_candidate', {
      project_id: pid,
      request_id: 't9-lamp-c1',
      label: 'Desk Lamp Baseline',
      construction_family: 'desk_lamp',
      parameters: { base_diameter_mm: 165, arm_length_mm: 340, material_id: 'AL_6061_ANODIZED' }
    })
    const cid = c.candidate.candidate_id
    const g1 = await rt.callTool('construct_geometry', { project_id: pid, candidate_id: cid, request_id: 't9-lamp-g1' })
    assert.equal(g1.ok, true)
    assert.ok(g1.geometry.step_solids >= 5)
    await rt.callTool('update_parameter', {
      project_id: pid,
      candidate_id: cid,
      request_id: 't9-lamp-u1',
      changes: { arm_length_mm: 380 }
    })
    const g2 = await rt.callTool('construct_geometry', { project_id: pid, candidate_id: cid, request_id: 't9-lamp-g2' })
    assert.equal(g2.ok, true)
    const prop = await rt.callTool('propose_revision', { project_id: pid, candidate_id: cid, request_id: 't9-lamp-pr' })
    const comm = await rt.callTool('commit_revision', {
      project_id: pid,
      candidate_id: cid,
      request_id: 't9-lamp-cm',
      preview_sha256: prop.preview_sha256,
      authorization: { approved: true, actor: 'benchmark_driver', decision_ref: prop.decision_id }
    })
    assert.equal(comm.ok, true)
    assert.equal(comm.revision, 1)

    // 2. Anti-example: Main body height = 90 mm <= 95 mm, BUT top protrusion reaches 101 mm > 95 mm!
    const p2 = (await rt.callTool('start_product', { brief: 'Protrusion OOB anti-example' })).project_id
    const c2 = await rt.callTool('create_candidate', {
      project_id: p2,
      request_id: 't9-oob-c1',
      label: 'Body 90mm + Protrusion 11mm = 101mm',
      construction_family: 'custom_product',
      parameters: {
        display_name: 'Protrusion Anti-Example',
        material_id: 'AL_6061_ANODIZED_DARK_GREY',
        parts_spec: [
          { id: 'BODY', role: 'MAIN_HOUSING', shape: 'box', origin_mm: [-40, -25, 0], size_mm: [80, 50, 90], is_protrusion: false },
          { id: 'TOP_KNOB', role: 'CONTROL_KNOB', shape: 'cylinder', origin_mm: [-8, -8, 90], size_mm: [16, 16, 11], is_protrusion: true }
        ]
      }
    })
    const cid2 = c2.candidate.candidate_id
    // Pin overall_height_mm <= 95 mm and attempt any height-preserving edit -> MUST detect 101 mm > 95 mm!
    await rt.applyLocalEdit({
      project_id: p2,
      candidate_id: cid2,
      request_id: 't9-oob-pin',
      local_op: { op: 'pin_parameter', key: 'overall_height_mm', max: 95 },
      incremental_rebuild: false
    })
    await assert.rejects(
      () => rt.callTool('update_parameter', {
        project_id: p2,
        candidate_id: cid2,
        request_id: 't9-oob-try',
        changes: { width_scale: 1.02 }
      }),
      /PINNED_PARAMETER_VIOLATION/
    )
    const gOob = await rt.callTool('construct_geometry', { project_id: p2, candidate_id: cid2, request_id: 't9-oob-g' })
    assert.equal(gOob.geometry.bounds_mm[2], 101)
    const stOob = await rt.enrichState(p2)
    const candOob = await locked(core.paths.runs, p2, h => loadCandidate(h, cid2))
    const reqCheck = evaluateRequirementFidelity({
      requirements: [{
        requirement_id: 'REQ_TOTAL_H_95',
        source: 'user',
        original_statement: 'Total height including protrusions <= 95 mm',
        type: 'max_envelope',
        priority: 'MUST',
        field: 'height_mm',
        comparator: 'max',
        target: 95,
        scope: 'overall_bounding_box',
        unit: 'mm',
        tolerance: 0.2,
        verification_method: 'occt_bounds_mm'
      }],
      state: stOob,
      candidate: candOob
    })
    assert.equal(reqCheck.hard_gate_failed, true)
    assert.equal(reqCheck.counts.fail, 1)
  } finally {
    await rt.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
