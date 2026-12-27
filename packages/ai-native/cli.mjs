#!/usr/bin/env node
// Agent-Agnostic CLI for Image2Product Phase 2: install, upgrade, diagnose, uninstall, hosts, mcp, workspace, version.
import { realpathSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import {
  checkVersionCompatibility,
  detectHosts,
  diagnoseHost,
  installHost,
  listSupportedHosts,
  uninstallHost,
  upgradeHost
} from './installer.mjs'
import { serveAiNativeMcp } from './mcp-server.mjs'
import { createRuntime } from '../../skills/image2product/scripts/runtime.mjs'
import { createProductAgentRuntime } from './runtime.mjs'
import { startLivingWorkspaceServer } from './living-workspace.mjs'

export function formatCliHelp() {
  return [
    'Image2Product AI-Native CLI',
    '',
    'Usage:',
    '  node packages/ai-native/cli.mjs <command> [options]',
    '',
    'Commands:',
    '  version                       Show version and compatibility info',
    '  hosts                         List supported agent hosts and detected profiles',
    '  install --host <name>         Install MCP/skill configuration for a host',
    '  upgrade --host <name>         Upgrade an existing host installation',
    '  uninstall --host <name>       Remove host configuration (preserves projects)',
    '  diagnose [--host <name>]      Run offline installation and MCP diagnostics',
    '  mcp                           Start the 17-tool JSON-RPC 2.0 stdio MCP server',
    '  workspace [--project <id>]    Start the local Living Product Workspace 2.0 server',
    '  help, --help, -h              Show this usage summary',
    '',
    'Options:',
    '  --host <name>                 Host adapter (opencode, gemini, codex, claude, dsh, pi, doubao, mcp)',
    '  --profile-dir <path>          Override host profile directory',
    '  --offline                     Keep offline mode enabled (default: true)',
    '  --project <id>                Project ID to open in workspace'
  ].join('\n')
}

export async function runCli(argv = process.argv.slice(2)) {
  const cmd = argv[0] || 'version'
  if (cmd === '--help' || cmd === '-h' || cmd === 'help' || argv.includes('--help') || argv.includes('-h')) {
    console.log(formatCliHelp())
    return
  }
  const { values } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    strict: false,
    options: {
      host: { type: 'string' },
      'profile-dir': { type: 'string' },
      offline: { type: 'boolean', default: true },
      project: { type: 'string' }
    }
  })

  if (cmd === 'version') {
    console.log(JSON.stringify(checkVersionCompatibility()))
    return
  }
  if (cmd === 'hosts') {
    console.log(JSON.stringify({ ok: true, hosts: listSupportedHosts(), detected: detectHosts({ profileDir: values['profile-dir'] }) }))
    return
  }
  if (cmd === 'install') {
    const host = values.host || 'mcp'
    console.log(JSON.stringify(await installHost(host, { profileDir: values['profile-dir'], offline: values.offline !== false })))
    return
  }
  if (cmd === 'upgrade') {
    const host = values.host || 'mcp'
    console.log(JSON.stringify(await upgradeHost(host, { profileDir: values['profile-dir'], offline: values.offline !== false })))
    return
  }
  if (cmd === 'uninstall') {
    const host = values.host || 'mcp'
    console.log(JSON.stringify(await uninstallHost(host, { profileDir: values['profile-dir'] })))
    return
  }
  if (cmd === 'diagnose') {
    console.log(JSON.stringify(await diagnoseHost(values.host || null, { profileDir: values['profile-dir'] })))
    return
  }
  if (cmd === 'mcp') {
    await serveAiNativeMcp()
    return
  }
  if (cmd === 'workspace') {
    const coreRuntime = await createRuntime({ probe: true, env: process.env })
    const agentRuntime = createProductAgentRuntime({ coreRuntime, runsRoot: coreRuntime.paths.runs })
    const started = await startLivingWorkspaceServer({ agentRuntime, runsRoot: coreRuntime.paths.runs })
    const url = new URL(started.url)
    if (values.project) url.searchParams.set('project', values.project)
    console.log(JSON.stringify({ ok: true, workspace_url: url.href, project_id: values.project ?? null }))
    return
  }
  throw new Error(`UNKNOWN_COMMAND ${cmd}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  try {
    await runCli()
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message }))
    process.exit(1)
  }
}
