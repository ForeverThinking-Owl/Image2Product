// Validate the source contract once, before replacing any package output.
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRuntime } from '../skills/image2product/scripts/runtime.mjs'

export async function verifyRelease(root, version) {
  const read = file => fs.readFile(path.join(root, file), 'utf8')
  const release = JSON.parse(await read('RELEASE.json'))
  if ((await read('VERSION')).trim() !== version) throw Error('VERSION mismatch')
  for (const file of ['RELEASE.json', 'plugin.json', '.codex-plugin/plugin.json',
    'qwen-extension.json', 'platforms/doubao/plugin.json',
    'platforms/dsh/package.json']) {
    if (JSON.parse(await read(file)).version !== version) throw Error(file + ' version mismatch')
  }
  const sync = spawnSync(process.execPath, ['scripts/sync-dsh-skill.mjs', '--check'], { cwd: root, encoding: 'utf8' })
  if (sync.status !== 0) throw Error(sync.stderr || 'Cannot verify DSH skill')
  for (const [view, expected] of Object.entries({
    full: release.tools, software: release.software_tools, project: release.projects.tools.length+1,
  })) {
    const env = { I2P_PROJECT_ONLY: view === 'project' ? '1' : '0' }
    const runtime = await createRuntime({ env, probe: true, softwareOnly: view === 'software' })
    if (runtime.version !== version) throw Error('Plugin runtime version mismatch')
    const tools = runtime.list()
    if(view!=='software' && tools.filter(t=>t.name===release.contribution_tool && t.annotations.openWorldHint).length!==1)throw Error('Missing contribution tool or disclosure')
    if (tools.length !== expected) throw Error(view + ' tool count mismatch')
    if (view === 'project' && tools.some(t => ![...release.projects.tools,release.contribution_tool].includes(t.name))) {
      throw Error('Unexpected project entry point')
    }
    for(const [tool,field,type] of [['i2p_project_start','brief','string'],['i2p_project_continue','project_id','string']]){
      const schema=tools.find(t=>t.name===tool)?.inputSchema
      if(schema?.type!=='object'||schema.additionalProperties!==false||!schema.required?.includes(field)||
         schema.properties?.[field]?.type!==type||
         (tool==='i2p_project_start'&&Object.keys(schema.properties).some(k=>!['brief','request_id','source_type'].includes(k)))||
         (tool==='i2p_project_continue'&&schema.properties?.expected_revision?.type!=='integer')){
        throw Error('Invalid desktop project schema: '+tool)
      }
    }
    if (tools.some(t => t.annotations.openWorldHint !== (t.name===release.contribution_tool))) {
      throw Error('Unexpected external access annotation in ' + view)
    }
  }
}

// In a checkout, ship tracked resources only. Exported trees use the same
// resource type filter and must be built from a clean release archive.
export async function sourceFilter(root) {
  let tracked
  if (await fs.lstat(path.join(root, '.git')).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })) {
    const git = spawnSync('git', ['ls-files', '--cached', '-z'], { cwd: root, encoding: 'utf8' })
    if (git.status !== 0) throw Error('Cannot enumerate tracked package inputs')
    tracked = new Set(git.stdout.split('\0'))
  }
  const excluded = new Set(['__pycache__', 'node_modules', 'dist', 'build', 'runs', 'runtime'])
  const resources = /^(?:LICENSE|VERSION|[\w.-]+\.(?:md|js|mjs|html|json|toml|css|txt|cpp|hpp|yml))$/
  return async source => {
    const name = path.basename(source)
    const file = path.relative(root, source).split(path.sep).join('/')
    if (excluded.has(name) || (name.startsWith('.') &&
        !['.codex-plugin'].includes(name))) return false
    const stat = await fs.lstat(source)
    if (stat.isSymbolicLink()) throw Error('Unexpected package symlink ' + file)
    if (stat.isDirectory()) return !/^skills\/image2product\/scripts\/(?!native$|engineering$|i2p_domain$)/.test(file)
    if (file.startsWith('skills/image2product/scripts/')) {
      const rel=file.slice('skills/image2product/scripts/'.length)
      if(!/^(?:native\/[\w.-]+|i2p_domain\/supply_catalog\.json|engineering\/(?:methods|knowledge)\.json|[\w-]+\.mjs|workspace\.html|tool_examples\.json|desktop\.lock\.json|engineering\.json)$/.test(rel))return false
    }
    return stat.isFile() && resources.test(name) && (!tracked || tracked.has(file))
  }
}
