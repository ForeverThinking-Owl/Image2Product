# Image2Project tool workflow (99 active tools)

## Persistent panel projects

1. Pass the brief and optional local image_path to i2p_project_start. When the host can interpret an image, place tentative observations in observations. Keep unmeasured dimensions provisional. Ask only what prevents the next useful step.
2. Show the review file, changes, failures and assumptions. Send the reply and project_id to i2p_project_continue. No reply resumes. A part ID opens the part record. Use history to see saved revisions. A unique request_id can protect a retried change.
3. Forward approve or approve and export only after explicit review. An edit invalidates the previous approval. Use export or retry on the reviewed design. Show the returned report and package after verification. State the remaining engineering limits once.

Use changes.finishes for an explicit surface edit. Keys are outside, inside, edge, hardware or existing face IDs such as H03.z_max. A patch may contain preset, sRGB color in #rrggbb form, grain (u, v, long or short), roughness and metalness (0 to 1). A null target removes its override. Keep the panel stock separate from the visual proposal. Show files.report with the generated appearance GLB and surface schedule. Relay I2P_EDIT as the complete reply with project_id and retain its revision guard.

Use files.drawings for the A3 register. Link the part sheet and setup DXF from part_drawings. Positive core coordinates stay unmirrored on both sides. Use datums.csv for the actual setup face and operations.csv for the sequence. Send changes.drawing_tolerances only with a source and declared size_pm_mm, position_pm_mm, diameter_pm_mm or depth_pm_mm. Supply a complete replacement record. Keep missing limits open. Review changes.drawing_parts and the revised design before exporting again.

A panel draft plans stock automatically. Try reply "yield first" or "cost first". For known inputs pass changes.stock with source, currency and options (id, material, thickness_mm, u_mm, v_mm, available, grain_axis and optional unit_cost). Pass changes.rates with source, matching currency and decimal string prices. Check estimate.missing before stating a total. Use changes.cutting for allowance_mm per side, trim_mm, kerf_mm and part grain overrides. To reuse an inspected remnant include project_id, revision, id, u_mm, v_mm and inspection source in changes.remnants. Never invent inspection data or rates. After review use files.materials and files.material_plan with the drawing revision.

Use the reply "assembly" to review the step sequence without changing the revision. Show the first conflict and retain mounting and motion gaps. Explain starting sides in product axes. Use changes.installation with source, optional anchor, before pairs, entry by part, fixtures or workspace when the host has evidence. For an obstructed approach review the alternative sides at that step. Never remove a real obstruction from the input to obtain a successful plan. Only the reviewed revision binds files.assembly, assembly_plan, assembly_steps, assembly_checks and assembly_view.

For a reviewed panel project use i2p_project_continue with project_id, expected_revision and inspection only. Read a case with inspection containing operation get and case_id. For measure also supply specimen, mode REPORTED or SIMULATED, stage FIRST_ARTICLE, IN_PROCESS or FINAL and acquisition. The acquisition includes a new id, operator, instrument, source, error_source, error_mm and readings keyed by characteristic ID, or csv containing the filled measurements.csv text. Use actual values in mm and booleans for breakthrough. Do not request hashes. A part query lists its inspection_items.

Use inspection.expected_event from the latest inspection.event for append, review, execute and reinspect. Append only new characteristics. Review needs action with kind, owner, containment, corrective_action and approval with confirmed and user_answer. Obtain explicit review. Execute records reported execution with actor, source, detail and completed. A DESIGN_CHANGE requires a separately edited and reviewed new design before completed execution. Reinspect needs a fresh acquisition and after_execution true. Preserve all prior evidence and distinguish dimensional closure from engineering release.

For project audits use `reply` set to `audit` alone. Inspect `audit.stages`, `audit.risks`, `audit.impact` and `audit.cases`. Lead with decisions affected by the changes. Link the live report and part trace. The sealed design snapshot excludes subsequent specimen records. Ask only for unresolved inputs that materially affect the requested decision.

A guided project uses the same two actions in native, MCP and CLI sessions. Keep the exact ID, expected_revision and any request_id across retries. Resume before repeating an interrupted export. If CAD is unavailable, preserve the local draft and recheck the runtime. Do not install dependencies automatically. Use delivery for the available engineering files and drawings for the PDF, STEP and BOM.

The project review includes the fitting inventory and feature count. Forward explicit edits such as removable shelves, a left hinged front or a revised band. Moving a span releases incompatible fixed contacts. Use movements for explicit motion and joint_rules only for specific interface overrides. A hinge cup is a mounting study. A slide check screens the panel travel only. Keep the distinction when showing the result.

The canonical workflow is bidirectional: recognize → authorized specialist shape candidate and early Web preview → solve and complete design ⇄ renewed recognition and professional execution ⇄ three final deliveries → optional hardware. User, model, software or hardware feedback can return to the affected stage. Query i2p_project_history and i2p_product_get; record feedback with i2p_iteration_feedback. Do not mix different revisions or execution batches.

## Product discovery before engineering

Use this read-only workflow when the host has partial evidence, several products share an image or the manufacturing process is uncertain. These tools work without a specialist model. They never create a design revision or authorize a provider. A host with a known supported product can continue using its existing reference workflow.

1. Call `i2p_host_capabilities` with a `host` object. Declare `inspect_image`, `decompose_structure`, `ask_user` and `exchange_files` as true, false or null. Unknown values may be omitted. Repeat the relevant declaration on each call. The plugin remembers no session permissions.
2. Call `i2p_recognition_guide` with `host`, an optional `family` and, for an archived image, `run_id`. Inspect the available roles, links, questions and source. A guide reads the raster header and verifies the archived bytes. The host inspects the pixels.
3. Call `i2p_product_analysis` with `host` and 1–16 `subjects`. For a run, also supply `run_id` and the guide's `source.source_binding_sha256`. Refresh the guide after saving recognition or changing the selection. Use the saved subject IDs and respect the selection. Before recognition, local IDs are provisional. Never use scene-wide labels for a single selected item.
4. Keep observed relationships separate from missing evidence. Industry signals guide the next questions.
5. Preserve observations when constructing industry proposals.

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

Preserve unconfirmed labels and their original units. Choose the construction separately.

## Scoped size changes

Resume first and retain the original instruction. A part patch is a separate action. Use changes.part_sizes.H03.thickness_mm to address H03 only, for example. Send null for an existing override to restore its default. Never apply the number to a global field after a rejection. Check the changed part, linked contacts, clearances and inspection criteria. If a requested local feature is unavailable, preserve the previous revision and explain the constraint.

## Industry engineering review

Use one set of rules for each manufacturing industry. Never register a new product, add a named layout, ask the user to supply a product template or infer construction from a name. The host proposes parts and interfaces from the brief, observations and existing components. Keep observed facts, hypotheses, engineering data and test results distinct. Preserve the source of every limit. Ask only for missing decisions that materially affect the design.

Start i2p_industry_plan with industry, source and either a panel recipe or plush pieces and allowance_mm. For an archived subject add run_id, source_binding_sha256 and target_id. Inspect contacts or pair pattern edges. Supply a common rule and sourced overrides, then specify simultaneous loads from each part through ordered connection IDs to a support. Show the five records together. Keep a failure visible even if another field is missing.

After review repeat the inputs and reviewed_plan_sha256 with i2p_industry_build. Present index.html with report.json and the CAD or pattern files. Verify using i2p_industry_check with industry, review_id, review_sha256 and the original run_id if any. Geometry alone cannot answer an engineering question. Report actual failures and missing data once, with next actions. A successful screen never authorizes manufacture or certifies a toy.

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

Call i2p_supply_bom with an independent recipe or replay a G16 selection. Include catalog_sha256 and bindings for all material codes. Resolve accessory compatibility before relying on the totals.

## Structure generation and search

Call i2p_design_structures with one G11 target_id and briefs or subjects. Preserve source bindings. Provide a pool of parts, materials, source and rules.

Set rules.root to the initial slot. Each step declares id, slot, permitted earlier anchors and faces. Compare up to 64 graphs and 256 combinations including dimensional variants. Pin required components with pool.pinned.

Repeat the structure inputs with structures_sha256, original G15 requirements and requirements_sha256 in i2p_design_search. Check by_layout, candidates, unresolved items, hard failures, ranked IDs and Pareto tradeoffs. Repeat with search_sha256 and one feasible candidate_id in i2p_design_select. Use its exact i2p_design_plan handoff and inspect the matching plan_sha256 before separate review. Never infer load capacity, comfort or production clearance from nominal face contacts. These three tools do not generate CAD or write revisions.

## Design requirements

Interpret the brief on the host. For i2p_design_requirements supply target_id and 1 to 48 requirements. Each entry needs a unique short identifier id, text, source, state (CONFIRMED or PROPOSED) and kind. Keep original units and evidence. Use goal or preference with topic for qualitative needs, unknown for a blocking gap, and parent to link a child to a goal. Use bound with min or max, fixed with value, or objective with direction min or max and a unique priority from 1 to 8. Quantitative entries require metric and unit. For summed serial dimensions, explicitly declare parts with label, count, minimum and unit. Never assume comfort, cost or transport feasibility from an envelope. Optional previous is the prior requirements list for change review.

Resolve conflicts. Repeat target, requirements and requirements_sha256 in i2p_design_strategy. Include G11 inputs, permitted variables and a rationale. Preserve source bindings.

Review the mapping and replay the inputs with strategy_sha256 in i2p_design_compare. Check selected and rejected candidates, unresolved goals and the Pareto set.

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

Use i2p_design_plan with current session abilities and either G0 subjects or independent G7 briefs. Split groups and select a single target_id.

Submit an explicit custom member proposal, a recipe or both. Optional study and design describe surface and zone hypotheses. Review all contacts and unresolved role assignments.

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

Use i2p_structure_draft with layout custom and a definition of members and connections. Supply values for missing parameters.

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

Submit stock with the full G4 assembly and stability scenario and optional resistance. REVISE_STOCK has no package. A feasible layout still requires review. Read holds, assembly, load cases and assumptions before sharing. Use index.html in the verified review folder. Keep package_id and package_sha256 and check all six pins with i2p_structure_package_check before reuse. A file match grants no permission to manufacture.

The DXF profile shows the unbanded core. Each separate bore face uses the same positive assembly axes measured from the core minimum. MIN bores enter in the positive direction and MAX bores in the negative direction. Read the depth and original hole ID from drawing-index.csv. Never treat DATUM rectangles as profiles. BOM cost covers raw panels and bars only. No CAM, machine capability, tool clearance, fixture, tolerance or physical approval is provided.

## Manufacturing preflight

Call i2p_structure_preflight with the six G2 through G5 identifiers and original run_id when present. Omit profile and trial for requirements. Copy template to profile. Fill sheets, faces, ordered contact tolerances and dowel lots from applicable sources. Preserve unresolved decisions as null. Use the exact input schema and docs/STRUCTURE-PREFLIGHT.md. Report setup, fixture, fit and hardware findings individually.

For actual first-article size comparisons, retain the exact profile and binding_sha256. Use only measured trial_targets_mm keys and justified error bounds with matching provenance. Never substitute targets for readings. Report missing, indeterminate and failed checks, all inherited holds and unassessed operations. Neither NEED_TRIAL nor REVIEW_REQUIRED authorizes a physical test or release.

## Early shape exploration

After recognition/subject confirmation and required transfer/payment consent, use an actually connected Tripo/Meshy model. Tripo is currently executable; Meshy is not connected. After i2p_tripo_status downloads a candidate, call i2p_web_deliverable with purpose=candidate and variant. No final lock is required. A separate receipt and GLB/HTML snapshot are archived. Optional local mesh inspection reports generated-scene ratios with unconfirmed semantic axes and absolute scale. Confirm orientation and an independent anchor before proposing nominal dimensions; do not treat the ratios as measurements of the original. Compare each meaningful new variant with the source and revised design. Keep existing paid consent and unknown-task gates. CAD-only is an explicit route when suitable and chosen.

Keep model proportions provisional until the axes and independent size anchor have been reviewed.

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
| 17 | i2p_industry_plan | Review explicit panel or plush geometry |
| 18 | i2p_build_pattern | Existing absolute pattern_file, optional seam_mm and run_id |
| Any | i2p_status | Verify actual recorded files |

Steps 7–9 and 10 are alternative routes. Independent pattern generation does not require a mesh.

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
image2project call i2p_industry_plan --input args.json
image2project call i2p_build_pattern --input args.json
image2project mcp-config
~~~

Use pattern_file for an existing pattern. Check page completeness, calibration and the seam report before any physical trial.

Math dispatch uses the Python registry and reviewed backends. Check execution_backend and declared assumptions; a missing native kernel may select an explicitly registered fallback, but a failed native kernel must not silently downgrade. Optional NumPy, SciPy and SymPy inventory is not executable registration.
