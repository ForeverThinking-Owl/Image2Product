# Manufacturing preflight

Use `i2p_structure_preflight` after a [G5 review package](STRUCTURE-PACKAGE.md). It reads the original local snapshots, checks the project source and all three receipts, reconstructs the core and dowel geometry, and independently replays the stock cut trees. G4 results remain the recorded scenario results. This operation writes no files and never starts CAD, a controller or an inspection device.

## Progress from requirements to evidence

1. Supply `preview_id`, `receipt_sha256`, `study_id`, `study_sha256`, `package_id`, `package_sha256` and the original `run_id` if present. Omit profile and trial. Keep these same identifiers in every call.
2. Read `requirements`, `inherited_holds` and `unassessed`. Copy `template` into `profile`. Keep each original key and ordered contact. Leave unknown decisions null. Use actual supplier and setup records or clearly labelled planning assumptions. Never infer equipment capability, tolerance or lot data from the image.
3. Call again with the profile. Inspect setups, fixture_access, fit, hardware and trial separately. Save the exact profile and returned binding_sha256 with the inspection request. Use the returned hole mapping to locate fixture conflicts in G5 drawings.
4. Only compare actual external readings with the matching package and unchanged profile. Return the profile and trial together. Any change to the package, machine, setup, tolerance, lot or ordering of profile arrays requires a fresh binding. Keep measurements with their original specimen and acquisition records.

The CLI accepts `image2project call i2p_structure_preflight --input /absolute/path/request.json`. The MCP schema exposes the same fields. Ordinary dimensions and capacities are numbers in mm. Tolerance bounds, axis errors and readings are decimal strings in mm without exponents. All intervals are inclusive objects with lower_mm and upper_mm.

## Profile

Each sheet and face decision contains machine_id, source_locator, applicability, materials (supported G3 material codes), capacity_mm (three positive maximum workpiece extents in the specified order) and fixtures. State all constraints for the selected orientation. The screen never swaps axes to make a workpiece fit.

- **sheets** uses the string sheet IDs. Include form (PANEL or ROUND_BAR) and effective positive kerf_mm. Capacity covers full U, V and gauge. A round bar uses length, diameter, diameter. A kerf mismatch needs new stock planning. Zero-width cut corridors have no saw clearance model.
- **faces** uses the returned part and face keys. The two positive drawing axes start at the core minimum corner even for MAX entry. The third capacity is the core span normal to that face. Supply tools keyed by the exact dowel SKUs on the face.
- **fixtures** is a list of 2 to 16 entries per setup with at least one CLAMP and one SUPPORT. Each entry has fixture_id, kind, source_locator, applicability, clearance_mm and a footprint with u_min_mm, u_max_mm, v_min_mm and v_max_mm. Sheet clamps must avoid nested blanks. Clamps and supports must clear the saw corridors or projected drill envelopes. Checks use the registered [planar fixture method](INTEGRATED-NESTING-AND-FIXTURES.md). A footprint inside a rectangular datum does not establish contact on a curved or cut-away surface.
- **tools** requires tool_id, source_locator, diameter_mm (nominal single drill), usable_depth_mm, access_diameter_mm, bore_deviation, depth_deviation and axis_error_mm. Declare the full projected swept diameter including holder, approach and lateral uncertainty. It must cover the larger of the tool and maximum bore diameter plus twice the radial error. Reach must cover nominal and maximum process depth. The two signed process bands must fit inside the permitted side-specific bands. The sum of both radial error bounds must fit inside the declared relative offset budget.
- **contacts** uses the [parallel fixed-datum fit specification](TOLERANCE-FIT.md#scope-and-input-evidence) for every ordered dowel row. Each row has from, to and spec. Omit the optional cabinet size_inspection field. Axial spans use unbanded cores. One declaration applies to all pins in the row. Unknown specs stay null.
- **lots** requires one decision per used dowel SKU. Declare manufacturer, part_number, lot_id, source_locator, applicability, available (integer count), materials, diameter and length. The two intervals are absolute supplier dimensions. The screen compares quantity, assigned materials and both full intervals to the G3 allocation and G6 design bands. Other accessories remain unresolved.

## First article

Use the returned trial_targets_mm keys verbatim. There are six size targets per connector, covering pin diameter and length plus bore diameter and depth on both sides. Complete the fit declarations first. A trial carries binding_sha256, specimen_id, setup_id, source_locator, instrument_id, calibration_ref, applicability and readings. Identify one traceable specimen set and acquisition setup. Each reading contains value_mm and a justified positive error_bound_mm. Keep missing observations absent.

For a hypothetical target of 8.08 through 8.16 mm, a reading of 8.12 with a 0.01 mm bound lies inside. A reading of 8.16 with the same bound straddles the limit and gives INDETERMINATE. A reading of 8.20 gives FAIL. The comparison uses the registered decimal linear chain. It checks design size intervals only. Instrument calibration, provenance, lot identity, form, angular error and physical fit require independent verification. A digest binds supplied data without authenticating it.

## Decisions and limits

NEED_PROFILE returns the setup template. FAIL indicates a declared conflict. INDETERMINATE indicates a guarded measurement spanning a limit. INCOMPLETE retains missing decisions or readings. NEED_TRIAL identifies absent inspection evidence after the declared screens passed. REVIEW_REQUIRED still needs human review. The status covers G6 alone. Always report inherited holds, missing coverage and individual outcomes even when a higher-priority status is present.

All paths retain HOLD, CONCEPT_ONLY, production_release NONE and machine_execution DISABLED. No result authorizes trials or production. Trimming, contour machining, edge banding, actual clamping and support, tool motion in 3D, material behaviour, equipment safety, CAM, assembly and strength remain outside this screen. Resolve design failures upstream. A changed design needs its own G2 through G5 snapshots and fresh measurement evidence.
