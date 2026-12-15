// Build local installable folders + ZIPs, never publish or upload them.
import { root as coreRoot, verifyCore } from 'image2project-core/integrity'
import { clientFiles } from './client-files.mjs'
import { verifyRelease, sourceFilter } from './release.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const skill = path.join(root, 'skills', 'image2project')
const manifest = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
const version = manifest.version
const writeJSON = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2) + '\n')
const python = process.env.I2P_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' })
const revision = git.status === 0 ? git.stdout.trim() : ''
const installSpec = process.env.I2P_CLI_INSTALL_SPEC ||
  (/^[a-f0-9]{40}$/.test(revision) ? 'git+https://github.com/ForeverThinking-Owl/Image2Project.git#' + revision : '')
if (!installSpec || !/^(?:git\+https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\.git#[a-f0-9]{40}|(?:@[A-Za-z0-9_.-]+\/)?[A-Za-z0-9_.-]+@\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)$/.test(installSpec)) {
  throw new Error('Build from a Git checkout or set I2P_CLI_INSTALL_SPEC to a pinned npm package or Git commit. No credentials in the spec.')
}
const lock = JSON.parse(await fs.readFile(path.join(skill,'scripts','core.lock.json'),'utf8'))
if (manifest.dependencies['image2project-core'] !== 'git+https://github.com/ForeverThinking-Owl/Image2Project-Core.git#'+lock.commit) {
  throw Error('Core dependency and lock disagree')
}
const runtimeFiles = await verifyCore(lock)
await verifyRelease(root, version)
const filter = await sourceFilter(root)
async function copy(source, target) {
  await fs.cp(source, target, { recursive: true, filter })
}
await fs.mkdir(dist, { recursive: true })
async function fresh(name) {
  const folder = path.join(dist, name)
  await fs.rm(folder, { force: true, recursive: true })
  await fs.mkdir(folder, { recursive: true })
  return folder
}
async function copyRuntime(target) {
  await fs.mkdir(target, { recursive: true })
  for (const entry of runtimeFiles) {
    const dest = path.join(target,entry)
    await fs.mkdir(path.dirname(dest),{ recursive:true })
    await fs.copyFile(path.join(coreRoot,entry),dest)
  }
  await verifyCore(lock,target)
  await writeJSON(path.join(target, 'package.json'), {name:manifest.name,version,type:'module',private:true,license:manifest.license,engines:manifest.engines})
}
async function copySkill(target, standalone = true) {
  await copy(skill, target)
  if (standalone) await copyRuntime(path.join(target, 'runtime'))
}
const portable = await fresh('image2project-plugin')
for (const entry of ['plugin.json','mcp.json','qwen-extension.json','.claude-plugin','.codex-plugin','.mcp.json','LICENSE','mcp/software.json','VERSION','RELEASE.json']) {
  await copy(path.join(root, entry), path.join(portable, entry))
}
// Keep source maintenance instructions and service deployment guidance out of host prompts.
await copy(path.join(root,'docs/WORKSPACE.md'),path.join(portable,'README.md'))
await fs.mkdir(path.join(portable,'docs'),{recursive:true})
for (const file of await fs.readdir(path.join(root,'docs'))) {
  if (!/^[A-Z0-9-]+\.md$/.test(file) || file==='CORE-SERVICE.md') continue
  const source=path.join(root,'docs',file)
  if (!await filter(source)) continue
  const guide=await fs.readFile(source,'utf8')
  await fs.writeFile(path.join(portable,'docs',file),guide.replaceAll('](CORE-SERVICE.md)','](LOCAL-RUNTIME.md)'))
}
await copySkill(path.join(portable, 'skills', 'image2project'))
await copy(path.join(root,'platforms','pi'),path.join(portable,'platforms','pi'))
await writeJSON(path.join(portable,'package.json'),{name:manifest.name,version,type:'module',private:true,
  license:manifest.license,keywords:['pi-package'],engines:manifest.engines,pi:manifest.pi,bin:manifest.bin})
const market=JSON.parse(await fs.readFile(path.join(root,'.agents/plugins/marketplace.json'),'utf8'))
market.plugins[0].source.path='./'
await fs.mkdir(path.join(portable,'.agents','plugins'),{recursive:true})
await writeJSON(path.join(portable,'.agents','plugins','marketplace.json'),market)
// Launch only the local workspace. No account, install script or host profile edits.
await fs.writeFile(path.join(portable,'Start.command'),
  '#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nexec node skills/image2project/scripts/image2project.mjs local --open\n',{mode:0o755})
await fs.writeFile(path.join(portable,'Start.cmd'),
  '@echo off\r\nnode "%~dp0skills\\image2project\\scripts\\image2project.mjs" local --open\r\nif errorlevel 1 pause\r\n')
const standalone = await fresh('image2project-skill')
await copySkill(standalone)
// DSH is a self-contained npm package assembled from the same root runtime.
const dsh = await fresh('dsh-image2project')
await copyRuntime(dsh)
const dshSource = path.join(root,'platforms','dsh')
const dshAdapter = path.join(dsh,'platforms','dsh')
await fs.mkdir(dshAdapter,{recursive:true})
for (const entry of ['index.js','skill']) {
  await copy(path.join(dshSource,entry),path.join(dshAdapter,entry))
}
for(const file of ['local.mjs','contribute.py','workspace.py','workspace.html']){
  await copy(path.join(skill,'scripts',file),path.join(dsh,'skills/image2project/scripts',file))
}
const dshManifest = JSON.parse(await fs.readFile(path.join(dshSource,'package.json'),'utf8'))
dshManifest.imports['#i2p-tools']='./src/tools.js'
await writeJSON(path.join(dsh,'core.lock.json'),lock)
await writeJSON(path.join(dsh,'package.json'),dshManifest)
for (const entry of ['README.md','cordis.patch.yml']) await copy(path.join(dshSource,entry),path.join(dsh,entry))
await fs.writeFile(path.join(dsh,'index.js'),"export * from './platforms/dsh/index.js'\n")
const doubao = await fresh('image2project-doubao')
await copy(path.join(root,'platforms','doubao','plugin.json'), path.join(doubao,'plugin.json'))
await fs.mkdir(path.join(doubao,'com.doubao'))
const cliTemplate = await fs.readFile(path.join(root,'platforms','doubao','com.doubao','cli.json'),'utf8')
await writeJSON(path.join(doubao,'com.doubao','cli.json'), JSON.parse(cliTemplate.replaceAll('__I2P_INSTALL_SPEC__',installSpec)))
// Doubao's connector launches the installed CLI, so no stdio MCP config is
// included and no private runtime source is uploaded in its plugin archive.
await copySkill(path.join(doubao,'skills','image2project'), false)
await fs.rm(path.join(doubao,'skills','image2project','scripts'), { force:true, recursive:true })
await fs.writeFile(path.join(doubao,'skills','image2project','SKILL.md'),
  (await fs.readFile(path.join(skill,'SKILL.md'),'utf8')).replace(
    '- If the command is not on PATH, find this SKILL.md\'s directory and invoke its own scripts/image2project.mjs with Node 20+ using the absolute script path. The generated skill bundle includes its runtime. Do not guess file paths or execute commands in a different environment.',
    '- Use the installed Image2Project CLI connector on the desktop. If image2project is not available, stop and ask the user to install the CLI. This package does not support mobile/cloud execution.'))
// Portable ZIP and QwenWork/WorkBuddy skill ZIP use root-level manifest/SKILL.md.
const zipCode = [
  'import os,sys,zipfile,json',
  'root,out=sys.argv[1:]',
  'with zipfile.ZipFile(out,"w",compression=zipfile.ZIP_DEFLATED) as z:',
  '    for name in json.load(sys.stdin):',
  '        p=os.path.join(root,name)',
  '        info=zipfile.ZipInfo.from_file(p,name)',
  '        info.date_time=(2026,1,1,0,0,0)',
  '        info.compress_type=zipfile.ZIP_DEFLATED',
  '        with open(p,"rb") as f:z.writestr(info,f.read())',
].join('\n')
const outputs = []
for (const [folder,name] of [[portable,'image2project-plugin'],[standalone,'image2project-skill'],[doubao,'image2project-doubao'],[dsh,'dsh-image2project']]) {
  const output = path.join(dist,name+'-'+version+'.zip')
  const files = await clientFiles(folder,lock)
  const result = spawnSync(python, ['-c',zipCode,folder,output], { encoding:'utf8',input:JSON.stringify(files) })
  if (result.status !== 0) throw new Error('ZIP build requires Python 3: ' + (result.stderr || result.error?.message || 'unknown error'))
  outputs.push(output)
}
console.log(JSON.stringify({ version, outputs, dsh_package:dsh, doubao_cli_install_spec:installSpec, note:'Local artifacts only; not uploaded or published.' },null,2))
