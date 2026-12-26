import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertOpenCodeSchemaCompatibility,
  checkOpenCodeSchemaCompatibility,
  parseOpenCodeMajorVersion,
  resolveOpenCodeSchema,
  setupBenchmarkEnvironment
} from './setup-env.mjs'
import {
  auditProjectViaMcp,
  computeTokenCostUsd,
  evaluateGeometryAudit,
  extractProjectId,
  extractProjectIdFromParsed,
  normalizeStepTokens,
  parseExportedOpenCodeSession,
  parseOpenCodeJsonl,
  rollupSubagentSessions
} from './lib/metrics.mjs'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const FIXTURE_JSONL_PATH = resolve(THIS_DIR, 'fixtures/opencode-1.19.6-arm-a-t1.jsonl')
const FIXTURE_JSONL = readFileSync(FIXTURE_JSONL_PATH, 'utf8')

// ===== Bug 1: OpenCode V1/V2 schema auto-detection and mismatch guard =====

test('Bug 1: auto-detects V1 schema for OpenCode 1.19.6 and V2 for OpenCode 2.x', () => {
  assert.equal(parseOpenCodeMajorVersion('1.19.6'), 1)
  assert.equal(parseOpenCodeMajorVersion('v2.4.1'), 2)
  assert.equal(parseOpenCodeMajorVersion(''), null)

  assert.equal(resolveOpenCodeSchema({ requestedSchema: 'auto', opencodeVersion: '1.19.6' }), 'v1')
  assert.equal(resolveOpenCodeSchema({ requestedSchema: 'auto', opencodeVersion: '2.0.0' }), 'v2')
  assert.equal(resolveOpenCodeSchema({ requestedSchema: 'auto', opencodeVersion: null }), 'v2')
  assert.equal(resolveOpenCodeSchema({ requestedSchema: 'v1', opencodeVersion: '1.19.6' }), 'v1')
  assert.equal(resolveOpenCodeSchema({ requestedSchema: 'v2', opencodeVersion: '2.0.0' }), 'v2')
  assert.throws(() => resolveOpenCodeSchema({ requestedSchema: 'v3', opencodeVersion: '1.19.6' }), /UNSUPPORTED_OPENCODE_SCHEMA/)
})

test('Bug 1: blocks incompatible OpenCode version and schema combinations', () => {
  assert.equal(checkOpenCodeSchemaCompatibility({ schema: 'v1', opencodeVersion: '1.19.6' }).ok, true)
  assert.equal(checkOpenCodeSchemaCompatibility({ schema: 'v2', opencodeVersion: '2.1.0' }).ok, true)

  const v2OnV1 = checkOpenCodeSchemaCompatibility({ schema: 'v2', opencodeVersion: '1.19.6' })
  assert.equal(v2OnV1.ok, false)
  assert.match(v2OnV1.reason, /OPENCODE_SCHEMA_MISMATCH/)
  assert.throws(() => assertOpenCodeSchemaCompatibility({ schema: 'v2', opencodeVersion: '1.19.6' }), /OPENCODE_SCHEMA_MISMATCH/)

  const v1OnV2 = checkOpenCodeSchemaCompatibility({ schema: 'v1', opencodeVersion: '2.0.0' })
  assert.equal(v1OnV2.ok, false)
  assert.match(v1OnV2.reason, /OPENCODE_SCHEMA_MISMATCH/)
  assert.throws(() => assertOpenCodeSchemaCompatibility({ schema: 'v1', opencodeVersion: '2.0.0' }), /OPENCODE_SCHEMA_MISMATCH/)
})

test('Bug 1: setupBenchmarkEnvironment(schema=auto) generates valid V1 configs for OpenCode 1.19.6 without V2 keys', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'i2p-bench-schema-v1-'))
  try {
    const env = await setupBenchmarkEnvironment({
      outputDir: join(tmpDir, 'env'),
      stateDir: join(tmpDir, 'state'),
      schema: 'auto',
      probeMcp: false,
      opencodeInfo: { installed: true, command: 'opencode.cmd', version: '1.19.6' }
    })
    assert.equal(env.schema, 'v1')
    assert.equal(env.schema_compatibility.ok, true)
    assert.equal(env.prerequisites.schema_compatible, true)

    const cfgA = JSON.parse(readFileSync(env.arms.A.opencode_config, 'utf8'))
    assert.ok(cfgA.provider?.deepseek, 'V1 config must use top-level provider')
    assert.ok(cfgA.mcp?.image2product, 'V1 config must use top-level mcp.<name>')
    assert.ok(cfgA.agent?.['i2p-single']?.permission, 'V1 agent must use singular permission')
    assert.equal(cfgA.providers, undefined, 'V1 config must not emit V2 providers')
    assert.equal(cfgA.agents, undefined, 'V1 config must not emit V2 agents')
    assert.equal(cfgA.agent['i2p-single'].permissions, undefined, 'V1 agent must not emit V2 permissions')

    const cfgB = JSON.parse(readFileSync(env.arms.B.opencode_config, 'utf8'))
    assert.deepEqual(Object.keys(cfgB.agent).sort(), ['coordinator', 'geometry', 'manufacturing', 'product', 'verification'])
    assert.deepEqual(cfgB.agent.coordinator.permission, {
      edit: 'deny',
      bash: 'deny',
      task: { '*': 'deny', product: 'allow', geometry: 'allow', manufacturing: 'allow', verification: 'allow' }
    })
    assert.deepEqual(cfgB.agent.geometry.permission, { edit: 'deny', bash: 'deny', task: 'deny' })

    const agentMdA = readFileSync(join(env.arms.A.opencode_config_dir, 'agents', 'i2p-single.md'), 'utf8')
    assert.match(agentMdA, /^permission:\n/m)
    assert.doesNotMatch(agentMdA, /^permissions:\n/m)
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
})

// ===== Bug 2: Project ID extraction from MCP tool_use outputs + Markdown bold fallback =====

test('Bug 2: extracts project_id from Markdown bold, backticks, tables, and JSON while rejecting placeholders', () => {
  assert.equal(
    extractProjectId('- **`project_id`**: `368a012d399edd43d86fe98686fb75fd`'),
    '368a012d399edd43d86fe98686fb75fd'
  )
  assert.equal(
    extractProjectId('**project_id:** `abc12345def67890`'),
    'abc12345def67890'
  )
  assert.equal(
    extractProjectId('| **project_id** | `proj_table_987654` |'),
    'proj_table_987654'
  )
  assert.equal(
    extractProjectId('{"project_id": "json_id_123456"}'),
    'json_id_123456'
  )
  assert.equal(extractProjectId('project_id: null'), null)
  assert.equal(extractProjectId('project_id: UNKNOWN_PROJECT_ID'), null)
})

test('Bug 2: prioritizes authoritative MCP tool_use project_id over final model text', () => {
  const parsed = parseOpenCodeJsonl(FIXTURE_JSONL)
  assert.deepEqual(parsed.discovered_project_ids, ['368a012d399edd43d86fe98686fb75fd'])
  assert.equal(extractProjectIdFromParsed(parsed), '368a012d399edd43d86fe98686fb75fd')

  // Even if final LLM text omits project_id or prints a wrong one, MCP tool_use output wins
  const mismatchedText = {
    ...parsed,
    text_output: 'Summary without any id, or wrong project_id: hallucinated_9999'
  }
  assert.equal(extractProjectIdFromParsed(mismatchedText), '368a012d399edd43d86fe98686fb75fd')

  // Subagent tool output fallback works when coordinator delegated start_product
  const subagentOnly = {
    discovered_project_ids: [],
    subagent_project_ids: ['sub_proj_778899'],
    text_output: 'All done.'
  }
  assert.equal(extractProjectIdFromParsed(subagentOnly), 'sub_proj_778899')

  // Final text Markdown fallback works if no MCP/subagent IDs exist
  const textOnly = {
    discovered_project_ids: [],
    subagent_project_ids: [],
    text_output: '- **`project_id`**: `fallback_md_445566`'
  }
  assert.equal(extractProjectIdFromParsed(textOnly), 'fallback_md_445566')
})

// ===== Bug 3: Independent MCP audit geometry field path =====

test('Bug 3: evaluateGeometryAudit and auditProjectViaMcp score real get_product_state PASS as 100/100', async () => {
  const persistedState = {
    product_type: 'wireless_speaker',
    state_digest: '6f8cc9ac25b5e7ec1cb6c71fedef6c6d12f66935a38e28a25d23a057d340d7e2',
    completion_state: { state: 'IN_PROGRESS' },
    current_revision: { revision: 0, revision_sha256: null },
    active_candidate: {
      candidate_id: 'opt-1',
      status: 'CONSTRUCTED',
      checks_stale: false
    },
    verification_status: {
      active_candidate_geometry: 'PASS',
      active_candidate_engineering: 'NOT_RUN',
      active_candidate_stale: false
    },
    recent_operations: [
      {
        stage: 'Construct',
        tool: 'construct_geometry',
        candidate_id: 'opt-1',
        step_solids: 14,
        step_sha256: '723799a94aa2dbf17aa55eaf91e2345be6dedac701182b40bd9d0dac146c6d9e',
        glb_sha256: 'e915af1ec632dde00938d5ea8774b1fb49a75d1610d01fc67a00d9d84abcf11d',
        outcome: 'PASS'
      }
    ],
    dfm_evidence_validity: { records: [] },
    pending_decisions: [{ decision_id: 'DEC_1', status: 'OPEN' }],
    approval_records: []
  }

  const evalGeom = evaluateGeometryAudit(persistedState)
  assert.equal(evalGeom.pass, true)
  assert.equal(evalGeom.status, 'PASS')
  assert.equal(evalGeom.step_solids, 14)
  assert.equal(evalGeom.score_0_100, 100)
  assert.equal(evalGeom.source, 'verification_status+recent_operations')

  const mockMcp = {
    async callTool(name, args) {
      assert.equal(name, 'get_product_state')
      assert.equal(args.project_id, '368a012d399edd43d86fe98686fb75fd')
      return { ok: true, result: { state: persistedState } }
    }
  }
  const audit = await auditProjectViaMcp(mockMcp, '368a012d399edd43d86fe98686fb75fd', {
    requires_dfm: false,
    requires_revision_commit: false,
    requires_pdf_step: false
  })
  assert.equal(audit.audited, true)
  assert.equal(audit.geometry_quality.pass, true)
  assert.equal(audit.geometry_quality.score_0_100, 100)
  assert.equal(audit.geometry_quality.step_solids, 14)
  assert.equal(audit.revision_verified, true)
  assert.equal(audit.delivery_verified, true)

  // Stale PASS drops only the 10-point freshness bonus; NOT_RUN stays 0
  const staleState = {
    ...persistedState,
    active_candidate: { ...persistedState.active_candidate, checks_stale: true }
  }
  assert.equal(evaluateGeometryAudit(staleState).score_0_100, 90)

  const notRunState = {
    ...persistedState,
    verification_status: { active_candidate_geometry: 'NOT_RUN', active_candidate_stale: false },
    recent_operations: []
  }
  assert.equal(evaluateGeometryAudit(notRunState).pass, false)
  assert.equal(evaluateGeometryAudit(notRunState).score_0_100, 0)
})

// ===== Bug 4: OpenCode 1.19.6 token accounting & independent cost reconciliation =====

test('Bug 4: OpenCode 1.19.6 token totals match raw step_finish without double-deducting cache hits', () => {
  // Exclusive OpenCode 1.19.6 step shape (input + cache.read + output + reasoning === total)
  assert.deepEqual(
    normalizeStepTokens({ total: 12826, input: 3331, output: 124, reasoning: 27, cache: { write: 0, read: 9344 } }),
    { hit: 9344, miss: 3331, output_text: 124, reasoning: 27, out: 151 }
  )
  // Inclusive OpenAI-style shape (prompt_tokens includes prompt_cache_hit_tokens)
  assert.deepEqual(
    normalizeStepTokens({ prompt_tokens: 10000, prompt_cache_hit_tokens: 7000, completion_tokens: 250 }),
    { hit: 7000, miss: 3000, output_text: 250, reasoning: 0, out: 250 }
  )

  const parsed = parseOpenCodeJsonl(FIXTURE_JSONL)
  assert.equal(parsed.session_id, 'ses_d5341d901ffe3QUgllZ7m0DwBI')
  assert.equal(parsed.tool_calls_total, 5)
  assert.equal(parsed.mcp_tool_calls, 5)
  assert.equal(parsed.tool_error_count, 0)

  // Exact sum of all 6 step_finish events from real Arm A T1 OpenCode 1.19.6 JSONL
  assert.equal(parsed.tokens.input_cache_hit, 72320)
  assert.equal(parsed.tokens.input_cache_miss, 18331)
  assert.equal(parsed.tokens.output, 1609)
  assert.equal(parsed.tokens.by_model['deepseek/deepseek-flash'].reasoning, 511)
  assert.equal(parsed.tokens.total, 92260)
})

test('Bug 4: computed token cost reconciles exactly with OpenCode raw step_finish cost', () => {
  const parsed = parseOpenCodeJsonl(FIXTURE_JSONL, { pricingTier: 'off_peak' })
  // Independent formula check: (72320*0.003 + 18331*0.15 + 1609*0.60) / 1e6 = 0.00393201
  const manualUsd = Number(((72320 * 0.003 + 18331 * 0.15 + 1609 * 0.60) / 1_000_000).toFixed(6))
  assert.equal(manualUsd, 0.003932)
  assert.equal(
    computeTokenCostUsd({
      model: 'deepseek/deepseek-flash',
      inputCacheHit: 72320,
      inputCacheMiss: 18331,
      output: 1609,
      tier: 'off_peak'
    }),
    0.003932
  )
  assert.equal(parsed.token_cost_usd, 0.003932)
  assert.equal(parsed.reported_cost_usd, 0.003932)
  assert.equal(parsed.cost_delta_usd, 0)
})

test('Multi-agent telemetry: rolls up exported child subagent session tokens, costs, and MCP tool calls', () => {
  const parent = parseOpenCodeJsonl(FIXTURE_JSONL, { pricingTier: 'off_peak' })
  const exportedChild = JSON.stringify({
    info: { id: 'ses_child_verify', agent: 'verification' },
    messages: [
      {
        info: {
          providerID: 'deepseek',
          modelID: 'deepseek-flash',
          tokens: { total: 257109, input: 29626, output: 2830, reasoning: 4365, cache: { read: 220288, write: 0 } },
          cost: 0.009422
        },
        parts: [
          { type: 'tool', tool: 'image2product_run_geometry_check', state: { status: 'completed', output: '{"ok":true}' } },
          { type: 'tool', tool: 'image2product_commit_revision', state: { status: 'completed', output: '{"ok":true}' } }
        ]
      }
    ]
  })
  const child = parseExportedOpenCodeSession(`Exporting session: ses_child_verify\n${exportedChild}`)
  assert.equal(child.agent, 'verification')
  assert.equal(child.tokens.total, 257109)
  assert.equal(child.token_cost_usd, 0.009422)
  assert.equal(child.mcp_tool_calls, 2)

  const rolled = rollupSubagentSessions(parent, [child])
  assert.equal(rolled.coordinator_cost_usd, 0.003932)
  assert.equal(rolled.subagent_cost_usd, 0.009422)
  assert.equal(rolled.token_cost_usd, 0.013354)
  assert.equal(rolled.reported_cost_usd, 0.013354)
  assert.equal(rolled.cost_delta_usd, 0)
  assert.equal(rolled.tokens.total, 92260 + 257109)
  assert.equal(rolled.mcp_tool_calls, 7)
})
