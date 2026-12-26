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

export async function runCli(argv = process.argv.slice(2)) {
  const cmd = argv[0] || 'version'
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
