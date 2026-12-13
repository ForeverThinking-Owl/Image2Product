# Integrated multi-stock nesting and fixture constraints

This document defines the combined handoff from the reviewed cutting-optimization artifact into the manufacturing process route. It covers two deliberately bounded capabilities:

1. independently re-verify a multi-stock guillotine plan against the current Product IR-derived panel blanks and machine stock declaration;
2. screen source-declared planar clamp/support footprints against sheet cutting corridors and panel feature access.

It does not generate CAM/G-code, execute equipment or certify 3D workholding safety.

## 1. Two-stage artifact flow

First create and import `cabinet_cutting_optimization_json`. The accepted engineering report contains a `cutting_plan` with:

- `stock_options`: original externally reviewed stock/remnant declarations;
- `pieces`: optimizer-derived core-board pieces;
- `sheets`: selected sheet IDs, stock IDs and recursive guillotine trees;
- `cut_sequence`: full-length U/V kerf corridors;
- `candidate_remnants`: planning envelopes requiring physical remeasurement;
- `report`: independent per-stock/material utilization and declared incremental cost.

Then prepare `cabinet_manufacturing_process_json`. Its top-level fields are:

- `schema_version`, `revision_sha256`, `units`, `scenario_authority`, `review`;
- `panel_process_specs`, `stock_options`;
- `cutting_plan`: exactly `stock_options`, `sheets_json`, `currency_code`; `stock_options` and `currency_code` are copied from the accepted cutting report, while `sheets_json` is a bounded JSON-encoded string containing the accepted `sheets` array. The nested string preserves numeric cut-tree coordinates while the outer process JSON requires decimal strings.
- `fixture_plan`: exactly `sheet_fixtures` and `panel_fixtures`;
- `machine_profiles`, `tools`, `setups`, `operations`.

The process validator does not trust the earlier utilization report. It derives each expected blank again from the current Product IR and reviewed panel process rules, rebuilds the piece inventory, normalizes the original stock declarations, parses the bounded `sheets_json` string with duplicate-key rejection, and calls the independent `manufacturing.nesting_verify` implementation over the supplied sheet trees. It checks that every panel occurs once, each placement uses the process-declared stock, and the stock dimensions, kerf and grain match the machine-process stock profile. The integrated process route does not rerun the heuristic optimizer: it consumes and verifies the reviewed plan.

The process stock options and cutting stock options have related but distinct roles. The former supplies the process machine's declared dimensions, usable region, kerf and grain. The latter preserves the nesting optimizer's sheet availability, cost, trim, remnant and grain contract. Their stock IDs, dimensions, kerf and grain must agree.

## 2. Sheet fixture plan

`fixture_plan.sheet_fixtures` is a list with one record for every used sheet:

```json
{
  "sheet_id": "1",
  "stock_id": "MDF18-2440",
  "fixtures": [
    {
      "fixture_id": "sheet-clamp-left",
      "kind": "CLAMP",
      "footprint": {
        "u_min_mm": "0",
        "u_max_mm": "70",
        "v_min_mm": "0",
        "v_max_mm": "80"
      },
      "clearance_mm": "8",
      "source_locator": "actual fixture drawing or measured setup record",
      "applicability": "declared top-plane footprint in stock U/V coordinates"
    },
    {
      "fixture_id": "sheet-support-left",
      "kind": "SUPPORT",
      "footprint": {
        "u_min_mm": "0",
        "u_max_mm": "100",
        "v_min_mm": "100",
        "v_max_mm": "180"
      },
      "clearance_mm": "5",
      "source_locator": "actual support drawing or measured setup record",
      "applicability": "declared support footprint in stock U/V coordinates"
    }
  ]
}
```

The example is schema illustration only, not a recommended clamp arrangement. Each used sheet must declare at least one CLAMP and one SUPPORT. Every fixture rectangle must be within the gross sheet bounds. Footprint coordinates and clearances are nonnegative decimal strings in millimetres. The validator expands each fixture footprint by its declared clearance.

For each nested panel placement, a clamp or support fixture whose expanded footprint overlaps the panel rectangle returns `CLAMP_OVERLAPS_NESTED_PANEL` when the fixture is a clamp. For each verified guillotine cut, both clamp and support footprints are tested against the full-length kerf corridor. An overlap returns `FIXTURE_BLOCKS_GUILLOTINE_CUT`.

## 3. Panel fixture plan

`fixture_plan.panel_fixtures` is a list with one record per panel:

```json
{
  "part_id": "side-left",
  "panel_u_mm": "720",
  "panel_v_mm": "350",
  "fixtures": [
    {
      "fixture_id": "side-left-clamp-1",
      "kind": "CLAMP",
      "footprint": {
        "u_min_mm": "0",
        "u_max_mm": "40",
        "v_min_mm": "0",
        "v_max_mm": "40"
      },
      "clearance_mm": "8",
      "source_locator": "actual clamp drawing or measured setup record",
      "applicability": "declared panel-local U/V footprint on the drilling face"
    },
    {
      "fixture_id": "side-left-support-1",
      "kind": "SUPPORT",
      "footprint": {
        "u_min_mm": "0",
        "u_max_mm": "80",
        "v_min_mm": "100",
        "v_max_mm": "180"
      },
      "clearance_mm": "5",
      "source_locator": "actual support drawing or measured setup record",
      "applicability": "declared panel-local U/V support footprint"
    }
  ]
}
```

Each panel must declare at least one CLAMP and one SUPPORT footprint. Coordinates are panel-local U/V coordinates in mm. Footprints must lie within the panel bounds. For each reviewed dowel hole, the checker compares the nominal drill access circle (hole radius plus declared fixture clearance) against every clamp and support rectangle. A positive-area intersection returns `FIXTURE_BLOCKS_DRILL_ACCESS`.

For each edge-band feature, the checker constructs the corresponding rectangular edge strip from the reviewed panel dimensions and band thickness, then checks that strip against panel fixture footprints. An overlap returns `FIXTURE_BLOCKS_EDGE_BANDING_ACCESS`.

## 4. Registered algorithms

- `manufacturing.nesting_optimize`: six deterministic multi-start greedy piece orderings, multi-stock/remnant choice, grain/rotation, kerf/trim, inventory, incremental cost and candidate offcut accounting.
- `manufacturing.nesting_verify`: reconstructs the guillotine trees and independently verifies exact piece inventory, placement dimensions, material/thickness, grain, stock availability, area accounting, cut sequence and candidate remnants.
- `manufacturing.process_route_check`: operation DAG, machine/tool/setup and declared capability-envelope checks.
- `manufacturing.fixture_access_check`: planar clamp/support exclusion against verified cut corridors, nested blanks, edge-band strips and drill circles.

A feasible nesting plan is bounded-heuristic, not a globally optimal solution. A candidate remnant is not stock until physically inspected and remeasured.

## 5. Result semantics and limitations

The integrated process report includes the independently reconstructed cutting report, per-piece sheet/stock/rectangle/orientation placements, cut sequence, candidate remnants, planar fixture-access results, machine/tool/setup checks and process operation order.

- `PASS`: represented cut, process and planar fixture checks passed within their declared model.
- `FAIL`: a represented geometric overlap, invalid cut tree, stock mismatch, machine limit violation or process precedence violation.
- `INCOMPLETE`: required cutting inventory, fixture group, source or process operation is missing.

The fixture checker is a static 2D exclusion screen. It does not check 3D clamp bodies, tool-holder swept volumes, fixture height, collision from below/above, clamp force, friction, vacuum integrity, panel deflection, support stiffness, edge-bander feed/pressure-roller restraint, saw carriage/guard envelopes, operator reach or guarding. It does not establish that a fixture can physically hold the stock. The result is not a machine setup sheet or permission to operate equipment.

The cutting optimizer remains a rectangular full-length guillotine heuristic. The generated sequence is a geometric parent-before-child cut order, not a machine-specific saw program. Blade entry/exit, carriage sequencing, clamp repositioning, panel turning, lift/handling and machine postprocessor validation remain outside scope.

## 6. Verification

The independent nesting verifier is now used by the manufacturing process intake, rather than merely trusting a previously accepted cutting report. The fixture checker uses the verifier's actual piece placements and reconstructed cut corridors. The integration is source- and revision-bound through the existing external artifact job lifecycle.

The focused isolated tests previously exercised the nesting and process-route modules separately. The newly integrated cross-module path still requires combined installed-domain tests, real reviewed fixture layouts, full external receipt re-verification and physical shop validation. Do not describe this module as fully integrated or physically qualified until those checks have passed.
