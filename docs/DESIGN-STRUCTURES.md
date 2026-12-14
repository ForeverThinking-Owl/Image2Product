# Structure generation and search

Use i2p_design_structures with one selected target, pool.source, pool.materials, pool.parts and pool.rules. Each part supplies id, slot, optional role and a G8 section. Supply optional vary maps for core_x_mm, core_y_mm, core_z_mm or radius_mm. The original value stays in the search. Bind pinned slots to exact part IDs. Review missing roles, slots and excluded combinations before selection. Limit the search to 64 graphs and 256 alternatives.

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
