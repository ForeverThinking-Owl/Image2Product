// Client distributions have a closed set of entry points and a versioned local calculation contract.
// Verify the finished folders even when the installer is built from an existing dist.
import fs from 'node:fs/promises'
import path from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'

export const desktop=JSON.parse(await fs.readFile(new URL('../skills/image2project/scripts/desktop.lock.json',import.meta.url)))
const local = [
  'native/store.mjs','native/compute-worker.mjs','native/execute.mjs','native/dispatch.mjs','native/dimensions.mjs','native/spatial.mjs','native/assembly.mjs','native/structure.mjs','native/nesting.mjs','native/layout.mjs','native/mechanics.mjs','native/catalog.json','native/workspace-search.json',
  'image2project.py','toolbox.py','tool_examples.json','engineering_tools.py','production_design.py','profile_design.py','profile_documents.py','design_rebuild.py','design_checks.py','model_views.py','delivery_check.py','handoff.py','project_archive.py','process_checks.py','fit_review.py','revision_review.py',
  'assembly_fit.py','assembly_views.py','visual_raster.py','visual_review.py','brief.py','brief_constraints.py','cad_checks.py','cad_tools.py','calculation_view.py',
  'candidate_geometry.py','candidates.py','client-digest.mjs',
  'collaborative_review.py','concept_view.py','concepts.py','construction.py','construction_view.py',
  'contribute.py','model_calculations.py','calculations.py','decision.py','decision_view.py',
  'delivery/__init__.py','delivery/appearance_glb.py','delivery/audit.py',
  'delivery/drawing_writer.py','delivery/fitting_schedules.py','delivery/project_documents.py',
  'delivery/project_instructions.py','delivery/project_materials.py','delivery/project_plot.py',
  'delivery/project_quality.py','delivery/project_visual.py','design_integrity.py','design_lineage.py','reference_review.py','design_loop.py','design_memory.py',
  'design_target.py','desktop.lock.json','desktop_command.py','desktop_delivery.py',
  'desktop_flow.py','desktop_guide.py','display.py','edit_scope.py','engineering.json',
  'geometry-view.html','geometry_contract.py','geometry_review.py','guide_page.py','i2p_domain/__init__.py',
  'i2p_domain/components.py','i2p_domain/concept_review.py','i2p_domain/contracts.py',
  'i2p_domain/design.py','i2p_domain/design_facts.py',
  'i2p_domain/design_optimization.py',
  'i2p_domain/design_requirements.py','i2p_domain/design_scoring.py',
  'i2p_domain/engineering_review.py','i2p_domain/experience_rules.py','i2p_domain/joinery.py',
  'i2p_domain/material_plan.py','i2p_domain/mesh_formats.py','i2p_domain/mesh_geometry.py',
  'i2p_domain/panel_axes.py','i2p_domain/process_catalog.json','i2p_domain/process_plan.py',
  'i2p_domain/project_appearance.py','i2p_domain/project_audit.py',
  'i2p_domain/project_audit_page.py','i2p_domain/project_constraints.py',
  'i2p_domain/project_cost.py','i2p_domain/project_coverage.py','i2p_domain/project_drawings.py',
  'i2p_domain/project_engineering.py','i2p_domain/project_features.py',
  'i2p_domain/project_fittings.py','i2p_domain/project_inspection.py',
  'i2p_domain/project_installation.py','i2p_domain/project_instructions.py',
  'i2p_domain/project_page.py','i2p_domain/project_quality.py','i2p_domain/project_quality_page.py',
  'i2p_domain/project_sheets.py','i2p_domain/project_stock.py','i2p_domain/project_stock_page.py',
  'i2p_domain/project_structure.py','i2p_domain/quality_control.py','i2p_domain/sources.py',
  'i2p_domain/structural_reasoning.py','i2p_domain/structure_sheets.py','i2p_domain/studio_page.py',
  'i2p_domain/supply.py','i2p_domain/supply_catalog.json','i2p_domain/workshop.py','inspection.mjs',
  'inspection.py','journal.py','layout_policy.py','library.py','local.mjs','local_consent.py',
  'appearance.py','appearance.js','mesh_observation.py','mesh-observe.js','mesh_scene.py','mesh-scene.js','open_design.py','open_mesh.py','open-view.html',
  'panel_cad.py','panel_contract.py','panel_policy.py','product_geometry.py',
  'production-assembly.js','production-detail.js','production-guide.html','production-scene.js',
  'production_guide.py','project.mjs','project.py','remnants.py','review_view.py','session.py',
  'solid_cad.py','cad/__init__.py','cad/validation.py','storage_layout.py','storage_exterior.py','workspace_input.py','workspace-field.js','workspace-i18n.js','workspace-labels.js',
  'workspace-review.js','workspace.css','workspace.html','workspace.py',
  'engineering/__init__.py',
  'engineering/assembly_motion.py',
  'engineering/assembly_pose.py',
  'engineering/box_motion.py',
  'engineering/contracts.py',
  'engineering/guillotine.py',
  'engineering/interface_envelope.py',
  'engineering/layers.py',
  'engineering/member_layout.py',
  'engineering/nesting.py',
  'engineering/panels.py',
  'engineering/rigid_stability.py',
  'engineering/spatial.py',
  'engineering/structural_load.py','engineering/structural_stiffness.py','engineering/vertical_strength.py',
  'engineering/sweep_matrix.py',
  'engineering/tolerance.py',
  'engineering/topology.py',
  'engineering/units.py',
  ...Object.keys(desktop.resources)
]
const programs = [...local,'image2project.mjs','mcp.mjs','runtime.mjs','software-mcp.mjs']
const instructions = ['SKILL.md','references/workflow.md']
const under = (prefix, names) => names.map(name => prefix + name)
const skill = 'skills/image2project/'
const layouts = new Map([
  ['image2project-plugin', {

    files:['.agents/plugins/marketplace.json','.codex-plugin/plugin.json',
      'LICENSE','THIRD-PARTY.txt','README.md','RELEASE.json','Start.cmd','Start.command','Start-Offline.cmd','Start-Offline.command','VERSION',
      'mcp/software.json','mcp.json','package.json','platforms/pi/index.mjs','plugin.json','qwen-extension.json',
      ...under(skill,instructions),...under(skill+'scripts/',programs)]
  }],
  ['image2project-skill',{files:['LICENSE',...instructions,...under('scripts/',programs)]}],
  ['dsh-image2project',{files:['LICENSE','THIRD-PARTY.txt','README.md','cordis.patch.yml','package.json','index.js',
    'platforms/dsh/index.js','platforms/dsh/skill/image2project.md',...under(skill+'scripts/',programs)]}],
  ['image2project-doubao',{files:['LICENSE','plugin.json','com.doubao/cli.json',...under(skill,instructions)]}]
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
        if(!names.some(file=>file.startsWith(name+'/')) && !(!previous && name==='docs' && path.basename(folder)==='image2project-plugin'))throw Error('Unexpected client directory: '+name)
        await visit(name+'/')
        continue
      }
      const guide = !previous && path.basename(folder)==='image2project-plugin' && name==='docs/LOCAL-RUNTIME.md'
      if (!entry.isFile() || (!expected.delete(name) && !guide)) throw Error('Unexpected client file: '+name)
      files.push(name)
      if(previous)continue
      const extra=desktop.resources[name.split('scripts/')[1]]
      if (extra) {
        if (createHash('sha256').update(await fs.readFile(path.join(folder,name))).digest('hex')!==extra)
          throw Error('Unverified desktop resource: '+name)
      } else if (entry.name==='desktop.lock.json') {
        if (!isDeepStrictEqual(JSON.parse(await fs.readFile(path.join(folder,name),'utf8')),desktop))
          throw Error('Unverified desktop contract: '+name)
      }
      if (/\.(?:py|m?js)$/.test(name)) {
        const code = await fs.readFile(path.join(folder,name),'utf8')
        if (['calculations.py','model_calculations.py','panel_contract.py','panel_policy.py','library.py','journal.py','remnants.py','desktop_command.py','layout_policy.py'].includes(entry.name)
            && /^\s*(?:from|import)\s+i2p_/m.test(code)) throw Error('Unexpected embedded dependency: '+name)
        const serverOnly=/I2P_CLOUD_|foreverthinking-inbox|\.cloud-jobs/
        const coreImports=/I2P_CORE_|I2P_CAD_MODE|\/api\/v[0-9]+\/cad\/|i2p_application|i2p_storage|i2p_connectors|i2p_math|i2p_interfaces|i2p_transport|image2project-(?:core|cloud)|core-service\.json|calculate\.py|service_registration|legacy_checks|legacy_motion/im
        const kernel=/^\s*(?:from\s+cadquery\b|import\s+cadquery\b)/m
        const worker=extra && /\/cad\/(?:component_engine|profile_worker)\.py$/.test(name)
        // Only the two local, bounded project packagers read and write ZIP archives.
        const archive=/\bzipfile\b/.test(code)&&!['handoff.py','project_archive.py'].includes(entry.name)
        if (archive || serverOnly.test(code) || coreImports.test(code) || (!worker && kernel.test(code))) {
          throw Error('Service code in client: '+name)
        }
      }
    }
  }
  await visit('')
  if (expected.size) throw Error('Missing client file: '+expected.values().next().value)
  return files.sort()
}
