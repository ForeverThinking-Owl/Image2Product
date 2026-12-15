# Image2Project

**Image2Project is an industrial design and manufacturing plugin for general-purpose AI agents.** Version `0.64.0-alpha.1` is the development baseline.

## Contribute to ForeverThinking

Use [Contribute](docs/WORKSPACE.md#field-experience) to share a measurement, empirical formula or manufacturing lesson. Review submissions and receipts in your local workspace. New contributions enter private review. Share improvement requests separately from engineering evidence. **New workspaces automatically send eligible Agent summaries to ForeverThinking for internal review.** Turn both categories off on Home or manage each in Contribute. Manual notes require confirmation. See [privacy](docs/PRIVACY.md). Project files stay on the device.

## Free local workspace

Use the [desktop workflow](docs/WORKSPACE.md) for the login-free edition. Run the supplied local installer with Node 20+ on the computer that should own the files. The plugin opens a bilingual workspace with project selection, revision history, drawings, BOM, inspection records, reference files and searchable engineering knowledge. The default tools require no Image2Project account, cloud budget or provider key. The host supplies its own model.

## Shared engineering service

[Image2Project-Core](https://github.com/ForeverThinking-Owl/Image2Project-Core) owns the engineering source. This repository owns host adapters, the shared Skill, CLI, MCP and packaging. [Image2Project-Cloud](https://github.com/ForeverThinking-Owl/Image2Project-Cloud) is an optional loopback adapter for trusted development. Local plugins work offline after installation. See [service boundaries and upgrades](docs/CORE-SERVICE.md).

## Agent plugin MVP

[Install the plugin and check the environment](docs/AGENT-PLUGIN.md). The host selects the model. Pi and DeepSeek Harness have native adapters. Codex, Claude Code and Qwen Code can discover the local MCP service through plugin manifests. WorkBuddy, QwenWork and other hosts can use local stdio or a Skill with CLI access. The first design checks the local runtime automatically. Ask for a project overview, resume across sessions and hand off the verified package.

## Start a design project

Use [the two project actions](docs/PROJECTS.md) for panel furniture. Pass a brief to `i2p_project_start`. Use `i2p_project_continue` with the returned project ID for edits, part inspection, review and local CAD export. Omit the reply to resume. The engine can propose dimensions and stock, derive net sizes, screen applicable interfaces and save every design revision. Unknown physical properties stay unresolved. Set `I2P_PROJECT_ONLY=1` for a two-tool portable session.

[Fittings and features](docs/FITTINGS.md) connect the chosen parts to nominal holes, rounded pockets, countersinks, support pins, dowels and edge bands in local STEP and GLB. The review separates supplier dimensions from proposed installation details. Changing a joint or a panel recomputes the schedules and invalidates the prior export.

[Surface and motion review](docs/APPEARANCE.md) opens in the project page. Try finishes on individual faces, compare the original, inspect machined components and play screened hinge or slide motion. Send a revision-bound edit back through the same project conversation. Reviewed exports include a separate textured GLB and a surface schedule.

[Engineering drawings](docs/PROJECT-DRAWINGS.md) follow the reviewed panels into an A3 PDF, SVG sheets and audited millimetre DXF setups. Match the marked features to the bill of materials, datum table and process order. For new exports the CAD interpreter also needs ezdxf and ReportLab.

[Material planning](docs/PROJECT-MATERIALS.md) compares sheet sizes and inspected offcuts using the same cores, finishes and fittings. Ask for materials to see layouts, yield, remaining stock and itemized direct costs. The engine can plan with trial sizes while prices are missing.

[Assembly guidance](docs/PROJECT-INSTALLATION.md) searches panel entry sides and installation order. Replay steps on the reviewed model, inspect blocked approaches, then open the illustrated guide for numbered parts, fittings, drawing links and tool clearance assumptions.

[Dimensional inspection](docs/PROJECT-QUALITY.md) builds a first article form from drawing tolerances, feature datums and fitting pairs. Record specimen results separately from the design. Trace failed or uncertain readings to the affected assembly steps, log reviewed actions and require fresh evidence on reinspection.

[Project audit](docs/PROJECT-AUDIT.md) connects design inputs, verified CAD, drawings, quantities, costs, assembly and specimen evidence. Ask for `audit` to see revision impact, stage-specific decisions and the parts behind each risk.

## Who does what

| Participant | Role in a project |
|---|---|
| General-purpose agent | Understand the request, inspect available references, propose a structure, coordinate tools and ask the user for decisions. |
| **Image2Project** | Apply domain rules and [registered mathematics](docs/MATH-KNOWLEDGE-AND-PRECISION.md), record the reviewed product design in Product IR and verify engineering results. |
| Specialist AI model | Generate an optional shape candidate for visual review. Tripo has a guarded adapter. Meshy remains planned. |
| Engineering software | Perform specific operations such as CadQuery solid modeling or Blender rendering. The plugin checks the resulting artifacts within each operation's scope. |
| Hardware | Produce or measure physical parts under separate control. The plugin currently checks declared equipment limits and accepts supported measurement evidence. Machine control is disabled. |

Choose tools by their actual capabilities and permissions. A host that can inspect a photo may propose parts directly. With partial evidence, use supported observations, preflight findings and user review. Every host must meet the same engineering checks. See [how the five participants work together](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md#architecture).

The three delivery channels are **Web appearance preview**, **3D-print prototype** and **engineering documents**. The parameter form supports design review. Digital checks alone cannot authorize manufacturing.

## Product discovery

Start with `i2p_host_capabilities` for the current session, `i2p_recognition_guide` for observations to gather and `i2p_product_analysis` to compare structures. These read-only tools accept partial observations, separate visible parts from hypotheses and identify missing information for each product. On a furniture poster, coffee and dining tables can share structural rules while keeping their size labels separate.

Start with [industry engineering](docs/INDUSTRIES.md). The shared model covers parts, interfaces, simultaneous demands, dimensional variation, operations and acceptance. Product names have no dispatch authority. The host supplies observations and develops the geometry from the brief.

## Multi-product workflow

Use [structure workflow](docs/STRUCTURE-WORKFLOW.md) to separate grouped products, identify unsupported construction and hand a named study to another host. It returns missing inputs and a proposed call. Resume from verified CAD, process or package receipts in the same workspace.

## Reusable components and composite layers

Use [component assemblies](docs/COMPONENT-ASSEMBLY.md) for stand-alone concepts or variants of a pinned G2 frame. Plan reusable parts with `i2p_component_assembly`, generate a separate local study with `i2p_component_cad` and verify its files with `i2p_component_cad_check`. Inspect individual layers, actual face contacts and nominal material quantities. These studies remain on hold and do not inherit downstream manufacturing checks.

## Soft surfaces and cover studies

Use [soft surfaces](docs/SOFT-SURFACE.md) to explore a bicubic foam proposal, prescribe displacement with a declared compression curve and screen top cover strips. Start independently or reuse reference spans from a pinned G8 foam member. Keep the geometric checks, response assumptions and fabric limits separate.

## Component connections and assembly

Use [G25 engineering optimization](docs/ENGINEERING-OPTIMIZATION.md) to generate rectangular STEP variants, test dimensions, material choices, support translations and bond stiffness under fixed demands, and review a Pareto selection after G24 checks.

Use [G24 numerical verification](docs/VERIFICATION.md) to select STEP mesh intervals, track modes across nested grids and test sensitivity to material, interface and load assumptions. Check the grade and unresolved evidence before reusing a result.

Use [G23 dynamics](docs/DYNAMICS.md) to inspect natural frequencies and relative shapes of restrained STEP solids, screen harmonic blocks and half-sine shocks, and compare damping and bond stiffness under fixed demands. Fatigue requires applicable signed-axis S-N data.

Use [G22 assembly contact](docs/ASSEMBLY-CONTACT.md) to sample millimetre STEP solids on a common grid, inspect coverage and pair aligned surfaces. Compare compliant connections, opening, friction and force redistribution. Verify local mesh sensitivity before interpreting stress projections.

Use [G21 simulation](docs/SIMULATION.md) to mesh one rectangular member of a pinned G20 study, compare mechanical and thermal displacements across two grids, inspect SVG fields and review candidate beam thicknesses. The internal solver does not require a connected external CAE service.

Use [G20 mechanics](docs/MECHANICS.md) to trace loads from a pinned G19 design through individual connections to the floor. Check tipping independently, screen selected beams and columns, and compare declared support locations under unchanged demands. These conditional checks carry no physical load rating.

Use [G19 assembly design](docs/ASSEMBLY-DESIGN.md) to review a G18 study as a contact graph. Resolve attachment methods, reconcile G17 hardware and search staged placement paths in an explicit workspace. Inspect the numbered SVG, tool checks and per-step translations. Keep reviewed cabinet motion and manufacturing evidence separate.

## Process planning and manufacturability

Start a [G18 process study](docs/PROCESS-ROUTING.md) with a G17 BOM or sourced stock and features. Generate part routes, screen machine and tool profiles, review alternatives and estimate listed costs. Keep the [reviewed cabinet process](docs/MANUFACTURING-PROCESS-PLANNING.md) for independent nesting, fixture and production scenario evidence.

## Engineering references and supplier quotes

Use [G17 supply knowledge](docs/SUPPLY.md) to search manufacturer records, compare standard parts and hardware, and review dated supplier quotes. Build a nominal BOM from cabinet parameters or a replayed G16 selection. A matching component receipt can supply curved volumes. The catalog works offline and never orders goods.

## Structure generation and search

Use [structure search](docs/DESIGN-STRUCTURES.md) to generate alternatives from a component pool, explicit attachment rules, optional pins and dimensional variables.

## Design requirements and decisions

Use [design requirements](docs/DESIGN-REQUIREMENTS.md) to turn a structured brief into limits and objectives. Compare component proposals through G12 and review per-requirement outcomes.

## Design feedback and correction

Use i2p_design_feedback to diagnose nominal failures, compare a proposed repair with the baseline and test each edit by reversing it separately. After review, i2p_design_correct replays the diagnosis, generates and verifies local CAD and can save a checked G13 case. It preserves fixed targets and review gaps. See [Design feedback](docs/DESIGN-FEEDBACK.md).

## Engineering knowledge and reusable experience

Use [design experience](docs/DESIGN-EXPERIENCE.md) to find engineering rules, capture replayed design searches and test related proposals against another product's own constraints. Local cases retain sampled outcomes and optional historical CAD checks. A new product still requires its own evidence and review.

## Constrained design search

Use [design optimization](docs/DESIGN-OPTIMIZATION.md) to explore explicit variations on a G11 design. Compare the baseline with feasible alternatives under ordered objectives, inspect violations and return a selected proposal for separate review. The search preserves declared user targets and existing cover limits.

## Structure inference and design orchestration

Use [design orchestration](docs/DESIGN-ORCHESTRATION.md) to compare structural hypotheses for one or more subjects, identify missing inputs and preflight a selected design. After review, run or resume the local rigid, layered, surface and topology candidate stages. Keep cover warnings and the separate manufacturing hold visible.

## Product topology and adaptive surfaces

Use [product topology](docs/TOPOLOGY.md) to inspect G8 contact graphs, subdivide a joined bicubic design or G9 surface, and clip the resulting solids to the original planar outline. Compare the selected parent member with the new local zones and inspect verified contact areas. The parent remains unchanged.

## Parametric structure drafts

Use [parametric structure drafts](docs/PARAMETRIC-STRUCTURE.md) with layout custom and an explicit definition. Recalculate missing dimensions with user targets or reasoned proposals.

## Local concept CAD

Use [structure CAD](docs/STRUCTURE-CAD.md) to generate a separate solid for each member of a complete parametric proposal. Keep the original boxes or specify round columns, circular tops, rounded corners or polygon outlines. The local CadQuery worker exports a STEP assembly, a grouped GLB, an exploded SVG and a self-contained 3D preview. Check the returned receipt with `i2p_structure_cad_check` before sharing a saved candidate. This path leaves the reviewed Product IR and final delivery jobs unchanged.

## Material and connection studies

Use [structure process studies](docs/STRUCTURE-PROCESS.md) with a pinned local CAD candidate. Start without a plan to list its members and contacts. Compare explicit stock, grain, trim, bands and dowel layouts. Inspect drilled substrate solids, net material estimates and schedules separately from the original finished assembly.

## Engineering screens for concept studies

Use [structure verification](docs/STRUCTURE-VERIFICATION.md) to test staged assembly, static tipping and conditional force balance on a pinned process study. Start with `i2p_structure_verify` using both receipt pairs. Keep nonunique load sharing and unverified strength unresolved. The tool reads existing snapshots and leaves Product IR unchanged.

## Manufacturing review packages

Use [manufacturing review packages](docs/STRUCTURE-PACKAGE.md) to compare declared inventory with actual rough blanks. The plugin rechecks the process study and verification scenario, verifies the cut layout and exports a local folder containing an offline review page, dimensioned drawings, per-face DXFs, STEP, schedules, a BOM and proposed operation dependencies. These files remain on hold.

## Manufacturing preflight

Use [manufacturing preflight](docs/STRUCTURE-PREFLIGHT.md) to screen a pinned review package against declared equipment limits, fixture footprints, drill access, dowel lots and worst-case fit. Compare first-article dimensions with their error bounds. Retain all prior holds.

## Iterative workflow

For image-led work, review provisional appearance separately. Fully specified designs can proceed directly to calculation.

Revisit changed assumptions and recompute affected results. Keep historical receipts immutable.

Acquire parameters proactively: existing requirements and project history, actual image evidence, registered mathematical deductions, manufacturer/standard-part/material references, then reasoned design proposals. Ask only unresolved important decisions and consolidate confirmation. Never fabricate measurement facts or engineering formulas.

## Implementation

Prefer Python for new domain logic, engineering workflows and software adapters; use the Python math registry and reviewed standard-library, scientific or C/C++ backends as appropriate. Keep JavaScript only for necessary host/transport/browser integration and remaining host-side workflows. Use one authoritative implementation for each domain capability. See AGENTS.md and docs/ARCHITECTURE.md. The current local installation still requires Node.js for existing host interfaces. Migrated domain operations require Python 3.8+ with no additional runtime package. Use I2P_PYTHON or DSH pythonPath; the doctor probes the actual domain protocol. The domain source package has its own pyproject.toml, internal module boundaries. The Python application layer now manages reviewed revision persistence, HEAD and transition history through a typed file repository port. Existing host canonical bytes and hashes remain unchanged.

## Visual evidence

Host-provided reference annotations declare original raster identity, origin and limitations. The reference route checks native-preferred projective rectification against the Python standard-library calculation; it does not add a vision detector or claim measured accuracy. The offline parameter form refreshes stale generated-shape suggestions after anchor edits without overriding independently supplied values.

## Current scope

Use `i2p_industry_plan` to inspect an explicit design, `i2p_industry_build` to export the reviewed result and `i2p_industry_check` to verify it. Panel designs produce nominal CAD and a joint schedule. Plush designs produce rectangular pattern pieces with seam pairings. Both show connections, loads, tolerances, operations and acceptance results on one page. See [inputs and limitations](docs/INDUSTRIES.md).

Earlier furniture revisions and evidence are historical. The host can inspect them. Product-specific creation, profile comparisons, named layouts, role kits and the bundled sewing pattern have been removed. Use the original version to reproduce an old design command. Existing project data is untouched.

## Local installation

Install Node.js 20 or newer. Python 3.8+ is required for the migrated domain, application, mathematical and connector services. Pillow, a suitable font, Blender, CadQuery and trimesh are required only for their relevant capabilities. Shelf CAD uses CadQuery with OCP and a built-in mesh reader. Probe with the shelf profile because the default cabinet checks different dependencies. Build the optional C++17 kernel with CMake. Install from an authorized local checkout of this private repository.

~~~sh
npm install --ignore-scripts --no-audit --no-fund
npm install -g .
image2project --version
image2project doctor
image2project tools
image2project call i2p_capabilities
npm run build:native
~~~

The Python math execution service owns registry-driven backend selection and native binary version/hash verification. The standard native build or I2P_NATIVE_KERNEL (absolute executable path) enables existing native-preferred routes. All 51 active algorithms have Python-owned typed interfaces. Twelve native-preferred contracts have a standard-library fallback when the binary is absent. Superseded JavaScript math implementations and native codecs are deleted. NumPy, SciPy and SymPy appear as optional metadata only, not executable backends. See [runtime architecture](docs/ARCHITECTURE.md). Fourteen algorithm contracts prefer C++, two require it, and thirty-seven are Python-only. Use I2P_REQUIRE_NATIVE=1 to require the binary for migrated contracts. Cabinet preflight, layout and nominal face contacts prefer native execution; actual backend provenance is recorded for each calculation. Layout and contacts retain exact compatibility checks for stored revisions. Configure I2P_CAD_PYTHON for the dedicated CadQuery/trimesh environment. Reviewed Linux/Python 3.12 dependency versions are in Image2Project-Core/requirements/. See [native kernel](https://github.com/ForeverThinking-Owl/Image2Project-Core/blob/main/native/README.md).

## Host adapters

| Host | Entry |
|---|---|
| Pi | Native extension and shared Skill |
| Claude Code | .claude-plugin/plugin.json and .mcp.json |
| Codex | plugin.json and mcp.json, or local MCP/Skill |
| WorkBuddy | Standalone Skill folder and local connector |
| Qwen Code | qwen-extension.json and local MCP |
| QwenWork | Standalone Skill folder and local connector |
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

Install the pinned private Core dependency first. Generated local runtimes include the approved Core files. Host-specific adapters live in `platforms/`; discovery manifests required at the root by their hosts remain there. `npm run build:packages` produces four local directories including a self-contained DSH installation at `dist/dsh-image2project/`. Install DSH from that folder, not the adapter source directory. The repository contains implementation, required resources, current documentation and build tools. Local builds are not published. Generated projects, temporary development fixtures and verification artifacts stay outside source control.

Fresh installations use ~/Image2Project/Projects and existing local journals retain ~/.image2project/runs. For advanced integrations, configure I2P_HOME, I2P_RUNS_ROOT and I2P_WORKSPACE for shared access. Set TRIPO_API_KEY in the environment or ~/.image2project/tripo_api_key.txt. Never commit credentials or run data. I2P_PYTHON, I2P_BLENDER, I2P_FONT, I2P_TRIPO_DOMAIN and I2P_TRIPO_MODEL configure optional engines. DSH retains its configured root and credential settings. See [privacy](docs/PRIVACY.md).

MIT License.
