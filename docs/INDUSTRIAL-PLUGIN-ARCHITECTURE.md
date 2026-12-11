# Industrial plugin architecture

Current version: 0.14.0-alpha.1. The host is DeepSeek Harness, Pi, Claude Code, Codex, WorkBuddy, QwenWork or Doubao. It handles conversation, visual understanding, intent, creative proposals, permissions and task coordination. Image2Project owns engineering semantics, deterministic computation, versioned Product IR, capability contracts, evidence, iteration, validation and delivery. It neither replaces the host nor recreates all CAD/CAE/CAM/EDA engines.

## Architecture

Host → shared Skill/CLI/MCP/DSH → product, workflow and math core → existing authorized host tools or restricted local provider gateway → validated artifacts → three delivery channels → optional hardware. Workflow is iterative: solve, execute and deliver may return to each other; hardware and recognition provide feedback. See [five-stage workflow](FIVE-STAGE-WORKFLOW.md).

AI models supply observations, concepts and candidate meshes, not dimensionally authoritative geometry. Calibrated real observations may form measurement references with known limitations. Engineering software handles precise solids, surfaces, assemblies, coordinate systems, drawing, simulation and manufacturing processes. Simulation requires real loads/boundaries; manufacturing requires material, process, tooling and device data. Product IR connects the representations without treating one GLB as a universal production model.

## Capability contracts

The Python connector inventory.json describes capability, group, role, output, authority and reviewed connection pins in one packaged source. provider_kind distinguishes ai_model, engineering_software and data_service; execution_route distinguishes gateway, connector_tools, legacy_tools, internal_legacy, host and not_connected. The connector_tools route admits fixed provider operations from the existing guarded tools, without accepting arbitrary scripts. binding is existing_adapter, host_managed or planned; availability is not_probed until actually checked. i2p_capabilities is a read-only inventory.

Prefer reuse of trusted host connections, then a minimal fixed adapter only for an unmet capability or required approval, execution or verification boundary. AI models prefer official API and software prefers trusted MCP, then API, SDK or CLI. MCP is a transport, not an authority. The host can call its already configured specialist MCP directly after checking its actual operation schema, version, permissions and data contract. The first-party software subset is in mcp/ and skills/image2project/scripts/software-mcp.mjs. A host MCP is not automatically callable inside Image2Project. Do not invent a plugin receipt for a host-direct result; accept it into a project only through an implemented and reviewed artifact intake. The implemented intake accepts nominal open-cabinet panel schedule CSV and nominal cabinet assembly STEP, with independent validation against the reviewed revision and a file-exchange receipt. STEP requires the reviewed CAD interpreter and checks actual closed rectangular solids in the declared Product IR axes; it does not accept arbitrary STEP geometry. It does not claim independent provider identity, successful CAD execution or production authority. See [external artifact intake](EXTERNAL-ARTIFACT-INTAKE.md). Where no intake exists, show it separately as an external draft and report the missing integration. No arbitrary forwarding, shell or URL execution. Vendor source checkout is pinned and disabled until reviewed; remote services cannot be copied locally. Refresh before use to inspect public upstream metadata and actual versions where implemented; do not silently upgrade or execute unknown tools.

Provider Gateway currently supports cadquery.assembly (open cabinet) through the Python connector registry and typed local engineering adapter. Python owns the fixed CAD process, revision-bound input checks and report validation; the host owns the current job/receipt and Web delivery boundary. Blender rendering, STL export and silhouette relief are registered connector_tools operations. Tripo's existing single-image tools use the registered Python REST adapter through connector_tools, with owned submission locks, approved input identity, exclusive paid attempt claims, durable task IDs and unknown-submission reconciliation. Meshy and other candidates are not yet integrated. The target adapter interface includes describe, probe, estimate, execute, poll/cancel, validateArtifacts. The result schema records provider, version, capability, input revision, artifact hashes, status, checks and warnings. A provider's self-reported success is not sufficient for delivery; inspect real outputs and scope. See [project layout](PROJECT-STRUCTURE.md).

## Product IR and engineering tasks

Current cabinet IR is immutable, content-addressed, with source image/recognition, nominal parameters, registered calculations, geometry and contacts, source references, design proposals, unresolved engineering blockers and review transition chain. The broader schema target includes requirements, part versions, assemblies/frames, interfaces, CAD/EDA/pattern references, procurement part IDs, material grades, finish, tolerances/GD&T/CTQ, manufacturing process choices, evidence, uncertainty, verification and changes. Keep native engineering files separate from JSON.

Each part should eventually select its process based on material, quantity, tolerances, function and equipment. Purchased parts use sourced specifications rather than guessed geometry. A dependency DAG for selective regeneration and formal release remains planned; current jobs bind the entire product revision.

## Delivery

See [delivery contract](DELIVERY-CONTRACT.md). Engineering data may include:
- Requirements, calculations, material/part specifications, assumptions and risk.
- Native CAD, STEP (verify AP242/PMI support when needed), dimensioned PDF/DXF, assembly and BOM.
- Process-specific STL/3MF/slicer files, CNC tooling/workholding and checked postprocessor output, sheet-metal patterns and bend tables, cutting layouts, mold/forming files, sewing patterns/dies, EDA source and verified manufacturing files.
- Assembly and quality/inspection plans, CTQ, DFM and simulation evidence, material and process standards, revision and release manifest.

Only output supported and relevant formats. Preview/print are distinct from actual production documents. No automated ordering, machine operation or PLM/ERP/MES release.

## Shape-first exploration

For image-led designs, prefer an authorized specialist 3D candidate and unapproved early Web review before final parameter confirmation. Use i2p_web_deliverable purpose=candidate after the actual model download; its independent receipt and static-mesh ratio report preserve the generated shape evidence. Confirm semantic axes and a real or desired anchor; candidate ratios are not original-object measurements. Final geometry and manufacturing documents still require a reviewed Product IR. Meshy is a planned connection; Tripo is the implemented consent-aware Python REST route; live account readiness must be checked. Direct CAD remains suitable for already specified parametric designs or when generation is declined/unavailable.
