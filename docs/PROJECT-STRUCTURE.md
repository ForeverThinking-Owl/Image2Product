# Repository and project layout

## Entry points and recovery

The CLI, software MCP and native adapters share skills/image2product/scripts/runtime.mjs. Read the [workflow](../skills/image2product/references/workflow.md) for supported requests. Start a workspace explicitly. The host supplies design choices and authorized static sources. Never execute a file from a project.

## Local calculations

The native dispatcher shares the 36-method catalog with engineering/methods.json and engineering/knowledge.json. Keep engineering inputs, units, implementation identity, expected errors and regression evidence together. The panel solver drives eight views from one layout. The solid worker handles the profile design and two CAD methods through OCCT. Results retain method-specific scopes. See [execution](LOCAL-RUNTIME.md).

## Desktop modules

- store.mjs validates the project identity and original manifest bytes. journal.mjs controls the exclusive writer, request identity, preview digest, staged snapshots, restoration, and calculation evidence.
- import.mjs reads static display geometry with byte and index bounds. cad.mjs produces STEP and display triangles for supported engineering jobs. observe.mjs uses revision-bound geometry and explicit requests.
- casework.mjs derives cut stock, joint axes and scoped static checks. source-binding.mjs matches closed stock meshes, including declared through bores, against extrusions. profile-assembly.mjs derives orthogonal end drilling, contact datums, bay clearance and static screening. profile-plan.mjs splits supported interior spans, trials pinned catalog entries and checks straight insertion paths and screw access. The journal binds structural changes to a preview digest and retains the original mesh ancestry. profile-book.mjs paginates joint, contour and drilling records. case-book.mjs provides the page map. handoff.mjs generates the book on demand. revision.mjs checks selective reversals, notes and evidence criteria. read-book.mjs checks decoded text and vectors and renders every page.
- web.mjs serves the [workspace](WORKSPACE.md) on loopback. review.mjs produces internal sheets. handoff.mjs binds the exact drawing to the evidence set, revision and implementation. read-book.mjs validates the document before and after review.
- User projects, oracle data, installer receipts, test runs and generated drawings stay outside the checkout. Preserve the original historical journal. Do not copy old approval into a new revision.

## Release scope

Use main for the 36-method furniture MVP, the offline Node runtime, direct workspace changes, revision checks and verified single PDF delivery. Keep additional pattern methods and industry experiments isolated on codex/develop. The website and public installation guide are versioned separately. Do not deploy from either branch without independent acceptance and authorization.

## Desktop build

Use Node 24+, Git, and npm ci --ignore-scripts on the target system before disconnecting from package sources. Use npm run version:check, npm run build and npm run verify. The offline inventory includes the viewer, OCCT, fonts, rendering libraries and target canvas binding. Every runtime resource must be included in scripts/client-files.mjs and pass the build inventory. Synchronize the DeepSeek Harness skill with npm run sync:dsh-skill.

## Release verification

Run npm run check:offline -- ORACLE NEW_DIRECTORY against the independent reference capture. For isolated rollback verification append the previous installer path and its independently recorded SHA-256. The report records the expected digest and whether the installer check passed, without private paths. Missing checks must keep release blocked. Use npm run release and npm run release:verify for private ZIP generation and byte checks only. Commands never publish. Keep distinct directories per manifest digest and target. Test installation and recovery on each advertised system. Record the exact OS, architecture, digest, model, host and outcomes. Keep physical print, human review and real host acceptance separate from simulated tests.

### Rollout and recovery

Run isolated protocol checks in a temporary workspace. Exercise the [installed host](INSTALL.md#live-session-acceptance) separately. Confirm project isolation, stale revision rejection, unchanged evidence after read-only reviews and local operation with sharing disabled.

Before switching an installed host, retain its previous package, connector settings, complete Workspace and Config together. Verify a copy outside the live project store. Stop rollout on hash mismatch, changed historical checks, missing failure evidence, unrequested writes or unauthorized external traffic. Keep the failed copy for diagnosis. Reconnect the last verified compatible package using the host's normal approval process. Test older readers on a copy first. Preserve new advisory records even when an older viewer cannot display them. Never rewind a live project by rewriting its HEAD or re-signing historical artifacts.
