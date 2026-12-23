// Client distributions have a closed set of entry points and a versioned local calculation contract.
// Verify the finished folders even when the installer is built from an existing dist.
import fs from 'node:fs/promises'
import path from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'

export const desktop=JSON.parse(await fs.readFile(new URL('../skills/image2product/scripts/desktop.lock.json',import.meta.url)))
import {inventory} from './offline-assets.mjs'
const programs = [
  'client-digest.mjs',
  'desktop.lock.json',
  'tool_examples.json',
  'engineering.json',
  'image2product.mjs',
  'local.mjs',
  'mcp.mjs',
  'project.mjs',
  'runtime.mjs',
  'software-mcp.mjs',
  'workspace.html',
  'native/assembly.mjs',
  'native/book.mjs',
  'native/cad.mjs',
  'native/casework.mjs',
  'native/case-book.mjs',
  'native/catalog.json',
  'native/compute-worker.mjs',
  'native/dimensions.mjs',
  'native/dispatch.mjs',
  'native/execute.mjs',
  'native/handoff.mjs',
  'native/import.mjs',
  'native/joints.mjs',
  'native/journal.mjs',
  'native/layout.mjs',
  'native/mechanics.mjs',
  'native/nesting.mjs',
  'native/observe.mjs',
  'native/pair.mjs',
  'native/pair-book.mjs',
  'native/panel.mjs',
  'native/profile-assembly.mjs',
  'native/profile-book.mjs',
  'native/profile-plan.mjs',
  'native/revision.mjs',
  'i2p_domain/supply_catalog.json',
  'native/pdf-deps.mjs',
  'native/read-book.mjs',
  'native/review.mjs',
  'native/sheet.mjs',
  'native/solid-worker.mjs',
  'native/solid.mjs',
  'native/source-binding.mjs',
  'native/spatial.mjs',
  'native/store.mjs',
  'native/structure.mjs',
  'native/web.mjs',
  'native/workspace-search.json',
  'native/workspace.js',
  ...Object.keys(desktop.resources),...Object.keys(inventory)
]
const instructions = ['SKILL.md','references/workflow.md']
const under = (prefix, names) => names.map(name => prefix + name)
const skill = 'skills/image2product/'
const layouts = new Map([
  ['image2product-plugin', {

    files:['.agents/plugins/marketplace.json','.codex-plugin/plugin.json',
      'LICENSE','THIRD-PARTY.txt','README.md','RELEASE.json','Start.cmd','Start.command','Start-Offline.cmd','Start-Offline.command','VERSION',
      'mcp/software.json','mcp.json','package.json','platforms/pi/index.mjs','plugin.json','qwen-extension.json',
      ...under(skill,instructions),...under(skill+'scripts/',programs)]
  }],
  ['image2product-skill',{files:['LICENSE',...instructions,...under('scripts/',programs)]}],
  ['dsh-image2product',{files:['LICENSE','THIRD-PARTY.txt','README.md','cordis.patch.yml','package.json','index.js',
    'platforms/dsh/index.js','platforms/dsh/skill/image2product.md',...under(skill+'scripts/',programs)]}],
  ['image2product-doubao',{files:['LICENSE','plugin.json','com.doubao/cli.json',...under(skill,instructions)]}]
])

export async function clientFiles(folder,previous) {
  const layout = layouts.get(path.basename(folder))
  if (!layout || !(await fs.lstat(folder)).isDirectory()) throw Error('Unknown client package')
  // For replacement only, enumerate real entries and match the recorded paths.
  // Never resolve paths supplied by a prior manifest or execute a previous package.
  const names = previous || layout.files
  if(!names.length)throw Error('Empty client inventory')
  const expected = new Set(names)
  const files = []
  async function visit(prefix) {
    for (const entry of await fs.readdir(path.join(folder,prefix),{withFileTypes:true})) {
      const name = prefix + entry.name
      if (entry.isDirectory()) {
        if(!names.some(file=>file.startsWith(name+'/')) && !(!previous && name==='docs' && path.basename(folder)==='image2product-plugin'))throw Error('Unexpected client directory: '+name)
        await visit(name+'/')
        continue
      }
      const guide = !previous && path.basename(folder)==='image2product-plugin' && name==='docs/LOCAL-RUNTIME.md'
      if (!entry.isFile() || (!expected.delete(name) && !guide)) throw Error('Unexpected client file: '+name)
      files.push(name)
      if(previous)continue
      const resource=name.split('scripts/')[1]
      const extra=desktop.resources[resource]??inventory[resource]
      if (extra) {
        if (createHash('sha256').update(await fs.readFile(path.join(folder,name))).digest('hex')!==extra)
          throw Error('Unverified desktop resource: '+name)
      } else if (entry.name==='desktop.lock.json') {
        if (!isDeepStrictEqual(JSON.parse(await fs.readFile(path.join(folder,name),'utf8')),desktop))
          throw Error('Unverified desktop contract: '+name)
      }
      if (/\.(?:py|pyd|pyc|whl)$/i.test(name))throw Error('Forbidden runtime dependency: '+name)
    }
  }
  await visit('')
  if (expected.size) throw Error('Missing client file: '+expected.values().next().value)
  return files.sort()
}
