# Image2Project

**Image2Project is an industrial design and manufacturing plugin for general-purpose AI agents.** Version `0.45.0-alpha.1` is the development baseline.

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

The [discovery guide](docs/PRODUCT-DISCOVERY.md) covers tables, seating, beds, cabinets and rotating shelves. Only the open cabinet and rotating shelf have registered furniture engineering workflows. The host or user supplies observations. Provider discovery and approval remain separate.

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

Use [structure search](docs/DESIGN-STRUCTURES.md) to compare different constructions for one target. Start with an explicit component pool and the required roles. Explore table supports, seating rows, bed assemblies or custom attachment graphs. Check each layout's best candidate and the overall Pareto set. Replay a feasible choice before G11 review.

## Design requirements and decisions

Use [design requirements](docs/DESIGN-REQUIREMENTS.md) to turn a structured brief into explicit limits and ordered objectives. Compare G11 proposals through G12 or screen nominal cabinet and rotating shelf variants with their registered calculations. Inspect per-requirement checks and Pareto tradeoffs. Keep qualitative goals, missing evidence and engineering review separate.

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

Use [parametric structure drafts](docs/PARAMETRIC-STRUCTURE.md) to compare rectangular assemblies. Call `i2p_structure_draft` with a layout name to collect missing dimensions, then recalculate with user targets or reasoned proposals. Reuse a top on posts, a pedestal or a deck on a perimeter frame, or compose a custom layout. The solver checks relative placement, contact, interference, ground connectivity and gaps. Drafts remain separate from engineering revisions and production release.

## Local concept CAD

Use [structure CAD](docs/STRUCTURE-CAD.md) to generate a separate solid for each member of a complete parametric proposal. Keep the original boxes or specify round columns, circular tops, rounded corners or polygon outlines. The local CadQuery worker exports a STEP assembly, a grouped GLB, an exploded SVG and a self-contained 3D preview. Check the returned receipt with `i2p_structure_cad_check` before sharing a saved candidate. This path leaves the reviewed Product IR and final delivery jobs unchanged.

## Material and connection studies

Use [structure process studies](docs/STRUCTURE-PROCESS.md) with a pinned local CAD candidate. Start without a plan to list its members and contacts. Compare explicit stock, grain, trim, bands and dowel layouts. Inspect drilled substrate solids, net material estimates and schedules separately from the original finished assembly.

## Engineering screens for concept studies

Use [structure verification](docs/STRUCTURE-VERIFICATION.md) to test staged assembly, static tipping and conditional force balance on a pinned process study. Start with `i2p_structure_verify` using both receipt pairs. Keep nonunique load sharing and unverified strength unresolved. The tool reads existing snapshots and leaves Product IR unchanged.

## Manufacturing review packages

Use [manufacturing review packages](docs/STRUCTURE-PACKAGE.md) to compare declared inventory with actual rough blanks. The plugin rechecks the process study and verification scenario, verifies the cut layout and exports an offline review page and ZIP with dimensioned drawings, per-face DXFs, STEP, schedules, a BOM and proposed operation dependencies. These files remain on hold.

## Manufacturing preflight

Use [manufacturing preflight](docs/STRUCTURE-PREFLIGHT.md) to screen a pinned review package against declared equipment limits, fixture footprints, drill access, dowel lots and worst-case fit. Compare first-article dimensions with their error bounds. Retain all prior holds.

## Iterative workflow

For image-led work, prefer an early Web preview of a provisional shape when generation is useful and authorized. A fully specified parametric design can proceed directly to calculation and review. For example, the rotating shelf can use local CadQuery without a shape service or a connected machine.

Confirm the design before final engineering execution. Return to earlier decisions when evidence changes. Preserve unchanged inputs. Record feedback with `i2p_iteration_feedback` and inspect earlier decisions with `i2p_project_history`. A design change needs a new reviewed revision. Repeating the same design creates a new job.

Acquire parameters proactively: existing requirements and project history, actual image evidence, registered mathematical deductions, manufacturer/standard-part/material references, then reasoned design proposals. Ask only unresolved important decisions and consolidate confirmation. Never fabricate measurement facts or engineering formulas.

## Implementation

Prefer Python for new domain logic, engineering workflows and software adapters; use the Python math registry and reviewed standard-library, scientific or C/C++ backends as appropriate. Keep JavaScript only for necessary host/transport/browser integration and remaining host-side workflows. Use one authoritative implementation for each domain capability. See AGENTS.md and docs/ARCHITECTURE.md. The current local installation still requires Node.js for existing host interfaces. Migrated domain operations require Python 3.8+ with no additional runtime package. Use I2P_PYTHON or DSH pythonPath; the doctor probes the actual domain protocol. The domain source package has its own pyproject.toml, internal module boundaries. The Python application layer now manages reviewed revision persistence, HEAD and transition history through a typed file repository port. Existing host canonical bytes and hashes remain unchanged.

## Visual evidence

Host-provided reference annotations declare original raster identity, origin and limitations. The reference route checks native-preferred projective rectification against the Python standard-library calculation; it does not add a vision detector or claim measured accuracy. The offline parameter form refreshes stale generated-shape suggestions after anchor edits without overriding independently supplied values.

## Current scope

- First industrial profile: open rectangular panel-furniture cabinet, fixed equally spaced shelves, optional applied back. Annotated photograph fitting, six independent nominal dimensions, offline HTML review, CAD assembly/parts, GLB/HTML, scaled STL, nominal panel schedule and projection SVG. No automatic image landmark detector, complete production drawings, validated joinery/material/load, or production release.
- [Rotating corner shelf](docs/ROTATING-CORNER-SHELF.md) supports a local workflow without a shape provider. Use the explicit `rotating_corner_shelf` profile to review archived observations, design intent, eight parameters and three plan views. After confirmation, `cadquery.assembly` generates an offline articulated Web view, a fixed display STL and separate STEP assemblies at 90°, 180° and 270° with part files and schedules. A four-opening example has 24 panels and three axial placeholders.
- For each shelf job, read `delivery-index.json` and recheck with `i2p_provider_result`. The optional `motion_scenario` checks a continuous symmetric path. A fitting endpoint can hide an earlier wall collision. The optional `print_scale` ranges from 0.01 to 1 and defaults to 0.1. Only the 90° print copy fills the shaft clearance and fuses the solids. Mesh validation covers topology, orientation, size and volume. Hardware, actual printing and production remain unverified.
- [Shelf panel and pivot review](docs/ROTATING-CORNER-SHELF.md#review-panels-and-a-pivot-candidate) provides individual full-size DXF outlines, an indexed panel register and a printable engineering review. The optional `pivot_spec` checks one plain sleeve per arm at worst-case declared dimensions. A missing candidate leaves the fit open. Nominal drawings have no banding, fastening, tooling or stock allowances. Manufacturing stays blocked.
- [Three-washer pivot comparison](docs/ROTATING-CORNER-SHELF.md#compare-a-three-washer-pivot) accepts a separate `stack_spec` alongside `pivot_spec`. It checks the seated and lifted wings, washer bearing surfaces and end play. A passing proposal adds a separate, independently checked pivot STEP and component list. The original assembly remains available for comparison. Physical support and fastening are unresolved.
- [Shelf dowel review](docs/ROTATING-CORNER-SHELF.md#review-paired-shelf-dowels) supports paired blind holes at three seams per level and optional dimensional limits. Passing proposals include a separate bored-panel STEP with independent solid and hole readback. [Sleeve comparison](docs/ROTATING-CORNER-SHELF.md#compare-catalog-sleeves-before-specifying-a-fit) identifies nominal shaft, housing, flange and washer conflicts before full fit analysis.
- [Shelf stock](docs/ROTATING-CORNER-SHELF.md#select-sheet-stock-and-compensate-exposed-edges) supports material cards, grain, panel faces, compensated substrate DXFs and rough blanks. The optional [steel hub study](docs/ROTATING-CORNER-SHELF.md#review-a-separate-steel-hub) checks a proposed recessed seat and four screws with an independent STEP readback. The original pivot bore stays in the panel drawings. Adopting the new bore requires fresh design review.
- Shape-to-parameter bridge: verified preview receipts, reviewed semantic axes and an independent anchor provide native-preferred overall dimension suggestions; current input, image and specification evidence takes priority. The saved cabinet revision records the shape reference and the confirmed-versus-predicted dimensions.
- Shape-first mesh route: archived images, reviewed recognition and constraints, guarded Tripo API, immediate unapproved Web candidate preview with optional local static-mesh proportion inspection, then iterative review, six Blender views, accepted model and final HTML/STL/A3 overview. Meshy remains unconnected. Template-based sewing patterns are separate; the built-in teddy-bear-v7 is not automatic photo-to-pattern reconstruction.
- The Python connector inventory describes 65 provider entries, including planned services. Tripo's existing tools use the registered Python REST adapter; cadquery.assembly is the first revision-bound Python gateway adapter. The host retains job/receipt orchestration and browser delivery while Python handles CAD probing, execution and engineering validation. Blender rendering, STL export and silhouette relief now call fixed operations through the same Python connector service; a version probe does not prove rendering readiness. Hardware profiles and fit checks do not connect or control actual machinery.

Twenty external-artifact contracts are implemented: `i2p_external_artifact_import` validates nominal open-cabinet CSV, STEP, static GLB, scaled binary STL, a paired reviewed-material BOM CSV / dimension-labelled DXF, declared fixed-datum hole-group inspection JSON, sampled surface inspection JSON, sampled bore inspection JSON, bounded bore-zone inspection JSON, functional-size inspection JSON, integrated quality inspection JSON, a reviewed static assembly feasibility scenario JSON, a bounded coaxial translation search scenario JSON, a reviewed assembly motion scenario JSON, a bounded assembly sequence search scenario JSON, a reviewed structural load scenario JSON, a reviewed vertical panel strength scenario JSON, a reviewed structural stiffness scenario JSON and a reviewed manufacturing process scenario JSON and a reviewed multi-stock cutting optimization scenario JSON. An optional reviewed `material_plan` in Product IR records panel materials, component quantities, part associations and unresolved categories. Paired intake requires a complete declared inventory and validates both actual files in one job. GLB is Web concept, STL a digital shape draft, and CSV, STEP and paired BOM/DXF populate engineering. None implies production release. See [external intake](docs/EXTERNAL-ARTIFACT-INTAKE.md) and [material and drawing contract](docs/BOM-DXF.md).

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

The `cabinet_structural_load_json` route reconstructs the reviewed nominal cabinet material/joinery and fit, then screens sourced directional beam properties, declared panel masses and centers, explicit load cases, equal/opposite connector point forces, compression-only floor reactions, friction and support-polygon tipping margins. It optionally solves uniquely determined vertical reactions using exact bounded elimination and retains underdetermined cases as incomplete. Gross shelf/top beam screening includes bending, shear and elastic deflection. Capacity data and interaction rules require applicable source evidence; no inferred physical strength, automatic stiffness model, buckling/racking or production qualification. See [structural load analysis](docs/STRUCTURAL-LOAD.md).

The `cabinet_vertical_panel_strength_json` route revalidates a complete embedded structural load scenario and uses the resolved joint, support and applied forces for each reviewed side/back panel. Exact gross-section axial and biaxial normal stress envelopes and ideal elastic axial end change are checked at load elevations, with separately guarded two-axis Euler references based on sourced effective lengths and elastic limits. Eccentric compression stability remains incomplete; no local/plate buckling, racking, load rating or physical qualification is inferred. See [vertical member strength](docs/VERTICAL-PANEL-STRENGTH.md).

The `cabinet_structural_stiffness_json` route assembles exact linear stiffness from reviewed axial/radial dowel and XYZ support springs and explicit rigid-panel or uniform in-plane shear assumptions. It solves up to 64 generalized displacements, redistributes connector and floor forces, verifies equilibrium and the elastic energy identity, and checks derived vertical-drift and diagonal-change gauges, joint slip and small-motion limits. Missing properties, unrestrained mechanisms and invalid bilateral contact states do not yield passing responses. Reuse original joint, floor, tipping and applicable beam checks; no general FE model, full panel deformation, nonlinear stability, actual load rating or production qualification. See [structural stiffness and racking](docs/STRUCTURAL-STIFFNESS.md).

The `cabinet_cutting_optimization_json` contract supplies the independently verified multi-stock guillotine plan, per-sheet cut sequence and candidate offcuts. The manufacturing process route requires that plan and independently reconstructs its cut trees and per-panel placements against reviewed material and machine stock declarations. `cabinet_manufacturing_process_json` also requires source-declared sheet/panel clamp and support footprints; it checks 2D exclusions against nested blanks, kerf corridors, edge-band access strips and dowel drill circles. The report combines stock utilization, cut order, operation DAG, machine/tool/setup limits and planar fixture access. 3D fixture collision, holding-force capacity, CAM/postprocessor, cycle time, live machine state, machine execution, guarding and operator safety remain NOT_RUN/DISABLED. See [manufacturing process planning](docs/MANUFACTURING-PROCESS-PLANNING.md), [cutting optimization](docs/CUTTING-OPTIMIZATION.md) and [integrated nesting and fixtures](docs/INTEGRATED-NESTING-AND-FIXTURES.md).

## Local installation

Install Node.js 20 or newer. Python 3.8+ is required for the migrated domain, application, mathematical and connector services. Pillow, a suitable font, Blender, CadQuery and trimesh are required only for their relevant capabilities. Shelf CAD uses CadQuery with OCP and a built-in mesh reader. Probe with the shelf profile because the default cabinet checks different dependencies. Build the optional C++17 kernel with CMake. Install from an authorized local checkout of this private repository.

~~~sh
npm install -g .
image2project --version
image2project doctor
image2project tools
image2project call i2p_capabilities
npm run build:native
~~~

The Python math execution service owns registry-driven backend selection and native binary version/hash verification. The standard native build or I2P_NATIVE_KERNEL (absolute executable path) enables existing native-preferred routes. All 63 algorithms have Python-owned typed interfaces. Fourteen native-preferred contracts have a standard-library fallback when the binary is absent. Superseded JavaScript math implementations and native codecs are deleted. NumPy, SciPy and SymPy appear as optional metadata only, not executable backends. See [runtime architecture](docs/ARCHITECTURE.md). Fourteen algorithm contracts prefer C++, two require it, and forty-seven are Python-only. Use I2P_REQUIRE_NATIVE=1 to require the binary for migrated contracts. Cabinet preflight, layout and nominal face contacts prefer native execution; actual backend provenance is recorded for each calculation. Layout and contacts retain exact compatibility checks for stored revisions. Configure I2P_CAD_PYTHON for the dedicated CadQuery/trimesh environment. Reviewed Linux/Python 3.12 dependency versions are in requirements/. See [native kernel](native/README.md).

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
