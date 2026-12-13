# Materials, hardware and connections

Use this local study to compare several explicit plans for one [structure CAD candidate](STRUCTURE-CAD.md). The host gathers facts and identifies assumptions. The plugin checks coverage and dimensions. CadQuery checks actual solids. Everything stays at CONCEPT_ONLY with production release NONE and machine execution DISABLED. Existing cabinet and rotating shelf reviews remain separate.

## Start with a candidate

1. Keep the returned `preview_id`, `receipt_sha256` and original `run_id` when present. Pass these fields to `i2p_structure_process`. Omit `plan` to get NEED_PLAN, finished members, nominal contacts and a template. This request requires no new CAD execution.
2. Fill every member and ordered contact. Preserve each identifier. Submit the same fields with the completed `plan`. For CLI use `image2project call i2p_structure_process --input /absolute/path/study.json`. No caller-specified paths or scripts are accepted inside the request.
3. Resolve errors before continuing. REVISE_PLAN provides provisional stock, unresolved decisions and hardware reconciliation without files. READY_FOR_REVIEW includes a new study ID and receipt hash. Keep these independently of the saved files.
4. Call `i2p_structure_process_check` with the original candidate fields plus `study_id` and `study_sha256`. STUDY_FILES_VERIFIED confirms both snapshots, file hashes and current source binding. It does not rerun CAD, authenticate a supplier or approve engineering changes.

## Declare the plan

The following complete `plan` works with the round coffee table in the [CAD example](STRUCTURE-CAD.md#generate-a-candidate). All values are illustrative proposals. They carry no supplier or load qualification.

```json
{
  "members": {
    "top": {"material": "Wood24", "normal_axis": "z", "grain_axis": "none", "trim_mm": 3, "edges": {"perimeter": "B1"}},
    "base": {"material": "Wood28", "normal_axis": "z", "grain_axis": "none", "trim_mm": 3, "edges": {}},
    "column": {"material": "Rod140", "normal_axis": "z", "grain_axis": "none", "trim_mm": 3, "edges": {}}
  },
  "materials": {
    "Wood24": {"form": "PANEL", "grade": "Trial hardwood", "specification": "Study stock only", "source": "Illustrative design assumption only", "gauge_mm": 24.0, "density_kg_m3": 650},
    "Wood28": {"form": "PANEL", "grade": "Trial hardwood", "specification": "Study stock only", "source": "Illustrative design assumption only", "gauge_mm": 28.0, "density_kg_m3": 650},
    "Rod140": {"form": "ROUND_BAR", "grade": "Trial hardwood", "specification": "Study stock only", "source": "Illustrative design assumption only", "gauge_mm": 140.0, "density_kg_m3": 650}
  },
  "bands": {
    "B1": {"thickness_mm": 1, "width_mm": 40, "source": "Illustrative design assumption only", "specification": "Trial veneer"}
  },
  "hardware": {
    "D8": {"quantity": 4, "part_ids": ["top", "base", "column"], "spec": {"kind": "CYLINDRICAL_DOWEL", "source_locator": "Illustrative design assumption only", "applicability": "Study only", "compatible_material_codes": ["Rod140", "Wood24", "Wood28"], "diameter_mm": "8", "length_mm": "30", "min_embed_mm": "12", "min_axial_clearance_mm": "1", "min_edge_web_mm": "4", "min_bottom_web_mm": "4", "min_between_holes_mm": "5"}}
  },
  "contacts": [
    {"from": "top", "to": "column", "state": "DOWEL_ROW", "note": "Illustrative design assumption only", "hardware_item_id": "D8", "row_axis": "x", "count": 2, "pitch_mm": "60", "depth_from_mm": "16", "depth_to_mm": "16", "embed_from_mm": "15", "embed_to_mm": "15"},
    {"from": "base", "to": "column", "state": "DOWEL_ROW", "note": "Illustrative design assumption only", "hardware_item_id": "D8", "row_axis": "x", "count": 2, "pitch_mm": "60", "depth_from_mm": "16", "depth_to_mm": "16", "embed_from_mm": "15", "embed_to_mm": "15"}
  ]
}
```

Use unique catalog codes across all three catalogs. Each starts with a letter or digit and may contain ASCII letters, digits, underscores and hyphens up to 60 characters. Supply a source or explicitly label a trial assumption. Stock and edge dimensions are numbers in mm. Dowel and row lengths are positive decimal strings with up to eight fractional digits.

| Input | Interpretation |
| --- | --- |
| PANEL | Gauge matches the normal dimension. For a box choose x, y or z. Profile extrusions require z. Choose in-plane grain or none. Trim applies per side to the two in-plane dimensions. |
| ROUND_BAR | A vertical cylinder with gauge equal to diameter. Grain is z or none. Trim applies at each end. |
| Box edges | Local U and V follow the remaining positive axes in XYZ order. Map any subset of uMin, uMax, vMin, vMax to band codes. Apply V edges first and cover their ends with U edges. An empty map declares no bands. |
| Curved edges | Round and rounded panels accept one perimeter band. The radius decreases by the applied thickness. Length follows the outer profile. Bars and polygons require empty edges. Polygon blanks use the enclosing rectangle. |
| Hardware | Declare quantity and associated part IDs. Use the full dowel specification above or an inventory-only spec with exactly kind ACCESSORY, source_locator and description. Accessories produce no geometry and contribute no structural connections. |
| Contacts | Each original pair needs exactly one decision. NO_CONNECTOR and UNRESOLVED take only from, to, state and note. DOWEL_ROW requires all placement fields in the example. Rows center on the original rectangular interface. Each row supports 1 to 16 dowels with a study maximum of 64. |

## Interpret the results

For the example, the 950 mm top with a 1 mm perimeter band has a 948 mm core diameter. Adding 3 mm trim per side yields a 954 × 954 × 24 mm rough blank. The column needs a 374 mm bar length. Four dowels require eight blind holes.

Every dowel requires compatible declarations on both sides, matched total embedding, axial clearance, edge and bottom material and conservative hole separation. Hardware counts and part coverage must reconcile. The dowel graph must connect all members. A row entering through a band is unsupported. A rectangular contact may include empty space, so the CAD worker also intersects each enlarged hole envelope with the actual core, checks removed volume and reimports the STEP to compare placement, shell closure and shared volume.

Each successful study has a separate receipt beside the candidate collection under `structure-studies/<study_id>/`.

| Files | Review |
| --- | --- |
| plan.json, report.json | Declarations, source pin, core profiles and origins, edge totals, hardware allocation, hole pairs, constraints and CAD checks. |
| members.csv, bands.csv | Finished, trimmed core and oversize stock in XYZ, estimated net substrate mass from declared homogeneous density, nominal band lengths. |
| hardware.csv, holes.csv | Inventory and paired blind holes. XYZ positions use assembly axes in mm. Core positions subtract the core bounding-box minimum. Direction is the inward unit vector. |
| drilled-cores.step | Separate bored substrates at assembly positions. Excludes applied bands, connectors and accessories. The original finished assembly is unchanged. |

No allowances for kerf, nesting, splices, bending losses or tool paths are included. Verify supplier limits, tolerance, load, stability, joining sequence, machine access and physical samples separately. Never use these schedules as machine instructions.

Use both receipt pairs with [structure verification](STRUCTURE-VERIFICATION.md) for separate staged motion, tipping and conditional load-path checks.
