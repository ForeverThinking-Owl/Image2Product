// Client distributions have a closed set of entry points and one pinned Core.
// Verify the finished folders even when the installer is built from an existing dist.
import fs from 'node:fs/promises'
import path from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'

// Each desktop adapter can reach only the Core interfaces it actually uses.
const desktopAdapters = new Map([
  ['cad_tools.py',new Set(['WORKERS = packaged_scripts()/"kernel"/"i2p_connectors"/"adapters"'])],
  ['geometry_worker.py',new Set([
    'import cadquery as cq',
    'from i2p_connectors.adapters.structure_engine import build, export, bounds'
  ])]
])

export const desktop=JSON.parse(await fs.readFile(new URL('../skills/image2project/scripts/desktop.lock.json',import.meta.url)))
const payload=Object.keys(desktop.files).map(name=>{
  if (/^i2p_connectors\/adapters\/(?:cadquery_adapter|cadquery_engine|component_cad|fitting_geometry|project_plot|structure_cad|structure_process)\.py$/.test(name)
      || /^i2p_domain\/(?:assembly_guide|structure|structure_process|structure_routes|structure_verify)\.py$/.test(name)
      || /^i2p_(?:storage|application)\/|^i2p_domain\/(?:assembly_model|project_intent|project_request|standalone_constraints)\.py$/.test(name)) {
    throw Error('Retired desktop dependency: '+name)
  }
  return 'kernel/'+name
})
const local = [
  ...payload,'desktop.lock.json','project.mjs','project.py','session.py','core_client.py','core_checks.py','legacy_motion.py','legacy_checks.py',
  'i2p_domain/project_instructions.py','i2p_domain/project_installation.py','i2p_domain/structural_reasoning.py',
  'brief.py','brief_constraints.py','edit_scope.py','desktop_command.py','desktop_flow.py','desktop_delivery.py',
  'desktop_guide.py','production_guide.py','calculation_view.py','production-guide.html',
  'production-scene.js','production-detail.js','production-assembly.js','guide_page.py',
  'collaborative_review.py','design_target.py','construction.py','candidate_geometry.py','product_geometry.py','geometry_worker.py','geometry_review.py','geometry-view.html','candidates.py','construction_view.py','local_consent.py','review_view.py','layout_policy.py',
  'design_memory.py','design_loop.py','concepts.py','concept_view.py','decision.py','decision_view.py',
  'client-digest.mjs','inspection.py','inspection.mjs','engineering.json','library.py','journal.py','remnants.py',
  'cad_tools.py','cad_checks.py','panel_cad.py','delivery/project_plot.py',
  'delivery/__init__.py','delivery/audit.py','delivery/appearance_glb.py','delivery/fitting_schedules.py',
  'delivery/project_documents.py','delivery/project_instructions.py','delivery/project_materials.py',
  'delivery/project_quality.py','delivery/project_visual.py',
  'i2p_domain/project_fittings.py','i2p_domain/project_stock.py','i2p_domain/project_cost.py',
  'panel_contract.py','panel_policy.py','i2p_domain/__init__.py','i2p_domain/design_facts.py',
  'i2p_domain/engineering_review.py','i2p_domain/project_features.py',
  'i2p_domain/project_engineering.py','i2p_domain/project_structure.py','i2p_domain/process_plan.py','i2p_domain/panel_axes.py',
  ...Object.keys(desktop.resources),'contribute.py','local.mjs',
  'workspace.html','workspace.css','workspace-labels.js','workspace-review.js','workspace-field.js',
  'workspace-i18n.js','workspace.py'
]
for(const name of local){
  if(Object.hasOwn(desktop.files,name))throw Error('Duplicate desktop and compatibility module: '+name)
}
const programs = [...local,'image2project.mjs','mcp.mjs','runtime.mjs','software-mcp.mjs']
const instructions = ['SKILL.md','references/workflow.md']
const under = (prefix, names) => names.map(name => prefix + name)
const skill = 'skills/image2project/'
const layouts = new Map([
  ['image2project-plugin', {

    files:['.agents/plugins/marketplace.json','.claude-plugin/plugin.json','.codex-plugin/plugin.json',
      '.mcp.json','LICENSE','README.md','RELEASE.json','Start.cmd','Start.command','Start-Offline.cmd','Start-Offline.command','VERSION',
      'mcp/software.json','mcp.json','package.json','platforms/pi/index.mjs','plugin.json','qwen-extension.json',
      ...under(skill,instructions),...under(skill+'scripts/',programs)]
  }],
  ['image2project-skill',{files:[...instructions,...under('scripts/',programs)]}],
  ['dsh-image2project',{files:['README.md','cordis.patch.yml','package.json','index.js',
    'platforms/dsh/index.js','platforms/dsh/skill/image2project.md',...under(skill+'scripts/',programs)]}],
  ['image2project-doubao',{files:['plugin.json','com.doubao/cli.json',...under(skill,instructions)]}]
])

export async function clientFiles(folder) {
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
      const member = name.split('scripts/kernel/')[1]
      const extra=desktop.resources[name.split('scripts/')[1]]
      if (extra) {
        if (createHash('sha256').update(await fs.readFile(path.join(folder,name))).digest('hex')!==extra)
          throw Error('Unverified desktop resource: '+name)
      } else if (member || entry.name==='desktop.lock.json') {
        const body=await fs.readFile(path.join(folder,name))
        if (member
          ? createHash('sha256').update(body).digest('hex')!==desktop.files[member]
          : !isDeepStrictEqual(JSON.parse(body),desktop)) throw Error('Unverified desktop component: '+name)
      } else if (/\.(?:py|m?js)$/.test(name)) {
        const code = await fs.readFile(path.join(folder,name),'utf8')
        if (['core_client.py','core_checks.py','panel_contract.py','panel_policy.py','library.py','journal.py','remnants.py','desktop_command.py','layout_policy.py'].includes(entry.name)
            && /^\s*(?:from|import)\s+i2p_/m.test(code)) throw Error('Unexpected embedded dependency: '+name)
        const serverOnly=/I2P_CLOUD_|foreverthinking-inbox|\.cloud-jobs|\bzipfile\b/
        const coreImports=/\bcadquery\b|i2p_application|i2p_storage|i2p_connectors/
        const allowed=desktopAdapters.get(entry.name)
        const checked=allowed?code.split(/\r?\n/).filter(line=>!allowed.has(line)).join('\n'):code
        if (serverOnly.test(code) || coreImports.test(checked)) {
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
