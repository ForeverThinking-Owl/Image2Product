# Design requirements and multi-objective decisions

G15 converts a structured brief into a bounded nominal comparison. The host interprets language, inspects evidence and records decisions. The plugin preserves the wording, normalizes explicit quantities, detects conflicts and evaluates supported criteria. All three tools use `i2p-design-requirements/1.0`. They are read-only and leave Product IR, local cases, CAD files and machine state unchanged.

## Try a cabinet comparison

Run this example with Node.js 20+ from the repository root. It compares two priorities for a bookcase. Keep the same original inputs at every step. All values and confirmations in this example are illustrative.

```js
import {createRuntime} from './skills/image2project/scripts/runtime.mjs'
const runtime = await createRuntime()
const call = async (tool, args) => {
  const result = await runtime.call(tool, args)
  if (!result.ok) throw Error(result.error)
  return result
}
const source = 'Illustrative bookcase brief'
const brief = {
  target_id: 'bookcase',
  requirements: [
    {id:'fit', text:'At most 90 cm wide', source, state:'CONFIRMED',
      kind:'bound', metric:'width_mm', unit:'cm', max:90},
    {id:'books', text:'At least 300 mm clear', source, state:'CONFIRMED',
      kind:'bound', metric:'clear_opening_mm', unit:'mm', min:300},
    {id:'capacity', text:'Prefer more openings', source, state:'CONFIRMED',
      kind:'objective', metric:'opening_count', unit:'count', direction:'max', priority:1},
    {id:'stock', text:'Then use less nominal panel volume', source, state:'CONFIRMED',
      kind:'objective', metric:'solid_volume_mm3', unit:'mm3', direction:'min', priority:2}
  ]
}
const ir = await call('i2p_design_requirements', brief)
if (ir.status !== 'READY') throw Error(ir.status)
const task = {...brief, requirements_sha256:ir.requirements_sha256,
  rationale:'Compare proposed widths and shelf counts with the original dimensions',
  profile:{profile_id:'frameless_open_equal_shelves',
    parameters:{width_mm:880, depth_mm:400, height_mm:1800, back_mm:6, panel_mm:18, shelf_count:4},
    choices:{width_mm:[860,900,940], shelf_count:[3,5,6]}}}
const plan = await call('i2p_design_strategy', task)
if (plan.status !== 'REVIEW_STRATEGY') throw Error(plan.status)
const review = await call('i2p_design_compare', {...task, strategy_sha256:plan.strategy_sha256})
console.log(review.evaluated, review.ranked.length, review.pareto, review.suggested_parameters)
```

The grid includes the original values. Six of 16 alternatives meet the nominal checks. The first choice is 860 mm wide with four shelves. The three-shelf alternative at that width uses less material but provides fewer openings. Compare nominal volume separately from stock utilization, purchase price and load rating.

## 1. Record requirements

Call `i2p_design_requirements` with one target_id and 1–48 requirements. Supply run_id and the current source_binding_sha256 together for an archived G11 subject. Each row needs a unique id (ASCII letter followed by up to 63 letters, digits or underscores), text in the original language, source, state and kind. State is CONFIRMED or PROPOSED. Only mark actual decisions as confirmed. A parent refers to a goal in the same list. Cycles and missing parents are rejected.

| Kind | Meaning and fields |
|---|---|
| goal | High-level intent. Optional topic suggests evidence tasks and metrics. Link explicit criteria through parent. |
| preference | Qualitative review item. Remains open during comparison. |
| unknown | Blocking question that must be resolved before comparison. Use this for missing mandatory evidence. |
| bound | Inclusive min, max or both on a metric. Optional parts supply a necessary minimum overall span. |
| fixed | One value as an equality. A fixed control or profile input cannot be varied. |
| objective | Direction min or max and a distinct priority from 1 to 8. Lower priority numbers take precedence. |

Topics are space, comfort, material, transport, capacity, motion, appearance and other. Inspect breakdown for child IDs, proposed metrics and evidence tasks. A comfort goal can prompt material-response and user-trial questions. A thickness objective only compares thickness. Goals and preferences remain unresolved even when a related numeric check passes. Do not encode a mandatory unknown as a preference.

Quantitative entries need metric and unit. Bounds and fixed values accept mm/cm/m, mm2/cm2/m2, mm3/cm3/m3, ratio/%, deg or count in their respective dimensions. Objectives use the canonical unit (mm, mm2, mm3, ratio, deg or count). Values must be finite and convertible without loss at the JSON numeric boundary. Supply original rows again for replay. Normalized output has derived fields.

For example, the following width budget returns CONFLICT with a 350 mm gap. Only add spans known to occur consecutively along the same axis. The calculation does not verify their placement or assign a dimension to each component.

```json
{
  "target_id":"sofa",
  "requirements":[{
    "id":"span","text":"Three seats and two arms within 1.8 m","source":"Illustrative serial layout",
    "state":"CONFIRMED","kind":"bound","metric":"width_mm","unit":"m","max":1.8,
    "parts":[{"label":"seat","count":3,"minimum":65,"unit":"cm"},
             {"label":"arm","count":2,"minimum":100,"unit":"mm"}]
  }]
}
```

Repeated bounds intersect. Conflicting intervals, duplicate priorities and repeated objective metrics require review. Never change a hard limit for a better result. Resolve CONFLICT, NEED_INPUTS, REVIEW_REQUIREMENTS or NEED_OBJECTIVE before planning. READY_WITH_GAPS permits comparison of the named quantitative subset only. Optional previous contains the prior raw list for this target. Inspect impact for added, removed and changed IDs, related goals and metrics. Any edit requires a fresh strategy, ranking and selection. This is an advisory diff, independent of revision history.

## 2. Build a strategy

Repeat target_id, original requirements and any source binding with requirements_sha256. Omit previous. Choose one route.

### G11 concept

Add [G11 planning inputs](DESIGN-ORCHESTRATION.md) at the top level. Omit variables to inspect available controls. Supply a rationale and [G12 variables](DESIGN-OPTIMIZATION.md) for comparison. Only vary proposed values. Preserve user targets, materials, sourced specifications and cover limits. Use G13 experience as a source of alternatives to retest, never as verification of this product.

Use named G12 metrics directly. For one adjustable quantity use metric `control`, the exact field and the applicable key. For example, a column bound can specify field `parameter_mm`, key `post`, unit `mm`, min 150 and max 180. An objective may maximize that same control. The strategy binds it to its current search column. Positional input such as v0 is rejected. Set sample_limits to true to include endpoints of declared adjustable control bounds for otherwise omitted axes. No scale, range or utility weight is inferred from text. Explicit variables override endpoint sampling on their own axis. Optional refinements follow G12 limits. Include the current value alone to check a fixed axis without varying it.

Check NEED_DESIGN, RESOLVE_STRUCTURE, NEED_VARIABLES and UNSUPPORTED_METRICS before proceeding. Unsupported criteria prevent ranking. G12 covers up to six axes, 96 initial combinations and up to three local refinements. The nominal envelope excludes changes from separate surface and topology studies. Review all role, material and surface gaps.

### Independent registered furniture profile

Supply profile with profile_id and parameters in millimetres and counts. Optional choices maps up to six proposed parameter names to 1–16 alternative values each. Include a rationale for choices. The original value comes first on each axis. Sorted field names determine enumeration. At most 96 combinations are accepted. The profile route accepts neither G11 sections nor archived source bindings. It only screens independent nominal proposals. Use the profile-specific workflow for reference binding, motion intent, parameter sources and review.

- [Open cabinet](FURNITURE-FIRST.md) uses furniture.open_cabinet_preflight. Compare inputs, internal_width_mm, body_depth_mm, clear_opening_mm, opening_count, part_count or solid_volume_mm3.
- [Rotating shelf](ROTATING-CORNER-SHELF.md) uses furniture.rotating_corner_shelf_preflight. Compare inputs, pitch_mm, opening_clear_mm, radial_gap_mm, overlap_gap_mm, adjacent_pair_gap_mm, divider_separation_bound_mm, panels or solids. Optional profile.motion_scenario requires path SYMMETRIC, start_deg 90, end_deg from 90 to 270 and inside_corner_axis_distance_mm. This adds minimum_equal_wall_distance_for_path_mm and rejects a collision anywhere along the checked continuous path. Without a scenario, wall clearance is unverified.

NEED_PARAMETERS lists missing profile fields. With REVIEW_STRATEGY inspect the baseline, criteria, eligibility, evidence gaps and strategy_sha256. No worker runs at this stage.

## 3. Compare and choose

Call `i2p_design_compare` with unchanged strategy inputs plus strategy_sha256. It recomputes the model and all candidates. Caller-supplied scores or CAD receipts are not accepted. Inspect each candidate's status and checks by requirement ID. PASS applies to a single limit. A failed geometry, cover or motion check still blocks the candidate. OBJECTIVE gives a comparison value. NOT_EVALUATED is never a pass.

The registered optimization.discrete_frontier ranks feasible rows lexicographically, using sample order for ties. Pareto alternatives can trade one objective against another. Tradeoffs compare each frontier member to selected. NO_FEASIBLE_SAMPLE yields no handoff and establishes no global impossibility. To select another feasible ID, replay with selection containing comparison_sha256 and candidate_id. This detects changes to the target, criteria, alternatives and evaluated results. Digests convey no authorization.

For G11, use next_call to replay the exact G12 selection and inspect its G11 plan before any separate CAD review. The same search can feed [G14 diagnostics](DESIGN-FEEDBACK.md). For furniture, review suggested_parameters in the correct project through i2p_furniture_parameters. Supply the actual intent and required evidence. No comparison writes a revision, accepts a candidate, approves manufacturing or operates a machine.
