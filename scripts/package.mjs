// Build local installable folders, never publish or upload them.
import {compatibilityResources} from './compatibility.mjs'
import { clientFiles, desktop } from './client-files.mjs'
import { verifyRelease, sourceFilter } from './release.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {clientDigest} from '../skills/image2project/scripts/client-digest.mjs'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export async function buildPackages(dist) {
  const skill = path.join(root, 'skills', 'image2project')
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
  const version = manifest.version
  const writeJSON = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2) + '\n')
  const local=desktop.core
  if (manifest.devDependencies['image2project-core'] !== 'git+https://github.com/ForeverThinking-Owl/Image2Project-Core.git#'+local.commit) {
    throw Error('Core dependency and lock disagree')
  }
  await verifyRelease(root, version)
  const clientResources=await compatibilityResources()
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
  async function copySkill(target, standalone = true) {
    await copy(skill, target)
    if (standalone) await clientResources(path.join(target,'scripts'))
  }
  const portable = await fresh('image2project-plugin')
  for (const entry of ['plugin.json','mcp.json','qwen-extension.json','.claude-plugin','.codex-plugin','.mcp.json','LICENSE','mcp/software.json','VERSION']) {
    await copy(path.join(root, entry), path.join(portable, entry))
  }
  // Ship the desktop contract, without the operator's native engine inventory.
  const release=JSON.parse(await fs.readFile(path.join(root,'RELEASE.json'),'utf8'))
  if(release.core.protocol!==local.protocol || release.default_access.mode!=='local' ||
     release.default_access.engineering_parameters!=='local' || release.default_access.project_upload!==false)throw Error('Invalid desktop contract')
  const fields=['schema_version','version','channel','default_access','core','tools','software_tools','contribution_tool']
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
      'node "%~dp0skills\\image2project\\scripts\\image2project.mjs" local --open\r\nif errorlevel 1 pause\r\n')
  }
  const standalone = await fresh('image2project-skill')
  await copySkill(standalone)
  // DSH is a self-contained npm package using the same desktop transport.
  const dsh = await fresh('dsh-image2project')

  const dshSource = path.join(root,'platforms','dsh')
  const dshAdapter = path.join(dsh,'platforms','dsh')
  await fs.mkdir(dshAdapter,{recursive:true})
  for (const entry of ['index.js','skill']) {
    await copy(path.join(dshSource,entry),path.join(dshAdapter,entry))
  }
  const scripts=path.join(dsh,'skills/image2project/scripts')
  await copy(path.join(skill,'scripts'),scripts)
  await clientResources(scripts)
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
  await copySkill(path.join(doubao,'skills','image2project'), false)
  await fs.rm(path.join(doubao,'skills','image2project','scripts'), { force:true, recursive:true })
  await fs.writeFile(path.join(doubao,'skills','image2project','SKILL.md'),
    (await fs.readFile(path.join(skill,'SKILL.md'),'utf8')).replace(
      '- If the command is not on PATH, find this SKILL.md\'s directory and invoke its own scripts/image2project.mjs with Node 20+ using the absolute script path. The generated skill bundle includes its runtime. Do not guess file paths or execute commands in a different environment.',
      '- Use the installed Image2Project CLI connector on the desktop. If image2project is not available, stop and ask the user to install the CLI. This package does not support mobile/cloud execution.'))
  const outputs = [portable, standalone, doubao, dsh]
  for (const folder of outputs) await clientFiles(folder)
  return {version,core:local,cli}
}
