# Industrial plugin architecture

Current version **0.28.0-alpha.1**. Image2Project gives general-purpose agents a common way to describe a product, apply engineering rules and verify deliverables. The host coordinates the task. The user decides the design intent, confirms the nominal design and authorizes external actions.

## Architecture

The five participants describe **who does the work**. The [five-stage workflow](FIVE-STAGE-WORKFLOW.md) describes **when to do it**. One participant can contribute at several stages. A project can use local engineering software without a generation service or a connected machine.

```mermaid
flowchart TD
    A[Host agent] <-->|Intent, evidence and findings| P[Image2Project]
    P <-->|Optional shape candidates| M[Specialist AI models]
    P <-->|Engineering inputs and artifacts| S[Engineering software]
    H[Hardware] -->|Declared limits and measured evidence| P
    A -.->|Authorized host tool| M
    A -.->|Authorized host tool| S
```

Solid arrows show the information each participant contributes. Dashed arrows show how a host can use an existing connection directly. Hardware evidence enters through declared profiles or supported file imports. Live device access is outside the current plugin.

| Participant | Responsibility | What the next participant can rely on |
|---|---|---|
| General-purpose host agent | Understand intent, inspect available evidence, suggest parts and relationships, coordinate tools and obtain decisions. | Observations with a source, explicit hypotheses and actual user decisions. |
| Image2Project | Maintain engineering knowledge, units, algorithms, product rules, versioned Product IR, provider contracts and verification. | A reviewed design revision, unresolved constraints, and checks tied to specific artifacts and jobs where supported. |
| Specialist AI model | Propose shape, appearance or relative proportions when the task benefits from generation. | A candidate for visual review. Scale, hidden construction and material properties need independent evidence. |
| Engineering software | Execute a defined CAD, analysis or process operation with the specified geometry, units and assumptions. | Actual files or numerical results for independent checks within the supported scope. |
| Hardware | Physically prototype, manufacture or measure under separate operational control. | Declared equipment limits for planning and real observations for feedback. A profile alone cannot establish availability, calibration or physical success. |

The shared core owns the engineering rules across Codex, Pi, WorkBuddy, DeepSeek Harness, Claude Code, QwenWork and Doubao. Keep host installation and transport differences in the [host adapters](PLATFORMS.md). See the [runtime architecture](ARCHITECTURE.md) for the implementation split.

## From an image to a proposed structure

[Product discovery](PRODUCT-DISCOVERY.md) implements the advisory handoff. The host declares current capabilities and supplies evidence. The plugin checks source binding, subject scope and structural consistency before proposing next steps. Only the established engineering workflows can save reviewed designs.

Adapt to the evidence and tools available in the current session. Check whether the host can inspect this image, read project files and invoke the required operations. Judge the proposed structure by its evidence, regardless of which agent produced it. A single complete proposal and a guided review over several turns must meet the same engineering checks.

| Available evidence | Host action | Plugin action |
|---|---|---|
| The host can inspect the original and identify parts | Select the subject. Report visible features, occlusions, relationships and reliable annotations. Separate hidden structure proposals from observations. | Bind the source identity, check the supported profile and validate supplied fields and constraints. |
| The host sees the product but cannot resolve a feature | Use the profile's questions and preflight findings to revisit that feature. Ask for a missing view or decision only when it matters. | Derive what follows from known inputs. Retain missing values, identify conflicts and expose the review form where supported. |
| The host cannot inspect the image | Use genuine user observations where the contract permits them. For an explicitly requested new design, use supplied requirements. Otherwise identify the missing evidence. | Preserve the source requirements of the selected route. Leave unsupported recognition or reconstruction incomplete. |

For example, on a furniture poster the host can associate a printed size with the dining table while leaving its unit unconfirmed. A perspective view may suggest tapered supports. Their count behind the tabletop, joint design and internal material can remain unknown. A proposed mounting plate is a design decision. A generated mesh cannot turn that proposal into evidence of the original construction.

Today the reviewed furniture routes cover the open cabinet and [rotating corner shelf](ROTATING-CORNER-SHELF.md). Use `i2p_furniture_reference` for supported observations and `i2p_furniture_parameters` to review the proposed design before `i2p_furniture_save`. A shelf still can show two wings without establishing how they move. Record the intended motion separately. A dining table or sofa has no registered furniture engineering route yet. Keep the observations and describe the missing capability instead of forcing a cabinet or shelf match.

For a concept outside a registered engineering profile, the host can propose a [parametric assembly](PARAMETRIC-STRUCTURE.md). The shared Python solver checks the nominal geometry. Keep observations and proposed members separate, including when they use the same role.

[Structure CAD](STRUCTURE-CAD.md) uses the local CadQuery interpreter to generate concept files for a complete proposal. Its receipt covers a single unapproved preview. The revision-bound cabinet and shelf gateway remains the route for engineering delivery.

## Capability contracts

1. **Discover the actual operation.** Inspect the host's exposed tools, schemas, version, file access and permissions. Use `i2p_doctor` for the local runtime and `i2p_capabilities` for the read-only [provider inventory](../engine/domain/src/i2p_connectors/inventory.json). Its `provider_kind` values are `ai_model`, `engineering_software` and `data_service`. Data services supply references. Hardware has a separate catalog.
2. **Choose a route.** Prefer an authorized, trusted host connection that meets the operation and evidence requirements. Prefer official APIs for AI services and trusted MCP, then APIs, SDKs or CLIs for engineering software. Use a fixed plugin adapter where an operation, consent check, transaction or verification step needs one. A host MCP tool can be available to the agent without being callable by the plugin.
3. **Check readiness and consent.** Read `binding`, `execution_route`, `tool_names` and prerequisites together. An `existing_adapter` covers only its declared operations. A `host_managed` entry needs an actual host tool. A `planned` entry has no plugin execution route. Treat `not_probed` as unknown. Use `i2p_connections_refresh` for supported connections and `i2p_provider_probe` for the selected software and profile. Verify scope, data transfer and cost permissions before sending data or incurring charges.
4. **Check what came back.** Inspect actual artifacts and preserve their provenance, input revision, hashes, warnings and check results where applicable. A provider's success flag cannot establish geometric agreement. Keep missing or failed checks visible even when file generation succeeds.

### Execution and evidence

- **Host tools.** For a host-produced engineering file, inspect `i2p_capabilities.external_artifact_intakes`. Only a matching [external artifact intake](EXTERNAL-ARTIFACT-INTAKE.md) can bind it to a reviewed cabinet revision through `i2p_external_artifact_import` and a fresh `i2p_provider_result` check. The receipt covers the file and its validation. It cannot attest to independent provider identity or prove how the file was produced. Without an applicable intake, keep the file as an external draft.
- **Specialist models.** Tripo's single-image REST adapter uses `connector_tools`. Preserve approved input identity, submission locks, exclusive paid attempts and durable task IDs. Reconcile an ambiguous submission before any new paid action. Meshy is listed as `planned` and `not_connected`.
- **Engineering software.** The `cadquery.assembly` gateway supports nominal cabinet and shelf jobs across all three delivery channels. Only the cabinet supports the separate engineering-only [machined joinery STEP](MACHINED-STEP.md). Python checks the revision, runs CAD and validates the output. Host-side code manages the current job, receipt and Web delivery. Blender exposes fixed rendering, STL export and silhouette relief operations through `connector_tools`.
- **Hardware.** `i2p_hardware_catalog` lists profiles. `i2p_hardware_check` checks supplied profiles and optional job fit against declared limits. Use these constraints during planning. Feed independently acquired measurements back through supported inspection contracts. There is no live machine control, automatic ordering or production release.

For example, the cabinet STEP intake checks closed rectangular solids in the reviewed axes. A shelf STEP with curved panels cannot use that contract. A GLB appearance check, an STL shape check and a [BOM/DXF](BOM-DXF.md) declaration each answer a different question. Report only what the applicable validator established.

### Extending the plugin

Keep domain knowledge, reusable part and assembly rules, mathematical operations and validation in the shared core. Before adding a product or adapter, identify the missing engineering capability and check whether existing components and contracts can express it. A new provider entry or standalone formula alone cannot enable a new product workflow.

Document setup, units, permitted inputs, artifacts, failure behavior and acceptance checks. Use the [local MCP](../mcp/README.md) and [project layout](PROJECT-STRUCTURE.md) for existing interfaces. Keep operations bounded and exclude arbitrary scripts, shell commands and URL forwarding. Keep vendor source checkout pinned and disabled until reviewed. Do not automatically install or upgrade providers. Provider discovery, estimation, execution, polling, cancellation and validation remain distinct capabilities. Advertise only the implemented subset.

## Product IR and engineering tasks

Current cabinet IR is immutable, content-addressed, with source image/recognition, nominal parameters, registered calculations, geometry and contacts, source references, design proposals, unresolved engineering blockers and review transition chain. Optional reviewed material_plan and joinery_plan capture declared material/component inventory and straight-dowel connection decisions; joinery_model derives paired blind holes, local/global frames, nominal constraints and allocation/connectivity checks. An optional tolerance_plan and fit_model add conditional independent worst-case intervals for straight dowels under explicit parallel-axis/from-centered assumptions, with a separate fit report in machined jobs. Optional gdt_plan and gdt_model declare fixed nominal panel A/B/C datums and per-entry-face hole-axis position/orientation requirements. Separately imported fitted-axis evidence is evaluated in the externally realized frame and retained even if it fails. See [datum and inspection](GDT-INSPECTION.md). Optional surface_plan and surface_model add source-bound sampled face limits and a fixed ordered computational datum; separate actual surface point evidence is checked without modifying the design. See [surface inspection](SURFACE-INSPECTION.md). Optional bore_plan and bore_model add source-bound per-hole form and axial sampling requirements based on the reviewed GD&T model. Separate wall-ring measurements use bounded circle/section-center cylinder fitting and guarded sampled radial and axis checks. See [bore inspection](BORE-INSPECTION.md). Optional per-hole zone_search extends the bore declaration with reviewed bounded radial domains and sample limits; the separate bounded bore-zone intake verifies finite-sample optimum intervals and retains prior axis checks. See [bounded radial optimization](RADIAL-ZONE-OPTIMIZATION.md). These models do not remove existing production blockers. See [tolerance and fit](TOLERANCE-FIT.md). See [joinery contract](JOINERY.md). The broader schema target includes requirements, part versions, assemblies/frames, interfaces, CAD/EDA/pattern references, procurement part IDs, material grades, finish, tolerances/GD&T/CTQ, manufacturing process choices, evidence, uncertainty, verification and changes. Keep native engineering files separate from JSON.

Each part should eventually select its process based on material, quantity, tolerances, function and equipment. Purchased parts use sourced specifications rather than guessed geometry. A dependency DAG for selective regeneration and formal release remains planned; current jobs bind the entire product revision.

## Delivery

See [delivery contract](DELIVERY-CONTRACT.md). Engineering data may include:
- Requirements, calculations, material/part specifications, assumptions and risk.
- Native CAD, STEP (verify AP242/PMI support when needed), dimensioned PDF/DXF, assembly and BOM.
- Process-specific STL/3MF/slicer files, CNC tooling/workholding and checked postprocessor output, sheet-metal patterns and bend tables, cutting layouts, mold/forming files, sewing patterns/dies, EDA source and verified manufacturing files.
- Assembly and quality/inspection plans, CTQ, DFM and simulation evidence, material and process standards, revision and release manifest.

Only output supported and relevant formats. Preview/print are distinct from actual production documents. No automated ordering, machine operation or PLM/ERP/MES release.

## Shape-first exploration

For image-led designs, prefer an unapproved early Web review when an authorized specialist model is useful and available. Check account access before submission. After the actual download, call `i2p_web_deliverable` with `purpose=candidate`. The separate receipt and optional ratio report preserve the generated evidence. Review the semantic axes and an independent measured or desired scale anchor. A generated proportion remains a suggestion until reviewed. Use direct CAD for specified parametric designs or when generation is declined or unavailable.

## Engineering verification and feedback

The user confirms the nominal design before final engineering execution. Use a new job for each execution of the same revision. If software or physical feedback changes the design, review the new revision and retain earlier evidence as history. A measured defect and a proposed correction are separate records.

Optional size_inspection in a reviewed tolerance contact adds source-bound actual-size sampling and RFS/MMC/LMC hole-position requirements. A separate functional-size evidence task evaluates guarded local readings and independently reported full-span envelope/axis/pose records for identified physical pin/two-hole specimens. It uses the reviewed design's diameter limits, preserves all nominal fit results and never asserts virtual-boundary surface or axial/physical fit conformity. See [functional size inspection](FUNCTIONAL-SIZE-INSPECTION.md).

The integrated quality contract binds actual same-specimen evidence to an explicitly checked computational datum correspondence, reuses the existing validators and retains independent subreports. The archived combined evidence is distinct from immutable design revisions and from production authorization. See [quality inspection](QUALITY-INSPECTION.md).

The manufacturing quality-control lifecycle preserves independent, content-addressed case events for observed findings, reviewed action, reported execution and actual reinspection. A completed corrective case is a conditional engineering record, not a production state, physical root-cause proof or new delivery channel. See [manufacturing quality control](MANUFACTURING-QUALITY-CONTROL.md).

The static assembly feasibility route reuses the reviewed cabinet's joinery and tolerance models and evaluates ideal dimensions and shared rigid panel poses. Its sufficient containment and static envelope witness is separate from measured quality, worst-case fit, general pose optimization and assembly motion. See [assembly feasibility](ASSEMBLY-FEASIBILITY.md).

A separate bounded coaxial translation search synthesizes common panel translations from reviewed ideal dimensions and bounded domains, checks restricted linear feasibility, and verifies generated static candidates with the existing assembly kernel. It does not optimize arbitrary rotations, nonlinear collisions or insertion paths. See [coaxial translation search](COAXIAL-TRANSLATION-SEARCH.md).

The reviewed motion route evaluates a fixed initial staged inventory and an explicit ordered list of continuous single-panel linear moves with preinstalled dowels. Exact relative overlap intervals and conservative receiving-bore/foreign-envelope certificates are separate from final static verification and the declared normal tool approach checks. It is not an automatic general assembly planner, physical tool/fixture evaluation or manufacturing approval. See [assembly motion](ASSEMBLY-MOTION.md).

Bounded automatic assembly sequence search extends the verified explicit motion route with a finite state graph, direct/axis-order alternatives, reviewed precedence and source-bound stationary workspace/fixture/tool envelopes. It yields a checked witness or explicitly unresolved outcome without changing Product IR or approving physical work. See [assembly sequence search](ASSEMBLY-SEQUENCE-SEARCH.md).

Structural load screening extends the first cabinet route with source-bound mass/center and mechanical declarations, explicit nominal load paths, an exact unique vertical reaction solve, conditional full-span shelf/top beam checks, joint allowable interaction and floor friction/tipping criteria. It keeps independent fit, geometry, motion, quality and physical structural qualification distinct. No load rating or release is inferred. See [structural load analysis](STRUCTURAL-LOAD.md).

Vertical-member screening extends the load route with first-order side/back axial and biaxial normal stresses, signed elastic axial change and guarded ideal Euler references. Reuse the original load ledger and source-reviewed member properties. Eccentric compression stability, real restraint, local failure, racking and physical qualification remain separate. See [vertical member strength](VERTICAL-PANEL-STRENGTH.md).

The bounded stiffness route adds source-reviewed joint and support springs, optional uniform panel shear, compatible force redistribution and first-order cabinet drift/diagonal checks. It reuses the original independent equilibrium and capacity screen rather than inventing load sharing or suppressing mechanisms. Physical racking, restraint, local and nonlinear stability and manufacturing qualification remain separate. See [structural stiffness](STRUCTURAL-STIFFNESS.md).

The manufacturing process route reconstructs the current cabinet's required panel-cut, edge-band and nominal dowel-hole features from reviewed Product IR/material/joinery inputs. A revision-bound scenario binds those features to declared machine, tool and setup profiles, validates operation precedence and static machine envelopes, and returns a logical route. It deliberately stops before CAM, fixture simulation, live machine connectivity, machine operation and safety approval. See [manufacturing process planning](MANUFACTURING-PROCESS-PLANNING.md).
