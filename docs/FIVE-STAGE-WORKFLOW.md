# Five-stage iterative workflow

This is the broader operator lifecycle. For the local panel plugin use the [desktop protocol](AGENT-PLUGIN.md) and [six review stages](INDUSTRIAL-PLUGIN-ARCHITECTURE.md#stage-and-state). An operator tool listed here requires separate registration.

Start at the [agent entry point](AGENT-PLUGIN.md). Use [persistent panel projects](PROJECTS.md) for revisioned design, [industry review](INDUSTRIES.md) for explicit assemblies, and the [recovery map](PROJECT-STRUCTURE.md#entry-points-and-recovery) for existing records.

The stages describe how a project progresses. See [the participants and review roles](INDUSTRIAL-PLUGIN-ARCHITECTURE.md#architecture) for who supplies evidence, performs work and checks the results. RECOGNIZE ⇄ SOLVE ⇄ PROFESSIONAL_EXECUTION ⇄ DELIVER form a design loop. For image-led work, prefer an authorized provisional shape and early Web review when useful. A specified parametric design can proceed directly to solving. Final engineering execution and delivery require a reviewed revision. Hardware is optional.

| Feedback | Return stage | Version rule |
|---|---|---|
| Recognition mismatch | RECOGNIZE | Rebind source and review |
| Dimension, function, CMF, material or structure change | SOLVE | Recompute and confirm changed design |
| Model output mismatch or missing dependency | PROFESSIONAL_EXECUTION | New job if design unchanged |
| Presentation or document export only | DELIVER | Do not re-enter valid dimensions |
| Prototype scale only | PROFESSIONAL_EXECUTION | Do not change product dimensions |
| Manufacturing constraint | SOLVE | Recheck design and process constraints |
| Device connection problem | CONNECT_HARDWARE | Do not change unrelated design |

For project_id use i2p_project_continue. For an existing run with revision evidence use i2p_iteration_feedback and i2p_project_history. Keep the two histories separate.

## 1. Recognize

For partial or multi-product evidence, use [product discovery](PRODUCT-DISCOVERY.md). Start with the host's actual capabilities, review the guide, then analyze subject-specific observations. Refresh the binding after recognition or selection changes. The tools leave the project untouched.

Archive original image and its hash; inspect actual content. Identify category, visible parts, target subject, relationships and design intent. Record visible, inferred and unknown details separately. Select a registered industry profile; do not force a match. Replication/redesign requires image-bound recognition. Explicit new designs may select a profile directly. The host multimodal model/user supplies semantic classification and reliable visual annotations. No separate detector is required. Optional annotation_context binds the original raster identity, coordinate space, origin and limitations; numerical rectification parity checks are not semantic or metrological verification.

### Early shape exploration and Web review

After identifying and confirming the subject and obtaining any required image-transfer/payment authorization, prefer a registered Tripo or Meshy shape-generation route. Use i2p_capabilities and i2p_connections_refresh. Today Tripo has a REST adapter; Meshy remains a planned provider, not an executable route. Download a candidate and call i2p_web_deliverable with purpose=candidate before model locking. The separate Web snapshot is explicitly unapproved and does not update the final delivery or Product IR HEAD. Local trimesh inspection measures static generated-scene axis-aligned extents and ratios; if unavailable, the Web preview may still be shown with proportions marked unavailable. Confirm semantic width/height/depth axes from actual views. Generated proportions are not measurements of the original. Use a real or desired reference dimension to propose remaining nominal dimensions; retain image and specification conflicts. Early Web review is a provisional use of the existing Web channel, not a fourth delivery.

An independent [geometry candidate](STRUCTURE-CAD.md) can be requested after solving a complete parametric structure. If a profile removes a contact, return to the layout and adjust the proposal. Preserve the source binding through review.

## 2. Solve and complete the design

For early rectangular assemblies, use [parametric drafts](PARAMETRIC-STRUCTURE.md) to compare dimensions and contacts. Return to recognition if the proposed parts conflict with the selected object. Preserve the separate profile and revision checks for engineering work.

Use verified preview IDs, axis mapping and an independent scale anchor for shape proposals. Preserve observations and label inferred dimensions.

Use registered, versioned deterministic functions before asking questions. Reuse known inputs and observations, derive parameters mathematically, proactively search applicable manufacturer/model technical specifications and materials/standard parts, then propose reasonable missing nominal design choices. Parameter references include source URL, publisher, document locator, date, unit, match/applicability. Distinguish exact-model specifications, reference products, material/component data, and engineering references. References only fill missing fields; preserve differences. Treat host-reported retrieval as unverified until applicable evidence is checked. Design proposals fill remaining gaps with rationale. Never invent measurements, standards, approval or algorithms. Ask only essential unresolved decisions and consolidate review.

For panel work, examine connections, demand, tolerances, operations and inspection criteria together. Resolve conflicts against the same revision before review. For plush work, preserve the piece geometry, paired seams and allowances.

## 3. Professional execution

Use an actual authorized host specialist tool or an existing registered adapter against the reviewed Product IR. Prefer documentation and reuse over a new vendor-specific implementation. For host-direct outputs record the operation/schema, version, input revision, units, actual files, hashes, checks and limitations; until an implemented intake accepts them, show them only as separate external drafts. The implemented route is i2p_external_artifact_import for nominal open-cabinet CSV, separate rectangular-solid STEP, static untextured GLB, explicitly scaled binary STL, paired declared-material BOM CSV / nominal panel DXF, declared fixed-datum hole-group inspection JSON, sampled surface inspection JSON, and sampled bore inspection JSON and bounded bore-zone inspection JSON and functional-size inspection JSON; see [external intake](EXTERNAL-ARTIFACT-INTAKE.md). AI models generate or refine shape, appearance and texture candidates, and may assist earlier recognition. Engineering software generates precise geometry, validation, simulation, process calculations and native files. Data services supply sourced inputs. Models prefer API; software prefers trusted MCP, then API/SDK/CLI. Use i2p_capabilities and i2p_connections_refresh before use; inspect the actual route and dependency probe. Never automatically update pins or invoke arbitrary tools/code.

Prefer early shape exploration for image-led design, including regular cabinets when useful. A direct deterministic CAD route is appropriate if the user has exact nominal constraints, declines generative-model costs, or no model is available. For irregular shapes, use the generated candidate as an appearance reference for engineering software. After parameter review, compare the reviewed nominal geometry with the candidate; revisit recognition, math or generation as needed. Do not pay for another unchanged request without meaningful new inputs and explicit approval. Tripo's existing single-image REST route does not enforce the text constraints or arbitrary CAD parameter values; a deterministic CAD revision is authoritative for nominal engineering geometry. Cadquery.assembly is registered in the gateway. For complete reviewed nominal joinery, explicitly select cad_mode=machined_joinery without print_scale to generate a separate drilled-panel/dowel STEP set and fresh geometry verification. It does not change HEAD or imply actual fit, tool access or manufacturing approval. See [machined STEP](MACHINED-STEP.md). Tripo uses dedicated REST tools with separate paid approval. Meshy and other planned providers are not executable through this plugin; a separately configured host connection may be available, but its output is not an integrated artifact until a validator for that format accepts it. Actual conflicts go back to solving; missing dependencies do not require new dimensions.

## 4. Deliver and verify

For a persistent project request audit through i2p_project_continue. For industry records use i2p_industry_check. For archived jobs verify the job receipt and artifact hashes with i2p_provider_result. Keep appearance, physical-shape prototype and engineering evidence separate. Digital checks confer no production release.

## 5. Optional hardware

Known equipment profiles can constrain earlier design and process planning. Use `i2p_hardware_catalog` and `i2p_hardware_check` for declared capabilities and job fit. Live device access, calibration and machine commands are outside the current plugin. External transfer, paid actions, device operation and production release each require their own authorization and applicable checks. Independently acquired measurements can inform the next design iteration.

See [project layout](PROJECT-STRUCTURE.md) and [delivery contract](DELIVERY-CONTRACT.md).

Use the [project inspection workflow](PROJECTS.md) for current specimens. For an existing revision-bound inspection case, retain its original [quality control contract](MANUFACTURING-QUALITY-CONTROL.md).

Before proposing a manufacturing or assembly sequence, an explicitly reviewed cabinet static assembly scenario may be checked using cabinet_static_assembly_feasibility_json and the existing external intake/recheck tools. It tests all joints in one pose per panel and records a conditional finite witness or unresolved constraints; it does not generate an insertion path or guarantee physical assembly. Bring actual design/process constraints back through the existing iteration feedback and reviewed revision route. See [assembly feasibility](ASSEMBLY-FEASIBILITY.md).
