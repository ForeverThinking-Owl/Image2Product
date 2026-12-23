# Repository and project layout

## Entry points and recovery

The workspace lists open and structured projects together. Each structured revision binds its panel review, calculation evidence and geometry contract. Open designs retain the host source and display export independently.

Identify the record first. Preserve each identifier and digest in its original storage root. A display label or a recent-project search can help locate a design but cannot authorize edits.

| Desktop starting point | Operation | Verify |
| --- | --- | --- |
| Host connection | `i2p_project_continue` with only `{"project_id":"workspace"}` | Current session access, `workspace.access` and the offline index |
| [Open design](WORKSPACE.md#open-designs) | Start with a brief or resume with the project ID | Editable source, display export, declared units and current revision |
| [Production design](WORKSPACE.md#production-design-files) | Rebuild from a recipe or patch | `design_rebuild.py` stages documents from `production_design.py` or `profile_documents.py`. `profile_design.py` compiles mating features. `open_design.py` binds the source, mesh, part map and document hashes to one revision. |
| Historical panel project | Resume by ID and preserve the existing selection | Current source and target, scoped facts, assumptions and revision |
| Existing project | `i2p_project_continue` with the project ID | Read the latest `guide.resume` before a separate edit |
| Review or unresolved finding | Continue with a separate `review_stage` query, or use the engineering report and design plan | [Review protocol](COLLABORATIVE-REVIEW.md), input sources and bound checks |
| Exported package or inspection event | Continue with `reply` set to `audit` or the appropriate inspection query | Revision identity, package hashes and individual specimen history |

The optional field note action has no project authority. See [runtime dispatch](#local-execution) and [agent workflow](../README.md#start-a-design-project).

## Local execution

All new project starts use open_design.py. toolbox.py shares local calculations with the Python SDK, CLI and MCP. engineering_tools.py handles projection of saved measurements, evidence and explicit artifact requests. production_design.py reuses panel placement, CAD verification, drawings and process schedules. A record links model identity and assumptions. Authority for an actual delivery or production remains separate.

For open designs, project.py dispatches directly to open_design.py before entering the structured session. A per-project lock guards the expected revision. Each capture stages the declared files, generated viewer and manifest together, then advances .image2project/project.json atomically. open_mesh.py reads static geometry. mesh_scene.py and mesh-scene.js supply the shared mesh buffer and WebGL controls for open and engineering views. mesh-observe.js projects and selects visible surfaces. Open designs use the same mesh_observation.py routines for local Web and MCP measurements on hash-checked snapshots. The host owns source edits and regeneration.

The historical panel journal below uses [local engineering calculations](#local-calculations). See [service boundaries](INDUSTRIAL-PLUGIN-ARCHITECTURE.md#service-boundaries).

1. A native adapter, MCP stdio or CLI sends the request to the shared desktop scripts in `skills/image2project/scripts/`. `runtime.mjs` describes the host tools. `mcp.mjs` handles discovery, calls and cancellation over stdio. The loopback Web viewer has a separate process and purpose.
2. `project.mjs` invokes the Python project entry point. `project.py` checks the offline viewer digest. `session.py` loads the selected project, verifies the revision under the local lock and coordinates the operation. `library.py` reads the journal and the engineering report bound to it.
3. `project.mjs` validates the top-level types in the client-owned `engineering.json` contract. `desktop_command.py` checks request shape, selection identity and Web edit bindings. Under the project lock, `desktop_flow.py` stages the proposal. `brief.py` and `edit_scope.py` resolve language and protected fields. `panel_contract.py` and `i2p_domain/design_facts.py` bind units, provenance and revision. `i2p_domain/panel_axes.py` checks the effect of the edit. `panel_policy.py` handles provisional materials and joint choices. `i2p_domain/project_engineering.py` assembles the model with `project_structure.py` and `process_plan.py`. The report and the session commit use the same model.
4. For a [stage review](COLLABORATIVE-REVIEW.md), `collaborative_review.py` composes the stage view and checks the separate host assessment history. The desktop's `i2p_domain.engineering_review.quantitative_review` derives reproducible findings from the bound report and product model. Reading an existing design cannot silently attach a new rule pack or turn an observation into a verified measurement.
5. `desktop_guide.py` and `guide_page.py` prepare the agent handoff and local overview. `workspace.py` inlines the stylesheet, labels, review controls and contribution code into `workspace.html`. The language switch uses `workspace-i18n.js`. The resulting index needs no external assets for those controls. Offline files retain their original bytes.
6. On explicit export, `desktop_delivery.py` acquires the job for the reviewed revision. `project.py` prepares a CAD candidate outside the lock. Publication rechecks the job and revision, validates the receipt, composes documents and schedules, and verifies inventory before publishing a manifest. Specimen records keep a separate history.

### Local calculations

The desktop runs 17 engineering methods in process with the Python standard library. No server, network, host model, Cloud account or sibling checkout is required for these methods. From the plugin root run `node skills/image2project/scripts/image2project.mjs project-check`. Expect `calculation.mode=local` and `calculation.status=READY`. CAD has a separate availability result.

`engineering/` owns the implementations, method versions, units, assumptions and linked knowledge entries. `calculations.py` normalizes inputs, verifies results and fingerprints the implementation and data. `model_calculations.py` computes each distinct job once per proposal and preserves every target binding. A project stores calculation evidence with its revision. Earlier HTTP evidence stays bound to its original revision and engine identity. New revisions compute fresh evidence locally. Recompare a historical candidate locally before drafting it. The desktop resource lock pins the method and knowledge tables. Never relabel a historical result as a fresh check.

The client assigns roles, determines support directions, flags insufficient clearance and chooses alternatives. Nominal contact and sampled poses cannot establish strength or continuous clearance.

The following local Python entry points support independent checks. They do not run automatically against every project. Pass explicit inputs in the units named by each function. The exact mechanics and assembly functions accept bounded decimal strings. Their returned status includes applicability and unresolved conditions. A passing screen does not authorize manufacture.

| Module in `engineering/` | Local operations |
| --- | --- |
| `structural_load.py` | `beam` checks a simply supported rectangular section under uniform load. `solve` checks a cabinet reaction ledger and its load path. |
| `structural_stiffness.py` | `solve` checks small-motion drift and connection compliance with declared stiffnesses. |
| `vertical_strength.py` | `solve` screens gross vertical sections under balanced vertical loads. |
| `rigid_stability.py` | `solve` evaluates support polygon margins under the supplied load cases. |
| `assembly_pose.py` and `assembly_motion.py` | `solve` checks proposed dowel poses and straight translation steps respectively. |
| `tolerance.py` | `linear_chain` returns independent worst-case dimensional bounds. |

Run `python -IBS scripts/check-local.py` for deterministic desktop and mechanics reference cases. Release staging runs these checks on the packaged plugin. Add `--cad` to verify a panel volume and detect a sliding collision with the configured CAD interpreter. Use `--plugin PATH` to check another trusted installation. The reference inputs are synthetic and supply no material ratings or design defaults.

1. Compute the base opening before placing dividers. Local size overrides keep the original origins. Use the resulting individual openings for an unequal layout.
2. Submit up to 16 finished panel envelopes to `geometry.face_contacts` in stable order. Map results back to the original members for placement and connection proposals. Both consumers use the same faces.
3. Batch substrate dimensions before planning cuts and drawings. Only supplied density permits a supplemental panel mass estimate.
4. Choose hardware and insets on the desktop. Use `geometry.centered_row` for position offsets and `engineering.interface_envelope` for declared fit and force cases. Reject malformed positions and inconsistent verdicts before selecting a fitting.
5. Send the chosen translation or pivot to `geometry.box_motion`. Translation covers the whole axial sweep. Rotation checks nine poses only. A clear sample set cannot establish continuous clearance.
6. Batch eligible beam cases and material alternatives before deriving margins, checks and recommendations. Preserve missing inputs and conditional load assumptions. Unsupported solid features stay outside this panel review.

7. Run `manufacturing.nesting_optimize` (1.0.1) and `manufacturing.nesting_verify` (1.0.0) in batches. Restore transposed cut trees, rank alternatives on the desktop and replay the selected plan. Inventory, currency rules and remnant reservations stay with the client.
8. Batch tool, panel and fixture sweeps through `geometry.sweep_matrix`. The client selects receiving faces and searches the assembly order. Results describe positive-volume intersections on fixed-orientation paths. A blocked search has no authority over other assembly techniques.
9. For a current, sourced mass case use `engineering.floor_equilibrium`. A missing coefficient leaves sliding incomplete. A stale mass distribution requires updated evidence. The client restores case names and applies the review policy.

`calculations.phase` is `MODEL_BUILD`. Full records retain the raw result and its hash, input hash, units, provenance, backend, method version, engine digest and target bindings beside model and report hashes. Panel values use floating-point dimensions to preserve historical drawing hashes across JSON integer spellings. An archived receipt gives no indication of current readiness. Missing jobs produce no evidence.

On `CHECK_CALCULATION`, check the installed desktop package and the supplied inputs before resuming. Failed calculations cannot advance HEAD. An archived summary marked `NOT_RECALCULATED` provides no fresh evidence. Trial searches, replay and manufacturing checks use the same local methods. Engineering failures remain visible on drafts.

### Geometry and review identity

For each new structured revision `geometry_contract.py` stores `i2p-geometry-contract/1` beside Product IR. It binds project ID, revision number, millimetre units, the full Product IR digest, the active geometry digest, the panel model and report fingerprints and the calculation receipt digest. It preserves the existing numerical fingerprint encoding. The revision SHA-256 covers this record and the rendered page digest. External receipts and manifests reference that revision SHA-256.

- A panel export reuses the exact `manufacturing.layered_assembly` receipt from model construction. The desktop reconstructs the member inventory, bands, fittings and cuts from that receipt and the reviewed plan. It compares the CAD payload, solid evidence, appearance model, sheet projections, BOM and schedules before publication. The drawing index, appearance verification, audit and delivery manifest carry the same design binding.
- A promoted construction is recompiled from its selected route before commit. Its placed solids become the primary model. The panel report covers only the panel submodel. A panel approval cannot release a promoted assembly. The geometry review and authorized review copy use the same member list, motions, openings, views and material assignments. Stock dimensions and machined local extents can differ. Rotated curved profiles have conservative world limits. Measured STEP extents drive finished dimensions after placement checks.
- A changed or restored design has a new revision identity. Until solid review succeeds, recent projects and the workspace leave the primary dimensions unavailable. A panel layout remains a separate reference. Stored files are read against their own revision, with no automatic migration. Older revisions retain their original checks. Rebuild a geometry review before requesting a new copy if its evidence changed.

### Reference constraints and exterior authorship

A valid image start keeps its selection-scoped reference intake under the project lock before construction. A retry must preserve user requirements, source evidence, feature protections and required band functions. The immutable revision remains authoritative after commit. Observed visual paths and proposed counts travel with the feature inventory. Their presence alone does not verify resemblance.

The sliding assembly uses storage_exterior.py for independent exterior members and storage_layout.py for mechanism layout. Host shapes and joints are resolved through the regular construction contract. A depth-only change preserves external parts and uses solid regression checks. The workspace and host publish the verified solid review and checks for the current revision. Panel reports remain scoped to panel calculations.

### Local solid workers

The Windows x64 full kit selects a managed Python with CadQuery 2.7.0, ReportLab 4.4.10 and ezdxf 1.4.5. For manual setups set `I2P_CAD_PYTHON` before connecting the host. The installer does not download or execute a service launcher. A missing CAD environment leaves project history and numerical calculations available. On `CHECK_CAD`, inspect the reported failure, interpreter and package integrity.

`solid_cad.py` validates the geometry contract, checks the packaged worker hashes, runs a fixed script with isolated Python in a private temporary directory and reads only the expected bounded files. The 300-second limit applies to each build. Only geometry and view settings enter the worker. CAD never reads the project journal or calls an agent. The worker reimports STEP and checks geometry, volumes and contacts. The desktop checks the measured inventory against the requested parts and the GLB. Review and delivery compare the same measured evidence for profiles. Export timestamps and STEP style identifiers may vary. The delivery manifest binds the actual file bytes. Existing HTTP evidence stays readable without a service.

`panel_cad.py` prepares a geometry-only request with solid and instance IDs, colors, separation offsets, expected contacts and machining primitives. Source images, supplier records, prices, output paths and project documents stay local. `cad_checks.py` checks STEP framing, mesh placement, volume and SVG content. The existing approval, export lease and revision checks still apply.

### Candidate studies

Use the existing project actions and [host instructions](../skills/image2project/SKILL.md#design-from-a-short-request). `desktop_command.py` validates one action at a time. `candidates.py` binds each candidate to its generator and revision. Each support search uses one local implementation and reuses equal beam and sizing inputs within the search. Grid replay starts a fresh study. Every layout still gets a separate geometry check. A search winner is a recommendation. Only an eligible, replayed panel study can supply `concept_draft`. With a host construction active, horizontal support searches are comparative only.

- `concepts.py` searches and ranks support alternatives. `construction.py` stores the host's route choices, proposed stock, interfaces and process sequence. The journal stores each construction specification once. Rebuild projections from that revision's specification and Product IR and check the digest before use.
- `design_target.py` resolves features, parts, connections and operations. `proposal.part_ids` identifies declared design intent. Only actual engineering links can support review. A study stays draft-only while engineering binding is pending.
- `candidate_geometry.py` resolves positioned profiles, panel references and anchored axes. The same module validates realized panel drafts and supplies bounds for both views. Fixed dependencies and new envelope overlaps block edits. An overlap is a conservative warning. An axis has no solid collision test. Review layers follow undirected interfaces and can include unchanged parts.
- Restoring a study requires the same target and panel model. Restoring a pre-study revision withdraws it. Both create a new revision without prior approval.

### Solid review of a selected construction

1. `construction_edit.promote` names the selected route. `product_geometry.py` converts it into `product_ir.geometry` (`i2p-geometry/2`). Each part has a local profile, size, world origin and right-handed axes. The record binds source IDs, design goals, route rationale, parts, ordered operations and connections. Edits rebuild this record. Switching routes returns to the proposal stage. The panel solver only reads the panel portion of Product IR.
2. `candidate_geometry.py` uses local topology checks and checks local envelopes. `geometry_review.py` submits the selected solids to the profile service, verifies mesh volumes and placement, then links returned projections and measured bounds to the original revision. Panel references contribute blank envelopes only.
3. `geometry_review.py` uses that assembly for STEP read-back, checked GLB triangles, projected views, part volumes, interference, joint distances and overall dimensions. The workspace and host read the same measured goals. A nonzero gap needs review. Touching does not demonstrate joint strength. Keep the separate panel report out of solid acceptance.
4. A review snapshot is private to the project. A distinct one-use workspace decision permits a design review copy under engineering documents. Verify the revision, review, history and individual file hashes. A new revision needs a fresh review and authorization. Normal approval and production release remain unavailable for this model.

The record includes feature inventory, source digest when available, ordered machining, optional display colours, mating constraints and independent motions. The CAD worker builds circular shell sectors and applies local cuts or tenons before placement. It checks volume change, solid count and the supporting base of a tenon. The local plan and XZ section use that same machined body. `details.svg` is bound to the same manifest as the assembly. Stock extents and finished local sizes are distinct.

For traced sliding storage, `construction.sliding_storage` expands the proposed boxes, guides, mounts and moving faces into this same record. Only count clear openings with connected moving parts and measured guide contact at full travel. Use measured cavity width, depth, height and travel for the usage summary. The optional clear_depth_mm and travel_mm goals check minima across verified Y-axis sliding cavities. An explicit cover on a traced bank must span the top seam and the depth to the back. The extent screen still requires a host comparison with the original in multiple views.

The desktop MCP adapter keeps large reference results as connection-local snapshots. The host can inspect individual parts or read exact pages without file access. In `assembly_fit.py` an assembly contact becomes two local stock datums after linked geometry changes. The original tolerances and local frames stay in the construction record. Candidate preflight uses the same local profile worker and STEP and GLB checks as promoted review. It writes no review snapshot. A candidate repair compares two trials against the same panel study and source protections. An envelope overlap alone cannot prove a clash between fixed shapes.

For edits to promoted geometry, `session.py` checks a proposed CAD snapshot under the revision lock. `design_integrity.py` compares measured goals, individual openings, groups, cover spans, contact evidence and failed checks against the previous revision. An absent baseline must be calculated first. Failed edits leave HEAD unchanged. Successful edits expose only the snapshot for their new revision. An explicit restore creates a new revision pending review. Review continuous clearance, load capacity and stability separately.

The acceptance record separates observed divisions, required uses and proposed mechanisms. The review derives each front's use from actual support, motion membership and usable openings. A functional change may retire the corresponding mechanisms while keeping the observed faces and previously met goals. Locked feature signatures cover both geometry and placement. A translation binds the parent revision and reference axes before the new CAD job. The local reviewer compares the two measured sets of bounds in that frame and checks the moving shape and unchanged parts.

The desktop project MCP exposes source dimensions by workspace digest before intake. Its environment query "input TOPIC" resolves focused fragments from the same tool schemas. It returns native PNG content for "reference original", "reference visual" and "geometry visual". An incompatible source frame blocks visual promotion while model views remain available. Full-frame coordinate migration preserves design millimetres and requires a fresh host check. Coincident observations require distinct host landmark notes. These assertions cannot certify what a host actually saw.

The read-only "reference sources" query lists verified digests and dimensions in Workspace/References. A host selects its own image. Unbound studies remain provisional. The "resume" query accepts a project ID alone with that reply, reconstructs the latest selection and revision, and loads verified engineering facts from the matching review. No session logs or external image recognition are used.

A clean original read supplies a revision-bound observation ID. Promotion of a marked candidate revalidates the source and requires a matching comparison receipt. Image-space checks include seam direction, one-sided coverage of sampled marks by the projected feature parts, and contour samples. Coverage does not establish resemblance. The 2% screening threshold requests a comparison, independent of the proposed acceptance tolerance. Inverted non-level seams and missing critical members block promotion. Residual differences require explicit classification and remain open even after the host records its comparison. The review, overview and geometry page distinguish comparison recorded from differences pending.

Candidate remounts and measured duplicate withdrawals use before/after solid checks and report silhouette differences. They preserve user locks and usable functions. Any accepted change needs a fresh comparison before promotion. Only the host observes the reference. The optional original must be a single JPEG or PNG under Workspace/References named by its full SHA-256 with .jpg, .jpeg or .png suffix. The compositor checks the digest, dimensions and aspect ratio. Otherwise the host compares marks to its own attachment. The local Python compositor uses Pillow for PNG rendering. No remote image service or detector is involved.

Visual review compares two host observations and renders the verified assembly mesh before promotion. A local receipt binds the revision, target, geometry, second observation and image hashes. Promotion records the host comparisons. Repeated observations can share errors. Three orthographic projections include untagged members and highlight additive repairs. The two percent screens use image height for remeasurement and whole-view occupied area or maximum span for repair changes. These are review heuristics. They cannot certify likeness, load capacity or production readiness.

The project MCP command "geometry inspect" reads the selected revision without changing it. A part ID narrows the result to its authored shape, reference annotations, local axes, world bounds and interfaces. The generated storage bank and this read share the same travel limits. Explicit exterior bindings separate contour ownership from mechanism generation. PROFILE protects the local footprint while permitting axial fit. Additive repairs preserve locked members and require measured contacts. Edits compare shortfalls, reference limits, coverage and motion checks with the last promoted baseline even across intermediate candidates.

`reference_review.py` checks photographed front boundaries and per-band handle points against checked GLB and STEP measurements. Outer envelopes use the same front frame and nine sampled rows on the verified GLB. A missing limit leaves host review pending. The viewer draws the overlay locally. The attachment stays outside the project. `aligned` describes the authored seam layout only. Without a digest, local comparison is explicitly unverified.

`design_lineage.py` recognizes another draft by matching the source ID or digest and a shared target ID, label or subject. A matching draft requires a pinned parent and reason. Dropped proposals are evaluated against the new model. User goals, required band uses and geometry locks carry forward. Use distinct labels for different subjects in one scene. A changed source identity and renamed subject cannot be reliably linked without an explicit reference.

A mating check compares two transformed datums and their distances from actual surfaces. Optional local frames also check face normals and tangent alignment. Motion uses groups of solids against stationary parts. Local swept boxes eliminate disjoint linear paths. Other pairs receive discrete solid intersections, with a midpoint in each overlapping translation interval and extra axial poses where distinct obstacle sections intersect the swept envelope. A failed constraint or collision blocks the review copy. Unchecked intervals, simultaneous motions, tolerances and physical performance require additional evidence.

## Shared boundaries

Plugin code lives under `skills/image2project/scripts/`. The desktop transaction owner in `session.py` coordinates the project lock and publication. The local store keeps the following files under `Workspace/Projects/<project_id>/` or the configured project root.

| Record | Purpose |
| --- | --- |
| `HEAD` and `<revision_sha256>/project.json` | Current revision pointer and immutable design |
| `<revision_sha256>/index.html` | Review page bound to the design |
| `review-<file_sha256>.json` | Private engineering report, with the internal report digest also recorded in the design |
| `host-review-<revision_sha256>.json` | Optional local chain of stage assessments for one revision |
| `concepts-<study_sha256>.json` | Candidate graphs, geometry definitions, beam cases and convergence bound to a revision and calculation digest |
| `concepts-<page_sha256>.html` | Offline comparison view generated from the concept study |
| Delivery pointer and package manifest | Verified outputs for the reviewed design, including the project page and model view |

An unavailable report is an evidence problem. Restore a coherent backup before relying on it. Avoid editing a pointer, inferring approval or regenerating a historical receipt. Read the [workspace guide](WORKSPACE.md) for the browser and file entry points.

### Desktop modules

The desktop resolves [scoped edits](COLLABORATIVE-REVIEW.md#scoped-edits) in `edit_scope.py`, constraints in `brief_constraints.py` and language in `brief.py`. The desktop owns `design_facts.py` for validation and provenance, `project_structure.py` for geometry and contacts, and `panel_axes.py` for verifying the actual result. The plugin rejects invalid proposals before advancing the project.

The plugin owns transitions in `desktop_flow.py` and publication in `desktop_delivery.py`. The desktop module `delivery/audit.py` verifies the CAD request, revision, recipe, fittings and assembly report. The worker's index.html becomes model.html because the project has its own index page. `journal.py` shares checked history and manifest reads with `library.py`. It owns project locks, reservations, immutable snapshots, leases and inspection records. The desktop `delivery/` package derives schedules, visuals, drawings, instructions, inspections and audit results.

[Fitting geometry](WORKSPACE.md#review-a-project) uses project_fittings.py for supplier references and input contracts, project_features.py for joint decisions, feature coordinates, motion and process dependencies, and fitting_schedules.py for export. `panel_cad.py` expands the plan. The local component worker performs solid subtraction and interference checks.

[Surface and motion review](WORKSPACE.md#review-a-project) resolves face assignments in project_appearance.py. The application builds a separate GLB in appearance_glb.py and binds the offline payload and schedules in project_visual.py. The domain renders the project studio with studio_page.py. The desktop renders its separate workspace in workspace.py. Browser controls and presentation styles live under scripts/studio.js and studio.css.

[Engineering drawings](WORKSPACE.md#delivery-audit) use project_drawings.py for setup frames, project_sheets.py for the paper display list and project_documents.py for publication links. The client delivery/project_plot.py adapter invokes the fixed delivery/drawing_writer.py with ReportLab and ezdxf in the configured document interpreter.

[Material planning](WORKSPACE.md#delivery-audit) uses project_stock.py to form demands, run local nesting optimization and replay layouts. project_cost.py prices the schedule. remnants.py resolves measured offcuts and the project store reserves them. project_stock_page.py renders the sheet plans and project_materials.py binds them to the drawing package.

[Assembly guidance](WORKSPACE.md#delivery-audit) uses the client project_installation.py for bounded search and the local sweep matrix. Domain project_instructions.py renders the guide and numbered view. Desktop delivery/project_instructions.py checks the revision before publication. The existing studio replays the computed paths.

[Dimensional inspection](WORKSPACE.md#inspection-history) uses domain project_quality.py for characteristics and interval decisions, project_inspection.py for the specimen lifecycle and project_quality_page.py for inspection documents. Desktop delivery/project_quality.py verifies the plan and replays the case history. The existing project store seals inspection events under the project lock, independently of CAD publication.

[Project audit](WORKSPACE.md#delivery-audit) uses domain project_audit.py for traceability, change impact and grouped decisions, project_audit_page.py for offline review and desktop delivery/audit.py for replay and artifact checks. Storage verifies archive contents and stores derived reports independently.

[Agent plugin](../README.md#start-a-design-project) uses the shared composition root, portable scripts and native bridges under platforms/pi and platforms/dsh. The project-check command probes the local runtime. The plugin uses `desktop_guide.py` for a compact handoff and `guide_page.py` for the local overview.

## Development baseline

Commit MVP work to `main` in Image2Product, Image2Product-Cloud and [Image2Product-Releases](https://github.com/ForeverThinking-Owl/Image2Product-Releases). Local Codex handles implementation and testing. Cloud review covers research, evidence, documentation and website content. The desktop builds and starts independently of the website. A matching product version cannot establish binary identity.

| Checkout | Source of truth | Read-only check from the checkout root |
| --- | --- | --- |
| Image2Product | VERSION, RELEASE.json, host manifests and skills/image2project/scripts/desktop.lock.json | `npm run version:check` and `node scripts/sync-dsh-skill.mjs --check` |
| Image2Product-Cloud (website) | package.json and the field release inventory | `python3 -IB ops/release.py check` |

Desktop identity comes from `desktop.lock.json`, the locally computed implementation digest and the method versions. The current evidence format is `i2p-local-evidence/1`. Earlier evidence is read only in its original revision. Desktop compatibility is checked locally.

Use the build manifest and installer digest to identify a desktop build. A source checkout, a verified candidate and a host's active installation can differ. Changing the checkout never authorizes changing a running host, project or service.

## Rename review for local Codex

- Review the names shown in the host manifests, shared Skill, workspace and exported files. The native DSH instructions are generated from the shared Skill, workflow and the heading in `scripts/sync-dsh-skill.mjs`. Keep those sources and the generated copy in sync.
- Preserve the ability to reopen a project created before the rename. Check the existing host registration, workspace location, project ID and latest revision before and after an upgrade. Verify that a new chat can resume the same design without duplicating the connection or starting a new store.

## Desktop build

Keep one current `dist/`. The build validates a staged package and checks the previous inventory before replacement. Identical builds keep the existing files. The swap uses `build/previous` only for rollback and removes it after success. If an inventory differs, inspect local edits before rebuilding. Run `npm run build:installer` after a changed build to refresh the single verified desktop ZIP. Installed host runtimes and project data live outside the checkout.

Use Node 20+ and Python 3.10+. Install the pinned Three.js development package in the client checkout. The build uses only this checkout and its pinned dependencies.

~~~sh
npm install --ignore-scripts --no-audit --no-fund
npm run version:check
npm run build
npm run verify
~~~

`scripts/viewer.mjs` combines the reviewed Three.js modules with `scripts/studio.js` and `scripts/studio.css`. The output SHA-256 must match `desktop.lock.json`. `scripts/client-files.mjs` enforces the complete package inventory and rejects service code. The catalog is local reference data. Verify local numerical and CAD readiness separately after installation.

## Release verification

Run the desktop build above from a clean checkout. Use Git, Node 20+ and Python 3.10+. Change the product version only for a release using `npm run version:set -- "$NEXT_VERSION"` before building. Run `npm run build:installer` for the installer ZIP. The build verifies the dependency, tool schemas and module hashes. Compare the manifest and installer digests across clean builds.

### Stage a private release

Use a clean checkout. For a verified export without Git metadata, supply I2P_CLIENT_REVISION with the full source commit. Choose a new absolute output directory outside the checkout.

~~~sh
npm run release -- --out "$OUTPUT"
npm run release:verify -- "$RECEIPT_SHA256" --out "$OUTPUT"
~~~

The output contains client/ and RELEASE.json. Retain the printed receipt SHA-256 independently. Verification checks that digest, the manifest, the calculation protocol, the installer and every package file without running transferred code. Check first launch, host registration, offline calculations, project isolation, measurements, review, export and tamper rejection before distributing. Release staging never publishes or deploys.

### Rollout and recovery

Run isolated protocol checks in a temporary workspace. Exercise the [installed host](INSTALL.md#live-session-acceptance) separately. Confirm project isolation, stale revision rejection, unchanged evidence after read-only reviews and local operation with sharing disabled.

Before switching an installed host, retain its previous package, connector settings, complete Workspace and Config together. Verify a copy outside the live project store. Stop rollout on hash mismatch, changed historical checks, missing failure evidence, unrequested writes or unauthorized external traffic. Keep the failed copy for diagnosis. Reconnect the last verified compatible package using the host's normal approval process. Test older readers on a copy first. Preserve new advisory records even when an older viewer cannot display them. Never rewind a live project by rewriting its HEAD or re-signing historical artifacts.
