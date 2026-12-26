# Image2Product — Testing & Verification Baseline

- **Recorded Date**: 2026-12-26 (updated with V4 T7–T9 verification)
- **Repository Baseline**: `0.73.0-rc.1` · base commit `d9b551e` (`main`) · verified on branch `ai-native/bootstrap-audit`
- **Host Environment**: Windows x64 · Node.js `v26.15.1` (`C:\Program Files\nodejs\node.exe`) · npm `11.21.3` · Git `2.56.1.windows.2`
- **Evidence Rule**: Every entry below distinguishes **executed in this session**, **blocked by missing external fixture**, and **outdated/untested**. No production readiness is inferred from passing offline tests (`production_release: "NONE"`).

---

## 0. V4 (T7–T9) Verification Baseline (2026-12-26 — PASSED)

| Check / Suite | Scope | Status | Key Measured Result |
|---|---|---|---|
| V4 + Benchmark Unit & Integration Suite (9 files) | M1-A/B permissions & material, P0-01..P0-05 local edit & cache parity, M2-A 32/33/64-hole & fillet/shell OCCT, T9 cross-product (bookcase `960->972 mm`, `desk_lamp`, protrusion OOB), T9 runner lifecycle, historical 27/27 T1–T6 checks | **PASS (38/38)** | `34.8 s`, `0` failures, `64/64` ray-penetrated holes (`0%` vol error) |
| T7 Controlled Visual Refinement (`run-t7.mjs`) | `T7-A` vs `T7-B` vs LIVE `T7-C` (DeepSeek Flash) + 2 adversarial fixtures (`reused_research_sample=true`) | **PASS** | `T7-A: 0.5634`, `T7-B: 0.6265 (+0.0631)`, `T7-C`: 2 live calls (`$0.002578`), regressions honestly rejected & rolled back; OOB fixture rejected, depth-different `UNKNOWN` |
| T8 Hero Deliverable Demo (Live Browser + R4 Export) | Isolated T6-A R3 clone: real click-pick `H2`, 5 mm left move, interleaved `#7c8a96` color + selective undo, exploded pick, reload, CNC DFM, R4 commit, PDF/STEP/GLB readback, cold reopen | **PASS** | `0` console errors, `0` failed requests; move `1,082.5 ms` (1/19 part), undo `107.9 ms` (cache hit), color `0 ms` OCCT, reload `328 ms`, cold reopen `55.1 ms`, PDF/STEP/GLB valid (note: `webview_browser` lacks `page.evaluate`, so `pickBoxClient` occlusion helper was implemented & unit-verified rather than remotely invoked) |
| LIVE OpenCode `V4-SINGLE` Local Edit Equivalence | Live `deepseek/deepseek-flash` via OpenCode `1.19.6` on isolated T6-A R3 clone | **PASS** | **2 MCP calls**, `33,793` tokens, `$0.004272`, `protocol_valid: true`, exact UI equivalence (`H2=[35,17]`) |
| `npm run version:check` & `sync-dsh-skill --check` | Frozen `0.73.0-rc.1` lock & DSH skill sync | **PASS** | `checked: 15`, `skills/` untouched |

---

## 1. Executed Offline Verification Baseline (12 / 12 Self-Contained Checks PASSED)

All commands were executed with `C:\Program Files\nodejs` and `C:\Program Files\Git\cmd` on `PATH` and temporary outputs directed outside the repository (`scratch/test-baseline/`).

| Check | Command | Status | Elapsed | Key Verified Output / Digest |
|---|---|---|---:|---|
| Version & lock integrity | `npm run version:check` | **PASS** | 359 ms | `version: "0.73.0-rc.1"`, `checked: 15`, `i2p-local-evidence/1`, `mode: "local"` |
| DSH skill sync | `node scripts/sync-dsh-skill.mjs --check` | **PASS** | 59 ms | `platforms/dsh/skill/image2product.md` matches `SKILL.md` + `workflow.md` |
| Client build verification | `npm run verify` | **PASS** | 3,073 ms | `files: 268`, `manifest_sha256: 3e0231a935aeb502fa34fcb007c10c834bceff4368fd5c36f686f1d9e1e3433b`, `installer_sha256: 058514e0f22058005b0ea479a8e098eb83d54186401be46371c8f329ff242282` |
| OCCT WASM solids | `node scripts/check-solids.mjs` | **PASS** | 5,706 ms | Plain/drilled STEP round-trip exact volumes, planar section edges=5, motion collisions, face contact, `profile.design` before/after, 5 rejections (`moved hole`, `missing contact`, `outside anchor`, `zero gap`, `timeout`) |
| Single-sheet PDF audit | `node scripts/check-pdf.mjs <tmp>/pdf` | **PASS** | 4,900 ms | R3/R4 PDF vector hole centers within `0.001 mm` + Skia raster render + 3 rejections (`misplaced hole`, `through instead of blind`, `overlapping holes`) |
| Multi-page coupon book | `node scripts/check-book.mjs <tmp>/book` | **PASS** | 3,951 ms | R3 (`aa5e5a29...`) & R4 (`38151716...`) 7-page books verified via `auditBook` |
| Loopback proof session | `node scripts/check-proof-session.mjs <tmp>/book` | **PASS** | 1,310 ms | `exact_bytes: true`, 11 security/tampering/stale rejections |
| MCP stdio protocol | `node scripts/check-stdio.mjs` | **PASS** | 222 ms | `tools: 8`, `methods: 36`, `native: 36`, idempotency=true, `workspaceCreated: false`, `geometry.centered_row` receipt (`implementation_sha256: f1953704...`) |
| Workspace draft & APIs | `node scripts/check-workspace-draft.mjs <tmp>/book` | **PASS** | 40,649 ms | All 36 revision-bound examples, concurrent writer locking (`concurrentWriters: 2, commits: 1`), GLB/STL/OBJ import, 10-page Pair & 7-page PDF handoff/revocation, stale/tamper guards |
| Open casework regression | `node scripts/check-workspace-draft.mjs <tmp>/book casework` | **PASS** | 137,448 ms | 8-revision continuity, selective reversal, stock thickness feedback (`17.6 mm`), check-identity revision & face gaps, 13-page `shelf-R1..R3` & `polygon-R1..R4` books, free stock binding & outline lock |
| Profile assembly regression | `node scripts/check-workspace-draft.mjs <tmp>/book profiles` | **PASS** | 29,743 ms | `PROFILE_ASSEMBLY` / `PROFILE_PROPOSAL` paired machining, insertion clearance, locked profile, floor equilibrium, stale PDF & recovery |
| Offline installer & host profiles | `node scripts/check-install.mjs` | **PASS** | 20,550 ms | Clean install, isolated `workbuddy` & `codex` profiles, 6 legacy WorkBuddy migration conflict cases, reinstall/disconnect, custom settings preserved |

---

## 2. Manufacturing Intelligence M1 Verification (PASSED)

### A. Automated Ground-Truth M1 Suite (`node scripts/check-manufacturing-m1.mjs`)

- **Status**: **PASS** (exit `0`, `20,151 ms`).
- **OCCT WASM 8-API Runtime Probe**: Verified `all_8_verified: true` on pinned `replicad-opencascadejs@1.2.1` (`BRepOffsetAPI_DraftAngle`, `BRepOffsetAPI_MakeThickSolid` via `NCollection_List_TopoDS_Shape` because `TopTools_ListOfShape` is absent in JS bindings, `BRepFilletAPI_MakeFillet`, `BRepFilletAPI_MakeChamfer`, `BRepAlgoAPI_Splitter`, `BRepAlgoAPI_Cut`, `BRepAlgoAPI_Section`, `BRepAdaptor_Surface`).
- **Orthogonal Model & Honesty**: Verified 7 Product Domain Profiles × 7 Manufacturing Process Profiles, incompatible material-process rejection (`ABS`/`AL_6061_T6`), and strict `UNKNOWN` return when `material_id` or `pull_direction` is missing (never guessed).
- **Ground-Truth Positive & Negative Cases Verified**:
  - **Injection Molding**: Good drafted 2.0 mm ABS shell + compliant rib/boss (`PASS` across all 8 core checks; `sink_mark_risk` explicitly tagged `DFM_SUGGESTED`; optional `gate_cooling_weld_advisory` strictly `WARNING`/`heuristic_candidate`); negative cases: missing params (`UNKNOWN`), undrafted 0° vertical wall (`FAIL`), VDI 33 heavy texture on 2° wall (`FAIL`), horizontal side-slot undercut (`FAIL` + orthogonal slider candidate), 0.5 mm thin wall (`FAIL`), 6.0 mm thick wall + oversized rib (`FAIL` + `HIGH` sink risk `WARNING`).
  - **CNC Machining**: Good open pocket with R5.0 mm internal corners (`PASS`); negative cases: sharp 90° vertical internal corners (`FAIL`, 4 sharp concave edges) + deep narrow slot (`FAIL`), completely enclosed inaccessible cavity (`FAIL` across all 6 axes).
  - **Sheet Metal**: Good uniform 2.0 mm 5052-H32 L-bracket with R=2.5 mm bend and 10 mm hole margin (`PASS` + bend allowance); negative cases: stepped non-uniform thickness (`FAIL`), tight R=0.5 mm bend & close hole (`FAIL`), overlapping flanges (`FAIL`), non-unfoldable (`FAIL`).
  - **Additive Manufacturing**: Good 45° self-supporting chamfered part (`PASS`); negative cases: 90° horizontal overhang ledge (`FAIL` + support required + orientation search finds 0-overhang orientation), 0.4 mm FDM thin wall (`FAIL`).
  - **Aluminum Extrusion**: Good constant 2.0 mm 6063-T5 U-channel verified across 3 OCCT `BRepAlgoAPI_Section` stations (`PASS`); negative cases: stepped variable cross-section (`FAIL`), 1.2 mm vs 6.0 mm wall jump (`FAIL`), excessive tongue ratio (`FAIL`).
  - **Woodworking / Panel Processing**: Direct reuse of existing `stepped_6_bay_bookcase` engineering calculations (`method.kind: "existing_engineering_method"`).
  - **Selective Per-Check Evidence Invalidation**: Changing `ABS -> PP` invalidated material-dependent checks (`wall_thickness`, `sink_mark_risk`, `rib_boss_geometry`) while preserving pure-geometry checks (`undercut`, `parting_line`, `ejection_feasibility`) as `VALID`; editing Part A left Part B `VALID`.
  - **10-Step AI-Native Product Agent Closed Loop**: Verified capability discovery, Wireless Speaker R1 commit, undercut+draft `FAIL` detection, risk explanation + modification proposals + human `DecisionRequest` creation, post-fix `PASS` with `before_after_comparison` (`resolved_risks` verified, `new_risks: []`), and selective material-change staleness tracking.

### B. Full Regression Run After M1 Implementation (8 / 8 PASSED)

| Check | Status | Elapsed | Key Verified Result |
|---|---:|---:|---|
| `npm run version:check` | **PASS** | 422 ms | `0.73.0-rc.1`, `checked: 15` |
| `node scripts/sync-dsh-skill.mjs --check` | **PASS** | 50 ms | DSH skill synced |
| `npm run verify` | **PASS** | 2,974 ms | `files: 268`, `manifest_sha256: 3e0231a9...` intact |
| `node scripts/check-solids.mjs` | **PASS** | 6,399 ms | OCCT solids, sections, collisions, rejections green |
| `node scripts/check-stdio.mjs` | **PASS** | 218 ms | 8 core tools, 36 methods |
| `node scripts/check-ai-native-phase1.mjs` | **PASS** | 22,610 ms | Stepped 6-bay bookcase R1->R2, cold-start digest match |
| `node scripts/check-ai-native-phase2.mjs` | **PASS** | 64,943 ms | 6 hosts CLI, exact 17 MCP tools, 7 multi-industry products, PDF audit |
| `node scripts/check-ai-native-phase3.mjs` | **PASS** | 19,933 ms | P0–P5 audit, vision honesty, dual delivery R1 preserved, stale-selection guard |

---

## 3. Phase 3 Product Experience Excellence Verification (P0–P5, PASSED)

### A. P0 Honest 7-Product Quality Audit (`node scripts/check-ai-native-phase3.mjs`)

| Product | Industry | Real OCCT Solids | Profiles / Features | Interfaces | Honest Classification |
|---|---|---:|---|---:|---|
| `stepped_6_bay_bookcase` | `panel_furniture` | 14 | `polygon` + bores + 6 cells | 45 | **PRESET_PARAMETRIC_ENGINEERING_CONSTRUCTOR** (`Engineering Complete` after load/deflection confirmation) |
| `wireless_speaker` | `consumer_electronics` | 14 | `bezier` soft-squircle + `cylinder` (plinth, 2 seams, mesh body, front brass medallion, top bezel, rotary dial, LED ring, buttons) | 5 | **PRODUCT_GRADE_MULTI_PART_BREP_PROTOTYPE** (`Prototype Complete`; L3 drop/acoustic/thermal not yet implemented) |
| `coffee_machine` | `small_appliances` | 15 | `bezier` + `box` + `cylinder` + 3 boolean grate slots (brushed chassis, smoked glass tank, brew head, pressure gauge, brass dial, 58mm portafilter + walnut handle, steam wand) | 5 | **PRODUCT_GRADE_MULTI_PART_BREP_PROTOTYPE** (`Prototype Complete`; L3 pressure/thermal/safety not yet implemented) |
| `desk_lamp` | `lighting` | 13 | `cylinder` + rotated `box` (`axesTiltedXZ(-11/+64)`) + horizontal brass elbow joint, rotary dimmer, stepped shade, glowing LED diffuser | 5 | **PRODUCT_GRADE_MULTI_PART_BREP_PROTOTYPE** (`Prototype Complete`; L3 electrical/thermal not yet implemented) |
| `insulated_tumbler` | `drinkware` | 4 | `cylinder` | 2 | **BASIC_PRIMITIVE_PROTOTYPE** (not yet upgraded to contoured/threaded product detail) |
| `power_tool_housing` | `power_tools` | 5 | `box` | 3 | **BASIC_PRIMITIVE_PROTOTYPE** (not yet upgraded to sculpted clamshell ergonomics) |
| `industrial_enclosure` | `industrial_instruments` | 5 | `box` | 3 | **BASIC_PRIMITIVE_PROTOTYPE** (not yet upgraded to louvered/gasketed detail) |

### B. P1 Multimodal Vision Reality Check

- **Environment Probe**: `GEMINI_API_KEY: false`, `OPENAI_API_KEY: false` — no remote vision API credentials configured in this offline VM.
- **Verified Honesty Guard**: Passing an unlabeled PNG image without host vision observations returns `vision_inference_executed: false`, `vision_status: "VISION_MODEL_UNAVAILABLE_OR_NO_OBSERVATIONS"`, leaves `product_type` and `visual_semantic_interpretation` strictly `UNKNOWN`, and never fabricates visual recognition from keyword regex. When structured host multimodal observations are provided (`vision_provider: "host_vision"`), `vision_inference_executed: true` (`HOST_VISION_EXECUTED`).

### C. P4 & P5 Automated Consistency & Selection-Aware Interaction (`check-ai-native-phase3.mjs`)

- **Status**: **PASS** (alongside Phase 1 & Phase 2 in 1m51s total, `exit=0`).
- **Dual Delivery (P4)**: Verified Workspace, PDF, `assembly.step`, and `model.glb` match exact committed `revision_sha256` bit-for-bit; R1 → R2 parameter edit generated a new R2 PDF (`fb99b003845f`) while **preserving historical R1 PDF (`12033de72bd0`) untouched on disk**.
- **Selection-Aware Continuous AI Edit & Isolation (P5)**: Verified R1-bound `selection_context` (`part_id: LOWER_PLINTH`) evolved to R2 cleanly, stale R1 `selection_context` after R2 commit was rejected with `STALE_VISUAL_SELECTION`, and concurrent `coffee_machine` project stayed completely isolated at `R0`.

### D. Real Browser Visual Acceptance Across All 4 Hero Products (P2, P3, P5 — PASSED)

- **Host-Verified Origin**: `http://127.0.0.1:51174` (zero blocked origins).
- **Rendering Hardware vs Software Classification**:
  - **Observed WebGL Backend**: `WebGL2 · Software (ANGLE (Microsoft, Microsoft Basic Render Driver))` — **Software WebGL (NOT hardware GPU)**; recorded separately from hardware GPU metrics per Section 八.
  - **Viewport Area Ratio**: **`70.9% viewport`** (meets 65%–75% target with collapsible right inspector and default-collapsed Engineering/Unknowns/History drawers).
  - **Browser Errors**: `0` console errors, `0` CSP errors, `0` HTTP errors across all 4 products and all camera/CMF/AI-edit/PDF interactions.

| Product | Views Verified | Parts / Tris | Before -> After (Live AI / CMF Edit) | PDF Package Verified | Frame Render Time (Software WebGL) |
|---|---|---:|---|---|---:|
| **Stepped 6-Bay Bookcase** | `Iso`, `Front`, `Side`, `Detail` | 14 parts | `R1` (`960 × 318 × 1077 mm`, `Engineering Complete`) | `PDF R1 verified (4 pp, sha c7f1145c53fe, STEP sha e82404278a53)` | `20.7 ms` |
| **Wireless Speaker** | `Iso`, `Front`, `Side`, `Detail` | 14 parts / 19,620 tris | CMF switch `AL_6061_ANODIZED -> SS_304_BRUSHED` (`R1 -> R2`, `116 × 117.9 × 206.3 mm`, `Prototype Complete`) | Audited in `check-ai-native-phase3.mjs` (`r1` + `r2` preserved) | `11.6 ms` |
| **Coffee Machine** | `Iso`, `Front`, `Side`, `Detail` + `PORTAFILTER_HANDLE` pick | 15 parts / 48,676 tris | AI edit `"把宽度改成 216 mm"`: `R1 188 × 348.7 × 300 mm -> R2 216 × 348.7 × 300 mm` (`Prototype Complete`) | `PDF R2 verified (4 pp, sha 886a9e2d3e78, STEP sha 7f2792e1a451)` | `1.2–64.5 ms` |
| **Architectural Desk Lamp** | `Iso`, `Front`, `Side`, `Detail` | 13 parts / 3,944 tris | AI edit `"把灯臂长度改成 270 mm"`: `R1 309.6 × 168 × 384.2 mm -> R2 345.5 × 168 × 401.8 mm` (`Prototype Complete`) | `PDF R2 verified (4 pp, sha a93cb83ac7e8, STEP sha 6401bcbd8994)` | `0.2–23.7 ms` |

---

## 3. Phase 2 Agent-Native Product Experience Verification (PASSED)

### A. Automated Phase 2 Full Suite (`node scripts/check-ai-native-phase2.mjs`)

- **Status**: **PASS** (exit `0`, ~42 s; Phase 1 `scripts/check-ai-native-phase1.mjs` also re-verified **PASS** with zero regression).
- **Verified Dimensions**:
  1. **Agent-Agnostic CLI & Installer**: Verified `version`, `hosts` (9 host adapters with true per-host protocols), `install`, idempotent re-install, `diagnose` (with live MCP stdio probe), `upgrade`, and `uninstall` (preserving user projects) across `gemini`, `codex`, `claude`, `dsh`, `pi`, and `doubao`; verified `CUSTOM_CONFIG_CONFLICT_REFUSE_OVERWRITE` protects existing custom configs.
  2. **MCP Server (`mcp-server.mjs`)**: Verified JSON-RPC 2.0 stdio `initialize`, `tools/list` (17 real tools), and `tools/call` (`inspect_product_capabilities`, `start_product`).
  3. **Real Multimodal Intake**: Generated real PNG photo + line sketch fixtures, verified SHA-256 archival, pixel dimensions (`240×180`), color/sketch stats (`VISUALLY_OBSERVED`), host multimodal observation ingestion, conflict detection, and strict `VISION_API_BLOCKED_OFFLINE_MODE` guard on remote vision adapters.
  4. **Multi-Industry Construction Graph (7 Products via Real OCCT WASM)**: Verified real multi-part B-Rep STEP + GLB generation and immutable `DesignRevision` commits across all 7 families:
     - `stepped_6_bay_bookcase` (14 solids, `ENGINEERING_COMPLETE`)
     - `wireless_speaker` (5 solids, R1 → NL R2 `125 × 125 × 223 mm`, `SS_304_BRUSHED`, `PROTOTYPE_COMPLETE`)
     - `desk_lamp` (5 solids, `PROTOTYPE_COMPLETE`)
     - `insulated_tumbler` (4 solids, `PROTOTYPE_COMPLETE`)
     - `coffee_machine` (5 solids, `PROTOTYPE_COMPLETE`)
     - `power_tool_housing` (5 solids, `PROTOTYPE_COMPLETE`)
     - `industrial_enclosure` (5 solids, `PROTOTYPE_COMPLETE`)
  5. **Construction Failure Recovery**: Verified out-of-bounds NL edit (`"把直径改成 999 mm"`) returns `{ok: false, recovered: true}` while preserving `HEAD` cleanly at `R2`.
  6. **Dynamic PDF Product Package & Readback Verification**: Verified 4-page dynamically adapted PDFs (real 3D isometric + Front/Side/Top views, BOM, CMF, tolerances, assembly, verified receipts, unknowns, evidence index) + independent `assembly.step` / `model.glb` / `package-manifest.json` audited via `pdfjs-dist` + `@napi-rs/canvas` for both Stepped Bookcase (`Engineering Complete`) and Wireless Speaker (`Prototype Complete`).
  7. **Cold-Start Recovery**: Brand-new runtime instance recovered Wireless Speaker R2 with identical `state_digest`.

### B. Live Browser Verification — Phase 2 Living Product Workspace (PASSED)

- **Host-Verified Origin**: `http://127.0.0.1:57103` (zero blocked origins).
- **HTTP & Console Hygiene**: 14/14 requests returned `200 OK`; 0 console errors, 0 CSP violations.
- **Interactive Verification Completed in Browser**:
  - Verified all Living Product panels rendered (`Design Candidates`, `Parameters`, `Parts & CMF`, `3D Viewport`, `AI Product Conversation`, `Pending Decisions`, `Unknowns`, `Verification & Engineering`, `Revision History & Deliverables`).
  - Typed `"把每格净高加到 350 mm，换成 21 mm 桦木多层板"` in `#chat-input` and clicked `Apply Edit`: live OCCT WASM rebuild updated `#revision-badge` `R1 -> R2`, `#envelope-label` `960 × 318 × 1077 mm -> 972 × 321 × 1134 mm`, materials `METSA_BIRCH_21`, and 3D canvas seamlessly.
  - Clicked `Export PDF Package`: `#pdf-result` confirmed `PDF R2 verified (4 pp, sha b7173cc162a9, STEP sha 3515d3bb60d2)`.
  - Switched `#project-select` to **Wireless Acoustic Speaker** (`Prototype Complete`, 5 parts): confirmed multi-material CMF 3D rendering (`BASE_PAD`, `BODY_SHELL`, `GRILLE_WRAP`, `TOP_CAP`, `STATUS_RING`) and interactive selection of `GRILLE_WRAP`.
  - Visual screenshot audit caught off-center coaxial cylinder `origin_mm` offset on `STATUS_RING` and furniture-default unknowns leaking into non-furniture multimodal intents — both fixed in `construction-graph.mjs` and `multimodal.mjs` and re-verified.

---

## 3. Phase 1 AI-Native Stepped 6-Bay Bookcase E2E & Live Browser Verification (PASSED)

### A. Automated 12-Step E2E Verification (`node scripts/check-ai-native-phase1.mjs`)

- **Status**: **PASS** (exit `0`, ~24–27 s, zero static meshes, zero AI-image substitutes, real OCCT WASM & exact rational math).
- **Verified Flow & Artifacts**:
  1. Natural-language + visual-observation intent extraction (`USER_STATED`, `VISUALLY_OBSERVED`, `AI_PROPOSED`, `UNKNOWN`; confirmed `AI_PROPOSED` never enters `confirmed_requirements`).
  2. Blocking `UNKNOWN` detection (`shelf_load_N`, `deflection_limit_mm`) and `INCOMPLETE` engineering status before user confirmation.
  3. Multi-candidate exploration (`opt-1`, `opt-2`) isolated from immutable `HEAD` (`revision: 0, head: null`).
  4. Real parametric stepped 6-bay bookcase construction (14 panels `H0..H3`, `V10..V13`, `V20..V22`, `V30..V31`, 8-vertex stepped `BK`; 6 openings `B11..B31`) compiled via `profile-assembly.mjs` and verified via real OCCT WASM (`cad.mjs:artifacts('profile.design', ..., bored=true)` → `step_solids: 14`, STEP round-trip & drilled-volume checks).
  5. Real deterministic engineering checks (`engineering.shelf_beam` on all 6 bays + `engineering.floor_equilibrium` on 5 load cases) promoted from `INCOMPLETE` to `PASS` only after explicit user confirmation (`shelf_load_N: 100`, `deflection_limit_mm: 2.0`).
  6. Negative security/concurrency guards verified: `HUMAN_APPROVAL_REQUIRED`, `AI_SELF_APPROVAL_FORBIDDEN`, `IDEMPOTENCY_CONFLICT`, `STALE_REVISION`, `STALE_VISUAL_SELECTION`.
  7. Two-phase `propose_revision` → human-approved `commit_revision` R1 (`960 × 318 × 1077 mm`, `METSA_BIRCH_18`) + revision-bound `stepped_bay_beam` evidence + real `render_view` (`ProductVisualInterface` `i2p-visual-interface/1.0`, CPU Z-buffer PNG + live loopback workspace).
  8. Natural-language modification (`"把每格净高加到 350 mm，换成 21 mm 桦木多层板"`) → `assign_material(METSA_BIRCH_21)` + `update_parameter(bay_height_mm: 350)` → OCCT WASM re-check → R2 commit (`972 × 321 × 1134 mm`, `METSA_BIRCH_21`).
  9. Prior R1 evidence explicitly verified as `INVALIDATED_BY_NEW_REVISION` (`['evidence','picks','drawings','approval']`), fresh R2 evidence recorded, and `store.mjs` `i2p-snapshot-audit/1` passed across both revisions.
  10. Cold-start reopen with a fresh `createRuntime()` + `deriveLivingProductState()` matched `state_digest` bit-for-bit across all 13 `LivingProductState` fields.

### B. Live Browser Verification — Phase 1 Stepped 6-Bay Bookcase (PASSED)

- **Dev-vs-Delivery Finding Caught & Fixed**: Running `web.mjs` directly from the source tree returned `409 Conflict` on `three.module.js` / `OrbitControls.js` because `viewer.json` exists only in `dist/` after build. Updated `packages/ai-native/tools.mjs:ensureLiveWorkspaceUrl()` to prefer `dist/image2product-plugin/skills/image2product/scripts/native/web.mjs` when `dist/.../viewer.json` is present.
- **Host-Verified Origin**: `http://127.0.0.1:57474` (zero blocked origins).
- **HTTP & Console Hygiene**: 9/9 requests returned `200 OK` (`/`, `workspace.js`, `three.module.js`, `OrbitControls.js`, `three.core.js`, `GET /projects`, `POST /state`, `POST /mesh`, `POST /observe`); 0 console errors, 0 CSP violations.
- **Visual & Interactive Verification**:
  - Visually confirmed the real **3-2-1 stepped staircase 6-bay bookcase** (`972 × 321 × 1134 mm`, 14 parts `H0..H3, V10..V13, V20..V22, V30..V31, BK`, all 6 bays `296 × 350 mm`) rendered in solid 3D shading on `<canvas>` (`582 × 563 px`).
  - Clicked directly on the rendered 3D bookcase: selection changed from `H0` to stepped back panel **`BK`** (`图页 1, 2, 3, 17, 18, 20, 21, 23, 24, 25, 26 · BK · 972 × 21 × 1134 mm · METSA_BIRCH_21`, `板件起点 Y = 300`) with green emissive highlight.
  - Clicked `比较` against `R1`: displayed exact delta **`Δ XYZ 12 × 3 × 57 mm`** (`960→972`, `318→321`, `1077→1134`) with zero errors.

---

## 3. Baseline Live Browser Workspace & WebGL Verification (PASSED — Legacy Three.js Viewport)

Because the repository contains **zero automated browser / DOM / WebGL tests**, a live local loopback workspace server (`native/web.mjs`) was started against an isolated temporary `I2P_HOME` containing a real 2-revision panel bookcase (`R1`: default `panel.analyze`, `R2`: `width_mm: 900`) and verified in an actual browser session:

- **Host-Verified Origin**: `http://127.0.0.1:63634` (zero blocked origins).
- **HTTP & Console Hygiene**: 9/9 requests returned HTTP `200 OK` (`/`, `workspace.js`, `three.module.js`, `OrbitControls.js`, `three.core.js`, `GET /projects`, `POST /state`, `POST /mesh`, `POST /observe`). Zero browser console errors, zero JS exceptions, and zero CSP violations.
- **3D Rendering Verification**:
  - Single `<canvas>` (`582 × 563 px`) rendered a perspective-projected, solid-shaded 3D 3-tier bookcase with directional/hemisphere lighting (confirming active Three.js WebGL rendering rather than the Canvas 2D wireframe fallback).
  - *Recorded limitation*: Direct `page.evaluate(() => canvas.getContext('webgl2'))` inspection was unavailable inside the browser sandbox, so the low-level WebGL 2 context string was not queried via eval; active Three.js r187 `THREE.WebGLRenderer` (which creates WebGL 2 by default) was confirmed visually and via asset loading.
- **Interactive Picking Verification**: Clicking the right side panel on the 3D canvas selected part `S02` (updating `#part` from `S01` to `S02`, updating detail summary to `S02 · 18 × 395 × 800 mm · MDF`, and moving the green emissive highlight from left panel `S01` to right panel `S02`).
- **Revision Compare Verification**: Selecting `R1` in History and clicking `比较` (`POST /observe` `200 OK`) displayed `Δ XYZ -300 × 0 × 0 mm` inline next to `预览恢复` with zero errors.
- **Observed Visual/UX Baseline Gaps** (matches [ARCHITECTURE.md](ARCHITECTURE.md)):
  - Uniform clay `#c7aa84` shading without edge lines, CMF finishes, face/bore picking, or 3D ghost diff overlay during comparison.
  - Engineering blockers (`复核受阻 · 待处理 34`) render as plain scrollable text inside `#issue` with no click-to-3D-highlight or structured `DecisionRequest` surface.

---

## 4. Blocked, Outdated, and Unverified Checks

| Check / Category | Status | Reason / Missing Evidence |
|---|---|---|
| `scripts/check-baseline.mjs <oracle>` | **BLOCKED** | Requires external `<oracle-dir>` fixture (36 `<method>.json`) from sibling `I2P-Dev` (excluded from this VM copy per `../README-AI.md`). |
| `scripts/check-native.mjs <oracle>` | **BLOCKED** | Requires external `<oracle-dir>` (`36 <method>.json` + `mechanical.json`). |
| `scripts/check-panel-bindings.mjs <oracle>` | **BLOCKED** | Requires external `<oracle-dir>` (`panel-1200.json`, `panel-1300.json`). |
| `scripts/check-history.mjs <oracle>` | **BLOCKED** | Requires external `<oracle-dir>/old-project` historical fixture. |
| `scripts/check-offline.mjs <oracle> <report-dir>` | **BLOCKED** | Master release gate orchestrating the 4 oracle-dependent scripts above plus rollback installer comparison. |
| `scripts/verify-collaborative.py` | **OUTDATED (DO NOT USE)** | Legacy Python script asserting removed `i2p-project/1.0` fields (`proposal_mode`, `host_review`, `review_stage`). |
| Live host acceptance (WorkBuddy / Codex / Pi / DSH / Qwen / Doubao) | **NOT EXECUTED** | Requires clean live host sessions outside automated offline scripts. |

---

## 5. Recommended Regression Command Sequence for Future Changes

Before committing any code change on an R&D branch (on Windows PowerShell with Node 24+ and Git on `PATH`):

```powershell
$env:PATH = "C:\Program Files\nodejs;C:\Program Files\Git\cmd;$env:PATH"
npm run version:check
node scripts/sync-dsh-skill.mjs --check
npm run verify
node scripts/check-ai-native-phase1.mjs
node scripts/check-solids.mjs
node scripts/check-stdio.mjs
node scripts/check-pdf.mjs "$env:TEMP\i2p-check\pdf"
node scripts/check-book.mjs "$env:TEMP\i2p-check\book"
node scripts/check-proof-session.mjs "$env:TEMP\i2p-check\book"
node scripts/check-workspace-draft.mjs "$env:TEMP\i2p-check\book"
node scripts/check-workspace-draft.mjs "$env:TEMP\i2p-check\book" casework
node scripts/check-workspace-draft.mjs "$env:TEMP\i2p-check\book" profiles
node scripts/check-install.mjs
```

Once Phase 2 (Native WebGL 2 Renderer) begins, add an automated headless WebGL 2 browser check script to this standard regression gate so DOM, WebGL 2 context creation, semantic picking, and visual regression are verified automatically.
