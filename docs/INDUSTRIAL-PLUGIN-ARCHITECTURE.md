# Industrial plugin architecture

Development baseline: 0.14.0-alpha.1. The host is DeepSeek Harness, Pi, Claude Code, Codex, WorkBuddy, QwenWork or Doubao. It handles conversation, visual understanding, intent, creative proposals, permissions and task coordination. Image2Project owns engineering semantics, deterministic computation, versioned Product IR, capability contracts, evidence, iteration, validation and delivery. It neither replaces the host nor recreates all CAD/CAE/CAM/EDA engines.

## Architecture

Host → shared Skill/CLI/MCP/DSH → product, workflow and math core → restricted provider gateway → specialist models, engineering software and data → three delivery channels → optional hardware. Workflow is iterative: solve, execute and deliver may return to each other; hardware and recognition provide feedback. See [five-stage workflow](FIVE-STAGE-WORKFLOW.md).

AI models supply observations, concepts and candidate meshes, not dimensionally authoritative geometry. Calibrated real observations may form measurement references with known limitations. Engineering software handles precise solids, surfaces, assemblies, coordinate systems, drawing, simulation and manufacturing processes. Simulation requires real loads/boundaries; manufacturing requires material, process, tooling and device data. Product IR connects the representations without treating one GLB as a universal production model.

## Capability contracts

catalog.json describes capability, group, role, output and authority. provider_kind distinguishes ai_model, engineering_software and data_service; execution_route distinguishes gateway, legacy_tools, internal_legacy, host and not_connected. binding is existing_adapter, host_managed or planned; availability is not_probed until actually checked. i2p_capabilities is a read-only inventory.

Use model APIs first, engineering software MCP first, then API, SDK or CLI. MCP is a transport, not an authority. The host calls the repository-local MCP server. The first-party software subset is in mcp/ and skills/image2project/scripts/software-mcp.mjs. An external host MCP is not automatically available to the plugin. Future external MCP clients must explicitly bind known tools, permissions and parameter schemas. No arbitrary forwarding, shell or URL execution. Vendor source checkout is pinned and disabled until reviewed; remote services cannot be copied locally. Refresh before use to inspect public upstream metadata and actual versions where implemented; do not silently upgrade or execute unknown tools.

Provider Gateway currently supports cadquery.assembly (open cabinet). Tripo is an existing dedicated single-image REST route, with paid approval and unknown-submission reconciliation. Meshy and other candidates are not yet integrated. The target adapter interface includes describe, probe, estimate, execute, poll/cancel, validateArtifacts. The result schema records provider, version, capability, input revision, artifact hashes, status, checks and warnings. A provider's self-reported success is not sufficient for delivery; inspect real outputs and scope. See [project layout](PROJECT-STRUCTURE.md).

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

## Roadmap and references

First stabilize the portable runtime, C++ migration, cabinet algorithms, drawings, material/joinery and traceable jobs; then add verified industry profiles and adapters (CAD/CAE/CAM, sheet metal, additive, packaging, flexible materials, electronics, specialty processes). Each must have software tests, license/permission review, failure recovery and actual output checks. Physical testing is governed by the actual product/process and release requirements, not a universal prerequisite for plugin development.

Public technical references (interface documentation, not evidence of integration):
- MCP: https://modelcontextprotocol.io/
- Tripo: https://developers.tripo3d.ai/en/mcp
- Meshy: https://docs.meshy.ai/en/api/remote-mcp and https://docs.meshy.ai/en/api/local-mcp
- Rhino: https://developer.rhino3d.com/guides/ai/ and https://developer.rhino3d.com/en/guides/compute/features/
- CadQuery: https://cadquery.readthedocs.io/en/stable/intro.html
- Blender: https://docs.blender.org/api/main/info_tips_and_tricks.html
- FreeCAD documentation: https://github.com/FreeCAD/FreeCAD-documentation
- Fusion: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/UserManualIndex_UM.htm
- COLMAP: https://colmap.github.io/
- SAM 3: https://github.com/facebookresearch/sam3
- Gmsh: https://gmsh.info/doc/texinfo/gmsh.html
- PrusaSlicer: https://github.com/prusa3d/PrusaSlicer
- KiCad: https://docs.kicad.org/
- STEP: https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/step-nist
- 3MF: https://3mf.io/spec/

## Shape-first exploration

For image-led designs, prefer an authorized specialist 3D candidate and unapproved early Web review before final parameter confirmation. Use i2p_web_deliverable purpose=candidate after the actual model download; its independent receipt and static-mesh ratio report preserve the generated shape evidence. Confirm semantic axes and a real or desired anchor; candidate ratios are not original-object measurements. Final geometry and manufacturing documents still require a reviewed Product IR. Meshy is a planned connection; Tripo is the available dedicated REST route. Direct CAD remains suitable for already specified parametric designs or when generation is declined/unavailable.
