# Image2Project

**Version: 0.14.0-alpha.1 — development baseline.** An industrial design and manufacturing plugin for general-purpose agents, not a new general-purpose agent or a CAD/CAM replacement.

The central assets are the deterministic mathematical library, classified mathematical knowledge catalog, versioned Product IR and provider gateway. See [mathematical knowledge and precision](docs/MATH-KNOWLEDGE-AND-PRECISION.md) for the nine knowledge kinds and eight-decimal presentation policy. The host can interpret images, retrieve technical specifications and propose creative designs. The plugin computes, records and verifies engineering data and actual artifacts.

Exactly three delivery channels: **Web appearance preview, 3D-print prototype, and engineering documents.** The parameter-review page is an auxiliary interface, not a fourth delivery. A digital check is not manufacturing approval.

## Iterative workflow

Recognition → specialist 3D candidate and early unapproved Web review → mathematical solving and parameter confirmation ⇄ renewed recognition, model generation and engineering software ⇄ three final deliveries → optional hardware connection. User, software and hardware feedback may return to an earlier stage. Preserve unchanged inputs; use i2p_iteration_feedback and i2p_project_history. A changed design creates a reviewed Product IR revision; re-execution creates another job.

Acquire parameters proactively: existing requirements and project history, actual image evidence, registered mathematical deductions, manufacturer/standard-part/material references, then reasoned design proposals. Ask only unresolved important decisions and consolidate confirmation. Never fabricate measurement facts or engineering formulas.

## Implementation

Prefer Python for new domain logic, engineering workflows and software adapters; use the Python math registry and reviewed standard-library, scientific or C/C++ backends as appropriate. Keep JavaScript only for necessary host/transport/browser integration and remaining host-side workflows. Use one authoritative implementation for each domain capability. See AGENTS.md and docs/ARCHITECTURE.md. The current local installation still requires Node.js for existing host interfaces. Migrated domain operations require Python 3.8+ with no additional runtime package. Use I2P_PYTHON or DSH pythonPath; the doctor probes the actual domain protocol. The domain source package has its own pyproject.toml, internal module boundaries. The Python application layer now manages reviewed revision persistence, HEAD and transition history through a typed file repository port. Existing host canonical bytes and hashes remain unchanged.

## Visual evidence

Host-provided reference annotations declare original raster identity, origin and limitations. The reference route checks native-preferred projective rectification against the Python standard-library calculation; it does not add a vision detector or claim measured accuracy. The offline parameter form refreshes stale generated-shape suggestions after anchor edits without overriding independently supplied values.

## Current scope

- First industrial profile: open rectangular panel-furniture cabinet, fixed equally spaced shelves, optional applied back. Annotated photograph fitting, six independent nominal dimensions, offline HTML review, CAD assembly/parts, GLB/HTML, scaled STL, nominal panel schedule and projection SVG. No automatic image landmark detector, complete production drawings, validated joinery/material/load, or production release.
- Shape-to-parameter bridge: verified preview receipts, reviewed semantic axes and an independent anchor provide native-preferred overall dimension suggestions; current input, image and specification evidence takes priority. The saved cabinet revision records the shape reference and the confirmed-versus-predicted dimensions.
- Shape-first mesh route: archived images, reviewed recognition and constraints, guarded Tripo API, immediate unapproved Web candidate preview with optional local static-mesh proportion inspection, then iterative review, six Blender views, accepted model and final HTML/STL/A3 overview. Meshy remains unconnected. Template-based sewing patterns are separate; the built-in teddy-bear-v7 is not automatic photo-to-pattern reconstruction.
- The Python connector inventory describes 63 provider entries, not 63 connected services. Tripo's existing tools use the registered Python REST adapter; cadquery.assembly is the first revision-bound Python gateway adapter. The host retains job/receipt orchestration and browser delivery while Python handles CAD probing, execution and engineering validation. Blender rendering, STL export and silhouette relief now call fixed operations through the same Python connector service; a version probe does not prove rendering readiness. Hardware profiles and fit checks do not connect or control actual machinery.

Five external-artifact contracts are implemented: `i2p_external_artifact_import` validates nominal open-cabinet CSV, STEP, static GLB, scaled binary STL and a paired reviewed-material BOM CSV / dimension-labelled DXF. An optional reviewed `material_plan` in Product IR records panel materials, component quantities, part associations and unresolved categories. Paired intake requires a complete declared inventory and validates both actual files in one job. GLB is Web concept, STL a digital shape draft, and CSV, STEP and paired BOM/DXF populate engineering. None implies production release. See [external intake](docs/EXTERNAL-ARTIFACT-INTAKE.md) and [material and drawing contract](docs/BOM-DXF.md).

The optional reviewed `joinery_plan` adds source-bound straight cylindrical dowel rows on the nominal cabinet contacts. The Python model derives paired blind-hole entry/end points, panel-local coordinates, nominal coaxial assembly constraints and BOM allocation checks. Unknown contacts, disconnected parts and unallocated hardware remain explicit. The offline review recomputes and shows the derived geometry; dimension/intent edits require renewed review. The default nominal CAD job with a joinery model adds `engineering/joinery-model.json`; its STEP/meshes/drawings remain unmachined. Explicit `cad_mode=machined_joinery` on the existing cadquery.assembly route produces a separate engineering-only job: drilled panel and nominal cylindrical dowel solids, assembled STEP, and a fresh STEP readback report checking actual bores, volume, validity and solid interference. It requires NOMINAL_CONNECTIONS_COMPLETE and 1–64 connectors; no machining tolerance, vendor-specific connector geometry or production release. See [joinery contract](docs/JOINERY.md) and [machined STEP](docs/MACHINED-STEP.md).

Optional `tolerance_plan` and derived `fit_model` add source-declared worst-case linear dimension chains, diameter limits, parallel-axis offset, blind-hole depth/embedding, axial stock span and joint gap checks. The model uses exact decimal intervals and records PASS, FAIL or INCOMPLETE only for the declared assumptions. Nominal CAD geometry remains unchanged. A machined_joinery job with a plan archives `engineering/fit-analysis.json` and a separate fit check, independently reconstructed on receipt read; geometry success does not override a failed fit. See [tolerance and fit contract](docs/TOLERANCE-FIT.md).

## Execution checklist

Work through the open items in order on `main`. Check an item only when its stated completion criteria are met. Keep this section current rather than keeping historical development plans. The version and capability counts are defined in RELEASE.json.

### Established foundation

- [x] Consolidate the active portable plugin and Python engineering core into main.
- [x] Use host multimodal recognition and reviewed evidence instead of a duplicate vision model.
- [x] Establish Python domain, application, storage, interface and transport modules, with reviewed Product IR revisions and atomic HEAD publication.
- [x] Provide one Python mathematical entry point, with 18 registered algorithms, 31 classified knowledge entries and the existing C++ kernel. Remove the superseded JavaScript math implementations.
- [x] Connect candidate-shape proportions to nominal parameter review, and provide the initial open-cabinet design and CAD route.
- [x] Remove obsolete code, tracked test suites, experimental scripts and development-history documents from the active source tree. Keep OpenCV documentation-only, without a registered adapter, executable code or dependency.

These items describe implemented source, not a claim that the current merged version has been fully validated.

### P0 — Consolidate and unify the provider layer

- [x] Finish branch housekeeping: remove the three obsolete feature branches so main is the only remote development branch. Do not merge the OpenCV implementation.
- [ ] Verify the current main baseline in a clean environment outside the tracked repository: Python package import, CLI and MCP discovery, native build, basic mathematics, local CAD route and all supported package builds. Resolve actual failures before further migration.
- [x] Establish one Python connector package with typed contracts, an explicit registry, provider-specific adapters and application-level routing. Distinguish AI models, engineering software, data services and hardware; distinguish declared, configured, probed and executable capabilities. Completion: the live gateway uses the new registry, not a parallel scaffold. The active routes are CadQuery, Blender and Tripo. Prefer existing host connections over writing another vendor adapter when the required operation, permission and artifact contract are available.
- [ ] Migrate CadQuery to the unified connector contract. Completion: probe, revision-bound execution, actual artifacts and validated receipts work through the same route; remove replaced JavaScript business logic. Python execution and report validation are implemented, with isolated Node-to-Python-to-CadQuery verification on CadQuery 2.8.0/trimesh 4.11.1. Full host workflow, native-kernel integration and receipt verification remain open.
- [ ] Migrate Blender to the unified connector contract. Completion: configured executable, fixed rendering/export operations, bounded execution and output validation work without duplicate orchestration. Python routing, executable selection, bounded subprocess handling, input digest checks, staged output publication and file/report validation are implemented; the old JavaScript process bridge is removed. Isolated Node-to-Python checks with a controlled process fixture passed. Real Blender rendering, STL export and relief generation remain to be verified on an installed Blender 4.x/5.x runtime.
- [ ] Migrate Tripo REST to the unified connector contract. Completion: balance, submission, polling, download and reconciliation retain explicit payment and transfer consent, credential protection and duplicate-charge prevention. The Python implementation and registered host routes replace tripo.js. Isolated adapter and Node-to-Python checks with controlled network responses cover input identity, owned submission intent, one-shot paid dispatch, durable task identity, ambiguous outcomes, polling, credential-free validated GLB download, route isolation and offline blocking. Model downloads re-query the originally recorded task under the owned status lock; caller-supplied URLs are refused and signed URLs remain inside the adapter. Focused checks of the extracted production functions passed with controlled network responses, including failed replacement protection. Real account/API behavior and full host reconciliation remain to be verified; no paid call is made by the verification process.
- [x] Consolidate capability declarations and provider pins into one authoritative inventory. Remove obsolete or redundant entries; clearly mark unsupported providers as non-executable. Do not count a planned entry as a working connection.

### P1 — Execution lifecycle and portable runtime

- [ ] Unify the execution/evidence lifecycle for the active local adapters and define the equivalent host-direct handoff: describe, discover actual access, validate, estimate where applicable, execute, poll/cancel, validate artifacts and record receipts. Unsupported operations must be explicit; a timeout or ambiguous paid outcome must not trigger a blind retry. CadQuery and all five external intake contracts now share the revision-bound job/receipt/index lifecycle; other formats and full provider lifecycle unification remain open.
- [ ] Standardize task states, bounded execution, cancellation, error reporting, credential handling and revision-bound artifact verification. Completion: AI and engineering routes share result contracts without conflating paid generation with local engineering computation.
- [ ] Move remaining project, job, evidence and workflow orchestration into Python application services and typed ports. Keep source identities, review semantics and engineering record integrity intact.
- [ ] Provide a Python-native CLI and local MCP server using a reviewed pinned protocol implementation. Preserve the public tool names, schemas and shared Skill; keep only necessary Node/DSH and browser adapters.
- [ ] Remove replaced JavaScript business implementations and unused compatibility shims after verifying their callers. Completion: one active implementation per capability, no dead modules, duplicate registry or empty code scaffold.

### P2 — Industrial engineering capability

- [ ] Complete the panel-furniture product model: material specifications, panel construction, hardware, joinery, drilling, edge treatment, tolerances and assembly constraints. Unknown engineering inputs must remain explicit. The optional material plan records reviewed material specifications and declared hardware, edge band, finish, consumable and other quantities/part associations; the optional joinery plan covers declared straight dowel rows, nominal blind-hole coordinates, declared clearance checks, BOM allocation and nominal connectivity. Limited source-declared rigid parallel-axis worst-case fit and axial chains are implemented; general GD&T, measured conformance, machining qualification, assembly sequence/tool access, other joints, loads and engineering suitability remain unresolved. The exact new Python math and fit modules passed 54 direct test groups with controlled nominal geometry/joinery and a controlled registry/execution boundary calling the real linear-chain function; one group exhaustively enumerated corners for 100 seeded independent interval sets. Eight adapter checks used exact updated adapter code, actual CadQuery 2.8.0/OCP 7.9.3.1 subprocesses for one four-dowel nominal assembly, and controlled revision/store/joinery interfaces; they confirmed a successful geometry result retains a separate FAIL fit result, repeat recheck and refusal of missing/forged evidence. Six schema and eleven host/form/store-bridge checks passed with exact JavaScript source and controlled dependencies. New core and adapter blob hashes match the tested local files. Full installed math/host/revision integration, vendor/process tolerance evidence, maximum-size workload, GD&T, physical fit and manufacturing remain unqualified. The nominal dowel joinery model passed 41 direct positive/negative checks using the actual new Python model and material/face-contact source with a controlled centered-row math service fixture. Eight Product IR composition checks passed with controlled domain/math inputs. Five CLI schema cases and eleven host/review form cases passed with exact JavaScript source and controlled fixtures (including the browser script's rejection of changed dimensions/intent); six revision-bound joinery output/receipt checks and twelve existing CSV/CAD gateway regression groups passed with actual gateway source and controlled connector/store fixtures. The full repository runtime, native-backend parity for joinery inputs, vendor specifications, assembly-motion/strength checks and physical manufacturing remain unqualified. Limited real drilled CAD and nominal dowel STEP generation/readback are now implemented. The exact machined STEP worker passed 18 direct positive/negative checks on Linux Python 3.13.5 with real CadQuery 2.8.0/OCP 7.9.3.1: three controlled cabinet/connector configurations (4, 13 and 11 nominal dowels), identical repeat readbacks, rejection of uncut/shifted/short/wrong-diameter bores, displaced/missing dowels, assembly-only changes, wrong units, external references, incomplete models, invalid directions and count limits. Eight execution adapter checks passed using actual independent CAD subprocesses with controlled revision/reconstruction/storage interfaces. Twenty gateway and CLI-schema checks passed using exact JavaScript source and controlled transport/storage fixtures, including nominal/CSV compatibility. Both tested Python source hashes match the committed blobs. Full installed repository/host workflow, maximum-size runtime qualification, arbitrary external drilled STEP, vendor-specific features, actual fit/tooling/load and physical manufacture remain unverified.
- [ ] Extend registered mathematics only for concrete engineering needs. Review and pin NumPy, SciPy or SymPy when a specific numerical or symbolic algorithm warrants them; verify domains, units, precision and results. Do not add mandatory unused dependencies.
- [ ] Complete the cabinet delivery workflow: consistent Web preview, scaled prototype, CAD/STEP, dimensioned engineering drawings, BOM, applicable cutting/assembly data and inspection requirements. Bind every output to the reviewed product revision; identify unresolved manufacturing blockers.
- [ ] Extend industrial profiles and document specialist provider discovery, connection prerequisites, operation/format mappings and result contracts. Reuse actual host MCP/API/SDK/CLI access first; implement only a demonstrated missing boundary. Add an executable registration only when its implementation and output contract are verified. Provide a validated external-artifact intake before accepting host-generated artifacts into an integrated project revision. The initial four external intake contracts are implemented for the nominal open-cabinet profile. The original CSV validator passed 31 isolated checks; STEP passed 16 real CadQuery/OCP reader scenarios and the previously reported seven gateway scenario groups, with the four remaining targeted groups (wrong units, unavailable runtime, blocked recheck and unsafe path) subsequently passing. GLB/STL passed 44 isolated acceptance/rejection scenarios using actual CadQuery exports of four cabinet configurations (0, 3, 10 and 50 shelves), plus 20 gateway scenario groups and 12 existing CSV/CAD gateway regression groups using controlled project/transport fixtures. Full repository installation, end-to-end host integration, additional exporters and broader artifact/profile support remain open. Paired BOM/DXF validation passed 38 direct acceptance/rejection cases with controlled cabinet/material fixtures. The restricted DXF opened in independent ezdxf 1.4.4 and audited with zero errors. Five Product IR composition checks passed with controlled math/source inputs, including unchanged legacy IR, stable reconstruction and explicit incomplete status. Seventeen paired gateway scenario groups passed using the exact gateway/validators and controlled revision/transport fixtures. Twelve GLB/STL regression groups passed before the remaining run timed out. Full host parameter-form/save integration, arbitrary vendor DXF exports and manufacturing readiness remain unverified.

### P3 — Installation and release readiness

- [ ] Verify installation, discovery, permissions, cancellation and delivery on each claimed host and supported operating system. Mark unsupported environments accurately.
- [ ] Verify the complete cabinet workflow from host visual evidence or direct design inputs through parameter review, precise CAD and all three delivery channels in an isolated workspace. Record actual verification scope and resolve blocking defects.
- [ ] Review packaging, dependencies, licenses, secrets, file access, external transfers, cost authorization and failure recovery. Keep generated artifacts and temporary verification materials outside Git.
- [ ] Update the version and release metadata together only after the relevant completion criteria are met. Distinguish software/digital validation from physical manufacturing approval; do not declare production release until the applicable engineering requirements are satisfied.

### Execution rules

- Document and reuse existing specialist connections before creating provider-specific code. Keep engineering validation, artifact identity, approvals and paid-attempt state deterministic. Python first for domain logic, application services and necessary connectors; use reviewed Python mathematics and the existing C++ backend where appropriate. JavaScript is limited to necessary host transport and browser interaction.
- Use the host model for visual understanding. The OpenCV directory contains only its README; no implementation or dependency is planned without a separate engineering decision.
- Keep the repository limited to active implementation, required resources, operational configuration, current documentation and build tooling. Temporary verification, mock data, generated projects and logs belong outside the repository.
- Delete replaced implementations rather than retaining parallel production paths. Never mark an item complete from a placeholder, a catalog entry, a provider's unsupported assertion or an unverified build.
- Preserve the three delivery channels and actual user approvals. No automatic paid model call, external input transfer, dependency upgrade or machine operation without the required authorization.

## Local installation

Install Node.js 20 or newer. Python 3.8+ is required for the migrated domain, application, mathematical and connector services. Pillow, a suitable font, Blender, CadQuery and trimesh are required only for their relevant capabilities. Build the optional C++17 kernel with CMake. Install from an authorized local checkout of this private repository.

~~~sh
npm install -g .
image2project --version
image2project doctor
image2project tools
image2project call i2p_capabilities
npm run build:native
~~~

The Python math execution service owns registry-driven backend selection and native binary version/hash verification. The standard native build or I2P_NATIVE_KERNEL (absolute executable path) enables existing native-preferred routes. All seventeen algorithms have Python-owned typed interfaces. Fourteen native-preferred contracts have a standard-library fallback when the binary is absent. Superseded JavaScript math implementations and native codecs are deleted. NumPy, SciPy and SymPy appear as optional metadata only, not executable backends. See [runtime architecture](docs/ARCHITECTURE.md). Fourteen algorithm contracts prefer C++, two require it, and one is Python-only (full image-to-cabinet reference fitting). Use I2P_REQUIRE_NATIVE=1 to require the binary for migrated contracts. Cabinet preflight, layout and nominal face contacts prefer native execution; actual backend provenance is recorded for each calculation. Layout and contacts retain exact compatibility checks for stored revisions. Configure I2P_CAD_PYTHON for the dedicated CadQuery/trimesh environment. Reviewed Linux/Python 3.12 dependency versions are in requirements/. See [native kernel](native/README.md).

## Host adapters

| Host | Entry |
|---|---|
| Pi | Pi package / shared Skill and CLI |
| Claude Code | .claude-plugin/plugin.json and .mcp.json |
| Codex | plugin.json and mcp.json, or local MCP/Skill |
| WorkBuddy | Standalone Skill ZIP and local connector |
| QwenWork | Standalone Skill ZIP and local connector |
| Doubao | Desktop-specific plugin and CLI connector |
| DeepSeek Harness | platforms/dsh/ adapter; generated dist/dsh-image2project package |

See [platform installation](docs/PLATFORMS.md). Actual host installation and permissions must be checked; these local adapters do not imply mobile or cloud execution support.

## Connections

**Documentation-first, host-first integration.** Image2Project is an engineering capability plugin, not a universal vendor driver. Prefer an already configured, trusted host tool with a verified operation schema. For an unconnected provider, give the agent reviewed setup references, required capabilities, units, input/output contracts and acceptance checks; do not ship a placeholder adapter. Write a small Python adapter only if a required capability is unavailable through the host, or an essential deterministic execution, consent, transaction, safety or artifact-validation boundary cannot otherwise be enforced. Retain the active CadQuery, Blender and Tripo routes for environments that need them; do not duplicate them. Host-direct outputs are external evidence/drafts until accepted by an implemented validation/import route. Hardware discovery, fit checks and documentation are preferred; actual machine actions are outside the current executable scope.

AI models prefer official APIs; engineering software prefers trusted MCP, then API, SDK or CLI. Data services and hardware are independent. Discover registered providers using i2p_capabilities and refresh the chosen provider using i2p_connections_refresh. Upstream changes require review, not automatic upgrades. See [local MCP](mcp/README.md) and the authoritative `engine/domain/src/i2p_connectors/inventory.json` inside the shared core. Capability discovery and the live CadQuery gateway use the same Python connector service.

## Project organization and packaging

Read [AGENTS.md](AGENTS.md), [project layout](docs/PROJECT-STRUCTURE.md), [RELEASE.json](RELEASE.json), [architecture](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md), [five-stage workflow](docs/FIVE-STAGE-WORKFLOW.md), [algorithm governance](docs/LAYERS-AND-ALGORITHMS.md), [furniture implementation](docs/FURNITURE-FIRST.md) and [delivery contract](docs/DELIVERY-CONTRACT.md).

~~~sh
npm run build:native
npm run build:packages
~~~

The shared source lives at the repository root in `engine/`, `native/`, `src/`, `assets/` and `templates/`. Host-specific adapters live in `platforms/`; discovery manifests required at the root by their hosts remain there. `npm run build:packages` produces the three portable ZIPs and a self-contained DSH installation folder at `dist/dsh-image2project/`. Install DSH from that folder, not the adapter source directory. The repository contains implementation, required resources, current documentation and build tools. Local builds are not published. Generated projects, temporary development fixtures and verification artifacts stay outside source control.

CLI/MCP data defaults to ~/.image2project/runs; configure I2P_HOME, I2P_RUNS_ROOT and I2P_WORKSPACE for shared access. Set TRIPO_API_KEY in the environment or ~/.image2project/tripo_api_key.txt. Never commit credentials or run data. I2P_PYTHON, I2P_BLENDER, I2P_FONT, I2P_TRIPO_DOMAIN and I2P_TRIPO_MODEL configure optional engines. DSH retains its configured root and credential settings. See [privacy](docs/PRIVACY.md).

MIT License.
