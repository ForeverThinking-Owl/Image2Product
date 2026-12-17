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

The optional field note action has no project authority. See [runtime dispatch](#local-execution) and [agent workflow](../README.md#start-a-design-project).

## Local execution

1. A native adapter, MCP stdio or CLI sends the request to the shared desktop scripts in `skills/image2project/scripts/`. `runtime.mjs` describes the host tools. `mcp.mjs` handles discovery, calls and cancellation over stdio. The loopback Web viewer has a separate process and purpose.
2. `project.mjs` invokes the Python project entry point. `project.py` checks the pinned kernel files. `session.py` loads the selected project, verifies the revision under the local lock and coordinates the operation. `library.py` reads the journal and the engineering report bound to it.
3. `project.mjs` validates the top-level types in the client-owned `engineering.json` contract. `desktop_command.py` checks request shape, selection identity and Web edit bindings. Under the project lock, `desktop_flow.py` stages the proposal. `brief.py` and `edit_scope.py` resolve language and protected fields. `panel_contract.py` and `i2p_domain/design_facts.py` bind units, provenance and revision. `i2p_domain/panel_axes.py` checks the effect of the edit. `panel_policy.py` handles provisional materials and joint choices. `i2p_domain/project_engineering.py` assembles the model with `project_structure.py` and `process_plan.py`. The report and the session commit use the same model.
4. For a [stage review](COLLABORATIVE-REVIEW.md), `collaborative_review.py` composes the stage view and checks the separate host assessment history. The desktop's `i2p_domain.engineering_review.quantitative_review` derives reproducible findings from the bound report and product model. Reading an existing design cannot silently attach a new rule pack or turn an observation into a verified measurement.
5. `desktop_guide.py` and `guide_page.py` prepare the agent handoff and local overview. `workspace.py` inlines the stylesheet, labels, review controls and contribution code into `workspace.html`. The language switch uses `workspace-i18n.js`. The resulting index needs no external assets for those controls. Offline files retain their original bytes.
6. On explicit export, `desktop_delivery.py` acquires the job for the reviewed revision. `project.py` prepares a CAD candidate outside the lock. Publication rechecks the job and revision, validates the receipt, composes documents and schedules, and verifies inventory before publishing a manifest. Specimen records keep a separate history.

### Local Core calculations

Start the [separate Core service](https://github.com/ForeverThinking-Owl/Image2Project-Core#run-the-calculation-api) in its own checkout. The first command below runs from Core. Run the remaining commands in another PowerShell session at the Image2Project root after the desktop build.

~~~powershell
python -IB engine/domain/calculate.py --serve --port 8790
~~~

~~~powershell
$env:I2P_CORE_URL = "http://127.0.0.1:8790"
$env:I2P_CORE_MODE = "compare"
node dist/image2project-plugin/skills/image2project/scripts/image2project.mjs project-check
~~~

The CLI, native adapter and MCP server use the process environment. Configure the same values in the connector environment when the host does not inherit this shell. The URL must be an operator-controlled HTTP listener at 127.0.0.1 or localhost with an explicit port. Use only a trusted local Core. This is a calculation endpoint, separate from the Web viewer. Project inputs cannot set the URL or mode.

| Mode | Behavior |
| --- | --- |
| `embedded` | Default without a URL. The client builds the model with the pinned numerical implementation. |
| `compare` | Default with a URL. Use HTTP values in the model and independently compare each selected job to the pinned standard implementation. |
| `http` | Use HTTP directly for the selected calculations without numerical replay. Remaining compatibility methods still run locally. |

`project-check` verifies the advertised versions and routes of all twelve panel methods and executes one beam case. Restart the independent Core listener after upgrading it. A previous listener may lack nesting, sweep or equilibrium support. Inspect `calculation.mode`. A new revision gets one capability snapshot and one shared deadline. The desktop sends only method, version and mathematical inputs. Nominal contacts use temporary box IDs. Motion uses ordered boxes. Nesting uses ordered aliases with declared costs and currency. Floor cases use ordinal labels. Project names, part labels, images, stock descriptions and supplier records stay local. Matching jobs share a result within that proposal. The caller verifies algorithm, engine, backend, units, digests, ordering and success. Compare mode checks full results with relative tolerance 1e-11 and absolute tolerance 1e-12, exact labels and ordering, and no change in the deflection limit verdict. Both HTTP modes verify that the returned openings and blanks fit their declared spans and edge builds.

1. Compute the base opening before placing dividers. Local size overrides keep the original origins. Use the resulting individual openings for an unequal layout.
2. Submit up to 16 finished panel envelopes to `geometry.face_contacts` in stable order. Map results back to the original members for placement and connection proposals. Both consumers use the same faces.
3. Batch substrate dimensions before planning cuts and drawings. Only supplied density permits a supplemental panel mass estimate.
4. Choose hardware and insets on the desktop. Use `geometry.centered_row` for position offsets and `engineering.interface_envelope` for declared fit and force cases. Reject malformed positions and inconsistent verdicts before selecting a fitting.
5. Send the chosen translation or pivot to `geometry.box_motion`. Translation covers the whole axial sweep. Rotation checks nine poses only. A clear sample set cannot establish continuous clearance.
6. Batch eligible beam cases and material alternatives before deriving margins, checks and recommendations. Preserve missing inputs and conditional load assumptions. Unsupported solid features stay outside this panel review.

7. Run `manufacturing.nesting_optimize` (1.0.1) and `manufacturing.nesting_verify` (1.0.0) in batches. Restore transposed cut trees, rank alternatives on the desktop and replay the selected plan. Inventory, currency rules and remnant reservations stay with the client.
8. Batch tool, panel and fixture sweeps through `geometry.sweep_matrix`. The client selects receiving faces and searches the assembly order. Results describe positive-volume intersections on fixed-orientation paths. A blocked search has no authority over other assembly techniques.
9. For a current, sourced mass case use `engineering.floor_equilibrium`. A missing coefficient leaves sliding incomplete. A stale mass distribution requires updated evidence. The client restores case names and applies the review policy.

`core_calculations.phase` is `MODEL_BUILD` for new receipts. Earlier receipts remain readable as `PRE_COMMIT` in guided summaries. Full records retain the raw result and its hash, input hash, units, provenance, backend, method version, engine digest and target bindings beside model and report hashes. Panel values use floating-point dimensions to preserve historical drawing hashes across JSON integer spellings. An archived receipt gives no indication of current service availability. Missing jobs produce no evidence.

The client partitions batches by both encoded bytes and item count. A dropped or timed-out numerical batch can be retried once within the original deadline. Sweep and nesting batches are capped at eight items with a 16 KiB target. Individual larger jobs still obey the server byte limit. CAD jobs have a separate deadline and are never automatically retried.

`CHECK_CORE` leaves the current revision unchanged. Resolve the service failure or mismatch and resume before retrying. No silent fallback to embedded execution or Cloud occurs. Read-only history, trial searches and audit replay do not require a live listener. A failed engineering criterion may be recorded on a draft and cannot authorize production.

### Optional panel solid service

Enable this only on a trusted loopback listener. In the Core checkout, start `python -IB engine/domain/calculate.py --serve --port 8790 --cad-python "$env:I2P_CAD_PYTHON"` with the absolute path of a CadQuery interpreter in that variable. Set `I2P_CORE_URL` as above and `I2P_CAD_MODE` on the client. Both settings are forwarded to the project MCP process. Check `project-check` for service and drawing availability.

* `embedded` is the default for solid generation and is independent of `I2P_CORE_MODE`.
* `compare` runs the local and service workers. The desktop compares measured reports and verifies both sets of artifacts. STEP metadata may differ between runs.
* `http` uses the service for panel solids, STEP, GLB and the exploded SVG. A missing or incompatible worker blocks this operation. The client still needs local drawing tools for PDF and DXF, and a local worker for custom Product IR geometry.

`panel_cad.py` prepares a geometry-only request with solid and instance IDs, colors, separation offsets, expected contacts and machining primitives. Source images, supplier records, prices, output paths and project documents stay local. `cad_checks.py` checks STEP framing, mesh placement, volume and SVG content. The existing approval, export lease and revision checks still apply.

### Candidate studies

Use the existing project actions and [host instructions](../skills/image2project/SKILL.md#reference-inventory-and-draft-authority). `desktop_command.py` validates one action at a time. `candidates.py` binds each candidate to its generator and revision. A search winner is a recommendation. Only an eligible, replayed panel study can supply `concept_draft`. With a host construction active, horizontal support searches are comparative only.

- `concepts.py` searches and ranks support alternatives. `construction.py` stores the host's route choices, proposed stock, interfaces and process sequence. The journal stores each construction specification once. Rebuild projections from that revision's specification and Product IR and check the digest before use.
- `design_target.py` resolves features, parts, connections and operations. `proposal.part_ids` identifies declared design intent. Only actual engineering links can support review. A study stays draft-only while engineering binding is pending.
- `candidate_geometry.py` resolves positioned profiles, panel references and anchored axes. The same module validates realized panel drafts and supplies bounds for both views. Fixed dependencies and new envelope overlaps block edits. An overlap is a conservative warning. An axis has no solid collision test. Review layers follow undirected interfaces and can include unchanged parts.
- Restoring a study requires the same target and panel model. Restoring a pre-study revision withdraws it. Both create a new revision without prior approval.

### Solid review of a selected construction

1. `construction_edit.promote` names the selected route. `product_geometry.py` converts it into `product_ir.geometry` (`i2p-geometry/1`). Each part has a local profile, size, world origin and right-handed axes. The record binds source IDs, design goals, route rationale, parts, ordered operations and connections. Edits rebuild this record. Switching routes returns to the proposal stage. The panel solver only reads the panel portion of Product IR.
2. `candidate_geometry.py` uses Core topology and envelope tests for early screening. `geometry_worker.py` builds each solid once with the pinned Core `structure_engine.build` and places it in its local frame. The plugin validates simple polygons before invoking the CAD builder. Core also checks normalized Bézier paths and cylinders. Panel references contribute blank envelopes only. No machining is inferred.
3. `geometry_review.py` uses that assembly for STEP read-back, checked GLB triangles, projected views, part volumes, interference, joint distances and overall dimensions. The workspace and host read the same measured goals. A nonzero gap needs review. Touching does not demonstrate joint strength. Keep the separate panel report out of solid acceptance.
4. A review snapshot is private to the project. A distinct one-use workspace decision permits a design review copy under engineering documents. Verify the revision, review, history and individual file hashes. A new revision needs a fresh review and authorization. Normal approval and production release remain unavailable for this model.

Detailed routes use `i2p-geometry/2`. The record includes feature inventory, source digest when available, ordered machining, optional display colours, mating constraints and independent motions. The CAD worker builds circular shell sectors and applies local cuts or tenons before placement. It checks volume change, solid count and the supporting base of a tenon. The local plan and XZ section use that same machined body. `details.svg` is bound to the same manifest as the assembly. Stock extents and finished local sizes are distinct.

A mating check compares two transformed datums and their distances from actual surfaces. Motion uses groups of solids against stationary parts. Core swept boxes eliminate disjoint linear paths. Other pairs receive discrete solid intersections, with an extra midpoint in each overlapping translation interval. A failed constraint or collision blocks the review copy. Unchecked intervals, simultaneous motions, tolerances and physical performance require additional evidence.

## Shared boundaries

Plugin code lives under `skills/image2project/scripts/`. The desktop transaction owner in `session.py` coordinates the project lock and publication. The local store keeps the following files under `Workspace/Projects/<project_id>/` or the configured project root.

| Record | Purpose |
| --- | --- |
| `HEAD` and `<revision_sha256>/project.json` | Current revision pointer and immutable design |
| `<revision_sha256>/index.html` | Review page bound to the design |
| `review-<file_sha256>.json` | Private engineering report, with the internal report digest also recorded in the design |
| `host-review-<revision_sha256>.json` | Optional local chain of stage assessments for one revision |
| `concepts-<study_sha256>.json` | Candidate graphs, geometry definitions, beam cases and convergence bound to a revision and Core |
| `concepts-<page_sha256>.html` | Offline comparison view generated from the concept study |
| Delivery pointer and package manifest | Verified outputs for the reviewed design, including the project page and model view |

An unavailable report is an evidence problem. Restore a coherent backup before relying on it. Avoid editing a pointer, inferring approval or regenerating a historical receipt. Read the [workspace guide](WORKSPACE.md) for the browser and file entry points.

### Desktop and compatibility modules

The desktop resolves [scoped edits](COLLABORATIVE-REVIEW.md#scoped-edits) in `edit_scope.py`, constraints in `brief_constraints.py` and language in `brief.py`. The desktop owns `design_facts.py` for validation and provenance, `project_structure.py` for geometry and contacts, and `panel_axes.py` for verifying the actual result. The plugin rejects invalid proposals before advancing the project.

The plugin owns transitions in `desktop_flow.py` and publication in `desktop_delivery.py`. The desktop module `delivery/audit.py` verifies the CAD request, revision, recipe, fittings and assembly report. The worker's index.html becomes model.html because the project has its own index page. `journal.py` shares checked history and manifest reads with `library.py`. It owns project locks, reservations, immutable snapshots, leases and inspection records. The desktop `delivery/` package derives schedules, visuals, drawings, instructions, inspections and audit results. The [pinned subset](#desktop-build) retains domain helpers and CAD workers. The build rejects any `i2p_storage` or `i2p_application` entry.

[Fitting geometry](WORKSPACE.md#review-a-project) uses project_fittings.py for supplier references and input contracts, project_features.py for joint decisions, feature coordinates, motion and process dependencies, and fitting_schedules.py for export. The component adapter expands reviewed plans with fitting_geometry.py. The isolated fitting_engine.py performs solid subtraction and interference checks before the existing STEP and GLB verification.

[Surface and motion review](WORKSPACE.md#review-a-project) resolves face assignments in project_appearance.py. The application builds a separate GLB in appearance_glb.py and binds the offline payload and schedules in project_visual.py. The domain renders the project studio with studio_page.py. The desktop renders its separate workspace in workspace.py. Browser controls and presentation styles live under src/industrial/product/studio.js and studio.css.

[Engineering drawings](WORKSPACE.md#delivery-audit) use project_drawings.py for setup frames, project_sheets.py for the paper display list and project_documents.py for publication links. The client delivery/project_plot.py adapter invokes the fixed project_plot_engine.py worker in the configured CAD environment.

[Material planning](WORKSPACE.md#delivery-audit) uses project_stock.py to form demands, search the existing nesting kernel and replay layouts. project_cost.py prices the schedule. remnants.py resolves measured offcuts and the project store reserves them. project_stock_page.py renders the sheet plans and project_materials.py binds them to the drawing package.

[Assembly guidance](WORKSPACE.md#delivery-audit) uses the client project_installation.py for bounded search and the Core sweep matrix. Domain project_instructions.py renders the guide and numbered view. Desktop delivery/project_instructions.py checks the revision before publication. The existing studio replays the computed paths.

[Dimensional inspection](WORKSPACE.md#inspection-history) uses domain project_quality.py for characteristics and interval decisions, project_inspection.py for the specimen lifecycle and project_quality_page.py for inspection documents. Desktop delivery/project_quality.py verifies the plan and replays the case history. The existing project store seals inspection events under the project lock, independently of CAD publication.

[Project audit](WORKSPACE.md#delivery-audit) uses domain project_audit.py for traceability, change impact and grouped decisions, project_audit_page.py for offline review and desktop delivery/audit.py for replay and artifact checks. Storage verifies archive contents and stores derived reports independently.

[Agent plugin](../README.md#start-a-design-project) uses the shared composition root, portable scripts and native bridges under platforms/pi and platforms/dsh. The connector project_environment.py checks the local runtime. The plugin uses `desktop_guide.py` for a compact handoff and `guide_page.py` for the local overview.

## Development baseline

Before the first MVP release, all three repositories use `main` only. Git branches identify the development line. Each consumer pins an exact Core revision independently. A matching product version cannot establish binary identity.

| Checkout | Source of truth | Read-only check from the checkout root |
| --- | --- | --- |
| Image2Project | VERSION, RELEASE.json, host manifests and skills/image2project/scripts/desktop.lock.json | `npm run version:check` and `node scripts/sync-dsh-skill.mjs --check` |
| Image2Project-Core | VERSION, package.json, src/manifest.js and the runtime inventory | `npm run version:check` and `node scripts/project.mjs --describe` |
| Image2Project-Cloud | package.json, core.lock.json and the service descriptor | `npm run version:check` with the pinned package installed |

For the pre-MVP alignment, desktop uses Core `5df9812` and Cloud uses `6f0d590` with its original journal layout. Read the locks for full identities. Recheck the installed dependency at build time. Test a Cloud pin change with a separate storage root and the complete remote contract before switching it. The current consumer pins include bundled guides in the Core digest. Newer Core inventories exclude the two source-only guides. Verify each consumer against its exact pin, even when only those files change.

Use the build manifest and installer digest to identify a desktop build. A source checkout, a verified candidate and a host's active installation can differ. Changing the checkout never authorizes changing a running host, project or service.

## Desktop build

Use Node 20+ and Python 3.10+. Local CAD dependencies are separate. For a checkout without `node_modules`, point `I2P_COMPAT_SCRIPTS` at the absolute scripts directory of a compatible desktop distribution. A directory containing only the files listed under `files` (relative to `kernel/`) and `resources` (relative to the scripts root) in `desktop.lock.json` also works.

~~~powershell
$env:I2P_COMPAT_SCRIPTS = (Resolve-Path "../previous/skills/image2project/scripts").Path
node scripts/version.mjs
node scripts/build.mjs
node scripts/build.mjs --verify
~~~

Use the actual previous package location. `scripts/compatibility.mjs` reads allowlisted bytes and checks all SHA-256 digests before packaging. It never executes scripts from that input. A missing or modified file stops the build. The public project schemas ship with Image2Project and are checked against the client entry points.

For a first build without those resources, leave `I2P_COMPAT_SCRIPTS` unset and supply the exact development dependency declared in `package.json`. The bootstrap verifies the original Core package and produces the same resource set. Keep the lock unchanged when updating client code.

~~~sh
npm install --ignore-scripts --no-audit --no-fund --no-package-lock
npm run version:check
npm run build
npm run verify
node skills/image2project/scripts/image2project.mjs project-check
~~~

The optional package bootstrap and compatibility input are build-time choices. The desktop still ships compatibility files. Neither build mode starts the HTTP listener or switches the running host.

## Release verification

Run the desktop build above from a clean checkout. Use Git, Node 20+ and Python 3.10+. Change the product version only for a release using `npm run version:set -- "$NEXT_VERSION"` before building. Run `npm run build:installer` for the installer ZIP. The build verifies the dependency, tool schemas and module hashes. Compare the manifest and installer digests across clean builds.

### Stage a private release

Use a clean checkout. For a verified export without Git metadata, supply I2P_CLIENT_REVISION with the full source commit. Choose a new absolute output directory outside the checkout.

~~~sh
npm run release -- --out "$OUTPUT"
npm run release:verify -- --out "$OUTPUT" --verify "$RECEIPT_SHA256"
~~~

The output contains client/ and RELEASE.json. Retain the printed receipt SHA-256 independently. Verification checks that digest, the manifest, the Core identity, the installer and every package file without running transferred code. Check first launch, host registration, offline calculations, project isolation, measurements, review, export and tamper rejection before distributing. Release staging never publishes or deploys.

### Rollout and recovery

Run isolated protocol checks in a temporary workspace. Exercise the [installed host](INSTALL.md#live-session-acceptance) separately. Confirm project isolation, stale revision rejection, unchanged evidence after read-only reviews and local operation with sharing disabled.

Before switching an installed host, retain its previous package, connector settings, complete Workspace and Config together. Verify a copy outside the live project store. Stop rollout on hash mismatch, changed historical checks, missing failure evidence, unrequested writes or unauthorized external traffic. Keep the failed copy for diagnosis. Reconnect the last verified compatible package using the host's normal approval process. Test older readers on a copy first. Preserve new advisory records even when an older viewer cannot display them. Never rewind a live project by rewriting its HEAD or re-signing historical artifacts.

## Historical runs and specialist tools

The following layout belongs to the broader operator registry. It is separate from the desktop project journal described above. For a bound industry review use the matching industry check and the original digest. For an image or mesh run use its original status and media tools. For an archived provider job recover the matching revision, receipt and event history under the original operator root. These tools require separate registration. The desktop does not migrate historical jobs or replay archived scripts.

The [versioned source map](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/PROJECT-STRUCTURE.md#source-map) describes older operator directories and [historical files](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/PROJECT-STRUCTURE.md#historical-runs-and-specialist-tools). Keep previews separate from delivery receipts. Preserve source identities, file hashes, job IDs, authorization and specimen evidence when investigating a run. Never replay archived scripts.
