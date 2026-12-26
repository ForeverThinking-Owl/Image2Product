# Image2Product — Source Map (Low-Context Navigation Index)

- **Baseline**: `0.73.0-rc.1` (`d9b551e`, 127 git-tracked baseline files + Phase 1 AI-Native modules under `packages/ai-native/` on `ai-native/bootstrap-audit`)
- **Purpose**: Locate any entry point, module, schema, engineering method, build script, or test without scanning the whole repo or loading large/binary assets into context.

---

## 1. Context Hygiene: Do NOT Read Whole Files

| Path / Pattern | Size | Why to Skip Full Read | Safe Inspection Method |
|---|---:|---|---|
| `dist/Image2Product-G44.mjs` | 101.7 MB | Base64-embedded offline installer (gitignored) | Inspect `scripts/desktop.mjs` or `dist/BUILD.json` |
| `build/private/**` | ~32–44 MB each | Generated private ZIPs (gitignored) | Inspect `scripts/package-local.mjs` |
| `dist/*/scripts/viewer.json` | 2.8 MB | Base64 Three.js bundle (gitignored) | Inspect `scripts/viewer.mjs` & `desktop.lock.json` |
| `dist/*/scripts/offline/**` | ~68 MB total | `skia*.node`, `replicad_single.wasm`, `icudtl.dat`, `fonts.json`, `math.mjs` | Inspect `scripts/offline-assets.mjs` |
| `skills/image2product/scripts/native/catalog.json` | 105.5 KB | Full schemas for 36 methods | Query method keys via Node/PowerShell or `i2p_discover` |
| `docs/assets/bear-*.svg` | 36.8 / 37.4 KB | Illustration vectors | Do not read raw path data |
| `scripts/studio.js`, `scripts/studio.css` | 29.4 / 7.1 KB | **Orphaned legacy viewer** (not built or shipped) | Read only if porting legacy UX ideas (finish/explode/motion) |

---

## 2. Entry Points & Host Adapters

| Path | Lines / Size | Transport / Host | Key Exports & Role |
|---|---:|---|---|
| `skills/image2product/scripts/runtime.mjs` | 104 L / 8.5 KB | Composition root | `pluginVersion`, `pluginEnv`, `desktopTools`, `createRuntime` — single router for all 8 desktop tools (7 in `softwareOnly` mode). |
| `skills/image2product/scripts/image2product.mjs` | 97 L / 5.5 KB | CLI & stdio MCP (`bin.image2product`) | Subcommands: `--version`, `--verify-client`, `doctor`, `tools`, `compute`, `call`, `workspace`, `local`, `project-check`, `project`, `project-mcp`, `mcp`, `mcp-config`. |
| `skills/image2product/scripts/software-mcp.mjs` | 5 L / 231 B | Repo-local MCP (`npm run mcp:software`) | Runs `createRuntime({softwareOnly: true})` (7 tools; excludes `i2p_experience_capture`). |
| `skills/image2product/scripts/mcp.mjs` | 156 L / 10.6 KB | stdio JSON-RPC 2.0 | `serve()` — handles `initialize`, `tools/list`, `tools/call`, cancellation, >30 KB compaction + revision-pinned paging, image content blocks. |
| `skills/image2product/scripts/project.mjs` | 95 L / 5.9 KB | Internal router | `tools`, `engineeringCall`, `project` — 1 MiB payload cap, input schema validation (`engineering.json`), action routing. |
| `skills/image2product/scripts/local.mjs` | 247 L / 12.4 KB | Local environment | Path resolution (`I2P_HOME`, `Workspace/`, `Projects/`), `.image2product-workspace`/`.image2product-journal` markers, `workspaceAccess`, `capture` (`i2p_experience_capture`). |
| `skills/image2product/scripts/client-digest.mjs` | ~30 L / 926 B | Integrity verifier | Verifies installed client digest against `BUILD.json` / manifest. |
| `platforms/pi/index.mjs` | 22 L / 897 B | Pi native extension | Registers `runtime.list()` tools directly with Pi. |
| `platforms/dsh/index.js` | 45 L / 2.3 KB | DeepSeek Harness (Cordis) | Registers `desktopTools()` + synced skill (`platforms/dsh/skill/image2product.md`). |
| `platforms/doubao/{plugin.json,com.doubao/cli.json}` | 38 L / 1.4 KB | Doubao CLI connector | Thin manifest invoking `image2product --verify-client`. |
| Root manifests: `plugin.json`, `mcp.json`, `.mcp.json`, `mcp/software.json`, `qwen-extension.json`, `.codex-plugin/plugin.json`, `.claude-plugin/plugin.json`, `.agents/plugins/marketplace.json` | ~0.2–0.4 KB each | Codex / Claude / Qwen / WorkBuddy | Launch `node skills/image2product/scripts/image2product.mjs project-mcp`. |

---

## 3. Core Runtime, State, Revision, Observation & Delivery (`skills/image2product/scripts/native/`)

| File | Size | Key Exports | Responsibility |
|---|---:|---|---|
| `store.mjs` | 10.2 KB | `directory`, `read`, `readHead`, `readHistory`, `writeNew`, `openRequest` | `i2p-open/1` project manifest, symlink/hardlink-safe reads, `i2p-snapshot-audit/1` hash-chain verification, `environment` probe. |
| `journal.mjs` | 45.8 KB | `locked`, `snapshot`, `describe`, `mutate`, `recent`, `pinned`, `evidence`, `inbox`, `pageStamp`, `detail`, `bytesAt`, `resume` | Exclusive SQLite writer lock (`writer.sqlite`), immutable revision creation, preview pinning, evidence DAG, workspace request inbox, diffing, domain orchestration. |
| `revision.mjs` | 14.1 KB | `reverse`, `notes`, `authorization`, `designLimit`, `requestEffects`, `pageChanges`, `revisedLimits`, `checkIdentity`, `faceSpan`, `feedback`, `judgment` | 3-way selective undo (`undo_chain`), scoped notes, structured authorization, deflection limit lock, check-identity pinning, measured stock feedback. |
| `source-binding.mjs` | 4.7 KB | `bindStock`, `validateLocks` | Triangulation-independent verification of closed manifold meshes against extruded `box`/`polygon` stock + persistent geometric/opening locks. |
| `observe.mjs` | 8.8 KB | `meshes`, `share`, `shared`, `observe` | GLB triangle reader, Möller-Trumbore raycasting, 2-point measure, sectioning, revision-pinned `shared-<sha>.json`, headless 640×640 CPU software rasterizer (`@napi-rs/canvas`). |
| `handoff.mjs` | 10.5 KB | `handoff`, `reviewState` | Full delivery gate: snapshot & evidence replay, PDF generation, `auditBook` verification, browser-only `preview` → `confirm` → `download` state machine. |
| `read-book.mjs` | 18.6 KB | `digest`, `auditBook` | Independent PDF auditor (`pdf-lib` + `pdfjs-dist` + `@napi-rs/canvas`): rejects active objects/unembedded fonts, checks vector hole coords/text, renders pages to PNG. |
| `review.mjs` | 7.6 KB | `review` | Internal non-downloadable 7-chapter review PDF (`内部复核 禁止下料`). |
| `web.mjs` | 8.9 KB | `listen`, `launch` | Loopback HTTP server (`127.0.0.1`, 48-hex prefix, CSP/Origin guards, 30m idle timeout) serving `workspace.html`, `workspace.js`, Three.js assets, and JSON/binary APIs. |
| `workspace.js` | 24.4 KB | Browser module | Active workspace UI: Three.js `0.187.0` viewport, CPU raycast part picking, Z-clipping, 2-point measure, `#edit` form, `draft`/`apply`, history compare/restore, `share`, PDF handoff UI. |
| `../workspace.html` | 5.0 KB | HTML shell | Single-page workspace shell (`workspace-v2`), importmap pointing `"three"` to `./three.module.js`. |
| `workspace-search.json` | 1.6 KB | Data | Bilingual search aliases for the 36 engineering methods. |

---

## 4. Deterministic Engineering, Geometry, CAD & Domain Modules (`skills/image2product/scripts/native/`)

| File | Size | Classification | Key Exports / Scope |
|---|---:|---|---|
| `dispatch.mjs` | 5.9 KB | **Reusable** | `compute`, `engineering`, `dispatch`, `implemented` (36 methods) — SHA-256 receipts & `implementation_sha256` across 15 core files. |
| `execute.mjs` & `compute-worker.mjs` | 1.8 KB | **Reusable** | `execute` — `worker_threads` sandbox (128 MB heap, 15s math / 70s CAD timeout, `env: {}`). |
| `dimensions.mjs` | 10.1 KB | **Reusable** *(except `panel_blank`/`panel_metrics`)* | 24-decimal `BigInt` mm math, `tolerance.linear_chain`, `interface_envelope`, `even_openings`, `centered_row`, `rounded_sweep`, `shelf_beam`, `beam_sizing_ratios`. |
| `mechanics.mjs` | 13.3 KB | **Reusable** | Exact `BigInt` `Fraction` mechanics: `mechanics.beam`, `rigid_stability`, `floor_equilibrium`, `vertical_strength` (Euler buckling), 2D convex hull. |
| `structure.mjs` | 22.3 KB | **Reusable** | Exact rational 3D equilibrium (`mechanics.structural_load`) and 6+1 DOF linear spring/panel stiffness (`mechanics.structural_stiffness`, max 64 DOF) with work-energy check. |
| `spatial.mjs` | 8.5 KB | **Reusable** | `geometry.contact_graph` (Tarjan bridges/articulation), `face_contacts`, `sweep_matrix` (exact rational swept-AABB), `box_motion`. |
| `layout.mjs` | 7.9 KB | **Reusable** | `geometry.member_layout` (symbolic AABB placement + floor reachability), `manufacturing.layered_assembly`. |
| `nesting.mjs` | 13.8 KB | **Reusable** | `manufacturing.nesting_verify` (Kahan-compensated cutting-tree replay), `manufacturing.nesting_optimize` (6-heuristic greedy guillotine). |
| `assembly.mjs` | 16.2 KB | **Semi-coupled** | Exact rational OBB SAT (`assembly.pose`) + swept-box/tool-access sequence (`assembly.motion`); schema biased toward box panels & cylindrical pins. |
| `cad.mjs` | 5.1 KB | **Reusable** | `solidMethods` (`cad.panel`, `cad.profile`, `profile.design`), `glb()` (unindexed `POSITION`-only glTF 2.0 packer), `bounds`, `artifacts`. |
| `solid.mjs` & `solid-worker.mjs` | 13.4 KB | **Reusable** *(2.5D prismatic)* | Isolated OCCT WASM worker (`replicad-opencascadejs`, 256 MB cap, 60s/120s timeout): `box`/`cylinder`/`polygon`/`bezier` extrusions, `drills`/`machining`/`holes`, STEP round-trip readback, interference, sections, discrete motion. |
| `import.mjs` | 6.7 KB | **Reusable** *(refactor `math.mjs`)* | Static GLB/OBJ/STL capture (<=900k floats, <=128 meshes, <=48 MiB); currently imports `Matrix4/Vector3/Quaternion` from `offline/math.mjs` (`three.core.js`). |
| `joints.mjs` | 6.0 KB | **Semi-coupled** | `machineAssembly` — expands `dowel` & `mortise_tenon` joints into mating `hole`/`tenon`/`mortise` ops and `Pin_*` solids. |
| `panel.mjs` | 12.6 KB | **Panel-coupled** | 8 `panel.*` views + `i2p-product/2.0` IR for 2-side rectangular cabinets. |
| `casework.mjs` | 11.2 KB | **Panel-coupled** | `OPEN_CASEWORK` compiler & post-CAD worst-case checks. |
| `profile-assembly.mjs` | 17.4 KB | **Panel-coupled** | `PROFILE_ASSEMBLY` & `PROFILE_PROPOSAL` orthogonal polygonal panel builder & evaluator. |
| `profile-plan.mjs` | 10.8 KB | **Panel-coupled** *(except `insertionPlan`)* | `adaptOpening` (split bottom + notch), `selectSupply`, `insertionPlan` (reverse-peeling axis-translation + driver clearance). |
| `pair.mjs`, `book.mjs`, `sheet.mjs`, `pair-book.mjs`, `case-book.mjs`, `profile-book.mjs`, `pdf-deps.mjs` | ~58 KB total | **Panel-coupled** *(except `pdf-deps.mjs`)* | Vector A3/A4 PDF engineering drawing book generators (`pdf-lib` + Noto Sans SC). |

### Data Catalogs & Lock Files (`skills/image2product/scripts/`)

| Path | Size | Contents |
|---|---:|---|
| `desktop.lock.json` | 396 B | Pins `i2p-local-evidence/1`, local mode, and SHA-256 of `viewer.json`, `engineering/knowledge.json`, `engineering/methods.json`. |
| `engineering.json` | 9.3 KB | Tool input schemas for `i2p_project_start` and `i2p_project_continue`. |
| `tool_examples.json` | 15.6 KB | Canonical example inputs for all 36 local engineering methods. |
| `engineering/methods.json` | 9.6 KB | Fixed-contract metadata for the 17 core calculation methods. |
| `engineering/knowledge.json` | 13.7 KB | `1.40.0-desktop.1` — 20 epistemic entries (`exact_conversion`, `mathematical_formula`, `engineering_model`, `numerical_tolerance`, `numerical_algorithm`) linked to the 17 core methods. |
| `native/catalog.json` | 105.5 KB | `{schema: 29, methods: 36}` — full schemas & metadata for all 36 methods. |
| `i2p_domain/process_catalog.json` | 3.7 KB | `i2p-process/1.0` — declarative reference taxonomy (7 stock kinds, 16 ops; non-wood ops have no calculators). |
| `i2p_domain/supply_catalog.json` | 14.0 KB | `i2p-supply/1.0` — 16 wood-panel, dowel/bushing, wood-screw, and hinge records. |

---

## 5. 36 Local Engineering Methods Quick Index

- **General Math / Tolerance / Mechanics / Spatial / Nesting (20 methods)**:
  `tolerance.linear_chain`, `engineering.beam_sizing_ratios`, `engineering.floor_equilibrium`, `engineering.interface_envelope`, `engineering.shelf_beam`, `mechanics.beam`, `mechanics.rigid_stability`, `mechanics.structural_load`, `mechanics.structural_stiffness`, `mechanics.vertical_strength`, `geometry.box_motion`, `geometry.centered_row`, `geometry.contact_graph`, `geometry.even_openings`, `geometry.face_contacts`, `geometry.member_layout`, `geometry.rounded_sweep`, `geometry.sweep_matrix`, `manufacturing.layered_assembly`, `manufacturing.nesting_optimize`, `manufacturing.nesting_verify` *(21 if `shelf_beam` is counted as general UDL beam)*.
- **Hybrid Prismatic Extrusion / Pin-Joinery (5 methods)**:
  `assembly.pose`, `assembly.motion`, `cad.profile`, `profile.design`, `manufacturing.panel_metrics`.
- **Panel-Furniture-Specific (10–11 methods)**:
  `panel.analyze`, `panel.assembly`, `panel.connections`, `panel.cost`, `panel.materials`, `panel.parts`, `panel.quality`, `panel.structure`, `cad.panel`, `manufacturing.panel_blank`.

---

## 6. Phase 1 AI-Native Product Creation Loop Modules (`packages/ai-native/`)

Isolated outside `skills/image2product/scripts/` to preserve the frozen `0.73.0-rc.1` client distribution (`npm run verify` remains green) while directly reusing `store.mjs`, `journal.mjs`, `profile-assembly.mjs`, `cad.mjs`, `dispatch.mjs`, `observe.mjs`, `web.mjs`, and `supply_catalog.json`.

| File | Key Exports | Responsibility |
|---|---|---|
| `packages/ai-native/intent.mjs` | `INTENT_STATUSES`, `createIntentField`, `confirmIntentField`, `buildProductIntent`, `extractConfirmedRequirements`, `extractProposedParameters`, `extractUnknowns`, `parseModificationRequest` | Epistemic Product Intent (`USER_STATED`, `VISUALLY_OBSERVED`, `AI_INFERRED`, `AI_PROPOSED`, `USER_CONFIRMED`, `UNKNOWN`) with source/confidence/scope/timestamp; prevents AI inferences from auto-promoting to confirmed requirements. |
| `packages/ai-native/construction.mjs` | `DEFAULT_STEPPED_PARAMS`, `listCatalogMaterials`, `getCatalogMaterial`, `compileSteppedBookcaseRecipe`, `proposeSteppedCandidates` | Parametric 3-2-1 stepped 6-bay bookcase compiler (`PROFILE_ASSEMBLY`, 14 panels incl. 8-vertex stepped `BK`, staggered dowel/screw joints, 6 openings `B11..B31`) using real `supply_catalog.json` & `profile-assembly.mjs`. |
| `packages/ai-native/visual-interface.mjs` | `VISUAL_INTERFACE_SCHEMA`, `THREE_JS_VIEWER_AUDIT`, `buildVisualInterfaceState`, `validateSelectionNotStale` | `ProductVisualInterface` (`i2p-visual-interface/1.0`) contract (`product_id`, `revision_id`, `part_id`, `material_id`, `selected_region`, `camera_state`, `visual_representation`, `diagnostics`), stale-selection guard, and Three.js replacement-cost audit. |
| `packages/ai-native/state.mjs` | `LIVING_PRODUCT_SCHEMA`, `deriveLivingProductState`, candidate/decision/workloop/idempotency store helpers | Non-invasive `.image2product/ai-native/` sidecar store + deterministic derived `LivingProductState` (all 13 required fields, `state_digest`, cold-start recovery, explicit prior-evidence invalidation lifecycle). |
| `packages/ai-native/tools.mjs` | `AUTONOMY_POLICY`, `createProductAgentTools` | All 12 real Product Agent Tools (`get_product_state`, `inspect_product_capabilities`, `create_candidate`, `construct_geometry`, `update_parameter`, `assign_material`, `inspect_part`, `render_view`, `run_geometry_check`, `run_engineering_check`, `propose_revision`, `commit_revision`) with policy, revision, and `request_id` idempotency guards. |
| `packages/ai-native/loop.mjs` | `LOOP_STAGES`, `createGenerativeConstructionLoop` | 8-stage loop (`Understand -> Explore -> Plan -> Construct -> Execute -> Observe -> Evaluate -> Evolve`) with decision pauses and natural-language evolution. |
| `packages/ai-native/index.mjs` | Barrel exports | Public entry point for Phase 1 & Phase 2 AI-Native modules. |
| `packages/ai-native/installer.mjs` | `HOST_ADAPTERS`, `checkVersionCompatibility`, `detectHosts`, `installHost`, `upgradeHost`, `uninstallHost`, `diagnoseHost`, `probeMcpServer` | Agent-Agnostic installer & diagnostics across Gemini, Codex, Claude, DSH, WorkBuddy, Pi, Qwen, Doubao, and Generic MCP with custom-config conflict protection. |
| `packages/ai-native/mcp-server.mjs` | `buildMcpToolDefinitions`, `serveAiNativeMcp` | JSON-RPC 2.0 stdio MCP server exposing 17 real AI-Native Product Agent tools. |
| `packages/ai-native/cli.mjs` | `runCli` | Unified Phase 2 CLI (`install`, `upgrade`, `diagnose`, `uninstall`, `hosts`, `mcp`, `workspace`, `version`). |
| `packages/ai-native/multimodal.mjs` | `inspectImageLocally`, `createVisionProviderRegistry`, `inferProductTypeFromMultimodal`, `ingestMultimodalCreativeInput` | Pluggable vision intake (single/multi image, sketch, NL; local raster inspector + `host_vision` + opt-in remote API adapters with offline/consent gates). |
| `packages/ai-native/construction-graph.mjs` | `PRODUCT_FAMILIES`, `MULTI_INDUSTRY_MATERIALS`, `compileProductGraph`, `proposeProductCandidates`, `runGenericEngineeringChecks`, `evaluateCompletionState` | Universal `i2p-construction-graph/1.0` covering 7 representative products (`stepped_6_bay_bookcase`, `wireless_speaker`, `desk_lamp`, `insulated_tumbler`, `coffee_machine`, `power_tool_housing`, `industrial_enclosure`) + 3 completion states. |
| `packages/ai-native/runtime.mjs` | `createProductAgentRuntime` | Unified main Product Agent Runtime with continuous context, failure recovery, multi-industry routing, PDF export, and Living Workspace control. |
| `packages/ai-native/pdf-package.mjs` | `exportPdfProductPackage` | Dynamic 4-page PDF Product Package generator (real isometric + Front/Side/Top views, BOM, CMF, tolerances, assembly, checks, unknowns, evidence index) + independent STEP/GLB + `pdfjs-dist`/Skia readback verifier. |
| `packages/ai-native/living-workspace.{mjs,html,js}` | `startLivingWorkspaceServer` | Interactive loopback Living Product Workspace integrating 3D CMF viewport, parameters, parts, candidates, DecisionRequests, unknowns, checks, history, PDF export, and live AI chat evolution. |
| `scripts/check-ai-native-phase1.mjs` | Phase 1 E2E regression script | 12-step stepped 6-bay bookcase E2E verification + negative invariant checks (preserved verbatim). |
| `scripts/check-ai-native-phase2.mjs` | Phase 2 full verification script | CLI across 6 hosts, 17-tool stdio MCP, multimodal image/sketch intake, all 7 multi-industry OCCT WASM products, NL evolution + failure recovery, dual PDF audits, cold-start recovery. |
| `scripts/check-ai-native-phase3.mjs` | Phase 3 P0–P5 verification script | 7-product P0 quality audit, P1 vision honesty (refuses keyword fabrication when no vision model ran), P4 dual delivery SHA consistency & historical R1 PDF preservation, P5 selection-aware edit & stale-selection rejection. |
| `packages/ai-native/manufacturing-profiles.mjs` | `PRODUCT_DOMAIN_PROFILES`, `MANUFACTURING_PROCESS_PROFILES`, `MATERIAL_PROCESSABILITY_CATALOG`, `createPartManufacturingSpec`, `resolveProcessCompatibility`, `discoverApplicableDfmChecks` | Orthogonal 7-domain × 7-process manufacturing data model with source-attributed material processability windows and strict `UNKNOWN` handling on missing inputs (supersedes unused `skills/.../process_catalog.json` for AI-Native M1 while leaving `skills/` untouched for frozen `0.73.0-rc.1`). |
| `packages/ai-native/occt-manufacturing-worker.mjs` & `occt-manufacturing.mjs` | `probeOcctManufacturingApi`, `buildAndInspectManufacturingSolid`, `inspectStepForManufacturing` | Isolated `worker_threads` OCCT WASM manufacturing builder & B-Rep inspector verifying and reusing all 8 pinned `replicad-opencascadejs@1.2.1` APIs (`DraftAngle`, `MakeThickSolid` via `NCollection_List_TopoDS_Shape`, `MakeFillet`, `MakeChamfer`, `Splitter`, `Cut`, `Section`, `BRepAdaptor_Surface`). |
| `packages/ai-native/dfm-engine.mjs` | `DFM_RESULT_SCHEMA`, `MeshBVH`, `computeWallThicknessField`, `buildDfmResult`, `evaluatePartDfm` | Pure-JS Mesh-BVH + B-Rep deterministic DFM engine for Injection Molding (8 core checks + unverified CAE advisory), CNC (4), Sheet Metal (4), Additive Manufacturing (4), Aluminum Extrusion (3), Woodworking reuse wrapper (1), and Die Casting extension hook. |
| `packages/ai-native/dfm-evidence.mjs` | `DFM_EVIDENCE_SCHEMA`, `savePartDfmEvidence`, `loadAllDfmEvidence`, `evaluateSelectiveEvidenceValidity`, `compareDfmReports`, `buildDfmRiskSummaryAndProposals` | Independent per-`(part_id, check_id)` DFM evidence store with channel-decomposed selective invalidation, before/after risk diffing, and structured AI-Native risk explanations/modification proposals. |
| `scripts/check-manufacturing-m1.mjs` | Manufacturing Intelligence M1 test suite | Ground-truth positive and negative DFM verification across all 6 active processes, 8 OCCT API probes, selective invalidation, and 10-step AI-Native Product Agent closed loop. |

---

## 7. Build, Packaging, Sync & Verification Scripts (`scripts/`)

| Script | npm Command | Purpose |
|---|---|---|
| `scripts/version.mjs` | `npm run version:check` / `version:set` | Verifies/bumps version across 15 files + checks `desktop.lock.json` and `three === '0.187.0'`. |
| `scripts/sync-dsh-skill.mjs` | `npm run sync:dsh-skill` (`--check`) | Regenerates/verifies `platforms/dsh/skill/image2product.md` from `SKILL.md` + `workflow.md`. |
| `scripts/viewer.mjs` | *(called by `package.mjs`)* | Packs `three.core.js`, `three.module.js`, `OrbitControls.js` into `viewer.json` & checks SHA-256 against `desktop.lock.json`. |
| `scripts/offline-assets.mjs` | *(called by `package.mjs`)* | Bundles offline OCCT WASM, Skia native canvas, Noto Sans SC `fonts.json`, PDF libs, and `math.mjs`. |
| `scripts/client-files.mjs` | *(called by `build.mjs`)* | Closed file allowlist & SHA-256 verifier for all 4 client package layouts. |
| `scripts/build.mjs`, `package.mjs`, `release.mjs`, `desktop.mjs`, `install-local.mjs`, `agent-install.mjs` | `npm run build` / `npm run verify` | Builds/verifies the 4 adapter directories in `dist/`, `dist/BUILD.json`, and 101.7 MB `dist/Image2Product-G44.mjs`. |
| `scripts/package-local.mjs` | `npm run build:channels` / `build:installer` / `release` / `release:verify` | Builds/verifies deterministic private ZIP archives in `build/private/`. |
| `scripts/vendor-mcp.mjs` + `scripts/checkouts.json` | `npm run vendor:mcp` | Operator-only external MCP shallow checkout (disabled by default). |
| `scripts/check-*.mjs` (14 scripts) + `scripts/validation/proof-session.mjs` | `check:solids`, `check:pdf`, `check:native`, `check:offline` | Automated verification suite — see [TESTING.md](TESTING.md) for exact coverage, runtime, and prerequisites. |

---

## 8. Documentation Map (`docs/` & Root)

- **Active Skill Contract**: `skills/image2product/SKILL.md` + `skills/image2product/references/workflow.md`.
- **External v0.4 Architecture Reference** *(outside this Git repo)*: `../I2P-v0.4/00-README.md` through `06-Open-Architecture-Decisions.md`.
