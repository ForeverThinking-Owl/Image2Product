// Agent-Agnostic Installation, Upgrade, Diagnostics, and Uninstall for Image2Product.
// Supports heterogeneous agent protocols without assuming all hosts share one transport.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = resolve(THIS_DIR, '../..')
const VERSION_FILE = join(REPO_ROOT, 'VERSION')
const LOCK_FILE = join(REPO_ROOT, 'skills/image2product/scripts/desktop.lock.json')
const SKILL_FILE = join(REPO_ROOT, 'skills/image2product/SKILL.md')
const MCP_SERVER_SCRIPT = join(THIS_DIR, 'mcp-server.mjs')
const CLI_SCRIPT = join(THIS_DIR, 'cli.mjs')
const MANAGED_TAG = 'image2product-ai-native'

export const HOST_ADAPTERS = Object.freeze({
  gemini: {
    id: 'gemini',
    display_name: 'Gemini / Antigravity',
    protocol: 'mcp-stdio+skill',
    config_format: 'json_mcp_servers',
    default_config_rel: '.gemini/antigravity/mcp_config.json',
    skill_path: SKILL_FILE,
    notes: 'Connects via stdio MCP (mcpServers.image2product) and reads skills/image2product/SKILL.md.'
  },
  codex: {
    id: 'codex',
    display_name: 'Codex',
    protocol: 'mcp-stdio+plugin',
    config_format: 'toml_mcp_servers',
    default_config_rel: '.codex/config.toml',
    skill_path: SKILL_FILE,
    notes: 'Connects via Codex stdio MCP in config.toml and .codex-plugin/plugin.json.'
  },
  claude: {
    id: 'claude',
    display_name: 'Claude Code',
    protocol: 'mcp-stdio+plugin',
    config_format: 'json_mcp_servers',
    default_config_rel: '.claude.json',
    skill_path: SKILL_FILE,
    notes: 'Connects via stdio MCP (mcpServers.image2product) and .claude-plugin/plugin.json; subject to LICENSE terms.'
  },
  dsh: {
    id: 'dsh',
    display_name: 'DeepSeek Harness (DSH)',
    protocol: 'native-cordis-plugin',
    config_format: 'dsh_plugin_manifest',
    default_config_rel: '.dsh/image2product-registration.json',
    skill_path: join(REPO_ROOT, 'platforms/dsh/skill/image2product.md'),
    notes: 'Native Cordis plugin via dist/dsh-image2product/ and synced DSH skill; does not rely on stdio MCP.'
  },
  workbuddy: {
    id: 'workbuddy',
    display_name: 'WorkBuddy',
    protocol: 'mcp-stdio+skill',
    config_format: 'json_mcp_servers',
    default_config_rel: '.workbuddy/mcp.json',
    skill_path: SKILL_FILE,
    notes: 'Connects via ~/.workbuddy/mcp.json stdio server entry + shared Skill.'
  },
  pi: {
    id: 'pi',
    display_name: 'Pi Coding Agent',
    protocol: 'native-esm-extension',
    config_format: 'pi_package_registry',
    default_config_rel: '.pi/agent/image2product.json',
    skill_path: SKILL_FILE,
    notes: 'Native ESM extension platforms/pi/index.mjs + skills directory.'
  },
  qwen: {
    id: 'qwen',
    display_name: 'Qwen Code / QwenWork',
    protocol: 'mcp-stdio+extension',
    config_format: 'json_mcp_servers',
    default_config_rel: '.qwen/settings.json',
    skill_path: SKILL_FILE,
    notes: 'Connects via ~/.qwen/settings.json stdio MCP and qwen-extension.json.'
  },
  doubao: {
    id: 'doubao',
    display_name: 'Doubao Desktop',
    protocol: 'cli-json',
    config_format: 'doubao_cli_connector',
    default_config_rel: '.doubao/image2product-cli.json',
    skill_path: SKILL_FILE,
    notes: 'CLI JSON connector via platforms/doubao/com.doubao/cli.json.'
  },
  mcp: {
    id: 'mcp',
    display_name: 'Generic MCP Host',
    protocol: 'mcp-stdio',
    config_format: 'json_mcp_servers',
    default_config_rel: '.config/image2product/mcp.json',
    skill_path: SKILL_FILE,
    notes: 'Standard JSON-RPC 2.0 stdio MCP configuration usable by any MCP-compatible AI agent.'
  }
})

export function getPackageVersion() {
  return readFileSync(VERSION_FILE, 'utf8').trim()
}

export function checkVersionCompatibility() {
  const version = getPackageVersion()
  const nodeVersion = process.versions.node
  const major = Number(nodeVersion.split('.')[0])
  const nodeOk = Number.isInteger(major) && major >= 24
  const lockExists = existsSync(LOCK_FILE)
  const lock = lockExists ? JSON.parse(readFileSync(LOCK_FILE, 'utf8')) : null
  const mcpExists = existsSync(MCP_SERVER_SCRIPT)
  const skillExists = existsSync(SKILL_FILE)
  const distViewerExists = existsSync(join(REPO_ROOT, 'dist/image2product-plugin/skills/image2product/scripts/viewer.json'))
  const compatible = nodeOk && lockExists && mcpExists && skillExists
  return {
    compatible,
    product_version: version,
    node_version: nodeVersion,
    node_requirement: '>=24',
    node_ok: nodeOk,
    lock_format: lock?.calculations?.format ?? null,
    mcp_server_present: mcpExists,
    skill_present: skillExists,
    dist_viewer_present: distViewerExists
  }
}

function resolveProfileRoot(profileDir) {
  return resolve(profileDir || process.env.I2P_AGENT_HOME || homedir())
}

function resolveHostConfigPath(hostId, profileDir) {
  const adapter = HOST_ADAPTERS[hostId]
  if (!adapter) throw new Error(`UNSUPPORTED_HOST ${hostId}`)
  return join(resolveProfileRoot(profileDir), adapter.default_config_rel)
}

async function atomicWrite(file, content) {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, content, 'utf8')
  try {
    await rename(tmp, file)
  } catch (e) {
    await unlink(tmp).catch(() => {})
    throw e
  }
}

function buildMcpEntry({ offline = true } = {}) {
  return {
    command: process.execPath,
    args: [MCP_SERVER_SCRIPT],
    env: {
      I2P_OFFLINE: offline ? '1' : '0',
      I2P_LOCAL_WEB: '0'
    },
    _managed_by: MANAGED_TAG,
    _version: getPackageVersion(),
    _repo_root: REPO_ROOT
  }
}

function buildTomlBlock({ offline = true } = {}) {
  const esc = s => String(s).replaceAll('\\', '\\\\').replaceAll('"', '\\"')
  return [
    '# BEGIN image2product-ai-native managed',
    '[mcp_servers.image2product]',
    `command = "${esc(process.execPath)}"`,
    `args = ["${esc(MCP_SERVER_SCRIPT)}"]`,
    '',
    '[mcp_servers.image2product.env]',
    `I2P_OFFLINE = "${offline ? '1' : '0'}"`,
    'I2P_LOCAL_WEB = "0"',
    `I2P_MANAGED_VERSION = "${esc(getPackageVersion())}"`,
    '# END image2product-ai-native managed'
  ].join('\n')
}

function buildNativeAdapterPayload(hostId, { offline = true } = {}) {
  const version = getPackageVersion()
  const base = {
    _managed_by: MANAGED_TAG,
    _version: version,
    host: hostId,
    protocol: HOST_ADAPTERS[hostId].protocol,
    repo_root: REPO_ROOT,
    skill_path: HOST_ADAPTERS[hostId].skill_path,
    cli_command: [process.execPath, CLI_SCRIPT],
    security: {
      default_offline: offline,
      loopback_only_workspace: true,
      project_upload: false,
      paid_services: false
    }
  }
  if (hostId === 'dsh') {
    const dshDist = join(REPO_ROOT, 'dist/dsh-image2product')
    return {
      ...base,
      package_path: existsSync(dshDist) ? dshDist : join(REPO_ROOT, 'platforms/dsh'),
      install_command: existsSync(dshDist) ? `dsh plugin --profile desktop add "${dshDist}"` : 'npm run build && dsh plugin --profile desktop add ./dist/dsh-image2product'
    }
  }
  if (hostId === 'pi') {
    return {
      ...base,
      extension: join(REPO_ROOT, 'platforms/pi/index.mjs'),
      skills_dir: join(REPO_ROOT, 'skills')
    }
  }
  if (hostId === 'doubao') {
    return {
      ...base,
      connector_manifest: join(REPO_ROOT, 'platforms/doubao/com.doubao/cli.json'),
      plugin_manifest: join(REPO_ROOT, 'platforms/doubao/plugin.json')
    }
  }
  return base
}

export function listSupportedHosts() {
  return Object.values(HOST_ADAPTERS).map(a => ({
    id: a.id,
    display_name: a.display_name,
    protocol: a.protocol,
    config_format: a.config_format,
    notes: a.notes
  }))
}

export function detectHosts({ profileDir } = {}) {
  const root = resolveProfileRoot(profileDir)
  return Object.values(HOST_ADAPTERS).map(a => {
    const configPath = join(root, a.default_config_rel)
    const dirExists = existsSync(dirname(configPath))
    const configExists = existsSync(configPath)
    let installed = false
    if (configExists) {
      const raw = readFileSync(configPath, 'utf8')
      installed = raw.includes(MANAGED_TAG)
    }
    return {
      id: a.id,
      display_name: a.display_name,
      protocol: a.protocol,
      profile_dir_detected: dirExists,
      config_path: configPath,
      installed
    }
  })
}

export async function installHost(hostId, { profileDir, offline = true, allowUpgrade = false } = {}) {
  const compat = checkVersionCompatibility()
  if (!compat.compatible) {
    throw new Error(`INCOMPATIBLE_ENVIRONMENT node=${compat.node_version}`)
  }
  const adapter = HOST_ADAPTERS[hostId]
  if (!adapter) throw new Error(`UNSUPPORTED_HOST ${hostId}`)
  const configPath = resolveHostConfigPath(hostId, profileDir)

  if (adapter.config_format === 'json_mcp_servers') {
    let doc = {}
    if (existsSync(configPath)) {
      doc = JSON.parse(await readFile(configPath, 'utf8'))
    }
    const servers = doc.mcpServers && typeof doc.mcpServers === 'object' ? { ...doc.mcpServers } : {}
    const existing = servers.image2product
    if (existing && existing._managed_by !== MANAGED_TAG) {
      throw new Error('CUSTOM_CONFIG_CONFLICT_REFUSE_OVERWRITE')
    }
    if (existing && !allowUpgrade && existing._version === compat.product_version) {
      return {
        ok: true,
        action: 'noop_already_installed',
        host: hostId,
        protocol: adapter.protocol,
        config_path: configPath,
        version: compat.product_version
      }
    }
    servers.image2product = buildMcpEntry({ offline })
    const nextDoc = { ...doc, mcpServers: servers }
    await atomicWrite(configPath, JSON.stringify(nextDoc, null, 2) + '\n')
  } else if (adapter.config_format === 'toml_mcp_servers') {
    let raw = existsSync(configPath) ? await readFile(configPath, 'utf8') : ''
    const blockRe = /# BEGIN image2product-ai-native managed[\s\S]*?# END image2product-ai-native managed/m
    const hasCustom = /\[mcp_servers\.image2product\]/.test(raw) && !blockRe.test(raw)
    if (hasCustom) throw new Error('CUSTOM_CONFIG_CONFLICT_REFUSE_OVERWRITE')
    const block = buildTomlBlock({ offline })
    if (blockRe.test(raw)) {
      if (!allowUpgrade && raw.includes(`I2P_MANAGED_VERSION = "${compat.product_version}"`)) {
        return {
          ok: true,
          action: 'noop_already_installed',
          host: hostId,
          protocol: adapter.protocol,
          config_path: configPath,
          version: compat.product_version
        }
      }
      raw = raw.replace(blockRe, block)
    } else {
      raw = (raw.trimEnd() ? raw.trimEnd() + '\n\n' : '') + block + '\n'
    }
    await atomicWrite(configPath, raw)
  } else {
    if (existsSync(configPath)) {
      const existing = JSON.parse(await readFile(configPath, 'utf8'))
      if (existing._managed_by !== MANAGED_TAG) {
        throw new Error('CUSTOM_CONFIG_CONFLICT_REFUSE_OVERWRITE')
      }
    }
    const payload = buildNativeAdapterPayload(hostId, { offline })
    await atomicWrite(configPath, JSON.stringify(payload, null, 2) + '\n')
  }

  return {
    ok: true,
    action: allowUpgrade ? 'upgraded' : 'installed',
    host: hostId,
    protocol: adapter.protocol,
    config_path: configPath,
    version: compat.product_version,
    config_sha256: createHash('sha256').update(await readFile(configPath)).digest('hex')
  }
}

export async function upgradeHost(hostId, options = {}) {
  return installHost(hostId, { ...options, allowUpgrade: true })
}

export async function uninstallHost(hostId, { profileDir } = {}) {
  const adapter = HOST_ADAPTERS[hostId]
  if (!adapter) throw new Error(`UNSUPPORTED_HOST ${hostId}`)
  const configPath = resolveHostConfigPath(hostId, profileDir)
  if (!existsSync(configPath)) {
    return { ok: true, action: 'not_installed', host: hostId, config_path: configPath, user_projects_preserved: true }
  }

  if (adapter.config_format === 'json_mcp_servers') {
    const doc = JSON.parse(await readFile(configPath, 'utf8'))
    const existing = doc.mcpServers?.image2product
    if (!existing) {
      return { ok: true, action: 'not_installed', host: hostId, config_path: configPath, user_projects_preserved: true }
    }
    if (existing._managed_by !== MANAGED_TAG) {
      throw new Error('CUSTOM_CONFIG_CONFLICT_REFUSE_REMOVE')
    }
    delete doc.mcpServers.image2product
    await atomicWrite(configPath, JSON.stringify(doc, null, 2) + '\n')
  } else if (adapter.config_format === 'toml_mcp_servers') {
    const raw = await readFile(configPath, 'utf8')
    const blockRe = /\n?# BEGIN image2product-ai-native managed[\s\S]*?# END image2product-ai-native managed\n?/m
    if (!blockRe.test(raw)) {
      if (/\[mcp_servers\.image2product\]/.test(raw)) throw new Error('CUSTOM_CONFIG_CONFLICT_REFUSE_REMOVE')
      return { ok: true, action: 'not_installed', host: hostId, config_path: configPath, user_projects_preserved: true }
    }
    await atomicWrite(configPath, raw.replace(blockRe, '\n').trimStart())
  } else {
    const existing = JSON.parse(await readFile(configPath, 'utf8'))
    if (existing._managed_by !== MANAGED_TAG) {
      throw new Error('CUSTOM_CONFIG_CONFLICT_REFUSE_REMOVE')
    }
    await unlink(configPath)
  }

  return {
    ok: true,
    action: 'uninstalled',
    host: hostId,
    config_path: configPath,
    user_projects_preserved: true
  }
}

export function probeMcpServer() {
  const req = [
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'i2p-diagnose', version: '1.0' } } }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
  ].join('\n') + '\n'

  const proc = spawnSync(process.execPath, [MCP_SERVER_SCRIPT], {
    input: req,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env, I2P_OFFLINE: '1', I2P_LOCAL_WEB: '0' }
  })
  if (proc.status !== 0) {
    return { ok: false, error: proc.stderr || `exit=${proc.status}` }
  }
  const lines = proc.stdout.trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l))
  const initRes = lines.find(m => m.id === 1)?.result
  const listRes = lines.find(m => m.id === 2)?.result
  return {
    ok: Boolean(initRes && Array.isArray(listRes?.tools)),
    protocol_version: initRes?.protocolVersion ?? null,
    server_name: initRes?.serverInfo?.name ?? null,
    server_version: initRes?.serverInfo?.version ?? null,
    tool_count: listRes?.tools?.length ?? 0
  }
}

export async function diagnoseHost(hostId = null, { profileDir } = {}) {
  const compat = checkVersionCompatibility()
  const mcpProbe = probeMcpServer()
  let hostCheck = null
  if (hostId) {
    const adapter = HOST_ADAPTERS[hostId]
    if (!adapter) throw new Error(`UNSUPPORTED_HOST ${hostId}`)
    const configPath = resolveHostConfigPath(hostId, profileDir)
    const exists = existsSync(configPath)
    let managed = false
    if (exists) {
      const raw = await readFile(configPath, 'utf8')
      managed = raw.includes(MANAGED_TAG)
    }
    hostCheck = {
      host: hostId,
      protocol: adapter.protocol,
      config_path: configPath,
      config_exists: exists,
      managed_entry_present: managed
    }
  }
  return {
    ok: compat.compatible && mcpProbe.ok && (!hostCheck || hostCheck.managed_entry_present),
    compatibility: compat,
    mcp_probe: mcpProbe,
    host_check: hostCheck,
    security_defaults: {
      offline_capable: true,
      loopback_only_workspace: true,
      explicit_approval_required_for_commit: true,
      production_release: 'NONE'
    }
  }
}
