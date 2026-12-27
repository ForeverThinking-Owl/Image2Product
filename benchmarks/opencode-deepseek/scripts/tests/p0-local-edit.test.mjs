import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRuntime } from '../../../../skills/image2product/scripts/runtime.mjs'
import { createProductAgentRuntime } from '../../../../packages/ai-native/runtime.mjs'
import { compileProductGraph } from '../../../../packages/ai-native/construction-graph.mjs'
import { extractAllFeaturesByPart, evaluateHoleMoveFeasibility } from '../../../../packages/ai-native/local-edit.mjs'
import { buildAssemblyIncremental, clearPartGeometryCache } from '../../../../packages/ai-native/part-cache.mjs'
import { locked } from '../../../../skills/image2product/scripts/native/journal.mjs'
import { loadCandidate } from '../../../../packages/ai-native/state.mjs'

const CLONED_T6A_SRC = resolve('test-results/opencode-deepseek/v4-t7-t9-2026-12-26/cloned-t6a-home')
const ORIGINAL_ID = 'aabbbfd221debc21ae0d0e936b1065bf'

function makeIsolatedClone() {
  const dir = mkdtempSync(join(tmpdir(), 'i2p-p0-t6a-'))
  if (existsSync(CLONED_T6A_SRC)) cpSync(CLONED_T6A_SRC, dir, { recursive: true })
  const env = { ...process.env, I2P_HOME: dir, I2P_RUNS_ROOT: join(dir, 'Workspace', 'Projects'), I2P_OFFLINE: '1' }
  return { dir, env }
}

async function makePortableFixture(rt) {
  const { project_id } = await rt.callTool('start_product', { brief: '19-part local edit regression fixture' })
  const parts_spec = [
    { id: 'MAIN_HOUSING', role: 'MAIN_HOUSING', shape: 'box', origin_mm: [0, 0, 0], size_mm: [206, 70, 93.8] },
    { id: 'REAR_IO_MODULE', role: 'PORT', shape: 'box', origin_mm: [120, 70, 15],
      size_mm: [80, 34, 4], orientation: 'Y_POS', holes: [20, 40, 60].map((x,i) => ({
        id: 'H' + (i + 1), x, y: 17, diameter: 8, depth: 4, face: 'A', through: true
      })) },
    ...Array.from({length:17}, (_,i) => ({ id: 'KEY_' + i, role: 'CONTROL', shape: 'box',
      origin_mm: [10*i, -4, 40], size_mm: [6, 4, 6] }))
  ]
  const args = { project_id, candidate_id: 'editable', construction_family: 'custom_product',
    parameters: { material_id: 'AL_6061_ANODIZED_DARK_GREY', parts_spec } }
  await rt.callTool('create_candidate', { ...args, label: 'Portable fixture', activate: true, request_id: 'create-fixture' })
  await rt.callTool('construct_geometry', { ...args, request_id: 'measure-fixture' })
  return project_id
}

test('Compact context, H2 move, cache, color, undo and draft guards / ' +
  (existsSync(CLONED_T6A_SRC) ? 'original T6-A' : 'portable 19-part fixture'), async () => {
  clearPartGeometryCache()
  const { dir, env } = makeIsolatedClone()
  const core = await createRuntime({ probe: true, env })
  const rt = createProductAgentRuntime({ coreRuntime: core, runsRoot: core.paths.runs })
  try {
    const original = existsSync(CLONED_T6A_SRC)
    const T6A_PROJECT_ID = original ? ORIGINAL_ID : await makePortableFixture(rt)
    // 1. P0-01: Compare state payload sizes (full vs summary vs local_compact)
    const stFull = await rt.callTool('get_product_state', { project_id: T6A_PROJECT_ID, detail_level: 'full' })
    const stSummary = await rt.callTool('get_product_state', { project_id: T6A_PROJECT_ID, detail_level: 'summary' })
    const stLocal = await rt.callTool('get_product_state', {
      project_id: T6A_PROJECT_ID,
      detail_level: 'local_compact',
      focus_part_id: 'REAR_IO_MODULE',
      focus_feature_id: 'H2'
    })
    const bytesFull = Buffer.byteLength(JSON.stringify(stFull.state))
    const bytesSummary = Buffer.byteLength(JSON.stringify(stSummary.state))
    const bytesLocal = Buffer.byteLength(JSON.stringify(stLocal.state))
    if (!original) assert.ok(bytesLocal < bytesSummary && bytesLocal < bytesFull)
    if (original) assert.ok(bytesLocal < bytesSummary * 0.35, `Expected local_compact (${bytesLocal} B) << summary (${bytesSummary} B)`)
    if (original) assert.ok(bytesLocal < bytesFull * 0.08, `Expected local_compact (${bytesLocal} B) << full (${bytesFull} B)`)

    const cid = stSummary.state.active_candidate.candidate_id
    const rearPart = stLocal.state.focused_parts.find(p => p.part_id === 'REAR_IO_MODULE')
    assert.ok(rearPart, 'REAR_IO_MODULE must be in focused_parts')
    assert.deepEqual(rearPart.features.map(f => f.feature_id), ['H1', 'H2', 'H3'])
    assert.deepEqual(rearPart.features[1].local_xy_mm, [40, 17])

    // Warm part cache with baseline full build once
    const cand0 = await locked(core.paths.runs, T6A_PROJECT_ID, h => loadCandidate(h, cid))
    const compiled0 = compileProductGraph(cand0.construction_family, cand0.parameters)
    const warm0 = await buildAssemblyIncremental(compiled0)
    assert.equal(warm0.rebuilt_parts.length, 19)

    // Pin overall_height_mm <= 95 mm (P0-05)
    const pinRes = await rt.applyLocalEdit({
      project_id: T6A_PROJECT_ID,
      candidate_id: cid,
      request_id: 'req-pin-h95',
      local_op: { op: 'pin_parameter', key: 'overall_height_mm', max: 95 }
    })
    assert.equal(pinRes.ok, true)
    assert.equal(pinRes.draft_seq, 1)

    // 2. P0-01 + P0-03: Move H2 5 mm left (face_local [-5, 0]) -> only 1/19 part rebuilt, 18 reused!
    const moveRes = await rt.callTool('update_parameter', {
      project_id: T6A_PROJECT_ID,
      candidate_id: cid,
      request_id: 'req-move-h2-5mm',
      expected_draft_seq: 1,
      local_op: {
        op: 'move_feature',
        target: { part_id: 'REAR_IO_MODULE', feature_id: 'H2' },
        frame: 'face_local',
        delta_mm: [-5, 0],
        preserve: ['H1', 'H3', 'overall_height']
      }
    })
    assert.equal(moveRes.ok, true)
    assert.equal(moveRes.draft_seq, 2)
    assert.equal(moveRes.rebuild.pairwise_check.compared, 171)
    assert.deepEqual(moveRes.rebuild.pairwise_check.missing, [])
    const staleChat = await rt.callTool('evolve_product', { project_id: T6A_PROJECT_ID,
      natural_language_edit: '向左移动 5 mm', selection_context: { part_id: 'REAR_IO_MODULE', feature_id: 'H2', draft_seq: 1 } })
    assert.equal(staleChat.error, 'STALE_DRAFT_CONFLICT')
    assert.deepEqual(moveRes.diff.before_local_xy_mm, [40, 17])
    assert.deepEqual(moveRes.diff.after_local_xy_mm, [35, 17])
    assert.deepEqual(moveRes.diff.world_delta_mm, [5, 0, 0])
    assert.equal(moveRes.diff.overall_height_preserved, true)
    assert.equal(moveRes.rebuild.mode, 'incremental_partial_rebuild')
    assert.deepEqual(moveRes.rebuild.rebuilt_parts, ['REAR_IO_MODULE'])
    assert.equal(moveRes.rebuild.reused_parts.length, 18)

    // Idempotency: replaying the exact same request_id MUST NOT move H2 again!
    const replayRes = await rt.callTool('update_parameter', {
      project_id: T6A_PROJECT_ID,
      candidate_id: cid,
      request_id: 'req-move-h2-5mm',
      expected_draft_seq: 1,
      local_op: {
        op: 'move_feature',
        target: { part_id: 'REAR_IO_MODULE', feature_id: 'H2' },
        frame: 'face_local',
        delta_mm: [-5, 0],
        preserve: ['H1', 'H3', 'overall_height']
      }
    })
    assert.equal(replayRes.ok, true)
    assert.deepEqual(replayRes.diff.after_local_xy_mm, [35, 17])

    // Parity verification: compare incremental cached result vs cache-disabled full rebuild!
    const candAfterMove = await locked(core.paths.runs, T6A_PROJECT_ID, h => loadCandidate(h, cid))
    const compiledAfterMove = compileProductGraph(candAfterMove.construction_family, candAfterMove.parameters)
    const fullParity = await buildAssemblyIncremental(compiledAfterMove, { bypassCache: true })
    assert.deepEqual(moveRes.rebuild.bounds_mm, fullParity.bounds_mm)
    // Verify H1 and H3 are completely untouched!
    const featsAfterMove = extractAllFeaturesByPart(candAfterMove, compiledAfterMove).REAR_IO_MODULE.features
    assert.deepEqual(featsAfterMove[0].local_xy_mm, [20, 17])
    assert.deepEqual(featsAfterMove[1].local_xy_mm, [35, 17])
    assert.deepEqual(featsAfterMove[2].local_xy_mm, [60, 17])

    // 3. Appearance-only color change (distinct supported cool titanium grey #7c8a96) -> ZERO OCCT rebuild!
    // First confirm no-op color matching actual current housing color (#3A4E5C) is rejected when require_distinct=true
    const curHousingColor = stFull.state.cmf_by_part.MAIN_HOUSING?.color_hex ?? '#3A4E5C'
    const noopColor = await rt.applyLocalEdit({
      project_id: T6A_PROJECT_ID,
      candidate_id: cid,
      request_id: 'req-noop-color',
      local_op: { op: 'set_appearance', material_id: 'AL_6061_ANODIZED_DARK_GREY', color_hex: curHousingColor, require_distinct: true }
    })
    assert.equal(noopColor.ok, false)
    assert.equal(noopColor.error, 'NO_OP_APPEARANCE_CHANGE')

    const colorRes = await rt.applyLocalEdit({
      project_id: T6A_PROJECT_ID,
      candidate_id: cid,
      request_id: 'req-color-titanium',
      expected_draft_seq: 2,
      local_op: { op: 'set_appearance', material_id: 'AL_6061_ANODIZED_TITANIUM_GREY', color_hex: '#7c8a96', require_distinct: true }
    })
    assert.equal(colorRes.ok, true)
    assert.equal(colorRes.draft_seq, 3)
    assert.equal(colorRes.appearance_only, true)
    assert.equal(colorRes.rebuild_required, false)
    assert.equal(colorRes.rebuild.elapsed_ms, 0)
    assert.ok(colorRes.diff.color_delta_rgb > 50, `Expected visible color delta > 50, got ${colorRes.diff.color_delta_rgb}`)

    // 4. P0-05 Out-of-order late/stale request rejection (expected_draft_seq=1 after seq=3) -> 0 bad overwrites!
    const staleLate = await rt.applyLocalEdit({
      project_id: T6A_PROJECT_ID,
      candidate_id: cid,
      request_id: 'req-late-stale-overwrite',
      expected_draft_seq: 1,
      local_op: { op: 'set_appearance', material_id: 'AL_6061_ANODIZED_OBSIDIAN', color_hex: '#232830' }
    })
    assert.equal(staleLate.ok, false)
    assert.equal(staleLate.error, 'STALE_DRAFT_CONFLICT')

    // 5. P0-05 Selective undo: "只撤回刚才移孔，颜色保留" -> H2 back to [40, 17], color stays #7c8a96!
    const undoRes = await rt.callTool('evolve_product', {
      project_id: T6A_PROJECT_ID,
      natural_language_edit: '只撤回刚才移孔，颜色保留',
      actor: 'workspace_user'
    })
    assert.equal(undoRes.ok, true)
    assert.equal(undoRes.stop_reason, 'SELECTIVE_UNDO_APPLIED')
    assert.equal(undoRes.diff.preserved_housing_color_hex, '#7c8a96')
    const candAfterUndo = await locked(core.paths.runs, T6A_PROJECT_ID, h => loadCandidate(h, cid))
    const featsAfterUndo = extractAllFeaturesByPart(candAfterUndo).REAR_IO_MODULE.features
    assert.deepEqual(featsAfterUndo[1].local_xy_mm, [40, 17])
    assert.equal(undoRes.state.cmf_by_part.MAIN_HOUSING.color_hex, '#7c8a96')
  } finally {
    await rt.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('P0-04 + Infeasible move conflict & 3-hole precision fixture + blocking formal export guard', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'i2p-p0-fix-'))
  const env = { ...process.env, I2P_HOME: dir, I2P_RUNS_ROOT: join(dir, 'Workspace', 'Projects'), I2P_OFFLINE: '1' }
  const core = await createRuntime({ probe: true, env })
  const rt = createProductAgentRuntime({ coreRuntime: core, runsRoot: core.paths.runs })
  try {
    const started = await rt.callTool('start_product', { brief: '3-hole precision fixture' })
    const pid = started.project_id
    const cand = await rt.callTool('create_candidate', {
      project_id: pid,
      request_id: 'cand-fix-01',
      label: '3-Hole Plate Fixture',
      construction_family: 'custom_product',
      parameters: {
        display_name: '3-Hole Precision Plate',
        material_id: 'AL_6061_ANODIZED_DARK_GREY',
        parts_spec: [{
          id: 'PLATE',
          role: 'MAIN_HOUSING',
          shape: 'box',
          origin_mm: [0, 0, 0],
          size_mm: [80, 34, 4],
          orientation: 'Y_POS',
          holes: [
            { id: 'H1', x: 20, y: 17, diameter: 10, depth: 4, face: 'A', through: true },
            { id: 'H2', x: 40, y: 17, diameter: 8, depth: 4, face: 'A', through: true },
            { id: 'H3', x: 60, y: 17, diameter: 8, depth: 4, face: 'A', through: true }
          ]
        }]
      }
    })
    const cid = cand.candidate.candidate_id
    await rt.callTool('construct_geometry', { project_id: pid, candidate_id: cid, request_id: 'geom-fix-01' })
    const prop = await rt.callTool('propose_revision', { project_id: pid, candidate_id: cid, request_id: 'prop-fix-01' })
    await rt.callTool('commit_revision', {
      project_id: pid,
      candidate_id: cid,
      request_id: 'comm-fix-01',
      preview_sha256: prop.preview_sha256,
      authorization: { approved: true, actor: 'benchmark_driver', decision_ref: prop.decision_id }
    })

    // 1. P0-04: Invalid feature reference -> actionable error with available_features, blocks formal export!
    const badRef = await rt.applyLocalEdit({
      project_id: pid,
      candidate_id: cid,
      request_id: 'req-bad-ref',
      local_op: { op: 'move_feature', target: { part_id: 'PLATE', feature_id: 'H99' }, frame: 'face_local', delta_mm: [-5, 0] }
    })
    assert.equal(badRef.ok, false)
    assert.equal(badRef.error, 'FEATURE_NOT_FOUND')
    assert.deepEqual(badRef.available_features, ['H1', 'H2', 'H3'])

    const blockedExp = await rt.callTool('export_pdf_package', { project_id: pid })
    assert.equal(blockedExp.ok, false)
    assert.equal(blockedExp.error, 'INCOMPLETE_DRAFT_BLOCKS_FORMAL_EXPORT')

    // 2. Infeasible move (-15 mm collides into H1!) -> rejected without corrupting model + computed feasible alternative!
    const collide = await rt.applyLocalEdit({
      project_id: pid,
      candidate_id: cid,
      request_id: 'req-collide',
      local_op: { op: 'move_feature', target: { part_id: 'PLATE', feature_id: 'H2' }, frame: 'face_local', delta_mm: [-15, 0] }
    })
    assert.equal(collide.ok, false)
    assert.equal(collide.error, 'FEATURE_COLLISION_OR_MARGIN_VIOLATION')
    assert.equal(collide.model_preserved, true)
    assert.ok(collide.feasible_alternatives.length >= 1)
    assert.equal(collide.feasible_alternatives[0].max_safe_shift_mm, 9) // 40 - 20 = 20, r1+r2=9, min_web=2 -> max shift = 9.0 mm!

    // 3. Execute exact feasible 5 mm move -> recovers cleanly, clears failure, measures exact 5.000 mm!
    const exact5 = await rt.applyLocalEdit({
      project_id: pid,
      candidate_id: cid,
      request_id: 'req-exact-5mm',
      local_op: { op: 'move_feature', target: { part_id: 'PLATE', feature_id: 'H2' }, frame: 'face_local', delta_mm: [-5, 0] }
    })
    assert.equal(exact5.ok, true)
    assert.deepEqual(exact5.diff.before_local_xy_mm, [40, 17])
    assert.deepEqual(exact5.diff.after_local_xy_mm, [35, 17])
    assert.equal(exact5.measurement.sibling_clearances.find(s => s.feature_id === 'H1').web_clearance_mm, 6)
    assert.equal(exact5.measurement.sibling_clearances.find(s => s.feature_id === 'H3').web_clearance_mm, 17)
  } finally {
    await rt.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
