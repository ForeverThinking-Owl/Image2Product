# Image2Product — Architecture

- **Repository Baseline**: `0.73.0-rc.1` · base commit `d9b551e` (`main`) · audited on branch `ai-native/bootstrap-audit`
- **Audit Date**: 2026-12-25
- **Reference Specifications**: Existing repository docs ([docs/PROJECT-STRUCTURE.md](docs/PROJECT-STRUCTURE.md), [docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md), [skills/image2product/references/workflow.md](skills/image2product/references/workflow.md)) and sibling v0.4 discussion package (`../I2P-v0.4/00-README.md` through `06-Open-Architecture-Decisions.md`).
- **Scope Rule**: This document strictly separates **verified current code** from **v0.3/v0.4 target architecture**. Target capabilities are never described as implemented.

---

## 1. Actual Implemented Architecture (`0.73.0-rc.1`)

Image2Product is currently a **host-driven, offline-capable Node.js (>=24) agent plugin** with a single tool composition root, an immutable content-addressed revision journal, a 36-method deterministic local calculation substrate, an isolated OCCT WebAssembly solid worker, vector PDF engineering-book verification, and a loopback Three.js web workspace.

```text
Host Agent (WorkBuddy / Codex / Pi / DSH / Qwen / Doubao / Claude)
  │  cli-json · mcp-stdio (JSON-RPC 2025-11-25..2024-11-05) · native (Pi / DSH)
  ▼
Composition Root: skills/image2product/scripts/runtime.mjs
  │  8 desktop tools (7 in software-mcp.mjs; excludes i2p_experience_capture)
  ├─ Stateless Compute: i2p_discover / i2p_compute
  │    └─ native/execute.mjs (worker_threads, 128 MB cap) -> native/dispatch.mjs (36 methods)
  │         └─ CAD jobs (cad.panel / cad.profile / profile.design)
  │              └─ native/cad.mjs -> native/solid.mjs -> native/solid-worker.mjs (OCCT WASM, 256 MB cap)
  ├─ Stateful Project Journal: i2p_project_start / i2p_project_continue / i2p_record / i2p_artifact
  │    ├─ native/store.mjs (i2p-open/1 project.json, hash-chain snapshotAudit, symlink/hardlink guards)
  │    ├─ native/journal.mjs (SQLite BEGIN IMMEDIATE writer lock, immutable history/<sha>/ snapshots,
  │    │    two-phase preview_sha256, evidence-<sha>/ DAG, shared-<sha>.json inbox)
  │    ├─ native/revision.mjs (3-way selective undo, scoped notes, authorization, check-identity pinning)
  │    ├─ Domain Builders: panel.mjs (i2p-product/2.0), casework.mjs, profile-assembly.mjs, profile-plan.mjs, pair.mjs
  │    ├─ Mesh Intake & Binding: import.mjs (GLB/OBJ/STL), source-binding.mjs (stock verification & locks)
  │    └─ Delivery & Verification: handoff.mjs -> book/pair-book/case-book/profile-book/sheet.mjs -> read-book.mjs (pdfjs + Skia)
  ├─ Read-Only Observation: i2p_observe -> native/observe.mjs (GLB reader, Möller-Trumbore raycast,
  │    2-point measure, section, CPU 640x640 software rasterizer, shared selection/request state)
  └─ Loopback Web Workspace: native/web.mjs (127.0.0.1, 48-hex secret prefix, strict CSP)
       └─ workspace.html + native/workspace.js + Three.js 0.187.0 (from viewer.json)
```

### Key Architectural Facts Verified in Source

1. **Single Composition Root**: CLI (`image2product.mjs`), stdio MCP (`mcp.mjs`, `software-mcp.mjs`), Pi (`platforms/pi/index.mjs`), and DSH (`platforms/dsh/index.js`) all route through `skills/image2product/scripts/runtime.mjs`.
2. **Strict Revision & Evidence Immutability**: Every revision lives in `.image2product/history/<sha256(manifest.json)>/`, linked via `previous`, with `project.json` holding `HEAD`. Edits invalidate `['evidence', 'picks', 'drawings', 'approval']`. Exclusive writes use `node:sqlite` (`BEGIN IMMEDIATE` on `writer.sqlite`).
3. **High-Rigor Exact Mathematics**: `dimensions.mjs` uses 24-decimal `BigInt` millimetre arithmetic; `mechanics.mjs`, `structure.mjs`, `assembly.mjs`, and `spatial.mjs` use exact arbitrary-precision `BigInt` rationals (`Fraction`) with zero floating-point drift on boundary and equilibrium checks.
4. **Double-Isolated OCCT WASM**: `solid-worker.mjs` loads `replicad-opencascadejs@1.2.1` inside an isolated `worker_threads` instance (`env: {}`, `execArgv: []`, 256 MB cap), exports STEP, re-reads STEP from virtual FS, and verifies solid count, volume, surface area, overlap, and pairwise interference.
5. **Independent PDF Self-Audit**: `read-book.mjs` independently inspects generated vector PDFs via `pdf-lib` and `pdfjs-dist`, verifies vector hole coordinates/contours/text against model specs, and raster-renders every page via `@napi-rs/canvas`.
6. **Current 3D Viewport Uses Three.js (Not Native WebGL 2)**: Active `workspace.html` + `workspace.js` renders via `THREE.WebGLRenderer` (`three@0.187.0`) with uniform `#c7aa84` clay material, CPU `THREE.Raycaster` part-name picking only, and a Canvas 2D wireframe fallback. Three.js is bundled twice (`viewer.json` 2.8 MB base64 + `offline/math.mjs` 1.4 MB raw `three.core.js` for `import.mjs`).
7. **Doc-vs-Code Drift Identified**: `docs/COLLABORATIVE-REVIEW.md` and `RELEASE.json` list legacy `i2p-project/1.0` contracts (`collaborative_review`, `host_review`, `design_target`, `i2p-project-intent/1.0`, `i2p-inspection/1.0`, SVG/DXF/CSV generators) that do not exist in the active Node codebase (`i2p-open/1`). `skills/image2product/references/workflow.md` matches the actual code.

---

## 2. Development-State vs. Delivery-State Architecture

| Layer | Paths / Artifacts | Tracked in Git? | Role & Relationship |
|---|---|---|---|
| **Development Sources** | `skills/image2product/**`, `platforms/**`, `scripts/**`, root manifests (`package.json`, `RELEASE.json`, `VERSION`, `plugin.json`, `mcp.json`, etc.) | **Yes** (127 tracked files) | Authoritative source code, 36-method catalog (`native/catalog.json`, 105.5 KB), 17-method lock metadata (`engineering/methods.json`, `knowledge.json`), domain catalogs (`i2p_domain/`), and host adapters. |
| **Synced Host Artifacts** | `platforms/dsh/skill/image2product.md` (23.8 KB) | **Yes** (generated from `SKILL.md` + `workflow.md` via `scripts/sync-dsh-skill.mjs`) | Bundled DeepSeek Harness skill; verified in CI/checks via `node scripts/sync-dsh-skill.mjs --check`. |
| **Orphaned Legacy Viewer** | `scripts/studio.js` (29.4 KB), `scripts/studio.css` (7.1 KB) | **Yes** (unreferenced) | Legacy standalone single-file HTML viewer (expected inline `<script id="i2p-data">`, base64 Three.js, base64 wood grain PNG, procedural IBL, explode/motion playback). **Zero references** in active build or runtime. |
| **Pinned Build Assets** | `node_modules/{three, replicad-opencascadejs, @napi-rs/canvas, @fontsource/noto-sans-sc, pdf-lib, @pdf-lib/fontkit, pdfjs-dist}` | **No** (`node_modules/` gitignored; versions locked in `package-lock.json` & `desktop.lock.json`) | Packaged offline by `scripts/viewer.mjs` (`viewer.json` 2.8 MB, SHA-256 locked in `desktop.lock.json`) and `scripts/offline-assets.mjs` (`skia.win32-x64-msvc.node` 27.1 MB, `replicad_single.wasm` 22.4 MB, `icudtl.dat` 10.6 MB, `fonts.json` 6.1 MB, `math.mjs` 1.4 MB, PDF/font libs). |
| **Runtime Adapter Packages** | `dist/{image2product-plugin, image2product-skill, dsh-image2product, image2product-doubao}`, `dist/BUILD.json` | **No** (`dist/` gitignored) | Built by `scripts/build.mjs` (`package.mjs` + `release.mjs`) and verified against closed allowlist in `scripts/client-files.mjs`. First three packages are ~72.65 MB each; Doubao is 0.03 MB thin CLI connector. |
| **Offline Self-Contained Installer** | `dist/Image2Product-G44.mjs` (101.7 MB) | **No** (`dist/` gitignored) | Generated by `scripts/desktop.mjs`. Deduplicates `image2product-plugin` and `dsh-image2product` by SHA-256 into base64 blobs for offline Node 24+ installation. |
| **Private Release Archives** | `build/private/<platform>-<arch>/<manifest_sha>/*.zip` | **No** (`build/` gitignored) | Deterministic ZIP archives built/verified by `scripts/package-local.mjs`. |
| **Single-File HTML Offline Delivery** | Active `workspace.html` (5 KB) served by `web.mjs`; per-revision `preview.html` (~120 B stub) | Source tracked; per-revision generated outside repo | No bloated multi-megabyte HTML files exist in tracked source. Preserving offline single-file HTML delivery for future Living Product prototypes must keep dev sources modular (ES modules + typed binary/shader assets) and assemble offline HTML bundles only in build scripts. |

### Binary / Context Hygiene Findings

- **No HDRI, EXR, IBL, or embedded Base64 texture files** exist in tracked source.
- **No large float arrays** exist in tracked source; 3D geometry is generated dynamically at runtime (`outputs/model.glb`) outside the repository.
- Large generated blobs (`viewer.json`, `fonts.json`, `replicad_single.wasm`, `skia*.node`, `Image2Product-G44.mjs`) remain strictly outside Git in `node_modules/`, `dist/`, and `build/`.

---

## 4. Reusable Capability Inventory

### A. Industry-Agnostic Reusable Core (Keep & Wrap as v0.4 Capability Substrate)

- **Transport & Composition**: `runtime.mjs`, `mcp.mjs` (incl. 30 KB compaction + revision-stamped paging), `image2product.mjs`, `platforms/{pi,dsh,doubao}`.
- **Immutable State, Concurrency & Audit**: `store.mjs` (`i2p-open/1`, `snapshotAudit`, symlink/inode guards), `journal.mjs` (SQLite writer lock, content-addressed snapshots, evidence DAG, atomic staging), `revision.mjs` (3-way selective undo, scoped notes, authorization checks, check-identity pinning).
- **Sandboxed Execution**: `execute.mjs` + `compute-worker.mjs` (128 MB worker isolation), `solid.mjs` + `solid-worker.mjs` (256 MB OCCT WASM worker + STEP round-trip & interference validation), `dispatch.mjs` (SHA-256 receipt & `implementation_sha256` provenance framework).
- **Exact Rational Math, Mechanics & Spatial Geometry**:
  - `dimensions.mjs` (24-decimal `BigInt` mm math, `tolerance.linear_chain`, `interface_envelope`, `even_openings`, `centered_row`, `rounded_sweep`, `beam_sizing_ratios`)
  - `mechanics.mjs` (`Fraction`, `mechanics.beam`, `rigid_stability`, `floor_equilibrium`, `vertical_strength`)
  - `structure.mjs` (`mechanics.structural_load`, `mechanics.structural_stiffness` with exact equilibrium & energy identity)
  - `spatial.mjs` (`contact_graph`, `face_contacts`, `sweep_matrix`, `box_motion`)
  - `layout.mjs` (`geometry.member_layout`, `manufacturing.layered_assembly`)
  - `nesting.mjs` (`manufacturing.nesting_optimize`, `nesting_verify` — reusable for any 2D flat sheet material)
- **Mesh & Security Plumbing**: `observe.mjs` (GLB parser, Möller-Trumbore raycast, CPU software rasterizer for headless agent views), `web.mjs` (loopback secret-prefix HTTP server, strict CSP, Origin/Sec-Fetch-Site CSRF protection), `pdf-deps.mjs` + `read-book.mjs` (independent PDF vector/raster verifier).

### B. Semi-Coupled Modules (Generalize via Contract Adapters)

- `assembly.mjs`: Exact rational OBB SAT & swept-AABB math is general; schema hardcodes box `panels` and cardinal cylindrical pins/dowels.
- `joints.mjs`: Frame mapping & clearance validation pattern is general; limited to `dowel` and `mortise_tenon` on `z_min`/`z_max`.
- `source-binding.mjs`: Triangulation-independent mesh-to-analytical-stock verifier is valuable; limited to extruded `box`/`polygon` stock + through bores.
- `import.mjs`: Safe local GLB/OBJ/STL capture is reusable; replace `offline/math.mjs` (`three.core.js`, 1.4 MB) with a ~100-line native mat4/vec3/quat helper.
- `cad.mjs`: GLB packer & bounds hashing are reusable; extend binary GLB / geometry payload to include precomputed normals and stable semantic `part_id`/`face_ref`/`feature_id` attributes for WebGL 2 picking.
- `profile-plan.mjs:insertionPlan`: Reverse-peeling translation + tool-access envelope search is generalizable beyond wood dowel/screw boards.

### C. Panel-Furniture / Casework-Coupled Modules (Isolate Behind Domain Profile)

- `panel.mjs` (8 `panel.*` views, 2-side rectangular carcass)
- `casework.mjs` (`OPEN_CASEWORK`)
- `profile-assembly.mjs` (`PROFILE_ASSEMBLY`, `PROFILE_PROPOSAL`)
- `profile-plan.mjs` (`adaptOpening`, `selectSupply`)
- `pair.mjs`, `book.mjs`, `sheet.mjs`, `pair-book.mjs`, `case-book.mjs`, `profile-book.mjs`, `review.mjs` (hardcoded Chinese panel/plate PDF books)
- `i2p_domain/supply_catalog.json` (wood boards, dowels, wood screws, cabinet hinges)
- Furniture-specific branching inside `journal.mjs` and `handoff.mjs`

---
