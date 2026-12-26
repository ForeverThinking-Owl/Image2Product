// Phase 2 Comprehensive Verification Suite:
// 1. CLI Agent-Agnostic install/upgrade/diagnose/uninstall across Gemini/Codex/Claude/DSH/Pi/Doubao + conflict guard
// 2. Real JSON-RPC 2.0 stdio MCP Server tool discovery & execution
// 3. Real multimodal image + sketch + NL intake + vision provider offline guard
// 4. Multi-industry ProductConstructionGraph OCCT WASM validation across ALL 6 new products
// 5. Continuous NL evolution + construction failure recovery + Revision update
// 6. Dynamic PDF Product Package + independent STEP/GLB + pdfjs/Skia readback audit (Bookcase + Speaker)
// 7. Cold-start workspace state recovery
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { createRuntime } from '../skills/image2product/scripts/runtime.mjs'
import { canvas } from '../skills/image2product/scripts/native/pdf-deps.mjs'
import {
  createProductAgentRuntime,
  createVisionProviderRegistry,
  listProductFamilies
} from '../packages/ai-native/index.mjs'

const tmpRoot = mkdtempSync(join(tmpdir(), 'i2p-ai-native-p2-'))
const profileDir = join(tmpRoot, 'agent-profiles')
const i2pHome = join(tmpRoot, 'i2p-home')
const imgDir = join(tmpRoot, 'ref-images')
let agentRuntime = null

function runCliJson(args) {
  const proc = spawnSync(process.execPath, ['packages/ai-native/cli.mjs', ...args], {
    encoding: 'utf8',
    timeout: 20000,
    env: { ...process.env, I2P_HOME: i2pHome, I2P_OFFLINE: '1', I2P_LOCAL_WEB: '0' }
  })
  assert.equal(proc.status, 0, `CLI failed (${args.join(' ')}): ${proc.stderr || proc.stdout}`)
  return JSON.parse(proc.stdout.trim())
}

function makeTestPng(filePath, bgHex, drawFn) {
  const cMod = canvas()
  const surf = cMod.createCanvas(240, 180)
  const ctx = surf.getContext('2d')
  ctx.fillStyle = bgHex
  ctx.fillRect(0, 0, 240, 180)
  if (drawFn) drawFn(ctx)
  writeFileSync(filePath, surf.toBuffer('image/png'))
}

try {
  // ===== 1. Agent-Agnostic CLI: hosts, install, upgrade, diagnose, uninstall, conflict guard =====
  const ver = runCliJson(['version'])
  assert.equal(ver.compatible, true)
  assert.equal(ver.node_ok, true)

  const hostsRes = runCliJson(['hosts', '--profile-dir', profileDir])
  assert.equal(hostsRes.ok, true)
  assert.ok(hostsRes.hosts.length >= 9)
  assert.equal(hostsRes.hosts.find(h => h.id === 'dsh').protocol, 'native-cordis-plugin')
  assert.equal(hostsRes.hosts.find(h => h.id === 'doubao').protocol, 'cli-json')
  assert.equal(hostsRes.hosts.find(h => h.id === 'gemini').protocol, 'mcp-stdio+skill')

  for (const host of ['gemini', 'codex', 'claude', 'dsh', 'pi', 'doubao']) {
    const inst = runCliJson(['install', '--host', host, '--profile-dir', profileDir])
    assert.equal(inst.ok, true)
    assert.equal(inst.action, 'installed')
    assert.ok(existsSync(inst.config_path))

    // Idempotent second install
    const noop = runCliJson(['install', '--host', host, '--profile-dir', profileDir])
    assert.equal(noop.ok, true)

    // Diagnose verifies config + real MCP probe
    const diag = runCliJson(['diagnose', '--host', host, '--profile-dir', profileDir])
    assert.equal(diag.ok, true)
    assert.equal(diag.mcp_probe.ok, true)
    assert.equal(diag.mcp_probe.tool_count, 17)
    assert.equal(diag.host_check.managed_entry_present, true)

    // Upgrade
    const upg = runCliJson(['upgrade', '--host', host, '--profile-dir', profileDir])
    assert.equal(upg.ok, true)
    assert.equal(upg.action, 'upgraded')

    // Uninstall preserves user projects
    const uninst = runCliJson(['uninstall', '--host', host, '--profile-dir', profileDir])
    assert.equal(uninst.ok, true)
    assert.equal(uninst.user_projects_preserved, true)
  }

  // Verify custom user config is NEVER overwritten
  const customGeminiPath = join(profileDir, '.gemini/antigravity/mcp_config.json')
  writeFileSync(customGeminiPath, JSON.stringify({ mcpServers: { image2product: { command: 'custom-user-cmd' } } }))
  const conflictProc = spawnSync(process.execPath, ['packages/ai-native/cli.mjs', 'install', '--host', 'gemini', '--profile-dir', profileDir], {
    encoding: 'utf8',
    env: { ...process.env, I2P_OFFLINE: '1' }
  })
  assert.notEqual(conflictProc.status, 0)
  assert.match(conflictProc.stderr, /CUSTOM_CONFIG_CONFLICT_REFUSE_OVERWRITE/)

  // ===== 2. Real JSON-RPC 2.0 Stdio MCP Server tool calls =====
  const mcpMsgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'p2-test', version: '1.0' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'inspect_product_capabilities', arguments: {} } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'start_product', arguments: { brief: 'MCP wireless speaker test', product_type: 'wireless_speaker', source_type: 'simulation', request_id: 'mcp-start-1' } } }
  ]
  const mcpProc = spawnSync(process.execPath, ['packages/ai-native/mcp-server.mjs'], {
    input: mcpMsgs.map(m => JSON.stringify(m)).join('\n') + '\n',
    encoding: 'utf8',
    timeout: 20000,
    env: { ...process.env, I2P_HOME: i2pHome, I2P_OFFLINE: '1', I2P_LOCAL_WEB: '0' }
  })
  assert.equal(mcpProc.status, 0, mcpProc.stderr)
  const mcpOut = mcpProc.stdout.trim().split(/\r?\n/).map(l => JSON.parse(l))
  assert.equal(mcpOut.find(m => m.id === 2).result.tools.length, 17)
  const capPayload = JSON.parse(mcpOut.find(m => m.id === 3).result.content[0].text)
  assert.equal(capPayload.local_methods_count, 36)
  assert.equal(capPayload.supported_product_families.length, 7)
  const startPayload = JSON.parse(mcpOut.find(m => m.id === 4).result.content[0].text)
  assert.equal(startPayload.ok, true)
  const speakerProjectId = startPayload.project_id

  // ===== 3. Real Multimodal Image + Sketch + NL Intake + Vision Provider Guards =====
  const coreRuntime = await createRuntime({
    probe: true,
    env: { ...process.env, I2P_HOME: i2pHome, I2P_LOCAL_WEB: '0', I2P_OFFLINE: '1' }
  })
  agentRuntime = createProductAgentRuntime({ coreRuntime, runsRoot: coreRuntime.paths.runs })

  // Confirm remote vision API blocks cleanly when I2P_OFFLINE=1
  const vReg = createVisionProviderRegistry()
  process.env.I2P_OFFLINE = '1'
  await assert.rejects(
    () => vReg.get('gemini_api_vision').analyze({ images: [], authorized: true, api_key: 'test' }),
    /VISION_API_BLOCKED_OFFLINE_MODE/
  )

  const photoPath = join(tmpRoot, 'speaker-photo.png')
  const sketchPath = join(tmpRoot, 'speaker-sketch.png')
  makeTestPng(photoPath, '#5f6770', ctx => { ctx.fillStyle = '#9aa3ad'; ctx.fillRect(70, 20, 100, 140) })
  makeTestPng(sketchPath, '#ffffff', ctx => { ctx.strokeStyle = '#111111'; ctx.lineWidth = 2; ctx.strokeRect(80, 25, 80, 130) })

  const mmRes = await agentRuntime.callTool('ingest_multimodal_intent', {
    project_id: speakerProjectId,
    natural_language: '参考这两张图设计一个圆柱形无线音箱，高度 185 mm，直径 108 mm，阳极氧化铝机身',
    images: [
      { path: photoPath, modality: 'image', caption: 'Front acoustic reference' },
      { path: sketchPath, modality: 'sketch', caption: 'Proportion line sketch' }
    ],
    visual_observations: [
      { field: 'silhouette_form', value: 'cylindrical_tower_with_mesh_wrap', confidence: 0.92, scope: 'visual_reference', note: 'Host vision identified cylindrical body and upper mesh grille' },
      { field: 'height_mm', value: 240, confidence: 0.55, scope: 'visual_reference', note: 'Rough visual height estimate differing from user text' }
    ],
    sketch_notes: ['Top status ring centered on cap'],
    request_id: 'mm-speaker-1'
  })
  assert.equal(mmRes.ok, true)
  assert.equal(mmRes.product_type, 'wireless_speaker')
  assert.equal(mmRes.attachments.length, 2)
  assert.equal(mmRes.attachments[0].width_px, 240)
  assert.equal(mmRes.attachments[1].modality, 'sketch')
  assert.equal(mmRes.candidates_created.length, 2)
  assert.equal(mmRes.state.user_intent.fields.silhouette_form.status, 'VISUALLY_OBSERVED')
  assert.equal(mmRes.state.user_intent.fields.reference_image_aspect_ratio.status, 'VISUALLY_OBSERVED')

  // ===== 4. Construct Wireless Speaker R1 -> NL Evolution R2 -> Failure Recovery -> PDF Package =====
  const g1 = await agentRuntime.callTool('construct_geometry', { project_id: speakerProjectId, candidate_id: 'opt-1', request_id: 'sp-g1' })
  assert.equal(g1.ok, true)
  assert.equal(g1.geometry.status, 'PASS')
  assert.equal(g1.geometry.step_solids, 14)

  const e1 = await agentRuntime.callTool('run_engineering_check', { project_id: speakerProjectId, candidate_id: 'opt-1', request_id: 'sp-e1' })
  assert.equal(e1.ok, true)
  assert.equal(e1.overall_status, 'INCOMPLETE') // Honest: L3 electronics/drop checks not yet implemented!

  const p1 = await agentRuntime.callTool('propose_revision', { project_id: speakerProjectId, candidate_id: 'opt-1', request_id: 'sp-p1' })
  assert.equal(p1.ok, true)
  const c1 = await agentRuntime.callTool('commit_revision', {
    project_id: speakerProjectId,
    candidate_id: 'opt-1',
    request_id: 'sp-c1',
    preview_sha256: p1.preview_sha256,
    authorization: { approved: true, actor: 'p2_tester', decision_ref: p1.decision_id }
  })
  assert.equal(c1.ok, true)
  assert.equal(c1.revision, 1)

  // Verify Prototype Complete (NOT Engineering Complete because L3 electronics checks are INCOMPLETE)
  const spStateR1 = (await agentRuntime.callTool('get_product_state', { project_id: speakerProjectId })).state
  assert.equal(spStateR1.completion_state.state, 'PROTOTYPE_COMPLETE')
  assert.equal(spStateR1.completion_state.engineering_complete, false)
  assert.equal(spStateR1.completion_state.production_ready, false)

  // Natural-language continuous modification -> R2
  const spEvolve = await agentRuntime.callTool('evolve_product', {
    project_id: speakerProjectId,
    natural_language_edit: '把高度改成 220 mm，直径改成 125 mm，换成不锈钢',
    actor: 'p2_tester',
    approve_commit: true
  })
  assert.equal(spEvolve.ok, true)
  assert.equal(spEvolve.commit.revision, 2)
  assert.equal(spEvolve.state.material_assignments.default_material_id, 'SS_304_BRUSHED')

  // Construction failure recovery test (out-of-bounds diameter 999 mm -> safe recovery, HEAD stays R2!)
  const spFailRecover = await agentRuntime.callTool('evolve_product', {
    project_id: speakerProjectId,
    natural_language_edit: '把直径改成 999 mm',
    actor: 'p2_tester',
    approve_commit: true
  })
  assert.equal(spFailRecover.ok, false)
  assert.equal(spFailRecover.recovered, true)
  assert.equal(spFailRecover.head_preserved_at_revision, 2)

  // Export & independently verify PDF Product Package for Wireless Speaker R2
  const spPdf = await agentRuntime.callTool('export_pdf_package', { project_id: speakerProjectId })
  assert.equal(spPdf.ok, true)
  assert.equal(spPdf.audit.verified, true)
  assert.equal(spPdf.audit.page_count, 4)
  assert.equal(spPdf.completion_state.state, 'PROTOTYPE_COMPLETE')
  assert.ok(existsSync(spPdf.pdf_path))
  assert.ok(existsSync(spPdf.step_path))
  assert.ok(existsSync(spPdf.manifest_path))

  // ===== 5. Multi-Industry OCCT WASM Verification across ALL remaining 5 new product families =====
  const multiIndustrySummary = []
  for (const productType of ['desk_lamp', 'insulated_tumbler', 'coffee_machine', 'power_tool_housing', 'industrial_enclosure']) {
    const st = await agentRuntime.callTool('start_product', {
      brief: `Multi-industry verification: ${productType}`,
      product_type: productType,
      source_type: 'simulation',
      request_id: `mi-start-${productType}`
    })
    assert.equal(st.ok, true)
    const mm = await agentRuntime.callTool('ingest_multimodal_intent', {
      project_id: st.project_id,
      natural_language: `Design a ${productType.replaceAll('_', ' ')}`,
      product_type: productType,
      request_id: `mi-mm-${productType}`
    })
    const gm = await agentRuntime.callTool('construct_geometry', {
      project_id: st.project_id,
      candidate_id: 'opt-1',
      request_id: `mi-g-${productType}`
    })
    assert.equal(gm.ok, true)
    assert.equal(gm.geometry.status, 'PASS')
    const eng = await agentRuntime.callTool('run_engineering_check', {
      project_id: st.project_id,
      candidate_id: 'opt-1',
      request_id: `mi-e-${productType}`
    })
    assert.equal(eng.ok, true)
    const prop = await agentRuntime.callTool('propose_revision', {
      project_id: st.project_id,
      candidate_id: 'opt-1',
      request_id: `mi-p-${productType}`
    })
    const comm = await agentRuntime.callTool('commit_revision', {
      project_id: st.project_id,
      candidate_id: 'opt-1',
      request_id: `mi-c-${productType}`,
      preview_sha256: prop.preview_sha256,
      authorization: { approved: true, actor: 'p2_tester', decision_ref: prop.decision_id }
    })
    assert.equal(comm.ok, true)
    assert.equal(comm.revision, 1)
    multiIndustrySummary.push({
      product_type: productType,
      step_solids: gm.geometry.step_solids,
      dimensions_mm: comm.dimensions_mm,
      revision: comm.revision
    })
  }

  // ===== 6. Stepped 6-Bay Bookcase PDF Package (Engineering Complete) + Cold-Start Recovery =====
  const bcStart = await agentRuntime.callTool('start_product', {
    brief: 'Stepped 6-bay bookcase PDF verification',
    product_type: 'stepped_6_bay_bookcase',
    source_type: 'simulation',
    request_id: 'bc-pdf-start'
  })
  await agentRuntime.phase1Loop.startFromNaturalLanguage({
    project_id: bcStart.project_id,
    natural_language: '帮我设计一个阶梯六格书架，能竖放 32 cm 高的文件夹，总宽不超过 960 mm，深度 300 mm，用 18 mm 桦木多层板。',
    run_id: 'bc1'
  })
  const bcR1 = await agentRuntime.phase1Loop.confirmAndConstruct({
    project_id: bcStart.project_id,
    selected_candidate_id: 'opt-1',
    confirmed_parameters: { shelf_load_N: 100, deflection_limit_mm: 2.0 },
    actor: 'p2_tester',
    approve_commit: true,
    run_id: 'bc2'
  })
  assert.equal(bcR1.ok, true)

  const bcPdf = await agentRuntime.callTool('export_pdf_package', { project_id: bcStart.project_id })
  assert.equal(bcPdf.ok, true)
  assert.equal(bcPdf.audit.verified, true)
  assert.equal(bcPdf.audit.page_count, 4)
  assert.equal(bcPdf.completion_state.state, 'ENGINEERING_COMPLETE')

  // Cold-start recovery using brand-new runtime instance
  const freshCore = await createRuntime({
    probe: true,
    env: { ...process.env, I2P_HOME: i2pHome, I2P_LOCAL_WEB: '0', I2P_OFFLINE: '1' }
  })
  const freshAgent = createProductAgentRuntime({ coreRuntime: freshCore, runsRoot: freshCore.paths.runs })
  const recoveredSpeaker = await freshAgent.enrichState(speakerProjectId)
  assert.equal(recoveredSpeaker.current_revision.revision, 2)
  assert.equal(recoveredSpeaker.state_digest, spEvolve.state.state_digest)
  assert.equal(recoveredSpeaker.product_type, 'wireless_speaker')
  await freshAgent.close()

  console.log(JSON.stringify({
    ok: true,
    test: 'ai-native-phase2-full',
    cli_hosts_verified: ['gemini', 'codex', 'claude', 'dsh', 'pi', 'doubao'],
    mcp_tools_verified: 17,
    multimodal_attachments_verified: 2,
    wireless_speaker_r2: { revision: 2, dims: spEvolve.commit.dimensions_mm, completion: spPdf.completion_state.state, pdf_pages: spPdf.audit.page_count },
    stepped_bookcase_r1_pdf: { revision: 1, completion: bcPdf.completion_state.state, pdf_pages: bcPdf.audit.page_count },
    multi_industry_products_verified: multiIndustrySummary,
    total_product_families: listProductFamilies().length,
    failure_recovery_verified: true,
    cold_start_recovery_verified: true
  }))
} finally {
  if (agentRuntime) await agentRuntime.close()
  rmSync(tmpRoot, { recursive: true, force: true })
}
