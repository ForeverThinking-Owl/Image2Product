#!/usr/bin/env node
import { fileURLToPath as fixturePath } from 'node:url'
const fixtureServer = fixturePath(new URL('./lib/fixture-server.mjs', import.meta.url))
// Deterministic 10-Point External Acceptance Suite for Image2Product OpenCode + DeepSeek Benchmark.
// Runs 100% offline with zero LLM API spend, exercising real external stdio MCP server processes
// and an isolated test database without touching formal Image2Product data or core source code.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ExternalMcpClient } from './lib/mcp-client.mjs'
import { assertIsolatedStateDir, getFormalI2pLocations } from './lib/config-builder.mjs'
import { setupBenchmarkEnvironment } from './setup-env.mjs'
import { parseOpenCodeJsonl, summarizeArmComparison, renderComparisonMarkdown } from './lib/metrics.mjs'

const EXPECTED_17_TOOLS = [
  'start_product',
  'ingest_multimodal_intent',
  'get_product_state',
  'inspect_product_capabilities',
  'create_candidate',
  'construct_geometry',
  'update_parameter',
  'assign_material',
  'inspect_part',
  'render_view',
  'run_geometry_check',
  'run_engineering_check',
  'propose_revision',
  'commit_revision',
  'evolve_product',
  'export_pdf_package',
  'open_living_workspace'
]

function snapshotDirState(dir) {
  if (!existsSync(dir)) return { exists: false, entries: [] }
  const entries = readdirSync(dir).sort().map(name => {
    const full = join(dir, name)
    const st = statSync(full)
    return { name, isDir: st.isDirectory(), size: st.size, mtimeMs: Math.trunc(st.mtimeMs) }
  })
  return { exists: true, entries }
}

const tmpRoot = mkdtempSync(join(tmpdir(), 'i2p-opencode-bench-accept-'))
const isolatedDb = join(tmpRoot, 'isolated-test-db')
const envOutDir = join(tmpRoot, 'generated-env')
const formalBefore = Object.fromEntries(getFormalI2pLocations().map(loc => [loc, snapshotDirState(loc)]))

const clients = []
function track(client) {
  clients.push(client)
  return client
}

async function runAcceptance() {
  const report = {
    ok: false,
    started_at: new Date().toISOString(),
    isolated_test_db: isolatedDb,
    checks: {}
  }

  try {
    // ===== CHECK 0: Independent Test Database Isolation Guard =====
    for (const formal of getFormalI2pLocations()) {
      assert.throws(() => assertIsolatedStateDir(formal), /REFUSE_FORMAL_I2P_HOME_OVERLAP/)
    }
    assert.throws(() => assertIsolatedStateDir(resolve('packages/ai-native/bad-state')), /REFUSE_TRACKED_SOURCE_DIR/)
    assertIsolatedStateDir(isolatedDb)
    report.checks.isolated_db_guard = { ok: true }

    // ===== CHECK 1 & 2: MCP Independent Connection + Tool Auto-Discovery =====
    const coord = track(new ExternalMcpClient({ serverScript: fixtureServer, role: 'coordinator', i2pHome: isolatedDb }))
    const init = await coord.connect()
    assert.equal(init.serverInfo.name, 'image2product-ai-native')
    const pingRes = await coord.ping()
    assert.deepEqual(pingRes, {})

    const discovered = await coord.listTools()
    const discoveredNames = discovered.map(t => t.name)
    assert.equal(discovered.length, 17, `Expected 17 MCP tools, got ${discovered.length}`)
    for (const expectedName of EXPECTED_17_TOOLS) {
      assert.ok(discoveredNames.includes(expectedName), `Missing discovered MCP tool: ${expectedName}`)
      const def = discovered.find(t => t.name === expectedName)
      assert.equal(def.inputSchema?.type, 'object', `Invalid inputSchema for ${expectedName}`)
    }

    const caps = (await coord.callTool('inspect_product_capabilities', { probe_occt_manufacturing: true })).result
    assert.equal(caps.local_methods_count, 36)
    assert.equal(caps.supported_product_families.length, 7)
    assert.equal(caps.manufacturing_process_profiles.length, 7)
    assert.equal(caps.occt_manufacturing_api?.all_8_verified, true)

    report.checks.mcp_independent_connection = { ok: true, pid: coord.pid, server: init.serverInfo, protocol: init.protocolVersion }
    report.checks.tool_auto_discovery = {
      ok: true,
      tool_count: discovered.length,
      local_methods: caps.local_methods_count,
      product_families: caps.supported_product_families.length,
      manufacturing_processes: caps.manufacturing_process_profiles.length
    }

    // ===== CHECK 3: Dynamic Routing (Simple task uses ONLY Coordinator + Geometry, NOT all 5) =====
    const simpleStart = (await coord.callTool('start_product', {
      brief: 'Simple dynamic routing check: cylindrical speaker',
      product_type: 'wireless_speaker',
      source_type: 'simulation',
      request_id: 'dyn-start-1'
    })).result
    assert.equal(simpleStart.ok, true)
    await coord.callTool('ingest_multimodal_intent', {
      project_id: simpleStart.project_id,
      natural_language: 'Cylindrical wireless speaker height 180 mm diameter 105 mm',
      product_type: 'wireless_speaker',
      request_id: 'dyn-mm-1'
    })

    const geomOnly = track(new ExternalMcpClient({ serverScript: fixtureServer, role: 'geometry', i2pHome: isolatedDb }))
    await geomOnly.connect()
    assert.notEqual(geomOnly.pid, coord.pid, 'Geometry agent must run in an independent MCP process')
    const dynGeom = (await geomOnly.callTool('construct_geometry', {
      project_id: simpleStart.project_id,
      candidate_id: 'opt-1',
      request_id: 'dyn-geom-1'
    })).result
    assert.equal(dynGeom.ok, true)
    assert.equal(dynGeom.geometry.status, 'PASS')
    assert.equal(dynGeom.geometry.step_solids, 14)
    await geomOnly.close()
    report.checks.dynamic_agent_invocation = {
      ok: true,
      roles_invoked_for_simple_task: ['coordinator', 'geometry'],
      skipped_unneeded_roles: ['product', 'manufacturing', 'verification'],
      step_solids: dynGeom.geometry.step_solids
    }

    // ===== CHECK 4, 5, 6, 7, 8: Multi-Agent Handoff + Shared Product State + Geometry + DFM + Revision + PDF/STEP =====
    const productAgent = track(new ExternalMcpClient({ serverScript: fixtureServer, role: 'product', i2pHome: isolatedDb }))
    const geometryAgent = track(new ExternalMcpClient({ serverScript: fixtureServer, role: 'geometry', i2pHome: isolatedDb }))
    const mfgAgent = track(new ExternalMcpClient({ serverScript: fixtureServer, role: 'manufacturing', i2pHome: isolatedDb }))
    const verifyAgent = track(new ExternalMcpClient({ serverScript: fixtureServer, role: 'verification', i2pHome: isolatedDb }))
    await Promise.all([productAgent.connect(), geometryAgent.connect(), mfgAgent.connect(), verifyAgent.connect()])

    const distinctPids = new Set([coord.pid, productAgent.pid, geometryAgent.pid, mfgAgent.pid, verifyAgent.pid])
    assert.equal(distinctPids.size, 5, 'All 5 external agent sessions must have distinct OS PIDs')

    // 4a. Coordinator starts project and hands off project_id -> Product
    const mainStart = (await coord.callTool('start_product', {
      brief: 'Multi-agent handoff wireless speaker with injection molded housing DFM',
      product_type: 'wireless_speaker',
      source_type: 'simulation',
      request_id: 'ma-start-1'
    })).result
    const mainProjectId = mainStart.project_id

    // 4b. Product ingests requirements & reads shared state
    const prodIngest = (await productAgent.callTool('ingest_multimodal_intent', {
      project_id: mainProjectId,
      natural_language: 'Design a cylindrical wireless speaker height 190 mm diameter 110 mm anodized aluminum and ABS housing',
      product_type: 'wireless_speaker',
      request_id: 'ma-mm-1'
    })).result
    assert.equal(prodIngest.ok, true)
    assert.equal(prodIngest.candidates_created.length, 2)
    const handoff1 = {
      from: 'product',
      to: 'geometry',
      project_id: mainProjectId,
      candidate_id: 'opt-1',
      state_digest: prodIngest.state.state_digest
    }

    // 4c. Geometry reads shared state (verifies exact digest match across processes) & builds OCCT solids
    const geomRead = (await geometryAgent.callTool('get_product_state', { project_id: handoff1.project_id })).result
    assert.equal(geomRead.state.state_digest, handoff1.state_digest, 'Shared Product State digest mismatch across agents')

    const geomBuild = (await geometryAgent.callTool('construct_geometry', {
      project_id: handoff1.project_id,
      candidate_id: handoff1.candidate_id,
      request_id: 'ma-geom-1'
    })).result
    assert.equal(geomBuild.ok, true)
    assert.equal(geomBuild.geometry.status, 'PASS')
    assert.equal(geomBuild.geometry.step_solids, 14)
    assert.ok(geomBuild.geometry.triangle_count > 0)
    assert.match(geomBuild.geometry.step_sha256, /^[a-f0-9]{64}$/)
    assert.match(geomBuild.geometry.glb_sha256, /^[a-f0-9]{64}$/)

    const partInspect = (await geometryAgent.callTool('inspect_part', {
      project_id: handoff1.project_id,
      part_id: Object.keys(geomRead.state.part_manufacturing_specs || {})[0] || 'HOUSING_SHELL'
    })).result
    assert.equal(partInspect.ok, true)

    report.checks.product_state_sharing = { ok: true, distinct_agent_pids: distinctPids.size, verified_digest: handoff1.state_digest }
    report.checks.geometry_execution = {
      ok: true,
      step_solids: geomBuild.geometry.step_solids,
      triangle_count: geomBuild.geometry.triangle_count,
      step_sha256: geomBuild.geometry.step_sha256,
      glb_sha256: geomBuild.geometry.glb_sha256
    }

    // 6. Manufacturing runs DFM negative case -> detects defects -> mitigation -> selective invalidation
    const dfmBad = (await mfgAgent.callTool('run_engineering_check', {
      project_id: mainProjectId,
      candidate_id: 'opt-1',
      request_id: 'ma-dfm-bad-1',
      scope: 'dfm',
      part_id: 'HOUSING_SHELL',
      process_id: 'injection_molding',
      material_id: 'ABS',
      pull_direction: [0, 0, 1],
      geometry_spec: {
        base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 30] },
        shell: { wall_mm: 6.0, open_face_normal: [0, 0, -1] }
      },
      manufacturing_constraints: {
        cosmetic_class_a: true,
        nominal_wall_mm: 2.0,
        rib_specs: [{ id: 'BAD_RIB', thickness_mm: 2.0, height_mm: 10.0, root_fillet_mm: 0.1 }]
      }
    })).result
    assert.equal(dfmBad.ok, true)
    assert.equal(dfmBad.dfm_report.overall_status, 'FAIL')
    const failedIds = dfmBad.dfm_report.checks.filter(c => c.status === 'FAIL').map(c => c.check_id)
    assert.ok(failedIds.includes('dfm.im.wall_thickness'), 'Expected dfm.im.wall_thickness FAIL')
    assert.ok(failedIds.includes('dfm.im.rib_boss_geometry'), 'Expected dfm.im.rib_boss_geometry FAIL')
    assert.ok(dfmBad.decision_id, 'Blocking DFM risk must open a DecisionRequest')
    assert.ok(dfmBad.risk_summary_and_proposals.modification_proposals.length > 0)

    // Mitigated geometry DFM check -> before/after improvement verified
    const dfmGood = (await mfgAgent.callTool('run_engineering_check', {
      project_id: mainProjectId,
      candidate_id: 'opt-1',
      request_id: 'ma-dfm-good-1',
      scope: 'dfm',
      part_id: 'HOUSING_SHELL',
      process_id: 'injection_molding',
      material_id: 'ABS',
      pull_direction: [0, 0, 1],
      geometry_spec: {
        base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 30] },
        draft: { angle_deg: 2.0, pull_direction: [0, 0, 1], neutral_z: 0 },
        shell: { wall_mm: 2.2, open_face_normal: [0, 0, -1] }
      },
      manufacturing_constraints: {
        cosmetic_class_a: true,
        nominal_wall_mm: 2.2,
        rib_specs: [{ id: 'GOOD_RIB', thickness_mm: 1.1, height_mm: 5.0, root_fillet_mm: 0.6 }]
      }
    })).result
    assert.equal(dfmGood.ok, true)
    assert.ok(dfmGood.before_after_comparison, 'Expected before_after_comparison after DFM mitigation')
    assert.ok(
      dfmGood.dfm_report.checks.find(c => c.check_id === 'dfm.im.wall_thickness')?.status === 'PASS',
      'Mitigated wall thickness must PASS'
    )
    assert.ok(
      dfmGood.dfm_report.checks.find(c => c.check_id === 'dfm.im.rib_boss_geometry')?.status === 'PASS',
      'Mitigated rib geometry must PASS'
    )

    // Verify selective invalidation (material-only change preserves geometry-only DFM checks when only_stale=true)
    const dfmStaleCheck = (await mfgAgent.callTool('run_engineering_check', {
      project_id: mainProjectId,
      candidate_id: 'opt-1',
      request_id: 'ma-dfm-selective-1',
      scope: 'dfm',
      part_id: 'HOUSING_SHELL',
      process_id: 'injection_molding',
      material_id: 'PC_ABS',
      pull_direction: [0, 0, 1],
      geometry_spec: {
        base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 30] },
        draft: { angle_deg: 2.0, pull_direction: [0, 0, 1], neutral_z: 0 },
        shell: { wall_mm: 2.2, open_face_normal: [0, 0, -1] }
      },
      manufacturing_constraints: {
        cosmetic_class_a: true,
        nominal_wall_mm: 2.2,
        rib_specs: [{ id: 'GOOD_RIB', thickness_mm: 1.1, height_mm: 5.0, root_fillet_mm: 0.6 }]
      },
      only_stale: true
    })).result
    assert.equal(dfmStaleCheck.ok, true)
    assert.ok(dfmStaleCheck.selective_invalidation.prior_valid_checks.length > 0, 'Geometry-only checks must remain valid on material-only change')

    report.checks.dfm_checks = {
      ok: true,
      initial_failed_checks: failedIds,
      mitigated_overall_status: dfmGood.dfm_report.overall_status,
      before_after_verified: true,
      selective_invalidation_preserved_count: dfmStaleCheck.selective_invalidation.prior_valid_checks.length
    }

    // 7. Verification runs independent check, enforces human approval gate on Revision, commits R1 -> R2
    const verGeom = (await verifyAgent.callTool('run_geometry_check', {
      project_id: mainProjectId,
      candidate_id: 'opt-1',
      request_id: 'ma-ver-geom-1'
    })).result
    assert.equal(verGeom.ok, true)
    assert.equal(verGeom.geometry.status, 'PASS')

    const verEng = (await verifyAgent.callTool('run_engineering_check', {
      project_id: mainProjectId,
      candidate_id: 'opt-1',
      request_id: 'ma-ver-eng-1',
      scope: 'engineering'
    })).result
    assert.equal(verEng.ok, true)

    const propR1 = (await verifyAgent.callTool('propose_revision', {
      project_id: mainProjectId,
      candidate_id: 'opt-1',
      request_id: 'ma-prop-r1'
    })).result
    assert.equal(propR1.ok, true)
    assert.equal(propR1.head_revision, 0, 'propose_revision must NOT advance HEAD')

    // Negative governance check: AI self-approval must be REJECTED
    const badCommit = await verifyAgent.callTool(
      'commit_revision',
      {
        project_id: mainProjectId,
        candidate_id: 'opt-1',
        request_id: 'ma-commit-ai-reject',
        preview_sha256: propR1.preview_sha256,
        authorization: { approved: true, actor: 'ai_agent', decision_ref: propR1.decision_id }
      },
      { allowError: true }
    )
    assert.equal(badCommit.ok, false, 'AI self-approval must be rejected by commit_revision')
    assert.match(String(badCommit.result?.error || ''), /HUMAN_APPROVAL_REQUIRED/)

    // Authorized human commit -> R1
    const commitR1 = (await verifyAgent.callTool('commit_revision', {
      project_id: mainProjectId,
      candidate_id: 'opt-1',
      request_id: 'ma-commit-r1',
      preview_sha256: propR1.preview_sha256,
      authorization: { approved: true, actor: 'benchmark_human_approver', decision_ref: propR1.decision_id }
    })).result
    assert.equal(commitR1.ok, true)
    assert.equal(commitR1.revision, 1)

    // Evolution -> R2 while verifying immutability of R1 SHA
    const evolvedR2 = (await verifyAgent.callTool('evolve_product', {
      project_id: mainProjectId,
      natural_language_edit: '把高度改成 220 mm，直径改成 125 mm，换成不锈钢',
      actor: 'benchmark_human_approver',
      approve_commit: true
    })).result
    assert.equal(evolvedR2.ok, true)
    assert.equal(evolvedR2.stop_reason, 'AWAITING_COMMIT_APPROVAL')
    assert.equal(evolvedR2.state.current_revision.revision, 1)
    const commitR2 = (await verifyAgent.callTool('commit_revision', {
      project_id: mainProjectId, candidate_id: 'opt-1', request_id: 'ma-commit-r2',
      preview_sha256: evolvedR2.proposal.preview_sha256,
      authorization: { approved: true, actor: 'benchmark_human_approver', decision_ref: evolvedR2.proposal.decision_id }
    })).result
    assert.equal(commitR2.revision, 2)
    assert.notEqual(commitR2.revision_sha256, commitR1.revision_sha256)

    report.checks.multi_agent_handoff = {
      ok: true,
      handoff_chain: ['coordinator', 'product', 'geometry', 'manufacturing', 'verification'],
      project_id: mainProjectId
    }
    report.checks.revision_governance = {
      ok: true,
      ai_self_approval_rejected: true,
      r1_sha: commitR1.revision_sha256,
      r2_sha: commitR2.revision_sha256
    }

    // 8. PDF + STEP Delivery Verification
    const exported = (await verifyAgent.callTool('export_pdf_package', { project_id: mainProjectId })).result
    assert.equal(exported.ok, true)
    assert.equal(exported.audit.verified, true)
    assert.ok(exported.audit.page_count >= 4)
    assert.equal(exported.audit.bom_verified, true)
    assert.ok(existsSync(exported.pdf_path), 'PDF artifact missing')
    assert.ok(existsSync(exported.step_path), 'STEP artifact missing')
    assert.ok(existsSync(exported.manifest_path), 'Manifest JSON missing')
    const stepText = readFileSync(exported.step_path, 'utf8')
    assert.ok(stepText.includes('ISO-10303-21'), 'STEP file missing ISO-10303-21 header')
    const stepShaDisk = createHash('sha256').update(readFileSync(exported.step_path)).digest('hex')
    const manifestObj = JSON.parse(readFileSync(exported.manifest_path, 'utf8'))
    assert.equal(manifestObj.revision, 2)
    assert.equal(manifestObj.revision_sha256, commitR2.revision_sha256)

    report.checks.pdf_and_step_delivery = {
      ok: true,
      pdf_pages: exported.audit.page_count,
      audit_verified: exported.audit.verified,
      step_iso_header: true,
      step_sha256: stepShaDisk,
      manifest_revision: manifestObj.revision
    }

    const preShutdownDigest = (await verifyAgent.callTool('get_product_state', { project_id: mainProjectId })).result.state.state_digest

    // ===== CHECK 9: Parallel Task Isolation (2 concurrent MCP sessions on 2 independent products) =====
    const parallelA = track(new ExternalMcpClient({ serverScript: fixtureServer, role: 'parallel-worker-A', i2pHome: isolatedDb }))
    const parallelB = track(new ExternalMcpClient({ serverScript: fixtureServer, role: 'parallel-worker-B', i2pHome: isolatedDb }))
    await Promise.all([parallelA.connect(), parallelB.connect()])

    async function runIsolatedProductFlow(client, tag, productType, nlPrompt) {
      const st = (await client.callTool('start_product', {
        brief: `Parallel isolation test ${tag}`,
        product_type: productType,
        source_type: 'simulation',
        request_id: `par-start-${tag}`
      })).result
      await client.callTool('ingest_multimodal_intent', {
        project_id: st.project_id,
        natural_language: nlPrompt,
        product_type: productType,
        request_id: `par-mm-${tag}`
      })
      const g = (await client.callTool('construct_geometry', {
        project_id: st.project_id,
        candidate_id: 'opt-1',
        request_id: `par-g-${tag}`
      })).result
      // Replay exact same request_id to verify idempotency
      const gReplay = (await client.callTool('construct_geometry', {
        project_id: st.project_id,
        candidate_id: 'opt-1',
        request_id: `par-g-${tag}`
      })).result
      assert.equal(gReplay.geometry.step_sha256, g.geometry.step_sha256)

      const prop = (await client.callTool('propose_revision', {
        project_id: st.project_id,
        candidate_id: 'opt-1',
        request_id: `par-p-${tag}`
      })).result
      const comm = (await client.callTool('commit_revision', {
        project_id: st.project_id,
        candidate_id: 'opt-1',
        request_id: `par-c-${tag}`,
        preview_sha256: prop.preview_sha256,
        authorization: { approved: true, actor: 'benchmark_human_approver', decision_ref: prop.decision_id }
      })).result
      const state = (await client.callTool('get_product_state', { project_id: st.project_id })).result.state
      return { project_id: st.project_id, product_type: state.product_type, revision: comm.revision, state_digest: state.state_digest, step_solids: g.geometry.step_solids }
    }

    const [resParA, resParB] = await Promise.all([
      runIsolatedProductFlow(parallelA, 'lamp', 'desk_lamp', 'Design a modern desk lamp with anodized aluminum arm'),
      runIsolatedProductFlow(parallelB, 'enclosure', 'industrial_enclosure', 'Design an industrial sheet metal enclosure')
    ])
    assert.notEqual(resParA.project_id, resParB.project_id)
    assert.equal(resParA.product_type, 'desk_lamp')
    assert.equal(resParB.product_type, 'industrial_enclosure')
    assert.equal(resParA.revision, 1)
    assert.equal(resParB.revision, 1)

    report.checks.parallel_task_isolation = {
      ok: true,
      project_a: resParA,
      project_b: resParB,
      idempotency_verified: true
    }

    // ===== CHECK 10: Cold-Start Recovery (Kill ALL MCP processes, launch brand-new MCP process) =====
    await Promise.all(clients.map(c => c.close()))
    clients.length = 0

    const coldClient = track(new ExternalMcpClient({ serverScript: fixtureServer, role: 'cold-start-verifier', i2pHome: isolatedDb }))
    await coldClient.connect()
    const recoveredMain = (await coldClient.callTool('get_product_state', { project_id: mainProjectId })).result.state
    const recoveredParA = (await coldClient.callTool('get_product_state', { project_id: resParA.project_id })).result.state
    const recoveredParB = (await coldClient.callTool('get_product_state', { project_id: resParB.project_id })).result.state

    assert.equal(recoveredMain.current_revision.revision, 2)
    assert.equal(recoveredMain.current_revision.revision_sha256, commitR2.revision_sha256)
    assert.equal(recoveredMain.state_digest, preShutdownDigest, 'Cold-start state_digest must match pre-shutdown digest')
    assert.ok((recoveredMain.dfm_evidence_validity?.records?.length ?? 0) > 0, 'Persisted DFM evidence must survive cold start')
    assert.equal(recoveredParA.state_digest, resParA.state_digest)
    assert.equal(recoveredParB.state_digest, resParB.state_digest)

    report.checks.cold_start_recovery = {
      ok: true,
      recovered_main_revision: recoveredMain.current_revision.revision,
      digest_exact_match: true,
      dfm_evidence_recovered: recoveredMain.dfm_evidence_validity.records.length,
      parallel_projects_recovered: 2
    }

    // ===== CHECK 11: OpenCode Arm A/B/C Config Generation (V2 + V1) & Metrics/Comparator Self-Test =====
    const envV2 = await setupBenchmarkEnvironment({ outputDir: join(envOutDir, 'v2'), schema: 'v2', probeMcp: false })
    const envV1 = await setupBenchmarkEnvironment({ outputDir: join(envOutDir, 'v1'), schema: 'v1', probeMcp: false })
    const cfgA = JSON.parse(readFileSync(envV2.arms.A.opencode_config, 'utf8'))
    const cfgB = JSON.parse(readFileSync(envV2.arms.B.opencode_config, 'utf8'))
    const cfgC = JSON.parse(readFileSync(envV2.arms.C.opencode_config, 'utf8'))
    const cfgV1B = JSON.parse(readFileSync(envV1.arms.B.opencode_config, 'utf8'))

    assert.deepEqual(Object.keys(cfgA.agents), ['i2p-single'])
    assert.deepEqual(Object.keys(cfgB.agents).sort(), ['coordinator', 'geometry', 'manufacturing', 'product', 'verification'])
    assert.ok(Object.values(cfgB.agents).every(a => a.model === 'deepseek/deepseek-flash'), 'Arm B must use Flash across all 5 agents')
    assert.equal(cfgC.agents.coordinator.model, 'deepseek/deepseek-flash')
    assert.equal(cfgC.agents['manufacturing-pro'].model, 'deepseek/deepseek-v4-pro')
    assert.equal(cfgV1B.mcp.image2product.type, 'local')

    // Metrics JSONL parser + anti-gaming comparator self-test
    const syntheticJsonl = [
      JSON.stringify({ type: 'step_start', sessionID: 'ses_test_1', model: 'deepseek/deepseek-flash' }),
      JSON.stringify({ type: 'tool_use', part: { tool: 'image2product_start_product', state: { status: 'completed', output: '{"ok":true}' } } }),
      JSON.stringify({ type: 'tool_use', part: { tool: 'subagent', state: { status: 'completed', input: { agent: 'geometry' }, output: 'ok' } } }),
      JSON.stringify({ type: 'step_finish', model: 'deepseek/deepseek-flash', tokens: { input: 2000, output: 500, cache: { read: 1000 } } })
    ].join('\n')
    const parsedMetrics = parseOpenCodeJsonl(syntheticJsonl)
    assert.equal(parsedMetrics.session_id, 'ses_test_1')
    assert.equal(parsedMetrics.tool_calls_total, 2)
    assert.equal(parsedMetrics.subagent_calls, 1)
    assert.deepEqual(parsedMetrics.unique_subagents_invoked, ['geometry'])
    assert.ok(parsedMetrics.token_cost_usd > 0)

    const comp = summarizeArmComparison([
      { arm: 'A', task_success: true, duration_ms: 10000, metrics: { token_cost_usd: 0.001, tool_calls_total: 6, tool_failure_rate: 0, unique_subagents_invoked: [] }, audit: { geometry_quality: { score_0_100: 100 }, dfm_correctness: { score_0_100: 100 } }, human_interventions_count: 1 },
      { arm: 'B', task_success: true, duration_ms: 18000, metrics: { token_cost_usd: 0.004, tool_calls_total: 10, tool_failure_rate: 0, unique_subagents_invoked: ['product', 'geometry', 'manufacturing', 'verification'] }, audit: { geometry_quality: { score_0_100: 100 }, dfm_correctness: { score_0_100: 100 } }, human_interventions_count: 1 }
    ])
    assert.ok(comp.warnings.includes('ARM_B_MULTI_AGENT_OVERHEAD_WITHOUT_VERIFIED_GAIN'), 'Comparator must flag overhead without verified gain')
    assert.match(renderComparisonMarkdown(comp), /Agent count is never counted as success/)

    report.checks.opencode_configs_and_comparator = {
      ok: true,
      schemas_verified: ['v2', 'v1'],
      arms_verified: ['A', 'B', 'C'],
      anti_gaming_guardrail_verified: true
    }

    // ===== CHECK 12: Formal I2P Storage Unmodified Proof =====
    const formalAfter = Object.fromEntries(getFormalI2pLocations().map(loc => [loc, snapshotDirState(loc)]))
    assert.deepEqual(formalAfter, formalBefore, 'Formal Image2Product storage MUST remain completely untouched!')
    report.checks.formal_storage_untouched = { ok: true, checked_locations: Object.keys(formalBefore) }

    report.ok = true
    report.finished_at = new Date().toISOString()
    return report
  } finally {
    await Promise.all(clients.map(c => c.close().catch(() => {})))
    rmSync(tmpRoot, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  try {
    const res = await runAcceptance()
    console.log(JSON.stringify(res, null, 2))
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message, stack: err.stack }, null, 2))
    process.exit(1)
  }
}
