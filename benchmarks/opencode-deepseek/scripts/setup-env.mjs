#!/usr/bin/env node
// Initializes isolated benchmark test database (I2P_HOME) and generates OpenCode configs
// for Arms A (Flash Single), B (Flash Multi), and C (Flash Multi + Pro Escalation).
// Never touches formal Image2Product data and never auto-installs third-party binaries.
import { parseArgs } from 'node:util'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  REPO_ROOT,
  assertIsolatedStateDir,
  getFormalI2pLocations,
  writeArmEnvironment
} from './lib/config-builder.mjs'
import { ExternalMcpClient } from './lib/mcp-client.mjs'

function extractCommandOutput(res) {
  const out = String(res?.stdout || '').trim()
  if (out) return out
  return String(res?.stderr || '').trim()
}

function quoteWindowsCmdToken(token) {
  // Collapse CR/LF newlines because Windows cmd.exe /c terminates command lines on literal newlines
  const value = String(token).replace(/\r?\n+/g, ' ')
  if (!value) return '""'
  if (/[\s"&|<>^()!%]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

export function buildWindowsCmdCommand(binaryPath, args = []) {
  const quotedBinary = `"${String(binaryPath).replace(/"/g, '""')}"`
  const quotedArgs = args.map(quoteWindowsCmdToken)
  return `"${[quotedBinary, ...quotedArgs].join(' ')}"`
}

export function selectWindowsOpenCodeCandidates(whereStdout = '') {
  const seen = new Set()
  const ranked = []
  for (const rawLine of String(whereStdout || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const key = line.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)

    // Never directly execute PowerShell scripts on Windows
    if (/\.ps1$/i.test(line)) continue

    let priority = null
    if (/\.cmd$/i.test(line)) priority = 0
    else if (/\.exe$/i.test(line)) priority = 1
    else if (/\.bat$/i.test(line)) priority = 2
    else if (/\.com$/i.test(line)) priority = 3
    else continue // Skip extensionless POSIX shims (e.g. npm's `opencode` sh script)

    ranked.push({ path: line, priority, index: ranked.length })
  }
  ranked.sort((a, b) => (a.priority - b.priority) || (a.index - b.index))
  return ranked.map(item => item.path)
}

export function detectOpenCodeBinary({
  platform = process.platform,
  spawnSyncImpl = spawnSync,
  timeoutMs = 10000
} = {}) {
  if (platform === 'win32') {
    const where = spawnSyncImpl('where.exe', ['opencode'], { encoding: 'utf8', timeout: timeoutMs })
    if (!where?.error && where?.status === 0 && String(where.stdout || '').trim()) {
      const candidates = selectWindowsOpenCodeCandidates(where.stdout)
      for (const candidate of candidates) {
        const isBatch = /\.(cmd|bat)$/i.test(candidate)
        const ver = isBatch
          ? spawnSyncImpl('cmd.exe', ['/d', '/s', '/c', buildWindowsCmdCommand(candidate, ['--version'])], {
              encoding: 'utf8',
              timeout: timeoutMs,
              windowsVerbatimArguments: true
            })
          : spawnSyncImpl(candidate, ['--version'], {
              encoding: 'utf8',
              timeout: timeoutMs
            })
        if (!ver?.error && ver?.status === 0) {
          return {
            installed: true,
            command: candidate,
            version: extractCommandOutput(ver)
          }
        }
      }
    }
    return { installed: false, command: null, version: null }
  }
  const res = spawnSyncImpl('opencode', ['--version'], { encoding: 'utf8', timeout: timeoutMs })
  if (!res?.error && res?.status === 0) {
    return { installed: true, command: 'opencode', version: extractCommandOutput(res) }
  }
  return { installed: false, command: null, version: null }
}

export function loadDeepSeekApiKey({ apiKeyFile = process.env.DEEPSEEK_API_KEY_FILE || null } = {}) {
  const fromEnv = process.env.DEEPSEEK_API_KEY?.trim()
  if (fromEnv && fromEnv !== 'your_deepseek_api_key_here') {
    return { present: true, source: 'env:DEEPSEEK_API_KEY', key: fromEnv }
  }
  if (apiKeyFile) {
    const abs = resolve(apiKeyFile)
    if (existsSync(abs)) {
      const fromFile = readFileSync(abs, 'utf8').trim()
      if (fromFile) return { present: true, source: `file:${abs}`, key: fromFile }
    }
  }
  return { present: false, source: null, key: null }
}

async function probeDeepSeekModels({ baseURL, apiKey, flashModel, proModel }) {
  try {
    const url = `${baseURL.replace(/\/+$/, '')}/models`
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000)
    })
    if (!res.ok) return { ok: false, http_status: res.status, models: [] }
    const body = await res.json()
    const ids = (body?.data || []).map(m => m.id)
    return {
      ok: true,
      http_status: res.status,
      models: ids,
      flash_available: ids.includes(flashModel),
      pro_available: ids.includes(proModel)
    }
  } catch (err) {
    return { ok: false, error: err.message, models: [] }
  }
}

export function parseOpenCodeMajorVersion(versionText) {
  const m = /(?:^|[^\d.])v?(\d+)\.\d+(?:\.\d+)?/i.exec(String(versionText || '').trim())
  return m ? Number(m[1]) : null
}

export function resolveOpenCodeSchema({ requestedSchema = 'auto', opencodeVersion = null } = {}) {
  const normalized = String(requestedSchema ?? 'auto').trim().toLowerCase()
  if (!normalized || normalized === 'auto') {
    const major = parseOpenCodeMajorVersion(opencodeVersion)
    if (major === 1) return 'v1'
    if (major !== null && major >= 2) return 'v2'
    return 'v2'
  }
  if (normalized === 'v1' || normalized === 'v2') {
    return normalized
  }
  throw new Error(`UNSUPPORTED_OPENCODE_SCHEMA: ${requestedSchema}`)
}

export function checkOpenCodeSchemaCompatibility({ schema, opencodeVersion = null } = {}) {
  const major = parseOpenCodeMajorVersion(opencodeVersion)
  if (major === null) {
    return { ok: true, major: null, expected_schema: null, reason: null }
  }
  const expected = major === 1 ? 'v1' : 'v2'
  if (schema !== expected) {
    return {
      ok: false,
      major,
      expected_schema: expected,
      reason: `OPENCODE_SCHEMA_MISMATCH: OpenCode ${opencodeVersion} (major v${major}) requires schema "${expected}", got "${schema}"`
    }
  }
  return { ok: true, major, expected_schema: expected, reason: null }
}

export function assertOpenCodeSchemaCompatibility({ schema, opencodeVersion = null } = {}) {
  const check = checkOpenCodeSchemaCompatibility({ schema, opencodeVersion })
  if (!check.ok) {
    throw new Error(check.reason)
  }
  return check
}

export async function setupBenchmarkEnvironment({
  outputDir = resolve(REPO_ROOT, 'test-results', 'opencode-deepseek', 'env'),
  stateDir = null,
  schema = 'auto',
  flashModel = process.env.DEEPSEEK_FLASH_MODEL || 'deepseek-flash',
  proModel = process.env.DEEPSEEK_PRO_MODEL || 'deepseek-v4-pro',
  baseURL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1',
  apiKeyFile = process.env.DEEPSEEK_API_KEY_FILE || null,
  arms: armList = ['A', 'B', 'C', 'T6-A', 'T6-B', 'T6-C'],
  resetState = false,
  probeMcp = true,
  probeDeepSeek = false,
  opencodeInfo = null
} = {}) {
  const absOut = resolve(outputDir)
  const absState = assertIsolatedStateDir(stateDir ? resolve(stateDir) : join(absOut, 'isolated-i2p-home'))

  if (resetState && existsSync(absState)) {
    rmSync(absState, { recursive: true, force: true })
  }
  mkdirSync(absOut, { recursive: true })
  mkdirSync(join(absState, 'Workspace', 'Projects'), { recursive: true })

  const opencode = opencodeInfo ?? detectOpenCodeBinary()
  const resolvedSchema = resolveOpenCodeSchema({ requestedSchema: schema, opencodeVersion: opencode.version })
  const schemaCompat = checkOpenCodeSchemaCompatibility({ schema: resolvedSchema, opencodeVersion: opencode.version })

  // Each arm gets its own isolated test DB subfolder under absState so runs never contaminate each other
  const arms = {}
  for (const arm of armList) {
    const armState = join(absState, `db-arm-${arm}`)
    arms[arm] = writeArmEnvironment({
      outputDir: absOut,
      arm,
      stateDir: armState,
      schema: resolvedSchema,
      flashModel,
      proModel,
      baseURL
    })
  }

  let mcpProbe = null
  if (probeMcp) {
    const client = new ExternalMcpClient({ role: 'setup-probe', i2pHome: join(absState, 'db-probe') })
    try {
      const init = await client.connect()
      const tools = await client.listTools()
      const caps = await client.callTool('inspect_product_capabilities', {})
      mcpProbe = {
        ok: true,
        server_info: init.serverInfo,
        protocol_version: init.protocolVersion,
        discovered_tools: tools.length,
        local_methods_count: caps.result.local_methods_count,
        product_families: caps.result.supported_product_families.length,
        manufacturing_processes: caps.result.manufacturing_process_profiles.length
      }
    } finally {
      await client.close()
    }
  }

  const keyInfo = loadDeepSeekApiKey({ apiKeyFile })
  const deepseekKeyPresent = keyInfo.present
  const deepseekProbe = probeDeepSeek && keyInfo.present
    ? await probeDeepSeekModels({ baseURL, apiKey: keyInfo.key, flashModel, proModel })
    : null

  return {
    ok: true,
    output_dir: absOut,
    isolated_state_root: absState,
    formal_i2p_locations_untouched: getFormalI2pLocations(),
    schema: resolvedSchema,
    requested_schema: schema,
    schema_compatibility: schemaCompat,
    models: {
      flash: `deepseek/${flashModel}`,
      pro: `deepseek/${proModel}`,
      base_url: baseURL
    },
    prerequisites: {
      node_version: process.versions.node,
      node_ok: Number(process.versions.node.split('.')[0]) >= 24,
      opencode,
      schema_compatible: schemaCompat.ok,
      deepseek_api_key_present: deepseekKeyPresent,
      deepseek_api_key_source: keyInfo.source,
      deepseek_models_probe: deepseekProbe,
      ready_for_offline_acceptance: Boolean(mcpProbe?.ok),
      ready_for_live_opencode_benchmark: Boolean(mcpProbe?.ok && opencode.installed && deepseekKeyPresent && schemaCompat.ok)
    },
    mcp_probe: mcpProbe,
    arms
  }
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      'output-dir': { type: 'string' },
      'state-dir': { type: 'string' },
      schema: { type: 'string', default: 'auto' },
      'flash-model': { type: 'string' },
      'pro-model': { type: 'string' },
      'base-url': { type: 'string' },
      'api-key-file': { type: 'string' },
      'reset-state': { type: 'boolean', default: false },
      'skip-probe': { type: 'boolean', default: false },
      'probe-deepseek': { type: 'boolean', default: false }
    }
  })

  try {
    const res = await setupBenchmarkEnvironment({
      outputDir: values['output-dir'],
      stateDir: values['state-dir'],
      schema: values.schema,
      flashModel: values['flash-model'],
      proModel: values['pro-model'],
      baseURL: values['base-url'],
      apiKeyFile: values['api-key-file'],
      resetState: values['reset-state'],
      probeMcp: !values['skip-probe'],
      probeDeepSeek: values['probe-deepseek']
    })
    console.log(JSON.stringify(res, null, 2))
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message }))
    process.exit(1)
  }
}
