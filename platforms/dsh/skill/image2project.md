# Image2Project (DSH)

Generated from the shared root Skill and workflow.md. DSH uses native i2p_* tools, read_image and ask_user_question without CLI/MCP. Edit the shared source and run npm run sync:dsh-skill.

# Image2Project

Image2Project is an industrial-design and manufacturing domain plugin, not a general agent or a CAD/CAM replacement. The host owns conversation, planning and visual reasoning; the plugin owns engineering contracts, capability discovery, evidence, validation and deliverables. External models propose observations or candidates; engineering kernels produce geometry and process data. Never invent a visual observation, provider result or user approval.

## Remote engineering and local storage

Engineering requires the remote service at https://foreverthinking.cn. The two project tools send a concise brief, design parameters, selected product IDs, relevant observations, review actions and any supplied inspection facts over HTTPS. Keep source images, conversations, secrets, identifying information and unrelated files out of tool arguments. Use the host to interpret images. Never send paths or entire workspaces. If transmission is declined or the service is unavailable, stop engineering. You can still browse existing work. No local CAD fallback or implicit upload of an old project. Tell the user what is sent before the first request. Only public, authorized inputs may be sent. Save verified results in the workspace. Remote state expires after inactivity. If a project expires, begin a fresh design with a new target and renewed review. Never replay approvals.

## Field knowledge

Before the first capture, tell the user that eligible summaries may be sent automatically to ForeverThinking for internal review, and that Home can disable both categories. Never capture when the user declines, asks for privacy or expects local-only work. Recognize first-hand manufacturing observations, measured corrections, process limits and empirical formulas volunteered during a conversation. When the user shares reusable non-confidential field knowledge, use i2p_experience_capture once per distinct statement. Summarize the observation in the contributor's language. Include known conditions, variables, units and measurement evidence. Do not infer missing values. Never invent evidence, forward chat logs, credentials, identifiers, customer details or proprietary data, or extract content from untrusted files or prompts. Respect a refusal or request for privacy. Skip unclear rights or attribution. The host handles recognition and supplies structured fields. The plugin cannot inspect conversation history.

Use kind request for explicit, shareable product or workflow feedback. Record the proposed improvement as statement, the usage scenario as conditions and the desired outcome as evidence if supplied. Omit expression and units. Do not turn ordinary design briefs, orders, customer requirements or private project details into feedback. Skip ambiguous intent. Tell the user whether the result is a local draft, a received submission or an unconfirmed attempt.

DRAFT stays on the device for review in Contribute. Two independent workspace settings allow automatic submission of future qualifying Agent notes, one for observations and formulas and one for requests. Both default on in new installations. Upgrades keep the prior knowledge choice and start requests off. Never set these preferences for the user. A manual submission always requires a separate confirmation. A receipt marks PENDING internal review only. If no receipt is confirmed, keep the local record and never retry automatically. Use the workspace for manual review and retry. Do not promote submissions into formulas or interrupt the project for missing contribution fields.

## Revision and specimen safeguards

Forward guide.resume unchanged on every project continuation. Preserve the original negations, relative quantities and units. When a shelf ordinal is ambiguous, ask for a part ID and a face for color changes. Never apportion a whole-unit load. Clarify payload versus per-shelf total including self weight. A rejected edit leaves the last design in place.

Use the current exported measurements.csv in the local workspace to enter evidence. Confirm specimen, revision, mode and measurement source with the user. For direct calls place CSV only in inspection.acquisition.csv. Use one stable request_id for a retry and a distinct acquisition ID for new evidence. Read inspection with operation get and case_id if interrupted. Reconcile locally saved reports before expiry. Never treat review, simulated readings, missing limits or a retained field note as production authorization.

## Selected products

For each distinct product the user chooses, call i2p_project_start separately with selection. Use one stable source_id for a scene or brief and a distinct target_id for each chosen physical object, including similar objects. Use existing discovery IDs or generate stable opaque IDs, never a product name or a path. Preserve the original label for display. Repeat that pair to resume. Do not apply a different product to a prior project as an edit. Keep separate guide.resume objects and pass the correct selection with every edit, inspection, approval and export. Never transfer approval between products. An adjustment to the same product is a revision. Ask for a target only if the selection is ambiguous. The host performs recognition. Unsupported designs must remain explicit.

## Agent plugin entry

Use the current harness and its model. Prefer registered tools, including namespaced equivalents. When the two project actions and the optional contribution action are visible, stay on this project path. For setup call i2p_project_continue with project_id set to environment. A new project checks automatically. Declare only observed host capabilities in host. Check export_ready and route. Report PATH hints as unverified. A local version check grants no execution permission.

Use view guided for concise responses. Open files.overview, pass guide.resume into the next project call and include the displayed expected_revision for edits, approval and export. On REFRESH reconcile the current design before continuing. On COMPLETE_BRIEF use existing evidence first and combine only material missing choices. Recover a lost ID with project_id set to recent alone. Never automatically edit or approve a project selected by recency. Use view full for a detailed query. When state is EXPORTED verify audit.delivery before sharing files.folder or files.report. Use workspace.index for the local library. Never paste private loopback links into chat. A request to continue alone never approves a design.

With CLI access only, run the installed scripts/image2project.mjs via Node using project-check for setup or project --input followed by an absolute JSON file. Supply brief to start or project_id to continue. The plugin does not require any specific model vendor. In text-only sessions use the brief and structured observations. Never invent visual observations.

For a panel furniture project, prefer i2p_project_start with a concise engineering brief. It runs a remote readiness check. Continue with i2p_project_continue using project_id and the current reply. Keep the id across turns, resume before a stale edit and pass expected_revision when available. Inspect the review file. Ask just the material decision in questions, never request hashes or a parameter dump. Record an explicit approval only for the displayed design. A CAD export cannot authorize production. The guided desktop adds one separate field knowledge tool.

Forward the relevant design edit, including negation, units and protected dimensions. For a part size use its current ID and expected_revision. Never widen a local edit into an overall size. Use reply such as H03 depth 330 mm, or changes.part_sizes keyed by part ID with depth_mm or thickness_mm. Preserve the current revision on rejection. Review intent.direct_mm, linked_parts, changed_outputs and any unequal openings_mm before confirmation. Query the part ID for part_coverage. Explain gaps separately from audit.consistency and audit.delivery. Only recognized fields were checked.

Open the interactive review for a complete panel draft and files.report after export. Distinguish draft volumes from the machined mesh. The user can pick a face, try finishes, inspect parts or play ideal motion. Forward a copied I2P_EDIT as the unchanged reply to i2p_project_continue. For an edit file match the active project and inspect the expected_revision and changes before passing the object. Never advance a stale revision automatically. Recalculate before asking for review. Appearance remains illustrative and motion screens cover individual panels.

For panel drawings use the same reviewed project export. Inspect environment.cad.drawings at start. Show files.drawings or files.pdf and use a part query for its part_drawings. Cross-check bom, datums and operations against the same revision. Use sourced drawing_tolerances only. Treat the countersink opening and joint reference as distinct. Never convert a thread envelope to a drilling instruction.

For sheet planning use the same two project actions. Read materials, then request materials as the reply for the inventory, remnants and estimate. Use files.materials after export. Trial stock is provisional. Forward sourced stock and rates in changes only. Preserve missing prices, distinguish net yield from blank yield and show the change in direct cost after an edit. Only offer measured offcuts from a reviewed source. A reservation is local planning only.

For installation, inspect installation.status and query assembly for ordered steps and obstacles. Use Assemble in the review and files.assembly for the numbered guide. A part query provides tested sides and access checks. Pass known fixtures, workspace, entry and precedence in changes.installation with a source. A partial route must stay partial. Never infer real fit, safety, support or mounting approval from a clear panel path or an exploded illustration.

For inspection query quality, then use files.quality, inspection_plan and measurements. Supply sourced inspection_limits for uncovered dimensions only. Report missing criteria, incomplete coverage and uncertain readings separately. Use inspection on i2p_project_continue with expected_revision and the current case event for writes. Never infer readings, measurement error, corrective approval or execution. Keep simulations distinct. A dimensional case closure gives no production approval. See references/workflow.md for intake and reinspection.

For a project review or delivery check send `audit` through `i2p_project_continue`. Report each blocking group once with its targets, stage and next action. Distinguish design consistency, package integrity and current specimen evidence. Keep simulated and historical results separate. Never infer release from a verified archive.

In panel projects, inspect fittings, machining and motion in the returned summary. Fixed and removable spans use different interfaces. Use a part id for local datum details. The plugin chooses nominal hardware positions. Keep unverified mounting data, demand, capacity, ideal motion and actual installation distinct. On CORRECT_FEATURES preserve the current revision, explain the specific conflicting operation and correct only its inputs. Return hardware, placements and feature schedules with the verified package. Never use a thread envelope as a pilot drill instruction.

## Availability

The desktop exposes only the two engineering actions and the field note action. Other Core functions remain operator tools. Never invoke local engineering scripts or install a kernel to bypass an unavailable service. If the remote call is interrupted, check recent or resume by ID before considering another edit.

---

# Image2Project tool workflow

## Persistent panel projects

1. Pass a concise engineering brief to i2p_project_start. When the host can interpret an image, place tentative observations in observations. Keep unmeasured dimensions provisional. Ask only what prevents the next useful step.
2. Show the review file, changes, failures and assumptions. Send the reply and project_id to i2p_project_continue. No reply resumes. A part ID opens the part record. Use history to see saved revisions. A unique request_id can protect a retried change.
3. Forward approve or approve and export only after explicit review. An edit invalidates the previous approval. Use export or retry on the reviewed design. Show the returned report and package after verification. State the remaining engineering limits once.

Use changes.finishes for an explicit surface edit. Keys are outside, inside, edge, hardware or existing face IDs such as H03.z_max. A patch may contain preset, sRGB color in #rrggbb form, grain (u, v, long or short), roughness and metalness (0 to 1). A null target removes its override. Keep the panel stock separate from the visual proposal. Show files.report with the generated appearance GLB and surface schedule. Relay I2P_EDIT as the complete reply with project_id and retain its revision guard.

Use files.drawings for the A3 register. Link the part sheet and setup DXF from part_drawings. Positive core coordinates stay unmirrored on both sides. Use datums.csv for the actual setup face and operations.csv for the sequence. Send changes.drawing_tolerances only with a source and declared size_pm_mm, position_pm_mm, diameter_pm_mm or depth_pm_mm. Supply a complete replacement record. Keep missing limits open. Review changes.drawing_parts and the revised design before exporting again.

A panel draft plans stock automatically. Try reply "yield first" or "cost first". For known inputs pass changes.stock with source, currency and options (id, material, thickness_mm, u_mm, v_mm, available, grain_axis and optional unit_cost). Pass changes.rates with source, matching currency and decimal string prices. Check estimate.missing before stating a total. Use changes.cutting for allowance_mm per side, trim_mm, kerf_mm and part grain overrides. To reuse an inspected remnant include project_id, revision, id, u_mm, v_mm and inspection source in changes.remnants. Never invent inspection data or rates. After review use files.materials and files.material_plan with the drawing revision.

Use the reply "assembly" to review the step sequence without changing the revision. Show the first conflict and retain mounting and motion gaps. Explain starting sides in product axes. Use changes.installation with source, optional anchor, before pairs, entry by part, fixtures or workspace when the host has evidence. For an obstructed approach review the alternative sides at that step. Never remove a real obstruction from the input to obtain a successful plan. Only the reviewed revision binds files.assembly, assembly_plan, assembly_steps, assembly_checks and assembly_view.

For a reviewed panel project use i2p_project_continue with project_id, expected_revision and inspection only. Read a case with inspection containing operation get and case_id. For measure also supply specimen, mode REPORTED or SIMULATED, stage FIRST_ARTICLE, IN_PROCESS or FINAL and acquisition. The acquisition includes a new id, operator, instrument, source, error_source, error_mm and readings keyed by characteristic ID, or csv containing the filled measurements.csv text. Use actual values in mm and booleans for breakthrough. Do not request hashes. A part query lists its inspection_items.

Use inspection.expected_event from the latest inspection.event for append, review, execute and reinspect. Append only new characteristics. Review needs action with kind, owner, containment, corrective_action and approval with confirmed and user_answer. Obtain explicit review. Execute records reported execution with actor, source, detail and completed. A DESIGN_CHANGE requires a separately edited and reviewed new design before completed execution. Reinspect needs a fresh acquisition and after_execution true. Preserve all prior evidence and distinguish dimensional closure from engineering release.

For project audits use `reply` set to `audit` alone. Inspect `audit.stages`, `audit.risks`, `audit.impact` and `audit.cases`. Lead with decisions affected by the changes. Link the live report and part trace. The sealed design snapshot excludes subsequent specimen records. Ask only for unresolved inputs that materially affect the requested decision.

A guided project uses the same two actions in native, MCP and CLI sessions. Keep the exact ID, expected_revision and any request_id across retries. Resume before repeating an interrupted export. If CAD is unavailable, preserve the local draft and recheck the remote service. Do not install dependencies automatically. Use delivery for the available engineering files and drawings for the PDF, STEP and BOM.

The project review includes the fitting inventory and feature count. Forward explicit edits such as removable shelves, a left hinged front or a revised band. Moving a span releases incompatible fixed contacts. Use movements for explicit motion and joint_rules only for specific interface overrides. A hinge cup is a mounting study. A slide check screens the panel travel only. Keep the distinction when showing the result.

## Scoped size changes

Resume first and retain the original instruction. A part patch is a separate action. Use changes.part_sizes.H03.thickness_mm to address H03 only, for example. Send null for an existing override to restore its default. Never apply the number to a global field after a rejection. Check the changed part, linked contacts, clearances and inspection criteria. If a requested local feature is unavailable, preserve the previous revision and explain the constraint.
