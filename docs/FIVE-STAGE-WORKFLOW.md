# Five-stage iterative workflow

The five stages describe responsibilities, not a one-way state machine. Start with recognition, obtain a provisional 3D shape from a registered specialist AI model, inspect its proportions and show an unapproved Web preview. RECOGNIZE ⇄ SOLVE ⇄ PROFESSIONAL_EXECUTION ⇄ DELIVER form a design loop. Early model generation and Web review can occur before parameter confirmation; final engineering execution and delivery require a reviewed revision.

| Feedback | Return stage | Version rule |
|---|---|---|
| Recognition mismatch | RECOGNIZE | Rebind source and review |
| Dimension, function, CMF, material or structure change | SOLVE | Recompute and confirm changed design |
| Model output mismatch or missing dependency | PROFESSIONAL_EXECUTION | New job if design unchanged |
| Presentation or document export only | DELIVER | Do not re-enter valid dimensions |
| Prototype scale only | PROFESSIONAL_EXECUTION | Do not change product dimensions |
| Manufacturing constraint | SOLVE | Recheck design and process constraints |
| Device connection problem | CONNECT_HARDWARE | Do not change unrelated design |

Use i2p_iteration_feedback with the actual revision, feedback kind, observation and optional provider job. Use i2p_project_history for recorded events and transition history. Feedback does not edit HEAD or authorize an action. Current cabinet execution regenerates the three draft channels together; selective job reuse is a future capability.

## 1. Recognize

Archive original image and its hash; inspect actual content. Identify category, visible parts, target subject, relationships and design intent. Record visible, inferred and unknown details separately. Select a registered industry profile; do not force a match. Replication/redesign requires image-bound recognition. Explicit new designs may select a profile directly. The host multimodal model/user supplies semantic classification and reliable visual annotations. No separate detector is required. Optional annotation_context binds the original raster identity, coordinate space, origin and limitations; numerical rectification parity checks are not semantic or metrological verification.

### Early shape exploration and Web review

After identifying and confirming the subject and obtaining any required image-transfer/payment authorization, prefer a registered Tripo or Meshy shape-generation route. Use i2p_capabilities and i2p_connections_refresh. Today Tripo has a REST adapter; Meshy remains a planned provider, not an executable route. Download a candidate and call i2p_web_deliverable with purpose=candidate before model locking. The separate Web snapshot is explicitly unapproved and does not update the final delivery or Product IR HEAD. Local trimesh inspection measures static generated-scene axis-aligned extents and ratios; if unavailable, the Web preview may still be shown with proportions marked unavailable. Confirm semantic width/height/depth axes from actual views. Generated proportions are not measurements of the original. Use a real or desired reference dimension to propose remaining nominal dimensions; retain image and specification conflicts. Early Web review is a provisional use of the existing Web channel, not a fourth delivery.

## 2. Solve and complete the design

Pass shape_reference to i2p_furniture_parameters with the actual preview_id and receipt_sha256, axis_map (width_mm, height_mm, depth_mm mapped to distinct x/y/z axes), axis_review (confirmed=true and actual user_answer) and anchor_field (width_mm, height_mm or depth_mm). Choose an independent real or desired nominal anchor; supply it if known, or let the user enter it and fill empty overall dimensions in the form. The registered geometry.shape_ratio_scale algorithm reuses the native ratio kernel. Existing user-confirmed, image-derived and applicable sourced values take precedence; shape ratios fill only remaining overall dimensions, before general design proposals. Show differences; do not silently override. After an anchor edit, refresh only untouched generated suggestions or explicitly keep them as manual targets; preserve independent inputs. Preserve shape_reference on export/import. The save path revalidates source, receipt and artifact hashes, recalculates from the final confirmed anchor, and records actual adopted or changed dimensions and calculation provenance in the revision shape_binding. A shape reference is not permission to manufacture or pay for another generation.

Use registered, versioned deterministic functions before asking questions. Reuse known inputs and observations, derive parameters mathematically, proactively search applicable manufacturer/model technical specifications and materials/standard parts, then propose reasonable missing nominal design choices. Parameter references include source URL, publisher, document locator, date, unit, match/applicability. Distinguish exact-model specifications, reference products, material/component data, and engineering references. References only fill missing fields; preserve differences. Treat host-reported retrieval as unverified until applicable evidence is checked. Design proposals fill remaining gaps with rationale. Never invent measurements, standards, approval or algorithms. Ask only essential unresolved decisions and consolidate review.

Cabinet preflight (furniture.open_cabinet_preflight) returns NEED_PARAMETERS, CONFLICT or MATH_SOLVED. Inputs may be partial; null means unknown. i2p_furniture_parameters produces an offline HTML review with known, referenced, inferred and proposed values, conflicts and derived dimensions. The user exports JSON or confirms equivalent explicit values; i2p_furniture_save recalculates and rejects unresolved geometry without moving HEAD. Save reference_sha256, parameter_sources, design_proposals and current revision/source binding as applicable. Recompute only when inputs or evidence change. Stop an unproductive loop and identify missing capabilities. MATH_SOLVED is nominal geometry, not measured accuracy or production validation.

## 3. Professional execution

Use an actual authorized host specialist tool or an existing registered adapter against the reviewed Product IR. Prefer documentation and reuse over a new vendor-specific implementation. For host-direct outputs record the operation/schema, version, input revision, units, actual files, hashes, checks and limitations; until an implemented intake accepts them, show them only as separate external drafts. AI models generate or refine shape, appearance and texture candidates, and may assist earlier recognition. Engineering software generates precise geometry, validation, simulation, process calculations and native files. Data services supply sourced inputs. Models prefer API; software prefers trusted MCP, then API/SDK/CLI. Use i2p_capabilities and i2p_connections_refresh before use; inspect the actual route and dependency probe. Never automatically update pins or invoke arbitrary tools/code.

Prefer early shape exploration for image-led design, including regular cabinets when useful. A direct deterministic CAD route is appropriate if the user has exact nominal constraints, declines generative-model costs, or no model is available. For irregular shapes, use the generated candidate as an appearance reference for engineering software. After parameter review, compare the reviewed nominal geometry with the candidate; revisit recognition, math or generation as needed. Do not pay for another unchanged request without meaningful new inputs and explicit approval. Tripo's existing single-image REST route does not enforce the text constraints or arbitrary CAD parameter values; a deterministic CAD revision is authoritative for nominal engineering geometry. Cadquery.assembly is registered in the gateway. Tripo uses dedicated REST tools with separate paid approval. Meshy and other planned providers are not executable through this plugin; a separately configured host connection may be available, but its output is not an integrated artifact until validated intake exists. Actual conflicts go back to solving; missing dependencies do not require new dimensions.

## 4. Deliver and verify

Web appearance, a physical-shape prototype file, and production-oriented engineering data are the only top-level delivery channels. All reference the current reviewed Product IR but may use different representations. Verify job receipt, artifact hashes, intended purpose and check scope using i2p_provider_result. Use the categorized delivery index and record user/engineering feedback. Preserve old job files and revision history. No complete production release state machine exists yet.

## 5. Optional hardware

Known equipment profiles can constrain earlier design and process planning. Actual hardware connection, status/calibration and machine-specific preparation belong here. Actual device operation, external transfer, paid actions and production release require separate authorization and applicable engineering validation. Current profiles and printer/panel-saw fit checks do not connect, issue G-code, order or release production. A real physical result may trigger a new design iteration.

See [project layout](PROJECT-STRUCTURE.md), [delivery contract](DELIVERY-CONTRACT.md) and [reference fitting](../skills/image2project/references/furniture-reference.md).
