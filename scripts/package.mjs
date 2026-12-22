// Build local installable folders, never publish or upload them.
import {viewerResource} from './viewer.mjs'
import { desktop } from './client-files.mjs'
import { verifyRelease, sourceFilter } from './release.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {windowsEngine} from '../skills/image2project/scripts/local.mjs'
import {clientDigest} from '../skills/image2project/scripts/client-digest.mjs'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export async function buildPackages(dist) {
  const skill = path.join(root, 'skills', 'image2project')
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
  const version = manifest.version
  const writeJSON = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2) + '\n')
  const local=desktop.calculations
  await verifyRelease(root, version)
  const writeViewer=await viewerResource()
  const filter = await sourceFilter(root)
  async function copy(source, target) {
    await fs.cp(source, target, { recursive: true, filter })
  }
  await fs.mkdir(dist, { recursive: true })
  async function fresh(name) {
    const folder = path.join(dist, name)
    await fs.mkdir(folder)
    return folder
  }
  async function copySkill(target) {
    await copy(skill, target)
    await writeViewer(path.join(target,'scripts'))
  }
  const portable = await fresh('image2project-plugin')
  for (const entry of ['plugin.json','mcp.json','qwen-extension.json','.codex-plugin','LICENSE','mcp/software.json','VERSION']) {
    await copy(path.join(root, entry), path.join(portable, entry))
  }
  // Ship the desktop evidence format with the plugin.
  const release=JSON.parse(await fs.readFile(path.join(root,'RELEASE.json'),'utf8'))
  if(release.calculations.format!==local.format || release.default_access.mode!=='local' ||
     release.default_access.engineering_parameters!=='local' || release.default_access.project_upload!==false)throw Error('Invalid desktop contract')
  const fields=['schema_version','version','channel','default_access','calculations','tools','software_tools','contribution_tool']
  await writeJSON(path.join(portable,'RELEASE.json'),{
    ...Object.fromEntries(fields.map(key=>[key,release[key]])),projects:{tools:release.projects.tools,schema_version:release.projects.schema_version}
  })
  // Keep source maintenance instructions and service deployment guidance out of host prompts.
  await copy(path.join(root,'docs/WORKSPACE.md'),path.join(portable,'README.md'))
  await copy(path.join(root,'docs/LOCAL-RUNTIME.md'),path.join(portable,'docs/LOCAL-RUNTIME.md'))
  await copySkill(path.join(portable, 'skills', 'image2project'))
  await copy(path.join(root,'platforms','pi'),path.join(portable,'platforms','pi'))
  await writeJSON(path.join(portable,'package.json'),{name:manifest.name,version,type:'module',private:true,
    license:manifest.license,keywords:['pi-package'],engines:manifest.engines,pi:manifest.pi,bin:manifest.bin})
  const market=JSON.parse(await fs.readFile(path.join(root,'.agents/plugins/marketplace.json'),'utf8'))
  market.plugins[0].source.path='./'
  await fs.mkdir(path.join(portable,'.agents','plugins'),{recursive:true})
  await writeJSON(path.join(portable,'.agents','plugins','marketplace.json'),market)
  // Launch only the local workspace. No account, install script or host profile edits.
  for(const offline of [false,true]){
    const name=offline?'Start-Offline':'Start'
    await fs.writeFile(path.join(portable,name+'.command'),
      '#!/bin/sh\ncd "$(dirname "$0")" || exit 1\n'+(offline?'export I2P_OFFLINE=1\n':'')+
      'exec node skills/image2project/scripts/image2project.mjs local --open\n',{mode:0o755})
    await fs.writeFile(path.join(portable,name+'.cmd'),
      '@echo off\r\nsetlocal\r\n'+(offline?'set "I2P_OFFLINE=1"\r\n':'')+
      'set "engine=%LOCALAPPDATA%\\Image2Project\\Engines\\'+windowsEngine+'"\r\n'+
      'if exist "%engine%\\node\\node.exe" set "PATH=%engine%\\node;%PATH%"\r\n'+
      'if not defined I2P_PYTHON if exist "%engine%\\python\\python.exe" set "I2P_PYTHON=%engine%\\python\\python.exe"\r\n'+
      'if not defined I2P_CAD_PYTHON if exist "%engine%\\python\\python.exe" set "I2P_CAD_PYTHON=%engine%\\python\\python.exe"\r\n'+
      'node "%~dp0skills\\image2project\\scripts\\image2project.mjs" local --open\r\nif errorlevel 1 pause\r\n')
  }
  const standalone = await fresh('image2project-skill')
  await copySkill(standalone)
  // DSH is a self-contained npm package using the same desktop transport.
  const dsh = await fresh('dsh-image2project')

  const notice = await fs.readFile(path.join(root,'node_modules/three/LICENSE'),'utf8')
  for (const dir of [portable,dsh]) {
    await fs.writeFile(path.join(dir,'THIRD-PARTY.txt'),'Three.js '+manifest.devDependencies.three+'\n'+notice)
  }
  const dshSource = path.join(root,'platforms','dsh')
  const dshAdapter = path.join(dsh,'platforms','dsh')
  await fs.mkdir(dshAdapter,{recursive:true})
  for (const entry of ['index.js','skill']) {
    await copy(path.join(dshSource,entry),path.join(dshAdapter,entry))
  }
  const scripts=path.join(dsh,'skills/image2project/scripts')
  await copy(path.join(skill,'scripts'),scripts)
  await writeViewer(scripts)
  const dshManifest = JSON.parse(await fs.readFile(path.join(dshSource,'package.json'),'utf8'))
  await writeJSON(path.join(dsh,'package.json'),dshManifest)
  for (const entry of ['README.md','cordis.patch.yml']) await copy(path.join(dshSource,entry),path.join(dsh,entry))
  await fs.writeFile(path.join(dsh,'index.js'),"export * from './platforms/dsh/index.js'\n")
  const doubao = await fresh('image2project-doubao')
  await copy(path.join(root,'platforms','doubao','plugin.json'), path.join(doubao,'plugin.json'))
  await fs.mkdir(path.join(doubao,'com.doubao'))
  const cli={version,sha256:await clientDigest(path.join(portable,'skills/image2project/scripts'))}
  const cliTemplate = await fs.readFile(path.join(root,'platforms','doubao','com.doubao','cli.json'),'utf8')
  await writeJSON(path.join(doubao,'com.doubao','cli.json'), JSON.parse(cliTemplate.replaceAll('__VERSION__',version).replaceAll('__SHA256__',cli.sha256)))
  // Doubao's connector launches the installed CLI, so no stdio MCP config is
  // included and no private runtime source is uploaded in its plugin folder.
  const guide = path.join(doubao,'skills','image2project')
  await fs.mkdir(path.join(guide,'references'),{recursive:true})
  for (const file of ['SKILL.md','references/workflow.md']) {
    await copy(path.join(skill,file),path.join(guide,file))
  }
  for (const dir of [standalone,dsh,doubao]) {
    await copy(path.join(root,'LICENSE'),path.join(dir,'LICENSE'))
  }
  return {version,calculations:local,cli}
}
