# Design requirements and multi-objective decisions

G15 converts a structured brief into a bounded nominal comparison. The host interprets language, inspects evidence and records decisions. The plugin preserves the wording, normalizes explicit quantities, detects conflicts and evaluates supported criteria. All three tools use `i2p-design-requirements/1.0`. They are read-only and leave Product IR, local cases, CAD files and machine state unchanged.

## 1. Record requirements

Call `i2p_design_requirements` with one target_id and 1–48 requirements. Supply run_id and the current source_binding_sha256 together for an archived G11 subject. Each row needs a unique id (ASCII letter followed by up to 63 letters, digits or underscores), text in the original language, source, state and kind. State is CONFIRMED or PROPOSED. Only mark actual decisions as confirmed. A parent refers to a goal in the same list. Cycles and missing parents are rejected.

| Kind | Meaning and fields |
|---|---|
| goal | High-level intent. Optional topic suggests evidence tasks and metrics. Link explicit criteria through parent. |
| preference | Qualitative review item. Remains open during comparison. |
| unknown | Blocking question that must be resolved before comparison. Use this for missing mandatory evidence. |
| bound | Inclusive min, max or both on a metric. Optional parts supply a necessary minimum overall span. |
| fixed | One value as an equality. A fixed control cannot be varied. |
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

## 3. Compare and choose

Call `i2p_design_compare` with unchanged strategy inputs plus strategy_sha256. It recomputes the model and all candidates. Caller-supplied scores or CAD receipts are not accepted. Inspect each candidate's status and checks by requirement ID. PASS applies to a single limit. A failed geometry, cover or motion check still blocks the candidate. OBJECTIVE gives a comparison value. NOT_EVALUATED is never a pass.

The registered optimization.discrete_frontier ranks feasible rows lexicographically, using sample order for ties. Pareto alternatives can trade one objective against another. Tradeoffs compare each frontier member to selected. NO_FEASIBLE_SAMPLE yields no handoff and establishes no global impossibility. To select another feasible ID, replay with selection containing comparison_sha256 and candidate_id. This detects changes to the target, criteria, alternatives and evaluated results. Digests convey no authorization.

For G11, use next_call to replay the exact G12 selection and inspect its G11 plan before any separate CAD review. The same search can feed [G14 diagnostics](DESIGN-FEEDBACK.md). For panel projects, treat suggested_parameters as proposals. Only pass supported edits to i2p_project_continue against the current revision. Supply the actual intent and required evidence. No comparison writes a revision, accepts a candidate, approves manufacturing or operates a machine.
