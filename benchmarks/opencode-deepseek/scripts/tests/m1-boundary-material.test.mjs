import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildArmConfig, auditExecutionBoundary } from '../lib/config-builder.mjs'
import { resolveCanonicalMaterialRecord, createPartManufacturingSpec } from '../../../../packages/ai-native/manufacturing-profiles.mjs'
import { evaluatePartDfm } from '../../../../packages/ai-native/dfm-engine.mjs'
import { buildPartInputChannels, evaluateSelectiveEvidenceValidity } from '../../../../packages/ai-native/dfm-evidence.mjs'
import { createRuntime } from '../../../../skills/image2product/scripts/runtime.mjs'
import { createProductAgentRuntime } from '../../../../packages/ai-native/runtime.mjs'
import { buildAndInspectManufacturingSolid } from '../../../../packages/ai-native/occt-manufacturing.mjs'

test('M1-A: V4-SINGLE & T6-A enforce default-deny + MCP allowlist + disable built-in explore/general', () => {
  const dir = mkdtempSync(join(tmpdir(), 'i2p-m1a-'))
  try {
    const single = buildArmConfig({ arm: 'V4-SINGLE', stateDir: dir, schema: 'v1' })
    assert.equal(single.primary_agent, 'v4-single')
    assert.deepEqual(single.config.agent.explore, { disable: true })
    assert.deepEqual(single.config.agent.general, { disable: true })
    const perm = single.config.agent['v4-single'].permission
    assert.equal(perm['*'], 'deny')
    assert.equal(perm['image2product_*'], 'allow')
    assert.equal(perm.task, 'deny')
    assert.equal(perm.bash, 'deny')
    assert.equal(perm.read, 'deny')
    assert.equal(perm.webfetch, 'deny')

    const builder = buildArmConfig({ arm: 'T6-B', stateDir: dir, schema: 'v1' })
    assert.deepEqual(builder.config.agent.explore, { disable: true })
    assert.deepEqual(builder.config.agent.general, { disable: true })
    assert.deepEqual(builder.config.agent['t6-builder'].permission.task, { '*': 'deny', 't6-verifier': 'allow' })
    const vPerm = builder.config.agent['t6-verifier'].permission
    assert.equal(vPerm['*'], 'deny')
    assert.equal(vPerm.task, 'deny')
    assert.equal(vPerm.image2product_get_product_state, 'allow')
    assert.equal(vPerm.image2product_commit_revision, 'deny')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('M1-A: Execution boundary auditor distinguishes clean MCP-only runs vs leaked explore/bash calls', () => {
  const clean = auditExecutionBoundary({
    rawEvents: [
      { type: 'tool_use', sessionID: 's1', part: { tool: 'image2product_get_product_state' } },
      { type: 'tool_use', sessionID: 's1', part: { tool: 'image2product_update_parameter' } }
    ],
    exportedSessions: [{ info: { id: 's1', parentID: null, agent: 'v4-single' } }],
    allowSubagents: false
  })
  assert.equal(clean.protocol_valid, true)
  assert.equal(clean.unauthorized_tools.length, 0)
  assert.equal(clean.unauthorized_subagents.length, 0)

  const leaked = auditExecutionBoundary({
    rawEvents: [
      { type: 'tool_use', sessionID: 's1', part: { tool: 'image2product_get_product_state' } },
      { type: 'tool_use', sessionID: 's1', part: { tool: 'read' } },
      { type: 'tool_use', sessionID: 's1', part: { tool: 'task', state: { input: { subagent_type: 'explore' } } } }
    ],
    exportedSessions: [
      { info: { id: 's1', parentID: null, agent: 't6-builder' } },
      { info: { id: 's2', parentID: 's1', title: 'Explore repo (@explore subagent)', agent: 'explore' } }
    ],
    allowedAgents: ['t6-verifier'],
    allowSubagents: true
  })
  assert.equal(leaked.protocol_valid, false)
  assert.equal(leaked.unauthorized_tools.length, 1)
  assert.equal(leaked.unauthorized_subagents.length, 2)
  assert.match(leaked.violation_reason, /unauthorized tool/i)
  assert.match(leaked.violation_reason, /unauthorized subagent/i)
})

test('M1-B: Canonical material mapping keeps AL_6061_ANODIZED_DARK_GREY temper UNKNOWN and blocks auto-PASS on temper-dependent process', async () => {
  const darkGrey = resolveCanonicalMaterialRecord('AL_6061_ANODIZED_DARK_GREY', { appearance_color_hex: '#4b5057' })
  assert.equal(darkGrey.base_alloy, 'AL_6061')
  assert.equal(darkGrey.temper, 'UNKNOWN')
  assert.equal(darkGrey.temper_evidence, 'UNKNOWN')
  assert.equal(darkGrey.surface_treatment, 'ANODIZED_TYPE_II')
  assert.equal(darkGrey.coating_thickness_um, 15)
  assert.equal(darkGrey.dfm_catalog_ref, 'AL_6061_T6')
  assert.equal(darkGrey.temper_assumption_unverified, true)

  const explicitT6 = resolveCanonicalMaterialRecord('AL_6061_T6')
  assert.equal(explicitT6.temper, 'T6')
  assert.equal(explicitT6.temper_evidence, 'CATALOG_EXPLICIT')
  assert.equal(explicitT6.temper_assumption_unverified, false)

  const userTemper = resolveCanonicalMaterialRecord('AL_6061_ANODIZED_DARK_GREY', { temper: 'T6' })
  assert.equal(userTemper.temper, 'T6')
  assert.equal(userTemper.temper_evidence, 'USER_STATED')

  // Sheet metal bend check depends on temper (6061-T6 vs 6061-O): UNKNOWN temper MUST NOT auto-PASS!
  const insp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [60, 40, 2] }
  })
  const smSpec = createPartManufacturingSpec({
    part_id: 'BRACKET',
    material_id: 'AL_6061_ANODIZED_DARK_GREY',
    process_id: 'sheet_metal',
    geometry_ref: insp.geometry_sha256,
    manufacturing_constraints: { sheet_thickness_mm: 2, bends: [{ inner_radius_mm: 4, angle_deg: 90 }] }
  })
  const smReport = evaluatePartDfm({ partSpec: smSpec, inspection: insp })
  const temperCheck = smReport.checks.find(c => c.check_id === 'dfm.material_temper_verification')
  assert.ok(temperCheck, 'Expected temper verification gate on temper-dependent sheet_metal check')
  assert.equal(temperCheck.status, 'UNKNOWN')
  assert.notEqual(smReport.overall_status, 'PASS')

  // Color-only change keeps mechanical DFM channels IDENTICAL (VALID), whereas coating thickness or temper change invalidates them
  const specA = createPartManufacturingSpec({
    part_id: 'MAIN_HOUSING',
    material_id: 'AL_6061_ANODIZED_DARK_GREY',
    process_id: 'cnc_machining',
    geometry_ref: 'geo-1',
    appearance_color_hex: '#4b5057'
  })
  const specColorOnly = createPartManufacturingSpec({
    part_id: 'MAIN_HOUSING',
    material_id: 'AL_6061_ANODIZED_TITANIUM_GREY',
    process_id: 'cnc_machining',
    geometry_ref: 'geo-1',
    appearance_color_hex: '#7c8a96'
  })
  const specHardcoat = createPartManufacturingSpec({
    part_id: 'MAIN_HOUSING',
    material_id: 'AL_6061_ANODIZED_OBSIDIAN',
    process_id: 'cnc_machining',
    geometry_ref: 'geo-1',
    appearance_color_hex: '#232830'
  })
  assert.equal(buildPartInputChannels(specA).material_id, buildPartInputChannels(specColorOnly).material_id)
  assert.notEqual(buildPartInputChannels(specA).material_id, buildPartInputChannels(specHardcoat).material_id)
  const fakeEvidence = [{
    part_id: 'MAIN_HOUSING',
    check_id: 'dfm.cnc.min_wall',
    dependency_keys: ['geometry_sha256', 'material_id', 'process_id'],
    bound_inputs: {
      geometry_sha256: 'geo-1',
      material_id: buildPartInputChannels(specA).material_id,
      process_id: 'cnc_machining'
    },
    result: { status: 'PASS' }
  }]
  assert.equal(evaluateSelectiveEvidenceValidity(fakeEvidence, { MAIN_HOUSING: specColorOnly }).valid_count, 1)
  assert.equal(evaluateSelectiveEvidenceValidity(fakeEvidence, { MAIN_HOUSING: specHardcoat }).stale_count, 1)
})

test('M1-B: DFM run with AL_6061_T6 does NOT overwrite design CMF AL_6061_ANODIZED_DARK_GREY, and color-only edit preserves geometry validity', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'i2p-m1b-'))
  const env = { ...process.env, I2P_HOME: dir, I2P_RUNS_ROOT: join(dir, 'Workspace', 'Projects'), I2P_OFFLINE: '1' }
  const core = await createRuntime({ probe: true, env })
  const rt = createProductAgentRuntime({ coreRuntime: core, runsRoot: core.paths.runs })
  try {
    const started = await rt.callTool('start_product', { brief: 'M1-B material & DFM consistency test' })
    const pid = started.project_id
    const cand = await rt.callTool('create_candidate', {
      project_id: pid,
      request_id: 'cand-m1b-01',
      label: 'Test Housing',
      construction_family: 'custom_product',
      parameters: {
        display_name: 'Test Enclosure',
        material_id: 'AL_6061_ANODIZED_DARK_GREY',
        parts_spec: [
          { id: 'MAIN_HOUSING', role: 'MAIN_HOUSING', shape: 'box', origin_mm: [0, 0, 0], size_mm: [80, 40, 40], material_id: 'AL_6061_ANODIZED_DARK_GREY', process: 'CNC_MILL' }
        ]
      }
    })
    const cid = cand.candidate.candidate_id
    await rt.callTool('construct_geometry', { project_id: pid, candidate_id: cid, request_id: 'geom-m1b-01' })
    // Run CNC DFM passing advisory AL_6061_T6 (exact T6-B failure mode!)
    const dfmRes = await rt.callTool('run_engineering_check', {
      project_id: pid,
      candidate_id: cid,
      request_id: 'dfm-m1b-01',
      scope: 'dfm',
      part_id: 'MAIN_HOUSING',
      process_id: 'cnc_machining',
      material_id: 'AL_6061_T6',
      geometry_spec: { base: { type: 'box', origin: [0, 0, 0], size: [80, 40, 40] } }
    })
    assert.equal(dfmRes.ok, true)
    const stateAfterDfm = await rt.enrichState(pid)
    // CRITICAL: MAIN_HOUSING design material_id MUST remain AL_6061_ANODIZED_DARK_GREY, NOT overwritten by AL_6061_T6!
    assert.equal(stateAfterDfm.part_manufacturing_specs.MAIN_HOUSING.material_id, 'AL_6061_ANODIZED_DARK_GREY')
    assert.equal(stateAfterDfm.part_manufacturing_specs.MAIN_HOUSING.canonical_material.temper, 'UNKNOWN')

    // Color-only switch to Cool Titanium-Grey Anodized (#7c8a96, same AL_6061 + 15um Type II anodize)
    const colorRes = await rt.callTool('assign_material', {
      project_id: pid,
      candidate_id: cid,
      request_id: 'mat-color',
      material_id: 'AL_6061_ANODIZED_TITANIUM_GREY',
      cmf_color_hex: '#7c8a96'
    })
    assert.equal(colorRes.ok, true)
    assert.equal(colorRes.appearance_only, true)
    assert.equal(colorRes.rebuild_required, false)
    assert.equal(colorRes.checks_stale, false)
    const stateAfterColor = await rt.enrichState(pid)
    assert.equal(stateAfterColor.cmf_by_part.MAIN_HOUSING.color_hex, '#7c8a96')
  } finally {
    await rt.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
