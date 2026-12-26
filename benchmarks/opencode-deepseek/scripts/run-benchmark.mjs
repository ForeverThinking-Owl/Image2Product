#!/usr/bin/env node
// Controlled Experiment Runner for Image2Product External Agent Benchmark (OpenCode + DeepSeek).
// Runs Arm A (Flash Single), Arm B (Flash Multi), and Arm C (Flash Multi + Pro Escalation)
// using isolated test databases, captures OpenCode JSONL telemetry, audits final Product State
// independently via MCP, and writes reproducible run artifacts under test-results/ (gitignored).
import { parseArgs } from 'node:util'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { BENCH_ROOT, REPO_ROOT } from './lib/config-builder.mjs'
import { ExternalMcpClient, killProcessTree } from './lib/mcp-client.mjs'
import { assertOpenCodeSchemaCompatibility, buildWindowsCmdCommand, loadDeepSeekApiKey, setupBenchmarkEnvironment } from './setup-env.mjs'
import {
  auditProjectViaMcp,
  extractProjectIdFromParsed,
  loadPricing,
  parseExportedOpenCodeSession,
  parseOpenCodeJsonl,
  renderComparisonMarkdown,
  rollupSubagentSessions,
  summarizeArmComparison
} from './lib/metrics.mjs'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const TASKS_PATH = resolve(BENCH_ROOT, 'config/tasks.json')

export function runOpenCodeCommand({
  opencodeBin,
  args,
  cwd,
  env,
  timeoutMs = 300000,
  idleTimeoutMs = 90000,
  onProgress = null
}) {
  return new Promise(resolvePromise => {
    const startedAt = Date.now()
    let lastActivityAt = startedAt
    let stdoutBytes = 0
    let stderrBytes = 0
    let jsonlEventsSeen = 0
    let settled = false
    let timedOut = false
    let idleTimedOut = false
    let failureReason = null

    const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(opencodeBin)
    const cmd = isWinCmd ? 'cmd.exe' : opencodeBin
    const cmdArgs = isWinCmd ? ['/d', '/s', '/c', buildWindowsCmdCommand(opencodeBin, args)] : args
    const proc = spawn(cmd, cmdArgs, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...(isWinCmd ? { windowsVerbatimArguments: true } : {})
    })
    let stdout = ''
    let stderr = ''

    const finish = (code, errMsg = null) => {
      if (settled) return
      settled = true
      clearTimeout(execTimer)
      clearInterval(idleWatcher)
      process.off('SIGINT', onSignal)
      process.off('SIGTERM', onSignal)
      const now = Date.now()
      if (!failureReason) {
        if (timedOut) failureReason = 'EXECUTION_TIMEOUT'
        else if (idleTimedOut) failureReason = 'IDLE_TIMEOUT'
        else if (errMsg) failureReason = 'PROCESS_ERROR'
        else if (code !== 0) failureReason = `NON_ZERO_EXIT_${code}`
      }
      resolvePromise({
        exitCode: code ?? -1,
        stdout,
        stderr: errMsg ? `${stderr}\n${errMsg}`.trim() : stderr,
        timedOut,
        idleTimedOut,
        failure_reason: failureReason,
        duration_ms: now - startedAt,
        progress: {
          stdout_bytes: stdoutBytes,
          stderr_bytes: stderrBytes,
          jsonl_events_seen: jsonlEventsSeen,
          last_activity_ms_ago: now - lastActivityAt
        }
      })
    }

    const terminate = reason => {
      failureReason = reason
      killProcessTree(proc.pid, proc)
    }

    const onSignal = sig => {
      terminate(`INTERRUPTED_${sig}`)
    }
    process.once('SIGINT', onSignal)
    process.once('SIGTERM', onSignal)

    const execTimer = setTimeout(() => {
      timedOut = true
      terminate('EXECUTION_TIMEOUT')
    }, timeoutMs)
    if (typeof execTimer.unref === 'function') execTimer.unref()

    const heartbeatMs = Math.max(5000, Math.min(30000, Math.floor(idleTimeoutMs / 3)))
    let lastHeartbeatAt = Date.now()
    const checkInterval = Math.max(1000, Math.min(5000, Math.floor(idleTimeoutMs / 4)))
    const idleWatcher = setInterval(() => {
      if (settled) return
      const now = Date.now()
      const idleMs = now - lastActivityAt
      if (now - lastHeartbeatAt >= heartbeatMs) {
        lastHeartbeatAt = now
        process.stderr.write(
          `[HEARTBEAT ${new Date(now).toISOString().slice(11, 19)}] pid=${proc.pid ?? '-'} elapsed=${((now - startedAt) / 1000).toFixed(1)}s idle=${(idleMs / 1000).toFixed(1)}s events=${jsonlEventsSeen} stdout=${stdoutBytes}B\n`
        )
      }
      if (idleMs >= idleTimeoutMs) {
        idleTimedOut = true
        process.stderr.write(`[TIMEOUT ${new Date(now).toISOString().slice(11, 19)}] IDLE_TIMEOUT (${idleTimeoutMs}ms) pid=${proc.pid ?? '-'} — terminating child tree\n`)
        terminate('IDLE_TIMEOUT')
      }
    }, checkInterval)
    if (typeof idleWatcher.unref === 'function') idleWatcher.unref()

    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', d => {
      lastActivityAt = Date.now()
      stdout += d
      stdoutBytes += Buffer.byteLength(d, 'utf8')
      const nl = (d.match(/\n/g) || []).length
      if (nl > 0) jsonlEventsSeen += nl
      if (onProgress) onProgress({ stdoutBytes, stderrBytes, jsonlEventsSeen, lastActivityAt })
    })
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', d => {
      lastActivityAt = Date.now()
      stderr += d
      stderrBytes += Buffer.byteLength(d, 'utf8')
    })

    proc.on('error', err => finish(-1, err.message))
    proc.on('close', code => finish(code ?? -1))
  })
}

async function runSingleOpenCodeInvocation({
  opencodeBin,
  armManifest,
  prompt,
  attachFiles = [],
  modelOverride = null,
  apiKey = null,
  pricingTier = 'off_peak',
  pricing,
  timeoutMs = 300000,
  idleTimeoutMs = 90000
}) {
  const validFiles = (attachFiles || []).filter(f => f && existsSync(f))
  const args = [
    'run',
    '--format', 'json',
    '--agent', armManifest.primary_agent,
    ...(modelOverride ? ['--model', modelOverride] : []),
    ...validFiles.flatMap(f => ['--file', resolve(f)]),
    '--',
    prompt
  ]
  const env = {
    ...process.env,
    ...(apiKey ? { DEEPSEEK_API_KEY: apiKey } : {}),
    OPENCODE_CONFIG: armManifest.opencode_config,
    OPENCODE_CONFIG_DIR: armManifest.opencode_config_dir,
    I2P_HOME: armManifest.i2p_home,
    I2P_RUNS_ROOT: armManifest.i2p_runs_root,
    I2P_OFFLINE: '1',
    I2P_LOCAL_WEB: '0'
  }
  const execRes = await runOpenCodeCommand({ opencodeBin, args, cwd: dirname(armManifest.opencode_config), env, timeoutMs, idleTimeoutMs })
  let parsed = parseOpenCodeJsonl(execRes.stdout, {
    defaultModel: modelOverride || armManifest.default_model,
    pricingTier,
    pricing
  })

  // Roll up child subagent session telemetry via `opencode export <sessionId>` so
  // multi-agent tokens, costs, and internal MCP tool calls are never undercounted.
  if (parsed.subagent_session_ids?.length > 0) {
    const childSessions = []
    for (const childSid of parsed.subagent_session_ids) {
      const expRes = await runOpenCodeCommand({
        opencodeBin,
        args: ['export', childSid],
        cwd: dirname(armManifest.opencode_config),
        env,
        timeoutMs: 30000,
        idleTimeoutMs: 20000
      })
      if (expRes.exitCode === 0 && expRes.stdout) {
        const parsedChild = parseExportedOpenCodeSession(expRes.stdout, {
          defaultModel: modelOverride || armManifest.default_model,
          pricingTier,
          pricing
        })
        if (parsedChild) childSessions.push(parsedChild)
      }
    }
    parsed = rollupSubagentSessions(parsed, childSessions)
  }

  return { execRes, parsed, args }
}

async function executeTaskForArm({
  opencodeBin,
  armManifest,
  task,
  apiKey,
  pricingTier,
  pricing,
  runDir,
  timeoutMs,
  idleTimeoutMs = 90000
}) {
  const taskStart = Date.now()
  const modelForHardEscalation =
    armManifest.arm === 'C' && task.difficulty === 'hard' ? armManifest.escalation_model : null

  const rawTranscripts = []
  let combinedMetrics = null
  let projectIds = []
  let invocationExitOk = true

  if (task.two_phase_cold_start) {
    // Phase 1: create & commit R1
    const p1 = await runSingleOpenCodeInvocation({
      opencodeBin,
      armManifest,
      prompt: task.phase1_prompt,
      attachFiles: task.attach_files || [],
      apiKey,
      pricingTier,
      pricing,
      timeoutMs,
      idleTimeoutMs
    })
    rawTranscripts.push({ phase: 'phase1_before_cold_start', stdout: p1.execRes.stdout, stderr: p1.execRes.stderr })
    const pid = extractProjectIdFromParsed(p1.parsed)
    if (pid) projectIds.push(pid)

    // Phase 2: fresh OpenCode invocation + fresh MCP process (true cold start)
    const p2Prompt = task.phase2_prompt_template.replace('{{PROJECT_ID}}', pid || 'UNKNOWN_PROJECT_ID')
    const p2 = await runSingleOpenCodeInvocation({
      opencodeBin,
      armManifest,
      prompt: p2Prompt,
      modelOverride: null,
      apiKey,
      pricingTier,
      pricing,
      timeoutMs,
      idleTimeoutMs
    })
    rawTranscripts.push({ phase: 'phase2_after_cold_start', stdout: p2.execRes.stdout, stderr: p2.execRes.stderr })
    invocationExitOk = p1.execRes.exitCode === 0 && p2.execRes.exitCode === 0
    combinedMetrics = mergeParsedMetrics([p1.parsed, p2.parsed])
  } else if (Array.isArray(task.parallel_subtasks) && task.parallel_subtasks.length > 0) {
    // Run subtasks truly in parallel against the same isolated arm test DB
    const parallelResults = await Promise.all(
      task.parallel_subtasks.map(st =>
        runSingleOpenCodeInvocation({
          opencodeBin,
          armManifest,
          prompt: st.prompt,
          attachFiles: st.attach_files || [],
          apiKey,
          pricingTier,
          pricing,
          timeoutMs,
          idleTimeoutMs
        }).then(r => ({ subtask_id: st.subtask_id, ...r }))
      )
    )
    for (const pr of parallelResults) {
      rawTranscripts.push({ phase: pr.subtask_id, stdout: pr.execRes.stdout, stderr: pr.execRes.stderr })
      if (pr.execRes.exitCode !== 0) invocationExitOk = false
      const pid = extractProjectIdFromParsed(pr.parsed)
      if (pid) projectIds.push(pid)
    }
    combinedMetrics = mergeParsedMetrics(parallelResults.map(r => r.parsed))
  } else {
    const multiAgentBasePrompt =
      (armManifest.arm === 'B' || armManifest.arm === 'C') && task.difficulty === 'hard'
        ? task.prompt.replace(
            /Using ONLY the image2product MCP tools/i,
            'Using the image2product MCP tools and OpenCode subagent delegation (`task` tool)'
          )
        : task.prompt
    const promptWithHint =
      armManifest.arm === 'C' && task.difficulty === 'hard'
        ? `${multiAgentBasePrompt}\n\n[Arm C Policy]: This task is tagged difficulty=hard. As Coordinator, you MUST use the \`task\` tool to delegate specialist phases to at least 2 distinct subagents (e.g., \`manufacturing\` / \`manufacturing-pro\` for DFM analysis and mitigated re-check, and \`verification\` / \`verification-pro\` for independent check, revision commit, and PDF+STEP export; optionally \`product\` or \`geometry\`). Do NOT perform DFM or final verification directly in Coordinator. Pass compact structured Handoff Packets (project_id, candidate_id, expected_revision, request_id_prefix, exact goal, human approval actor if granted). You may escalate hard sub-steps to Pro (${modelForHardEscalation}) while keeping routine planning on Flash.`
        : armManifest.arm === 'B' && task.difficulty === 'hard'
          ? `${multiAgentBasePrompt}\n\n[Arm B Multi-Agent Policy]: This is a complex multi-domain engineering task. As Coordinator, you MUST use OpenCode's \`task\` tool to delegate specialist work to at least 2 distinct subagents rather than executing all phases yourself: e.g., delegate Step 2 & Step 3 (DFM defect diagnosis, risk analysis, and mitigated DFM re-check) to \`subagent_type="manufacturing"\`, and delegate Step 4 (independent geometry/engineering verification, propose_revision, commit_revision with actor="benchmark_human_approver", and export_pdf_package) to \`subagent_type="verification"\` (optionally delegate Step 1 to \`product\` / \`geometry\` if appropriate; do NOT spawn unused roles). Every \`task\` delegation MUST pass a structured Handoff Packet containing project_id, candidate_id, expected_revision, request_id_prefix, exact parameters, and required return fields. Never self-approve commits as AI.`
          : task.prompt
    const r = await runSingleOpenCodeInvocation({
      opencodeBin,
      armManifest,
      prompt: promptWithHint,
      attachFiles: task.attach_files || [],
      apiKey,
      pricingTier,
      pricing,
      timeoutMs,
      idleTimeoutMs
    })
    rawTranscripts.push({ phase: 'single', stdout: r.execRes.stdout, stderr: r.execRes.stderr })
    invocationExitOk = r.execRes.exitCode === 0
    const pid = extractProjectIdFromParsed(r.parsed)
    if (pid) projectIds.push(pid)
    combinedMetrics = r.parsed
  }

  // Independently audit resulting state via fresh MCP client (never trust LLM text alone!)
  const auditClient = new ExternalMcpClient({ role: `auditor-${armManifest.arm}-${task.id}`, i2pHome: armManifest.i2p_home })
  let audit
  try {
    await auditClient.connect()
    if (projectIds.length <= 1) {
      audit = await auditProjectViaMcp(auditClient, projectIds[0] || null, task, { i2pHome: armManifest.i2p_home })
    } else {
      const subAudits = []
      for (const pid of projectIds) {
        subAudits.push(await auditProjectViaMcp(auditClient, pid, task, { i2pHome: armManifest.i2p_home }))
      }
      const distinctIds = new Set(projectIds).size === projectIds.length
      audit = {
        audited: subAudits.every(a => a.audited),
        parallel_isolation_verified: distinctIds && subAudits.every(a => a.revision_verified),
        sub_audits: subAudits,
        geometry_quality: {
          pass: subAudits.every(a => a.geometry_quality.pass),
          score_0_100: Math.round(subAudits.reduce((s, a) => s + a.geometry_quality.score_0_100, 0) / subAudits.length)
        },
        requirement_fidelity: {
          hard_gate_failed: subAudits.some(a => a.requirement_fidelity?.hard_gate_failed),
          must_all_pass: subAudits.every(a => a.requirement_fidelity?.must_all_pass !== false),
          score_0_100: subAudits.some(a => typeof a.requirement_fidelity?.score_0_100 === 'number')
            ? Math.round(subAudits.reduce((s, a) => s + (a.requirement_fidelity?.score_0_100 ?? 0), 0) / subAudits.length)
            : null
        },
        dfm_correctness: {
          applicable: Boolean(task.requires_dfm),
          score_0_100: subAudits.find(a => typeof a.dfm_correctness?.score_0_100 === 'number')?.dfm_correctness?.score_0_100 ?? null
        },
        revision_verified: subAudits.every(a => a.revision_verified),
        delivery_verified: subAudits.every(a => a.delivery_verified),
        human_interventions: {
          open_decisions: subAudits.reduce((s, a) => s + (a.human_interventions?.open_decisions ?? 0), 0),
          recorded_approvals: subAudits.reduce((s, a) => s + (a.human_interventions?.recorded_approvals ?? 0), 0),
          human_approvals: subAudits.reduce((s, a) => s + (a.human_interventions?.human_approvals ?? 0), 0),
          simulated_approvals: subAudits.reduce((s, a) => s + (a.human_interventions?.simulated_approvals ?? 0), 0)
        }
      }
    }
  } finally {
    await auditClient.close()
  }

  // Note: For T6 arms (T6-A, T6-B, T6-C), multi-agent delegation is NEVER forced as a task_success criterion;
  // actual executed topology is recorded independently from task success.
  const isT6Arm = String(armManifest.arm).startsWith('T6-')
  const requiresMultiAgentDelegation = !isT6Arm && (armManifest.arm === 'B' || armManifest.arm === 'C') && task.difficulty === 'hard'
  const uniqueSubagentsCount = combinedMetrics.unique_subagents_invoked?.length ?? 0
  const multiAgentDelegationVerified = !requiresMultiAgentDelegation || uniqueSubagentsCount >= 2
  const actualTopology = uniqueSubagentsCount === 0
    ? 'single_agent_executed'
    : uniqueSubagentsCount === 1
      ? 'primary_plus_1_subagent'
      : `multi_agent_${uniqueSubagentsCount}_subagents`

  // Hard MUST Requirement Gate: any MUST FAIL or CONFLICT blocks task_success regardless of other scores
  const requirementHardGatePassed = !audit.requirement_fidelity?.hard_gate_failed
  const failureReasons = []
  if (!invocationExitOk) failureReasons.push('INVOCATION_FAILED_OR_TIMED_OUT')
  if (!audit.audited) failureReasons.push(`AUDIT_FAILED:${audit.reason || 'UNKNOWN'}`)
  if (!audit.geometry_quality.pass) failureReasons.push('GEOMETRY_QUALITY_FAILED')
  if (!requirementHardGatePassed) failureReasons.push('MUST_REQUIREMENT_FAILED')
  if (!audit.revision_verified) failureReasons.push('REVISION_VERIFICATION_FAILED')
  if (!audit.delivery_verified) failureReasons.push('DELIVERY_VERIFICATION_FAILED')
  if (task.requires_dfm && (audit.dfm_correctness?.score_0_100 ?? 0) < 70) failureReasons.push('DFM_SCORE_BELOW_THRESHOLD')
  if (!multiAgentDelegationVerified) failureReasons.push('MULTI_AGENT_DELEGATION_NOT_OBSERVED')

  const taskSuccess = Boolean(
    invocationExitOk &&
    audit.audited &&
    audit.geometry_quality.pass &&
    requirementHardGatePassed &&
    audit.revision_verified &&
    audit.delivery_verified &&
    (!task.requires_dfm || (audit.dfm_correctness?.score_0_100 ?? 0) >= 70) &&
    multiAgentDelegationVerified
  )

  const record = {
    schema_version: 'i2p-bench-run/1.1',
    arm: armManifest.arm,
    task_id: task.id,
    difficulty: task.difficulty,
    timestamp: new Date().toISOString(),
    duration_ms: Date.now() - taskStart,
    task_success: taskSuccess,
    failure_reasons: failureReasons,
    actual_executed_topology: actualTopology,
    actual_agent_count: 1 + uniqueSubagentsCount,
    multi_agent_delegation_required: requiresMultiAgentDelegation,
    multi_agent_delegation_verified: multiAgentDelegationVerified,
    invocation_exit_ok: invocationExitOk,
    project_ids: projectIds,
    metrics: combinedMetrics,
    audit,
    human_interventions_count: (audit.human_interventions?.human_approvals ?? 0) + (audit.human_interventions?.actual_user_questions ?? 0)
  }

  const transcriptFile = join(runDir, `raw-arm-${armManifest.arm}-${task.id}.json`)
  writeFileSync(transcriptFile, JSON.stringify({ record, raw_transcripts: rawTranscripts }, null, 2) + '\n', 'utf8')
  return record
}

function mergeParsedMetrics(list) {
  const uniqueSubs = new Set()
  const byModel = {}
  let totalCalls = 0
  let mcpCalls = 0
  let subCalls = 0
  let errCount = 0
  let hit = 0
  let miss = 0
  let out = 0
  let cost = 0
  let reportedCost = 0
  let hasReportedCost = false
  let flashCost = 0
  let proCost = 0
  const errors = []
  const discoveredIds = new Set()
  const subagentIds = new Set()

  for (const m of list) {
    totalCalls += m.tool_calls_total
    mcpCalls += m.mcp_tool_calls
    subCalls += m.subagent_calls
    errCount += m.tool_error_count
    hit += m.tokens.input_cache_hit
    miss += m.tokens.input_cache_miss
    out += m.tokens.output
    cost += m.token_cost_usd
    if (typeof m.reported_cost_usd === 'number') {
      reportedCost += m.reported_cost_usd
      hasReportedCost = true
    }
    flashCost += m.flash_cost_usd
    proCost += m.pro_cost_usd
    errors.push(...m.errors)
    for (const id of m.discovered_project_ids ?? []) discoveredIds.add(id)
    for (const id of m.subagent_project_ids ?? []) subagentIds.add(id)
    for (const s of m.unique_subagents_invoked) uniqueSubs.add(s)
    for (const [k, v] of Object.entries(m.tokens.by_model)) {
      const cur = byModel[k] ?? { model: k, input_cache_hit: 0, input_cache_miss: 0, output: 0, reasoning: 0, cost_usd: 0 }
      cur.input_cache_hit += v.input_cache_hit
      cur.input_cache_miss += v.input_cache_miss
      cur.output += v.output
      cur.reasoning += v.reasoning
      cur.cost_usd = Number((cur.cost_usd + v.cost_usd).toFixed(6))
      byModel[k] = cur
    }
  }
  const computedCostRounded = Number(cost.toFixed(6))
  const reportedCostRounded = hasReportedCost ? Number(reportedCost.toFixed(6)) : null
  return {
    session_id: list.map(m => m.session_id).filter(Boolean).join(','),
    discovered_project_ids: [...discoveredIds],
    subagent_project_ids: [...subagentIds],
    tokens: { input_cache_hit: hit, input_cache_miss: miss, output: out, total: hit + miss + out, by_model: byModel },
    token_cost_usd: computedCostRounded,
    reported_cost_usd: reportedCostRounded,
    cost_delta_usd: reportedCostRounded !== null ? Number((computedCostRounded - reportedCostRounded).toFixed(6)) : null,
    flash_cost_usd: Number(flashCost.toFixed(6)),
    pro_cost_usd: Number(proCost.toFixed(6)),
    tool_calls_total: totalCalls,
    mcp_tool_calls: mcpCalls,
    subagent_calls: subCalls,
    unique_subagents_invoked: [...uniqueSubs],
    tool_error_count: errCount,
    tool_failure_rate: totalCalls > 0 ? Number((errCount / totalCalls).toFixed(4)) : 0,
    errors
  }
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      arm: { type: 'string', default: 'all' },
      task: { type: 'string', default: 'all' },
      schema: { type: 'string', default: 'auto' },
      'pricing-tier': { type: 'string', default: process.env.DEEPSEEK_PRICING_TIER || 'off_peak' },
      'output-dir': { type: 'string' },
      'state-dir': { type: 'string' },
      'api-key-file': { type: 'string' },
      'timeout-ms': { type: 'string', default: '300000' },
      'idle-timeout-ms': { type: 'string', default: '90000' },
      resume: { type: 'string' },
      'dry-run': { type: 'boolean', default: false }
    }
  })

  const resumeDir = values.resume ? resolve(values.resume) : null
  const runId = resumeDir
    ? dirname(join(resumeDir, 'x')).split(/[\\/]/).at(-1)
    : new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const runDir = resumeDir || resolve(values['output-dir'] || join(REPO_ROOT, 'test-results', 'opencode-deepseek', `run-${runId}`))
  mkdirSync(runDir, { recursive: true })
  const statusFile = join(runDir, 'run-status.json')

  const envSetup = await setupBenchmarkEnvironment({
    outputDir: join(runDir, 'env'),
    stateDir: values['state-dir'] || join(runDir, 'isolated-i2p-home'),
    schema: values.schema,
    apiKeyFile: values['api-key-file'],
    probeMcp: true,
    probeDeepSeek: Boolean(values['api-key-file'] || process.env.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY_FILE)
  })
  const keyInfo = loadDeepSeekApiKey({ apiKeyFile: values['api-key-file'] })

  const tasksDoc = JSON.parse(readFileSync(TASKS_PATH, 'utf8'))
  const selectedArms = values.arm === 'all' ? ['A', 'B', 'C'] : values.arm.split(',').map(s => s.trim().toUpperCase())
  const selectedTasks = values.task === 'all'
    ? tasksDoc.tasks
    : tasksDoc.tasks.filter(t => values.task.split(',').map(s => s.trim()).includes(t.id))

  if (!selectedTasks.length) throw new Error(`NO_MATCHING_TASKS for --task=${values.task}`)

  if (values['dry-run']) {
    const plan = {
      ok: true,
      mode: 'dry-run',
      run_dir: runDir,
      isolated_state_root: envSetup.isolated_state_root,
      prerequisites: envSetup.prerequisites,
      mcp_probe: envSetup.mcp_probe,
      planned_matrix: selectedArms.flatMap(arm =>
        selectedTasks.map(task => ({
          arm,
          task_id: task.id,
          difficulty: task.difficulty,
          primary_agent: envSetup.arms[arm].primary_agent,
          opencode_config: envSetup.arms[arm].opencode_config,
          i2p_home: envSetup.arms[arm].i2p_home
        }))
      )
    }
    writeFileSync(join(runDir, 'dry-run-plan.json'), JSON.stringify(plan, null, 2) + '\n', 'utf8')
    console.log(JSON.stringify(plan, null, 2))
    return
  }

  if (!envSetup.prerequisites.opencode.installed) {
    throw new Error('OPENCODE_CLI_NOT_FOUND: Install OpenCode first (see benchmarks/opencode-deepseek/README.md) or run with --dry-run / verify-acceptance.mjs')
  }
  assertOpenCodeSchemaCompatibility({
    schema: envSetup.schema,
    opencodeVersion: envSetup.prerequisites.opencode.version
  })
  if (!envSetup.prerequisites.deepseek_api_key_present) {
    throw new Error('DEEPSEEK_API_KEY_MISSING: Set DEEPSEEK_API_KEY in your environment before executing live runs.')
  }

  const pricing = loadPricing()
  const timeoutMs = Number(values['timeout-ms']) || 300000
  const idleTimeoutMs = Number(values['idle-timeout-ms']) || 90000
  const results = []
  const runStatus = existsSync(statusFile)
    ? JSON.parse(readFileSync(statusFile, 'utf8'))
    : { run_id: runId, started_at: new Date().toISOString(), status: 'RUNNING', completed_keys: [], failures: [] }

  const saveStatus = () => {
    runStatus.updated_at = new Date().toISOString()
    writeFileSync(statusFile, JSON.stringify(runStatus, null, 2) + '\n', 'utf8')
  }
  saveStatus()

  try {
    for (const arm of selectedArms) {
      for (const task of selectedTasks) {
        const key = `${arm}::${task.id}`
        const rawPath = join(runDir, `raw-arm-${arm}-${task.id}.json`)
        if (resumeDir && runStatus.completed_keys.includes(key) && existsSync(rawPath)) {
          const prev = JSON.parse(readFileSync(rawPath, 'utf8'))
          if (prev?.record) {
            results.push(prev.record)
            continue
          }
        }
        runStatus.current_step = key
        saveStatus()
        process.stderr.write(`[PROGRESS ${new Date().toISOString().slice(11, 19)}] START ${key} (timeout=${timeoutMs}ms idle=${idleTimeoutMs}ms)\n`)
        const rec = await executeTaskForArm({
          opencodeBin: envSetup.prerequisites.opencode.command,
          armManifest: envSetup.arms[arm],
          task,
          apiKey: keyInfo.key,
          pricingTier: values['pricing-tier'],
          pricing,
          runDir,
          timeoutMs,
          idleTimeoutMs
        })
        results.push(rec)
        process.stderr.write(`[PROGRESS ${new Date().toISOString().slice(11, 19)}] DONE ${key} success=${rec.task_success} elapsed=${rec.wall_clock_seconds ?? '-'}s\n`)
        if (!runStatus.completed_keys.includes(key)) runStatus.completed_keys.push(key)
        if (!rec.task_success) {
          runStatus.failures.push({ key, reasons: rec.failure_reasons, at: new Date().toISOString() })
        }
        saveStatus()
      }
    }
    runStatus.status = 'COMPLETED'
    runStatus.current_step = null
    saveStatus()
  } catch (err) {
    runStatus.status = 'ABORTED'
    runStatus.error = err.message
    saveStatus()
    throw err
  }

  const comparison = summarizeArmComparison(results)
  const markdown = renderComparisonMarkdown(comparison)
  writeFileSync(join(runDir, 'runs.json'), JSON.stringify({ run_id: runId, results }, null, 2) + '\n', 'utf8')
  writeFileSync(join(runDir, 'comparison.json'), JSON.stringify(comparison, null, 2) + '\n', 'utf8')
  writeFileSync(join(runDir, 'comparison.md'), markdown + '\n', 'utf8')

  console.log(JSON.stringify({
    ok: true,
    run_id: runId,
    run_dir: runDir,
    total_runs: results.length,
    comparison_json: join(runDir, 'comparison.json'),
    comparison_md: join(runDir, 'comparison.md'),
    comparison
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
