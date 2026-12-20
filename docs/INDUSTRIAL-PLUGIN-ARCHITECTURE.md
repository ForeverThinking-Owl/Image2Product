# Industrial plugin architecture

## Architecture

Image2Project is a local plugin for sustained engineering design. The host agent directs modeling and reasoning. Image2Project provides the workspace, engineering tools and evidence attached to each revision. The user retains the decision to approve a particular design. Each participant has a different question to answer.

| Reviewer | Question | Evidence and action |
| --- | --- | --- |
| Host agent | Does the proposal serve this user in this environment? | Interpret images and the brief, distinguish observation from hypothesis, check applicability, find sources, explain tradeoffs and request the few decisions still needed. Report a scoped assessment when the host has done that work. |
| Image2Project | Is the right information present and consistent for this stage and revision? | Bind the subject, preserve constraints and input origins, reconcile requirements, parts, operations, files and evidence. Group repeated gaps and route each issue to the person or tool that can resolve it. |
| Local engineering methods | What follows from these inputs under these assumptions? | Evaluate applicable mathematical models and validated empirical formulas. Report targets, values, units, limits, margins, missing inputs, failures and the scope of each calculation. Keep the result reproducible. |

```mermaid
flowchart LR
  U[User] <-->|Intent and decisions| H[Host agent]
  H <-->|Proposals, evidence and questions| P[Image2Project]
  P <-->|Inputs, methods and checks| K[Local engineering methods]
  P -.->|Optional local process| G[Isolated CAD worker]
  P --> R[Review for one stage and revision]
  R --> H
  P <-->|Authorized local operation| E[Engineering software]
  P -.->|Optional field contribution| C[Image2Project-Cloud]
```

The five participants in the broader industrial workflow are the host, Image2Project, specialist models, engineering software and hardware. The plugin provides the calculation layer within that workflow. External models can propose shapes. Engineering software can produce artifacts. Equipment profiles and measured observations can supply evidence. Check actual access, consent, input identity and validation coverage before relying on any of them. The desktop has no machine control.

Cloud is optional. A local project requires no project upload, remote review, model key in the plugin or Cloud service. The host chooses its own model and network policy. Treat a shared reference, a private field submission and a verified project input as different records. No review automatically promotes a submitted formula into executable code.

## Service boundaries

The host calls Image2Project through MCP or a native adapter. All new projects use one workspace. Engineering tools also operate without projects. The default deliverable is editable production design documentation, with pricing and physical execution separately scoped. In [open projects](WORKSPACE.md#open-designs), the host owns the editable model and its execution. Image2Project saves revision snapshots and displays the exported geometry. In historical panel journals Image2Project owns the editable Product IR, the revision journal and invalidation of dependent results. It runs the 17 desktop methods in process and starts a fixed local worker for each solid CAD job. The desktop never connects to Core. Cloud is optional. Each repository builds and starts without the other two checkouts. Cross-product traffic uses only published MCP or HTTP contracts. Each service owns its process and configuration. Consumers do not read peer registries, import code, spawn peers or exchange files through shared directories. The host and desktop can inspect local records during an outage. New numerical evidence requires a fresh verified result.

The desktop has no service discovery, authentication or remote calculation path. Cloud development is paused. Core is retained for parity checks and the existing optional Cloud gateway pending archival. It receives structured inputs and returns results with their units, method and engine identity. It never opens a project journal or invokes an agent.

The desktop owns proposals, selection, approval and delivery. `desktop.lock.json` pins the local evidence format, method tables, CAD workers and viewer digest. Each calculation receipt identifies the actual engine. A [geometry contract](PROJECT-STRUCTURE.md#geometry-and-review-identity) binds the model and checks to the same revision.

The [Cloud numeric gateway](https://github.com/ForeverThinking-Owl/Image2Project-Cloud#explicit-numeric-jobs) accepts explicit numeric requests for even openings, panel metrics and shelf beam estimates. It calls the independent Core calculation API and checks engine, instance, method, units, provenance and digests. It is loopback-only and opt-in. No desktop workflow automatically forwards jobs. Field intake independently validates the versioned text contract.

Desktop compatibility uses the local evidence format and algorithm identity. Store input and calculation-runtime digests, backend, output units, assumptions and evidence with the invoking revision. Reuse only a matching result. A changed design invalidates dependent checks. Unavailable optional CAD tools leave local history and numerical work accessible. A calculation result grants no design or production approval.

## Design and review loop

1. **Interpret.** The host identifies the selected subject, intended use, hard constraints, preferences and gaps in the evidence. Use provisional observations for hypotheses. Preserve negation, units, part scope and original measurements.
2. **Propose.** The plugin recovers the correct project and revision. The host supplies provisional choices in observations and explicit requirements in changes. Confirm the starting dimensions and preserved fields before editing.
3. **Calculate.** The local engine evaluates the declared inputs and reports applicability. A calculation that requires a missing load or limit stays open. Hypothetical geometry and material values remain proposals.
4. **Review.** The plugin presents the stage, the host assessment if supplied, the project checks and the quantitative results together. Missing input, a measured failure and an unreviewed hypothesis have different remedies. Do not average them into a score.
5. **Resolve.** The agent checks existing evidence, retrieves authorized references and asks only for decisions that still affect the design. The plugin applies authorized changes to a new revision, requests fresh calculations and exposes the new findings. Stop if there is no new evidence, different permitted choice or necessary decision.
6. **Deliver.** The user explicitly approves the displayed design and requests the supported outputs. Verify the package independently. Inspection uses separately identified specimens, measurements and criteria. A reviewed design or verified package never grants production authority.

### Stage and state

The review stage sets the question being asked. It does not change the stored design state, approve the project or mark deferred work complete. See the [project records](PROJECT-STRUCTURE.md#shared-boundaries) for the stored state and evidence.

| Review stage | What to discuss |
| --- | --- |
| `concept` | Intended use, subject identity, feasibility, unsupported assumptions |
| `scheme` | Envelope, layout, material candidates, user constraints |
| `detail` | Part geometry, interfaces, loads, verification limits and margins |
| `process` | Stock, prices, operations, tolerances, assembly and equipment assumptions |
| `delivery` | Approval scope, current revision, matching artifacts, BOM and audit |
| `inspection` | Actual specimen identity, readings, limits, uncertainty, follow-up |

**Example.** A change from 836 to 900 mm width increases the clear span from 800 to 864 mm in a model with two 18 mm side panels. The host should check whether the intended contents still fit. The plugin should preserve depth and height, report affected parts and group the two shelf checks by their shared missing inputs. Local methods can verify the dimensions while leaving deflection unresolved until the total distributed load and the permissible deflection are known. An incomplete quote can wait during appearance review. It still blocks a complete cost claim.

### Conflicts and authority

- Keep an observed failure visible even when another check lacks evidence. The host may challenge the assumptions and request a recalculation. Its assessment cannot override an existing numerical result.
- Bind every finding to its source and revision. Record a missing host assessment as missing. Never infer approval from an advisory note, user silence, a previous revision or an existing delivery.
- A design change needs its own request. A new review of archived numbers leaves the underlying engineering report intact. A different evidence source or calculation basis requires a fresh calculation before claiming a changed result.
- Keep material properties, test results, limits and permissions in their original scope. The [project audit](WORKSPACE.md#delivery-audit) independently reports consistency, package integrity and inspection evidence.

## From an image to a proposed structure

Only the host Agent interprets reference images. The desktop records its observations and checks the new product goals. In a scene with more than one object, use stable source and target identities. Propose internal construction for the new product. Record proposed dimensions separately from measurements. An independent measurement or desired dimension can anchor the design. A generated mesh alone cannot establish hidden construction, materials or actual scale.

Separate visible regions, requested functions and modeled parts. Five visible zones alone establish neither the opening method nor the number of working doors. Use the two [panel actions](PROJECT-STRUCTURE.md#entry-points-and-recovery) for supported assemblies. For other work inspect the active session first.

### Design records and revision rules

1. **Intent.** Preserve source and subject identities, visible features and their relationships, requested functions and protected properties. Correct selection scope by revision. A visible region can span several parts and one part may serve several features.
2. **Construction proposals.** The host compares genuinely different ways to realize that intent, recommends one and explains trade-offs. Each route links features to proposed parts, local geometry, materials, interfaces, processes and assembly order. Preserve evidence gaps for the proposed product. A concept can be compared while strength or shop capability remains open.
3. **Engineering model.** Bind the chosen design to actual Product IR parts, interfaces and operations. Use local methods for supported geometry and calculations. Explicitly flag unsupported profiles and connections. Never substitute an enclosing box as evidence of shape or treat a proposal link as a verified engineering link.

For each revision, check protected properties before committing. Follow changed parts through their connections, process steps and affected engineering claims. Recheck or invalidate dependent results, including views and delivery files. Reject conflicts without changing the accepted revision. Restoring a previous design creates a fresh revision requiring review. Use the same revision for the preview, drawings, bill of materials and checks. Keep concept discussion, maker assessment and production authority separate.

## Capability contracts

1. Inspect the actual tool list, schemas, file access, permissions and software availability. Use the desktop environment query before offering CAD.
2. **Choose a route.** Prefer an authorized, trusted host connection that meets the operation and evidence requirements. Prefer official APIs for AI services and trusted MCP, then APIs, SDKs or CLIs for engineering software. Use a fixed plugin adapter where an operation, consent check, transaction or verification step needs one. A host MCP tool can be available to the agent without being callable by the plugin.
3. **Check readiness and consent.** Check the actual adapter and its declared operations. A host-managed connection requires a tool in the current session. An untested route remains unverified. Verify scope, data transfer and cost permissions before sending data or incurring charges.
4. **Check what came back.** Inspect actual artifacts and preserve their provenance, input revision, hashes, warnings and check results where applicable. A provider's success flag cannot establish geometric agreement. Keep missing or failed checks visible even when file generation succeeds.

## Source and trust boundaries

The [desktop build](PROJECT-STRUCTURE.md#desktop-build) verifies the local format, client inventory and viewer digest. Portable, standalone and DSH distributions share the desktop implementation. Doubao launches a matching CLI.

Keep host-specific differences at the adapter boundary. Use Python for business orchestration, evidence validation and computation, Node for existing host and CLI/MCP contracts, and browser JavaScript for the local interface. Preserve deterministic math and reviewed native kernels where required. Never execute code supplied as a field note, engineering rule or provider result.

The host is responsible for visual claims, user decisions and its own network policy. A successful local probe cannot establish that the current agent has permission or access. Keep stdio local and workspace session URLs private. Project operations never require the Cloud operator service. Optional field sharing has [separate controls](WORKSPACE.md#privacy-and-recovery).

A shape proposal belongs to concept review only. Keep previews apart from approved geometry and delivery records. Preserve explicit authorization for external transfers, paid operations and engineering software. Never retry a paid call with an unknown outcome. Hardware declarations and digital checks cannot authorize machine operation.

## Extending the plugin

Keep design orchestration and product decisions in the plugin and host. Keep the reusable mathematical operations, formula applicability checks and deterministic validation in the calculation layer. Before adding a product or adapter, identify the missing engineering capability and check whether existing components and contracts can express it. A new provider entry or standalone formula alone cannot enable a new product workflow.

Document setup, units, permitted inputs, artifacts, failure behavior and acceptance checks. Use the [local MCP](PLATFORMS.md#software-mcp) and [project layout](PROJECT-STRUCTURE.md) for existing interfaces. Keep operations bounded and exclude arbitrary scripts, shell commands and URL forwarding. Keep vendor source checkout pinned and disabled until reviewed. Do not automatically install or upgrade providers. Provider discovery, estimation, execution, polling, cancellation and validation remain distinct capabilities. Advertise only the implemented subset.

## Evidence across revisions

Review the host's conclusions separately from the plugin's record checks and the local calculations. Recompute after a design edit. When evidence conflicts, retain the failed result and resolve the source, units, boundary conditions and scope. A favorable opinion cannot clear a failed calculation. Keep [delivery verification](WORKSPACE.md#delivery-audit) distinct from [specimen inspection](WORKSPACE.md#inspection-history).

## Numerical policy

Use the registered local methods. Check units, source, assumptions, range, accuracy and method version before selecting a calculation. Keep empirical calibration and uncertainty separate from mathematical identities, numerical tolerances and heuristics. When the requested method or evidence is missing, report the limit and preserve any existing failure.

Use full precision for computation and machine exchange. Preserve exact definitions and unit conversions. Display up to eight fractional digits, trim trailing zeros and use scientific notation for tiny nonzero values. Never round an intermediate result to satisfy a display rule. Report numerical bounds, measurement uncertainty and manufacturing tolerances separately.

For each new desktop method document applicability, bounds, units and assumptions. Validate its registry and knowledge links, verify reference and invalid cases and check the revision-bound results in the packaged desktop.

### Optional operator transfers

Only separately authorized standalone tools may use Tripo. Confirm the exact crop or whole image and payment separately. A crop can include background. Provider terms apply to the transfer, settings, balance queries, polling and download. Use private subprocess input for credentials and authenticated HTTPS without redirects. Download from the recorded task only, without API credentials or caller URLs. Keep signed URLs private and out of stored records. Reject private, loopback and reserved destinations. `I2P_OFFLINE=1` blocks these requests. Public metadata refresh excludes customer images, projects and credentials. Review platform privacy disclosures before distribution.
