#!/usr/bin/env node
import fs from 'node:fs/promises'
import {engineeringCall} from './project.mjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {pluginVersion,createRuntime,pluginEnv} from './runtime.mjs'
import { serve } from './mcp.mjs'

const print = obj => process.stdout.write(JSON.stringify(obj, null, 2) + '\n')
async function main() {
  const [command = '--help', ...rest] = process.argv.slice(2)
  if(command==='--verify-client'){
    const {clientDigest}=await import('./client-digest.mjs')
    if(rest.length!==2||rest[0]!==pluginVersion||rest[1]!==await clientDigest())throw Error('Install the matching verified desktop CLI.')
    process.stdout.write(pluginVersion+'\n')
    return
  }
  if (command === '--help' || command === 'help') {
    process.stdout.write('Image2Project\n  image2project --version\n  image2project doctor\n  image2project tools [list | describe METHOD]\n  image2project compute METHOD --input FILE\n  image2project call <i2p_tool> [--input <json-file|-> | --json <object>]\n  image2project workspace\n  image2project local [--open]\n  image2project project-check\n  image2project project --input <json-file|->\n  image2project project-mcp\n  image2project mcp-config [--project | --full]\n  image2project mcp [--full]\n')
    return
  }
  if (command === '--version') { process.stdout.write(pluginVersion + '\n'); return }
  if((command==='tools'&&rest.length)||command==='compute'||(command==='call'&&['i2p_compute','i2p_discover'].includes(rest[0]))){
    const method=command==='compute'?rest.shift():null
    const name=command==='tools'?'i2p_discover':command==='compute'?'i2p_compute':rest.shift()
    let args={}
    if(command==='tools'){
      if(rest[0]==='describe'&&rest.length===2)args={method:rest[1]}
      else if(rest.length!==1||rest[0]!=='list')throw Error('Use tools list or tools describe METHOD')
    }else if(rest.length){
      const [flag,value]=rest
      if(rest.length!==2||!['--input','--json'].includes(flag))throw Error('Use --input FILE or --json OBJECT')
      args=JSON.parse(flag==='--json'?value:readFileSync(value==='-'?0:value,'utf8'))
    }
    const response=await engineeringCall(process.env,null,name,command==='compute'?{method,inputs:args}:args)
    print(response)
    if(!response.ok)process.exitCode=1
    return
  }
  const mcp=['mcp','mcp-config'].includes(command)
  if(mcp && (rest.length>1 || (rest.length && !['--project','--full'].includes(rest[0])))) throw Error('Invalid MCP option')
  const projectMode=['local','project','project-mcp','project-check'].includes(command) ||
    (mcp && rest[0]!=='--full' && (rest[0]==='--project' || process.env.I2P_PROJECT_ONLY!=='0'))
  if(command==='workspace'&&rest.length)throw Error('Use workspace without arguments')
  const probe=['project-check','local','mcp-config','workspace'].includes(command)
  const env=projectMode?pluginEnv():process.env
  const runtime=await createRuntime({env,probe,setup:command!=='mcp-config',stdio:['mcp','project-mcp'].includes(command)})
  if(command==='local'||command==='mcp-config'){
    const {configuration,localHome}=await import('./local.mjs')
    const config=configuration(runtime,fileURLToPath(import.meta.url),projectMode)
    if(command==='mcp-config')return print(config)
    if(rest.length && (rest.length!==1 || rest[0]!=='--open'))throw Error('Use local [--open]')
    return print(await localHome(runtime,config,rest.length===1))
  }
  if(command==='project-check'){
    const workspace=await runtime.workspace()
    const result={...await runtime.check(),workspace}
    print(result)
    if(!result.ok)process.exitCode=1
    return
  }
  if (command === 'workspace') return print(await runtime.call('i2p_project_continue',{project_id:'workspace'}))
  if (command === 'mcp'||command==='project-mcp') {
    await serve(runtime)
    await runtime.ready
    return
  }
  if (command === 'tools') { print({ version: runtime.version, runs_root: runtime.runsRoot, workspace: runtime.workspaceRoot, index: runtime.initial.index, tools: runtime.list() }); return }
  let name, args = {}
  if (command === 'doctor' && rest.length === 0) { name='i2p_project_continue'; args={project_id:'environment'} }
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
