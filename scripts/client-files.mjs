// Client distributions have a closed set of entry points and one pinned Core.
// Verify the finished folders even when the installer is built from an existing dist.
import fs from 'node:fs/promises'
import path from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {verifyCore} from 'image2project-core/integrity'

const local = ['contribute.py','local.mjs','workspace.html','workspace.py']
const programs = [...local,'core.lock.json','image2project.mjs','mcp.mjs','runtime.mjs','software-mcp.mjs']
const instructions = ['SKILL.md','references/workflow.md']
const under = (prefix, names) => names.map(name => prefix + name)
const skill = 'skills/image2project/'
const layouts = new Map([
  ['image2project-plugin', {
    runtime:skill+'runtime/', docs:true,
    files:['.agents/plugins/marketplace.json','.claude-plugin/plugin.json','.codex-plugin/plugin.json',
      '.mcp.json','LICENSE','README.md','RELEASE.json','Start.cmd','Start.command','VERSION',
      'mcp/software.json','mcp.json','package.json','platforms/pi/index.mjs','plugin.json','qwen-extension.json',
      ...under(skill,instructions),...under(skill+'scripts/',programs)]
  }],
  ['image2project-skill',{runtime:'runtime/',files:[...instructions,...under('scripts/',programs)]}],
  ['dsh-image2project',{runtime:'',files:['README.md','cordis.patch.yml','core.lock.json','index.js',
    'platforms/dsh/index.js','platforms/dsh/skill/image2project.md',...under(skill+'scripts/',local)]}],
  ['image2project-doubao',{files:['plugin.json','com.doubao/cli.json',...under(skill,instructions)]}]
])

export async function clientFiles(folder, lock) {
  const layout = layouts.get(path.basename(folder))
  if (!layout || !(await fs.lstat(folder)).isDirectory()) throw Error('Unknown client package')
  const expected = new Set(layout.files)
  if (layout.runtime !== undefined) {
    const core = await verifyCore(lock,path.join(folder,layout.runtime))
    for (const file of [...core,'package.json']) expected.add(layout.runtime+file)
  }
  const files = []
  async function visit(prefix) {
    for (const entry of await fs.readdir(path.join(folder,prefix),{withFileTypes:true})) {
      const name = prefix + entry.name
      if (entry.isDirectory()) {
        await visit(name+'/')
        continue
      }
      const guide = layout.docs && /^docs\/[A-Z0-9-]+\.md$/.test(name) && name!=='docs/CORE-SERVICE.md'
      if (!entry.isFile() || (!expected.delete(name) && !guide)) throw Error('Unexpected client file: '+name)
      if (entry.name==='core.lock.json' &&
          !isDeepStrictEqual(JSON.parse(await fs.readFile(path.join(folder,name),'utf8')),lock)) {
        throw Error('Stale client lock: '+name)
      }
      if (/\.(?:py|m?js)$/.test(name)) {
        const code = await fs.readFile(path.join(folder,name),'utf8')
        if (/I2P_(?:CLOUD|GATEWAY)_|foreverthinking-inbox|\.cloud-jobs|\/v1\/jobs\b|\barchive\.writestr\(/.test(code)) {
          throw Error('Service code in client: '+name)
        }
      }
      files.push(name)
    }
  }
  await visit('')
  if (expected.size) throw Error('Missing client file: '+expected.values().next().value)
  return files.sort()
}
