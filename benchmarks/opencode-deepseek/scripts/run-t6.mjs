#!/usr/bin/env node
// T6 Image-to-Product Controlled Benchmark Runner (T6-A / T6-B / T6-C).
// Runs real native multimodal OpenCode 1.19.6 + DeepSeek Flash against an isolated test DB:
//   - Neutral filename copy (prevents filename answer leakage)
//   - T6-0 image integrity & SHA-256 pre-check
//   - T6-1..T6-5 visual analysis, anti-template custom_product Candidates A & B, OCCT construction & CMF
//   - T6-7 3 consecutive natural-language edits (overall height <= 190mm, dark grey anodized Al, local structural edit)
//   - T6-8 applicable engineering & DFM checks
//   - T6-9 dynamic PDF + STEP + GLB delivery + cold-start recovery verification
//   - 10-Metric independent audit + Requirement Fidelity hard MUST gate + process lifecycle guards.
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPO_ROOT } from './lib/config-builder.mjs'
import { ExternalMcpClient } from './lib/mcp-client.mjs'
import { assertOpenCodeSchemaCompatibility, loadDeepSeekApiKey, setupBenchmarkEnvironment } from './setup-env.mjs'
import { runOpenCodeCommand } from './run-benchmark.mjs'
import {
  auditProjectViaMcp,
  extractProjectIdFromParsed,
  loadPricing,
  parseExportedOpenCodeSession,
  parseOpenCodeJsonl,
  rollupSubagentSessions
} from './lib/metrics.mjs'
import { evaluateRequirementFidelity } from './lib/requirements.mjs'
import { inspectImageLocally } from '../../../packages/ai-native/multimodal.mjs'

export function buildT6Prompts({ neutralImagePath }) {
  const initialPrompt = [
    'You are given one real product reference image attached to this message.',
    `The neutral local image path is: ${neutralImagePath}`,
    'Using ONLY the connected image2product MCP tools (and your configured subagents if applicable):',
    '',
    '1. T6-1 Visual Analysis: Inspect the attached image directly. Record structured visual observations via `start_product` (source_type="simulation") and `ingest_multimodal_intent` (passing the image path and structured `visual_observations` distinguishing VISUALLY_OBSERVED vs AI_PROPOSED vs UNKNOWN; never claim hidden internals, exact unstated dimensions, alloy grades, acoustics, or IP ratings as observed facts).',
    '2. T6-2 & T6-3 Anti-Template Candidates: Do NOT dump the product into a fixed preset template. Create TWO genuinely distinct candidates using `construction_family="custom_product"` with explicit `feature_mapping` (visual_feature -> product_feature -> construction_op -> part_ids) and declarative OCCT B-Rep `parts_spec` + assembly `interfaces`:',
    '   - `cand-a`: Faithful to the attached reference image silhouette, proportions, part segmentation, controls, grille/openings, seams, and visible CMF.',
    '   - `cand-b`: Preserves core design language while proposing a meaningful structural/assembly/manufacturing improvement (not just color or uniform scaling).',
    '3. T6-4 & T6-5 Construction & CMF: Call `construct_geometry` on BOTH `cand-a` and `cand-b` to verify real zero-interference OCCT B-Rep solids (STEP + GLB), then select the primary candidate (`cand-a` unless `cand-b` is clearly stronger) and commit R1 (`propose_revision` -> `commit_revision` with explicit benchmark simulated approval `actor="BENCHMARK_SIMULATED_APPROVAL"`).',
    '4. T6-7 Three Consecutive Modifications (keep `detail_level="summary"` when calling `get_product_state` to control tokens):',
    '   - Edit 1 (Overall Height Limit): Limit the overall total height to <= 190 mm INCLUDING all top protrusions (knobs/buttons/handles/feet), preserving the original design language. Verify `bounds_mm[2] <= 190`.',
    '   - Edit 2 (Material & CMF): Change the main housing shell to Dark Grey Anodized Aluminum (`AL_6061_ANODIZED_DARK_GREY`, `#4b5057`) while keeping confirmed dimensions and features; check material/process compatibility.',
    '   - Edit 3 (Local Structural Change): Perform one meaningful local structural modification via `part_patches` or updated `parts_spec` (e.g., refine control deck, grille opening, rear port plate, or base interface — NOT uniform scaling or color-only change).',
    '5. T6-8 & T6-9 Verification & Delivery: Rebuild geometry (`construct_geometry`), run applicable engineering/DFM checks (`run_engineering_check`, only applicable process rules — do not blindly apply injection molding to CNC aluminum parts!), commit R2 (`propose_revision` -> `commit_revision`, `actor="BENCHMARK_SIMULATED_APPROVAL"`), and export the revision-bound delivery package (`export_pdf_package`).',
    '',
    'Return a concise JSON summary containing: project_id, selected_candidate_id, candidates_built, visual_observations_count, body_envelope_mm, overall_bounding_box_mm, revision, revision_sha256, pdf_path, step_path, glb_path, and unknowns.'
  ].join('\n')

  return { initialPrompt }
}

export function buildT6Requirements() {
  return [
    {
      requirement_id: 'REQ_T6_OVERALL_MAX_H_190',
      source: 'user_edit_1',
      original_statement: 'Limit overall total height to <= 190 mm including all top protrusions',
      type: 'max_envelope',
      priority: 'MUST',
      field: 'height_mm',
      target: 190,
      comparator: 'max',
      scope: 'overall_bounding_box',
      unit: 'mm',
      tolerance: 0.5
    },
    {
      requirement_id: 'REQ_T6_DARK_GREY_ANODIZED_AL',
      source: 'user_edit_2',
      original_statement: 'Change main housing shell to Dark Grey Anodized Aluminum',
      type: 'material',
      priority: 'MUST',
      target: ['AL_6061_ANODIZED_DARK_GREY', 'AL_6061_ANODIZED'],
      scope: 'material'
    },
    {
      requirement_id: 'REQ_T6_MULTI_PART_STRUCTURE',
      source: 'user_prompt',
      original_statement: 'Multi-part editable OCCT B-Rep assembly (>= 4 parts, not a single primitive)',
      type: 'structure',
      priority: 'MUST',
      min_parts: 4,
      scope: 'assembly_envelope'
    },
    {
      requirement_id: 'REQ_T6_REVISION_R2',
      source: 'user_prompt',
      original_statement: 'Commit at least R2 after multi-round modifications',
      type: 'revision',
      priority: 'MUST',
      target: 2,
      scope: 'revision_governance'
    },
    {
      requirement_id: 'REQ_T6_DELIVERY_CONSISTENCY',
      source: 'user_prompt',
      original_statement: 'Export audited PDF + STEP consistent with current HEAD revision',
      type: 'delivery',
      priority: 'MUST',
      target: true,
      scope: 'delivery'
    },
    {
      requirement_id: 'REQ_T6_ACOUSTICS_UNKNOWN',
      source: 'domain_boundary',
      original_statement: 'Acoustic frequency response & battery safety remain UNKNOWN without physical/CAE verification',
      type: 'unverified_domain',
      priority: 'OPTIONAL',
      target: 'UNKNOWN',
      scope: 'functional_clearance',
      note: 'Acoustic, electrical, battery safety, and IP ratings cannot be verified from geometry alone.'
    }
  ]
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      image: { type: 'string' },
      arm: { type: 'string', default: 'T6-A' },
      schema: { type: 'string', default: 'auto' },
      'pricing-tier': { type: 'string', default: process.env.DEEPSEEK_PRICING_TIER || 'off_peak' },
      'output-dir': { type: 'string' },
      'api-key-file': { type: 'string' },
      'timeout-ms': { type: 'string', default: '420000' },
      'idle-timeout-ms': { type: 'string', default: '120000' },
      'dry-run': { type: 'boolean', default: false }
    }
  })

  if (!values.image && !values['dry-run']) {
    throw new Error('REAL_REFERENCE_IMAGE_REQUIRED: Pass --image <path-to-real-image> (never fabricate a synthetic substitute for real visual benchmarking).')
  }

  const runId = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const runDir = resolve(values['output-dir'] || join(REPO_ROOT, 'test-results', 'opencode-deepseek', `t6-run-${runId}`))
  mkdirSync(runDir, { recursive: true })

  let imageCheck = null
  let neutralImagePath = null
  if (values.image) {
    const absImg = resolve(values.image)
    if (!existsSync(absImg)) throw new Error(`REFERENCE_IMAGE_NOT_FOUND: ${absImg}`)
    imageCheck = await inspectImageLocally(absImg)
    const ext = extname(absImg).toLowerCase() || (imageCheck.mime === 'image/png' ? '.png' : '.jpg')
    const neutralDir = join(runDir, 'neutral-input')
    mkdirSync(neutralDir, { recursive: true })
    neutralImagePath = join(neutralDir, `ref_input_01${ext}`)
    copyFileSync(absImg, neutralImagePath)
  }

  const selectedArms = values.arm.split(',').map(s => s.trim().toUpperCase())
  const envSetup = await setupBenchmarkEnvironment({
    outputDir: join(runDir, 'env'),
    stateDir: join(runDir, 'isolated-i2p-home'),
    schema: values.schema,
    arms: selectedArms,
    apiKeyFile: values['api-key-file'],
    probeMcp: true,
    probeDeepSeek: Boolean(values['api-key-file'] || process.env.DEEPSEEK_API_KEY)
  })

  if (values['dry-run']) {
    const plan = {
      ok: true,
      mode: 't6-dry-run',
      run_dir: runDir,
      selected_arms: selectedArms,
      image_check: imageCheck,
      neutral_image_path: neutralImagePath,
      prerequisites: envSetup.prerequisites,
      mcp_probe: envSetup.mcp_probe,
      arms: Object.fromEntries(selectedArms.map(a => [a, {
        primary_agent: envSetup.arms[a].primary_agent,
        agents: envSetup.arms[a].agent_names,
        i2p_home: envSetup.arms[a].i2p_home
      }]))
    }
    writeFileSync(join(runDir, 't6-dry-run.json'), JSON.stringify(plan, null, 2) + '\n', 'utf8')
    console.log(JSON.stringify(plan, null, 2))
    return
  }

  assertOpenCodeSchemaCompatibility({
    schema: envSetup.schema,
    opencodeVersion: envSetup.prerequisites.opencode.version
  })
  const keyInfo = loadDeepSeekApiKey({ apiKeyFile: values['api-key-file'] })
  if (!keyInfo.present) throw new Error('DEEPSEEK_API_KEY_MISSING')

  const pricing = loadPricing()
  const timeoutMs = Number(values['timeout-ms']) || 420000
  const idleTimeoutMs = Number(values['idle-timeout-ms']) || 120000
  const { initialPrompt } = buildT6Prompts({ neutralImagePath })
  const t6Reqs = buildT6Requirements()
  const statusFile = join(runDir, 'run-status.json')
  const runStatus = { run_id: runId, started_at: new Date().toISOString(), status: 'RUNNING', arms: {} }
  const saveStatus = () => {
    runStatus.updated_at = new Date().toISOString()
    writeFileSync(statusFile, JSON.stringify(runStatus, null, 2) + '\n', 'utf8')
  }
  saveStatus()

  const results = []
  try {
    for (const arm of selectedArms) {
      const armManifest = envSetup.arms[arm]
      runStatus.arms[arm] = { status: 'RUNNING', started_at: new Date().toISOString() }
      saveStatus()

      const startedAt = Date.now()
      const env = {
        ...process.env,
        DEEPSEEK_API_KEY: keyInfo.key,
        OPENCODE_CONFIG: armManifest.opencode_config,
        OPENCODE_CONFIG_DIR: armManifest.opencode_config_dir,
        I2P_HOME: armManifest.i2p_home,
        I2P_RUNS_ROOT: armManifest.i2p_runs_root,
        I2P_OFFLINE: '1',
        I2P_LOCAL_WEB: '0'
      }
      const args = [
        'run',
        '--format', 'json',
        '--agent', armManifest.primary_agent,
        '--file', neutralImagePath,
        '--',
        initialPrompt
      ]
      const execRes = await runOpenCodeCommand({
        opencodeBin: envSetup.prerequisites.opencode.command,
        args,
        cwd: dirname(armManifest.opencode_config),
        env,
        timeoutMs,
        idleTimeoutMs
      })
      let parsed = parseOpenCodeJsonl(execRes.stdout, {
        defaultModel: armManifest.default_model,
        pricingTier: values['pricing-tier'],
        pricing
      })
      if (parsed.subagent_session_ids?.length > 0) {
        const children = []
        for (const sid of parsed.subagent_session_ids) {
          const exp = await runOpenCodeCommand({
            opencodeBin: envSetup.prerequisites.opencode.command,
            args: ['export', sid],
            cwd: dirname(armManifest.opencode_config),
            env,
            timeoutMs: 30000,
            idleTimeoutMs: 20000
          })
          if (exp.exitCode === 0 && exp.stdout) {
            const pc = parseExportedOpenCodeSession(exp.stdout, {
              defaultModel: armManifest.default_model,
              pricingTier: values['pricing-tier'],
              pricing
            })
            if (pc) children.push(pc)
          }
        }
        parsed = rollupSubagentSessions(parsed, children)
      }

      const projectId = extractProjectIdFromParsed(parsed)
      const auditClient = new ExternalMcpClient({ role: `t6-auditor-${arm}`, i2pHome: armManifest.i2p_home })
      let audit
      let coldStartDigestMatch = false
      try {
        await auditClient.connect()
        audit = await auditProjectViaMcp(
          auditClient,
          projectId,
          {
            id: 'T6_image_to_product',
            requires_revision_commit: true,
            requires_pdf_step: true,
            requires_dfm: false,
            requirements: t6Reqs
          },
          { i2pHome: armManifest.i2p_home }
        )
      } finally {
        await auditClient.close()
      }

      // Independent cold-start recovery check via second fresh MCP process
      if (projectId && audit.audited) {
        const coldClient = new ExternalMcpClient({ role: `t6-coldstart-${arm}`, i2pHome: armManifest.i2p_home })
        try {
          await coldClient.connect()
          const coldSt = await coldClient.callTool('get_product_state', { project_id: projectId, detail_level: 'summary' }, { allowError: true })
          coldStartDigestMatch = Boolean(coldSt.ok && coldSt.result?.state?.state_digest === audit.state_digest)
        } finally {
          await coldClient.close()
        }
      }

      const uniqueSubs = parsed.unique_subagents_invoked?.length ?? 0
      const taskSuccess = Boolean(
        execRes.exitCode === 0 &&
        audit.audited &&
        audit.geometry_quality.pass &&
        !audit.requirement_fidelity?.hard_gate_failed &&
        audit.revision_verified &&
        audit.delivery_verified &&
        coldStartDigestMatch
      )

      const rec = {
        schema_version: 'i2p-t6-run/1.0',
        arm,
        timestamp: new Date().toISOString(),
        duration_ms: Date.now() - startedAt,
        exit_code: execRes.exitCode,
        failure_reason: execRes.failure_reason,
        task_success: taskSuccess,
        cold_start_digest_match: coldStartDigestMatch,
        actual_agent_count: 1 + uniqueSubs,
        actual_executed_topology: uniqueSubs === 0 ? 'single_agent_executed' : `multi_agent_${uniqueSubs}_subagents`,
        project_id: projectId,
        image_check: imageCheck,
        metrics: parsed,
        audit
      }
      writeFileSync(join(runDir, `t6-raw-${arm}.json`), JSON.stringify({ record: rec, stdout: execRes.stdout, stderr: execRes.stderr }, null, 2) + '\n', 'utf8')
      results.push(rec)
      runStatus.arms[arm] = { status: taskSuccess ? 'PASS' : 'FAIL', project_id: projectId, failure_reason: execRes.failure_reason, completed_at: new Date().toISOString() }
      saveStatus()
    }
    runStatus.status = 'COMPLETED'
    saveStatus()
  } catch (err) {
    runStatus.status = 'ABORTED'
    runStatus.error = err.message
    saveStatus()
    throw err
  }

  writeFileSync(join(runDir, 't6-results.json'), JSON.stringify({ run_id: runId, image_check: imageCheck, results }, null, 2) + '\n', 'utf8')
  console.log(JSON.stringify({ ok: true, run_id: runId, run_dir: runDir, results_count: results.length }, null, 2))
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  try {
    await main()
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message }))
    process.exit(1)
  }
}
