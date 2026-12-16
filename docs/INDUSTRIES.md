# Engineering by industry

This is a standalone Core operator contract and a source for registered engineering models. The [desktop workflow](../README.md#start-a-design-project) exposes a smaller tool set. Confirm the active registry before using the operations below.

A new design consists of explicit parts and interfaces. The name of the object has no effect on geometry, solver selection or acceptance. Use the host to translate intent into parts, propose their arrangement and identify gaps. Preserve actual observations and the source of any proposed dimensions. A new product using existing operations needs no code change.

## One design record

1. Call `i2p_industry_plan` with `industry`, `source` and the relevant geometry below. For a selected archived subject also include `run_id`, `source_binding_sha256` and `target_id`. Independent inputs are design proposals. Supply an explicit source for each rule and demand. A source label records provenance and does not authenticate it.
2. Inspect the interfaces. Reuse a common `rule` and optionally set `overrides` keyed by connection ID. An override needs its own source. Supply simultaneous `loads`. Resolve open inputs or keep them visible for diagnosis.
3. After review repeat the exact inputs with `reviewed_plan_sha256` from the returned plan_sha256 in `i2p_industry_build`. A changed source, geometry, input or computed result invalidates the review. A failed or incomplete study can still be exported for diagnosis. File integrity and engineering status are independent.
4. Call `i2p_industry_check` with industry, review_id, review_sha256 and run_id if applicable. It verifies the receipt, all files, source and recomputed engineering record. Read `engineering_status` separately from candidate file status. A digest alone grants no approval.

The offline index and report.json carry the same five records. Each joint, demand, limit and operation points back to its subject. The report retains individual failures even when inputs are missing elsewhere.

| Record | Evidence |
| --- | --- |
| connections | Parts, method, nominal face and proposed center or paired stitch edges, joint limits and their sources |
| loads | Demand in N, starting part, ordered joints, traversed parts and declared support |
| tolerances | Nominal dimensions, independent deviations, range of differences, allowed interval and margin in mm |
| operations | Cut or prepare each part, join it after its prerequisites, finish and inspect. Each operation references its predecessors. |
| criteria | Actual value, limit, source and status, or specific missing input and next action |

## Panel

Supply a standalone G8 `recipe` with rigid bare box sections, materials and explicit instance placements. One origin and finished-face mates determine all positions. G16 also generates recipes from pools and attachment rules. Reuse the selected recipe directly. Each nominal contact becomes a proposed centered pin interface, J1, J2 and so on in contact order. Refresh the path references after editing the geometry. Inspect the joint map before reuse.

The rule fields are source, capacity_N, hole_mm, pin_mm, hole_pm_mm, pin_pm_mm, clearance_mm (two inclusive diametral bounds) and edge_margin_mm (minimum remaining edge distance). The edge calculation centers one maximum-size hole on the available rectangle. The build checks actual box contacts and generates the nominal unbored G8 STEP, GLB, layer and material schedules. Bore centers belong to the design record. Depth, tooling, joint strength and assembly access require separate verification.

For material and manufacturing analysis reuse recipe and catalog bindings with G17, pass the resulting BOM inputs and digest to G18, and preserve component solid IDs for G19. Use the verified G8 component ID and digest where a downstream tool accepts a component checkpoint. These additional studies are independent of the screening result.

## Plush

Supply 2–32 `pieces` with id, material and size_mm [width, height] on the finished stitch rectangle. Add positive allowance_mm to all four edges. The flat cut rectangle adds twice that allowance along each dimension. Each seam has an id and two edges, each with piece and edge (top, right, bottom or left). Pair each complete edge exactly once to a different piece. Specify opening_mm on one seam for turning and filling. The opening must leave a stitched segment. A connected edge graph and one opening are necessary checks, not proof of a valid sewn volume.

The rule fields are source, capacity_N, length_pm_mm per edge, max_mismatch_mm, min_allowance_mm and min_opening_mm. The SVG shows the cut outline, stitch rectangle and pairing IDs. Inspect the opening length in the operations record. Review grain, stretch, handedness, corner alignment, fill, access, test procedures and applicable safety requirements separately. The SVG is a flat design study. Existing independently authored pattern data can be paginated using `i2p_build_pattern` and an absolute pattern_file.

## Numerical contract

Each load specifies id, from, path (an ordered list of joint IDs), support, force_N and source. An example of the input shape is `{"id":"F1","from":"A","path":["J1"],"support":"B","force_N":50,"source":"Illustrative design assumption"}`. Supply each joint's effective capacity for its actual direction and use case. There are no built-in ratings. Declare split loads explicitly. Unloaded joints remain unresolved. Separate mutually exclusive cases into different studies.

The registered engineering.interface_envelope operation subtracts independent intervals [a,b] and [c,d] to obtain [a−d,b−c]. Compare the whole interval with the inclusive limits. Positive margin means excess fit latitude. The load screen sums simultaneous nonnegative scalar forces traversing a joint and compares the total with its declared capacity. Paths must be continuous and acyclic and end at their support. This does not solve force or moment equilibrium, redistribution, stability, fatigue or dynamics. Use G19–G25 where their modeling assumptions apply.

FAIL takes precedence over INCOMPLETE. PASS applies only to the stated checks. All outputs have production_release NONE and machine_execution DISABLED. Geometry-only views have no authority to claim these checks ran.

## Migration

The product registration list, product-specific forms, family layouts, generated kits and bundled sewing pattern are retired. G1 accepts custom definitions. G11 uses explicit proposals and recipes. G15 compares these via G12. G16 uses attachment rules. G17 accepts a recipe or a replayed selection. Existing archived revisions and calculation code required for historical verification remain separate from new creation. Public math discovery excludes 13 historical operations. Older reports and receipts are never rewritten. To update a previous design, reconstruct explicit parts and assumptions, then review the new record.
