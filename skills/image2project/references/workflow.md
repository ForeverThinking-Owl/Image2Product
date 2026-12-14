# Image2Project tool workflow (99 active tools)

The canonical workflow is bidirectional: recognize → authorized specialist shape candidate and early Web preview → solve and complete design ⇄ renewed recognition and professional execution ⇄ three final deliveries → optional hardware. User, model, software or hardware feedback can return to the affected stage. Query i2p_project_history and i2p_product_get; record feedback with i2p_iteration_feedback. Do not mix different revisions or execution batches.

## Product discovery before engineering

Use this read-only workflow when the host has partial evidence, several products share an image or the product profile is uncertain. These tools work without a specialist model. They never create a design revision or authorize a provider. A host with a known supported product can continue using its existing reference workflow.

1. Call `i2p_host_capabilities` with a `host` object. Declare `inspect_image`, `decompose_structure`, `ask_user` and `exchange_files` as true, false or null. Unknown values may be omitted. Repeat the relevant declaration on each call. The plugin remembers no session permissions.
2. Call `i2p_recognition_guide` with `host`, an optional `family` and, for an archived image, `run_id`. Inspect the available roles, links, questions and source. A guide reads the raster header and verifies the archived bytes. The host inspects the pixels.
3. Call `i2p_product_analysis` with `host` and 1–16 `subjects`. For a run, also supply `run_id` and the guide's `source.source_binding_sha256`. Refresh the guide after saving recognition or changing the selection. Use the saved subject IDs and respect the selection. Before recognition, local IDs are provisional. Never use scene-wide labels for a single selected item.
4. Keep the returned observations, hypotheses, unresolved roles, label issues and conflicts separate. Act on each subject's `next_action`. On a conflict, revisit the subject and resubmit the corrected observations. For a partial host, ask only about missing facts. For an unsupported family, present the candidate structure and unresolved work. Do not call cabinet tools by default.
5. For a supported reference use actual observations with `i2p_furniture_reference` when directed. Collect any missing image or motion evidence first. Keep the existing recognition, explicit subject selection, nominal review, provider consent and delivery checks. A candidate never grants permission to execute CAD.

A text-only host can try the following call to `i2p_product_analysis` when the user reports a round tabletop and legs. Omit any claim the user did not make.

```json
{
  "host": {"inspect_image": false, "ask_user": true},
  "subjects": [{
    "id": "item-1", "name": "Round table",
    "parts": [
      {"id": "top", "role": "tabletop", "state": "USER_REPORTED"},
      {"id": "legs", "role": "leg", "state": "USER_REPORTED"}
    ],
    "relations": [
      {"from": "top", "relation": "supported_by", "to": "legs", "state": "INFERRED"}
    ],
    "labels": [{"text": "130*75", "unit": "unknown", "state": "USER_REPORTED"}]
  }]
}
```

The analysis keeps the printed size unresolved and proposes possible structures. A visible leg alone cannot establish a complete support count. The five discovery families share one vocabulary and rule engine. Only the open cabinet and rotating shelf have engineering profiles.

## Engineering optimization

Use G22 solve inputs plus solution_sha256, optional complete G23 evidence, G24 criteria and cases, and a sourced space in i2p_engineering_plan. Require axis-aligned box solids and bonded interfaces. Preserve support intent, loads, stress ceilings and temperature endpoints. Inspect critical locations and verify that candidate box edits are within the intended scope. Review the assumed costs, admissible variables and ordered objectives.

Repeat with engineering_sha256 in i2p_engineering_search. Explain why candidates are excluded. Report the adverse sampled metrics and tradeoffs for the eligible Pareto set. Never relax a threshold to manufacture a winner. Repeat with reviewed_search_sha256 and an actual Pareto candidate_id in i2p_engineering_select. Its verification_inputs can replay G24. Decode the returned STEP by its digest or preserve the original verified checkpoint. Use remember=true only for an authorized local G13 write. A prior case_sha256 identifies an optional historical proposal and does not bypass current checks. See docs/ENGINEERING-OPTIMIZATION.md.

## Numerical verification

After the assembly contact or dynamics workflow, repeat the complete G22 solve request with solution_sha256 and a sourced criteria object in i2p_verification_plan. For modal or forced studies also supply mode_count with modes_sha256, and excitation with response_sha256 when applicable. Inspect selected intervals and their ranking factors. Reuse the exact inputs and add plan_sha256 in i2p_verification_refine. Review each comparison, unmatched modes, mesh limits and inherited findings. A global plane can affect several parts.

Repeat with refinement_sha256 and one to four sourced cases in i2p_verification_assess. Specify material, interface and force multipliers without changing acceptance limits. Report the nominal and sampled ranges, grade, actions and unresolved evidence. Recompute downstream pins whenever an input changes. Follow review_routes manually with the host. No result authorizes a design change, real loading or manufacturing. See docs/VERIFICATION.md.

## Dynamics

Start with the contact workflow below. Require a single solid or exclusively BOND interfaces, zero support motions and a balanced static solution. Repeat the solve inputs with solution_sha256 and mode_count (1 to 12) in i2p_dynamics_modes. Inspect mass, frequency, relative shapes, equilibrium and mesh sensitivity. Repeat with modes_sha256 and excitation in i2p_dynamics_response. Supply a source, modal damping, signed face force totals in N, independent frequency and cycle blocks, optional half-sine timing in seconds, explicit acceleration, first-frequency and damage limits, and one sourced stress-amplitude curve or null per body. Never count a pulse as a fatigue block. Inspect missed-peak risk and unresolved mean-stress or curve coverage.

Repeat with response_sha256 and up to three documented alternatives in i2p_dynamics_compare. Only vary damping and bond stiffness. Review the static checks, envelopes and fatigue findings before any independent design revision. A ranking is conditional on the supplied samples. See docs/DYNAMICS.md.

## Assembly contact

Use i2p_contact_mesh with source, grid and either a verified standalone component checkpoint or step_base64 and step_sha256. Preserve exact bytes. Identify the bodies from their bounds, inspect face_areas_mm2 and candidate interfaces and check for missed features. This is an offline concept study. Never treat it as an approved external artifact intake.

Repeat with mesh_sha256 and scenario in i2p_contact_solve. Supply numeric quantities, sourced isotropic properties, prescribed translations and force totals on named extreme faces. Declare every interface. CONTACT and BOND use per-area stiffness and traction limits. SCREW and DOWEL use point stiffness and force limits at exact paired nodes. Never invent connector ratings or infer friction from material names. Check equilibrium, opening, slip, penetration, missing bearing, interface utilization and stress peaks separately.

Repeat the solve inputs with solution_sha256 and refinement containing source, added planes_mm and max_change in i2p_contact_refine. A change of contact inventory requires a fresh review. Compare the original and refined fields under unchanged loads. Report voxel, restraint and convergence limitations. No equipment control, physical rating or automatic revision.

## Member simulation

Repeat G20 check arguments with check_sha256 and analysis in i2p_simulation_model. Preserve any original archive and component checkpoint bindings. Supply part_id, case_id, source, poisson_ratio, three integer divisions, limits and explicit thermal and isolated values or null. BEAM_X and COLUMN_Z use G20 loading and properties. A RIGID box needs an independent fixed-base scenario with sourced modulus and top force. Do not infer isotropy, allowables or thermal conditions.

Repeat with simulation_sha256 in i2p_simulation_solve. Inspect both grids, moment and force residuals, temperature balance, analytical difference, local_status and overall status. State the model scope, axes, amplification and field units when showing plots_svg. For a simple beam, repeat with solution_sha256 and alternatives containing source and 1–6 thickness_mm strings in i2p_simulation_optimize. Rebuild G16–G20 separately before acting on a thickness proposal. Never treat a mesh check as proof of convergence, a physical rating or an approval.

## Component mechanics

Repeat G19 design arguments with design_sha256 in i2p_mechanics_model. Preserve the original study, root archive binding and any component checkpoint. Inspect issues, floor_parts, fixed_points_mm and scenario_template. Never infer hidden supports from anchor_part_id. Use sourced decimal strings, global XYZ in mm and forces in N.

Pass the same arguments, mechanics_sha256 and scenario to i2p_mechanics_check. Declare each uniform box as RIGID (no member strength), BEAM_X or COLUMN_Z. Reuse G17 density with "G17". Source every mass, hardware allocation, interface, limit and load case. Use null for unresolved member, hardware, transfer or capacity. Only REST may take compression alone. Give every part a UDL total including zeros. Null reactions request a unique vertical solution. Lateral loads require an independent full ledger. Inspect stability even when reactions are indeterminate. Report rigid_only, pending_cases, individual findings and HOLD.

For automatic vertical cases call i2p_mechanics_feedback with the same check inputs, check_sha256 and search containing source and positions_mm keyed by support ID. Review at most 32 combinations. Replay the proposed scenario before any separate design change. Never weaken demand, change an allowable or treat a static witness as tested performance. Keep the reviewed cabinet intake separate.

## Component assembly planning

Repeat the original G18 study and route_sha256 with anchor_part_id in i2p_assembly_model. Preserve archived bindings at the root. Only independent parts need placements keyed by part ID with origin_mm and axes. Review the returned contact IDs, separated interfaces, supported methods and hardware choices. Contact alone cannot establish a connector.

Repeat model inputs with model_sha256 and decisions keyed by contact ID in i2p_assembly_design. Each decision needs method, source and applicable dimensions. Keep open contacts null. Review stock compatibility, quantity, joint margins and any conflicting G18 joins. Replan upstream if the source design changes.

Repeat the design inputs with design_sha256 and scenario in i2p_assembly_check. Supply sourced initial translations, a fixed anchor, workspace, explicit fixtures, tool access targets, precedence, policy and budget. Use decimal strings for motion geometry. Inspect endpoint and segment conflicts, search status, provisional contacts, exploded_svg and numbered steps. Reverse translations alone cannot authorize disassembly. Never substitute a nominal witness for reviewed Product IR or physical tests.

## Process planning

Use i2p_process_catalog for forms, operations and feature dimensions. Supply i2p_process_plan with the original G17 BOM arguments under bom and the returned bom_sha256 beside it. Keep checkpoint inside bom and archived run_id and source_binding_sha256 at the tool root. Alternatively use independent parts with id, material_id, form, ordered size_mm and source, plus assembly_mm for multiple parts. Declare any features with id, kind, part_id, source and values. Joining needs mate_id and span_mm. Supply all four edge builds per compensated rectangular panel. Inspect assumptions, operation IDs, part routes and gaps. Set any tolerances_mm and extra precedence pairs before final planning.

Call i2p_process_check with study containing the plan inputs, route_sha256, profiles and optional assignments and costing. Repeat archived bindings at the root. Use one declared machine, tool, setup, source, compatible material list and capacity per profile. Include limits for every applicable feature dimension. Inspect failed and missing fields and unpriced lines. Review alternatives before editing locked assignments. Replan after a design or feature change. Keep nominal estimates separate from actual machining time, physical setup verification and reviewed manufacturing evidence.

## Supply knowledge

Call i2p_supply_catalog with optional kind, query, sourced records and dated offers. Inspect units, model, variant, source location, date and applicability. Repeat records and offers unchanged with catalog_sha256 for both later tools. Preserve original evidence. Do not put credentials or unauthorized quotes in requests.

Call i2p_supply_select with kind, family, optional interface, grade and criteria keyed by property name with equal or min and max. Use baseline_id for same-family alternatives. Use mating_material_id to require a listed compatibility declaration. For price comparison supply market with as_of, region and currency and demand with unit and decimal-string quantity. Inspect rejected and unknown records. Obtain review before changing the design. For G16, add an explicit color to an eligible component_materials entry before building a pool.

Call i2p_supply_bom with cabinet parameters and panels keyed by every nominal part ID, or with selection containing the original G16 select inputs and bindings keyed by all used material codes. Map each key to a record ID or null. Keep run_id and source_binding_sha256 at the outer level. Optional checkpoint holds component_id and component_sha256 from that exact G11 plan. Accessories need id, record_id, quantity and part_ids. Use market for a declared-quantity price comparison. Review gaps, unverified_accessories and remaining material categories. Pack usage cannot establish cutting yield. Keep pivot fit, drilling and production checks separate.

## Structure generation and search

Call i2p_design_structures with one G11 target_id and briefs or subjects. Keep archived source bindings on every call. Inspect templates, required roles and the route. Cabinet and rotating shelf targets stay on their existing profile routes. Supply pool with source, G8 materials and parts. Each part needs id, slot and a G8 section. Multiple options in the same slot are alternatives. Repeat a slot to reuse the same section. Optional vary lists proposed core_x_mm, core_y_mm, core_z_mm or radius_mm values. Pin required original definitions with pool.pinned mapping slot to part ID.

For tables supply tabletop plus leg, pedestal, optional base or both rail_x and rail_y. For seating supply seat, optional backrest and armrest, plus pool.modules as an array of proposed counts. For beds supply deck and optional mattress and headboard. To search a custom design use pool.rules with a root slot and ordered steps. Each step gives id, slot, anchors selected from root or preceding IDs, and faces chosen from above, below, left, right, front and back. Supply a known role for each custom slot. Review added roles and all excluded layouts. Reduce the domain when it exceeds 64 custom graphs or 256 combinations.

Repeat the structure inputs with structures_sha256, original G15 requirements and requirements_sha256 in i2p_design_search. Check by_layout, candidates, unresolved items, hard failures, ranked IDs and Pareto tradeoffs. Repeat with search_sha256 and one feasible candidate_id in i2p_design_select. Use its exact i2p_design_plan handoff and inspect the matching plan_sha256 before separate review. Never infer load capacity, comfort or production clearance from nominal face contacts. These three tools do not generate CAD or write revisions.

## Design requirements

Interpret the brief on the host. For i2p_design_requirements supply target_id and 1 to 48 requirements. Each entry needs a unique short identifier id, text, source, state (CONFIRMED or PROPOSED) and kind. Keep original units and evidence. Use goal or preference with topic for qualitative needs, unknown for a blocking gap, and parent to link a child to a goal. Use bound with min or max, fixed with value, or objective with direction min or max and a unique priority from 1 to 8. Quantitative entries require metric and unit. For summed serial dimensions, explicitly declare parts with label, count, minimum and unit. Never assume comfort, cost or transport feasibility from an envelope. Optional previous is the prior requirements list for change review.

Resolve conflicts and pending decisions. Repeat the original target and requirements with requirements_sha256 in i2p_design_strategy. Preserve run_id and source_binding_sha256 on archived G11 routes. Add the G11 design and rationale with proposed G12 variables. Bind individual axes by metric control plus field and applicable key. Set sample_limits only to explicitly sample declared axis endpoints. Alternatively use an independent profile with profile_id, parameters and optional choices by field. Add a rationale for variations. Keep sourced values fixed. Never mix the two routes.

Review the mapping, baseline and unmet goals. Repeat the strategy inputs with strategy_sha256 in i2p_design_compare. Inspect per-requirement checks, warnings, ranked IDs, pareto, tradeoffs and unresolved items. To select another feasible row replay with selection containing comparison_sha256 and candidate_id. Use the returned G12 handoff to reproduce the alternative, or review profile suggestions with i2p_furniture_parameters in the correct project. No feasible sample does not establish general infeasibility. A digest cannot grant approval. Recompute after edits. No tool in this stage writes CAD or Product IR.

## Design feedback

Use i2p_design_feedback with the current G11 inputs. Omit search for findings and adjustable controls. Supply a G12 search to test corrections under unchanged requirements. Only REVIEW_CORRECTION offers an execution digest. Review before, after, changes, revert_checks and residual warnings. Inspect corrected_plan.arguments with i2p_design_plan and compare plan_sha256. Never infer approval from a digest.

After actual review call i2p_design_correct with the original diagnosis inputs and reviewed_feedback_sha256. Omit resume to generate fresh CAD or supply only verified corrected receipt pairs. Set remember to true only for deliberate local G13 capture. On CAD_STOPPED inspect failed_step and failed_phase. On CAPTURE_FAILED retain the verified resume for retry. Never change evidence to force success. A verified concept leaves manufacturing on hold.

## Design experience

Call i2p_design_knowledge without inputs for the engineering guide, or with a selected G11 target and design for related cases. Review the match, differences, historical failures and evidence level. Share a runs root only within the same trusted workspace.

For deliberate local capture use i2p_design_remember with the original G12 inputs, search_sha256 and any selection. Include resume only for a complete existing G11 checkpoint on the same plan. Saving replays the search and verifies supplied CAD without generating missing stages. Cases retain engineering values and identifiers. CAD_CHECKED_AT_CAPTURE is historical. Failed searches remain advisory.

Use i2p_design_reuse with one case_sha256 and a new target's G12 inputs including the explicit search. Keep user targets and material limits fixed. The plugin rechecks admitted values on a reduced grid and expands to the full search for a local surface across structures or when no edited point passes. Compare the full target grid separately if necessary. Replan next_call.arguments and verify search_result.plan_sha256 before design review. To save the new result repeat the new inputs with search_result.search and search_result.search_sha256. Never reuse old approvals, loads or receipts. See docs/DESIGN-EXPERIENCE.md.

## Design optimization

Call i2p_design_optimize on the original G11 planning input without search to inspect the baseline, locked parameters and adjustable fields. Keep the actual source and host evidence. Supply search with source, variables, bounds and ordered objectives. Only vary proposed dimensions or section, module, cover and relief options. Use field and optional key from the discovery output and specify values. Each bound names a metric and min or max or both. Each objective names a metric and direction min or max. Variable metrics v0 through v5 follow input order. The grid includes all originals and permits at most 96 combinations. Omit refinements for discrete choices. Up to three rounds may interpolate every continuous variable.

Review violations, cover diagnostics, role warnings and tradeoffs. No feasible sample does not prove impossibility. Never weaken established constraints to force an answer. Repeat with selection containing search_sha256 and a feasible candidate_id to compare another design. Pass next_call.arguments to i2p_design_plan and compare plan_sha256. Only use i2p_design_run after review. Report sampled scope and manufacturing HOLD. See docs/DESIGN-OPTIMIZATION.md.

## Design orchestration

Use i2p_design_plan with current host capabilities, available_tools and G0 subjects or independent G7 briefs. Resolve conflicts and grouped products first. Keep cabinet and rotating shelf profile checks separate. Repeat with target_id. Compare leading alternatives, distinguishing roles, reported links, unresolved roles and questions. Preserve ties. Never parse labels into nominal targets.

Use proposal for rigid G1 geometry, optionally followed by a G8 recipe. An empty proposal requests the missing parameters or a layout choice. For an independent layered concept use recipe or kit. An empty kit reports the missing inputs. Supply a rationale in source, materials and role-keyed G8 sections. Use seat with explicit modules and optional backrest and paired armrest, deck with optional mattress and headboard, or tabletop with leg for four corners or pedestal and optional base. Use explicit recipes for other placements. Optionally supply study for a foam_id and design for an eligible target_id, using the same member when combined. Review role counts, assumptions, warnings, limits and pending CAD checks.

On REVIEW_PLAN repeat the original inputs with reviewed_plan_sha256 in i2p_design_run after design review. The digest alone grants no permission. Use stop_after for structure, component, surface or topology when present. Keep the full resume object and repeat with the original inputs and digest to verify the completed prefix and continue. A complete replay only checks files. Report STOPPED, failed_step and the verified prefix on failure. Preserve all warnings even on CANDIDATES_VERIFIED. Use rigid_handoff for the rigid parent alone. No automatic process, approval or device action follows.

## Structure workflow

Use i2p_structure_workflow with current host capabilities and the available tool names. Supply G0 subjects with their original binding or independent briefs with id, name, proposed roles, item_count and optional unverified notes. Never recast an unavailable image as a user statement. Review routes, separate grouped products, respect unsupported scopes and keep bed studies limited to rigid frames.

Select one target_id and propose a layout. Supply the missing parameters with explicit reasons. Review next_call.arguments and fill every named field before the host executes a tool. NEED_TOOL means the session lacks the proposed tool. Do not infer permission from availability.

To resume, send target_id, the original run_id when present and resume with the cumulative CAD, study and package identifier/digest pairs. Reuse resume_request in the same workspace and refresh session capabilities. Supply a scenario only at the study stage, and profile or trial only at the package stage. Keep failed and incomplete checks visible. See docs/STRUCTURE-WORKFLOW.md.

## Component assemblies

Call i2p_component_assembly without a recipe for shapes and a template. For a G2 base keep preview_id, receipt_sha256 and its run_id if any. Otherwise start an independent design without these fields. Declare all materials with provenance and nominal density, each component core and ordered layers, and every instance with a finished-face mate. Keep assumptions distinct from observations. Read checks_pending and review placements. Reuse the same recipe and parent pins with i2p_component_cad to create a separate local concept. Use i2p_component_cad_check with component_id, component_sha256 and the original run_id if any. Inspect report.json, layers.csv, materials.csv, STEP and the interactive layer view. No drape, fit, strength, manufacturing or machine authority. See docs/COMPONENT-ASSEMBLY.md.

## Soft surfaces

Call i2p_surface_study with G8 component_id, component_sha256 and the same run_id if present to list foam members. Use study.foam_id with those pins, or study.size_mm alone for an independent proposal. Supply source, a 4 by 4 relief_mm control net and a cover declaration with provenance, reduction and allowance. Omit limits or compression when data is unavailable. Never infer a response curve from density. Inspect both pattern and response. After proposal review use i2p_surface_cad with the same arguments, then i2p_surface_cad_check with surface_id, surface_sha256 and the original run_id if any. Report pattern_status, exceeded and response_status. This local rectangular study cannot inherit G8 geometry or approval. See docs/SOFT-SURFACE.md.

## Topology

Call i2p_topology_plan with component_id, component_sha256 and the original run_id if present. Inspect product.nodes, targets, contacts and repeated groups. Select one eligible layer. Supply design with target_id, source and an explicit policy. Use the reference thickness, a joined heights_mm net, or matching G9 surface_id and surface_sha256 with design.state. Review cells and pending checks before i2p_topology_cad. Verify with i2p_topology_cad_check using topology_id, topology_sha256 and the original run_id when applicable. Inspect topology.json, original_pattern_status and parent_mates. Never transfer G9 pressure or fabric checks to the trimmed shape. See docs/TOPOLOGY.md.

## Structure drafts

Call i2p_structure_draft with just a layout name (panel_on_posts, panel_on_pedestal or deck_on_frame). Read missing and the editable definition. To change the topology pass layout "custom" with the edited definition. Add parameters as a map, for example `{"width":{"value_mm":1500,"basis":"DESIGN_PROPOSAL","reason":"Compare a wider surface"}}`. Use USER_TARGET only for actual user constraints. Keep unresolved values absent and preserve confirmed inputs. Submit the entire updated map on each call.

For a subject from i2p_product_analysis, inspect draft_layouts. Supply one original evidence object as subject, repeat host and include run_id and the current guide source_binding_sha256 when using the archive. Compare reported minima with proposed quantities. A missing direct role, an unconfirmed label or a hidden joint remains unresolved.

Definitions contain members, connections and clearances. Size and offset are X/Y/Z arrays of signed sums of named dimensions or "0". Align each axis with min, center, max, before or after relative to the envelope or a member. Use supported_by from upper to lower member or attached_to across contacting faces. Check directed clearances from the first high face to the second low face.

NEED_PARAMETERS requests missing inputs. REVISE requires geometry changes. REVIEW_CONTACTS reports unaccounted face contacts. READY_FOR_REVIEW invites concept review only. Never submit this nominal schedule for machining. Use the registered engineering profile for actual execution.

## Structure CAD

When a local CAD study is requested, call i2p_structure_cad with the full original i2p_structure_draft arguments. The tool recalculates the draft and requires READY_FOR_REVIEW. Repeat the original subject, host, run_id and current source_binding_sha256 for a run. Use an independent proposal for a standalone design. Never submit a draft response as trusted geometry.

Optional profiles map member IDs to local XY outlines extruded along Z. Default box. Use {"type":"cylinder"} for a square footprint, {"type":"rounded_rectangle","radius_mm":30} for vertical corner fillets, or {"type":"polygon","points_mm":[[0,0],[400,0],[400,240],[0,200]]} for a simple outline spanning its entire 400 by 240 mm envelope. After changing a profile recheck all contacts. A missing interface requires a revised proposal.

Keep the returned preview_id and receipt_sha256. Call i2p_structure_cad_check with both values and the original run_id if present. Open index.html offline to inspect the actual GLB, isolate members and separate them. Use assembly.step for solid review and exploded.svg for the drawing. Report candidate status, assumptions and limitations. No machine execution, physical qualification, final provider job or revision is implied.

## Materials and joints

Call i2p_structure_process with the verified preview_id, receipt_sha256 and original run_id when present. Start without plan. Preserve every member ID and ordered contact in the returned template. Ask for missing specifications or label design assumptions. Never infer a connector from contact.

Assign PANEL or ROUND_BAR stock, gauge, density, grain, trim per side and explicit edges. Use uMin, uMax, vMin, vMax for boxes or perimeter for round or rounded panels. Declare hardware quantities and member IDs. ACCESSORY is inventory only. CYLINDRICAL_DOWEL requires declared compatible materials, embedding, axial clearance, bottom, edge and between-hole limits. Use positive decimal strings for connector and row lengths. Each DOWEL_ROW uses all placement fields. NO_CONNECTOR and UNRESOLVED use only from, to, state and note.

Resolve REVISE_PLAN before sharing files. For READY_FOR_REVIEW repeat the original pins plus study_id and study_sha256 with i2p_structure_process_check. Review drilled-cores.step and CSV schedules separately from the unchanged finished assembly. Report unmodelled accessories, uncertainties and missing physical checks. Never present a study as a production job.

## Verify a structure study

Use i2p_structure_verify with preview_id, receipt_sha256, study_id, study_sha256 and the original run_id if present. Omit scenario to retrieve member and connector IDs and a template. This tool is read-only. Use decimal strings in mm, N and m/s². Declare scenario assumptions explicitly.

- For assembly specify one fixed anchor at zero, every other initial translation, workspace lower and upper points, DIRECT_ONLY or DIRECT_AND_AXIS_ORDER and a search budget of "1" to "128". Treat a witness as a staged translation path starting with from-side pins. Report any initial pin contacts, unknown tool access and ideal zero clearance. A bounded search without a witness leaves feasibility open.
- For stability declare a source, gravity, a positive margin, distinct support points on the actual floor cores and named load cases. Use an empty point_loads array for gravity alone. The worker rechecks drilled STEP cores and measures homogeneous volume centroids. Accessories, pins and edge mass are excluded.
- For optional resistance declare sourced allowable limits per dowel code and per support. Give each case either a full force ledger or null for a unique vertical solve. Never average redundant reactions. Missing limits, horizontal forces without a ledger and nonunique reactions leave capacity unresolved.

Report assembly, each tipping margin and each load path separately. REVIEW_REQUIRED and individual PASS values grant no load rating, machining permission or physical qualification.

## Prepare a manufacturing review

Use i2p_structure_package with the pinned preview_id, receipt_sha256, study_id, study_sha256 and original run_id when present. Omit both stock and scenario to obtain NEED_STOCK. Retain exact material codes and panel IDs. Specify inventory, gauge, grain, trim, kerf, unit price and source. Use U for bar length, V for diameter and U grain on bars. Give allow_rotate explicitly for each panel only. Use a positive decimal price string for NEW_STOCK or one zero-cost REMNANT.

Submit stock with the full G4 assembly and stability scenario and optional resistance. REVISE_STOCK has no package. A feasible layout still requires review. Read holds, assembly, load cases and assumptions before sharing. Use the standalone index.html and review.zip. Keep package_id and package_sha256 and check all six pins with i2p_structure_package_check before reuse. A file match grants no permission to manufacture.

The DXF profile shows the unbanded core. Each separate bore face uses the same positive assembly axes measured from the core minimum. MIN bores enter in the positive direction and MAX bores in the negative direction. Read the depth and original hole ID from drawing-index.csv. Never treat DATUM rectangles as profiles. BOM cost covers raw panels and bars only. No CAM, machine capability, tool clearance, fixture, tolerance or physical approval is provided.

## Manufacturing preflight

Call i2p_structure_preflight with the six G2 through G5 identifiers and original run_id when present. Omit profile and trial for requirements. Copy template to profile. Fill sheets, faces, ordered contact tolerances and dowel lots from applicable sources. Preserve unresolved decisions as null. Use the exact input schema and docs/STRUCTURE-PREFLIGHT.md. Report setup, fixture, fit and hardware findings individually.

For actual first-article size comparisons, retain the exact profile and binding_sha256. Use only measured trial_targets_mm keys and justified error bounds with matching provenance. Never substitute targets for readings. Report missing, indeterminate and failed checks, all inherited holds and unassessed operations. Neither NEED_TRIAL nor REVIEW_REQUIRED authorizes a physical test or release.

## Early shape exploration

After recognition/subject confirmation and required transfer/payment consent, use an actually connected Tripo/Meshy model. Tripo is currently executable; Meshy is not connected. After i2p_tripo_status downloads a candidate, call i2p_web_deliverable with purpose=candidate and variant. No final lock is required. A separate receipt and GLB/HTML snapshot are archived. Optional local mesh inspection reports generated-scene ratios with unconfirmed semantic axes and absolute scale. Confirm orientation and an independent anchor before proposing nominal dimensions; do not treat the ratios as measurements of the original. Compare each meaningful new variant with the source and revised design. Keep existing paid consent and unknown-task gates. CAD-only is an explicit route when suitable and chosen.

Pass shape_reference to i2p_furniture_parameters with the actual preview_id and receipt_sha256, axis_map (width_mm, height_mm, depth_mm mapped to distinct x/y/z axes), axis_review (confirmed=true and actual user_answer) and anchor_field (width_mm, height_mm or depth_mm). Choose an independent real or desired nominal anchor; supply it if known, or let the user enter it and fill empty overall dimensions in the form. The registered geometry.shape_ratio_scale algorithm reuses the native ratio kernel. Existing user-confirmed, image-derived and applicable sourced values take precedence; shape ratios fill only remaining overall dimensions, before general design proposals. Show differences; do not silently override. Refresh untouched generated suggestions after anchor edits, or explicitly retain them as nominal targets before exporting; preserve independently supplied dimensions. Preserve shape_reference on export/import. The save path revalidates source, receipt and artifact hashes, recalculates from the final confirmed anchor, and records actual adopted or changed dimensions and calculation provenance in the revision shape_binding. A shape reference is not permission to manufacture or pay for another generation.

## Rotating shelf review

Use the same run and set `profile_id` to `rotating_corner_shelf` on all three furniture calls. Leave the profile out for existing open cabinets. Switching profiles requires a fresh run. No generated mesh or Tripo account is required.

1. Archive the primary image, save recognition and select one admitted subject. For replicate or redesign, call `i2p_furniture_reference` with the real `subject_id` and an `observation` like the example below. Omit unknown features. A false structural flag or an unsupported opening count blocks this profile. Use `known_parameters` only for supplied dimensions. No pixel quadrilateral or absolute scale is inferred.
2. Give `i2p_furniture_parameters` the returned `reference_sha256`, intent and any proposed values. For a new design in an existing run use `intent` equal to `new_design` and provide the desired `motion_intent`. The example's eight input names are height_mm, opening_count, wing_depth_mm, pivot_to_divider_mm, panel_mm, level_offset_mm, shaft_diameter_mm and bore_diameter_mm. Enter targets as `suggestions`, cited specifications as `parameter_sources` and reasoned alternatives as `design_proposals`. Specifications fill gaps before proposals. Only count uses count units. All other fields use mm.
3. Show the returned local HTML. The plan views depict nominal 90°, 180° and 270° poses. A change to dimensions requires returning the recalculation JSON to the parameter tool. Without reported pose changes require an explicit statement of the user's intended movement. A solved layout still requires the user's confirmation.
4. Pass the confirmed form JSON unchanged to `i2p_furniture_save`. On source change, regenerate evidence and review again. On revision conflict, reopen with `i2p_product_get` and recreate the form. A new form reuses unchanged targets only from the current revision and the same reference. A draft never changes HEAD.

Example observation for reported movement. Timestamps describe one selected subject. Pose names are qualitative, not angle measurements.

```json
{
  "origin": "HOST_MODEL",
  "two_wings": true,
  "common_vertical_axis": true,
  "staggered_levels": true,
  "opening_count": 4,
  "poses": [
    {"time_s": 0.5, "pose": "STRAIGHT"},
    {"time_s": 3.0, "pose": "INNER"},
    {"time_s": 6.3, "pose": "OUTER"},
    {"time_s": 7.4, "pose": "STRAIGHT"}
  ],
  "limitations": ["No verified dimensions, bearing design or mechanical limits."]
}
```

For a still, omit poses. Record only what is visible. For optional supporting files, stage authorized bytes in the run's `work/external/` directory. Add top-level `motion_media` to the reference call. Pass one VIDEO entry for an MP4 or up to 32 FRAME entries for supported images. Each entry requires `kind`, a plain ASCII basename in `filename` and the actual lowercase `sha256`. Each FRAME also requires a unique `time_s` matching a pose. The combined limit is 64 MiB. The store checks file signatures and hashes and rechecks the archived bytes on replay. It does not decode video, verify frame content or infer motion. Without local files leave the array empty. Reported observations retain their declared origin and never acquire a verified video digest.

### Shelf CAD and motion review

Use the current confirmed revision. Call i2p_provider_probe with provider_id cadquery.assembly and profile_id rotating_corner_shelf. The shelf worker requires CadQuery and OCP in the Python installation selected with I2P_CAD_PYTHON. The cabinet probe has different prerequisites. The plugin never installs dependencies.

Call i2p_provider_execute with run_id, revision_sha256, provider_id cadquery.assembly and capability_id geometry.assembly. Use nominal mode. The optional print_scale is a number from 0.01 to 1 and defaults to 0.1. It affects only the display STL. Cabinet external imports and machined_joinery cannot be used for a shelf.

The optional motion_scenario specifies a symmetric path from 90° to end_deg, inclusive, up to 270°. Supply inside_corner_axis_distance_mm only for two perpendicular walls at equal perpendicular distances from the pivot. Do not infer the distance from a photograph. The default checks the full ideal wing path with walls NOT_RUN. To compare placements, keep the confirmed revision and execute a new job for each scenario. Changing a viewing angle needs no job or revision.

Call i2p_provider_result with run_id and job_id. Require SUCCEEDED, current_revision, integrity_ok and usable_as_draft before presenting drafts. Inspect shelf_self_clearance, shelf_wall_clearance and shelf_hardware separately. A successful job can show FAIL for a wall collision. Report the checked interval, peak required distance, opening at the peak and any required outward shift. NOT_RUN leaves the issue open. The model excludes hardware travel limits, loads, baseboards and physical validation.

Open web/index.html locally. Use the angle slider, play/pause or 90°/180°/270° presets. Top changes the camera only. Reset restores the initial view. Compare Peak with Show end when the maximum occurs inside the path. Set up another check exports a JSON request for i2p_provider_execute. It leaves the displayed report unchanged. Use a fresh review after a design change. Keep the same revision and execute another job to change the prototype scale.

Read the three channels in delivery-index.json. Open the Web page for movement. Use the STEP files and CSV schedules for nominal part review. Present print/prototype.stl in mm only after print_prototype passes. Read print/prototype.json for the scale, bounds, geometry changes and mesh checks. Only this 90° print copy thickens the shaft to fill the bores and fuses the solids. It cannot rotate. Report physical_print and device_fit as NOT_RUN. Check supports, clearances, minimum features, material and printer capacity separately before a trial. Legacy jobs without a print channel require a new execution to generate an STL. Never combine outputs from different jobs.

### Review panels and a pivot candidate

After a successful current-job recheck, open `engineering/shelf-review.html`. The first sheet links to the nominal panel contours and the second gives elevations, overlap gaps and pivot checks. Use `engineering/panel-register.csv` to match each physical panel, its local axes, bore and STEP file. The status of `shelf_panel_drawings` covers the digital profiles only. Keep the files together when sharing a review.

For a first study call `i2p_calculate` with `algorithm_id` set to `furniture.rotating_shelf_pivot_fit`. Pass the eight confirmed shelf values in `inputs.parameters` and `inputs.pivot_spec` set to `null`. Read the shaft, available radial space, arm IDs, cap faces, required sleeve count and missing fields. For the 1200 mm example, ten Ø32 bores surround a nominal Ø30 shaft. Only 1 mm per side is available before running clearance, sleeve wall and housing fit are considered. This does not identify a suitable bearing.

Use the following fields only for a documented coaxial unflanged sleeve proposal. Supply the complete object as `inputs.pivot_spec` for the calculation or as `pivot_spec` at the top level of `i2p_provider_execute` for a fresh nominal shelf job. Omit the provider field entirely when the data are unavailable. Do not use it for cabinet or machined jobs.

| Candidate field | Required evidence |
|---|---|
| `type`, `candidate_id` | `UNFLANGED_SLEEVE` and a traceable part or proposal ID |
| `source` | Object with nonempty `locator` and `applicability` identifying the drawing or data sheet, revision, fit conditions and applicable manufacturing limits |
| `shaft_od_mm`, `finished_bore_mm`, `panel_thickness_mm` | Closed [minimum, maximum] ranges containing the nominal shaft OD, finished board bore and board thickness respectively |
| `sleeve_od_mm`, `installed_id_mm`, `sleeve_length_mm` | Closed ranges for the free OD, ID after installation under the declared conditions, and axial length |
| `running_clearance_mm` | Positive allowed range for installed ID minus shaft OD, measured across the diameter |
| `housing_clearance_mm` | Signed allowed range for finished bore minus free OD. Negative values represent interference |
| `min_wall_mm` | Positive minimum acceptable radial wall thickness |

All lengths and interval endpoints are finite numbers in mm. The source is recorded as supplied. Verify it independently. Missing or malformed limits must be resolved with the supplier and fabricator. Do not substitute a free ID for the installed ID.

The model holds the lower faces of all arms and the two end-cap planes fixed. One sleeve starts flush with each lower face. The check bounds running clearance, housing clearance, estimated wall, sleeve recess, radial cap overlap, both arm gaps and both end clearances. A top arm exactly touching the cap has zero nominal upper margin. An increase in its thickness can cause interference even when the two wings clear each other. The model does not solve deformation, retention, coaxial alignment, support or actual rotation.

Read `reports/shelf-manufacturing.json` for the candidate, per-check intervals, limits, margins, affected IDs and unresolved work. `NEED_DATA` maps to `shelf_pivot_dimensions` = `NOT_RUN` in the receipt. A `FAIL` rules out the proposal under the stated assumptions. `PASS` covers only the declared dimensional envelope. A valid job may document a failed candidate. `shelf_hardware` and physical validation remain `NOT_RUN`. A new wall-check request from the Web view does not transmit candidate data. Resupply any candidate explicitly.

Keep drawings at 1:1 in mm. `OUTLINE` is a closed face boundary. `BORE_THRU` is a separate circle to subtract through each arm. Horizontal views use X and Y at 90° with the lower left of the bounds as the drawing origin. Uprights use V,Z for dividers and U,Z for backs. A back rectangle is the flat blank only. Read its offset `SECTION` separately for the rounded vertical edge. Exclude `NOTES` and the section view from the outline. Resolve material, grain, edge treatment, joints, fasteners, machine compensation and inspection before preparing any process. Machine execution is disabled and production release is `NONE`.

### Compare a three-washer pivot

Use this optional study to evaluate a different cap and shaft arrangement without moving any nominal board, changing a hole or changing the total nominal height. The Web scene, full assemblies, original pivot report and display STL retain the baseline. The engineering channel holds a separate 90° subassembly of the bored arms and proposed hardware envelopes. Never combine the two sets of axial parts.

For a calculation call `i2p_calculate` with `algorithm_id` equal to `furniture.rotating_shelf_pivot_stack`. Supply `inputs.parameters`, `inputs.pivot_spec` as specified above and `inputs.stack_spec` as below. For a reviewed shelf CAD job pass both specifications as top-level fields of `i2p_provider_execute`. Omit the stack when its design limits are unavailable. A stack alone, missing limits, extra fields or a change to a nominal datum will be rejected. Supply both specifications again for each new job.

| Field in `stack_spec` | Meaning |
|---|---|
| `type` | `THREE_THRUST_WASHERS` |
| `candidate_id`, `source` | Proposal ID and an object with nonempty `locator` and `applicability`. Record the drawing or specification revision and its applicable conditions. |
| `shaft_length_mm` | Inner cap face separation, equal to shaft length |
| `lower_cap_mm`, `upper_cap_mm` | Solid end cap thicknesses at the original diameter |
| `lower_washer_mm`, `thrust_washer_mm`, `upper_washer_mm` | Washer thicknesses below the left bottom arm, between the two bottom arms and above the right top arm |
| `washer_od_mm`, `washer_id_mm` | Common outer and inner diameters for each washer |
| `end_play_mm` | Permitted positive axial play as [minimum, maximum] |
| `min_land_mm` | Required minimum supported radial washer width as one positive number |

The eight length, thickness and diameter fields use **[minimum, nominal, maximum]** in millimetres. Use ordered positive limits. The original sleeve input continues to use two-element ranges. The source strings record declarations. Independently check the actual evidence, including the sleeve ID after installation.

At nominal size the lower cap and lower washer must total 6 mm. The middle thrust washer must equal the right-wing lift minus the panel thickness. Both caps plus the shaft must equal the reviewed height. The upper washer and remaining play share the original 4 mm budget with the new upper cap. The shaft ends at the inner faces of the caps. The component list uses the actual nominal shaft diameter, midpoint sleeve length and installed ID, and the smaller of nominal bore and midpoint sleeve OD for the representative sleeve envelope.

The model seats the left wing on the lower washer and the right wing on the middle washer. It assumes horizontal contact, coaxial washers, rigid wing pitches and independent part sizes. Subtract the lower washer, bottom left arm, middle washer, right-wing span, top right arm and upper washer from the inner cap spacing. Check both ends of the resulting play interval. At full relative lift, the bottom left thickness and middle washer cancel from the relative offset. The lifted gap check accounts for that dependency.

Keep three conclusions separate after `i2p_provider_result` succeeds for the current revision.

- `shelf_pivot_dimensions` describes the original fixed cap faces. Its failure stays visible even when the proposed stack passes.
- `shelf_pivot_stack` describes the proposed arrangement. On failure read the limits and margins in `reports/pivot-stack.json` and `engineering/pivot-review.html`. A failed proposal has no alternative STEP or component CSV. A passing proposal adds both and requires `shelf_pivot_stack_step` to pass independent solid readback.
- `shelf_hardware` remains `NOT_RUN`. The nominal side panels reach the same floor plane as the lower cap. Resolve support and floor clearance, actual tolerance data, attachments, wear, stiffness, loading, stability and assembly before fabrication. No production release or machine action is available.

### Compare catalog sleeves before specifying a fit

Call `i2p_calculate` with `algorithm_id` set to `furniture.rotating_shelf_sleeve_catalog`. Supply `inputs.parameters`, `inputs.washer_id_mm` (positive [minimum, maximum] or null when no washer is being considered) and `inputs.candidates` (1 to 32 objects). Each entry has a unique `candidate_id`, `source` with `locator` and `applicability`, nominal `shaft_mm`, required `housing_bore_mm`, catalog `length_mm`, and `flange`. Use null for a plain sleeve or an object with `od_mm` and `thickness_mm` for a flange.

A signed change is the required dimension minus the reviewed one. With a washer, the calculation subtracts the larger seating diameter from its ID bounds. A flange needs a new axial study even when the nominal shaft and housing match. Treat `REDESIGN` as a list of dimensional conflicts and `NEEDS_FIT_DATA` as an unresolved candidate. Neither result changes the design. Housing bore, free sleeve OD and installed ID are distinct. Check the source's housing material and tolerances before transferring any sizes to the fit calculator. A changed board bore or shaft requires a new confirmed revision.

### Review paired shelf dowels

For `i2p_calculate`, select `furniture.rotating_shelf_joinery` and pass `inputs.parameters` and `inputs.joinery_spec`. To create the separate proposal on a reviewed shelf, supply `joinery_spec` at the top level of `i2p_provider_execute` for nominal CadQuery assembly. It works independently of `pivot_spec` and `stack_spec`. Cabinet plans, external intake and the cabinet machining mode stay separate.

| Field in `joinery_spec` | Meaning |
|---|---|
| `type`, `candidate_id`, `source` | `PAIRED_BLIND_DOWELS`, a traceable ID and an object with nonempty `locator` and `applicability`. Distinguish supplier sizes, board properties and proposed shop limits. |
| `dowel_diameter_mm`, `dowel_length_mm`, `hole_diameter_mm` | Nominal round pin diameter, pin length and common blind bore diameter |
| `face_depth_mm`, `edge_depth_mm`, `face_embed_mm` | Flat-bottom depths in the upright face and horizontal edge, and the length seated in the upright. The rest of the pin seats in the horizontal edge. |
| `min_cover_mm`, `min_web_mm`, `min_end_clearance_mm` | Required positive backing cover, separating material and free space at each blind end |
| `arm_stations_mm`, `sector_stations_mm` | Two strictly increasing centres on each divider face, measured from the rear edge in +V. Stagger the opposing rows. |
| `back_stations_mm` | Two strictly increasing centres in +U from the arm-side plane of the divider. Subtract panel thickness for distance from the actual back end. |
| Optional `limits` | All six size and depth fields from the second and third rows as closed positive [minimum, maximum] arrays containing their nominal sizes. Omit the whole object for a nominal study. |

Each wing has one more board level than openings. Each level has two dowels per seam at arm to divider, sector to divider and sector to back. The back touches the divider without a direct fastener. This produces 12 dowels and 24 blind holes per level across both wings. The holes meet in pairs at the joint plane. Their axes point into the parts. Left U,V correspond to world X,Y at 90°. Right U,V correspond to world Y,X. Z points up. CSV positions use the common pivot as the planar origin. Preserve the full precision coordinate JSON for digital comparison.

The model bounds pin contact, end gaps and cover with independent size intervals when provided. Check the largest tools against the curved sector, back fillet, pivot strip, staggered rows and crossing holes. The conservative projection checks may exclude patterns that need a more detailed study. Panel size, hole location and squareness remain nominal. A zero minimum diametral clearance means possible contact. Maximum acceptable glue gap, drilling accuracy, tooling access, adhesive selection, clamping and pull-out strength need independent review.

Malformed declarations fail before job creation. A well-formed geometric failure returns a review and reasons with empty hole and dowel sets. It issues no bored STEP or drilling schedules. After `i2p_provider_result` confirms a current job, inspect `shelf_joinery` and `shelf_joinery_step` independently of the job status. Only the alternative 90° STEP shows the blind holes. The full assemblies, pivot proposal, nominal DXFs, Web appearance and display mesh remain separate. Never count the proposed panels a second time. No production approval or machine execution follows from these checks.

### Compare sheet formats and a separate housing

For a shelf call `i2p_calculate` with `furniture.rotating_shelf_materials` and the reviewed `parameters`. Show the selected card, source basis, grain, actual overall thickness and edge allowances. Use `furniture.rotating_shelf_stock` with `parameters` and `stock_spec` for individual blank fit. Use `furniture.rotating_shelf_hub` with `parameters` and `hub_spec` for a proposed recessed steel seat. Retrieve the field contracts from the nominal provider tool. Supply the optional declarations again at the top level of `i2p_provider_execute`.

Open `engineering/stock-review.html` and recheck the current job. Read the results for stock, DXFs, hub, STEP, dowel web and pocket web independently. The substrate drawings retain the original bore. The local housing detail requires a new confirmed design and washer study before adoption. A failed interaction prevents combining two passing proposals. Report any missing checks, supplier assumptions and physical work. Do not infer nesting, purchasing quantities, joint strength or production release.

## Industrial cabinet route

1. i2p_capabilities, i2p_doctor; inspect real providers and local capabilities, including the Python domain/application/math core (Python 3.8+, no additional package for migrated core functions). Archive input via i2p_create_project, inspect actual image in host and record i2p_save_recognition.
2. Optional i2p_furniture_reference for host/user pixel annotations and a supported cabinet profile; pass annotation_context with source hash, original raster dimensions, origin, coordinate space and limitations. Native-preferred numerical rectification checks do not validate the visual labels; review the overlay. Retain reference_sha256. i2p_calculate with run_id, furniture.open_cabinet_preflight and partial parameters.
3. Reuse known/derived parameters, search actual applicable manufacturer/model/material specifications, record parameter_sources, and propose missing nominal choices via design_proposals. i2p_furniture_parameters creates an offline review HTML with proposals and conflicts. Obtain actual user confirmation/returned JSON; i2p_furniture_save recalculates and records a reviewed Product IR. Resolve conflicts without discarding good values.
3a. For sourced nominal cabinet hardware, pass material_plan and optional joinery_plan to i2p_furniture_parameters. Review connector specs, explicit contact decisions and derived joinery_preview; dimensions or intent changes require a fresh review. i2p_furniture_save recomputes, retaining or explicitly removing existing plans. NOMINAL_CONNECTIONS_COMPLETE is only declared allocation and nominal connectivity; other constraints and manufacturing remain open. See docs/JOINERY.md. Optional tolerance_plan adds explicit per-dowel-row interval declarations and fit_preview; review source, applicability, datum and status. Recompute on changes and explicitly retain/remove the plan; null specs remain unresolved. Conditional PASS does not certify physical fit. See docs/TOLERANCE-FIT.md. Optional gdt_plan declares the fixed A/B/C datum and per-face hole-group limits. Review gdt_preview; measurements remain NOT_RUN. See docs/GDT-INSPECTION.md. Optional surface_plan declares all nominal faces and source-bound sampled form/orientation controls, independent of joinery; review surface_preview, preserve or remove explicitly. See docs/SURFACE-INSPECTION.md. Optional bore_plan requires gdt_plan and declares all nominal holes' section plane, sampled radial form and axial span requirements; review bore_preview, preserve or remove explicitly. See docs/BORE-INSPECTION.md. Optional per-hole zone_search declares justified continuous radial search domains, gap/budget and nullable sampled diameter limits; review them in bore_preview. See docs/RADIAL-ZONE-OPTIMIZATION.md. Optional size_inspection in each reviewed tolerance contact adds explicit RFS/MMC/LMC hole position modifiers, sampling span and measured first-side offset limit; review in fit_preview, with reviewed GD&T required for actual intake. See docs/FUNCTIONAL-SIZE-INSPECTION.md.
4. i2p_connections_refresh and i2p_provider_probe for cadquery.assembly; i2p_provider_execute with capability_id geometry.assembly, revision_sha256 and desired print scale. Use i2p_provider_result to verify all actual artifact hashes, revision and receipt; present Web, prototype and engineering drafts separately. If joinery is reviewed, the default nominal job's engineering/joinery-model.json contains the separate nominal connector/holes/constraints draft; its CAD/meshes/drawings remain unmachined. For complete reviewed joinery and explicit drilled CAD, run a separate i2p_provider_execute with cad_mode=machined_joinery (omit print_scale). It generates engineering-only drilled panel and nominal dowel STEP solids and fresh readback/interference report, requiring 1..64 dowels and reviewed CadQuery/OCP. Recheck with i2p_provider_result; no physical fit or release. See docs/MACHINED-STEP.md. With tolerance_plan, check engineering/fit-analysis.json and declared_worst_case_fit separately; geometry success does not imply fit pass.
4a. For actual host-generated nominal CSV, separate-solid STEP, static untextured GLB, scaled binary STL or paired material BOM CSV / nominal DXF, inspect i2p_capabilities.external_artifact_intakes. STEP requires reviewed CadQuery 2.8.0/OCP 7.9.3.1; GLB metres/axes and STL explicit source_units=mm plus print_scale must match the declared contract. Stage the file in work/external, then call i2p_external_artifact_import with its basename, SHA256, artifact_type, reviewed revision and declared provenance; verify the returned job with i2p_provider_result. For the pair first review material_plan, require DECLARATION_COMPLETE, and pass drawing_filename/drawing_sha256 alongside the BOM. Both files enter one engineering job or neither is accepted. Each import provides only the declared channel (GLB Web concept, STL shape prototype draft, CSV/STEP engineering draft); unsupported formats remain external and no HEAD edit or production release occurs.
4b. For actual externally realized fixed-datum fitted-axis evidence, import cabinet_hole_group_inspection_json for the reviewed gdt_plan. Preserve specimen/setup and measurement source, section coordinates and explicit radial error bounds. Recheck the report's inspection_status separately from receipt status. No best fit or conformity certification. See docs/GDT-INSPECTION.md.
4c. For actual labelled instrument-frame surface samples, import cabinet_surface_inspection_json for the reviewed surface_plan. The fixed algorithms fit the A/B/C computational datum and compute guarded sampled flatness and orientation results. Preserve setup/source and point/datum error bounds; report PASS/FAIL/INCOMPLETE/INDETERMINATE separately from intake success. No full-surface or physical datum certification. See docs/SURFACE-INSPECTION.md.
4d. For actual labelled transverse wall rings, import cabinet_bore_inspection_json in the reviewed externally realized fixed datum. Preserve setup/source, point and fitted-axis endpoint errors. Check the report's sampled form and axis statuses separately; a candidate width failure is not a minimum-zone failure, and fitted diameter is not size approval. See docs/BORE-INSPECTION.md.
4e. For actual labelled bore evidence and reviewed zone_search, import cabinet_bounded_bore_zone_inspection_json. Recheck optimum intervals, witness, proof gap, measurement guard, termination and separate fixed-datum axis results. Conditional bounded failure or pass is not unrestricted or physical form/size/fit approval. See docs/RADIAL-ZONE-OPTIMIZATION.md.
4f. For actual identified pin/two-hole local diameter, independently reported full-span envelope/axis and common parallel seated pose evidence, import cabinet_functional_size_inspection_json. Preserve operator, specimen/setup, source and deterministic error bounds. Recheck material departure, position and paired radial criteria separately from nominal design fit and measured axial/physical fit. See docs/FUNCTIONAL-SIZE-INSPECTION.md.
4g. For integrated quality of the same physical cabinet specimen set, use cabinet_integrated_quality_inspection_json with the reviewed plans and actual surface, fixed-datum hole-group, bore and functional records. Bind matching part/specimen/setup/frame identities, independently observed datum correspondences and separately justified full-domain error bounds; do not fit the measurement to nominal holes or infer full-domain uncertainty from residuals. Recheck the composite receipt. See docs/QUALITY-INSPECTION.md.
4h. For a measured quality correction, open i2p_quality_control with the reverified current integrated inspection job. Use get and its returned quality_case_sha256 as the optimistic expected_case_sha256 for subsequent mutations. Review the actual plan addressing all findings, distinguish unknown/hypothetical/evidence-supported cause, and obtain actual user confirmation. Record actual corrective execution, not planned work. For DESIGN_CHANGE save an actual changed reviewed direct Product IR successor first; other actions keep the revision. Import a fresh same-specimen integrated inspection with quality_reinspection {case_id, execution_sha256, acquisition_id, source_locator, acquired_after_execution:true}, then attach that verified job via reinspect. No fabricated evidence or approvals, automatic equipment commands, design edits, waivers or manufacturing release. See docs/MANUFACTURING-QUALITY-CONTROL.md.
4i. For a static cabinet assembly feasibility scenario, obtain the current reviewed complete joinery and resolved tolerance model. Supply explicit scenario dimensions for every connector within reviewed size intervals and separately reviewed pose/angle/offset criteria. Use cabinet_static_assembly_feasibility_json with one common transform per panel in each of 1–8 explicit candidates and a fixed anchor. Check the receipt through i2p_provider_result. Static PASS is only a conditional ideal-geometry witness; keep worst-case design fit, actual measurement, motion/tool access and production status independent. No witness is not a global infeasibility proof. See docs/ASSEMBLY-FEASIBILITY.md.
4j. For automatic common panel translation synthesis use cabinet_coaxial_translation_search_json, the same reviewed ideal dimensions, sourced bounded x/y/z intervals and a zero anchor. Keep rotations fixed and axes exactly coaxial. Reuse static pose verification for generated candidates. A graph contradiction applies only to the declared linear model, not general assembly. See docs/COAXIAL-TRANSLATION-SEARCH.md.
4k. For reviewed assembly motion verification, use cabinet_assembly_motion_json with the same reviewed ideal dimensions, explicitly staged panels and preinstalled from-side dowels, a fixed anchor, ordered single-panel linear translations and sourced tool-box normal approaches at named stationary checkpoints. Check continuous interference intervals, receiving bore certificates, declared tool envelope access and final seated verification separately. No listed tool access means NOT_RUN, and an overlapping pin/tool envelope is unresolved rather than proof of actual collision. Do not infer arbitrary path search, owner-side pin installation, physical tooling/fixture/human clearance, or manufacturing approval. See docs/ASSEMBLY-MOTION.md.
4l. For bounded automatic assembly order/path search, use cabinet_assembly_sequence_search_json with the same reviewed ideal dimensions and preinstalled dowel staging. Declare initial and final translations, precedence, direct/axis-order policy, search budget, sourced workspace and stationary fixture envelopes, and listed normal tool approaches at INITIAL, FINAL or AFTER:<moving part ID>. Search returns a verified conditional witness, endpoint obstruction, finite-family exhaustion or budget exhaustion; no witness is not general infeasibility. Missing tools remain NOT_RUN. Do not infer physical tooling or manufacturing approval. See docs/ASSEMBLY-SEQUENCE-SEARCH.md.
4m. For cabinet structural screening use cabinet_structural_load_json with the current reviewed material, joinery and tolerance models. Declare sourced mechanical properties, masses and centers, allowable connector capacities, floor supports and load cases. Only uniquely determined vertical reactions are solved automatically. Keep the conditional beam, joint, equilibrium and stability screening separate from physical structural qualification. See docs/STRUCTURAL-LOAD.md.
4n. For vertical side/back gross-section strength and ideal Euler screening use cabinet_vertical_panel_strength_json with a complete embedded reviewed structural load scenario and sourced member properties for every side/back panel. Use the actual resolved load ledger and explicitly reviewed centered uniform mass, stress allowables, elastic limits and effective lengths; do not infer bracing. Missing evidence, unsupported horizontal forces or eccentric compression stability remain incomplete. No physical load rating or manufacturing approval. See docs/VERTICAL-PANEL-STRENGTH.md.
4o. For bounded compatible load redistribution and racking use cabinet_structural_stiffness_json with the reviewed embedded load inputs, zero reaction placeholders and no separate vertical solve. Declare actual sourced rigid-panel or uniform in-plane shear assumptions, axial/radial dowel stiffness, XYZ floor spring stiffness and small-motion/gauge limits. Recompute the joint and support load ledger and original load-path checks. Keep the exact compatibility/energy result separate from contact applicability, drift and diagonal checks, independent design fit and physical qualification. Missing stiffness or a mechanism never produces a fabricated response; uplift or sliding invalidates the bilateral trial. See docs/STRUCTURAL-STIFFNESS.md.
4p. For manufacturing process planning use cabinet_manufacturing_process_json with the current reviewed Product IR and complete material plan. Supply per-panel stock selection, four edge-band allowances, grain/rotation decisions, source-declared panel saw/edge-bander/drilling/CNC profiles, tools, part setups and operation precedence. The validator derives panel blanks, banded edges and reviewed dowel holes, then checks declared machine/tool limits, datum/workholding, signed drilling axes and the acyclic route. It returns a logical operation order, not CAM or machine code. Fixture/clamp clearance, guarding, cycle time, live machine state, machine control, finishing and physical process qualification remain NOT_RUN/unsupported. See docs/MANUFACTURING-PROCESS-PLANNING.md.
4q. For integrated nesting and fixture planning, first import cabinet_cutting_optimization_json and retain its verified cutting_plan stock_options, sheets and currency_code. Supply them in cabinet_manufacturing_process_json with fixture_plan.sheet_fixtures and fixture_plan.panel_fixtures; each used sheet and panel requires at least one clamp and one support footprint with source/applicability and explicit clearance. The validator independently reconstructs the guillotine tree, maps each panel to its stock/sheet, checks stock/kerf/grain consistency and screens clamps/supports against blank rectangles, cut corridors, edge-band strips and dowel drill circles. This is 2D only; no 3D collision, holding force, vacuum, guarding, CAM or machine execution. See docs/INTEGRATED-NESTING-AND-FIXTURES.md.
5. Optional i2p_hardware_check for declared hardware compatibility, not live machine connection.

Use i2p_algorithms before selecting a calculation; inspect linked knowledge_ids and optionally filter knowledge_kind. The knowledge catalog separates theorems, exact formulas, constants, conversions, empirical formulas, models, numerical algorithms, heuristics and computational tolerances. Default human-readable values have at most eight fractional decimal places; preserve full computational/interchange precision and source evidence.  ALGORITHM_NOT_REGISTERED means a separate research/implementation task, not permission to invent code. i2p_capabilities supports capability, group, binding, provider_kind and details. Existing adapter is not live readiness. Reuse a trusted existing host connection where possible, following the shared Skill's provider policy. Models prefer API; software prefers MCP then API/SDK/CLI. The current Tripo route is the guarded Python REST adapter; current CAD is the revision-bound cabinet adapter. External host outputs remain separate drafts until a supported intake validates their input identity, units and files. Do not add a duplicate vendor driver just to connect a documented provider. No paid operation or actual machine action without separate authorization.

## Original mesh and pattern route

| Step | Tool | Contract |
|---|---|---|
| 0 | i2p_doctor / i2p_capabilities | Inspect actual prerequisites |
| 1 | i2p_create_project | title, absolute image_path; PNG/JPEG/WebP up to 20 MB |
| 2 | Host vision | Inspect actual image, not filename |
| 3 | i2p_save_recognition | run_id, observation, recognition |
| 4 | i2p_confirm | run_id, subject_ids, mode, actual user_answer |
| 5 | i2p_build_prompt | Present constraint text |
| 6 | i2p_prompt_card | Review actual text card |
| 7 | i2p_connections_refresh / i2p_tripo_balance | Check public metadata, configured model and balance |
| 8 | i2p_tripo_submit | Explicit current paid approval; default crop, whole image only with approval |
| 9 | i2p_tripo_status | Poll same task; variant, wait_seconds |
| 10 | i2p_fallback_model | Alternative silhouette relief, not equivalent reconstruction |
| 11 | i2p_render_views | Review rendered views |
| 11a | i2p_web_deliverable (purpose=candidate) | Early unapproved Web and generated shape proportions; may run immediately after download |
| 12 | i2p_lock_model | Actual acceptance of exact candidate after review and iteration |
| 13 | i2p_set_size | target_mm and axis x/y/z; desired or measured size |
| 14 | i2p_web_deliverable (purpose=final, default) | Final accepted model HTML and external GLB where needed |
| 15 | i2p_print_deliverable | STL and mesh checks, not physical approval |
| 16 | i2p_engineering_deliverable | Nominal scaled A3 PNG/PDF, not production drawing |
| 17 | i2p_pattern_templates | List real templates |
| 18 | i2p_build_pattern | template, seam_mm (default 8), optional run_id |
| Any | i2p_status | Verify actual recorded files |

Steps 7–9 and 10 are alternative routes. Pattern generation can run independently of mesh. Built-in teddy-bear-v7 has a 200 mm reference height and is not recovered from a photo; custom templates are designer-provided JSON. Retired i2p_save_parts, i2p_build_parts and i2p_patterns are not registered. Never clear an uncertain paid-task journal to retry.

## Recognition contract

Example structure only; fill with actual observations, not invented facts.

~~~json
{
  "object_category": ["toy"],
  "subject_scope": {"description":"Subject description","bbox_normalized":[0.1,0.1,0.9,0.9],"confidence":"medium"},
  "subjects":[{"id":"S1","name":"Subject","category":"toy","is_manmade":true,"must_keep":true,"bbox_normalized":[0.1,0.1,0.9,0.9],"components":[{"id":"C1","name":"Component","type":"part","must_keep":true}]}],
  "spatial_relations":[],
  "key_structures":[],
  "feature_evidence":[],
  "visible_colors_textures":[],
  "simplifiable":[],
  "background_to_ignore":[],
  "unknown_or_invisible":[]
}
~~~

Boxes use normalized 0..1 coordinates with x0<x1, y0<y1. Label each distinct subject; mark genuine single_object_assembly. Bind features to subject_id when selecting a subset. Use VISIBLE, OCCLUDED, INFERRED, UNKNOWN or UNVERIFIED. Engine owns source hash, pixels, run ID and provenance. Real humans, animals, plants and scenery are outside the admitted artificial-object scope. Tripo currently receives image input, not the reviewed constraint text as a native text condition; crop is not pixel-level segmentation.

## CLI examples

~~~sh
image2project tools
image2project doctor
image2project call i2p_pattern_templates
image2project call i2p_build_pattern --input args.json
image2project mcp-config
~~~

Pattern input example: {"template":"teddy-bear-v7","seam_mm":8}. Inspect cuttable, mismatches, assembly and page completeness. Use 100% print scale and measure calibration square. Geometry checks are not physical sewing tests.

Math dispatch uses the Python registry and reviewed backends. Check execution_backend and declared assumptions; a missing native kernel may select an explicitly registered fallback, but a failed native kernel must not silently downgrade. Optional NumPy, SciPy and SymPy inventory is not executable registration.
