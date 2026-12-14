# G18 process planning and manufacturability

The offline `i2p.dfm` provider generates a proposed operation graph for one product. It screens declared machine, tool and setup combinations and estimates costs where rates exist. It cannot run equipment, write a revision, generate CAM, qualify a physical process or release production.

| Tool | Inputs | Decision |
| --- | --- | --- |
| `i2p_process_catalog` | Empty object | Inspect the supported forms, operations, feature fields and required profile ranges. |
| `i2p_process_plan` | G17 inputs and digest, or sourced parts | Review blank dimensions, generated steps, part routes, precedence, assumptions and missing evidence. |
| `i2p_process_check` | Same study, route digest and resource profiles | Compare options, diagnose conflicts and review estimates. |

Use the [reviewed cabinet process](MANUFACTURING-PROCESS-PLANNING.md) for reviewed Product IR, independently verified cutting plans, workholding, signed machine axes, dowel features and planar fixtures. G18 neither replaces that intake nor makes a concept eligible for it. Sheet nesting, toolpaths, full solid interference, fixture collisions, joining parameters, forming developments, physical assembly motion, live equipment state and actual inspections remain outside this screen.

## Build a study

Choose exactly one route.

- For [G17](SUPPLY.md), place the original supply BOM arguments under `bom` and its returned `bom_sha256` beside it. Repeat the catalog digest, original records, offers and bindings. For a G16 selection, keep any component checkpoint inside bom. Put archived run_id and source_binding_sha256 only at the root of each tool call. The adapter rebuilds geometry and inventory, rechecks any existing receipt and rejects changed inputs. It never accepts arbitrary report data or paths.
- For an independent study declare 1–128 `parts`. Each needs an inventory id, material_id, form, ordered size_mm and source. Supply assembly_mm for multiple parts. Part and material IDs use 1–60 ASCII letters, digits, underscores or hyphens, starting with a letter or digit. Use reviewed flat blanks for textile pieces and sheet development. Any supplied envelope uses three positive millimetre dimensions in the declared orientation.

G17 rigid material families map to panel, block, sheet_metal or section. FOAM, FABRIC and FINISH map to foam, fabric and coating. Other rigid families or unresolved bindings need review. Cabinet axes follow finished U, V and thickness. Component axes start in XYZ order and a panel gauge moves to the last position. Confirm orientation, especially where dimensions repeat. Wrapped layers and undeveloped fabric envelopes remain INCOMPLETE. Curved members receive a contour operation where applicable. Check actual surface access independently.

### Part operations

The [shared catalog](https://github.com/ForeverThinking-Owl/Image2Project-Core/blob/main/engine/domain/src/i2p_domain/process_catalog.json) defines seven stock forms and sixteen operation kinds. Preparation follows the declared form. A standard part or hardware line produces one install operation with its original quantity and associations. Part inspection precedes joining and accessory installation. Assembly and final inspection follow the component routes. An inspection step represents planned work only.

- Optional `bands` maps rectangular panel IDs to four nonnegative additive thicknesses uMin, uMax, vMin and vMax, each at most 20 mm. The registered manufacturing.panel_blank operation derives substrate U and V. Positive builds add one step per edge. An omitted panel shows NO_COMPENSATION_ASSUMED. Review the original G17 finished-area estimate separately from exact stock consumption.
- Optional `features` contains up to 256 declarations with a unique id, kind, part_id, source and values. Local operations follow input order before banding. Joins run after part inspections, in declaration order for shared parts. No holes, hidden connections or seams are inferred from an image or a hardware label.
- Optional `tolerances_mm` maps operation IDs to maximum permitted absolute errors. Optional `precedence` adds ordered pairs of existing operation IDs. Discover IDs with an initial plan. Regenerate after editing. A cycle returns FAIL with an empty order. A route admits up to 512 steps.
- Read `order` for one deterministic topological order, `by_part` for the participating operations, and `operations` for dimensions, quantities, materials and predecessors. Shared operations appear in several part routes and are costed once.

| Feature | Values | Static scope |
| --- | --- | --- |
| DRILL | u_mm, v_mm, diameter_mm, depth_mm | Center from the blank minimum corner on a single normal face. Check depth and boundary. Intersecting hole projections need review. |
| MILL | u_mm, v_mm, width_mm, length_mm, depth_mm, radius_mm | Minimum corner, U width and V length of a rounded rectangular pocket. Check containment, depth, radius and end mill diameter. |
| BEND | length_mm, radius_mm, angle_deg | Axis-aligned span within the longest flat side and angle up to 180 degrees. Forming allowance and springback remain external. |
| WELD or SEW | length_mm | Also give a distinct mate_id and the joint work envelope span_mm outside values. Confirm both stock forms and materials. |
| FINISH | Empty values object | A declared finishing step with separate suitability and inspection review. |

## Check a route

Call `i2p_process_check` with the plan inputs under `study`, the exact `route_sha256` and up to 96 `profiles`. Move archived bindings to the tool root. Profiles can change independently of the route. The check digest covers the actual resource comparison. Replanning is required after changes to geometry, inventory, features or dependencies.

Each profile declares id, kind, machine, tool, setup, source, material_ids and capacity_mm. Identify one concrete tooling and setup combination per profile. Include all participating materials and the accessory record ID for installation. Optional minimum_mm and capacity_mm use ordered extents without automatic rotation. Provide `limits` as inclusive [minimum, maximum] pairs for every field listed by the catalog for that operation. For example a fixed drill diameter uses two equal endpoints. Milling needs cutter_mm. Supply a positive error_mm when the operation has an error limit. These are caller declarations. An identifier alone cannot establish capability.

Each trial reports MATCH, FAIL or INCOMPLETE. Read failed and missing fields alongside the step and profile. At most 4,096 same-kind comparisons are allowed. A locked profile in `assignments` maps an operation ID to a profile ID. A failed lock remains visible in the result even if another candidate matches. Inspect assignment_review, then explicitly change the assignment and recheck. Otherwise the check prefers the least expensive priced match, then lexical profile ID. Unpriced profiles cannot undercut known prices. This comparison does not optimize shared setups or scheduling.

Overall FAIL identifies a declared conflict, INCOMPLETE identifies unresolved inputs and REVIEW marks a candidate within the stated checks. Examine upstream gaps, role changes and unverified materials separately. Update the G17 selection for substitution, revisit the G16 pool for construction conflicts or revise the process study. No design edit happens automatically.

### Cost accounting

For a profile rate give currency and nonnegative decimal strings for setup_min, minutes_per_unit, rate_per_min and extras_per_unit. Allow at most eight fractional places. Each operation incurs one setup plus quantity times the declared cycle minutes. Its cost is total minutes times rate plus quantity times extras. Installation and assembly share a category. Inspection and processing remain separate.

Give `costing` with currency, source and waste_cost. Standalone studies may also declare material_cost. G17 studies keep the original pack subtotal and currency. Use incremental waste only and avoid counting purchased pack excess twice. Include any unlisted consumables in the explicit costing assumptions. Missing prices or currency conflicts leave work unpriced. The combined total stays null until all costs are available and the listed route reaches REVIEW. Displayed minutes are summed estimates, independent of parallel execution and shop calendars.

## Minimal independent example

Run this from the repository root with synthetic declarations for a rectangular part. The second call requests a gap report before any equipment profiles have been supplied.

```sh
python3 - <<'PY'
import json, subprocess
def call(name, data):
    cmd = ["node", "skills/image2project/scripts/image2project.mjs", "call", "i2p_process_"+name, "--input", "-"]
    return json.loads(subprocess.check_output(cmd, text=True, input=json.dumps(data)))
part = dict(id="side", material_id="board", form="panel", size_mm=[400, 800, 18], source="Illustrative drawing")
study = dict(parts=[part], bands={"side": dict(uMin=1, uMax=1, vMin=0, vMax=0)})
plan = call("plan", study)
print(plan["parts"][0]["blank_mm"], plan["order"])
result = call("check", dict(study=study, route_sha256=plan["route_sha256"], profiles=[]))
print(result["status"], result["resource_counts"])
PY
```
