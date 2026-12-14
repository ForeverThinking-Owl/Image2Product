# Structure generation and search

G16 compares constructions for one product under a common [G15 brief](DESIGN-REQUIREMENTS.md). Its three read-only tools share the contract `i2p-design-structures/1.0`. The host proposes components and identifies required roles. The plugin combines compatible sections, explores permitted attachments, checks nominal geometry and ranks feasible options. No CAD, case capture, Product IR changes or manufacturing actions occur.

## Compare table supports

Run this example as a Node.js module from the repository root. The materials and dimensions are illustrative. A single tabletop brief allows different supports. Add a required leg role to constrain the search to constructions with legs.

```js
import {createRuntime} from './skills/image2project/scripts/runtime.mjs'
const runtime = await createRuntime()
async function call(name, args) {
  const result = await runtime.call('i2p_design_'+name, args)
  if (!result.ok) throw Error(result.error)
  return result
}
const source = 'Illustrative table study'
const part = (slot, core_mm, vary={}) => ({
  slot, id:slot, vary,
  section:{core_mm, core_material:'wood', profile:{type:'box'}, build:'wrap', layers:[]}
})
const base = {
  target_id:'desk',
  briefs:[{id:'desk', name:'Desk', roles:['tabletop'], item_count:1}],
  pool:{source, materials:{wood:{kind:'RIGID', specification:'Nominal wood',
      source, density_kg_m3:630, color:'#BC8761'}},
    parts:[part('tabletop',[1000,600,30],{core_x_mm:[900,1100]}),
      part('leg',[60,60,710],{core_z_mm:[670,720]}),
      part('pedestal',[220,360,710],{core_z_mm:[680,720]}),
      part('base',[550,500,30]), part('rail_x',[900,50,710]), part('rail_y',[50,600,710])]}
}
const requirements = [
  {id:'fit', text:'Maximum width', source, state:'CONFIRMED',
    kind:'bound', metric:'width_mm', unit:'m', max:1.05},
  {id:'height', text:'Working height', source, state:'CONFIRMED',
    kind:'bound', metric:'height_mm', unit:'mm', min:735, max:755},
  {id:'span', text:'Prefer width', source, state:'CONFIRMED',
    kind:'objective', metric:'width_mm', direction:'max', unit:'mm', priority:1},
  {id:'parts', text:'Then minimize solids', source, state:'CONFIRMED',
    kind:'objective', metric:'solids', direction:'min', unit:'count', priority:2}
]
const ir = await call('requirements', {target_id:base.target_id, requirements})
const layouts = await call('structures', base)
if (layouts.status !== 'REVIEW_STRUCTURES') throw Error(layouts.status)
const task = {...base, requirements, requirements_sha256:ir.requirements_sha256,
  structures_sha256:layouts.structures_sha256}
const report = await call('search', task)
console.log(report.outcomes, report.by_layout)
if (report.best) {
  const choice = await call('select', {...task, search_sha256:report.search_sha256, candidate_id:report.best})
  if (choice.status !== 'REVIEW_DESIGN') throw Error(choice.status)
  const plan = await call('plan', choice.next_call.arguments)
  console.log(plan.plan_sha256 === choice.plan_sha256, plan.warnings)
}
```

The example admits 39 combinations and finds 15 feasible rows. A short tabletop makes the rails intersect, while a long one leaves the corners open. The single central post wins on solid count after width. This does not establish its stability. Compare the best entry for each layout before selecting a design.

## 1. Generate the search space

Call `i2p_design_structures` with target_id and either briefs or subjects using the [G11 contract](DESIGN-ORCHESTRATION.md). Repeat the original host, available_tools and archived run_id and source_binding_sha256 when applicable. The tool preserves separate product selection and the cabinet and rotating shelf profile routes. Resolve grouping, evidence conflicts and reference requirements first. With no pool, inspect NEED_POOL for supported templates and faces.

Each proposed part has a unique id, a slot and one [G8 section](COMPONENT-ASSEMBLY.md). Supply pool.source, pool.materials and 1–48 parts. One instance of a slot and all its repetitions share the chosen section. Different IDs in one slot provide interchangeable options. Optional vary lists up to 16 values per core_x_mm, core_y_mm, core_z_mm or existing radius_mm in millimetres. Each axis includes its original value. Only declare alternatives for genuine proposals. A pinned mapping such as `{"tabletop":"topA"}` in pool.pinned requires that slot and fixes its exact original section, including materials and layers.

| Family | Layout names | Slots |
|---|---|---|
| Table | four_posts, central_post, central_base, twin_posts, perimeter_frame | tabletop with leg, pedestal, pedestal plus base, paired pedestal, or rail_x plus rail_y |
| Seating | row, backed, armed, sofa | seat and optional backrest or armrest. Supply distinct pool.modules counts from 1 to 15. |
| Bed | platform, sleeping_platform, headed_platform, complete_bed | deck with optional mattress and headboard |

Optionally restrict pool.layouts. The two rail slots both map to frame. The four corner contacts of a perimeter frame must all exist in the nominal box model. A brief's roles and direct reported or visible part counts act as minima. Extra roles are proposals. Inspect excluded layouts for missing slots, omitted pins and role shortages. G11 role warnings remain visible, including its inability to infer semantic roles from arbitrary recipe names.

### Custom attachment search

Instead of layouts and modules, supply pool.rules. This example uses three custom slots named foot, stem and cap. Give each part a role from the discovery vocabulary, such as other for an unclassified independent brief. Use the same role for all alternatives in a slot.

```json
{
  "root":"foot",
  "steps":[
    {"id":"column","slot":"stem","anchors":["root"],"faces":["above","right"]},
    {"id":"top","slot":"cap","anchors":["root","column"],"faces":["above","below","right"]}
  ]
}
```

The root instance is named root. Each of 1–15 steps chooses one previous anchor and one of above, below, left, right, front or back. Components meet on centered bounding faces without rotation. Reuse a slot to repeat a part. This example generates 12 attachment graphs. Cycles, forward references and repeated choices are rejected. At most 64 custom graphs and 256 complete combinations are admitted. Narrow the inputs when over budget. No prefix is silently selected.

## 2. Search across layouts

Call `i2p_design_search` with the original inputs, structures_sha256, original requirements and requirements_sha256. G15 conflicts, mandatory unknowns and unconfirmed criteria block ranking. Qualitative goals remain open. Supported measures are width_mm, depth_mm, height_mm, solids (including layers), instance_count, slot_count and material_count (distinct material codes). Counts do not measure cost or physical performance. Use metric control with a core field or radius_mm and the slot key, or modules for seating. A missing control excludes the affected candidate. Unsupported metrics block comparison.

The evaluator reuses G11 and G8, including finished layers, mating surfaces and box interference. An identical G11 input is marked DUPLICATE with its earlier representative. Inspect outcomes, per-requirement checks, role_counts, missing_tools and warnings. The registered discrete frontier solver ranks feasible rows by the declared priorities. Stable enumeration order resolves ties. The global pareto list and tradeoffs compare alternatives against the best row. Each by_layout entry also retains its own best feasible ID, even if another layout dominates it. NO_FEASIBLE_SAMPLE means that no admitted combination passed these checks.

## 3. Replay one choice

Call `i2p_design_select` with the original search inputs plus search_sha256 and a feasible candidate_id. The tool recomputes the search, rejects stale or ineligible choices and reconstructs the exact G11 plan. Inspect missing tools, role review, pending CAD checks and selected metrics. REVIEW_DESIGN returns the read-only i2p_design_plan call. Verify the plan digest and review the actual design before any separate G11 execution. A digest is not consent.

The three tools leave manufacturing on hold. Verify physical contacts in CAD, particularly for curved or layered parts. Strength, stability, human comfort, material qualification and production approval remain separate.
