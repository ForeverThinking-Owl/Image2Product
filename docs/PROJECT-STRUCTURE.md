# Repository and project layout

## Entry points and recovery

Identify the record first. Preserve each identifier and digest in its original storage root. A display label or a recent-project search can help locate a design but cannot authorize edits.

| Desktop starting point | Operation | Verify |
| --- | --- | --- |
| Host connection | `i2p_project_continue` with only `{"project_id":"workspace"}` | Current session access, `workspace.access` and the offline index |
| Selected panel project | `i2p_project_start` with a brief, stable selection if needed and request ID | Current source and target, scoped facts, assumptions and revision |
| Existing project | `i2p_project_continue` with the project ID | Read the latest `guide.resume` before a separate edit |
| Review or unresolved finding | Continue with a separate `review_stage` query, or use the engineering report and design plan | [Review protocol](COLLABORATIVE-REVIEW.md), input sources and bound checks |
| Exported package or inspection event | Continue with `reply` set to `audit` or the appropriate inspection query | Revision identity, package hashes and individual specimen history |

The optional field note action has no project authority. See [runtime dispatch](ARCHITECTURE.md) and [agent workflow](AGENT-PLUGIN.md).

## Shared boundaries

Plugin code lives under `skills/image2project/scripts/`. The desktop transaction owner in `session.py` coordinates the project lock and publication. The local store keeps the following files under `Workspace/Projects/<project_id>/` or the configured project root.

| Record | Purpose |
| --- | --- |
| `HEAD` and `<revision_sha256>/project.json` | Current revision pointer and immutable design |
| `<revision_sha256>/index.html` | Review page bound to the design |
| `review-<file_sha256>.json` | Private engineering report, with the internal report digest also recorded in the design |
| `host-review-<revision_sha256>.json` | Optional local chain of stage assessments for one revision |
| Delivery pointer and package manifest | Verified outputs for the reviewed design, including the project page and model view |

An unavailable report is an evidence problem. Restore a coherent backup before relying on it. Avoid editing a pointer, inferring approval or regenerating a historical receipt. Read the [workspace guide](WORKSPACE.md) for the browser and file entry points.

### Pinned project modules

The desktop resolves [scoped edits](PROJECTS.md#scoped-edits) in `edit_scope.py`, constraints in `brief_constraints.py` and language in `brief.py`. The [pinned subset](CORE-SERVICE.md) supplies `design_facts.py` for validation and provenance, `project_structure.py` for geometry and contacts, and `panel_axes.py` for verifying the actual result. The plugin rejects invalid proposals before advancing the project.

The plugin owns transitions in `desktop_flow.py` and publication in `desktop_delivery.py`. Core's `project_delivery.py` verifies the CAD request, revision, recipe, fittings and assembly report. The worker's index.html becomes model.html because the project has its own index page. Core still provides individual rendering, quality, audit and storage adapters. Its standalone project controller and text parser are excluded from desktop builds.


[Fitting geometry](FITTINGS.md) uses project_fittings.py for supplier references and input contracts, project_features.py for joint decisions, feature coordinates, motion and process dependencies, and fitting_schedules.py for export. The component adapter expands reviewed plans with fitting_geometry.py. The isolated fitting_engine.py performs solid subtraction and interference checks before the existing STEP and GLB verification.

[Surface and motion review](APPEARANCE.md) resolves face assignments in project_appearance.py. The application builds a separate GLB in appearance_glb.py and binds the offline payload and schedules in project_visual.py. The domain renders the project studio with studio_page.py. The desktop renders its separate workspace in workspace.py. Browser controls and presentation styles live under src/industrial/product/studio.js and studio.css.

[Engineering drawings](PROJECT-DRAWINGS.md) use project_drawings.py for setup frames, project_sheets.py for the paper display list and project_documents.py for publication links. The project_plot adapter invokes the fixed project_plot_engine.py worker in the configured CAD environment.

[Material planning](PROJECT-MATERIALS.md) uses project_stock.py to form demands, search the existing nesting kernel and replay layouts. project_cost.py prices the schedule. project_remnants.py resolves measured offcuts and the project store reserves them. project_stock_page.py renders the sheet plans and project_materials.py binds them to the drawing package.

[Assembly guidance](PROJECT-INSTALLATION.md) uses project_installation.py for bounded search and the shared assembly motion sweep. Domain project_instructions.py renders the guide and numbered view. Application project_instructions.py checks the revision before publication. The existing studio replays the computed paths.

[Dimensional inspection](PROJECT-QUALITY.md) uses domain project_quality.py for characteristics and interval decisions, project_inspection.py for the specimen lifecycle and project_quality_page.py for inspection documents. Application project_quality.py verifies the plan and replays the case history. The existing project store seals inspection events under the project lock, independently of CAD publication.

[Project audit](PROJECT-AUDIT.md) uses domain project_audit.py for traceability, change impact and grouped decisions, project_audit_page.py for offline review and application project_audit.py for replay and artifact checks. Storage verifies archive contents and stores derived reports independently.

[Agent plugin](AGENT-PLUGIN.md) uses the shared composition root, portable scripts and native bridges under platforms/pi and platforms/dsh. The connector project_environment.py checks the local runtime. The plugin uses `desktop_guide.py` for a compact handoff and `guide_page.py` for the local overview.

## Source map

The tree below includes the wider standalone Core registry and older evidence workflows. Only files listed in desktop.lock.json enter the desktop kernel.

The plugin version is recorded in VERSION and RELEASE.json. The [Core lock](CORE-SERVICE.md) binds the engineering runtime. Host adapters are isolated under platforms/. Host-required discovery manifests remain at the root. Build outputs contain generated copies for installation, not additional source implementations.

```text
Image2Project/
  AGENTS.md, VERSION, RELEASE.json, README.md
  docs/                         architecture, workflow, delivery, installation
  skills/image2project/          host instructions, project session and adapters
  platforms/                    host-specific adapters and manifests
    pi/                         native Pi adapter
    dsh/                        DSH entry, package metadata, patch and generated Skill
    doubao/                     Doubao desktop plugin and CLI connector
  mcp/                          local engineering MCP configuration
  scripts/                      source synchronization, packaging, vendoring
  third_party/mcp/             optional local checkout, ignored
  dist/                        generated plugin packages, ignored
Image2Project-Cloud/
  field/                      optional field note intake
  engineering.mjs             separate operator transport
Image2Project-Core/
  src/service.js              shared registry runtime and project service
  scripts/                    standalone CLI and knowledge synchronization
  native/                     C++17 kernel and CMake build
  engine/                     fixed Python/professional software adapters
    domain/                   Python distribution, pyproject and source bootstrap
      src/i2p_domain/         pure domain modules and shared contracts
        discovery.json        shared product families, part roles and relationship rules
        industry.py           panel and plush rules over common evidence records
        structure.py          discovery comparison and dimension provenance
        discovery.py          advisory classification, structure review and next actions
        external_artifacts.py fixed external artifact validation contract
        mesh_artifacts.py    GLB/STL intake descriptors and reports
        mesh_formats.py      bounded static GLB and binary STL parsing
        mesh_geometry.py     nominal orthogonal surface coverage and topology checks
        material_plan.py     reviewed material declarations
        joinery.py           nominal connector, blind-hole and assembly constraints
        fit.py               declared worst-case dowel fit and axial interval checks
        gdt.py               fixed panel datum, hole-group requirements and inspection evidence
        surface_inspection.py reviewed face controls and measured sampled datum/zone evidence
        bore_inspection.py   reviewed bore controls and measured wall-ring evidence
        radial_inspection.py bounded radial optimization over reviewed bore search domains
        functional_inspection.py identified size/envelope/pose evidence and paired radial checks
        quality_inspection.py integrated same-specimen datum and quality evidence
        assembly_feasibility.py reviewed static assembly scenario and candidate report
        assembly_translation.py reviewed bounded coaxial translation scenario
        assembly_motion.py    reviewed staged motion and tool envelope scenario
        assembly_sequence.py  reviewed bounded order, route and workspace scenario
        structural_load.py    reviewed material, load and capacity scenario
        rotating_shelf.py    shelf observation, source and nominal IR contracts
        vertical_strength.py  reviewed side/back strength and Euler reference extension
        structural_stiffness.py reviewed linear stiffness and racking scenario
        quality_control.py   quality finding projection and deterministic corrective case replay
        bom_dxf.py           paired BOM and nominal drawing verification
      src/i2p_application/    reviewed revision service and storage port
      src/i2p_storage/        local file repository implementation
      src/i2p_interfaces/     host-only application composition/stdio
      src/i2p_transport/      shared bounded JSON transport
      src/i2p_math/           mathematical contracts, units and precision
        registry/            authoritative algorithm and backend manifest
        knowledge/           categorized knowledge and generated catalog
        backends/            standard-library, native and optional library inventory
        geometry/            spatial and projective calculations
        manufacturing/       guillotine planning and process-route/machine-envelope verification
        industries/furniture/parametric_structure.py  rectangular layout and connection solver
        industries/furniture/ historical geometry verification
        tolerance.py         exact worst-case linear interval algorithm
        position.py          exact straight-axis cylindrical zone and error-bound checks
        surface.py           orthogonal plane fitting and exact sampled-width certificates
        circular.py          projected circle and section-center cylinder candidates
        radial_zone.py       exact outward-rounded continuous radial box search
        material_condition.py exact material departure and radial clearance intervals
        execution.py         closed mathematical execution service
      src/i2p_connectors/     connector registry, typed port and active adapters
        inventory.json        authoritative capability declarations and provider pins
        adapters/             fixed CadQuery and Blender processes, Tripo REST and result validation
          blender_scripts/    packaged rendering, STL export and relief scripts
          step_intake.py      revision-bound STEP validation adapter
          step_validation_engine.py fixed OCCT nominal-solid validator
          rotating_shelf_*.py nominal STEP, grouped GLB, motion, schedules, fixed STL and replay
          rotating_shelf_print.py  isolated fusion and deterministic display mesh export
          rotating_shelf_mesh.py   independent binary STL topology and metric checks
          rotating_shelf_drawings.py  local panel frames, DXF export and readback
          rotating_shelf_sheet.py     printable profile and level review
          rotating_shelf_manufacturing.py  panel register and revision-bound packet
          rotating_shelf_stock_review.py    stock and hub proposals, cross-checks and replay
          rotating_shelf_stock_drawings.py  compensated substrate DXF and independent checks
          rotating_shelf_stock_sheet.py     printable contours, seat sections and review
          rotating_shelf_hub_step.py        isolated representative arm export and readback
          rotating_shelf_joinery_review.py  separate bored-panel and connector evidence
          rotating_shelf_joinery_step.py    isolated drilling and independent STEP validation
          rotating_shelf_joinery_sheet.py   staggered stations and paired bore schedule
          rotating_shelf_stack_review.py   separate candidate and evidence inventory
          rotating_shelf_stack_step.py     isolated pivot STEP export and readback
          rotating_shelf_stack_sheet.py    cross sections and interval report
          machined_intake.py  revision-bound generation and independent STEP recheck
          machined_step.py    fixed OCCT drilled-panel and nominal-dowel worker
  assets/                     viewer assets with upstream license
  src/tools.js                composition root: registration, locks, trace
  src/media/                  image, mesh, review, delivery and supplied pattern tools
  src/industrial/
    tools.js                  industrial tool definitions
    math/                     thin Python math bridge and numerical verification
    product/                  active project transport, discovery and review UI
    records.js                canonical JSON, hashes and local file operations
    archive/                  run evidence, original profiles and historical replay
    workflow/                 feedback, quality case storage/orchestration, event journal and revision transitions
    gateway/                  shared job/receipt orchestration; Python provider routing and external intake
    connections/
      models/                 AI model API adapters
      software/               host viewer adapter; OpenCV documentation only
      data/                   sourced data interfaces
      hardware/               equipment profiles
  requirements/                reviewed Python dependencies
  build/                       local native build, ignored
```

Build from a clean checkout or a clean exported source tree. Packaging checks manifest versions, generated DSH instructions and tool views before replacing outputs. Git checkouts restrict copied inputs to tracked resources. Exported trees lack a Git index, so keep unrelated files outside the source tree.

Run `npm run build:packages` to assemble the portable plugin, standalone Skill, Doubao connector and self-contained `dist/dsh-image2project/` package. Install DSH from its generated package, which includes the pinned desktop subset. Runtime projects, temporary development fixtures, verification logs and generated artifacts are outside source control.

## Historical runs and specialist tools

The following layout belongs to the broader operator registry. It is separate from the desktop project journal described above. For a bound industry review use the matching industry check and the original digest. For an image or mesh run use its original status and media tools. For an archived provider job recover the matching revision, receipt and event history under the original operator root. These tools require separate registration. The desktop does not migrate historical jobs or replay archived scripts.

```text
<runs>/<run_id>/
  manifest.json
  original/, recognition/, prompt/, prompt_card/
  submissions/, models/, web/, print/, engineering/, reports/, logs/, work/
    work/external/<name>.csv, .step/.stp, .glb, .stl, .dxf or .json    host-staged external files, not deliveries
  industrial/
    HEAD.json
    revisions/<sha256>.json
    reviews/<sha256>.json
    history/<transition-sha256>.json
    references/<sha256>.json
    forms/<uuid>.html
    feedback/<sha256>.json
    quality-control/<initial-job-id>/HEAD.json
    quality-control/<initial-job-id>/<event-sha256>.json
    connections/snapshots/<sha256>.json
    pipeline/events/<uuid>/{start.json,finish.json}
    jobs/<uuid>/
      inputs/                   Product IR, request, review, provider snapshot or external source
      scripts/                  actual fixed script used for execution
      reports/                  digital checks, native parity or external validation report
      logs/                     execution status and output hashes
      web/                      interactive appearance and GLB
      print/                    scaled STL and prototype record
      engineering/              nominal STEP/parts, schedule, drawing, paired BOM/DXF or joinery-model.json
        machined/               explicit machined mode only: assembly.step, parts/, connectors/
        fit-analysis.json       machined mode with reviewed tolerance_plan only
        hole-inspection-evidence.json   separately imported declared fitted-axis evidence
        surface-inspection-evidence.json separately imported labelled measured point evidence
        bore-inspection-evidence.json separately imported labelled wall-ring point evidence
        bounded-bore-zone-evidence.json separate bounded radial optimization evidence
        functional-size-evidence.json separate local size, envelope and paired pose evidence
        integrated-quality-evidence.json same-specimen measurement and registration bundle
        static-assembly-scenario.json reviewed ideal dimension and pose scenario
        coaxial-translation-scenario.json reviewed bounded translation scenario
        assembly-motion-scenario.json reviewed path and tool envelope scenario
        assembly-sequence-scenario.json reviewed bounded path search and workspace scenario
        structural-load-scenario.json reviewed load and capacity scenario
        vertical-panel-strength-scenario.json reviewed load scenario plus vertical member properties
        structural-stiffness-scenario.json reviewed spring/shear model and load cases
      receipt.json, receipt.sha256, delivery-index.json
```

The project history tool reports recorded events and immutable transition links. Direct legacy files and earlier records are preserved; do not infer missing past events or claim full historical coverage. Every new CAD job is self-contained for inspection, with independent input/output hashes. A new design revision makes previous jobs historical. Re-execution of the same revision creates a new job; no automatic release or selective regeneration is implied.

Version dimensions: plugin semantic version, schema versions, algorithm versions, C++ kernel version, provider/model version and public capability snapshot, Product IR content digest, transition digest and execution UUID. Never substitute one for another.

### Early shape candidates

`industrial/shape-candidates/<preview_id>/web/index.html`, `web/model.glb` and `receipt.json` are separate unapproved candidate snapshots, tied to actual model and recognition hashes. Each preview receives a new ID. The optional inspection record describes static generated-scene extents and ratios; absolute size and semantic axes are unconfirmed. These files are never mistaken for final Web delivery or a reviewed engineering revision.

Archived cabinet parameter review recorded shape_reference with preview receipt identity, reviewed semantic axes and independent anchor field. Each approved revision stores shape_binding with source and model digests, candidate ratios, native-preferred calculations and actual confirmed dimensions. Read historical revisions against their archived receipt, and require current source/recognition/prompt when applying a candidate to a new revision. Never replace a confirmed dimension silently.

Manufacturing process implementation: engine/domain/src/i2p_math/manufacturing/process.py (operation DAG and declared machine/tool envelope checker); engine/domain/src/i2p_domain/manufacturing_process.py (reviewed Product IR feature reconstruction and revision-bound process intake). The accepted report is engineering/manufacturing-process-scenario.json; source bytes are archived as inputs/external-manufacturing-process.json.

Manufacturing integration implementation: engine/domain/src/i2p_math/manufacturing/nesting.py (multi-stock optimizer/verifier), engine/domain/src/i2p_math/manufacturing/fixtures.py (planar fixture exclusion), and engine/domain/src/i2p_domain/manufacturing_process.py (revision-bound combined cutting/process/fixture intake). See [integrated nesting and fixtures](INTEGRATED-NESTING-AND-FIXTURES.md).

[Structure CAD](STRUCTURE-CAD.md) uses the fixed structure_engine.py worker and structure_cad.py adapter in engine/domain/src/i2p_connectors/adapters/. The shared host bridge and offline viewer are under src/industrial/connections/software/. Run-linked candidates live under industrial/structure-candidates/. Standalone candidates live under <runs>/.concepts/structure-candidates/. Neither path stores reviewed revisions.

[Structure process studies](STRUCTURE-PROCESS.md) use i2p_domain/structure_process.py for stock and contact coverage, i2p_math/manufacturing/member_stock.py for compensation and i2p_domain/joinery.py for shared row checks. The fixed structure_process_engine.py worker reads the parent STEP and verifies the exported cores through the shared structure_engine.py helpers. The structure_process.py connector owns the CSV and CAD outputs. The structure-process.js bridge keeps each study and receipt under structure-studies beside structure-candidates.

[Structure verification](STRUCTURE-VERIFICATION.md) reuses the structure-process.js receipt checks. The structure_verification.py adapter replays the process plan and calls the fixed structure_verify_engine.py worker for physical coordinates and CAD mass properties. i2p_domain/structure_verify.py binds the assembly, rigid_stability.py and structural_load.py solvers to that geometry. The tool returns a report without creating a job or writing either snapshot.

[Manufacturing review packages](STRUCTURE-PACKAGE.md) use i2p_domain/structure_package.py for stock inputs, verified nesting, face references and operation dependencies. structure_sheets.py renders the offline review. The structure_delivery.py adapter checks each staged file against the folder manifest. The fixed structure_package_engine.py worker writes and audits DXF with ezdxf. The structure-package.js bridge verifies both parents and stores immutable review snapshots under structure-packages beside structure-studies.

[Manufacturing preflight](STRUCTURE-PREFLIGHT.md) uses structure_preflight_intake.py to read pinned G5 archives and replay nesting. The domain module structure_preflight.py compares declared setups, lot dimensions and first-article readings using the shared fit.py solver, linear chains and planar fixture checks.

[Engineering optimization](ENGINEERING-OPTIMIZATION.md) uses i2p_domain/engineering.py for bounded combinations, worst sampled metrics and the registered Pareto solver. The engineering.py adapter replays G24, isolates engineering_engine.py for box validation and STEP export, and optionally stores a typed G13 proposal.

[Numerical verification](VERIFICATION.md) uses the verification.py adapter to reclassify each grid with the contact worker. i2p_domain/verification.py owns replay, screening grades and perturbations. mesh_review.py ranks intervals and compares fields. i2p_math/modal_correlation.py matches shapes at shared body coordinates.

[Dynamics](DYNAMICS.md) replays the contact adapter in i2p_connectors/adapters/dynamics.py. The dynamics.py domain module binds sourced inputs, results and alternatives. vibration_plots.py draws computed projections. i2p_math/dynamics.py uses the shared contact and brick operators with modal.py for the symmetric eigensystem.

[Assembly contact](ASSEMBLY-CONTACT.md) uses the contact.py adapter and isolated contact_engine.py with the shared STEP reader. The contact.py domain module binds declarations, refinement and projections to the original solids. i2p_math/contact_fem.py reuses solid_fem.py brick integration, band factorization and stress recovery.

[Simulation](SIMULATION.md) uses the simulation.py connector to replay mechanics checks, i2p_domain/simulation.py for load mapping and section comparisons, simulation_view.py for SVG sections and i2p_math/solid_fem.py for the registered linear brick solver. No analysis creates a CAD revision.

[Mechanics](MECHANICS.md) uses i2p_connectors/adapters/mechanics.py to replay G19 with its original G17 records. i2p_domain/mechanics.py prepares the rigid_stability, structural_load and vertical_strength operations, validates unilateral contacts and rechecks bounded support alternatives. All outputs are read-only scenarios.

[Assembly design](ASSEMBLY-DESIGN.md) uses i2p_domain/assembly_model.py for contact and gap interfaces, connection_design.py for hardware and layouts and assembly_guide.py for staging and illustrations. The assembly.py connector adapter replays the G18 study. The registered component sequence search shares continuous geometry and order search with the original strict dowel solver.

[Process planning](PROCESS-ROUTING.md) uses i2p_domain/process_catalog.json for operation contracts, process_plan.py for stock, nominal features and precedence, and process_check.py for resource and cost screening. The process.py connector adapter replays the bound G17 inventory and G16 geometry. It leaves the separate manufacturing_process.py cabinet intake and production authority unchanged.

[Supply knowledge](SUPPLY.md) uses i2p_domain/supply_catalog.json for references and unit names, supply.py for screening and quote comparison, and supply_bom.py for nominal material inventory. The supply connector replays G16 selections. The host transport can check an existing component receipt before passing its pinned inputs and report to Python. The supply.local entry under knowledge.materials uses dedicated read-only tools.

[Structure search](DESIGN-STRUCTURES.md) uses i2p_domain/design_structures.py to generate layouts, expand explicit options and compose G8 recipes or G11 kits. The design_structures.py connector adapter replays plans and G15 criteria, screens frame contacts and ranks compatible designs through the registered frontier solver. Only the separate G11 path runs CAD.

[Design requirements](DESIGN-REQUIREMENTS.md) uses i2p_domain/design_requirements.py for goal decomposition, unit normalization, conflict detection and changes. The design_decision.py connector adapter binds the inputs, replays G12 or registered profile checks and returns a read-only comparison. The shared design.js bridge checks the current source when present.

[Design feedback](DESIGN-FEEDBACK.md) uses i2p_domain/design_feedback.py for findings and correction evidence and the design_feedback.py connector adapter for G12 replay and single-edit checks. The design.js bridge uses the existing G11 dispatcher and G13 publisher.

[Design experience](DESIGN-EXPERIENCE.md) uses i2p_domain/design_knowledge.py for engineering guidance and case compatibility, i2p_storage/design_cases.py for immutable summaries and the design_experience.py adapter to replay searches. The design.js bridge verifies optional existing CAD chains in read-only mode before capture.

[Design optimization](DESIGN-OPTIMIZATION.md) uses i2p_domain/design_search.py for protected proposal edits and metrics, the design_optimize.py connector adapter for repeated G11 checks and i2p_math/optimization.py for constrained ranking.

[Design orchestration](DESIGN-ORCHESTRATION.md) uses i2p_domain/design.py for role hypotheses and kit placement rules. The design_plan.py adapter compiles the nominal checks and stage inputs. The software bridge design.js dispatches only local candidate handlers and verifies checkpoint bindings.

[Structure workflow](STRUCTURE-WORKFLOW.md) uses structure_routes.py for shared catalog decisions, structure_workflow.py for read-only planning and the structure-workflow.js transport for source and snapshot verification.

[Industry review](INDUSTRIES.md) uses i2p_math/interface_envelope.py for fit and demand checks, i2p_domain/industry.py for planning and the shared software adapters for publication and replay.
