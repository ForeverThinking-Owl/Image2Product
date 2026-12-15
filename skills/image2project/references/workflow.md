# Image2Project tool workflow

## Persistent panel projects

1. Pass a concise engineering brief to i2p_project_start. When the host can interpret an image, place tentative observations in observations. Keep unmeasured dimensions provisional. Ask only what prevents the next useful step.
2. Show the review file, changes, failures and assumptions. Send the reply and project_id to i2p_project_continue. No reply resumes. A part ID opens the part record. Use history to see saved revisions. A unique request_id can protect a retried change.
3. Before approval, handle automatic load screening. For a local study use the protocol below.
4. Use approve only after a separate workspace confirmation for this revision. Obtain another confirmation for each export or retry. An edit invalidates the previous approval. Use export or retry on the reviewed design. Show the returned report and package after verification. State the remaining engineering limits once.

Use changes.finishes for an explicit surface edit. Keys are outside, inside, edge, hardware or existing face IDs such as H03.z_max. A patch may contain preset, sRGB color in #rrggbb form, grain (u, v, long or short), roughness and metalness (0 to 1). A null target removes its override. Keep the panel stock separate from the visual proposal. Show files.report with the generated appearance GLB and surface schedule. Relay I2P_EDIT as the complete reply with project_id and retain its revision guard.

Use files.drawings for the A3 register. Link the part sheet and setup DXF from part_drawings. Positive core coordinates stay unmirrored on both sides. Use datums.csv for the actual setup face and operations.csv for the sequence. Send changes.drawing_tolerances only with a source and declared size_pm_mm, position_pm_mm, diameter_pm_mm or depth_pm_mm. Supply a complete replacement record. Keep missing limits open. Review changes.drawing_parts and the revised design before exporting again.

A panel draft plans stock automatically. Try reply "yield first" or "cost first". For known inputs pass changes.stock with source, currency and options (id, material, thickness_mm, u_mm, v_mm, available, grain_axis and optional unit_cost). Pass changes.rates with source, matching currency and decimal string prices. Check estimate.missing before stating a total. Use changes.cutting for allowance_mm per side, trim_mm, kerf_mm and part grain overrides. To reuse an inspected remnant include project_id, revision, id, u_mm, v_mm and inspection source in changes.remnants. Never invent inspection data or rates. After review use files.materials and files.material_plan with the drawing revision.

Use the reply "assembly" to review the step sequence without changing the revision. Show the first conflict and retain mounting and motion gaps. Explain starting sides in product axes. Use changes.installation with source, optional anchor, before pairs, entry by part, fixtures or workspace when the host has evidence. For an obstructed approach review the alternative sides at that step. Never remove a real obstruction from the input to obtain a successful plan. Only the reviewed revision binds files.assembly, assembly_plan, assembly_steps, assembly_checks and assembly_view.

For a reviewed panel project use i2p_project_continue with project_id, expected_revision and inspection only. Read a case with inspection containing operation get and case_id. For measure also supply specimen, mode REPORTED or SIMULATED, stage FIRST_ARTICLE, IN_PROCESS or FINAL and acquisition. The acquisition includes a new id, operator, instrument, source, error_source, error_mm and readings keyed by characteristic ID, or csv containing the filled measurements.csv text. Use actual values in mm and booleans for breakthrough. Do not request hashes. A part query lists its inspection_items.

Use inspection.expected_event from the latest inspection.event for append, review, execute and reinspect. Append only new characteristics. Review needs action with kind, owner, containment, corrective_action and approval with confirmed and user_answer. Obtain explicit review. Execute records reported execution with actor, source, detail and completed. A DESIGN_CHANGE requires a separately edited and reviewed new design before completed execution. Reinspect needs a fresh acquisition and after_execution true. Preserve all prior evidence and distinguish dimensional closure from engineering release.

For project audits use `reply` set to `audit` alone. Inspect `audit.stages`, `audit.risks`, `audit.impact` and `audit.cases`. Lead with decisions affected by the changes. Link the live report and part trace. The sealed design snapshot excludes subsequent specimen records. Ask only for unresolved inputs that materially affect the requested decision.

A guided project uses the same two actions in native, MCP and CLI sessions. Keep the exact ID, expected_revision and any request_id across retries. Resume before repeating an interrupted export. If CAD is unavailable, preserve the local draft and check local CAD dependencies. Do not install dependencies automatically. Use delivery for the available engineering files and drawings for the PDF, STEP and BOM.

The project review includes the fitting inventory and feature count. Forward explicit edits such as removable shelves, a left hinged front or a revised band. Moving a span releases incompatible fixed contacts. Use movements for explicit motion and joint_rules only for specific interface overrides. A hinge cup is a mounting study. A slide check screens the panel travel only. Keep the distinction when showing the result.

## Scoped size changes

Resume first and retain the original instruction. A part patch is a separate action. Use changes.part_sizes.H03.thickness_mm to address H03 only, for example. Send null for an existing override to restore its default. Never apply the number to a global field after a rejection. Check the changed part, linked contacts, clearances and inspection criteria. If a requested local feature is unavailable, preserve the previous revision and explain the constraint.



## Function-led structure search

Use the desktop project tools when the product needs one horizontal load-bearing surface. The host interprets what must fit, enter, stay open or be screened. Keep the original language in `concepts.intent`. Translate functional needs into fields. Do not use a product name as a layout. An empty access list means that no opening is required. A continuous surface may not be split. Choose `seams_allowed` only when separate adjacent panels are acceptable.

Here is a synthetic start for comparing a rear screen with open approaches. Its dimensions and service evidence are examples only.

```json
{
  "brief": "Provide a horizontal surface with a closed back and access from the other three sides.",
  "changes": {"width_mm": 1200, "depth_mm": 500, "height_mm": 760},
  "concepts": {
    "intent": "Keep the rear screened and allow front and side access below the work area.",
    "access": ["front", "left", "right"], "screen": "back", "surface": "continuous",
    "min_opening_mm": 380, "min_clear_height_mm": 660,
    "sections": {"deck_mm": [15, 25], "web_mm": [18], "post_mm": [36, 50], "rail_height_mm": [40, 80]},
    "service": {"source": "Synthetic comparison only", "load_N": 100, "elastic_modulus_MPa": 3000, "deflection_limit_mm": 3},
    "objective": "volume", "max_rounds": 3
  }
}
```

Use observations for provisional envelope dimensions. Omit construction, thickness and layout when exploring an uncommitted design. Each section list holds up to four provisional sizes in mm. Supply deck and web gauges for web supports. Supply deck gauge, square post side and transverse rail height for trestles. The rail is as wide as its post. Offer both sets for mixed end conditions. A web spanning a complete end screens that face. Each access face needs at least one unobstructed opening large enough. A recorded project minimum clear width applies to every front bay.

Use only a sourced total uniformly distributed over this deck including its own weight. Supply a common effective modulus for all spans only when applicable. Do not transfer a payload, whole-unit load, stability test or fitting evidence to a different structure. Missing inputs leave geometry available with no eligible winner. Explicit project limits remain in force. Check outside_screen for aspects requiring separate review, including earlier layouts, cost, scoped corrections, visual targets and part-specific evidence.

For an existing revision, pass `concepts` alone alongside `guide.resume` to `i2p_project_continue`. Compare without changing the revision. Inspect the offline `files.concepts` board or use `view: "full"` to inspect each graph and calculation. `files.concept_model` preserves the parametric inputs, contact graph and beam cases. Explain the alternatives, rechecked failure and remaining uncertainty. Do not repeat a stopped search without changed evidence or assumptions.

For an eligible web design on an empty layout, first confirm material and band inputs and authority to create a draft. Send `concept_draft` with the study digest and selected ID from `panel_drafts`, the current resume fields and a fresh request ID. A leading eligible design supplies this object directly in `concepts.concept_draft`. The plugin rebuilds the study and checks each realized member before committing one provisional revision. Review the fresh engineering report separately. Keep frames and hybrid systems in concept review. They have no panel export route.

## Bounded local optimization

Send a standalone optimization object on i2p_project_continue. Never combine it with another edit, inspection, reply or approval. To compare a material change while holding geometry fixed, use the current guide.resume with this field.

```json
{"optimization":{"mode":"compare","objective":"deflection","choices":{"material":["MDF","particleboard"]}}}
```

Use deflection to minimize the largest calculated deflection in mm, net_yield to maximize net sheet utilization or cost to minimize fully priced direct cost in one currency. Offer only permitted alternatives in width_mm, height_mm, depth_mm, thickness_mm, material (particleboard, MDF or plywood), interior_supports, divider_mount or joint_rules. Keeping each current value is always considered. For max_rounds=1 the product of each list length plus one must fit within 16. Unlisted inputs remain fixed. A default deflection comparison without choices can suggest hypothetical changes to width and material.

For an unchanged outer envelope, compare support and connection options with the following field alongside guide.resume.

```json
{"optimization":{"objective":"balanced","choices":{"interior_supports":[1],"divider_mount":["REMOVABLE"]}}}
```

Interior supports 0, 1 or 2 split each original shelf level into 1, 2 or 3 equal bays. Keep the full distributed load per bay for individual screening. Verify remaining clear width for the intended use. Do not transfer targeted part features, ratings or installation constraints across changed topology. The first segment retains its level ID, additional segments use _2 and _3. Inspect added_parts, removed_parts, unresolved_joints, new_open_fits and new_unpriced_items where present.

Use divider_mount FIXED or REMOVABLE. For a specific fitting use joint_rules as a list of maps from current joint IDs to catalog SKUs. Each map is one alternative. Preserve unrelated overrides. Use reserve_N only with declared forces, both stock identities and sourced capacities. Never fabricate a load rating from a SKU.

For balanced ranking the default relative weights are deflection 4, net_yield 2, features 2, hardware 1 and parts 1. To override, set weights with at least two integers between 1 and 100. Include cost only with complete prices. Higher net_yield and reserve_N are preferred, lower values for other metrics. Each metric can also be a single objective. The baseline scores 50. Show score.components and actual quantities. A pareto flag identifies a feasible alternative with no other eligible option at least as good on every selected metric and better on one. Do not promote a REJECTED option. NO_GAIN keeps the last accepted result or the baseline.

For a pre-authorized domain send mode "draft", choices, guide.resume including selection, and a fresh request_id. With a recorded correction_scope, use draft_if_authorized from the current comparison, including its digest. Otherwise a separate compare is optional. To bind a previous explicit comparison pass its study_sha256 inside optimization with the same objective, weights, choices, min_gain and max_rounds. Retry an interrupted write with identical arguments. On stale revision resume and check the new constraints. Stop on NEEDS_INPUT, NEEDS_CHOICES, UNSUPPORTED or NO_IMPROVEMENT until new evidence or options exist. Inspect candidate rejection reasons and never present a trial layout as purchased stock.

Only applied=true means this call wrote the new draft. For a retry or later resume, match optimization_receipt.report_sha256 to the current engineering_review.report_sha256 and check the revision. Treat optimizer-selected values as proposals. A complete calculation still requires independent evidence and explicit review.

## Structural diagnosis

On a start or edit, read engineering_review.structural_reasoning.strategy. Use reply "optimize" for an automatic comparison on resume. Keep explicit project constraints fixed. Inspect the critical load path in engineering_review.structural_reasoning.paths, then the full review for every case. Each branch reports nominal reactions, fitting positions and a base-plane trace. Equal stiffness is a conditional assumption for redundant positions. Missing stiffness, geometry or ratings remains open.

- REDUCE_DEFLECTION compares span, material and layout alternatives at the stated total load.
- CHANGE_FITTINGS compares compatible rated SKUs. Check both stock IDs, the declared force and calculated peak. A combination may be required when several nodes fail.
- REVIEW_CONTACTS and COMPARE_CONTACTS use stability_margin_mm and sourced floor patterns. REVIEW_SLIDING stops the search for revised evidence.
- COMPLETE_GEOMETRY, COMPLETE_SERVICE_INPUTS and COMPLETE_STABILITY_INPUTS require the indicated inputs. Resolve other hard failures before ranking tradeoffs.

Supply changes.floor_contacts_mm as 3 to 32 distinct XY pairs at Z zero. Supply changes.stability with source, mass_kg, center_of_mass_mm (XYZ), gravity_m_s2, min_tipping_margin_mm and load_cases. Each of 1 to 8 cases needs an id and point_loads. Each additional action needs an id, point_mm (XYZ) and force_N (XYZ). Positive Z is up. Use the envelope minimum as origin. Include friction_coefficient for translation and optional contact_options_mm for up to eight sourced alternative patterns. Do not add weight twice. Do not derive assembly mass from a photo or an independent shelf load. After a physical change recheck and resupply the case.

To compare authorized placements send choices.floor_contacts_mm as a list of complete patterns with the stability_margin_mm objective. Keep it separate from geometry changes. Inspect the worst edge distance, required margin and each sliding reserve. A passing screen does not verify individual contact forces, yaw, dynamics, anchorage or physical safety.

Automatic comparisons can re-evaluate methods from locally approved optimizations. Read experience_trials and candidate origin. To compare without local precedents send optimization with reuse_experience false. Explicit choices always take precedence. Never disclose another project's records.

## Decisions and verification

Supply proposed layout observations explicitly. Keep product selection separate from source_type. Supply design_target for image or mixed input at creation. Read collaborative_review.next_action for the selected stage. Follow decision.next_task and guide.resume for technical work on the same revision. Resolve any conflict or failed check first. Record the host opinion separately from edits, user approval and specimen results. Read reply "design plan" separately. Check requirements against the brief, including provisional facts, limit units and source turns. Read pending_evidence for the affected load paths, joints and whole-assembly inputs still needed. Verification rows include the target, method, acceptance test, missing evidence and action. Resolve failures before preference scoring. A trace links the current failure to the earliest observed revision of its current run, the preceding check and concurrent changes. Treat truncated or unavailable history as uncertain. Use rejections to identify locks and violated limits.

Prefer standalone clauses such as "keep overall dimensions unchanged, minimum clear width 500 mm, budget at most 800 CNY, prioritize cost". For structured input the following fields accompany a normal start or edit.

```json
{"changes":{"design_constraints":{"locked":["width_mm","material"],"min_clear_width_mm":500,"min_clear_height_mm":300,"budget":{"amount":"800","currency":"CNY"},"objective":"cost"}}}
```

Merge only requested requirements. A supplied locked array replaces the set. Release with an empty array or clear the full object with null only on explicit direction, separately from changes to protected values. Confirm unresolved prices in the same currency. For RESTORE_CLEARANCE inspect the smallest opening margin in mm. For REDUCE_COST verify complete direct pricing.

For a separate project with these permitted changes, a read-only multi-round comparison can use the following object.

```json
{"optimization":{"objective":"deflection","choices":{"width_mm":[1000,1100],"depth_mm":[380,410],"material":["MDF"]},"max_rounds":4,"min_gain":0.01}}
```

The desktop defaults to three rounds of at most 15 new trials each. Use max_rounds from 1 to 4. An explicit domain limits all follow-up trials. A single round evaluates a finite grid. For multiple rounds the first pass groups supports and mounting, then considers other axes independently. Core returns failed metrics and possible dimensional corrections. A later batch may combine changes from rejected trials. Every calculation starts from the original facts and retains the service loads, locks, evidence and scoring baseline.

Use the same project selection and expected_revision throughout. For example, when the user permits only one additional support and an exterior height of 1332 mm, the following request body fragment authorizes one verified draft. Omit mode or use compare to preview the entire search first.

```json
{"optimization":{"mode":"draft","objective":"deflection","choices":{"interior_supports":[1],"height_mm":[1332]},"max_rounds":3}}
```

Read candidate id, parent, method, changes, failed_checks and rechecked. Compare each reported value against its bound and cite its target. A changed input is a lead, never proof of causality. The receipt retains the selected lineage. CONSTRAINTS_MET means the original failures were rechecked within assumptions on a better candidate. Confirm applied and inspect remaining before reporting a draft. NO_GAIN, BELOW_MIN_GAIN, NO_FURTHER_IMPROVEMENT, NO_FEASIBLE_CHANGE, REPEATED_DESIGN, EXHAUSTED and ROUND_LIMIT end the search. Only resume after a relevant change to the inputs or permitted alternatives. Distinguish a bounded stop from a global optimum. No search approves or exports a design.

## Workshop setup

Continue with the current `guide.resume` and reply "production guide" or "生产交底" alone. Open files.production_guide and verify the revision and digest. The workspace also links each available revision to its own guide. A copy is a static snapshot. Reopen after a change or review. Compare unresolved Agent findings and failed Core check IDs with collaborative_review. Use the separate inspection and delivery actions for live records. Never report a plan as completed work.

For a panel setup study use changes.workshop with a documented source. Set front_bands_mm by part ID for local V minimum edges with V along Y. Use edge_bands_mm for other local edges, with part IDs mapped to any of uMin, uMax, vMin and vMax. Never duplicate a front edge. At adjacent edges, source corner_order as U_THEN_V or V_THEN_U. The second pair caps the first. Check the strip lengths and allowances. List parts in drill_after_banding only for supported broad-face bores. Follow finished_point_mm for those operations and their limits. The substrate point_mm is a cross-check. Never subtract the band twice.

For a separated horizontal member provide a named temporary fixture and two opposing supports rows per shelf. Each row needs receiver, shelf, sku, gap_mm, ordered from_front_mm offsets from the finished front, pin_mm, bore_mm, depth_mm, embed_mm, reach_mm from the receiving face and rise_mm above the pin axis. Source the dimensions and specify actual solids and clearances. Keep occupied space in changes.installation. Check restraint, entry from above, retention, stability and removal separately. A fixture name provides no physical envelope. Keep the assembly restrained. Workshop studies block automatic export and all guides are planning aids only.
