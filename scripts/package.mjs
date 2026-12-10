// Build local installable folders + ZIPs, never publish or upload them.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const skill = path.join(root, 'skills', 'image2project')
const core = path.join(root, 'packages', 'dsh-image2project')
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
await fs.mkdir(dist, { recursive: true })
async function fresh(name) {
  const folder = path.join(dist, name)
  await fs.rm(folder, { force: true, recursive: true })
  await fs.mkdir(folder, { recursive: true })
  return folder
}
async function copyRuntime(target) {
  await fs.mkdir(target, { recursive: true })
  for (const entry of ['src','engine','templates','assets','native','package.json','LICENSE']) {
    await fs.cp(path.join(core, entry), path.join(target, entry), { recursive: true })
  }
}
async function copySkill(target, standalone = true) {
  await fs.cp(skill, target, { recursive: true })
  if (standalone) await copyRuntime(path.join(target, 'runtime'))
}
const portable = await fresh('image2project-plugin')
for (const entry of ['plugin.json','mcp.json','.claude-plugin','.codex-plugin','.mcp.json','README.md','LICENSE','mcp','AGENTS.md','VERSION','CHANGELOG.md','RELEASE.json','docs']) {
  await fs.cp(path.join(root, entry), path.join(portable, entry), { recursive: true })
}
await copySkill(path.join(portable, 'skills', 'image2project'))
const standalone = await fresh('image2project-skill')
await copySkill(standalone)
const doubao = await fresh('image2project-doubao')
await fs.cp(path.join(root,'platforms','doubao','plugin.json'), path.join(doubao,'plugin.json'))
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
  'import os,sys,zipfile',
  'root,out=sys.argv[1:]',
  'with zipfile.ZipFile(out,"w",compression=zipfile.ZIP_DEFLATED) as z:',
  '    for dp,ds,fs in os.walk(root):',
  '        ds.sort()',
  '        for name in sorted(fs):',
  '            p=os.path.join(dp,name)',
  '            info=zipfile.ZipInfo.from_file(p,os.path.relpath(p,root).replace(os.sep,"/"))',
  '            info.date_time=(2026,1,1,0,0,0)',
  '            info.compress_type=zipfile.ZIP_DEFLATED',
  '            with open(p,"rb") as f:z.writestr(info,f.read())',
].join('\n')
const outputs = []
for (const [folder,name] of [[portable,'image2project-plugin'],[standalone,'image2project-skill'],[doubao,'image2project-doubao']]) {
  const output = path.join(dist,name+'-'+version+'.zip')
  const result = spawnSync(python, ['-c',zipCode,folder,output], { encoding:'utf8' })
  if (result.status !== 0) throw new Error('ZIP build requires Python 3: ' + (result.stderr || result.error?.message || 'unknown error'))
  outputs.push(output)
}
console.log(JSON.stringify({ version, outputs, doubao_cli_install_spec:installSpec, note:'Local artifacts only; not uploaded or published.' },null,2))
