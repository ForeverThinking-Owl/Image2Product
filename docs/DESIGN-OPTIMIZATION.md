# Constrained design search

Use `i2p_design_optimize` to compare local proposals before [G11 review and CAD](DESIGN-ORCHESTRATION.md). The read-only tool accepts the original G11 planning input and an optional search. Its response uses `i2p-design-search/1.0`. It creates no artifacts or revisions and never runs a CAD worker, uploads files or operates hardware.

## Define the problem

1. Resolve the G11 target, evidence and selection first. Keep the current source binding for archived observations. Start with the original proposal, kit or recipe and any requested study and design. Do not pass a run checkpoint or a review digest.
2. Omit search to receive SEARCH_INPUTS with the baseline diagnosis, available metrics, adjustable fields and locked parameter names. A failed nominal layout may still be adjustable. Resolve missing or structurally invalid inputs before relying on the comparison.
3. Supply search.source with the rationale for the alternatives, search.variables with the allowed values, search.bounds with inclusive hard limits and search.objectives in descending order of importance. A dimension marked USER_TARGET is locked. Only vary genuine design proposals. Keep externally established dimensions and specifications fixed, including those in sections that have no separate provenance field.
4. Include the original values in the review. The tool adds each original value to its axis automatically, even if omitted from values. To exclude an original value, add an explicit bound. No values are taken from image labels or defaults for hidden construction.

| Field | Required key | Meaning |
| --- | --- | --- |
| parameter_mm | Parameter name | Change an existing DESIGN_PROPOSAL dimension in a rigid proposal |
| core_x_mm, core_y_mm, core_z_mm | Kit section role or recipe component ID | Change a core span for every instance of that definition |
| radius_mm | Section role or component ID | Vary an existing profile radius |
| modules | Omit | Seat row count, 1 to 15 |
| strips | Omit | G9 strip count, 1 to 8 |
| warp_reduction, weft_reduction | Omit | G9 reduction fractions, 0 to 0.5 |
| relief_scale, crown_mm | Omit | Scale every original G9 relief pole, then add a common offset in mm to the four interior poles |

Relief scale defaults to one and crown offset to zero. Each proposal starts from the same original inputs. Pole offsets are control values, not point displacement measurements. The pressure curve, imposed indentation, material and layer records, cover limits and subdivision policy stay fixed. Changing geometry can still change the predicted reaction. Check the revised values and the original source statements together.

## Metrics and priority

Each bound needs a metric and at least one of min or max. Each objective needs a metric and a direction of min or max. Use up to 32 distinct bounds and 1 to 8 distinct priorities. A bound and an objective can use the same column.

- width_mm, depth_mm, height_mm and solids refer to the complete nominal G8 assembly when present, otherwise the G1 draft. A replacement surface does not update this envelope.
- changes counts variable values that differ from the baseline. v0 through v5 address the raw variables in the submitted order and retain their respective units.
- cells counts nominal G10 cells before clipping.
- blank_area_mm2 includes G9 rectangular strip allowances. warp_extension, weft_extension and excess are fractions. shear_deg is in degrees. Each is the maximum across all strips and sampled states.
- free_min_mm and free_max_mm describe sampled free thickness in the local G9 model. relief_change_mm is the largest absolute change to any of the 16 relief poles.

With a study, every eligible candidate must pass the original G9 sampled cover screen. Missing limits leave candidates unchecked and ineligible. A looser search bound cannot override the original screen. Failed geometry, unchecked covers and user-bound violations are retained for inspection. Review all warnings, including partial or unmapped role counts.

The registered `optimization.discrete_frontier` operation accepts 1 to 256 rows, each with a unique id and a map of finite numeric metrics, plus bounds and objectives. It compares the supplied values directly. First minimize or maximize the first priority. Break ties with the next priority, then input order. The Pareto set retains every feasible row for which no other row is at least as good on every priority and better on one. Equivalent rows remain tied. This operation can also be used directly with i2p_calculate.

## Iteration and handoff

The initial Cartesian grid allows 1 to 6 variables, 1 to 16 supplied values per variable and at most 96 combinations after deduplication and inclusion of originals. C000 is the baseline. Set refinements to 0 (default) for discrete choices. Setting 1 to 3 explicitly permits intermediate values on every continuous axis. Each round bisects the nearest tested intervals on both sides of the current best feasible point, one axis at a time with all other coordinates fixed. Modules and strips are never interpolated. At most 132 points are evaluated. The search stops if there is no feasible point or no new midpoint. This local procedure can miss improvements requiring simultaneous changes.

- NO_FEASIBLE_SAMPLE has no recommendation or handoff. Inspect outcomes, violations, missing inputs and failed strips. Revise the proposed alternatives or collect evidence. Do not silently relax user targets, loads or material limits.
- REVIEW_ALTERNATIVE reports the best candidate, ranked feasible IDs, the Pareto set, per-round history and the selected changes. NEED_TOOL retains the read-only comparison and identifies missing G11 tools. Preserve the original inputs, search and search_sha256.
- To inspect a different feasible point, repeat the same request with selection containing search_sha256 and candidate_id. The plugin recomputes the search and rejects stale or ineligible choices.
- Use next_call.arguments for i2p_design_plan. Compare the returned plan_sha256 before any separately reviewed G11 run. Keep each design's checkpoints separate. A hash establishes input consistency only.

### Example

This independent bench study seeks the widest row within a declared interval, then the fewest edited variables. The foam and dimensions are design assumptions.

```json
{
  "briefs":[{"id":"bench","name":"Modular study","roles":["seat","seat"],"item_count":1}],
  "target_id":"bench",
  "kit":{
    "source":"Equal modules for concept review",
    "modules":2,
    "materials":{"pad":{"kind":"FOAM","density_kg_m3":35,"color":"#D48373",
      "specification":"Nominal foam","source":"Design assumption"}},
    "sections":{"seat":{"core_mm":[600,650,400],"core_material":"pad",
      "profile":{"type":"pad","radius_mm":60},"build":"wrap","layers":[]}}
  },
  "search":{
    "source":"Explore a two or three module bench up to 1700 mm",
    "variables":[{"field":"modules","values":[3]},
                 {"field":"core_x_mm","key":"seat","values":[520,560]}],
    "bounds":[{"metric":"width_mm","min":1500,"max":1700}],
    "objectives":[{"metric":"width_mm","direction":"max"},{"metric":"changes","direction":"min"}],
    "refinements":0
  }
}
```

Expect six evaluations and two feasible choices. Three 560 mm modules give 1680 mm. The role-count warning remains for review. All outputs remain CONCEPT_ONLY with manufacturing HOLD, release NONE and machine execution DISABLED.
