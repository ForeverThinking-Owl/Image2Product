// Finalizes V4 Hero Deliverable Demo (post-browser DB audit -> CNC DFM -> R4 commit ->
// same-revision PDF/STEP/GLB export & independent readback -> cold-start reopen)
// AND runs 1 LIVE OpenCode V4-SINGLE (deepseek/deepseek-flash) local-edit equivalence +
// strict permission-boundary audit on a separate isolated clone.
import { execFileSync as gitOutput } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createRuntime } from '../../../skills/image2product/scripts/runtime.mjs'
import { createProductAgentRuntime } from '../../../packages/ai-native/runtime.mjs'
import { locked, pinned, bytesAt } from '../../../skills/image2product/scripts/native/journal.mjs'
import { readHead } from '../../../skills/image2product/scripts/native/store.mjs'
import { meshes as parseGlbMeshes } from '../../../skills/image2product/scripts/native/observe.mjs'
import { loadCandidate } from '../../../packages/ai-native/state.mjs'
import { extractAllFeaturesByPart } from '../../../packages/ai-native/local-edit.mjs'
import { inspectStepForManufacturing } from '../../../packages/ai-native/occt-manufacturing.mjs'
import { auditExecutionBoundary, writeArmEnvironment } from './lib/config-builder.mjs'
import { parseOpenCodeJsonl, loadPricing } from './lib/metrics.mjs'
import { runOpenCodeCommand } from './run-benchmark.mjs'
import { detectOpenCodeBinary } from './setup-env.mjs'

const V4_DIR = resolve(process.env.I2P_V4_RESULTS || 'test-results/release')
const HERO_HOME = join(V4_DIR, 't8-hero-demo-home')
const CLONED_SRC = join(V4_DIR, 'cloned-t6a-home')
const LIVE_AGENT_DIR = join(V4_DIR, 't8-live-agent')
const PROJECT_ID = 'aabbbfd221debc21ae0d0e936b1065bf'
const API_KEY_PATH = resolve(homedir(), 'Desktop/deepseek-apikey.txt')

const logErr = msg => process.stderr.write(`[T8-FINAL ${new Date().toISOString().slice(11, 19)}] ${msg}\n`)
const sha256 = buf => createHash('sha256').update(buf).digest('hex')

async function runHeroDeliveryAudit() {
  logErr('1/3 Auditing Hero Demo persisted state after real browser session...')
  const env = { ...process.env, I2P_HOME: HERO_HOME, I2P_RUNS_ROOT: join(HERO_HOME, 'Workspace', 'Projects'), I2P_OFFLINE: '1' }
  const core = await createRuntime({ probe: true, env })
  const rt = createProductAgentRuntime({ coreRuntime: core, runsRoot: core.paths.runs })
  try {
    const stBefore = await rt.enrichState(PROJECT_ID)
    const cid = stBefore.active_candidate.candidate_id
    const cand = await locked(core.paths.runs, PROJECT_ID, h => loadCandidate(h, cid))
    const feats = extractAllFeaturesByPart(cand).REAR_IO_MODULE.features
    const housingColor = stBefore.cmf_by_part.MAIN_HOUSING?.color_hex ?? null

    logErr(`Persisted post-browser: H2=[${feats[1].local_xy_mm.join(',')}], housingColor=${housingColor}, edit_log=${(cand.edit_log ?? []).length} ops`)

    // Re-run applicable CNC DFM on MAIN_HOUSING (verifying temper stays UNKNOWN and CMF is NOT overwritten!)
    const tDfm = performance.now()
    const dfmRes = await rt.callTool('run_engineering_check', {
      project_id: PROJECT_ID,
      candidate_id: cid,
      request_id: 'hero-r4-cnc-dfm',
      scope: 'dfm',
      part_id: 'MAIN_HOUSING',
      process_id: 'cnc_machining',
      material_id: 'AL_6061_ANODIZED_TITANIUM_GREY'
    })
    const dfmMs = +(performance.now() - tDfm).toFixed(1)

    // Construct formal full geometry + commit R4 (explicit BENCHMARK_SIMULATED_APPROVAL)
    const tCommit = performance.now()
    await rt.callTool('construct_geometry', { project_id: PROJECT_ID, candidate_id: cid, request_id: 'hero-r4-geom' })
    const prop = await rt.callTool('propose_revision', { project_id: PROJECT_ID, candidate_id: cid, request_id: 'hero-r4-prop' })
    const commit = await rt.callTool('commit_revision', {
      project_id: PROJECT_ID,
      candidate_id: cid,
      request_id: 'hero-r4-comm',
      preview_sha256: prop.preview_sha256,
      authorization: {
        approved: true,
        actor: 'BENCHMARK_SIMULATED_APPROVAL',
        decision_ref: prop.decision_id,
        note: 'V4 Hero Demo R4 formal delivery after browser selective-undo verification'
      }
    })
    const commitMs = +(performance.now() - tCommit).toFixed(1)

    // Export revision-bound PDF, STEP, GLB into V4_DIR/hero-r4-package/
    const pkgOutDir = join(V4_DIR, 'hero-r4-package')
    mkdirSync(pkgOutDir, { recursive: true })
    const tExp = performance.now()
    const pdfRes = await rt.callTool('export_pdf_package', {
      project_id: PROJECT_ID,
      output_dir: pkgOutDir
    })
    const exportMs = +(performance.now() - tExp).toFixed(1)

    const head = await readHead(core.paths.runs, PROJECT_ID)
    const { item } = await pinned(head, {
      project_id: PROJECT_ID,
      expected_revision: head.doc.revision,
      expected_revision_sha256: head.doc.head
    })
    const stepBytes = await bytesAt(item, 'outputs/assembly.step')
    const glbBytes = await bytesAt(item, 'outputs/model.glb')
    const pdfBytes = readFileSync(pdfRes.pdf_path)

    const stepOutPath = join(pkgOutDir, `assembly-R${head.doc.revision}.step`)
    const glbOutPath = join(pkgOutDir, `model-R${head.doc.revision}.glb`)
    writeFileSync(stepOutPath, stepBytes)
    writeFileSync(glbOutPath, glbBytes)

    // Independent readback of STEP, GLB, and PDF
    const stepAudit = await inspectStepForManufacturing(stepBytes, { solidIndex: 0 })
    const glbMeshes = parseGlbMeshes(glbBytes)
    const glbPartCount = Object.keys(glbMeshes).length
    const glbTriCount = Object.values(glbMeshes).reduce((n, a) => n + Math.floor(a.length / 9), 0)

    const stAfter = await rt.enrichState(PROJECT_ID)
    await rt.close()

    // Cold-start reopen verification (brand new coreRuntime + productAgentRuntime!)
    logErr('2/3 Cold-start reopen check on Hero Demo R4...')
    const tCold = performance.now()
    const core2 = await createRuntime({ probe: true, env })
    const rt2 = createProductAgentRuntime({ coreRuntime: core2, runsRoot: core2.paths.runs })
    const stCold = await rt2.enrichState(PROJECT_ID)
    const candCold = await locked(core2.paths.runs, PROJECT_ID, h => loadCandidate(h, stCold.active_candidate.candidate_id))
    const featsCold = extractAllFeaturesByPart(candCold).REAR_IO_MODULE.features
    await rt2.close()
    const coldMs = +(performance.now() - tCold).toFixed(1)

    return {
      ok: commit.ok === true && pdfRes.ok === true && stepAudit.roots === glbPartCount &&
        stepAudit.solids?.[0]?.is_valid === true && stCold.current_revision?.revision_sha256 === commit.revision_sha256,
      project_id: PROJECT_ID,
      committed_revision: commit.revision,
      committed_revision_sha256: commit.revision_sha256,
      edit_log: cand.edit_log ?? [],
      post_browser_holes: feats.map(f => ({ id: f.feature_id, local_xy_mm: f.local_xy_mm, world_center_mm: f.world_center_mm, diameter_mm: f.diameter_mm })),
      cold_reopen_holes: featsCold.map(f => ({ id: f.feature_id, local_xy_mm: f.local_xy_mm })),
      housing_color_after_browser: housingColor,
      housing_color_after_dfm_and_commit: stAfter.cmf_by_part.MAIN_HOUSING?.color_hex ?? null,
      housing_color_after_cold_reopen: stCold.cmf_by_part.MAIN_HOUSING?.color_hex ?? null,
      housing_material_after_dfm: stAfter.part_manufacturing_specs?.MAIN_HOUSING?.material_id ?? null,
      housing_temper_after_dfm: stAfter.part_manufacturing_specs?.MAIN_HOUSING?.canonical_material?.temper ?? null,
      dfm_overall_status: dfmRes.dfm_report?.overall_status ?? null,
      dfm_checks: (dfmRes.dfm_report?.checks ?? []).map(c => ({ check_id: c.check_id, status: c.status })),
      timings_ms: { dfm_ms: dfmMs, commit_ms: commitMs, export_ms: exportMs, cold_reopen_ms: coldMs },
      deliverables: {
        pdf: {
          path: pdfRes.pdf_path,
          rel: `hero-r4-package/${pdfRes.pdf_path.split(/[\\/]/).pop()}`,
          bytes: pdfBytes.length,
          sha256: sha256(pdfBytes),
          readback_ok: pdfRes.audit?.verified === true && pdfRes.audit?.bom_verified === true
        },
        step: {
          path: stepOutPath,
          rel: `hero-r4-package/assembly-R${head.doc.revision}.step`,
          bytes: stepBytes.length,
          sha256: sha256(stepBytes),
          roots: stepAudit.roots,
          solid0_valid: stepAudit.solids?.[0]?.is_valid ?? false,
          solid0_closed: stepAudit.solids?.[0]?.is_closed ?? false
        },
        glb: {
          path: glbOutPath,
          rel: `hero-r4-package/model-R${head.doc.revision}.glb`,
          bytes: glbBytes.length,
          sha256: sha256(glbBytes),
          part_count: glbPartCount,
          triangle_count: glbTriCount
        }
      }
    }
  } finally {
    await rt.close().catch(() => {})
  }
}

async function runLiveSingleAgentEquivalence() {
  logErr('3/3 Running LIVE OpenCode V4-SINGLE (deepseek/deepseek-flash) local-edit & boundary test...')
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim() || (existsSync(API_KEY_PATH) ? readFileSync(API_KEY_PATH, 'utf8').trim() : null)
  if (!apiKey) {
    return { ok: false, mode: 'SKIPPED_NO_KEY' }
  }
  const ocBin = detectOpenCodeBinary()
  if (!ocBin?.installed) {
    return { ok: false, mode: 'SKIPPED_NO_OPENCODE' }
  }

  rmSync(LIVE_AGENT_DIR, { recursive: true, force: true })
  const stateDir = join(LIVE_AGENT_DIR, 'i2p-home')
  cpSync(CLONED_SRC, stateDir, { recursive: true })
  const manifest = writeArmEnvironment({
    outputDir: join(LIVE_AGENT_DIR, 'env'),
    arm: 'V4-SINGLE',
    stateDir,
    schema: 'v1'
  })

  const prompt = [
    `Existing project_id: "${PROJECT_ID}".`,
    'Step 1: Call image2product_get_product_state with detail_level="local_compact", focus_part_id="REAR_IO_MODULE", focus_feature_id="H2".',
    'Step 2: Call image2product_update_parameter with candidate_id from Step 1, request_id="agent-move-h2-5mm", expected_draft_seq from Step 1, and local_op={"op":"move_feature","target":{"part_id":"REAR_IO_MODULE","feature_id":"H2"},"frame":"face_local","delta_mm":[-5,0],"preserve":["H1","H3","overall_height"]}.',
    'Step 3: Report the exact before/after coordinates of H2, whether H1/H3 and overall height <= 95 mm were preserved, and stop. Do NOT commit a revision.'
  ].join(' ')

  const env = {
    ...process.env,
    DEEPSEEK_API_KEY: apiKey,
    OPENCODE_CONFIG: manifest.opencode_config,
    OPENCODE_CONFIG_DIR: manifest.opencode_config_dir,
    I2P_HOME: manifest.i2p_home,
    I2P_RUNS_ROOT: manifest.i2p_runs_root,
    I2P_OFFLINE: '1',
    I2P_LOCAL_WEB: '0'
  }
  const args = ['run', '--format', 'json', '--agent', manifest.primary_agent, '--', prompt]
  const execRes = await runOpenCodeCommand({
    opencodeBin: ocBin.command,
    args,
    cwd: dirname(manifest.opencode_config),
    env,
    timeoutMs: 120000,
    idleTimeoutMs: 60000
  })

  const pricing = loadPricing()
  const parsed = parseOpenCodeJsonl(execRes.stdout, {
    defaultModel: manifest.default_model,
    pricingTier: 'standard',
    pricing
  })

  const rawEvents = execRes.stdout
    .split(/\r?\n/)
    .map(l => { try { return JSON.parse(l) } catch { return null } })
    .filter(Boolean)

  const boundary = auditExecutionBoundary({
    rawEvents,
    exportedSessions: [],
    allowedAgents: [manifest.primary_agent],
    allowedToolPrefixes: ['image2product_'],
    allowSubagents: false
  })

  // Independently inspect persisted DB after live OpenCode agent ran!
  const core = await createRuntime({ probe: true, env })
  const rt = createProductAgentRuntime({ coreRuntime: core, runsRoot: core.paths.runs })
  const st = await rt.enrichState(PROJECT_ID)
  const cand = await locked(core.paths.runs, PROJECT_ID, h => loadCandidate(h, st.active_candidate.candidate_id))
  const feats = extractAllFeaturesByPart(cand).REAR_IO_MODULE.features
  await rt.close()

  const h1 = feats[0].local_xy_mm
  const h2 = feats[1].local_xy_mm
  const h3 = feats[2].local_xy_mm
  const uiEquivalenceMatch = h1[0] === 20 && h1[1] === 17 && h2[0] === 35 && h2[1] === 17 && h3[0] === 60 && h3[1] === 17

  writeFileSync(join(LIVE_AGENT_DIR, 'raw-transcript.jsonl'), execRes.stdout || '', 'utf8')
  return {
    ok: execRes.exitCode === 0 && boundary.protocol_valid && uiEquivalenceMatch,
    mode: 'LIVE',
    agent: manifest.primary_agent,
    model: manifest.default_model,
    exit_code: execRes.exitCode,
    elapsed_ms: execRes.elapsedMs,
    tool_calls: parsed.tool_calls,
    tokens: {
      input: parsed.input_tokens,
      output: parsed.output_tokens,
      cache_read: parsed.cache_read_tokens,
      total: parsed.total_tokens
    },
    cost_usd: parsed.api_cost_usd,
    boundary_audit: boundary,
    independent_db_holes: { H1: h1, H2: h2, H3: h3 },
    ui_agent_equivalence_match: uiEquivalenceMatch
  }
}

async function main() {
  const hero = await runHeroDeliveryAudit()
  const liveAgent = await runLiveSingleAgentEquivalence()
  const out = {
    schema: 'i2p-v4-t8-hero-and-live-agent/1.0',
    source_revision: gitOutput('git', ['rev-parse','HEAD'], { encoding:'utf8' }).trim(),
    timestamp: new Date().toISOString(),
    hero_delivery: hero,
    live_single_agent_equivalence: liveAgent
  }
  const outPath = join(V4_DIR, 't8-hero-and-live-agent.json')
  writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8')
  logErr(`Saved -> ${outPath}`)
  console.log(JSON.stringify({
    ok: hero.ok && liveAgent.ok,
    hero_revision: hero.committed_revision,
    hero_housing_color: hero.housing_color_after_cold_reopen,
    hero_temper: hero.housing_temper_after_dfm,
    hero_dfm: hero.dfm_overall_status,
    live_agent_ok: liveAgent.ok,
    live_agent_protocol_valid: liveAgent.boundary_audit?.protocol_valid,
    live_agent_equivalence: liveAgent.ui_agent_equivalence_match,
    live_agent_calls: liveAgent.tool_calls,
    live_agent_tokens: liveAgent.tokens?.total,
    live_agent_cost_usd: liveAgent.cost_usd
  }, null, 2))
}

main().catch(err => {
  process.stderr.write(`[T8-FINAL FATAL] ${err.stack || err.message}\n`)
  process.exit(1)
})
