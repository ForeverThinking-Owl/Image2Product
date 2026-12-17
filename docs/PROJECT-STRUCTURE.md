# Repository and project layout

## Historical project service

`scripts/project-service` is an operator-only source directory excluded from the desktop package. Deploy it separately for remaining engineering/1 clients. The desktop, current Core and numeric Cloud gateway never need it. New design work uses the standard client.

On Linux with Node 20+ and flock, run `node scripts/project-service/server.mjs` under a dedicated account. Configure only the following local settings.

| Variable | Purpose |
| --- | --- |
| `I2P_ARCHIVE` | Absolute canonical path to an independently verified, read-only historical release with its original `scripts/project.mjs`. Supported generations are `6f0d590` and the `ca73341` runtime retained in `88c4295`. No installation or checkout discovery occurs. |
| `I2P_PROJECT_ROOT` | Dedicated canonical private directory for sessions and expiry markers, separate from Cloud and the desktop. Use mode 0700. |
| `I2P_PROJECT_SOCKET` | Absolute Unix socket path, at most 100 bytes, in a mode 0700 directory outside either store. Keep it private. |
| `I2P_PYTHON` and `I2P_CAD_PYTHON` | Reviewed historical interpreters, configured independently of the current calculation service. |
| `I2P_TEMP_SECONDS` | Same retention interval as the Cloud queue, default 86400 seconds. |

The adapter checks the archive and one-shot CLI digests before execution. It never imports a consumer or current Core package. Use a service manager to restrict storage access, networking and resources, and terminate all child processes on shutdown. Verify the reported store identifier and runtime against a trusted deployment record. Follow [Cloud cutover](https://github.com/ForeverThinking-Owl/Image2Project-Cloud/blob/main/LOCAL.md). Refuse unknown storage generations and never silently retry an interrupted write.

The private `i2p-project-http/2` API describes the peer and accepts only session-scoped dispatch, expiration status, queue lease, inventory and digest retrieval operations. Job inventories come from verified revision and delivery manifests. Download tickets stay between the services. No project mount is needed in Cloud. Legacy service availability does not imply a new calculation, an accepted manufacturing proposal or production release.

## Entry points and recovery

For promoted designs saved under the old calculation protocol, resume the project and inspect `archive_refresh`. With authorization to recalculate, forward that exact object to `i2p_project_continue`. It binds `refresh rules` to the saved selection and expected revision. A successful migration creates a fresh draft even when the panel report has the same digest. It must preserve the source, acceptance target and geometry. Reopen the new revision before requesting `geometry review`. Recheck outstanding findings and obtain new review decisions before publication. A read alone never advances the journal.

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
2. `project.mjs` invokes the Python project entry point. `project.py` checks the offline viewer digest. `session.py` loads the selected project, verifies the revision under the local lock and coordinates the operation. `library.py` reads the journal and the engineering report bound to it.
3. `project.mjs` validates the top-level types in the client-owned `engineering.json` contract. `desktop_command.py` checks request shape, selection identity and Web edit bindings. Under the project lock, `desktop_flow.py` stages the proposal. `brief.py` and `edit_scope.py` resolve language and protected fields. `panel_contract.py` and `i2p_domain/design_facts.py` bind units, provenance and revision. `i2p_domain/panel_axes.py` checks the effect of the edit. `panel_policy.py` handles provisional materials and joint choices. `i2p_domain/project_engineering.py` assembles the model with `project_structure.py` and `process_plan.py`. The report and the session commit use the same model.
4. For a [stage review](COLLABORATIVE-REVIEW.md), `collaborative_review.py` composes the stage view and checks the separate host assessment history. The desktop's `i2p_domain.engineering_review.quantitative_review` derives reproducible findings from the bound report and product model. Reading an existing design cannot silently attach a new rule pack or turn an observation into a verified measurement.
5. `desktop_guide.py` and `guide_page.py` prepare the agent handoff and local overview. `workspace.py` inlines the stylesheet, labels, review controls and contribution code into `workspace.html`. The language switch uses `workspace-i18n.js`. The resulting index needs no external assets for those controls. Offline files retain their original bytes.
6. On explicit export, `desktop_delivery.py` acquires the job for the reviewed revision. `project.py` prepares a CAD candidate outside the lock. Publication rechecks the job and revision, validates the receipt, composes documents and schedules, and verifies inventory before publishing a manifest. Specimen records keep a separate history.

### Local Core calculations

Install the [Core service](https://github.com/ForeverThinking-Owl/Image2Project-Core#run-the-calculation-api) separately. For automatic startup run `python -IB engine/domain/calculate.py --register` once from the trusted Core root. Repeat after a Core update. Add `--cad-python` and an absolute interpreter path for solids. The [installer](INSTALL.md) can also register Core during host setup.

The client uses these sources in order:

1. An explicit `I2P_CORE_URL` selects an external loopback service and bypasses registration. An invalid or unreachable override fails closed.
2. A per-user registration in `~/.image2project/core-service.json` allows startup on the first calculation or environment check. The client validates the launcher and serializes startup under an OS file lock. A private endpoint cache holds the assigned loopback port and instance ID. Only an instance matching the registration and ready response may receive a job. No launcher is taken from a project, tool input or working directory.
3. Without either setting, the client probes the conventional external endpoint `http://127.0.0.1:8765`. For manual operation run one of these commands from the Core root. The second enables STEP, GLB and projection generation.

~~~powershell
python -IB engine/domain/calculate.py --serve --port 8765
python -IB engine/domain/calculate.py --serve --port 8765 --cad-python $env:I2P_CAD_PYTHON
~~~

Managed Core instances release their ports after 300 idle seconds by default. A pending request prevents idle exit. The client can replace a stopped instance on demand. It never stops a manually started listener. Use `--unregister` from the same Core installation to disable future managed starts. For a custom manual port set `I2P_CORE_URL` before generating the host configuration. Remove obsolete `I2P_CORE_MODE` and `I2P_CAD_MODE` overrides or set both to `http`.

The client checks `/health`, negotiates `i2p-calculation/1` capabilities and validates method versions. Services advertising `i2p-service/1` also provide `/api/v1/ready`. Managed startup requires this contract. The client binds requests with `X-I2P-Instance` and verifies the engine digest. P2 external listeners can omit the lifecycle contract. Unknown versions fail before calculation. Instance IDs prevent accidental cross-instance reuse and provide no authentication. Use trusted local installations only.

From the plugin root, run `node skills/image2project/scripts/image2project.mjs project-check`. This checks 16 algorithm versions and backend availability, evaluates a beam and queries the optional CAD service. A disabled solid endpoint leaves numerical operations available. No host model or Cloud account is required.

A staged panel model uses one capability snapshot. The client verifies input and output digests, algorithm and engine identity, units, backend, ordering and result constraints. Contacts and layer placement share temporary part codes. Source images, descriptive labels and project paths stay in the client. `geometry.contact_graph` supplies connectivity, `furniture.parametric_structure` evaluates proposed members, `manufacturing.layered_assembly` evaluates placement and `engineering.beam_sizing_ratios` supplies single-variable trial factors. The client chooses and rechecks alternatives.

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

On `CHECK_CORE` correct the service or configuration before resuming. Failed model calculations cannot advance HEAD. Stored project records and previously rendered pages remain readable offline. A stored summary marked `NOT_RECALCULATED` provides no fresh calculation evidence. Older constructions without saved connectivity may require Core to regenerate a derived view. Trial searches, explicit replay and new manufacturing evidence require Core. Engineering failures remain visible on drafts.

### Geometry and review identity

For each new revision `geometry_contract.py` stores `i2p-geometry-contract/1` beside Product IR. It binds project ID, revision number, millimetre units, the full Product IR digest, the active geometry digest, the panel model and report fingerprints and the calculation receipt digest. It preserves the existing numerical fingerprint encoding. The revision SHA-256 covers this record and the rendered page digest. External receipts and manifests reference that revision SHA-256.

- A panel export reuses the exact `manufacturing.layered_assembly` receipt from model construction. The desktop reconstructs the member inventory, bands, fittings and cuts from that receipt and the reviewed plan. It compares the CAD payload, solid evidence, appearance model, sheet projections, BOM and schedules before publication. The drawing index, appearance verification, audit and delivery manifest carry the same design binding.
- A promoted construction is recompiled from its selected route before commit. Its placed solids become the primary model. The panel report covers only the panel submodel. A panel approval cannot release a promoted assembly. The geometry review and authorized review copy use the same member list, motions, openings, views and material assignments. Stock dimensions and machined local extents can differ. Rotated curved profiles have conservative world limits. Measured STEP extents drive finished dimensions after placement checks.
- A changed or restored design has a new revision identity. Until solid review succeeds, recent projects and the workspace leave the primary dimensions unavailable. A panel layout remains a separate reference. Stored files are read against their own revision, with no automatic migration. Older revisions retain their original checks. Rebuild a geometry review before requesting a new copy if its evidence changed.

### Optional solid services

Only use a trusted loopback listener. `/api/v1/cad/solids` receives panel geometry. `/api/v1/cad/profiles` receives local frames, profiles, machining, interface datums and motion cases. A GET advertises the protocol, fixed worker digests and `i2p-solid-evidence/1`. New CAD jobs require this evidence version. Earlier Core services remain usable for compatible numeric methods. Update Core, renew registration and use a fresh listener before generating new solids. The client binds POST responses to the same identities, input and file hashes. A CAD job has its own deadline and no automatic retry. Only the Core service needs CadQuery. PDF and DXF use a separate client document writer.

`panel_cad.py` prepares a geometry-only request with solid and instance IDs, colors, separation offsets, expected contacts and machining primitives. Source images, supplier records, prices, output paths and project documents stay local. `cad_checks.py` checks STEP framing, mesh placement, volume and SVG content. The existing approval, export lease and revision checks still apply.

### Candidate studies

Use the existing project actions and [host instructions](../skills/image2project/SKILL.md#reference-inventory-and-draft-authority). `desktop_command.py` validates one action at a time. `candidates.py` binds each candidate to its generator and revision. A search winner is a recommendation. Only an eligible, replayed panel study can supply `concept_draft`. With a host construction active, horizontal support searches are comparative only.

- `concepts.py` searches and ranks support alternatives. `construction.py` stores the host's route choices, proposed stock, interfaces and process sequence. The journal stores each construction specification once. Rebuild projections from that revision's specification and Product IR and check the digest before use.
- `design_target.py` resolves features, parts, connections and operations. `proposal.part_ids` identifies declared design intent. Only actual engineering links can support review. A study stays draft-only while engineering binding is pending.
- `candidate_geometry.py` resolves positioned profiles, panel references and anchored axes. The same module validates realized panel drafts and supplies bounds for both views. Fixed dependencies and new envelope overlaps block edits. An overlap is a conservative warning. An axis has no solid collision test. Review layers follow undirected interfaces and can include unchanged parts.
- Restoring a study requires the same target and panel model. Restoring a pre-study revision withdraws it. Both create a new revision without prior approval.

### Solid review of a selected construction

1. `construction_edit.promote` names the selected route. `product_geometry.py` converts it into `product_ir.geometry` (`i2p-geometry/1`). Each part has a local profile, size, world origin and right-handed axes. The record binds source IDs, design goals, route rationale, parts, ordered operations and connections. Edits rebuild this record. Switching routes returns to the proposal stage. The panel solver only reads the panel portion of Product IR.
2. `candidate_geometry.py` calls Core for topology and checks local envelopes. `geometry_review.py` submits the selected solids to the profile service, verifies mesh volumes and placement, then links returned projections and measured bounds to the original revision. Panel references contribute blank envelopes only.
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

### Desktop modules

The desktop resolves [scoped edits](COLLABORATIVE-REVIEW.md#scoped-edits) in `edit_scope.py`, constraints in `brief_constraints.py` and language in `brief.py`. The desktop owns `design_facts.py` for validation and provenance, `project_structure.py` for geometry and contacts, and `panel_axes.py` for verifying the actual result. The plugin rejects invalid proposals before advancing the project.

The plugin owns transitions in `desktop_flow.py` and publication in `desktop_delivery.py`. The desktop module `delivery/audit.py` verifies the CAD request, revision, recipe, fittings and assembly report. The worker's index.html becomes model.html because the project has its own index page. `journal.py` shares checked history and manifest reads with `library.py`. It owns project locks, reservations, immutable snapshots, leases and inspection records. The desktop `delivery/` package derives schedules, visuals, drawings, instructions, inspections and audit results.

[Fitting geometry](WORKSPACE.md#review-a-project) uses project_fittings.py for supplier references and input contracts, project_features.py for joint decisions, feature coordinates, motion and process dependencies, and fitting_schedules.py for export. `panel_cad.py` expands the plan. The Core service performs solid subtraction and interference checks.

[Surface and motion review](WORKSPACE.md#review-a-project) resolves face assignments in project_appearance.py. The application builds a separate GLB in appearance_glb.py and binds the offline payload and schedules in project_visual.py. The domain renders the project studio with studio_page.py. The desktop renders its separate workspace in workspace.py. Browser controls and presentation styles live under scripts/studio.js and studio.css.

[Engineering drawings](WORKSPACE.md#delivery-audit) use project_drawings.py for setup frames, project_sheets.py for the paper display list and project_documents.py for publication links. The client delivery/project_plot.py adapter invokes the fixed delivery/drawing_writer.py with ReportLab and ezdxf in the configured document interpreter.

[Material planning](WORKSPACE.md#delivery-audit) uses project_stock.py to form demands, request Core nesting optimization and replay layouts. project_cost.py prices the schedule. remnants.py resolves measured offcuts and the project store reserves them. project_stock_page.py renders the sheet plans and project_materials.py binds them to the drawing package.

[Assembly guidance](WORKSPACE.md#delivery-audit) uses the client project_installation.py for bounded search and the Core sweep matrix. Domain project_instructions.py renders the guide and numbered view. Desktop delivery/project_instructions.py checks the revision before publication. The existing studio replays the computed paths.

[Dimensional inspection](WORKSPACE.md#inspection-history) uses domain project_quality.py for characteristics and interval decisions, project_inspection.py for the specimen lifecycle and project_quality_page.py for inspection documents. Desktop delivery/project_quality.py verifies the plan and replays the case history. The existing project store seals inspection events under the project lock, independently of CAD publication.

[Project audit](WORKSPACE.md#delivery-audit) uses domain project_audit.py for traceability, change impact and grouped decisions, project_audit_page.py for offline review and desktop delivery/audit.py for replay and artifact checks. Storage verifies archive contents and stores derived reports independently.

[Agent plugin](../README.md#start-a-design-project) uses the shared composition root, portable scripts and native bridges under platforms/pi and platforms/dsh. The project-check command probes the local runtime. The plugin uses `desktop_guide.py` for a compact handoff and `guide_page.py` for the local overview.

## Development baseline

Before the first MVP release, all three repositories use `main` only. Git branches identify the development line. Each consumer checks the versioned service contract independently. A matching product version cannot establish binary identity.

| Checkout | Source of truth | Read-only check from the checkout root |
| --- | --- | --- |
| Image2Project | VERSION, RELEASE.json, host manifests and skills/image2project/scripts/desktop.lock.json | `npm run version:check` and `node scripts/sync-dsh-skill.mjs --check` |
| Image2Project-Core | VERSION, package.json, engine/domain/pyproject.toml and the runtime inventory | `npm run version:check` and `python -IBS engine/domain/calculate.py --describe` |
| Image2Project-Cloud | package.json, project-api.mjs and calculation.py | `npm run version:check` offline or with the configured private peer |

Desktop compatibility follows the HTTP protocol and version of each method. The viewer hash and protocol are recorded in `desktop.lock.json`. Cloud verifies numeric engine identity independently. Its separate v1 deployment verifies the [private archive API](../scripts/project-service), runtime digest and store identity without mounting project files. Exercise each layout in isolation.

Use the build manifest and installer digest to identify a desktop build. A source checkout, a verified candidate and a host's active installation can differ. Changing the checkout never authorizes changing a running host, project or service.

## Desktop build

Use Node 20+ and Python 3.10+. Install the pinned Three.js development package in the client checkout. No Core checkout, npm package, prior plugin or development service is needed for the build.

~~~sh
npm install --ignore-scripts --no-audit --no-fund
npm run version:check
npm run build
npm run verify
~~~

`scripts/viewer.mjs` combines the reviewed Three.js modules with `scripts/studio.js` and `scripts/studio.css`. The output SHA-256 must match `desktop.lock.json`. `scripts/client-files.mjs` enforces the complete package inventory and rejects service code. The catalog is local reference data. Run the service check separately after installation.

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
