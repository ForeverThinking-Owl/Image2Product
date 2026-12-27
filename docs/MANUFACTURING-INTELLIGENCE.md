# Image2Product — Manufacturing Intelligence Architecture (M1)

> **Scope & Provenance**: This tracked architecture document consolidates the confirmed engineering and architectural decisions implemented in **Manufacturing Intelligence M1** on branch `ai-native/bootstrap-audit`.  

---

## 1. Architectural Positioning (Radical Simplification)

Manufacturing Intelligence is **not** a standalone mold-CAD program and **not** an army of separate Manufacturing Agents. It is implemented as a horizontal deterministic capability slice integrated into the existing six core systems:

- **Knowledge Layer (`packages/ai-native/manufacturing-profiles.mjs`)**: Orthogonal `Product Domain Profiles` (`i2p-product-domain/1.0`) and `Manufacturing Process Profiles` (`i2p-manufacturing-process/1.0`) plus source-attributed `MATERIAL_PROCESSABILITY_CATALOG`.
- **OCCT WASM Reuse (`packages/ai-native/occt-manufacturing.mjs`, `occt-manufacturing-worker.mjs`)**: Isolated `worker_threads` reuse of the pinned `replicad-opencascadejs@1.2.1` module without recompiling WASM.
- **Deterministic DFM Engine (`packages/ai-native/dfm-engine.mjs`)**: Pure-JS Mesh-BVH + exact B-Rep normal/edge/section evaluators returning unified structured `i2p-dfm-result/1.0` records.
- **Per-Check Evidence & Selective Invalidation (`packages/ai-native/dfm-evidence.mjs`)**: Independent per-`(part_id, check_id)` evidence slots under `.image2product/ai-native/dfm-evidence/` with channel-decomposed dependency keys (no single linear global DFM state machine).
- **Unified Agent Tool Surface (`packages/ai-native/runtime.mjs`, `mcp-server.mjs`)**: Integrated directly into the shared source tool registry (`inspect_product_capabilities`, `assign_material`, `inspect_part`, `run_engineering_check`, `get_product_state`) without creating duplicate manufacturing tool interfaces.

### Legacy `process_catalog.json` Audit

Repository-wide reference audit confirmed that `skills/image2product/scripts/i2p_domain/process_catalog.json` (`i2p-process/1.0`) has **zero active runtime imports** (only documentation references). It is intentionally preserved untouched under `skills/` to keep the frozen `0.73.0-rc.1` distribution allowlist (`npm run verify`) green while `packages/ai-native/manufacturing-profiles.mjs` serves as the live AI-Native M1 Process Profile catalog.

---

## 2. Orthogonal Product Domain × Manufacturing Process Model

- **M × N Decoupling**: One product can mix multiple manufacturing processes across its parts (e.g., an acoustic enclosure combining an `injection_molding` shell, a `cnc_machining` aluminum dial, and a `sheet_metal` internal bracket). One manufacturing process applies across many product domains.
- **Part-Level Declaration (`i2p-part-manufacturing/1.0`)**: Every part declares `part_id`, `product_id`, `revision_id`, `material_id`, `process_id`, `geometry_ref`, `dimensional_constraints`, and `manufacturing_constraints`.
- **Strict Honesty on Missing Inputs**: Whenever required material or process inputs (`material_id`, `pull_direction`, `extrusion_axis`, etc.) are absent or uncatalogued, checks deterministically return `status: "UNKNOWN"` with explicit `missing_parameters` rather than guessing defaults.

### Supported Process Profiles in M1

| Process Profile | M1 Status | Deterministic / Empirical Checks Implemented |
|---|---|---|
| `injection_molding` | **Implemented (M1)** | `wall_thickness`, `draft_angle`, `undercut`, `parting_line`, `core_cavity_feasibility`, `rib_boss_geometry`, `sink_mark_risk` (empirical), `ejection_feasibility`; optional unverified `gate_cooling_weld_advisory` |
| `cnc_machining` | **Implemented (M1)** | `tool_accessibility`, `internal_corner_radius`, `machining_direction_candidates`, `deep_pocket_slender_feature` |
| `sheet_metal` | **Implemented (M1)** | `sheet_thickness`, `bend_radius`, `bend_interference`, `flat_pattern_unfold` |
| `additive_manufacturing` | **Implemented (M1)** | `min_wall_thickness`, `overhang_angle`, `support_requirement`, `print_orientation_candidates` |
| `woodworking_panel` | **Reused Existing Engine** | `dfm.wood.panel_engineering` directly wrapping existing `profile-assembly.mjs` / `dispatch.mjs` / `supply_catalog.json` checks |
| `aluminum_extrusion` | **Implemented (M1)** | `section_continuity` (OCCT `BRepAlgoAPI_Section`), `wall_thickness_variation`, `profile_complexity` |
| `die_casting` | **Profile & Extension Hook** | Registered profile + `ADC12` material baseline + `dfm.dc.extension_interface` (full die casting checks deferred beyond M1) |

---

## 3. Verified OCCT WASM Runtime Bindings (`replicad-opencascadejs@1.2.1`)

All 8 target OCCT classes were runtime-verified via live execution in `occt-manufacturing-worker.mjs` (`probeOcctManufacturingApi()`):

| OCCT API | Runtime Verified | Verified JS/WASM Invocation Detail |
|---|---|---|
| `BRepAdaptor_Surface` | **YES** | `new oc.BRepAdaptor_Surface(face, true)` + `D1(u,v,p,du,dv)` cross product multiplied by `TopAbs_Orientation` sign; `GetType()`, `Cylinder()`, `Cone()`. |
| `BRepOffsetAPI_DraftAngle` | **YES** | `new oc.BRepOffsetAPI_DraftAngle(shape)` + `Add(face, gp_Dir, rad, gp_Pln, true)` + `Build(progress)`. |
| `BRepOffsetAPI_MakeThickSolid` | **YES** | **`TopTools_ListOfShape` is NOT exported in JS bindings**; must instantiate `new oc.NCollection_List_TopoDS_Shape()` and pass to `MakeThickSolidByJoin(...)`. |
| `BRepFilletAPI_MakeFillet` | **YES** | `new oc.BRepFilletAPI_MakeFillet(shape, ChFi3d_Rational)` + `Add(radius, edge)` + `Build(progress)`. |
| `BRepFilletAPI_MakeChamfer` | **YES** | `new oc.BRepFilletAPI_MakeChamfer(shape)` + `Add(dist, edge)` + `Build(progress)`. |
| `BRepAlgoAPI_Splitter` | **YES** | Uses `new oc.NCollection_List_TopoDS_Shape()` for `SetArguments` and `SetTools` + `Build(progress)`. |
| `BRepAlgoAPI_Cut` | **YES** | `new oc.BRepAlgoAPI_Cut(base, tool).Shape()`. |
| `BRepAlgoAPI_Section` | **YES** | `new oc.BRepAlgoAPI_Section(shape, gp_Pln, true).Shape()`. |

Because `IntCurvesFace_ShapeIntersector` and `BRepLProp_SLProps` are absent from the pinned WASM bundle, ray/sphere wall thickness, bidirectional undercut shadowing, and CNC line-of-sight accessibility run in a deterministic pure-JS `MeshBVH` kernel over OCCT-triangulated B-Rep faces without recompiling WASM.

---

## 4. Unified DFM Result Contract & 6-Level Authenticity Separation

Every DFM check outputs `i2p-dfm-result/1.0` containing all 14 mandatory fields: `check_id`, `product_id`, `revision_id`, `part_id`, `process_id`, `status` (`PASS | FAIL | WARNING | UNKNOWN | NOT_APPLICABLE`), `severity`, `measured_value`, `expected_range`, `assumptions`, `method`, `limitations`, `source`, and content-addressed `evidence_ref`.

### Authenticity Ladder & Hard Boundaries

1. `DFM_SUGGESTED` — Empirical rules, sink-mark heuristics, ejection/gate/cooling advisories.
2. `GEOMETRY_CHECKED` — Deterministic OCCT B-Rep and Mesh-BVH geometric checks bound to `revision_id` and `geometry_ref`.
3. `SIMULATED` — External authorized CAE physics simulation (Moldflow / Moldex3D / OpenFOAM). **Never claimed by M1 local checks.**
4. `TOOLING_DESIGNED` — Human-reviewed mold/tooling engineering assembly. **Out of M1 scope.**
5. `TRIAL_VALIDATED` — Real physical mold trial (T0/T1/T2) + CMM measurement. **Out of M1 scope.**
6. `PRODUCTION_VALIDATED` — Continuous production capability / human release (`production_release` remains `'NONE'`).

---

## 5. Independent Per-Check Evidence & Selective Invalidation

- No single global DFM state machine exists. Each check is saved independently as `.image2product/ai-native/dfm-evidence/<part_id>--<check_id>.json`.
- Each slot records `dependency_keys` and exact `bound_inputs` (e.g., `dfm.im.undercut` depends on `['geometry_sha256', 'pull_direction']`, while `dfm.im.wall_thickness` depends on `['geometry_sha256', 'material_id', 'process_id']`).
- Changing `material_id` (e.g., `ABS -> PP`) invalidates material-dependent checks (`wall_thickness`, `rib_boss_geometry`, `sink_mark_risk`) while leaving pure-geometry checks (`undercut`, `parting_line`, `ejection_feasibility`) `VALID`.
- Editing Part A's geometry invalidates only Part A's evidence while Part B's evidence remains `VALID`.

## Evidence scope

An explicit `geometry_spec` creates an independent study. Its records are separated from the design and cannot certify a production release. For a committed STEP, use the member order in the revision geometry report and verify the exact STEP hash, solid count, index and volume. A change that makes a binding uncertain requires rechecking.
