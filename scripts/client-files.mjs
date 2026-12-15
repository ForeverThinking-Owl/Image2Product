// Client distributions have a closed set of entry points and one pinned Core.
// Verify the finished folders even when the installer is built from an existing dist.
import fs from 'node:fs/promises'
import path from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'

export const desktop=JSON.parse(await fs.readFile(new URL('../skills/image2project/scripts/desktop.lock.json',import.meta.url)))
const payload=Object.keys(desktop.files).map(name=>'kernel/'+name)
const local = [...payload,'desktop.lock.json','project.mjs','project.py','session.py','design_memory.py','decision.py','client-digest.mjs','inspection.py','inspection.mjs','engineering.json','remote.mjs','library.py','i2p_domain/contribution.py','catalog.json','contribute.py','local.mjs','workspace.html','workspace.py']
const programs = [...local,'core.lock.json','image2project.mjs','mcp.mjs','runtime.mjs','software-mcp.mjs']
const instructions = ['SKILL.md','references/workflow.md']
const under = (prefix, names) => names.map(name => prefix + name)
const skill = 'skills/image2project/'
const layouts = new Map([
  ['image2project-plugin', {

    files:['.agents/plugins/marketplace.json','.claude-plugin/plugin.json','.codex-plugin/plugin.json',
      '.mcp.json','LICENSE','README.md','RELEASE.json','Start.cmd','Start.command','VERSION',
      'mcp/software.json','mcp.json','package.json','platforms/pi/index.mjs','plugin.json','qwen-extension.json',
      ...under(skill,instructions),...under(skill+'scripts/',programs)]
  }],
  ['image2project-skill',{files:[...instructions,...under('scripts/',programs)]}],
  ['dsh-image2project',{files:['README.md','cordis.patch.yml','package.json','index.js',
    'platforms/dsh/index.js','platforms/dsh/skill/image2project.md',...under(skill+'scripts/',programs)]}],
  ['image2project-doubao',{files:['plugin.json','com.doubao/cli.json',...under(skill,instructions)]}]
])

export async function clientFiles(folder, lock) {
  const layout = layouts.get(path.basename(folder))
  if (!layout || !(await fs.lstat(folder)).isDirectory()) throw Error('Unknown client package')
  const expected = new Set(layout.files)
  const files = []
  async function visit(prefix) {
    for (const entry of await fs.readdir(path.join(folder,prefix),{withFileTypes:true})) {
      const name = prefix + entry.name
      if (entry.isDirectory()) {
        if(!layout.files.some(file=>file.startsWith(name+'/')) && !(name==='docs' && path.basename(folder)==='image2project-plugin'))throw Error('Unexpected client directory: '+name)
        await visit(name+'/')
        continue
      }
      const guide = path.basename(folder)==='image2project-plugin' && name==='docs/LOCAL-RUNTIME.md'
      if (!entry.isFile() || (!expected.delete(name) && !guide)) throw Error('Unexpected client file: '+name)
      if (entry.name==='core.lock.json' &&
          !isDeepStrictEqual(JSON.parse(await fs.readFile(path.join(folder,name),'utf8')),lock)) {
        throw Error('Stale client lock: '+name)
      }
      const member = name.split('scripts/kernel/')[1]
      if (member || entry.name==='desktop.lock.json') {
        const body=await fs.readFile(path.join(folder,name))
        if (desktop.core.protocol!==lock.protocol || (member
          ? createHash('sha256').update(body).digest('hex')!==desktop.files[member]
          : !isDeepStrictEqual(JSON.parse(body),desktop))) throw Error('Unverified desktop component: '+name)
      } else if (/\.(?:py|m?js)$/.test(name)) {
        const code = await fs.readFile(path.join(folder,name),'utf8')
        const serverOnly=/I2P_CLOUD_|foreverthinking-inbox|\.cloud-jobs|\bzipfile\b/
        const coreImports=/\bcadquery\b|i2p_application|i2p_storage|i2p_connectors/
        if (serverOnly.test(code) || (!/scripts\/(?:project|session)\.py$/.test(name) && coreImports.test(code))) {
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
