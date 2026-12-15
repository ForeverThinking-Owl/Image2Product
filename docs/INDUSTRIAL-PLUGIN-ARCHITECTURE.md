# Industrial plugin architecture

## Architecture

The host agent and Image2Project lead product design together. Image2Project delegates quantitative work to Image2Project-Core. All three contribute to engineering review, and the user retains the decision to approve a particular design. Each participant has a different question to answer.

| Reviewer | Question | Evidence and action |
| --- | --- | --- |
| Host agent | Does the proposal serve this user in this environment? | Interpret images and the brief, distinguish observation from hypothesis, check applicability, find sources, explain tradeoffs and request the few decisions still needed. Report a scoped assessment when the host has done that work. |
| Image2Project | Is the right information present and consistent for this stage and revision? | Bind the subject, preserve constraints and input origins, reconcile requirements, parts, operations, files and evidence. Group repeated gaps and route each issue to the person or tool that can resolve it. |
| Image2Project-Core | What follows from these inputs under these assumptions? | Evaluate applicable mathematical models and validated empirical formulas. Report targets, values, units, limits, margins, missing inputs, failures and the scope of each calculation. Keep the result reproducible. |

```mermaid
flowchart LR
  U[User] <-->|Intent and decisions| H[Host agent]
  H <-->|Proposals, evidence and questions| P[Image2Project]
  P <-->|Inputs, methods and checks| K[Image2Project-Core]
  P --> R[Review for one stage and revision]
  R --> H
  P <-->|Authorized local operation| E[Engineering software]
  P -.->|Optional field contribution| C[Image2Project-Cloud]
```

The five participants in the broader industrial workflow are the host, Image2Project, specialist models, engineering software and hardware. Core provides the calculation layer within that workflow. External models can propose shapes. Engineering software can produce artifacts. Equipment profiles and measured observations can supply evidence. Check actual access, consent, input identity and validation coverage before relying on any of them. The desktop has no machine control.

Cloud is optional. A local project requires no project upload, remote review, model key in the plugin or Cloud service. The host chooses its own model and network policy. Treat a shared reference, a private field submission and a verified project input as different records. No review automatically promotes a submitted formula into executable code.

## Design and review loop

1. **Interpret.** The host identifies the selected subject, intended use, hard constraints, preferences and gaps in the evidence. Use provisional observations for hypotheses. Preserve negation, units, part scope and original measurements.
2. **Propose.** The plugin recovers the correct project and revision. Select `proposal_mode` value `host` when the agent supplies the layout. Prefer structured changes for explicit, unambiguous requirements. Check the current constraints before editing. Existing natural-language parsing and panel proposal defaults remain available for compatibility.
3. **Calculate.** Core evaluates the declared inputs and reports applicability. A calculation that requires a missing load or limit stays open. Hypothetical geometry and material values remain proposals.
4. **Review.** The plugin presents the stage, the host assessment if supplied, the project checks and the quantitative results together. Missing input, a measured failure and an unreviewed hypothesis have different remedies. Do not average them into a score.
5. **Resolve.** The agent checks existing evidence, retrieves authorized references and asks only for decisions that still affect the design. The plugin applies authorized changes to a new revision, requests fresh calculations and exposes the new findings. Stop if there is no new evidence, different permitted choice or necessary decision.
6. **Deliver.** The user explicitly approves the displayed design and requests the supported outputs. Verify the package independently. Inspection uses separately identified specimens, measurements and criteria. A reviewed design or verified package never grants production authority.

### Stage and state

The review stage sets the question being asked. It does not change the stored design state, approve the project or mark deferred work complete. The [five-stage operator workflow](FIVE-STAGE-WORKFLOW.md) describes a different lifecycle for specialist routes.

| Review stage | What to discuss |
| --- | --- |
| `concept` | Intended use, subject identity, feasibility, unsupported assumptions |
| `scheme` | Envelope, layout, material candidates, user constraints |
| `detail` | Part geometry, interfaces, loads, verification limits and margins |
| `process` | Stock, prices, operations, tolerances, assembly and equipment assumptions |
| `delivery` | Approval scope, current revision, matching artifacts, BOM and audit |
| `inspection` | Actual specimen identity, readings, limits, uncertainty, follow-up |

**Example.** A change from 836 to 900 mm width increases the clear span from 800 to 864 mm in a model with two 18 mm side panels. The host should check whether the intended contents still fit. The plugin should preserve depth and height, report affected parts and group the two shelf checks by their shared missing inputs. Core can verify the dimensions while leaving deflection unresolved until the total distributed load and the permissible deflection are known. An incomplete quote can wait during appearance review. It still blocks a complete cost claim.

### Conflicts and authority

- Keep an observed failure visible even when another check lacks evidence. The host may challenge the assumptions and request a recalculation. Its assessment cannot override an existing numerical result.
- Bind every finding to its source and revision. Record a missing host assessment as missing. Never infer approval from an advisory note, user silence, a previous revision or an existing delivery.
- A design change needs its own request. A new review of archived numbers leaves the underlying engineering report intact. A different evidence source or calculation basis requires a fresh calculation before claiming a changed result.
- Keep material properties, test results, limits and permissions in their original scope. The [project audit](PROJECT-AUDIT.md) independently reports consistency, package integrity and inspection evidence.

## From an image to a proposed structure

The desktop relies on actual host vision or user observations. In a scene with more than one object, use stable source and target identities. Mark occluded parts as proposed. Keep dimensions without reliable units unresolved. An independent measurement or desired dimension can anchor the design. A generated mesh alone cannot establish hidden construction, materials or actual scale.

Use the two [panel actions](PROJECTS.md) for supported assemblies. For other work inspect the active session first. The standalone operator routes for [discovery](PRODUCT-DISCOVERY.md), [industry review](INDUSTRIES.md) and [concept CAD](STRUCTURE-CAD.md) have their own input and evidence contracts.

## Capability contracts

1. Inspect the actual tool list, schemas, file access, permissions and software availability. Use the desktop environment query before offering CAD. Only an operator session that exposes `i2p_capabilities` can query that wider registry.
2. **Choose a route.** Prefer an authorized, trusted host connection that meets the operation and evidence requirements. Prefer official APIs for AI services and trusted MCP, then APIs, SDKs or CLIs for engineering software. Use a fixed plugin adapter where an operation, consent check, transaction or verification step needs one. A host MCP tool can be available to the agent without being callable by the plugin.
3. **Check readiness and consent.** Read `binding`, `execution_route`, `tool_names` and prerequisites together. An `existing_adapter` covers only its declared operations. A `host_managed` entry needs an actual host tool. A `planned` entry has no plugin execution route. Treat `not_probed` as unknown. In a matching standalone operator session use `i2p_connections_refresh` for supported connections and `i2p_provider_probe` for the selected software and profile. Verify scope, data transfer and cost permissions before sending data or incurring charges.
4. **Check what came back.** Inspect actual artifacts and preserve their provenance, input revision, hashes, warnings and check results where applicable. A provider's success flag cannot establish geometric agreement. Keep missing or failed checks visible even when file generation succeeds.

### Execution and evidence for specialist routes

The following references describe separate operators and extensions. They require their own registered actions and permissions. The desktop project package covers the [documented panel outputs](PROJECTS.md).

- **Host tools.** For a host-produced engineering file, inspect `i2p_capabilities.external_artifact_intakes`. Only a matching [external artifact intake](EXTERNAL-ARTIFACT-INTAKE.md) can bind it to a reviewed cabinet revision through `i2p_external_artifact_import` and a fresh `i2p_provider_result` check. The receipt covers the file and its validation. It cannot attest to independent provider identity or prove how the file was produced. Without an applicable intake, keep the file as an external draft.
- **Specialist models.** Tripo's single-image REST adapter uses `connector_tools`. Preserve approved input identity, submission locks, exclusive paid attempts and durable task IDs. Reconcile an ambiguous submission before any new paid action. Meshy is listed as `planned` and `not_connected`.
- **Engineering software.** Use component CAD and the named industry review tools with preserved inputs and receipts.
- **Hardware.** `i2p_hardware_catalog` lists profiles. `i2p_hardware_check` checks supplied profiles and optional job fit against declared limits. Use these constraints during planning. Feed independently acquired measurements back through supported inspection contracts. There is no live machine control, automatic ordering or production release.

For example, the cabinet STEP intake checks closed rectangular solids in the reviewed axes. A shelf STEP with curved panels cannot use that contract. A GLB appearance check, an STL shape check and a [BOM/DXF](BOM-DXF.md) declaration each answer a different question. Report only what the applicable validator established.

### Extending the plugin

Keep design orchestration and product decisions in the plugin and host. Keep the reusable mathematical operations, formula applicability checks and deterministic validation in Core. Before adding a product or adapter, identify the missing engineering capability and check whether existing components and contracts can express it. A new provider entry or standalone formula alone cannot enable a new product workflow.

Document setup, units, permitted inputs, artifacts, failure behavior and acceptance checks. Use the [local MCP](../mcp/README.md) and [project layout](PROJECT-STRUCTURE.md) for existing interfaces. Keep operations bounded and exclude arbitrary scripts, shell commands and URL forwarding. Keep vendor source checkout pinned and disabled until reviewed. Do not automatically install or upgrade providers. Provider discovery, estimation, execution, polling, cancellation and validation remain distinct capabilities. Advertise only the implemented subset.

## Product IR and engineering tasks

Current industry studies use source-bound project data and content-addressed review records. Older product-specific revision contracts are historical.

Each part should eventually select its process based on material, quantity, tolerances, function and equipment. Purchased parts use sourced specifications rather than guessed geometry. A dependency DAG for selective regeneration and formal release remains planned; current jobs bind the entire product revision.

## Delivery

For the desktop use [project delivery and audit](PROJECT-AUDIT.md). The broader [delivery contract](DELIVERY-CONTRACT.md) describes potential formats for specialist routes. Check actual support for each requested format.
- Requirements, calculations, material/part specifications, assumptions and risk.
- Native CAD, STEP (verify AP242/PMI support when needed), dimensioned PDF/DXF, assembly and BOM.
- Process-specific STL/3MF/slicer files, CNC tooling/workholding and checked postprocessor output, sheet-metal patterns and bend tables, cutting layouts, mold/forming files, sewing patterns/dies, EDA source and verified manufacturing files.
- Assembly and quality/inspection plans, CTQ, DFM and simulation evidence, material and process standards, revision and release manifest.

Only output supported and relevant formats. Preview/print are distinct from actual production documents. No automated ordering, machine operation or PLM/ERP/MES release.

## Shape-first exploration

For image-led designs, prefer an unapproved early Web review when an authorized specialist model is useful and available. Check account access before submission. After the actual download, call `i2p_web_deliverable` with `purpose=candidate`. The separate receipt and optional ratio report preserve the generated evidence. Review the semantic axes and an independent measured or desired scale anchor. A generated proportion remains a suggestion until reviewed. Use direct CAD for specified parametric designs or when generation is declined or unavailable.

## Engineering verification and feedback

Use the [operator reference index](README.md#specialist-and-historical-references) for the independent quality, motion, structural and manufacturing scenarios. Their inputs and limits stay attached to the original evidence. The active desktop [inspection flow](PROJECT-QUALITY.md) keeps specimen histories separate from the design journal. A corrective proposal needs its own review and any applicable reinspection before claiming improvement.
