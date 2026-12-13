# Manufacturing process planning and machine constraints

This capability extends the first supported product profile, the frameless open equal-shelf cabinet. It converts a reviewed Product IR and material/joinery declarations into a bounded digital manufacturing route. The route combines independently verified multi-stock guillotine nesting, source-declared machine/tool/setup capability checks, operation precedence and a planar fixture-access exclusion screen.

It is an engineering planning draft. It is not CAM, G-code, a machine setup sheet, a 3D fixture simulation, a safety assessment or production approval.

## 1. Supported operations

The current operation set is deliberately limited to:

- `PANEL_CUT`: one derived core-board blank for every reviewed Product IR panel. Dimensions are recalculated through `manufacturing.panel_blank` from finished dimensions and four explicit edge-band allowances.
- `EDGE_BAND`: one operation for each positive reviewed U/V edge allowance. An associated linear-metre edge-band BOM item is required.
- `DRILL_HOLE`: one operation for every blind cylindrical dowel hole reconstructed from a complete reviewed joinery model.

Other connectors, arbitrary milling, pockets, grooves, rebates, sanding, coating/finishing, doors, drawers and irregular panel contours are not inferred. If finishing materials are declared, the scenario remains INCOMPLETE because a finishing route is not implemented.

## 2. Revision-bound scenario

Use `cabinet_manufacturing_process_json` through `i2p_external_artifact_import`. The outer UTF-8 JSON document is limited to 1 MiB. Duplicate keys, non-finite values and JSON numeric tokens are rejected. User-declared dimensions, limits, clearances and costs use decimal strings.

The exact top-level fields are:

- `schema_version`: `i2p-cabinet-process/1.0`
- `revision_sha256`: current reviewed Product IR digest
- `units`: `mm`
- `scenario_authority`: `REVIEWED_MANUFACTURING_PROCESS_SCENARIO_NOT_MEASUREMENT`
- `review`: `{confirmed:true,user_answer:actual explicit review}`
- `panel_process_specs`: exact map of every reviewed Product IR part ID
- `stock_options`: process machine stock profiles (1–64)
- `cutting_plan`: `{stock_options, sheets_json, currency_code}`
- `fixture_plan`: `{sheet_fixtures, panel_fixtures}`
- `machine_profiles`, `tools`, `setups`, `operations`

The `cutting_plan.stock_options` and `currency_code` are copied from the accepted `cabinet_cutting_optimization_json` result. `sheets_json` is a JSON-encoded string containing the accepted `cutting_plan.sheets` array. This bounded nested string preserves the optimizer's numeric cut-tree coordinates while the outer process contract retains strict decimal-string inputs. The validator parses the nested string with duplicate-key rejection and independently verifies every tree; it does not trust a previously reported utilization value.

## 3. Panel process specifications

Each `panel_process_specs[part_id]` has exactly:

- `stock_id`
- `edge_band_mm`: exactly `uMin`, `uMax`, `vMin`, `vMax` decimal strings
- `grain_axis`: `U`, `V` or `NONE`
- `allow_rotate`: explicit boolean
- `rotated`: explicit reviewed selected orientation
- `source_locator` and `applicability`

The registered `manufacturing.panel_blank` algorithm derives:

`blank_u = finished_u - uMin - uMax`

`blank_v = finished_v - vMin - vMax`

If `rotated=true`, U/V dimensions and directional grain are transformed once in the reviewed panel process declaration. The integrated nesting piece is then treated as already oriented and cannot be rotated a second time. The independently verified placement must use the same stock ID and the process stock's U/V dimensions, kerf and grain.

Every positive edge allowance creates an edge feature. The associated reviewed edge-band category must be DECLARED and a linear-metre BOM item must reference that panel.

## 4. Integrated multi-stock nesting

The nested `cutting_plan.stock_options` preserve the cutting optimizer's source-bound material, thickness, dimensions, trim, kerf, grain, stock/remnant type, inventory, price, currency and minimum remnant dimensions. The process route separately requires a machine-process stock profile for each selected panel stock.

The validator:

1. rebuilds the expected panel pieces from Product IR and `panel_process_specs`;
2. normalizes the cutting stock declarations against the reviewed material plan;
3. independently verifies the supplied sheet trees with `manufacturing.nesting_verify`;
4. checks exact piece inventory, material/thickness, piece dimensions, grain and stock availability;
5. checks each panel's selected stock ID and orientation against the process declaration;
6. reconciles stock dimensions, kerf and grain against the machine-process stock profile;
7. publishes piece placements, per-stock/per-material utilization, cut sequence, costs and candidate offcuts.

The cut sequence is a deterministic parent-before-child sequence of full-length guillotine cuts. It is not a machine-specific saw program. Candidate offcuts require physical inspection and remeasurement before reuse.

## 5. Machine, tool and setup profiles

The machine profile uses the same capability fields as the existing hardware catalog:

| Machine | Limits |
|---|---|
| `panel_saw` | max sheet U/V, min part U/V, min/max thickness, kerf |
| `edge_bander` | min panel U/V, min/max thickness, min/max band thickness |
| `drilling_machine` | max panel U/V/thickness, min/max hole diameter |
| `cnc_router` | X/Y/Z travel, min/max tool diameter |

Each profile includes manufacturer/model, source type/reference/revision, process capabilities, workholding methods, datum schemes, supported signed machine axes, maximum drilling depth where applicable, source locator and applicability. Sources may be MANUFACTURER, OPERATOR_DECLARED or CALIBRATED. The plugin preserves these declarations; it does not independently authenticate them or probe the machine.

Tool records bind a source-declared saw blade, edge-band head, drill bit or router bit to one machine. Setups bind one part and machine to a declared datum scheme, workholding method and signed local U/V/N-to-machine X/Y/Z axis permutation. The mapped drill direction must be supported by the machine profile.

## 6. Operation precedence

Each operation binds exactly one derived feature to a machine, tool and setup, with explicit predecessor IDs. Required features are one panel blank, each positive edge-band edge and each reviewed dowel hole. Every required feature needs exactly one operation. Unknown features, duplicate operations, missing predecessors and cycles are rejected or reported.

The registered `manufacturing.process_route_check` uses deterministic topological sorting. Panel cutting must be a predecessor of edge-banding and drilling on the same panel. Other dependencies are supplied by the reviewed scenario; the system does not guess a universal process sequence.

## 7. Fixture plan and planar access checks

The fixture plan has exactly two arrays:

- `sheet_fixtures`: one group per used sheet, keyed by string `sheet_id`, with `stock_id` and fixture records in gross-stock U/V coordinates;
- `panel_fixtures`: one group per panel, keyed by `part_id`, with panel U/V dimensions and fixture records in panel-local coordinates.

Each fixture has exactly `fixture_id`, `kind` (`CLAMP` or `SUPPORT`), `footprint`, `clearance_mm`, `source_locator` and `applicability`. Footprints contain `u_min_mm`, `u_max_mm`, `v_min_mm`, `v_max_mm`; coordinates and clearance are decimal strings in mm. Each used sheet and each panel must declare at least one clamp and one support footprint.

The registered `manufacturing.fixture_access_check` expands footprints by the declared clearance and checks:

- clamps against nested panel rectangles;
- clamps and supports against full-length guillotine kerf corridors;
- panel fixtures against the edge-band access strip for each processed edge;
- panel fixtures against each nominal dowel drill access circle.

A represented overlap returns FAIL. Missing fixture groups return INCOMPLETE. These are planar exclusion checks only.

## 8. Result and limitations

The accepted engineering report contains:

- independently reconstructed cutting metrics and placements;
- cut sequence and candidate remnants;
- machine/tool/setup declarations and per-operation checks;
- deterministic operation order;
- fixture-access issues and source declarations;
- blockers, warnings and validation scope.

The overall scenario status is FAIL if a represented hard constraint fails, INCOMPLETE if required inputs or evidence are missing, and PASS only if all represented process and planar fixture checks pass.

The fixture model does not cover 3D clamp bodies, fixture height, tool-holder swept volume, collision from above/below, clamp force, friction, vacuum integrity, support stiffness, panel deflection, edge-bander feed/pressure rollers, saw carriage/guard envelopes, operator reach, guarding or interlocks. It does not establish that a fixture can physically hold a sheet or panel.

The route does not generate CAM/G-code, simulate a postprocessor, estimate cycle time, connect to a machine or issue machine commands. Machine execution and production release remain DISABLED/NONE. A PASS is a conditional digital engineering check, not permission to manufacture.

See [integrated nesting and fixtures](INTEGRATED-NESTING-AND-FIXTURES.md), [cutting optimization](CUTTING-OPTIMIZATION.md) and [external artifact intake](EXTERNAL-ARTIFACT-INTAKE.md).
