# Five-stage iterative workflow

The five stages describe responsibilities, not a one-way state machine. SOLVE ⇄ PROFESSIONAL_EXECUTION ⇄ DELIVER is the core loop; delivery can return directly to SOLVE, and hardware feedback or changed observations can return to any affected earlier stage.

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

Archive original image and its hash; inspect actual content. Identify category, visible parts, target subject, relationships and design intent. Record visible, inferred and unknown details separately. Select a registered industry profile; do not force a match. Replication/redesign requires image-bound recognition. Explicit new designs may select a profile directly. The host/user supplies the semantic classification; automatic feature detection is not implemented.

## 2. Solve and complete the design

Use registered, versioned deterministic functions before asking questions. Reuse known inputs and observations, derive parameters mathematically, proactively search applicable manufacturer/model technical specifications and materials/standard parts, then propose reasonable missing nominal design choices. Parameter references include source URL, publisher, document locator, date, unit, match/applicability. Distinguish exact-model specifications, reference products, material/component data, and engineering references. References only fill missing fields; preserve differences. Treat host-reported retrieval as unverified until applicable evidence is checked. Design proposals fill remaining gaps with rationale. Never invent measurements, standards, approval or algorithms. Ask only essential unresolved decisions and consolidate review.

Cabinet preflight (furniture.open_cabinet_preflight) returns NEED_PARAMETERS, CONFLICT or MATH_SOLVED. Inputs may be partial; null means unknown. i2p_furniture_parameters produces an offline HTML review with known, referenced, inferred and proposed values, conflicts and derived dimensions. The user exports JSON or confirms equivalent explicit values; i2p_furniture_save recalculates and rejects unresolved geometry without moving HEAD. Save reference_sha256, parameter_sources, design_proposals and current revision/source binding as applicable. Recompute only when inputs or evidence change. Stop an unproductive loop and identify missing capabilities. MATH_SOLVED is nominal geometry, not measured accuracy or production validation.

## 3. Professional execution

Use selected registered providers against the reviewed Product IR. AI models generate or refine shape, appearance and texture candidates, and may assist earlier recognition. Engineering software generates precise geometry, validation, simulation, process calculations and native files. Data services supply sourced inputs. Models prefer API; software prefers trusted MCP, then API/SDK/CLI. Use i2p_capabilities and i2p_connections_refresh before use; inspect the actual route and dependency probe. Never automatically update pins or invoke arbitrary tools/code.

For regular cabinets, choose deterministic geometry and CAD without requiring Tripo. For organic shapes, Tripo may provide a candidate that engineering software can refine; use mixed routes per part if supported. Cadquery.assembly is registered in the gateway. Tripo uses dedicated REST tools with separate paid approval. Meshy and other planned providers are not executable. Actual conflicts go back to solving; missing dependencies do not require new dimensions.

## 4. Deliver and verify

Web appearance, a physical-shape prototype file, and production-oriented engineering data are the only top-level delivery channels. All reference the current reviewed Product IR but may use different representations. Verify job receipt, artifact hashes, intended purpose and check scope using i2p_provider_result. Use the categorized delivery index and record user/engineering feedback. Preserve old job files and revision history. No complete production release state machine exists yet.

## 5. Optional hardware

Known equipment profiles can constrain earlier design and process planning. Actual hardware connection, status/calibration and machine-specific preparation belong here. Actual device operation, external transfer, paid actions and production release require separate authorization and applicable engineering validation. Current profiles and printer/panel-saw fit checks do not connect, issue G-code, order or release production. A real physical result may trigger a new design iteration.

See [project layout](PROJECT-STRUCTURE.md), [delivery contract](DELIVERY-CONTRACT.md) and [reference fitting](../skills/image2project/references/furniture-reference.md).
