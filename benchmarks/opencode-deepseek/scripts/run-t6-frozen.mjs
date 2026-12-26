#!/usr/bin/env node
// Frozen Controlled T6-A / T6-B / T6-C Image-to-Product Benchmark Runner.
// Identical frozen conditions across all 3 arms:
//   - Same neutral photo copy (ref_input_01.jpg from T6-01.jpg)
//   - Same DeepSeek Flash base model (zero Pro escalation, zero forced subagent quota)
//   - Same blind MCP-only permissions (no repo file reads, no web search)
//   - Separate isolated test DB and separate OpenCode sessions per arm
//   - Phase 1: Blind image understanding -> Candidate A & B -> OCCT build -> render_view -> R1 commit
//   - Phase 2: Autonomous Visual Observation & Refinement (compare ref_input_01.jpg vs rendered 3D PNG -> refine -> R2)
//   - Phase 3: 3 Consecutive NL Modifications (Overall H <= 95 mm, Dark Grey Anodized Al, Local Structural Edit)
//              + applicable engineering/DFM checks -> R3 commit -> PDF+STEP+GLB export
//   - Phase 4: Independent MCP Audit + Requirement Fidelity Hard Gate + Cold-Start Recovery.
import { parseArgs } from 'node:util'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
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
import { inspectImageLocally } from '../../../packages/ai-native/multimodal.mjs'

function mergePhaseMetrics(phases) {
  const byModel = {}
  const uniqueSubs = new Set()
  let hit = 0, miss = 0, out = 0, reasoning = 0, cost = 0, repCost = 0, hasRep = false
  let calls = 0, mcpCalls = 0, subCalls = 0, errs = 0
  let coordTokens = 0, subTokens = 0, coordCost = 0, subCost = 0
  for (const p of phases) {
    if (!p) continue
    hit += p.tokens?.input_cache_hit ?? 0
    miss += p.tokens?.input_cache_miss ?? 0
    out += p.tokens?.output ?? 0
    cost += p.token_cost_usd ?? 0
    if (typeof p.reported_cost_usd === 'number') { repCost += p.reported_cost_usd; hasRep = true }
    calls += p.tool_calls_total ?? 0
    mcpCalls += p.mcp_tool_calls ?? 0
    subCalls += p.subagent_calls ?? 0
    errs += p.tool_error_count ?? 0
    coordTokens += p.coordinator_tokens_total ?? p.tokens?.total ?? 0
    subTokens += p.subagent_tokens_total ?? 0
    coordCost += p.coordinator_cost_usd ?? p.token_cost_usd ?? 0
    subCost += p.subagent_cost_usd ?? 0
    for (const s of p.unique_subagents_invoked ?? []) uniqueSubs.add(s)
    for (const [m, b] of Object.entries(p.tokens?.by_model ?? {})) {
      reasoning += b.reasoning ?? 0
      const cur = byModel[m] ?? { model: m, input_cache_hit: 0, input_cache_miss: 0, output: 0, reasoning: 0, cost_usd: 0 }
      cur.input_cache_hit += b.input_cache_hit
      cur.input_cache_miss += b.input_cache_miss
      cur.output += b.output
      cur.reasoning += b.reasoning ?? 0
      cur.cost_usd = Number((cur.cost_usd + b.cost_usd).toFixed(6))
      byModel[m] = cur
    }
  }
  return {
    tokens: { input_cache_hit: hit, input_cache_miss: miss, output: out, reasoning, total: hit + miss + out, by_model: byModel },
    token_cost_usd: Number(cost.toFixed(6)),
    reported_cost_usd: hasRep ? Number(repCost.toFixed(6)) : null,
    coordinator_tokens_total: coordTokens,
    subagent_tokens_total: subTokens,
    coordinator_cost_usd: Number(coordCost.toFixed(6)),
    subagent_cost_usd: Number(subCost.toFixed(6)),
    tool_calls_total: calls,
    mcp_tool_calls: mcpCalls,
    subagent_calls: subCalls,
    unique_subagents_invoked: [...uniqueSubs],
    tool_error_count: errs,
    tool_failure_rate: calls > 0 ? Number((errs / calls).toFixed(4)) : 0
  }
}

async function runPhase({ opencodeBin, armManifest, prompt, attachFiles = [], apiKey, pricingTier, pricing, timeoutMs, idleTimeoutMs }) {
  const env = {
    ...process.env,
    DEEPSEEK_API_KEY: apiKey,
    OPENCODE_CONFIG: armManifest.opencode_config,
    OPENCODE_CONFIG_DIR: armManifest.opencode_config_dir,
    I2P_HOME: armManifest.i2p_home,
    I2P_RUNS_ROOT: armManifest.i2p_runs_root,
    I2P_OFFLINE: '1',
    I2P_LOCAL_WEB: '0'
  }
  const validFiles = attachFiles.filter(f => f && existsSync(f))
  const args = [
    'run', '--format', 'json',
    '--agent', armManifest.primary_agent,
    ...validFiles.flatMap(f => ['--file', resolve(f)]),
    '--', prompt
  ]
  process.stderr.write(`[PROGRESS ${new Date().toISOString().slice(11, 19)}] PHASE_START agent=${armManifest.primary_agent} files=${validFiles.length}\n`)
  const execRes = await runOpenCodeCommand({ opencodeBin, args, cwd: dirname(armManifest.opencode_config), env, timeoutMs, idleTimeoutMs })
  process.stderr.write(`[PROGRESS ${new Date().toISOString().slice(11, 19)}] PHASE_END agent=${armManifest.primary_agent} exit=${execRes.exitCode} elapsed=${(execRes.elapsedMs / 1000).toFixed(1)}s${execRes.failure_reason ? ` reason=${execRes.failure_reason}` : ''}\n`)
  let parsed = parseOpenCodeJsonl(execRes.stdout, { defaultModel: armManifest.default_model, pricingTier, pricing })
  if (parsed.subagent_session_ids?.length > 0) {
    const children = []
    for (const sid of parsed.subagent_session_ids) {
      const exp = await runOpenCodeCommand({ opencodeBin, args: ['export', sid], cwd: dirname(armManifest.opencode_config), env, timeoutMs: 30000, idleTimeoutMs: 20000 })
      if (exp.exitCode === 0 && exp.stdout) {
        const pc = parseExportedOpenCodeSession(exp.stdout, { defaultModel: armManifest.default_model, pricingTier, pricing })
        if (pc) children.push(pc)
      }
    }
    parsed = rollupSubagentSessions(parsed, children)
  }
  return { execRes, parsed }
}

const FROZEN_REQUIREMENTS = [
  {
    requirement_id: 'REQ_T6_OVERALL_MAX_H_95',
    source: 'user_edit_1',
    original_statement: 'Limit overall total height (including all top/bottom protrusions) to <= 95 mm',
    type: 'max_envelope',
    priority: 'MUST',
    field: 'height_mm',
    target: 95,
    comparator: 'max',
    scope: 'overall_bounding_box',
    unit: 'mm',
    tolerance: 0.5
  },
  {
    requirement_id: 'REQ_T6_DARK_GREY_ANODIZED_AL',
    source: 'user_edit_2',
    original_statement: 'Change main housing shell to Dark Grey Anodized Aluminum (AL_6061_ANODIZED_DARK_GREY)',
    type: 'material',
    priority: 'MUST',
    target: ['AL_6061_ANODIZED_DARK_GREY', 'AL_6061_ANODIZED'],
    scope: 'material'
  },
  {
    requirement_id: 'REQ_T6_MULTI_PART_CUSTOM',
    source: 'user_prompt',
    original_statement: 'Anti-template multi-part editable OCCT B-Rep assembly (>= 6 parts)',
    type: 'structure',
    priority: 'MUST',
    min_parts: 6,
    scope: 'assembly_envelope'
  },
  {
    requirement_id: 'REQ_T6_REVISION_R2_OR_HIGHER',
    source: 'user_prompt',
    original_statement: 'Commit formal DesignRevisions across creation, refinement, and edits (>= R2)',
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
    requirement_id: 'REQ_T6_UNVERIFIED_DOMAINS_UNKNOWN',
    source: 'epistemic_policy',
    original_statement: 'Acoustics, battery safety, electronics, and IP rating remain UNKNOWN',
    type: 'unverified_domain',
    priority: 'OPTIONAL',
    target: 'UNKNOWN',
    scope: 'functional_clearance'
  }
]

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      image: { type: 'string', default: 'C:\\Users\\lizx\\Desktop\\I2PTEMP\\T6-01.jpg' },
      arm: { type: 'string', default: 'T6-A,T6-B,T6-C' },
      'api-key-file': { type: 'string', default: join(process.env.USERPROFILE || '', 'Desktop', 'deepseek-apikey.txt') },
      'pricing-tier': { type: 'string', default: 'off_peak' },
      'output-dir': { type: 'string' },
      'timeout-ms': { type: 'string', default: '360000' },
      'idle-timeout-ms': { type: 'string', default: '120000' }
    }
  })

  const runId = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const runDir = resolve(values['output-dir'] || join(REPO_ROOT, 'test-results', 'opencode-deepseek', `t6-frozen-${runId}`))
  mkdirSync(runDir, { recursive: true })
  const inputDir = join(runDir, 'neutral-input')
  mkdirSync(inputDir, { recursive: true })
  const neutralImg = join(inputDir, 'ref_input_01.jpg')
  copyFileSync(resolve(values.image), neutralImg)
  const imgMeta = await inspectImageLocally(neutralImg)

  const selectedArms = values.arm.split(',').map(s => s.trim().toUpperCase())
  const envSetup = await setupBenchmarkEnvironment({
    outputDir: join(runDir, 'env'),
    stateDir: join(runDir, 'isolated-i2p-home'),
    schema: 'auto',
    arms: selectedArms,
    apiKeyFile: values['api-key-file'],
    probeMcp: true,
    probeDeepSeek: false
  })
  assertOpenCodeSchemaCompatibility({ schema: envSetup.schema, opencodeVersion: envSetup.prerequisites.opencode.version })
  const keyInfo = loadDeepSeekApiKey({ apiKeyFile: values['api-key-file'] })
  if (!keyInfo.present) throw new Error('DEEPSEEK_API_KEY_MISSING')

  const pricing = loadPricing()
  const timeoutMs = Number(values['timeout-ms']) || 360000
  const idleTimeoutMs = Number(values['idle-timeout-ms']) || 120000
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
      const armStart = Date.now()
      const armManifest = envSetup.arms[arm]
      runStatus.arms[arm] = { status: 'PHASE_1_CREATION', started_at: new Date().toISOString() }
      saveStatus()

      // ===== PHASE 1: STRICT BLIND CREATION (Part 4.2 neutral sentence + MCP schema discovery, ZERO product hints) =====
      const p1Prompt = [
        '请根据我上传的图片，为我设计一个尽可能保留原始产品设计特征的真实可编辑产品原型。分析产品，建立合理结构，提出设计方案，生成真实几何，并允许我继续修改。',
        `附件图片路径：${neutralImg}。`,
        '请仅使用已连接的 image2product MCP 工具（优先调用 inspect_product_capabilities 查看 custom_product schema；调用 get_product_state 时请使用 detail_level="summary"）：',
        '(1) 调用 start_product(source_type="simulation") 与 ingest_multimodal_intent(images=[{path}], visual_observations=[...], auto_create_candidates=false)，严格区分 VISUALLY_OBSERVED / AI_PROPOSED / UNKNOWN；',
        '(2) 使用 construction_family="custom_product" 创建两个具有实质结构/制造差异的候选方案：cand-a（忠实还原图片可见轮廓、比例、功能区、控制件、材质外观与特征映射 feature_mapping）与 cand-b（保留设计语言并做结构/装配/制造优化，非仅改色或缩放）；',
        '(3) 对 cand-a 与 cand-b 均调用 construct_geometry 验证零干涉真实 OCCT 实体，并调用 render_view(candidate_id="cand-a", view_preset="iso") 生成第一版三维观察图；',
        '(4) 选中 cand-a，调用 run_engineering_check、propose_revision、commit_revision（基准测试模拟批准：actor="BENCHMARK_SIMULATED_APPROVAL"）提交 R1。返回精简 JSON：project_id, active_candidate_id, cand_a_solids, cand_b_solids, render_iso_path, revision, revision_sha256。'
      ].join(' ')

      const p1 = await runPhase({
        opencodeBin: envSetup.prerequisites.opencode.command,
        armManifest,
        prompt: p1Prompt,
        attachFiles: [neutralImg],
        apiKey: keyInfo.key,
        pricingTier: values['pricing-tier'],
        pricing,
        timeoutMs,
        idleTimeoutMs
      })
      const projectId = extractProjectIdFromParsed(p1.parsed)

      // Ensure a real rendered ISO PNG exists from Phase 1 for Phase 2 Visual Observation & Refinement
      let r1RenderPath = null
      if (projectId) {
        const rc = new ExternalMcpClient({ role: `render-p1-${arm}`, i2pHome: armManifest.i2p_home })
        try {
          await rc.connect()
          const st1 = await rc.callTool('get_product_state', { project_id: projectId, detail_level: 'summary' }, { allowError: true })
          const candId = st1.result?.state?.active_candidate?.candidate_id || 'cand-a'
          const rv = await rc.callTool('render_view', { project_id: projectId, candidate_id: candId, view_preset: 'iso' }, { allowError: true })
          if (rv.ok && rv.result?.image_path && existsSync(rv.result.image_path)) {
            r1RenderPath = rv.result.image_path
          }
        } finally {
          await rc.close()
        }
      }

      // ===== PHASE 2: AUTONOMOUS VISUAL OBSERVATION & SELF-REFINEMENT (Part 10) =====
      let p2 = null
      let r2RenderPath = null
      if (projectId && r1RenderPath) {
        runStatus.arms[arm].status = 'PHASE_2_VISUAL_REFINEMENT'
        saveStatus()
        const p2Prompt = [
          `这是项目 project_id="${projectId}" 的视觉自我观察与修正环节。`,
          '本消息附带两张图片：第一张是原始参考照片（ref_input_01.jpg），第二张是你刚刚构造的第一版三维模型等轴测渲染图。',
          '请先调用 get_product_state(project_id, detail_level="summary")，然后认真对比两张图的轮廓比例、主要特征位置、表面色彩与材质层次、零件分割与细节，指出至少 2 处具体视觉或结构差距；',
          '随后调用 update_parameter（修改 parts_spec 或 part_patches 与 cmf 颜色/材质）执行有针对性的真实几何与视觉修正，调用 construct_geometry 重建零干涉 OCCT 实体，调用 render_view(view_preset="iso") 保存修正后视图，再调用 run_engineering_check、propose_revision、commit_revision（actor="BENCHMARK_SIMULATED_APPROVAL"）提交新版本。',
          '返回精简 JSON：visual_gaps_found, modifications_applied, new_revision, render_after_path。'
        ].join(' ')

        p2 = await runPhase({
          opencodeBin: envSetup.prerequisites.opencode.command,
          armManifest,
          prompt: p2Prompt,
          attachFiles: [neutralImg, r1RenderPath],
          apiKey: keyInfo.key,
          pricingTier: values['pricing-tier'],
          pricing,
          timeoutMs,
          idleTimeoutMs
        })

        const rc2 = new ExternalMcpClient({ role: `render-p2-${arm}`, i2pHome: armManifest.i2p_home })
        try {
          await rc2.connect()
          const st2 = await rc2.callTool('get_product_state', { project_id: projectId, detail_level: 'summary' }, { allowError: true })
          const candId = st2.result?.state?.active_candidate?.candidate_id || 'cand-a'
          const rv2 = await rc2.callTool('render_view', { project_id: projectId, candidate_id: candId, view_preset: 'iso' }, { allowError: true })
          if (rv2.ok && rv2.result?.image_path) r2RenderPath = rv2.result.image_path
        } finally {
          await rc2.close()
        }
      }

      // ===== PHASE 3: 3 CONSECUTIVE NL MODIFICATIONS + APPLICABLE CHECKS + DELIVERY (Part 17, 18, 19) =====
      let p3 = null
      if (projectId) {
        runStatus.arms[arm].status = 'PHASE_3_EDITS_AND_DELIVERY'
        saveStatus()
        const p3Prompt = [
          `请继续对项目 project_id="${projectId}" 执行三轮连续修改并交付最终版本（调用 get_product_state 请使用 detail_level="summary"）：`,
          '修改一（整体尺寸硬约束）：将产品整体总高度（包含所有顶部突出件与底部脚垫/托座）严格限制在 95 mm 以内（可通过 update_parameter 设置 max_overall_height_mm=95 或调整零件尺寸），保留原有设计语言，并在重建后核实 bounds_mm[2] <= 95 mm；',
          '修改二（材料与 CMF）：将主体外壳改为深灰色阳极氧化铝（assign_material material_id="AL_6061_ANODIZED_DARK_GREY", cmf_color_hex="#4b5057", finish="DARK_GREY_BEAD_BLAST_ANODIZED"），保留总高 <= 95 mm 与其他可见结构；',
          '修改三（真实局部结构修改）：在保持总高 <= 95 mm 和深灰阳极氧化铝材质的前提下，通过 update_parameter 的 part_patches 在背面或控制区做一项有结构意义的局部改动（例如在背面增加带真实开孔或接口凹槽的 REAR_IO_MODULE 接口板，或优化顶部控制区结构，禁止仅缩放或改色）；',
          '最后：调用 construct_geometry 确认零干涉且整体总高 <= 95 mm，调用 run_engineering_check（工程校核 + 如执行 DFM 仅针对 CNC 铝件执行 cnc_machining 检查，不得对 CNC 铝件套用注塑规则），如你是 T6-B 请按需调用只读 t6-verifier 复核需求与包络无遗漏，然后 propose_revision -> commit_revision（actor="BENCHMARK_SIMULATED_APPROVAL"）-> export_pdf_package。',
          '返回精简 JSON：project_id, overall_bounds_mm, body_envelope_mm, housing_material, local_structural_edit, revision, revision_sha256, pdf_path, step_path, glb_path, unknowns。'
        ].join(' ')

        p3 = await runPhase({
          opencodeBin: envSetup.prerequisites.opencode.command,
          armManifest,
          prompt: p3Prompt,
          attachFiles: [],
          apiKey: keyInfo.key,
          pricingTier: values['pricing-tier'],
          pricing,
          timeoutMs,
          idleTimeoutMs
        })
      }

      // ===== PHASE 4: INDEPENDENT AUDIT + REQUIREMENT FIDELITY HARD GATE + COLD-START RECOVERY =====
      runStatus.arms[arm].status = 'PHASE_4_INDEPENDENT_AUDIT'
      saveStatus()
      let audit = null
      let coldStartMatch = false
      let candidateMeta = null
      const auditClient = new ExternalMcpClient({ role: `audit-final-${arm}`, i2pHome: armManifest.i2p_home })
      try {
        await auditClient.connect()
        audit = await auditProjectViaMcp(
          auditClient,
          projectId,
          {
            id: 'T6_frozen',
            requires_revision_commit: true,
            requires_pdf_step: true,
            requires_dfm: false,
            requirements: FROZEN_REQUIREMENTS
          },
          { i2pHome: armManifest.i2p_home }
        )
      } finally {
        await auditClient.close()
      }

      if (projectId && audit?.audited) {
        const coldClient = new ExternalMcpClient({ role: `cold-start-${arm}`, i2pHome: armManifest.i2p_home })
        try {
          await coldClient.connect()
          const cst = await coldClient.callTool('get_product_state', { project_id: projectId, detail_level: 'summary' }, { allowError: true })
          coldStartMatch = Boolean(cst.ok && cst.result?.state?.state_digest === audit.state_digest)
          candidateMeta = {
            product_type: cst.result?.state?.product_type,
            candidate_count: cst.result?.state?.candidate_count,
            candidates: cst.result?.state?.candidates_summary,
            active_bounds: cst.result?.state?.active_candidate?.geometry_check?.bounds_mm,
            body_envelope: cst.result?.state?.active_candidate?.compiled_summary?.body_envelope_mm,
            part_count: cst.result?.state?.part_ids?.length,
            mapped_features: cst.result?.state?.active_candidate?.compiled_summary?.mapped_visual_features ?? 0
          }
        } finally {
          await coldClient.close()
        }
      }

      const combinedMetrics = mergePhaseMetrics([p1.parsed, p2?.parsed, p3?.parsed])
      const uniqueSubs = combinedMetrics.unique_subagents_invoked.length
      const taskSuccess = Boolean(
        p1.execRes.exitCode === 0 &&
        (!p2 || p2.execRes.exitCode === 0) &&
        (!p3 || p3.execRes.exitCode === 0) &&
        audit?.audited &&
        audit.geometry_quality?.pass &&
        !audit.requirement_fidelity?.hard_gate_failed &&
        audit.revision_verified &&
        audit.delivery_verified &&
        coldStartMatch &&
        audit.product_type === 'custom_product'
      )

      const record = {
        schema_version: 'i2p-t6-frozen/1.0',
        arm,
        timestamp: new Date().toISOString(),
        duration_ms: Date.now() - armStart,
        project_id: projectId,
        i2p_home: armManifest.i2p_home,
        task_success: taskSuccess,
        non_template_custom_product: audit?.product_type === 'custom_product',
        cold_start_digest_match: coldStartMatch,
        actual_agent_count: 1 + uniqueSubs,
        actual_executed_topology: uniqueSubs === 0 ? 'single_agent_executed' : `multi_agent_${uniqueSubs}_subagents`,
        phase_exits: { p1: p1.execRes.exitCode, p2: p2?.execRes.exitCode ?? null, p3: p3?.execRes.exitCode ?? null },
        phase_renders: { r1_before_refinement: r1RenderPath, r2_after_refinement: r2RenderPath },
        candidate_meta: candidateMeta,
        metrics: combinedMetrics,
        audit
      }
      writeFileSync(
        join(runDir, `t6-frozen-${arm}.json`),
        JSON.stringify({
          record,
          phase_outputs: {
            p1_text: p1.parsed.text_output,
            p2_text: p2?.parsed?.text_output ?? null,
            p3_text: p3?.parsed?.text_output ?? null
          }
        }, null, 2) + '\n',
        'utf8'
      )
      results.push(record)
      runStatus.arms[arm] = {
        status: taskSuccess ? 'PASS' : 'FAIL',
        project_id: projectId,
        cost_usd: combinedMetrics.token_cost_usd,
        tokens: combinedMetrics.tokens.total,
        req_fidelity: audit?.requirement_fidelity?.score_0_100 ?? 0,
        geom_score: audit?.geometry_quality?.score_0_100 ?? 0,
        completed_at: new Date().toISOString()
      }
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

  writeFileSync(join(runDir, 't6-frozen-summary.json'), JSON.stringify({ run_id: runId, image: imgMeta, results }, null, 2) + '\n', 'utf8')
  console.log(JSON.stringify({
    ok: true,
    run_id: runId,
    run_dir: runDir,
    summary: results.map(r => ({
      arm: r.arm,
      project_id: r.project_id,
      success: r.task_success,
      custom_product: r.non_template_custom_product,
      solids: r.audit?.geometry_quality?.step_solids,
      req_fidelity: r.audit?.requirement_fidelity?.score_0_100,
      hard_gate_failed: r.audit?.requirement_fidelity?.hard_gate_failed,
      unsatisfied: r.audit?.requirement_fidelity?.unsatisfied,
      rev: r.audit?.current_revision,
      delivery_ok: r.audit?.delivery_verified,
      cold_start: r.cold_start_digest_match,
      tokens: r.metrics.tokens.total,
      cost_usd: r.metrics.token_cost_usd,
      calls: r.metrics.tool_calls_total,
      agents: r.actual_agent_count,
      topology: r.actual_executed_topology,
      duration_s: +(r.duration_ms / 1000).toFixed(1)
    }))
  }, null, 2))
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  try {
    await main()
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message }))
    process.exit(1)
  }
}
