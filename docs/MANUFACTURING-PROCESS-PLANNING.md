# Manufacturing process planning and machine constraints

This extension adds a reviewed, revision-bound manufacturing route for the first supported product profile: the frameless open equal-shelf cabinet. It translates the reviewed Product IR's panel inventory, declared material, nominal edge-band allowances and complete cylindrical-dowel joinery into required panel-cut, edge-band and drill-hole features. It then checks a finite operation-precedence graph against source-declared machine, tool and setup capability envelopes.

It is a process-route and declared-capability check, not CAM, machine programming, a live equipment connection, a safety assessment or manufacturing approval.

## 1. Supported operation scope

The current route models exactly three operation families:

- \`PANEL_CUT\`: one core-board blank per reviewed Product IR panel. The registered \`manufacturing.panel_blank\` calculation derives the core dimensions from finished panel dimensions and the four declared edge-band allowances.
- \`EDGE_BAND\`: one operation for each of the four panel edges whose reviewed band thickness is positive. The associated edge-band material must exist in the reviewed material BOM and be associated with the panel.
- \`DRILL_HOLE\`: one operation for every blind cylindrical hole in a reconstructed \`NOMINAL_CONNECTIONS_COMPLETE\` joinery model. Hole diameter, depth, panel association and local drilling axis come from the reviewed nominal joinery model, not from user-entered duplicate dimensions.

The first supported drilling features are the existing straight cylindrical dowel holes. Other connectors, pockets, grooves, rebates, saw reliefs, arbitrary CNC milling, doors/drawers, sanding and finishing are not inferred. A declared finishing-material category makes the process scenario INCOMPLETE because a finishing route is not implemented in this profile.

The process route does not replace the nesting/guillotine planner. A stock option is assigned to each panel blank so the saw's declared envelope, thickness, kerf and blank fit can be screened. This per-panel process check does not independently prove that all blanks share a feasible sheet cutting tree; use a separately validated cutting/nesting plan when available.

## 2. Revision-bound scenario

Use \`cabinet_manufacturing_process_json\` with a UTF-8 JSON document no larger than 1 MiB. Exact top-level fields:

- \`schema_version\`: \`i2p-cabinet-process/1.0\`
- \`revision_sha256\`: current reviewed Product IR digest
- \`units\`: \`mm\`
- \`scenario_authority\`: \`REVIEWED_MANUFACTURING_PROCESS_SCENARIO_NOT_MEASUREMENT\`
- \`review\`: \`{confirmed:true,user_answer:actual explicit review}\`
- \`panel_process_specs\`: exact Product IR part-ID map
- \`stock_options\`: 1–64 sourced stock records
- \`machine_profiles\`: 0–16 sourced machine profiles
- \`tools\`: 0–128 sourced tool profiles
- \`setups\`: 0–256 sourced part/machine setup records
- \`operations\`: 0–2048 sourced process operations

The external JSON parser rejects duplicate keys, non-finite values and numeric JSON tokens. Dimensions, limits, tool settings and tolerances are decimal strings. Booleans and identifiers retain their normal JSON types.

### Panel process specification

Each \`panel_process_specs[part_id]\` has exactly:

- \`stock_id\`: a selected stock record
- \`edge_band_mm\`: \`uMin\`, \`uMax\`, \`vMin\`, \`vMax\` decimal strings
- \`grain_axis\`: \`U\`, \`V\` or \`NONE\`
- \`allow_rotate\`: explicit boolean
- \`rotated\`: explicit selected orientation boolean; true is refused unless rotation is allowed
- \`source_locator\` and \`applicability\`: actual blank/grain/orientation evidence and its limits

The blank dimensions are calculated by the registered \`manufacturing.panel_blank\` algorithm:

\`blank_u = finished_u - uMin - uMax\`

\`blank_v = finished_v - vMin - vMax\`

If the panel is rotated by 90 degrees for the selected stock orientation, U/V blank dimensions and directional grain are swapped before saw-envelope checking. Edge-band feature lengths remain based on the reviewed panel-local finished dimensions.

A positive edge-band allowance requires the material plan's edge_band category to be DECLARED and a linear-metre BOM item associated with that panel. The report records the nominal required edge length; it does not prove the supplier quantity or banding quality.

### Stock option

Each stock record has exactly:

\`stock_id, material_id, thickness_mm, u_mm, v_mm, kerf_mm, trim_mm, grain_axis, source_locator, applicability\`

\`trim_mm\` has exactly \`uMin\`, \`uMax\`, \`vMin\`, \`vMax\`. The trimmed usable rectangle must remain positive. Stock material code and thickness must match the reviewed panel material. The selected panel blank must fit the trimmed stock rectangle. Grain is transformed for a selected 90-degree panel rotation; a directional panel on stock with unresolved grain returns INCOMPLETE, while a conflicting declared direction FAILS.

Stock inventory counts, price and full-sheet nesting are not part of this process contract. Do not treat a per-panel stock assignment as a complete stock purchasing or nesting solution.

## 3. Machine profile and capability declaration

Each machine profile has exactly:

\`machine_id, device_type, manufacturer, model, source, limits, process_capabilities, source_locator, applicability\`

Supported \`device_type\` values and the existing Image2Project hardware-catalog limit fields are:

| Machine type | Declared dimensional limits |
|---|---|
| \`panel_saw\` | max_sheet_u/v, min_part_u/v, min/max thickness, kerf |
| \`edge_bander\` | min_panel_u/v, min/max thickness, min/max band thickness |
| \`drilling_machine\` | max_panel_u/v, max panel thickness, min/max hole diameter |
| \`cnc_router\` | X/Y/Z travel, min/max tool diameter |

All machine limit values are decimal strings in mm. The \`source\` object has exactly \`type\`, \`reference\`, \`revision\`; source type is MANUFACTURER, OPERATOR_DECLARED or CALIBRATED. \`source_locator\` and \`applicability\` are retained separately for the process capability declaration. A source type or locator is not independently authenticated by the plugin.

\`process_capabilities\` has exactly:

- \`supported_operations\`: a unique list drawn from PANEL_CUT, EDGE_BAND and DRILL_HOLE
- \`workholding_methods\`: unique explicitly supported setup methods
- \`datum_schemes\`: unique explicitly supported datum schemes
- \`supported_axes\`: signed machine axes from +X, -X, +Y, -Y, +Z, -Z
- \`max_drilling_depth_mm\`: positive decimal string for drilling_machine/CNC, otherwise null

Drilling-capable profiles must declare at least one supported axis, DRILL_HOLE operation and maximum drilling depth. These additions describe a declared operation envelope; they do not establish machine calibration, live status, spindle performance or a safe workholding procedure.

## 4. Tooling and setup records

Each tool record has exactly:

\`tool_id, machine_id, kind, spec, source_locator, applicability\`

The supported tool types and exact specification fields are:

- \`SAW_BLADE\`: \`kerf_mm, max_cut_depth_mm\`
- \`EDGE_BAND_HEAD\`: \`min_band_mm, max_band_mm\`
- \`DRILL_BIT\` or \`ROUTER_BIT\`: \`diameter_mm, max_depth_mm\`

Tool and machine IDs must agree with each operation. Saw kerf must match both the selected stock kerf and machine profile kerf within the software's 1e-7 mm comparison. A drill/router tool diameter must match the nominal reviewed hole diameter within the same computational comparison; its maximum depth must cover the reviewed blind-hole depth.

Each setup has exactly:

\`setup_id, machine_id, part_id, datum_scheme, workholding_method, axis_map, source_locator, applicability\`

\`axis_map\` maps the part-local \`u,v,n\` axes to a unique signed permutation of machine \`+X/-X/+Y/-Y/+Z/-Z\`. The mapped hole direction must be among the machine's declared supported drilling axes. The machine must declare the selected datum scheme and workholding method. The setup record is a source-bound declaration, not a geometric fixture simulation.

## 5. Operations and precedence graph

Each operation has exactly:

\`operation_id, kind, part_id, feature_id, machine_id, setup_id, tool_id, predecessors, source_locator, applicability\`

The feature ID must identify exactly one derived required feature:

- \`blank:<part_id>\`
- \`edge:<part_id>:uMin\`, \`uMax\`, \`vMin\` or \`vMax\`
- the exact reviewed joinery \`hole_id\`

Each required feature must have exactly one operation. An operation cannot create an unreviewed feature. All predecessor IDs must exist, and the graph must be acyclic. A PANEL_CUT operation for the same part must be an explicit predecessor of every EDGE_BAND and DRILL_HOLE operation for that part. Other process precedence is explicitly supplied by the reviewed scenario rather than silently guessed.

The registered \`manufacturing.process_route_check\` algorithm applies a deterministic Kahn topological sort and returns a stable operation order. The order is a logical routing order only; no cycle-time, parallel-machine schedule or production calendar is inferred.

## 6. Declared machine-envelope checks

- Panel saw: selected gross stock U/V dimensions, trimmed blank fit, minimum blank dimensions, thickness range, machine kerf, blade kerf and blade cut-depth range; directional grain compatibility.
- Edge bander: panel minimum U/V dimensions, panel thickness range, band thickness range and band-head range.
- Drilling machine: panel U/V and thickness limits, hole diameter range, drilling depth, tool diameter/depth and signed machine drilling axis.
- CNC router: part extents mapped through the setup axis map to X/Y/Z travel, tool diameter range, drilling depth and signed supported drilling axis.

A violation returns FAIL with the operation and constraint. Missing required feature operations or missing machine/tool/setup profiles returns INCOMPLETE. A precedence cycle, unsupported machine type, tool mismatch, unsupported workholding/datum or exceeded declared envelope returns FAIL. A PASS means only that all represented features have a complete route within the supplied static profile limits.

## 7. Report and admission

The validator reconstructs the reviewed material plan, nominal joinery and (when present) the tolerance/fit model. It archives:

- \`inputs/external-manufacturing-process.json\`: exact original scenario bytes
- \`engineering/manufacturing-process-scenario.json\`: the reviewed scenario copied as an engineering input artifact; `reports/external-validation.json` contains the derived feature coverage, machine/tool/setup checks, operation order and blockers
- \`reports/external-validation.json\`: deterministic receipt validation report

Stage the actual JSON bytes under \`work/external\` and call \`i2p_external_artifact_import\` with the current revision, safe basename, exact SHA256 and real declared provenance. No print_scale, source_units, companion drawing or quality_reinspection. Recheck the receipt with \`i2p_provider_result\`. Product IR HEAD is unchanged; no new public tool or delivery channel is added.

## 8. Explicit non-goals and verification limits

The current route does not model fixture solids, clamp positions, fixture collision, operator reach, guarding, interlocks, dust extraction, blade/tool wear, spindle speed/feed, coolant, material-specific cutting parameters, actual cycle times, batch scheduling, CAM/postprocessor output, G-code, machine connectivity or machine commands. These remain NOT_RUN/DISABLED. Finishing and other machining are outside the first supported operation set.

The machine/tool/setup profile is an operator/manufacturer-declared input. A digital PASS does not verify the machine is installed, calibrated, connected, available or safe. It is not permission to manufacture.

Seventeen isolated mathematical process-route scenarios passed against the checker source with a controlled exact-field contract boundary. They cover operation-DAG ordering/cycle detection, required-feature coverage, saw kerf/depth/stock/blank limits, grain rotation, edge-bander thickness/size limits, drilling diameter/depth/axis, CNC travel-axis mapping, tool/setup mismatch, unsupported workholding/datums, missing profiles and precedence violations. These are deterministic software checks, not full installed host, live machine or physical process qualification.
