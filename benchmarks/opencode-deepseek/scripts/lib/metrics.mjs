// Benchmark telemetry parser, DeepSeek Flash/Pro token cost calculator,
// independent Product State auditor, and A/B/C comparison table renderer.
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildDefaultTaskRequirements, evaluateRequirementFidelity } from './requirements.mjs'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
export const PRICING_PATH = resolve(THIS_DIR, '../../config/pricing.json')

export function loadPricing(pricingPath = PRICING_PATH) {
  return JSON.parse(readFileSync(pricingPath, 'utf8'))
}

export function computeTokenCostUsd({
  model,
  inputCacheHit = 0,
  inputCacheMiss = 0,
  output = 0,
  tier = 'off_peak',
  pricing = loadPricing()
}) {
  const modelKey = pricing.models[model]
    ? model
    : model?.includes('pro') || model?.includes('reasoner')
      ? 'deepseek/deepseek-v4-pro'
      : 'deepseek/deepseek-flash'
  const rates = pricing.models[modelKey]?.[tier] ?? pricing.models['deepseek/deepseek-flash'].off_peak
  const usd =
    (Number(inputCacheHit) / 1_000_000) * rates.input_cache_hit +
    (Number(inputCacheMiss) / 1_000_000) * rates.input_cache_miss +
    (Number(output) / 1_000_000) * rates.output
  return Number(usd.toFixed(6))
}

const INVALID_PROJECT_ID_TOKENS = new Set([
  'null',
  'none',
  'undefined',
  'unknown',
  'unknown_project_id',
  'string',
  'n/a',
  'na'
])

function isPlausibleProjectId(candidate) {
  const s = String(candidate || '').trim()
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(s)) return false
  if (INVALID_PROJECT_ID_TOKENS.has(s.toLowerCase())) return false
  return true
}

export function extractProjectId(text) {
  const src = String(text || '')
  const patterns = [
    /"project_id"\s*:\s*"([A-Za-z0-9_-]{4,64})"/,
    /\bproject_id[`*_"' ]*[:=][`*_"' ]*([A-Za-z0-9_-]{4,64})/i,
    /\|\s*[`*_]*project_id[`*_]*\s*\|\s*[`*_]*([A-Za-z0-9_-]{4,64})[`*_]*\s*\|/i
  ]
  for (const re of patterns) {
    const m = re.exec(src)
    if (m && isPlausibleProjectId(m[1])) return m[1]
  }
  return null
}

function extractProjectIdsFromToolOutput(output) {
  const found = []
  if (output && typeof output === 'object') {
    for (const val of [output.project_id, output.state?.product_id, output.product_id]) {
      if (isPlausibleProjectId(val) && !found.includes(val)) found.push(val)
    }
    return found
  }
  const str = String(output || '')
  if (!str) return found
  try {
    const parsed = JSON.parse(str)
    if (parsed && typeof parsed === 'object') {
      for (const val of [parsed.project_id, parsed.state?.product_id, parsed.product_id]) {
        if (isPlausibleProjectId(val) && !found.includes(val)) found.push(val)
      }
      if (found.length) return found
    }
  } catch {
    // Non-JSON output; fall through to pattern extraction
  }
  const fallback = extractProjectId(str)
  if (fallback) found.push(fallback)
  return found
}

export function extractProjectIdFromParsed(parsed) {
  if (!parsed || typeof parsed !== 'object') return null
  if (Array.isArray(parsed.discovered_project_ids)) {
    const fromMcp = parsed.discovered_project_ids.find(isPlausibleProjectId)
    if (fromMcp) return fromMcp
  }
  if (Array.isArray(parsed.subagent_project_ids)) {
    const fromSub = parsed.subagent_project_ids.find(isPlausibleProjectId)
    if (fromSub) return fromSub
  }
  return extractProjectId(parsed.text_output)
}

/**
 * Normalize per-step token counts across OpenCode 1.x (where `tokens.input` is already
 * non-cached / exclusive of `tokens.cache.read`) and OpenAI-style usage objects
 * (where `prompt_tokens` includes cached tokens).
 */
export function normalizeStepTokens(tokens) {
  if (!tokens || typeof tokens !== 'object') {
    return { hit: 0, miss: 0, output_text: 0, reasoning: 0, out: 0 }
  }
  const hit = Number(tokens.cache?.read ?? tokens.prompt_cache_hit_tokens ?? tokens.cached_input_tokens ?? 0)
  const cacheWrite = Number(tokens.cache?.write ?? 0)
  const outputText = Number(tokens.output ?? tokens.completion_tokens ?? 0)
  const reasoning = Number(tokens.reasoning ?? 0)
  const out = outputText + reasoning

  let miss
  if (tokens.prompt_cache_miss_tokens != null) {
    miss = Number(tokens.prompt_cache_miss_tokens)
  } else if (tokens.input != null) {
    const rawIn = Number(tokens.input)
    if (typeof tokens.total === 'number') {
      const exclusiveSum = rawIn + hit + cacheWrite + out
      const inclusiveSum = rawIn + cacheWrite + out
      if (exclusiveSum === tokens.total) {
        miss = rawIn
      } else if (inclusiveSum === tokens.total && rawIn >= hit) {
        miss = rawIn - hit
      } else {
        miss = rawIn
      }
    } else {
      // OpenCode step_finish schema reports `tokens.input` as non-cached input tokens
      miss = rawIn
    }
  } else if (tokens.prompt_tokens != null) {
    // OpenAI Chat Completions `prompt_tokens` includes cached tokens
    miss = Math.max(0, Number(tokens.prompt_tokens) - hit)
  } else {
    miss = 0
  }

  return {
    hit: Math.max(0, hit),
    miss: Math.max(0, miss),
    output_text: Math.max(0, outputText),
    reasoning: Math.max(0, reasoning),
    out: Math.max(0, out)
  }
}

/**
 * Parse OpenCode `run --format json` newline-delimited JSON events into structured metrics.
 * Tolerates schema variations across OpenCode 1.x / 2.x event formats.
 */
export function parseOpenCodeJsonl(stdoutText, { defaultModel = 'deepseek/deepseek-flash', pricingTier = 'off_peak', pricing = loadPricing() } = {}) {
  const lines = String(stdoutText || '').split(/\r?\n/).filter(l => l.trim())
  const events = []
  const toolCalls = []
  const subagentsInvoked = new Set()
  const modelBuckets = new Map()
  const textFragments = []
  const errors = []
  const startProductProjectIds = []
  const mcpProjectIds = []
  const subagentProjectIds = []
  const subagentHandoffs = []
  const subagentSessionIds = []
  let sessionId = null
  let reportedCostUsd = 0
  let hasReportedCost = false

  function pushUnique(arr, id) {
    if (isPlausibleProjectId(id) && !arr.includes(id)) arr.push(id)
  }

  function addUsage(modelName, { hit = 0, miss = 0, out = 0, reasoning = 0 }) {
    const key = modelName || defaultModel
    const cur = modelBuckets.get(key) ?? {
      model: key,
      input_cache_hit: 0,
      input_cache_miss: 0,
      output: 0,
      reasoning: 0
    }
    cur.input_cache_hit += Number(hit || 0)
    cur.input_cache_miss += Number(miss || 0)
    cur.output += Number(out || 0)
    cur.reasoning += Number(reasoning || 0)
    modelBuckets.set(key, cur)
  }

  for (const line of lines) {
    let ev
    try {
      ev = JSON.parse(line)
    } catch {
      continue
    }
    events.push(ev)
    if (!sessionId && (ev.sessionID || ev.session_id || ev.part?.sessionID)) {
      sessionId = ev.sessionID || ev.session_id || ev.part?.sessionID
    }
    const evModel = ev.model || ev.part?.model || ev.info?.modelID || defaultModel

    if (ev.type === 'text' && (ev.part?.text || ev.text)) {
      textFragments.push(ev.part?.text || ev.text)
    }
    if (ev.type === 'error' || ev.error) {
      errors.push(typeof ev.error === 'string' ? ev.error : JSON.stringify(ev.error || ev))
    }

    // Tool call events (OpenCode JSONL `tool_use` / `tool_result` shapes)
    const part = ev.part ?? ev
    if (ev.type === 'tool_use' || part?.type === 'tool') {
      const toolName = part.tool || part.name || 'unknown_tool'
      const state = part.state ?? {}
      const status = state.status || (part.error ? 'error' : 'completed')
      const input = state.input ?? part.input ?? {}
      const isError = status === 'error' || Boolean(state.error) || /"ok"\s*:\s*false/.test(String(state.output || ''))
      const isMcp = toolName.includes('image2product') || /^(start_product|ingest_multimodal_intent|get_product_state|inspect_product_capabilities|create_candidate|construct_geometry|update_parameter|assign_material|inspect_part|render_view|run_geometry_check|run_engineering_check|propose_revision|commit_revision|evolve_product|export_pdf_package|open_living_workspace)$/.test(toolName)
      const isSubagent = toolName === 'task' || toolName === 'subagent' || /subagent/i.test(toolName)
      if (isSubagent) {
        const target = input.subagent_type || input.agent || input.name || 'unknown_subagent'
        subagentsInvoked.add(String(target))
        const childSid = state.metadata?.sessionId || state.metadata?.session_id || null
        if (childSid && !subagentSessionIds.includes(childSid)) {
          subagentSessionIds.push(childSid)
        }
        subagentHandoffs.push({
          subagent_type: String(target),
          session_id: childSid,
          description: input.description || null,
          status,
          ok: !isError,
          prompt_chars: String(input.prompt || '').length,
          output_chars: String(state.output || '').length
        })
        for (const pid of extractProjectIdsFromToolOutput(state.output)) {
          pushUnique(subagentProjectIds, pid)
        }
      }
      if (isMcp) {
        const outIds = extractProjectIdsFromToolOutput(state.output)
        if (/start_product$/i.test(toolName)) {
          for (const pid of outIds) pushUnique(startProductProjectIds, pid)
        }
        for (const pid of outIds) pushUnique(mcpProjectIds, pid)
        if (input?.project_id) pushUnique(mcpProjectIds, input.project_id)
      }
      toolCalls.push({
        tool: toolName,
        is_mcp: isMcp,
        is_subagent: isSubagent,
        status,
        ok: !isError,
        error: isError ? String(state.error || 'TOOL_ERROR') : null
      })
    }

    // Token usage & raw cost from step_finish or message metadata
    const tokens = ev.tokens || part?.tokens || ev.usage || ev.info?.tokens
    if (tokens && typeof tokens === 'object') {
      const norm = normalizeStepTokens(tokens)
      addUsage(evModel, { hit: norm.hit, miss: norm.miss, out: norm.out, reasoning: norm.reasoning })
    }
    const rawCost = typeof part?.cost === 'number' ? part.cost : typeof ev.cost === 'number' ? ev.cost : null
    if (rawCost !== null && Number.isFinite(rawCost)) {
      reportedCostUsd += rawCost
      hasReportedCost = true
    }
  }

  const discoveredProjectIds = [...startProductProjectIds]
  for (const pid of mcpProjectIds) pushUnique(discoveredProjectIds, pid)

  let totalCostUsd = 0
  let totalInputHit = 0
  let totalInputMiss = 0
  let totalOutput = 0
  let flashCostUsd = 0
  let proCostUsd = 0
  const byModel = {}

  for (const [modelName, bucket] of modelBuckets.entries()) {
    const cost = computeTokenCostUsd({
      model: modelName,
      inputCacheHit: bucket.input_cache_hit,
      inputCacheMiss: bucket.input_cache_miss,
      output: bucket.output,
      tier: pricingTier,
      pricing
    })
    byModel[modelName] = { ...bucket, cost_usd: cost }
    totalCostUsd += cost
    totalInputHit += bucket.input_cache_hit
    totalInputMiss += bucket.input_cache_miss
    totalOutput += bucket.output
    if (modelName.includes('pro') || modelName.includes('reasoner')) proCostUsd += cost
    else flashCostUsd += cost
  }

  const failedCalls = toolCalls.filter(c => !c.ok).length
  const totalCalls = toolCalls.length
  const computedCostRounded = Number(totalCostUsd.toFixed(6))
  const reportedCostRounded = hasReportedCost ? Number(reportedCostUsd.toFixed(6)) : null

  return {
    session_id: sessionId,
    event_count: events.length,
    text_output: textFragments.join('\n').trim(),
    discovered_project_ids: discoveredProjectIds,
    subagent_project_ids: subagentProjectIds,
    tokens: {
      input_cache_hit: totalInputHit,
      input_cache_miss: totalInputMiss,
      output: totalOutput,
      total: totalInputHit + totalInputMiss + totalOutput,
      by_model: byModel
    },
    token_cost_usd: computedCostRounded,
    reported_cost_usd: reportedCostRounded,
    cost_delta_usd: reportedCostRounded !== null ? Number((computedCostRounded - reportedCostRounded).toFixed(6)) : null,
    flash_cost_usd: Number(flashCostUsd.toFixed(6)),
    pro_cost_usd: Number(proCostUsd.toFixed(6)),
    tool_calls_total: totalCalls,
    mcp_tool_calls: toolCalls.filter(c => c.is_mcp).length,
    subagent_calls: toolCalls.filter(c => c.is_subagent).length,
    unique_subagents_invoked: [...subagentsInvoked],
    subagent_session_ids: subagentSessionIds,
    subagent_handoffs: subagentHandoffs,
    tool_error_count: failedCalls,
    tool_failure_rate: totalCalls > 0 ? Number((failedCalls / totalCalls).toFixed(4)) : 0,
    errors
  }
}

/**
 * Parse an exported OpenCode child session JSON (`opencode export <sessionId>`)
 * into token, cost, and tool telemetry so multi-agent runs never hide child-session spend.
 */
export function parseExportedOpenCodeSession(exportedJsonText, { defaultModel = 'deepseek/deepseek-flash', pricingTier = 'off_peak', pricing = loadPricing() } = {}) {
  const raw = String(exportedJsonText || '').trim()
  const jsonStart = raw.indexOf('{')
  if (jsonStart < 0) return null
  const doc = JSON.parse(raw.slice(jsonStart))
  let hit = 0
  let miss = 0
  let out = 0
  let reasoning = 0
  let reportedCost = 0
  let hasReportedCost = false
  let modelName = defaultModel
  let toolCallsTotal = 0
  let mcpToolCalls = 0
  let toolErrorCount = 0
  const mcpToolsUsed = []

  for (const m of doc.messages || []) {
    const info = m.info || {}
    if (info.providerID && info.modelID) {
      modelName = `${info.providerID}/${info.modelID}`
    } else if (info.model?.providerID && info.model?.modelID) {
      modelName = `${info.model.providerID}/${info.model.modelID}`
    }
    if (info.tokens && typeof info.tokens === 'object') {
      const norm = normalizeStepTokens(info.tokens)
      hit += norm.hit
      miss += norm.miss
      out += norm.out
      reasoning += norm.reasoning
    }
    if (typeof info.cost === 'number' && Number.isFinite(info.cost)) {
      reportedCost += info.cost
      hasReportedCost = true
    }
    for (const p of m.parts || []) {
      if (p.type === 'tool') {
        toolCallsTotal += 1
        const tName = p.tool || 'unknown_tool'
        const isMcp = tName.includes('image2product')
        if (isMcp) {
          mcpToolCalls += 1
          mcpToolsUsed.push(tName)
        }
        const st = p.state?.status || 'completed'
        const isErr = st === 'error' || Boolean(p.state?.error) || /"ok"\s*:\s*false/.test(String(p.state?.output || ''))
        if (isErr) toolErrorCount += 1
      }
    }
  }

  const computedCost = computeTokenCostUsd({
    model: modelName,
    inputCacheHit: hit,
    inputCacheMiss: miss,
    output: out,
    tier: pricingTier,
    pricing
  })

  return {
    session_id: doc.info?.id || null,
    agent: doc.info?.agent || null,
    model: modelName,
    tokens: {
      input_cache_hit: hit,
      input_cache_miss: miss,
      output: out,
      reasoning,
      total: hit + miss + out
    },
    token_cost_usd: computedCost,
    reported_cost_usd: hasReportedCost ? Number(reportedCost.toFixed(6)) : null,
    cost_delta_usd: hasReportedCost ? Number((computedCost - Number(reportedCost.toFixed(6))).toFixed(6)) : null,
    tool_calls_total: toolCallsTotal,
    mcp_tool_calls: mcpToolCalls,
    mcp_tools_used: mcpToolsUsed,
    tool_error_count: toolErrorCount
  }
}

/**
 * Roll up exported child subagent session telemetry into the parent parsed metrics
 * so Arm B / Arm C total tokens, costs, and tool counts include every spawned subagent.
 */
export function rollupSubagentSessions(parentMetrics, childSessions = []) {
  const validChildren = (childSessions || []).filter(Boolean)
  if (!validChildren.length) {
    return {
      ...parentMetrics,
      coordinator_tokens_total: parentMetrics.tokens.total,
      coordinator_cost_usd: parentMetrics.token_cost_usd,
      subagent_tokens_total: 0,
      subagent_cost_usd: 0,
      subagent_sessions: []
    }
  }

  const byModel = {}
  for (const [k, v] of Object.entries(parentMetrics.tokens.by_model || {})) {
    byModel[k] = { ...v }
  }

  let hit = parentMetrics.tokens.input_cache_hit
  let miss = parentMetrics.tokens.input_cache_miss
  let out = parentMetrics.tokens.output
  let totalCost = parentMetrics.token_cost_usd
  let reportedCost = parentMetrics.reported_cost_usd ?? 0
  let hasReportedCost = parentMetrics.reported_cost_usd !== null && parentMetrics.reported_cost_usd !== undefined
  let flashCost = parentMetrics.flash_cost_usd
  let proCost = parentMetrics.pro_cost_usd
  let totalCalls = parentMetrics.tool_calls_total
  let mcpCalls = parentMetrics.mcp_tool_calls
  let errCount = parentMetrics.tool_error_count
  let subTokensTotal = 0
  let subCostTotal = 0

  for (const child of validChildren) {
    hit += child.tokens.input_cache_hit
    miss += child.tokens.input_cache_miss
    out += child.tokens.output
    subTokensTotal += child.tokens.total
    totalCost += child.token_cost_usd
    subCostTotal += child.token_cost_usd
    if (typeof child.reported_cost_usd === 'number') {
      reportedCost += child.reported_cost_usd
      hasReportedCost = true
    }
    if (child.model.includes('pro') || child.model.includes('reasoner')) proCost += child.token_cost_usd
    else flashCost += child.token_cost_usd
    totalCalls += child.tool_calls_total
    mcpCalls += child.mcp_tool_calls
    errCount += child.tool_error_count

    const cur = byModel[child.model] ?? {
      model: child.model,
      input_cache_hit: 0,
      input_cache_miss: 0,
      output: 0,
      reasoning: 0,
      cost_usd: 0
    }
    cur.input_cache_hit += child.tokens.input_cache_hit
    cur.input_cache_miss += child.tokens.input_cache_miss
    cur.output += child.tokens.output
    cur.reasoning += child.tokens.reasoning
    cur.cost_usd = Number((cur.cost_usd + child.token_cost_usd).toFixed(6))
    byModel[child.model] = cur
  }

  const computedRounded = Number(totalCost.toFixed(6))
  const reportedRounded = hasReportedCost ? Number(reportedCost.toFixed(6)) : null

  return {
    ...parentMetrics,
    coordinator_tokens_total: parentMetrics.tokens.total,
    coordinator_cost_usd: parentMetrics.token_cost_usd,
    subagent_tokens_total: subTokensTotal,
    subagent_cost_usd: Number(subCostTotal.toFixed(6)),
    subagent_sessions: validChildren,
    tokens: {
      input_cache_hit: hit,
      input_cache_miss: miss,
      output: out,
      total: hit + miss + out,
      by_model: byModel
    },
    token_cost_usd: computedRounded,
    reported_cost_usd: reportedRounded,
    cost_delta_usd: reportedRounded !== null ? Number((computedRounded - reportedRounded).toFixed(6)) : null,
    flash_cost_usd: Number(flashCost.toFixed(6)),
    pro_cost_usd: Number(proCost.toFixed(6)),
    tool_calls_total: totalCalls,
    mcp_tool_calls: mcpCalls,
    tool_error_count: errCount,
    tool_failure_rate: totalCalls > 0 ? Number((errCount / totalCalls).toFixed(4)) : 0
  }
}

/**
 * Evaluate geometry quality from `get_product_state` payload.
 * Supports both inline `active_candidate.geometry_check` and the summary shape returned
 * by `get_product_state` (`verification_status.active_candidate_geometry` + `recent_operations`).
 */
export function evaluateGeometryAudit(state) {
  const cand = state?.active_candidate ?? null
  const inlineGeom = cand?.geometry_check ?? null
  const recentOps = Array.isArray(state?.recent_operations) ? state.recent_operations : []
  const geomOps = recentOps.filter(
    op => op && (op.tool === 'construct_geometry' || op.tool === 'run_geometry_check')
  )
  const matchingCandidateOps = cand?.candidate_id
    ? geomOps.filter(op => op.candidate_id === cand.candidate_id)
    : geomOps
  const latestGeomOp =
    matchingCandidateOps.length > 0
      ? matchingCandidateOps[matchingCandidateOps.length - 1]
      : geomOps.length > 0
        ? geomOps[geomOps.length - 1]
        : null

  const status =
    inlineGeom?.status ??
    state?.verification_status?.active_candidate_geometry ??
    latestGeomOp?.outcome ??
    'NOT_RUN'
  const stepSolids = Number(inlineGeom?.step_solids ?? latestGeomOp?.step_solids ?? 0)
  const stepSha256 = inlineGeom?.step_sha256 ?? latestGeomOp?.step_sha256 ?? null
  const glbSha256 = inlineGeom?.glb_sha256 ?? latestGeomOp?.glb_sha256 ?? null
  const checksStale = Boolean(
    cand?.checks_stale ?? state?.verification_status?.active_candidate_stale ?? false
  )

  const geomPass = status === 'PASS' && stepSolids > 0 && Boolean(stepSha256) && Boolean(glbSha256)
  let geomScore = 0
  if (status === 'PASS') geomScore += 50
  if (stepSolids > 0) geomScore += 20
  if (stepSha256 && glbSha256) geomScore += 20
  if (status === 'PASS' && !checksStale) geomScore += 10

  return {
    pass: geomPass,
    status,
    step_solids: stepSolids,
    step_sha256: stepSha256,
    glb_sha256: glbSha256,
    checks_stale: checksStale,
    source: inlineGeom ? 'active_candidate.geometry_check' : latestGeomOp ? 'verification_status+recent_operations' : 'verification_status',
    score_0_100: geomScore
  }
}

/**
 * Independently audit geometry quality, engineering verification, DFM correctness,
 * requirement fidelity, revision, and delivery directly from Image2Product's isolated test DB
 * via MCP — never trusting LLM self-reported claims.
 */
export async function auditProjectViaMcp(mcpClient, projectId, taskSpec = {}, { i2pHome = null } = {}) {
  if (!projectId) {
    return {
      audited: false,
      reason: 'NO_PROJECT_ID',
      geometry_quality: { pass: false, score_0_100: 0 },
      engineering_verification: { applicable: false, status: 'NOT_APPLICABLE', score_0_100: null },
      dfm_correctness: { applicable: Boolean(taskSpec.requires_dfm), score_0_100: taskSpec.requires_dfm ? 0 : null },
      requirement_fidelity: { score_0_100: 0, hard_gate_failed: true, must_all_pass: false, requirements: [] },
      delivery_completeness: { applicable: Boolean(taskSpec.requires_pdf_step), score_0_100: taskSpec.requires_pdf_step ? 0 : null },
      revision_verified: false,
      delivery_verified: false
    }
  }
  const stRes = await mcpClient.callTool('get_product_state', { project_id: projectId }, { allowError: true })
  if (!stRes.ok) {
    return {
      audited: false,
      reason: stRes.result?.error || 'GET_PRODUCT_STATE_FAILED',
      geometry_quality: { pass: false, score_0_100: 0 },
      engineering_verification: { applicable: false, status: 'NOT_APPLICABLE', score_0_100: null },
      dfm_correctness: { applicable: Boolean(taskSpec.requires_dfm), score_0_100: taskSpec.requires_dfm ? 0 : null },
      requirement_fidelity: { score_0_100: 0, hard_gate_failed: true, must_all_pass: false, requirements: [] },
      delivery_completeness: { applicable: Boolean(taskSpec.requires_pdf_step), score_0_100: taskSpec.requires_pdf_step ? 0 : null },
      revision_verified: false,
      delivery_verified: false
    }
  }
  const state = stRes.result.state
  const geometryQuality = evaluateGeometryAudit(state)

  // Read persisted full active candidate JSON from isolated DB when available (read-only)
  // so Requirement Fidelity can inspect exact parameters, bounds_mm, and body vs overall envelope.
  let persistedCandidate = null
  const effectiveHome = i2pHome || mcpClient?.i2pHome || null
  const activeCandId = state.active_candidate?.candidate_id || 'opt-1'
  if (effectiveHome) {
    const candPath = join(effectiveHome, 'Workspace', 'Projects', projectId, '.image2product', 'ai-native', 'candidates', `${activeCandId}.json`)
    if (existsSync(candPath)) {
      try {
        persistedCandidate = JSON.parse(readFileSync(candPath, 'utf8'))
      } catch {}
    }
  }

  // Engineering verification score (distinct from geometry and DFM)
  const engStatus = state.verification_status?.active_candidate_engineering ?? 'NOT_RUN'
  const engScore =
    engStatus === 'PASS_WITHIN_ASSUMPTIONS' || engStatus === 'PASS'
      ? 100
      : engStatus === 'INCOMPLETE'
        ? 60
        : engStatus === 'FAIL'
          ? 0
          : null
  const engineeringVerification = {
    applicable: engStatus !== 'NOT_RUN',
    status: engStatus,
    score_0_100: engScore
  }

  // DFM audit from persisted dfm_evidence_validity
  const dfmRecords = state.dfm_evidence_validity?.records ?? []
  let dfmScore = null
  let dfmSummary = { applicable: Boolean(taskSpec.requires_dfm), executed: dfmRecords.length > 0, record_count: dfmRecords.length, score_0_100: null }
  if (taskSpec.requires_dfm || dfmRecords.length > 0) {
    const validCount = dfmRecords.filter(r => r.validity === 'VALID').length
    const passCount = dfmRecords.filter(r => r.status === 'PASS').length
    const failCount = dfmRecords.filter(r => r.status === 'FAIL').length
    const warnCount = dfmRecords.filter(r => r.status === 'WARNING').length
    const unknownCount = dfmRecords.filter(r => r.status === 'UNKNOWN').length
    const allValid = dfmRecords.length > 0 && validCount === dfmRecords.length
    dfmScore = dfmRecords.length === 0
      ? 0
      : Math.min(100, (allValid ? 50 : validCount > 0 ? 30 : 10) + (passCount > 0 ? 30 : 0) + (failCount === 0 && unknownCount === 0 ? 20 : failCount === 0 ? 10 : 0))
    dfmSummary = {
      applicable: true,
      executed: dfmRecords.length > 0,
      record_count: dfmRecords.length,
      valid_count: validCount,
      stale_count: dfmRecords.filter(r => r.validity === 'STALE').length,
      pass_count: passCount,
      warning_count: warnCount,
      fail_count: failCount,
      unknown_count: unknownCount,
      statuses: dfmRecords.map(r => ({ part_id: r.part_id, check_id: r.check_id, status: r.status, validity: r.validity })),
      score_0_100: dfmScore
    }
  }

  const revNum = Number(state.current_revision?.revision || 0)
  const revSha = state.current_revision?.revision_sha256 || null
  const revisionVerified = taskSpec.requires_revision_commit ? revNum >= 1 && Boolean(revSha) : true

  let deliveryVerified = !taskSpec.requires_pdf_step
  let deliveryDetail = null
  let deliveryScore = taskSpec.requires_pdf_step ? 0 : null
  if (taskSpec.requires_pdf_step && revNum >= 1) {
    const exp = await mcpClient.callTool('export_pdf_package', { project_id: projectId }, { allowError: true })
    if (exp.ok) {
      const pdfExists = existsSync(exp.result.pdf_path)
      const stepExists = existsSync(exp.result.step_path)
      const glbExists = exp.result.glb_path ? existsSync(exp.result.glb_path) : false
      const stepHeaderOk = stepExists && readFileSync(exp.result.step_path, 'utf8').slice(0, 32).includes('ISO-10303-21')
      const stepSha = stepExists ? createHash('sha256').update(readFileSync(exp.result.step_path)).digest('hex') : null
      const revConsistent = !exp.result.revision_sha256 || !revSha || exp.result.revision_sha256 === revSha
      deliveryVerified = Boolean(exp.result.audit?.verified && pdfExists && stepExists && stepHeaderOk && revConsistent)
      deliveryScore =
        (pdfExists && exp.result.audit?.verified ? 40 : 0) +
        (stepExists && stepHeaderOk ? 35 : 0) +
        (revConsistent ? 15 : 0) +
        (glbExists ? 10 : 10)
      deliveryDetail = {
        pdf_exists: pdfExists,
        pdf_path: exp.result.pdf_path,
        step_exists: stepExists,
        step_path: exp.result.step_path,
        glb_exists: glbExists,
        step_iso_header: stepHeaderOk,
        step_sha256: stepSha,
        revision: revNum,
        revision_sha256: exp.result.revision_sha256 ?? revSha,
        revision_consistent: revConsistent,
        audit_verified: Boolean(exp.result.audit?.verified),
        page_count: exp.result.audit?.page_count ?? 0
      }
    } else {
      deliveryVerified = false
      deliveryScore = 0
      deliveryDetail = { error: exp.result?.error || 'EXPORT_FAILED' }
    }
  }

  // Independent Requirement Fidelity evaluation (separate from Geometry / DFM / Delivery)
  const taskReqs = buildDefaultTaskRequirements(taskSpec)
  const requirementFidelity = evaluateRequirementFidelity({
    requirements: taskReqs,
    prior_requirements: taskSpec.prior_requirements ?? [],
    state,
    candidate: persistedCandidate,
    delivery: deliveryDetail,
    revision_id: revSha ?? (revNum > 0 ? `R${revNum}` : null)
  })

  // Separate real human interventions from simulated benchmark approvals and pending DecisionRequests
  const approvals = state.decision_records?.filter(r => r.kind === 'APPROVAL_RECORD') ?? state.approval_records ?? []
  const simulatedApprovals = approvals.filter(a => /benchmark|simulated/i.test(String(a.actor || ''))).length
  const realHumanApprovals = approvals.length - simulatedApprovals
  const openDecisions = (state.pending_decisions ?? []).filter(d => d.status === 'OPEN').length
  const humanInterventions = {
    actual_user_questions: 0,
    requirement_clarifications: 0,
    manual_selections: 0,
    manual_corrections: 0,
    human_approvals: realHumanApprovals,
    simulated_approvals: simulatedApprovals,
    pending_open_decisions: openDecisions,
    // Backward-compatible aliases
    open_decisions: openDecisions,
    recorded_approvals: approvals.length
  }

  return {
    audited: true,
    project_id: projectId,
    product_type: state.product_type,
    state_digest: state.state_digest,
    completion_state: state.completion_state?.state ?? 'UNKNOWN',
    geometry_quality: geometryQuality,
    engineering_verification: engineeringVerification,
    dfm_correctness: dfmSummary,
    requirement_fidelity: requirementFidelity,
    delivery_completeness: {
      applicable: Boolean(taskSpec.requires_pdf_step),
      verified: deliveryVerified,
      score_0_100: deliveryScore,
      detail: deliveryDetail
    },
    revision_verified: revisionVerified,
    current_revision: revNum,
    delivery_verified: deliveryVerified,
    delivery_detail: deliveryDetail,
    human_interventions: humanInterventions
  }
}

export function summarizeArmComparison(runs = []) {
  const armKeys = [...new Set(runs.map(r => r.arm).filter(Boolean))]
  const keys = armKeys.length ? armKeys : ['A', 'B', 'C']
  const byArm = {}
  for (const k of keys) byArm[k] = []
  for (const r of runs) {
    if (!byArm[r.arm]) byArm[r.arm] = []
    byArm[r.arm].push(r)
  }

  const avg = arr => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(4)) : 0)
  const sum = arr => Number(arr.reduce((a, b) => a + b, 0).toFixed(6))

  const summary = {}
  for (const arm of Object.keys(byArm)) {
    const list = byArm[arm]
    const successes = list.filter(r => r.task_success).length
    const dfmScores = list.map(r => r.audit?.dfm_correctness?.score_0_100).filter(v => typeof v === 'number')
    const geomScores = list.map(r => r.audit?.geometry_quality?.score_0_100).filter(v => typeof v === 'number')
    const reqScores = list.map(r => r.audit?.requirement_fidelity?.score_0_100).filter(v => typeof v === 'number')
    const totalCost = sum(list.map(r => r.metrics?.token_cost_usd ?? 0))
    summary[arm] = {
      runs: list.length,
      successes,
      success_rate: list.length ? Number((successes / list.length).toFixed(4)) : 0,
      total_token_cost_usd: totalCost,
      cost_per_success_usd: successes > 0 ? Number((totalCost / successes).toFixed(6)) : null,
      avg_duration_ms: Math.round(avg(list.map(r => r.duration_ms ?? 0))),
      avg_tool_calls: avg(list.map(r => r.metrics?.tool_calls_total ?? 0)),
      avg_tool_failure_rate: avg(list.map(r => r.metrics?.tool_failure_rate ?? 0)),
      avg_geometry_quality: avg(geomScores),
      avg_requirement_fidelity: reqScores.length ? avg(reqScores) : null,
      avg_dfm_correctness: dfmScores.length ? avg(dfmScores) : null,
      total_human_interventions: list.reduce((acc, r) => acc + (r.human_interventions_count ?? 0), 0),
      avg_unique_agents_used: avg(list.map(r => 1 + (r.metrics?.unique_subagents_invoked?.length ?? 0)))
    }
  }

  // Anti-gaming verdict: agent count is NEVER treated as success
  const warnings = []
  if (summary.A?.runs > 0 && summary.B?.runs > 0) {
    const bImproved =
      summary.B.success_rate > summary.A.success_rate ||
      (summary.B.avg_requirement_fidelity ?? 0) > (summary.A.avg_requirement_fidelity ?? 0) ||
      summary.B.avg_geometry_quality > summary.A.avg_geometry_quality ||
      (summary.B.avg_dfm_correctness ?? 0) > (summary.A.avg_dfm_correctness ?? 0)
    if (!bImproved && summary.B.total_token_cost_usd > summary.A.total_token_cost_usd) {
      warnings.push('ARM_B_MULTI_AGENT_OVERHEAD_WITHOUT_VERIFIED_GAIN')
    }
  }
  if (summary.B?.runs > 0 && summary.C?.runs > 0) {
    const cImproved =
      summary.C.success_rate > summary.B.success_rate ||
      (summary.C.avg_requirement_fidelity ?? 0) > (summary.B.avg_requirement_fidelity ?? 0) ||
      summary.C.avg_geometry_quality > summary.B.avg_geometry_quality ||
      (summary.C.avg_dfm_correctness ?? 0) > (summary.B.avg_dfm_correctness ?? 0)
    if (!cImproved && summary.C.total_token_cost_usd > summary.B.total_token_cost_usd) {
      warnings.push('ARM_C_PRO_ESCALATION_COST_WITHOUT_VERIFIED_GAIN')
    }
  }

  return {
    schema_version: 'i2p-bench-comparison/1.1',
    guardrail: 'Agent count is never counted as success; arms are ranked strictly on verified outcomes, Requirement Fidelity, and cost-efficiency.',
    arms: summary,
    warnings
  }
}

export function renderComparisonMarkdown(comparison) {
  const rows = Object.keys(comparison.arms).map(arm => {
    const s = comparison.arms[arm]
    return `| Arm ${arm} | ${s.runs} | ${(s.success_rate * 100).toFixed(1)}% | $${s.total_token_cost_usd.toFixed(4)} | ${s.cost_per_success_usd != null ? '$' + s.cost_per_success_usd.toFixed(4) : 'N/A'} | ${(s.avg_duration_ms / 1000).toFixed(1)}s | ${s.avg_tool_calls.toFixed(1)} | ${(s.avg_tool_failure_rate * 100).toFixed(1)}% | ${s.avg_requirement_fidelity != null ? s.avg_requirement_fidelity.toFixed(1) : 'N/A'} | ${s.avg_geometry_quality.toFixed(1)} | ${s.avg_dfm_correctness != null ? s.avg_dfm_correctness.toFixed(1) : 'N/A'} | ${s.total_human_interventions} | ${s.avg_unique_agents_used.toFixed(1)} |`
  })
  return [
    '# Image2Product External Agent Benchmark — Controlled Comparison',
    '',
    `> **Guardrail**: ${comparison.guardrail}`,
    '',
    '| Arm | Runs | Task Success | Total Token Cost | Cost / Success | Avg Time | Avg Tool Calls | Tool Failure Rate | Avg Req Fidelity | Avg Geometry Score | Avg DFM Score | Human Interventions | Avg Active Agents (Info Only) |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...rows,
    '',
    ...(comparison.warnings.length
      ? ['## Anti-Gaming & Cost-Efficiency Warnings', ...comparison.warnings.map(w => `- \`${w}\``), '']
      : ['## Anti-Gaming & Cost-Efficiency Warnings', '- None.', ''])
  ].join('\n')
}
