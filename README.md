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

Fifteen external-artifact contracts are implemented: `i2p_external_artifact_import` validates nominal open-cabinet CSV, STEP, static GLB, scaled binary STL, a paired reviewed-material BOM CSV / dimension-labelled DXF, declared fixed-datum hole-group inspection JSON, sampled surface inspection JSON, sampled bore inspection JSON, bounded bore-zone inspection JSON, functional-size inspection JSON, integrated quality inspection JSON, a reviewed static assembly feasibility scenario JSON, a bounded coaxial translation search scenario JSON, a reviewed assembly motion scenario JSON and a bounded assembly sequence search scenario JSON. An optional reviewed `material_plan` in Product IR records panel materials, component quantities, part associations and unresolved categories. Paired intake requires a complete declared inventory and validates both actual files in one job. GLB is Web concept, STL a digital shape draft, and CSV, STEP and paired BOM/DXF populate engineering. None implies production release. See [external intake](docs/EXTERNAL-ARTIFACT-INTAKE.md) and [material and drawing contract](docs/BOM-DXF.md).

The optional reviewed `joinery_plan` adds source-bound straight cylindrical dowel rows on the nominal cabinet contacts. The Python model derives paired blind-hole entry/end points, panel-local coordinates, nominal coaxial assembly constraints and BOM allocation checks. Unknown contacts, disconnected parts and unallocated hardware remain explicit. The offline review recomputes and shows the derived geometry; dimension/intent edits require renewed review. The default nominal CAD job with a joinery model adds `engineering/joinery-model.json`; its STEP/meshes/drawings remain unmachined. Explicit `cad_mode=machined_joinery` on the existing cadquery.assembly route produces a separate engineering-only job: drilled panel and nominal cylindrical dowel solids, assembled STEP, and a fresh STEP readback report checking actual bores, volume, validity and solid interference. It requires NOMINAL_CONNECTIONS_COMPLETE and 1–64 connectors; no machining tolerance, vendor-specific connector geometry or production release. See [joinery contract](docs/JOINERY.md) and [machined STEP](docs/MACHINED-STEP.md).

Optional `tolerance_plan` and derived `fit_model` add source-declared worst-case linear dimension chains, diameter limits, parallel-axis offset, blind-hole depth/embedding, axial stock span and joint gap checks. The model uses exact decimal intervals and records PASS, FAIL or INCOMPLETE only for the declared assumptions. Nominal CAD geometry remains unchanged. A machined_joinery job with a plan archives `engineering/fit-analysis.json` and a separate fit check, independently reconstructed on receipt read; geometry success does not override a failed fit. See [tolerance and fit contract](docs/TOLERANCE-FIT.md).

Optional `gdt_plan` and derived `gdt_model` define a right-handed nominal A/B/C panel datum and entry-face groups of cylindrical position and orientation requirements. A separate `cabinet_hole_group_inspection_json` intake checks declared fitted straight axes at the reviewed nominal inspection sections using exact squared distances and an explicit radial endpoint error bound. It retains valid failed, incomplete or indeterminate evidence without certifying physical conformity. No automatic alignment, full GD&T standard compliance or manufacture release. See [datum and hole-group inspection](docs/GDT-INSPECTION.md).

Optional `surface_plan` and derived `surface_model` declare the sampled face requirements independently of joinery. `cabinet_surface_inspection_json` accepts actual labelled 3D surface points, fits unweighted orthogonal planes, establishes an ordered computational A/B/C datum, and checks sampled flatness and datum-oriented parallel-plane widths with explicit measurement/error bounds and coverage limits. Exact rational certificates distinguish sufficient pass/fail evidence from indeterminate cases; no least-squares width is mislabeled as the exact minimum-zone result. See [surface inspection](docs/SURFACE-INSPECTION.md).

Optional `bore_plan` and derived `bore_model` add reviewed per-hole form and sampling requirements to the GD&T model. `cabinet_bore_inspection_json` accepts labelled transverse wall-ring points in an externally realized fixed datum, fits projected 3D circles and a shared section-center cylinder candidate, and checks guarded sampled radial envelopes and fitted-axis position/orientation. A candidate envelope can prove a sampled form pass; exceeding it does not prove a global minimum-zone failure. Fitted diameter remains diagnostic. See [bore inspection](docs/BORE-INSPECTION.md).

Optional per-hole `zone_search` within `bore_plan` records a reviewed continuous center/axis-endpoint search domain, optimality gap, work budget and optional sampled inner/outer diameter limits. The registered bounded radial optimizer encloses minimum-zone width, maximum sample-inner diameter and minimum sample-outer diameter optima with independent feasible witnesses and outward-rounded bounds. `cabinet_bounded_bore_zone_inspection_json` reuses the actual bore evidence and the existing fixed-datum axis checks in a separate task. Bounds can prove conditional pass or failure even before convergence; a budget-limited uncertain result stays indeterminate. No unrestricted global optimum, physical inscribed/circumscribed solid, measured size/fit or release is asserted. See [bounded radial optimization](docs/RADIAL-ZONE-OPTIMIZATION.md).

Optional per-contact `size_inspection` within `tolerance_plan` adds reviewed local size sampling, RFS/MMC/LMC hole-position modifiers and a first-side measured offset limit. `cabinet_functional_size_inspection_json` reconstructs the reviewed joinery, fit and GD&T models, accepts actual identified pin/two-hole diameter readings and separately reported full-evaluated-span functional envelopes, and computes guarded size, conditional material departure/position and paired radial clearance in a declared parallel seated pose. Fitted or finite-sample diameters never become actual envelopes automatically. Nominal design fit, measured radial checks, theoretical material boundaries and unverified axial/physical fit remain separate. See [functional size inspection](docs/FUNCTIONAL-SIZE-INSPECTION.md).

The `cabinet_integrated_quality_inspection_json` contract combines actual same-specimen surface, fixed-datum hole-group, bore and functional-size evidence in one revision-bound report. Independent paired observations check the computed A/B/C datum against the declared fixed setup; explicit externally justified full-domain error bounds must already be included in dependent measurement bounds. It retains base-limit axis diagnostics separately from the functional material-condition operator and nominal design fit. It does not estimate an arbitrary registration, qualify a physical datum, certify complete surfaces or approve production. See [integrated quality inspection](docs/QUALITY-INSPECTION.md).

The `i2p_quality_control` tool opens a revision-bound quality case from a reverified integrated inspection with blocking findings, records the reviewed cause assessment and corrective action, records reported execution, and attaches a separately acquired integrated reinspection bound to the completed action. The same physical specimens and current reviewed design are required for ordinary correction; an explicitly reviewed design change requires a direct changed Product IR successor and a distinct conditional closure status. Nonpassing or incomplete evidence leaves the case open. Immutable case events and optimistic case hashes preserve history without editing Product IR or approving manufacture. See [manufacturing quality control](docs/MANUFACTURING-QUALITY-CONTROL.md).

The `cabinet_static_assembly_feasibility_json` route evaluates a reviewed declared ideal dimensional scenario against the reconstructed nominal cabinet joinery and tolerance intervals. One common rigid pose per panel is used for every dowel, with an anchored finite candidate set, exact rational quaternion transforms, finite end-cap axial projection, conservative radial containment and static panel/pin envelope separation. A passing witness covers only the supplied ideal scenario, not all tolerances, physical specimens, motion or production. It does not replace the independent parallel-axis fit result or modify Product IR. See [static assembly feasibility](docs/ASSEMBLY-FEASIBILITY.md).

The `cabinet_coaxial_translation_search_json` route automatically synthesizes common panel translations with identity rotations and exact coaxial constraints, in explicitly reviewed bounded domains. The rational difference-constraint graph returns feasible translation enclosures or checked negative-cycle/dimension contradictions within that restricted model. Up to nine finite generated poses are independently checked by the existing seated-dowel and static box certificates. Graph feasibility is not a collision-free witness; no witness does not exclude general assembly. See [coaxial translation search](docs/COAXIAL-TRANSLATION-SEARCH.md).

The `cabinet_assembly_motion_json` route verifies reviewed initial staging, preinstalled straight dowels, ordered single-panel fixed-orientation linear translations and declared tool box normal approaches at stationary checkpoints. Exact rational swept-box time intervals detect intermediate panel-box overlaps; guarded parallel bore bounds and pin/tool envelope separation provide conservative continuous certificates. The final seated state is independently verified. Missing tool checks remain NOT_RUN, and unresolved envelope overlaps do not prove actual collision. No arbitrary path/sequence search, rotation during motion, pin installation, fixture/human access or physical approval is implied. See [assembly motion](docs/ASSEMBLY-MOTION.md).

The `cabinet_assembly_sequence_search_json` route generates assembly orders and direct or monotone axis-order paths between reviewed staging and final poses. It enforces declared precedence, exact continuous-motion checks, stationary fixture envelopes, workspace containment and listed tool approaches at stationary checkpoints. Deterministic bounded search reports a witness, endpoint obstruction, finite-family exhaustion or work-budget exhaustion. No witness does not establish general infeasibility; physical operation and manufacturing approval remain separate. See [assembly sequence search](docs/ASSEMBLY-SEQUENCE-SEARCH.md).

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

The Python math execution service owns registry-driven backend selection and native binary version/hash verification. The standard native build or I2P_NATIVE_KERNEL (absolute executable path) enables existing native-preferred routes. All 31 algorithms have Python-owned typed interfaces. Fourteen native-preferred contracts have a standard-library fallback when the binary is absent. Superseded JavaScript math implementations and native codecs are deleted. NumPy, SciPy and SymPy appear as optional metadata only, not executable backends. See [runtime architecture](docs/ARCHITECTURE.md). Fourteen algorithm contracts prefer C++, two require it, and fifteen are Python-only. Use I2P_REQUIRE_NATIVE=1 to require the binary for migrated contracts. Cabinet preflight, layout and nominal face contacts prefer native execution; actual backend provenance is recorded for each calculation. Layout and contacts retain exact compatibility checks for stored revisions. Configure I2P_CAD_PYTHON for the dedicated CadQuery/trimesh environment. Reviewed Linux/Python 3.12 dependency versions are in requirements/. See [native kernel](native/README.md).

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
