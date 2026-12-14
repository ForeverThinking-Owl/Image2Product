#!/usr/bin/env node
import fs from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRuntime, pluginEnv } from './runtime.mjs'
import { serve } from './mcp.mjs'

const print = obj => process.stdout.write(JSON.stringify(obj, null, 2) + '\n')
async function main() {
  const [command = '--help', ...rest] = process.argv.slice(2)
  if (command === '--help' || command === 'help') {
    process.stdout.write('Image2Project\n  image2project --version\n  image2project doctor\n  image2project tools\n  image2project call <i2p_tool> [--input <json-file|-> | --json <object>]\n  image2project project-check\n  image2project project --input <json-file|->\n  image2project project-mcp\n  image2project mcp-config [--project]\n  image2project mcp\n')
    return
  }
  const projectMode=['project','project-mcp','project-check'].includes(command)||(command==='mcp-config'&&rest[0]==='--project')
  const runtime = await createRuntime(projectMode?{env:pluginEnv(),probe:command==='project-check'}:{})
  if(command==='project-check'){
    const result=await runtime.check()
    print(result)
    if(!result.ok)process.exitCode=1
    return
  }
  if (command === '--version') { process.stdout.write(runtime.version + '\n'); return }
  if (command === 'mcp'||command==='project-mcp') { await serve(runtime); return }
  if (command === 'mcp-config') {
    print({ mcpServers: { image2project: {
      command: process.execPath,
      args: [fileURLToPath(import.meta.url), projectMode?'project-mcp':'mcp'],
      env: { I2P_HOME: runtime.home, I2P_RUNS_ROOT: runtime.runsRoot, I2P_WORKSPACE: runtime.workspaceRoot,
        ...Object.fromEntries(['I2P_PYTHON','I2P_CAD_PYTHON','I2P_PROJECT_ONLY','I2P_PROJECT_GUIDED'].filter(k=>process.env[k]).map(k=>[k,process.env[k]])) }
    } } })
    return
  }
  if (command === 'tools') { print({ version: runtime.version, runs_root: runtime.runsRoot, workspace: runtime.workspaceRoot, tools: runtime.list() }); return }
  let name, args = {}
  if (command === 'doctor' && rest.length === 0) name = 'i2p_doctor'
  else if ((command === 'call'||command==='project') && rest.length) {
    if(command==='call')name=rest.shift()
    if (rest.length) {
      const [flag, value, ...extra] = rest
      if (extra.length || value === undefined || !['--input','--json'].includes(flag)) throw new Error('Use --input <JSON file or -> or --json <JSON object>')
      args = JSON.parse(flag === '--json' ? value : value === '-' ? readFileSync(0, 'utf8') : await fs.readFile(value, 'utf8'))
    }
  } else throw new Error('Unknown command; use --help')
  if(command==='project')name=Object.hasOwn(args,'project_id')?'i2p_project_continue':'i2p_project_start'
  const abort = new AbortController()
  const cancel = () => abort.abort()
  process.once('SIGINT', cancel)
  process.once('SIGTERM', cancel)
  try {
    const result = await runtime.call(name, args, abort.signal)
    print(result)
    if (result?.ok === false && ('error' in result || 'errors' in result)) process.exitCode = 1
  } finally {
    process.removeListener('SIGINT', cancel)
    process.removeListener('SIGTERM', cancel)
  }
}
main().catch(error => {
  if (['mcp','project-mcp'].includes(process.argv[2])) process.stderr.write('Image2Project: ' + (error?.message || error) + '\n')
  else print({ ok: false, error: error?.message || String(error) })
  process.exitCode = 1
})
