# Panel nesting, cutting optimization and material utilization

This manufacturing extension adds a reviewed, revision-bound board-cutting plan for the frameless open equal-shelf cabinet. It preserves the original single-stock `manufacturing.guillotine_plan` and `manufacturing.guillotine_verify` contracts and introduces a bounded multi-stock optimizer plus an independent verifier. The plan is a rectangular full-length guillotine cutting draft, not a globally optimal nesting solution, machine program, production order or safety approval.

## 1. Product IR to core-board blank

The input is the current reviewed Product IR with a complete `material_plan`. Each nominal panel must have an identified material code, grade/specification/source and thickness. Unresolved panel materials or unresolved additional-material categories block a complete cut plan.

The scenario supplies one `blank_rules` record for every nominal part:

- `edge_band_mm`: `uMin`, `uMax`, `vMin`, `vMax`, each a decimal string in mm.
- `grain_axis`: `U`, `V` or `NONE`, relative to the reviewed panel-local axes.
- `allow_rotate`: explicit boolean.
- `source_locator` and `applicability`: actual source and the conditions under which the blank/grain rule applies.

Core blank dimensions are derived by the registered `manufacturing.panel_blank` algorithm:

`blank_u = finished_u - uMin - uMax`

`blank_v = finished_v - vMin - vMax`

No host-supplied blank dimensions replace the reviewed Product IR calculation. The four edge-band thickness allowances must leave positive core dimensions. If any edge band is specified, the material plan must declare the edge-band category and an associated linear-metre BOM item for that panel. The report estimates required edge-band length per panel; it does not verify the supplier quantity or edge-banding process. An explicit no-edge-band declaration is required when the category is NONE.

Every panel becomes one unique rectangular piece, with its material code and exact material thickness. The first contract handles one blank per Product IR panel; arbitrary nested quantities, assemblies of repeated copies and irregular contours are outside scope.

## 2. Stock, grain, trim and kerf

The scenario supplies 1–12 stock options. Each option has:

- unique `stock_id`, `kind` (`NEW_STOCK` or `REMNANT`) and material code;
- thickness, U/V dimensions, four edge trims and saw kerf;
- sheet grain axis `U`, `V` or `NONE`;
- available sheet count, per-sheet cost and a currency code shared by the scenario;
- minimum U/V dimensions for reporting a candidate reusable offcut;
- actual `source_locator` and `applicability` for the stock, inventory, grain, dimensions and price basis.

Stock material code and thickness must match the reviewed panel material. The trimmed usable rectangle is the gross sheet less the four declared trim strips. A stock option's maximum sheets is bound to its declared availability.

New stock has a positive per-sheet price. A physical remnant option represents one individually inventoried sheet, has zero incremental cost in this job, and must have its own actual source and applicability record. Zero incremental cost does not mean the remnant had no historical purchase cost.

Piece grain is transformed by a 90-degree rotation: U becomes V and V becomes U. A directional piece can only be placed when its transformed grain axis matches the directional stock grain. `NONE` denotes an explicitly non-directional piece or stock. `allow_rotate=false` prohibits the rotated orientation regardless of fit. Grain direction is never inferred from material grade or nominal dimensions.

The existing full-length guillotine cut tree is retained. Each split consumes the declared saw kerf; the root rectangle already excludes stock trim. The tree therefore records the cut offsets and child regions needed for independent geometry and area verification. No arbitrary free-form nesting, non-guillotine toolpath or partial-length saw operation is supported.

## 3. Bounded multi-stock optimization

The registered `manufacturing.nesting_optimize` algorithm groups pieces by exact material and thickness. For each group it searches six deterministic piece orderings:

1. `AREA_DESC`
2. `LONG_SIDE_DESC`
3. `SHORT_SIDE_DESC`
4. `PERIMETER_DESC`
5. `U_DESC`
6. `V_DESC`

For each piece, the heuristic first considers all compatible free leaves in already opened sheets and selects a best-fit leaf by residual area and deterministic tie-breakers. If no opened leaf fits, it evaluates available new stock/remnant options by incremental sheet cost, gross stock area, usable area and residual waste. Each candidate respects grain, rotation, kerf, trim and per-option inventory.

The fixed lexicographic objective is:

`MIN_COST_THEN_NEW_SHEETS_THEN_TOTAL_SHEETS_THEN_WASTE_THEN_CUTS`

Waste for the objective includes nonrecoverable free area, kerf and trim. Candidate remnant area is reported separately rather than counted as unrecoverable waste. Search work is bounded by `max_search_evaluations` (1–100000). A feasible plan found before the budget expires is retained even if further strategies are not evaluated.

This is a multi-start greedy heuristic, not branch-and-bound, exhaustive cut-tree search or a proof of global optimality. A feasible plan is verified within the declared model. If the finite strategy family or search budget finds no plan, the report is INCOMPLETE; that is not proof that no other cut tree or general nesting solution exists.

## 4. Independent verification, cut sequence and utilization

The registered `manufacturing.nesting_verify` algorithm is separate from the optimizer. For every stock option used, it invokes the existing independent single-stock guillotine verifier and additionally checks:

- exact global piece inventory: each reviewed piece appears once and only once;
- material and thickness compatibility;
- rotation permission and transformed grain alignment;
- per-stock sheet availability;
- stock-specific trim and kerf geometry;
- cut-tree geometry and area conservation;
- deterministic depth-first cut sequence and candidate offcut rectangles.

Each cut record identifies sheet, stock option, U/V axis, kerf start/end, full cut span and parent rectangle. The order is tree preorder: a parent guillotine cut precedes any cut in its child region. This is a geometric cutting sequence, not a CNC/saw machine program. Machine-specific cut order, clamp placement, blade entry/exit, handling, operator safety and machine limits are NOT_RUN.

Area and utilization are reported per stock option and per material/thickness group:

- gross utilization = placed part area / gross stock area;
- usable utilization = placed part area / trimmed usable area;
- kerf area, trim area and remaining free area;
- candidate remnant area and offcut recovery rate;
- new-stock sheet count, remnant sheet count and incremental material cost.

The total utilization is a weighted area summary across the job; use the per-material group figures when comparing unlike materials or thicknesses. Material cost sums declared per-sheet prices for new stock and zero incremental cost for inventoried remnants. Taxes, delivery, labour, supplier minimum orders, disposal and edge-band cost are excluded.

A rectangular free leaf is reported as a candidate remnant only when it meets the declared minimum U/V dimensions. It retains stock grain and source provenance, but is not automatically added to inventory. Physical inspection, defect/edge assessment and remeasurement are required before it can be supplied as a new REMNANT stock option in a later job.

## 5. Mathematical interfaces

### `manufacturing.nesting_optimize`

Exact inputs:

- `stock_options`: 1–12 entries, each `{stock_id, kind, stock, grain_axis, available_sheets, cost_per_sheet, minimum_remnant_mm}`.
- `pieces`: 1–512 entries, each `{id, u_mm, v_mm, thickness_mm, material_id, allow_rotate, grain_axis}`.
- `currency_code`: uppercase three-letter currency code.
- `max_search_evaluations`: integer 1–100000.

Each embedded `stock` uses the existing single-stock schema: material_id, thickness_mm, u_mm, v_mm, kerf_mm, trim_mm (uMin/uMax/vMin/vMax) and max_sheets. `max_sheets` must equal `available_sheets`. A REMNANT has exactly one available sheet and zero incremental cost.

### `manufacturing.nesting_verify`

Exact inputs: `stock_options`, `pieces`, `sheets` and `currency_code`. It does not trust optimizer metrics or claimed utilization; it reconstructs the plan from the trees.

Limits are 512 pieces, 12 stock options, 1000 sheets per option, 8192 nodes per stock-specific verifier profile and 1 MiB for the reviewed engineering scenario. All geometry remains in mm; material cost is in the declared currency.

## 6. Revision-bound cabinet intake

Use `cabinet_cutting_optimization_json` with the exact top-level fields:

- `schema_version`: `i2p-cabinet-cutting/1.0`
- `revision_sha256`: current reviewed Product IR digest
- `units`: `mm`
- `scenario_authority`: `REVIEWED_MANUFACTURING_SCENARIO_NOT_MEASUREMENT`
- `review`: `{confirmed:true,user_answer:actual review}`
- `currency_code`: uppercase three-letter code
- `objective_policy`: `MIN_COST_THEN_NEW_SHEETS_THEN_TOTAL_SHEETS_THEN_WASTE_THEN_CUTS`
- `blank_rules`: exact panel-ID map described above
- `stock_options`: 1–12 sourced stock/remnant records described above, with decimal-string dimensions, costs and inventory
- `max_search_evaluations`: decimal integer string 1–100000

The intake requires the complete reviewed Product IR material plan. If material declarations, blank rules, a material/thickness stock group or stock inventory are incomplete, it records an INCOMPLETE engineering result rather than inventing a blank or stock. Invalid source identities, costs, grain, edge-band/BOM associations or dimensions are rejected.

Stage the actual UTF-8 JSON under `work/external` and call `i2p_external_artifact_import` with the current revision, safe basename, exact SHA256 and real declared provenance. No print_scale, source_units, companion drawing or quality_reinspection. The job archives `inputs/external-cutting-optimization.json` and `engineering/cutting-optimization-scenario.json`; `reports/external-validation.json` contains the derived blank schedule, stock/source records, independently verified cut plan, cut sequence, material utilization, costs and candidate remnants. Recheck with `i2p_provider_result`. No Product IR edit, new public tool, additional delivery channel or production-release status is created.

## 7. Verification and limits

The new nesting math was exercised in an isolated environment with a controlled guillotine verifier boundary. Tests covered baseline multi-stock planning, deterministic output, independent verification, tampered-tree rejection, grain-required rotation, grain mismatch, remnant preference and zero incremental cost, multiple material/thickness groups, cost selection, sheet inventory exhaustion, budget exhaustion, cut-sequence numbering, remnant grain and area conservation. The Product IR intake was exercised with controlled material-plan, blank algorithm, registry and execution boundaries for complete/incomplete material inventory, edge-band derivation/BOM association, stock-group gaps, new stock/remnants, grain constraints, revision/hash binding, duplicate JSON keys and budget exhaustion.

These isolated checks are not a full installed package or live host receipt test. Physical inventory/price evidence, actual grain identification, saw-specific sequencing, clamping, blade wear/kerf validation, edge-band application, machine/operator safety, non-guillotine/irregular nesting, remnants with nonrectangular geometry, supplier purchasing rules and production qualification remain open. The software reports ENGINEERING_DRAFT and production_release NONE.

## 8. Integration with manufacturing process planning

The accepted `cutting_plan.stock_options`, `cutting_plan.sheets` and `currency_code` are consumed by the combined `cabinet_manufacturing_process_json` scenario. The process validator rebuilds the expected panel blanks from the current Product IR and its process-specific blank rules, reconstructs the multi-stock options, independently verifies the supplied guillotine trees and binds every panel to its declared process stock. It rejects stock dimension, kerf or grain mismatches. The combined process scenario transports the sheet tree array in a bounded `sheets_json` string to preserve numeric cut-tree coordinates while the outer reviewed process contract retains decimal-string inputs. See [integrated nesting and fixtures](INTEGRATED-NESTING-AND-FIXTURES.md).
