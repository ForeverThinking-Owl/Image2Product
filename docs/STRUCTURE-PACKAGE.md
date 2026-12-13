# Manufacturing review packages

Use this local workflow after a [process study](STRUCTURE-PROCESS.md). It produces a concept-level review archive for sheet and round-bar designs. It always retains HOLD, production release NONE and machine execution DISABLED. Existing reviewed cabinet cutting plans and rotating shelf jobs remain separate.

## Generate and check

1. Call `i2p_structure_package` with the original `preview_id`, `receipt_sha256`, `study_id`, `study_sha256` and `run_id` when present. Omit stock and scenario. NEED_STOCK lists the members and a template with the original material codes and gauges.
2. Submit those identifiers, completed `stock` and the original [verification scenario](STRUCTURE-VERIFICATION.md#example-scenario) with assembly and stability. Resistance is optional. Use MCP or `image2project call i2p_structure_package --input /absolute/path/request.json`. The tool replays the G3 design, checks the drilled STEP and reruns G4. No supplied verification status, custom path, script or approval flag is accepted. Use a local CadQuery environment with ezdxf in `I2P_CAD_PYTHON`.
3. Bad contracts are errors. REVISE_STOCK means the bounded search found no feasible arrangement and writes no package. This does not prove infeasibility. REVIEW_REQUIRED returns a separate ZIP, manifest, printable HTML page and receipt. Read all holds including failed and incomplete load cases. A package can document a failed design.
4. Keep `package_id` and `package_sha256` separately. Send these and the four parent identifiers with the original run ID, if applicable, to `i2p_structure_package_check`. PACKAGE_FILES_VERIFIED checks the current source, both complete parents, the receipt and all three output files. It does not rerun the analysis or release the design.

## Stock example

For the [round coffee table](STRUCTURE-PROCESS.md#declare-the-plan), use this `stock` field alongside the verification scenario. Values are illustrative assumptions. Enter actual supplier data and currency for procurement comparisons.

```json
{
  "currency_code": "CNY",
  "allow_rotate": {"top": true, "base": true},
  "options": [
    {"id": "SWood24", "material": "Wood24", "gauge_mm": 24, "u_mm": 2440, "v_mm": 1220, "kerf_mm": 3, "trim_mm": 5, "grain_axis": "U", "available": 3, "unit_cost": "300", "kind": "NEW_STOCK", "source": "Illustrative trial inventory and price only"},
    {"id": "SWood28", "material": "Wood28", "gauge_mm": 28, "u_mm": 2440, "v_mm": 1220, "kerf_mm": 3, "trim_mm": 5, "grain_axis": "U", "available": 3, "unit_cost": "300", "kind": "NEW_STOCK", "source": "Illustrative trial inventory and price only"},
    {"id": "SRod140", "material": "Rod140", "gauge_mm": 140, "u_mm": 3000, "v_mm": 140, "kerf_mm": 3, "trim_mm": 5, "grain_axis": "U", "available": 3, "unit_cost": "90", "kind": "NEW_STOCK", "source": "Illustrative trial inventory and price only"}
  ]
}
```

- Give 1 to 12 uniquely identified stock options. Each option must match a material and gauge. Supply an available count, source and unit cost as a decimal string. NEW_STOCK needs positive cost. A REMNANT represents one physical unit at zero incremental cost. The estimate covers stock used only. It excludes hardware, edge bands, finishes, labour and tax.
- Supply one explicit rotation decision per panel. The two positive in-plane axes in XYZ order define the unrotated blank. U is horizontal and V is vertical on stock. Grain may be U, V or NONE. Directional members require a declared stock direction. A square may need a quarter-turn for grain alignment. Curved and polygon parts consume their rectangular rough blanks.
- A ROUND_BAR uses U for length and V for diameter. Its grain is U. The planner represents it as a diameter-wide strip with no rotation or lateral trim, so every split is transverse. Use length for bar accounting. The rectangular area in the nesting report is a planning envelope, not physical cross-sectional area.
- All stock dimensions are numeric mm. Stock trim applies to each edge of the sheet or each end of the bar. It is additional to G3 member trim. Kerf applies to each split in the trimmed region. The registered bounded optimizer compares feasible plans by cost and waste. The verifier replays tree geometry, availability, grain, material, dimensions, kerf and coverage. A candidate offcut requires remeasurement. No global optimum is claimed.
- The G4 assembly search currently accepts 2 to 16 members and up to 64 dowels. The proposal stages each non-anchor member separately. Inspect the assembly report before attempting a physical trial.

## Read the archive

Each archive includes the following files. Review source labels, prices, assumptions and embedded design information before sharing.

| Files | Interpretation |
| --- | --- |
| index.html, manifest.json | Offline drawings, stock and verification overview. The manifest binds the parent receipts, checks, holds and SHA-256 of every other entry. The full ZIP is bound by the external package receipt. |
| assembly.step, drilled-cores.step | Finished G2 reference and separate drilled G3 substrates. Applied bands and hardware are absent from the drilled solids. |
| drawings/, drawing-index.csv | One 1:1 mm DXF per unbanded profile and a drawing for each face with blind holes. The index maps H numbers to original hole IDs. Each file is reopened and audited before packaging. |
| members.csv, bands.csv, holes.csv, hardware.csv | Pinned G3 schedules. Band lengths are net. Accessory quantities do not imply modeled geometry. |
| bom.csv, stock.csv | Stock units consumed, raw unit dimensions, specification sources, band and hardware quantities. Do not add the two stock cost columns together. |
| placements.csv, cuts.csv, offcuts.csv, nesting.json | Origin at stock lower left. Coordinates reference stock before trim. Cuts follow the tree within the trimmed region. Initial trim, profiling passes and final sizing are separate. |
| operations.csv | Proposed precedence from rough cutting to sizing, individual core bores, V then U bands, inspection and assembly review. CUT_BLANK and CUT_BAR reference a stock unit. Use cuts.csv for individual splits. |
| geometry.json, plan.json, report.json, stock.json, scenario.json, verification.json | Nominal geometry, G3 plan and checks, inventory, G4 scenario and recalculated findings. |

The CORE layer holds the nominal profile. DATUM shows reference extents only. BLIND circles locate entries and REVIEW contains notes. The two named drawing axes always increase right and up relative to the core bounding-box minimum. Opposite faces retain identical reference axes without mirroring. MIN enters along the positive normal and MAX along the negative normal. Use the hole table for depth. The HTML scales to the display.

These schedules are proposed feature dependencies. Machine capability, clamps, tooling, tolerances, cutting forces, physical assembly and safety qualification remain open. This route never emits G-code or runs machinery.

Use the [read-only manufacturing preflight](STRUCTURE-PREFLIGHT.md) for machine and tool declarations, fixture checks, sourced dowel lots, fit intervals and guarded first-article size comparisons. Keep the original package and every hold.
