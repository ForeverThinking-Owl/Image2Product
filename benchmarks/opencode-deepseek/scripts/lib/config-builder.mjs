// Isolated OpenCode configuration & agent profile generator for Image2Product External Agent Benchmark.
// Supports OpenCode V2 schema (default: providers / mcp.servers / agents / permissions)
// and OpenCode V1 schema (provider / mcp.<name> / agent / permission), plus .opencode/agents/*.md files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
export const BENCH_ROOT = resolve(THIS_DIR, '../..')
export const REPO_ROOT = resolve(BENCH_ROOT, '../..')
export const MCP_SERVER_PATH = resolve(REPO_ROOT, 'packages/ai-native/mcp-server.mjs')
export const AGENTS_SRC_DIR = resolve(BENCH_ROOT, 'agents')

function normalizeForCompare(p) {
  const r = resolve(p)
  return process.platform === 'win32' ? r.toLowerCase() : r
}

function isSameOrChildPath(candidate, base) {
  const c = normalizeForCompare(candidate)
  const b = normalizeForCompare(base)
  if (c === b) return true
  const rel = relative(b, c)
  return Boolean(rel && !rel.startsWith('..') && !isAbsolute(rel))
}

export function getFormalI2pLocations() {
  const locs = [
    join(homedir(), 'Image2Product'),
    join(homedir(), 'Image2Project')
  ]
  if (process.platform === 'win32') {
    locs.push('D:\\Image2Product', 'D:\\Image2Project')
  }
  if (process.env.I2P_HOME) {
    locs.push(process.env.I2P_HOME)
  }
  return [...new Set(locs.map(p => resolve(p)))]
}

/**
 * Hard safety guard: benchmark test databases MUST NEVER overlap formal I2P_HOME
 * or write inside tracked repository source folders.
 */
export function assertIsolatedStateDir(stateDir) {
  if (!stateDir || !isAbsolute(stateDir)) {
    throw new Error(`STATE_DIR_MUST_BE_ABSOLUTE: ${stateDir}`)
  }
  if (process.platform === 'win32' && !/^[A-Za-z]:\\/.test(resolve(stateDir))) {
    throw new Error(`WINDOWS_STATE_DIR_MUST_INCLUDE_DRIVE: ${stateDir}`)
  }
  const abs = resolve(stateDir)
  for (const formal of getFormalI2pLocations()) {
    if (isSameOrChildPath(abs, formal) || isSameOrChildPath(formal, abs)) {
      throw new Error(`REFUSE_FORMAL_I2P_HOME_OVERLAP: test state "${abs}" overlaps formal storage "${formal}"`)
    }
  }
  const forbiddenRepoDirs = ['skills', 'packages', 'platforms', 'scripts', 'docs', 'benchmarks']
  for (const dir of forbiddenRepoDirs) {
    const absDir = resolve(REPO_ROOT, dir)
    if (isSameOrChildPath(abs, absDir)) {
      throw new Error(`REFUSE_TRACKED_SOURCE_DIR: test state "${abs}" must not live inside tracked folder "${absDir}"`)
    }
  }
  return abs
}

export function parseAgentMarkdown(filePath) {
  const raw = readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n')
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw)
  if (!match) {
    return { description: '', mode: 'subagent', body: raw.trim() }
  }
  const fm = match[1]
  const body = match[2].trim()
  const descMatch = /^description:\s*(.+)$/m.exec(fm)
  const modeMatch = /^mode:\s*(.+)$/m.exec(fm)
  return {
    description: descMatch ? descMatch[1].trim() : '',
    mode: modeMatch ? modeMatch[1].trim() : 'subagent',
    body
  }
}

function buildAgentMarkdownFile({ description, mode, model, body, allowSubagent = false, schema = 'v2', blindMcpOnly = false, readOnlyVerifier = false, allowedSubagents = null }) {
  if (schema === 'v1') {
    const perms = makePermissions(allowSubagent, 'v1', { blindMcpOnly, readOnlyVerifier, allowedSubagents })
    const permLines = ['permission:']
    for (const [k, v] of Object.entries(perms)) {
      if (v && typeof v === 'object') {
        permLines.push(`  ${k}:`)
        for (const [subK, subV] of Object.entries(v)) {
          permLines.push(`    "${subK}": ${subV}`)
        }
      } else {
        permLines.push(`  "${k}": ${v}`)
      }
    }
    return [
      '---',
      `description: ${description}`,
      `mode: ${mode}`,
      `model: ${model}`,
      ...permLines,
      '---',
      body,
      ''
    ].join('\n')
  }
  const perms = makePermissions(allowSubagent, 'v2', { blindMcpOnly, readOnlyVerifier, allowedSubagents })
  const permLines = [
    'permissions:',
    ...perms.flatMap(r => [`  - action: ${r.action}`, `    resource: "${r.resource}"`, `    effect: ${r.effect}`])
  ]
  return [
    '---',
    `description: ${description}`,
    `mode: ${mode}`,
    `model: ${model}`,
    ...permLines,
    '---',
    body,
    ''
  ].join('\n')
}

function makePermissions(allowSubagent, schema, { blindMcpOnly = false, readOnlyVerifier = false, allowedSubagents = null } = {}) {
  const blindDeny = blindMcpOnly
    ? { read: 'deny', grep: 'deny', glob: 'deny', list: 'deny', webfetch: 'deny', websearch: 'deny' }
    : {}
  const verifierDeny = readOnlyVerifier
    ? {
        'image2product_start_product': 'deny',
        'image2product_ingest_multimodal_intent': 'deny',
        'image2product_create_candidate': 'deny',
        'image2product_construct_geometry': 'deny',
        'image2product_update_parameter': 'deny',
        'image2product_assign_material': 'deny',
        'image2product_propose_revision': 'deny',
        'image2product_commit_revision': 'deny',
        'image2product_evolve_product': 'deny',
        'image2product_export_pdf_package': 'deny'
      }
    : {}
  if (schema === 'v1') {
    if (readOnlyVerifier) {
      return {
        '*': 'deny',
        'image2product_get_product_state': 'allow',
        'image2product_inspect_product_capabilities': 'allow',
        'image2product_render_view': 'allow',
        'image2product_compare_revisions': 'allow',
        edit: 'deny',
        bash: 'deny',
        ...blindDeny,
        ...verifierDeny,
        task: 'deny'
      }
    }
    const taskRule = !allowSubagent
      ? { task: 'deny' }
      : (Array.isArray(allowedSubagents) && allowedSubagents.length > 0
          ? {
              task: {
                '*': 'deny',
                ...Object.fromEntries(allowedSubagents.map(a => [a, 'allow']))
              }
            }
          : {})
    return {
      ...(blindMcpOnly ? { '*': 'deny', 'image2product_*': 'allow' } : {}),
      edit: 'deny',
      bash: 'deny',
      ...blindDeny,
      ...taskRule
    }
  }
  const rules = [
    { action: 'edit', resource: '*', effect: 'deny' },
    { action: 'shell', resource: '*', effect: 'deny' }
  ]
  if (blindMcpOnly) {
    for (const act of ['read', 'grep', 'glob', 'list', 'webfetch', 'websearch']) {
      rules.push({ action: act, resource: '*', effect: 'deny' })
    }
  }
  if (!allowSubagent) {
    rules.push({ action: 'subagent', resource: '*', effect: 'deny' })
  }
  return rules
}

export const SUPPORTED_ARMS = Object.freeze(['A', 'B', 'C', 'T6-A', 'T6-B', 'T6-C', 'V4-SINGLE'])

/**
 * Independent execution-boundary auditor for OpenCode sessions.
 * Flags unauthorized tool calls or leaked built-in subagents (e.g. explore / general)
 * as protocol_valid=false while preserving raw cost and independent product quality.
 */
export function auditExecutionBoundary({
  rawEvents = [],
  exportedSessions = [],
  allowedAgents = [],
  allowedToolPrefixes = ['image2product_'],
  allowSubagents = false
} = {}) {
  const allowedAgentSet = new Set(allowedAgents)
  const unauthorizedTools = []
  const unauthorizedSubagents = []
  const observedAgents = new Set()
  const observedTools = new Map()

  for (const ev of rawEvents) {
    if (ev?.type === 'tool_use' && ev?.part?.tool) {
      const toolName = String(ev.part.tool)
      observedTools.set(toolName, (observedTools.get(toolName) ?? 0) + 1)
      if (toolName === 'task') {
        const subType = ev.part?.state?.input?.subagent_type ?? ev.part?.input?.subagent_type ?? null
        if (!allowSubagents || (subType && allowedAgentSet.size > 0 && !allowedAgentSet.has(subType))) {
          unauthorizedSubagents.push({ tool: 'task', subagent_type: subType, session_id: ev.sessionID ?? null })
        }
        continue
      }
      const permitted = allowedToolPrefixes.some(p => toolName.startsWith(p))
      if (!permitted) {
        unauthorizedTools.push({ tool: toolName, session_id: ev.sessionID ?? null })
      }
    }
  }

  for (const sess of exportedSessions) {
    const info = sess?.info ?? sess
    const agentName = info?.agent ?? info?.agentName ?? null
    if (agentName) observedAgents.add(agentName)
    if (info?.parentID) {
      if (!allowSubagents) {
        unauthorizedSubagents.push({ session_id: info.id ?? null, parent_id: info.parentID, title: info.title ?? null, agent: agentName })
      } else if (agentName && allowedAgentSet.size > 0 && !allowedAgentSet.has(agentName)) {
        unauthorizedSubagents.push({ session_id: info.id ?? null, parent_id: info.parentID, title: info.title ?? null, agent: agentName })
      } else if (!agentName && /\b(explore|general)\b/i.test(String(info.title ?? ''))) {
        unauthorizedSubagents.push({ session_id: info.id ?? null, parent_id: info.parentID, title: info.title ?? null, agent: 'inferred_builtin' })
      }
    }
  }

  const protocol_valid = unauthorizedTools.length === 0 && unauthorizedSubagents.length === 0
  return {
    protocol_valid,
    allow_subagents: allowSubagents,
    allowed_agents: [...allowedAgentSet],
    observed_agents: [...observedAgents],
    observed_tools: Object.fromEntries(observedTools),
    unauthorized_tools: unauthorizedTools,
    unauthorized_subagents: unauthorizedSubagents,
    violation_reason: protocol_valid
      ? null
      : [
          unauthorizedTools.length ? `${unauthorizedTools.length} unauthorized tool call(s)` : null,
          unauthorizedSubagents.length ? `${unauthorizedSubagents.length} unauthorized subagent invocation(s)` : null
        ].filter(Boolean).join('; ')
  }
}

export function buildArmConfig({
  arm,
  stateDir,
  schema = 'v2',
  flashModel = 'deepseek-flash',
  proModel = 'deepseek-v4-pro',
  baseURL = 'https://api.deepseek.com/v1',
  nodePath = process.execPath,
  mcpServerPath = MCP_SERVER_PATH
}) {
  if (!SUPPORTED_ARMS.includes(arm)) throw new Error(`UNKNOWN_ARM: ${arm}`)
  const absState = assertIsolatedStateDir(stateDir)
  const runsRoot = join(absState, 'Workspace', 'Projects')
  const flashFull = `deepseek/${flashModel}`
  const proFull = `deepseek/${proModel}`

  const singleSrc = parseAgentMarkdown(join(AGENTS_SRC_DIR, 'single-agent.md'))
  const coordSrc = parseAgentMarkdown(join(AGENTS_SRC_DIR, 'coordinator.md'))
  const productSrc = parseAgentMarkdown(join(AGENTS_SRC_DIR, 'product.md'))
  const geometrySrc = parseAgentMarkdown(join(AGENTS_SRC_DIR, 'geometry.md'))
  const mfgSrc = parseAgentMarkdown(join(AGENTS_SRC_DIR, 'manufacturing.md'))
  const verifySrc = parseAgentMarkdown(join(AGENTS_SRC_DIR, 'verification.md'))

  const armCAugment = arm === 'C'
    ? [
        '',
        '## Arm C Optional Pro Escalation Rules',
        `- Default tier for ALL routine tasks is \`${flashFull}\`.`,
        `- Escalated Pro specialists (\`geometry-pro\`, \`manufacturing-pro\`, \`verification-pro\` running \`${proFull}\`) exist ONLY for:`,
        '  1. Tasks explicitly marked hard / multi-constraint DFM conflict resolution, OR',
        '  2. After >=2 failed attempts on the same geometry/DFM/verification step using Flash.',
        '- Never use Pro specialists for simple capability lookups, initial project setup, or routine state reads.'
      ].join('\n')
    : ''

  const agentSpecs = {}
  let primaryAgent = 'coordinator'
  if (arm === 'A') {
    primaryAgent = 'i2p-single'
    agentSpecs['i2p-single'] = {
      description: singleSrc.description,
      mode: 'primary',
      model: flashFull,
      system: singleSrc.body,
      allowSubagent: false
    }
  } else if (arm === 'T6-A' || arm === 'V4-SINGLE') {
    const t6Single = parseAgentMarkdown(join(AGENTS_SRC_DIR, 't6-single.md'))
    primaryAgent = arm === 'V4-SINGLE' ? 'v4-single' : 't6-single'
    agentSpecs[primaryAgent] = {
      description: t6Single.description,
      mode: 'primary',
      model: flashFull,
      system: t6Single.body,
      allowSubagent: false
    }
  } else if (arm === 'T6-B') {
    const t6Builder = parseAgentMarkdown(join(AGENTS_SRC_DIR, 't6-builder.md'))
    const t6Verifier = parseAgentMarkdown(join(AGENTS_SRC_DIR, 't6-verifier.md'))
    primaryAgent = 't6-builder'
    agentSpecs['t6-builder'] = {
      description: t6Builder.description,
      mode: 'primary',
      model: flashFull,
      system: t6Builder.body,
      allowSubagent: true
    }
    agentSpecs['t6-verifier'] = {
      description: t6Verifier.description,
      mode: 'subagent',
      model: flashFull,
      system: t6Verifier.body,
      allowSubagent: false
    }
  } else if (arm === 'T6-C') {
    const t6Coord = parseAgentMarkdown(join(AGENTS_SRC_DIR, 't6-coordinator.md'))
    primaryAgent = 't6-coordinator'
    agentSpecs['t6-coordinator'] = {
      description: t6Coord.description,
      mode: 'primary',
      model: flashFull,
      system: t6Coord.body,
      allowSubagent: true
    }
    agentSpecs['product'] = {
      description: productSrc.description,
      mode: 'subagent',
      model: flashFull,
      system: productSrc.body,
      allowSubagent: false
    }
    agentSpecs['geometry'] = {
      description: geometrySrc.description,
      mode: 'subagent',
      model: flashFull,
      system: geometrySrc.body,
      allowSubagent: false
    }
    agentSpecs['manufacturing'] = {
      description: mfgSrc.description,
      mode: 'subagent',
      model: flashFull,
      system: mfgSrc.body,
      allowSubagent: false
    }
    agentSpecs['verification'] = {
      description: verifySrc.description,
      mode: 'subagent',
      model: flashFull,
      system: verifySrc.body,
      allowSubagent: false
    }
  } else {
    primaryAgent = 'coordinator'
    agentSpecs['coordinator'] = {
      description: coordSrc.description,
      mode: 'primary',
      model: flashFull,
      system: coordSrc.body + armCAugment,
      allowSubagent: true
    }
    agentSpecs['product'] = {
      description: productSrc.description,
      mode: 'subagent',
      model: flashFull,
      system: productSrc.body,
      allowSubagent: false
    }
    agentSpecs['geometry'] = {
      description: geometrySrc.description,
      mode: 'subagent',
      model: flashFull,
      system: geometrySrc.body,
      allowSubagent: false
    }
    agentSpecs['manufacturing'] = {
      description: mfgSrc.description,
      mode: 'subagent',
      model: flashFull,
      system: mfgSrc.body,
      allowSubagent: false
    }
    agentSpecs['verification'] = {
      description: verifySrc.description,
      mode: 'subagent',
      model: flashFull,
      system: verifySrc.body,
      allowSubagent: false
    }
    if (arm === 'C') {
      agentSpecs['geometry-pro'] = {
        description: `${geometrySrc.description} (Pro escalation tier for hard geometry failures)`,
        mode: 'subagent',
        model: proFull,
        system: geometrySrc.body,
        allowSubagent: false
      }
      agentSpecs['manufacturing-pro'] = {
        description: `${mfgSrc.description} (Pro escalation tier for hard multi-constraint DFM analysis)`,
        mode: 'subagent',
        model: proFull,
        system: mfgSrc.body,
        allowSubagent: false
      }
      agentSpecs['verification-pro'] = {
        description: `${verifySrc.description} (Pro escalation tier for disputed verification & complex revisions)`,
        mode: 'subagent',
        model: proFull,
        system: verifySrc.body,
        allowSubagent: false
      }
    }
  }

  const deepseekProvider = {
    npm: '@ai-sdk/openai-compatible',
    name: 'DeepSeek',
    options: {
      baseURL,
      apiKey: '{env:DEEPSEEK_API_KEY}'
    },
    models: {
      [flashModel]: {
        name: `DeepSeek Flash (${flashModel})`,
        attachment: true,
        modalities: { input: ['text', 'image'], output: ['text'] }
      },
      ...(arm === 'C' ? { [proModel]: { name: `DeepSeek Pro (${proModel})` } } : {})
    }
  }

  const mcpEntry = {
    type: 'local',
    command: [nodePath, resolve(mcpServerPath)],
    enabled: true,
    timeout: 60000,
    environment: {
      I2P_HOME: absState,
      I2P_RUNS_ROOT: runsRoot,
      I2P_OFFLINE: '1',
      I2P_LOCAL_WEB: '0'
    }
  }

  const isT6Arm = String(arm).startsWith('T6-') || String(arm).startsWith('V4-')
  const allowedSubagents = Object.entries(agentSpecs)
    .filter(([, spec]) => spec.mode === 'subagent')
    .map(([name]) => name)
  let config
  if (schema === 'v1') {
    const v1Agents = {}
    if (isT6Arm) {
      // Explicitly disable OpenCode built-in explore/general subagents on blind benchmark arms
      // so they cannot be accidentally invoked via task delegation.
      v1Agents.explore = { disable: true }
      v1Agents.general = { disable: true }
    }
    for (const [name, spec] of Object.entries(agentSpecs)) {
      v1Agents[name] = {
        description: spec.description,
        mode: spec.mode,
        model: spec.model,
        prompt: spec.system,
        permission: makePermissions(spec.allowSubagent, 'v1', {
          blindMcpOnly: isT6Arm,
          readOnlyVerifier: name === 't6-verifier',
          allowedSubagents: spec.allowSubagent ? allowedSubagents : null
        })
      }
    }
    config = {
      $schema: 'https://opencode.ai/config.json',
      model: flashFull,
      small_model: flashFull,
      provider: { deepseek: deepseekProvider },
      mcp: { image2product: mcpEntry },
      agent: v1Agents
    }
  } else {
    const v2Agents = {}
    for (const [name, spec] of Object.entries(agentSpecs)) {
      v2Agents[name] = {
        description: spec.description,
        mode: spec.mode,
        model: spec.model,
        system: spec.system,
        permissions: makePermissions(spec.allowSubagent, 'v2', {
          blindMcpOnly: isT6Arm,
          readOnlyVerifier: name === 't6-verifier',
          allowedSubagents: spec.allowSubagent ? allowedSubagents : null
        })
      }
    }
    config = {
      $schema: 'https://opencode.ai/config.json',
      model: flashFull,
      small_model: flashFull,
      providers: { deepseek: deepseekProvider },
      mcp: {
        servers: {
          image2product: mcpEntry
        }
      },
      agents: v2Agents
    }
  }

  const agentFiles = {}
  for (const [name, spec] of Object.entries(agentSpecs)) {
    agentFiles[`${name}.md`] = buildAgentMarkdownFile({
      description: spec.description,
      mode: spec.mode,
      model: spec.model,
      body: spec.system,
      allowSubagent: spec.allowSubagent,
      schema,
      blindMcpOnly: isT6Arm,
      readOnlyVerifier: name === 't6-verifier',
      allowedSubagents: spec.allowSubagent ? allowedSubagents : null
    })
  }

  return {
    arm,
    schema,
    primary_agent: primaryAgent,
    default_model: flashFull,
    escalation_model: arm === 'C' ? proFull : null,
    i2p_home: absState,
    i2p_runs_root: runsRoot,
    config,
    agent_files: agentFiles
  }
}

export function writeArmEnvironment({
  outputDir,
  arm,
  stateDir,
  schema = 'v2',
  flashModel = 'deepseek-flash',
  proModel = 'deepseek-v4-pro',
  baseURL = 'https://api.deepseek.com/v1',
  nodePath = process.execPath
}) {
  const built = buildArmConfig({ arm, stateDir, schema, flashModel, proModel, baseURL, nodePath })
  const armDir = resolve(outputDir, `arm-${arm}`)
  const configDir = join(armDir, '.opencode')
  const agentsDir = join(configDir, 'agents')
  mkdirSync(agentsDir, { recursive: true })
  mkdirSync(built.i2p_runs_root, { recursive: true })

  const configPath = join(armDir, 'opencode.json')
  writeFileSync(configPath, JSON.stringify(built.config, null, 2) + '\n', 'utf8')
  for (const [fileName, content] of Object.entries(built.agent_files)) {
    writeFileSync(join(agentsDir, fileName), content, 'utf8')
  }

  const manifest = {
    arm,
    schema,
    primary_agent: built.primary_agent,
    default_model: built.default_model,
    escalation_model: built.escalation_model,
    opencode_config: configPath,
    opencode_config_dir: configDir,
    i2p_home: built.i2p_home,
    i2p_runs_root: built.i2p_runs_root,
    agent_names: Object.keys(built.agent_files).map(f => f.replace(/\.md$/, '')),
    generated_at: new Date().toISOString()
  }
  writeFileSync(join(armDir, 'arm-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  return manifest
}
