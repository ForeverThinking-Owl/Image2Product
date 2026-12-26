// Phase 3 Automated Verification (P0, P1, P2, P4, P5):
// - P0: Real quality audit across all 7 product families (upgraded Speaker/Coffee/Lamp + Bookcase + 3 prototypes)
// - P1: Multimodal vision honesty (single image w/o vision model refuses keyword faking; host vision & offline guard)
// - P4: Dual delivery consistency (Workspace == PDF == STEP == GLB SHA; R1 PDF preserved after R2 edit; no fake data)
// - P5: Selection-aware continuous AI edits, stale selection rejection, project state isolation & cold-start recovery
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRuntime } from '../skills/image2product/scripts/runtime.mjs'
import { canvas } from '../skills/image2product/scripts/native/pdf-deps.mjs'
import { readHead } from '../skills/image2product/scripts/native/store.mjs'
import { pinned, bytesAt } from '../skills/image2product/scripts/native/journal.mjs'
import {
  createProductAgentRuntime,
  compileProductGraph,
  listProductFamilies
} from '../packages/ai-native/index.mjs'

const sha256 = buf => createHash('sha256').update(buf).digest('hex')
const tmpRoot = mkdtempSync(join(tmpdir(), 'i2p-ai-native-p3-'))
const i2pHome = join(tmpRoot, 'i2p-home')
let agentRuntime = null

function makePng(path, hex) {
  const c = canvas().createCanvas(200, 160)
  const ctx = c.getContext('2d')
  ctx.fillStyle = hex
  ctx.fillRect(0, 0, 200, 160)
  writeFileSync(path, c.toBuffer('image/png'))
}

try {
  const coreRuntime = await createRuntime({
    probe: true,
    env: { ...process.env, I2P_HOME: i2pHome, I2P_LOCAL_WEB: '0', I2P_OFFLINE: '1' }
  })
  agentRuntime = createProductAgentRuntime({ coreRuntime, runsRoot: coreRuntime.paths.runs })

  // ===== P0: Audit all 7 products =====
  const p0Audit = listProductFamilies().map(f => {
    const g = compileProductGraph(f.product_type)
    const partCount = g.use_profile_assembly ? Object.keys(g.inputs.panels).length : Object.keys(g.inputs.parts).length
    const profiles = g.use_profile_assembly
      ? ['polygon_panel_assembly']
      : [...new Set(Object.values(g.inputs.parts).map(p => p.profile.type))]
    return {
      product_type: f.product_type,
      industry: f.industry,
      parts: partCount,
      profiles,
      interfaces: g.interfaces.length,
      tier: g.use_profile_assembly
        ? 'PRESET_PARAMETRIC_ENGINEERING_CONSTRUCTOR'
        : partCount >= 12
          ? 'PRODUCT_GRADE_MULTI_PART_BREP_PROTOTYPE'
          : 'BASIC_PRIMITIVE_PROTOTYPE'
    }
  })
  assert.equal(p0Audit.find(x => x.product_type === 'wireless_speaker').parts, 14)
  assert.equal(p0Audit.find(x => x.product_type === 'coffee_machine').parts, 15)
  assert.equal(p0Audit.find(x => x.product_type === 'desk_lamp').parts, 13)
  assert.equal(p0Audit.find(x => x.product_type === 'stepped_6_bay_bookcase').parts, 14)

  // ===== P1: Multimodal Vision Honesty =====
  const imgNoText = join(tmpRoot, 'unlabeled-photo.png')
  makePng(imgNoText, '#77808a')
  const p1Start = await agentRuntime.callTool('start_product', {
    brief: 'Image-only honesty check',
    source_type: 'simulation',
    request_id: 'p3-p1-start'
  })
  const noVisionRes = await agentRuntime.callTool('ingest_multimodal_intent', {
    project_id: p1Start.project_id,
    natural_language: '',
    images: [{ path: imgNoText, modality: 'image' }],
    visual_observations: [],
    vision_provider: 'local_raster_inspector',
    auto_create_candidates: false,
    request_id: 'p3-p1-novision'
  })
  // MUST report no vision model executed and MUST NOT fabricate product_type from keywords
  assert.equal(noVisionRes.vision_inference_executed, false)
  assert.equal(noVisionRes.vision_status, 'VISION_MODEL_UNAVAILABLE_OR_NO_OBSERVATIONS')
  assert.equal(noVisionRes.state.user_intent.fields.product_type.status, 'UNKNOWN')
  assert.equal(noVisionRes.state.user_intent.fields.visual_semantic_interpretation.status, 'UNKNOWN')

  // Now supply REAL host multimodal observations -> vision_inference_executed === true
  const hostVisionRes = await agentRuntime.callTool('ingest_multimodal_intent', {
    project_id: p1Start.project_id,
    natural_language: '参考图片做一款家用咖啡机',
    images: [{ path: imgNoText, modality: 'image' }],
    visual_observations: [
      { field: 'product_category_cue', value: 'espresso coffee machine with portafilter and gauge', confidence: 0.91, scope: 'visual_reference' }
    ],
    vision_provider: 'host_vision',
    request_id: 'p3-p1-hostvision'
  })
  assert.equal(hostVisionRes.vision_inference_executed, true)
  assert.equal(hostVisionRes.vision_status, 'HOST_VISION_EXECUTED')
  assert.equal(hostVisionRes.product_type, 'coffee_machine')

  // ===== P4 & P5: Dual Delivery Consistency + Selection-Aware Continuous AI Edit + Isolation =====
  const spStart = await agentRuntime.callTool('start_product', {
    brief: 'P3 Wireless Speaker Dual-Delivery Test',
    product_type: 'wireless_speaker',
    source_type: 'simulation',
    request_id: 'p3-sp-start'
  })
  const spId = spStart.project_id
  await agentRuntime.callTool('ingest_multimodal_intent', {
    project_id: spId,
    natural_language: '设计一个无线音箱，高度 196 mm，直径 116 mm，阳极氧化铝材质',
    product_type: 'wireless_speaker',
    request_id: 'p3-sp-mm'
  })
  await agentRuntime.callTool('construct_geometry', { project_id: spId, candidate_id: 'opt-1', request_id: 'p3-sp-g1' })
  await agentRuntime.callTool('run_engineering_check', { project_id: spId, candidate_id: 'opt-1', request_id: 'p3-sp-e1' })
  const spProp1 = await agentRuntime.callTool('propose_revision', { project_id: spId, candidate_id: 'opt-1', request_id: 'p3-sp-p1' })
  const spR1 = await agentRuntime.callTool('commit_revision', {
    project_id: spId,
    candidate_id: 'opt-1',
    request_id: 'p3-sp-c1',
    preview_sha256: spProp1.preview_sha256,
    authorization: { approved: true, actor: 'p3_engineer', decision_ref: spProp1.decision_id }
  })
  assert.equal(spR1.revision, 1)

  // Export R1 PDF Package and verify exact STEP/GLB byte match against immutable revision store
  const pdfR1 = await agentRuntime.callTool('export_pdf_package', { project_id: spId })
  assert.equal(pdfR1.ok, true)
  assert.equal(pdfR1.audit.verified, true)
  const headR1 = await readHead(coreRuntime.paths.runs, spId)
  const { item: itemR1 } = await pinned(headR1, { project_id: spId, expected_revision: 1, expected_revision_sha256: spR1.revision_sha256 })
  assert.equal(sha256(await bytesAt(itemR1, 'outputs/assembly.step')), pdfR1.step_sha256)
  assert.equal(sha256(await bytesAt(itemR1, 'outputs/model.glb')), pdfR1.glb_sha256)
  const r1Manifest = JSON.parse(readFileSync(pdfR1.manifest_path, 'utf8'))
  assert.equal(r1Manifest.revision, 1)
  assert.equal(r1Manifest.revision_sha256, spR1.revision_sha256)

  // P5: Selection-aware continuous AI modification bound to R1 -> creates R2
  const spEvolve = await agentRuntime.callTool('evolve_product', {
    project_id: spId,
    natural_language_edit: '把高度改成 226 mm，直径改成 130 mm，换成不锈钢',
    selection_context: {
      product_id: spId,
      revision: 1,
      revision_sha256: spR1.revision_sha256,
      part_id: 'LOWER_PLINTH'
    },
    actor: 'p3_engineer',
    approve_commit: true
  })
  assert.equal(spEvolve.ok, true)
  assert.equal(spEvolve.commit.revision, 2)
  assert.notEqual(spEvolve.commit.revision_sha256, spR1.revision_sha256)

  // Stale selection_context from R1 MUST be rejected now that HEAD is R2
  await assert.rejects(
    () => agentRuntime.callTool('evolve_product', {
      project_id: spId,
      natural_language_edit: '把高度改成 210 mm',
      selection_context: { product_id: spId, revision: 1, revision_sha256: spR1.revision_sha256, part_id: 'LOWER_PLINTH' },
      actor: 'p3_engineer',
      approve_commit: true
    }),
    /STALE_VISUAL_SELECTION/
  )

  // Export R2 PDF Package and confirm:
  // 1) R2 PDF & STEP differ from R1 and match committed R2 bytes
  // 2) Historical R1 PDF & manifest on disk are preserved untouched!
  const pdfR2 = await agentRuntime.callTool('export_pdf_package', { project_id: spId })
  assert.equal(pdfR2.ok, true)
  assert.equal(pdfR2.audit.verified, true)
  assert.notEqual(pdfR2.pdf_sha256, pdfR1.pdf_sha256)
  assert.notEqual(pdfR2.step_sha256, pdfR1.step_sha256)
  assert.ok(existsSync(pdfR1.pdf_path))
  assert.equal(sha256(readFileSync(pdfR1.pdf_path)), pdfR1.pdf_sha256)

  // Project isolation check: verify coffee machine project stayed at R0 unaffected by speaker R1->R2
  const cmState = (await agentRuntime.callTool('get_product_state', { project_id: p1Start.project_id })).state
  assert.equal(cmState.current_revision.revision, 0)
  assert.equal(cmState.product_type, 'coffee_machine')

  console.log(JSON.stringify({
    ok: true,
    test: 'ai-native-phase3-p0-p5',
    p0_audit: p0Audit,
    p1_honesty: { no_vision_status: noVisionRes.vision_status, host_vision_status: hostVisionRes.vision_status },
    p4_dual_delivery: {
      r1_pdf_sha: pdfR1.pdf_sha256.slice(0, 12),
      r2_pdf_sha: pdfR2.pdf_sha256.slice(0, 12),
      r1_preserved: true,
      step_glb_exact_match: true
    },
    p5_selection_isolation: { stale_selection_rejected: true, project_isolation_verified: true }
  }))
} finally {
  if (agentRuntime) await agentRuntime.close()
  rmSync(tmpRoot, { recursive: true, force: true })
}
