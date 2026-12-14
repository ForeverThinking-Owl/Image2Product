# Nominal cabinet connectors, drilling coordinates and assembly constraints

> Historical revision reference. Product-specific commands below have been retired. For new work use [industry review](INDUSTRIES.md).

## Scope and authority

The initial model covers the existing frameless open equal-shelf cabinet and straight cylindrical dowels with two coaxial opposed blind holes. It does not select a connector, prescribe a universal dowel size, determine required hardware quantity from loads, verify manufacturer claims, establish a fit or machining tolerance, or produce a physically qualified assembly. All required dimensions and limits come from reviewed source-bound declarations. No arbitrary CAD operation, machine control, toolpath or production release.

The immutable Product IR retains nominal unmachined panel geometry, existing contact rectangles and engineering blockers. An optional material_plan and joinery_plan add reviewed inputs; joinery_model (i2p-cabinet-joinery/1.0) is deterministically derived. With no joinery_plan the legacy IR is unchanged. A revision that already has a material or joinery plan must explicitly carry that plan or null to remove it. Removing material while retaining joinery fails. An optional reviewed tolerance_plan and derived fit_model add conditional worst-case diameter/axial/gap analysis; preserve or explicitly remove that plan too. See [tolerance and fit](TOLERANCE-FIT.md). Review a new revision rather than editing stored JSON.

## Input contract

Obtain the current nominal geometry and ordered contact pairs from Product IR or the registered furniture.open_cabinet and geometry.face_contacts calculations. Obtain actual material/component specifications and record the optional material_plan according to [material plan](BOM-DXF.md). Declare hardware items with category=hardware, unit=count, exact quantity and part associations. A connector spec is keyed by the hardware item ID (not the SKU). Applicable material codes refer to actual assigned panel materials.

The joinery_plan object contains exactly connector_specs (map) and contacts (array). Each spec contains:

- kind: CYLINDRICAL_DOWEL.
- source_locator and applicability: non-placeholder printable source location and material/connection applicability. Preserve the actual source/specification in the associated material-plan hardware item.
- compatible_material_codes: nonempty unique list of assigned panel material codes.
- diameter_mm, length_mm, min_embed_mm, min_axial_clearance_mm, min_edge_web_mm, min_bottom_web_mm, min_between_holes_mm: positive decimal strings, at most eight fractional digits, each <=100000 mm. These are declared nominal parameters or limits, not verified empirical formulas or inferred values. Nominal bore diameter equals nominal dowel diameter in this restricted model.

Every ordered nominal contact has exactly one decision, retaining the from/to ordering returned by geometry.face_contacts. All decisions include from, to, state and nonempty note. States:

- UNRESOLVED: unresolved choice, no derived hole.
- NO_CONNECTOR: explicitly reviewed no dowel on this contact, rationale required; no inferred strength.
- DOWEL_ROW: add hardware_item_id, row_axis (x/y/z tangent to contact plane), count (integer 1–16), pitch_mm, depth_from_mm, depth_to_mm, embed_from_mm, embed_to_mm. The five mm values are positive decimal strings under the same limits. For count=1, positive pitch is still supplied but does not affect its centered position.

Unknown contacts, duplicate decisions, reversed IDs, unsupported states, unused specs, unknown material assignments for connected parts and BOM over-allocation are rejected. Limits are 160 contacts, 150 connector specs, 512 connector instances, 1024 holes. The existing profile limits still apply. No generic screw, cam-lock, hinge, through-hole or angled/curved joint is supported.

## Deterministic geometry

The registered geometry.centered_row algorithm supplies row positions along the contact span with explicit Python standard-library canonical execution for this revision model; no new standalone mathematical algorithm is registered. Centers lie at the midpoint of the other tangent span. The existing registered contact rectangles determine the ordered pair, axis and interface coordinate. The face check uses a 1e-7 mm computational tolerance; it is not a manufacturing tolerance. Entry points are placed on each actual nominal panel face, with opposite inward directions.

For each dowel, the positive embeddings must sum exactly (decimal) to nominal length and each meet min_embed_mm. Each blind-hole depth must exceed the corresponding embedding by at least min_axial_clearance_mm and leave min_bottom_web_mm of nominal material. A center must leave the bore radius plus min_edge_web_mm within both the contact rectangle and the associated panel face. Same-part hole cylinder bounding boxes must have at least the greater of their declared min_between_holes_mm separation along at least one axis. This conservative sufficient test may reject otherwise disjoint diagonal or perpendicular holes; it does not claim exact minimum wall strength or simulate machining. All checks use declared limits, never an assumed material-specific recommendation.

Records include stable connector/hole IDs, hardware item/code, ordered associated parts, interface center and axis, embed values, global entry/end points and inward direction, panel-local (u,v,n) entry and direction, entry face, nominal diameter and depth. Signed local axes are respected; the origin of a negative axis is its high global coordinate (including the applied back). Assembly constraints state COAXIAL_OPPOSED_BLIND_HOLES, nominal contact coordinate, normal axis, opposing directions, nominal zero gap and assembly_motion=NOT_EVALUATED. Global axes are the existing cabinet x/y/z mm convention. Retain full computational precision; displayed values are formatted separately.

The model counts one connector and two blind holes per row instance; allocated connector counts cannot exceed the reviewed BOM quantities and part associations cannot exceed their declared sets. Exact allocation/association matching is required for each hardware item to reach nominal completeness. Unallocated items, unresolved contact/hardware declarations and disconnected nominal connector graph are reported as INCOMPLETE. NOMINAL_CONNECTIONS_COMPLETE means only the reviewed declarations are resolved, allocated and graph-connected. It is not physical assembly feasibility, constraint solvability, fit, strength, loading, joint design sufficiency, cut/drill clearance for a particular machine, or purchasing/production authorization.

## Review and delivery workflow

Use i2p_furniture_parameters with the proposed material_plan and joinery_plan once the six cabinet dimensions solve. The offline form shows the actual derived nominal preview (joinery_preview), counts, holes and unresolved items. Rejected inputs return an explicit conflict and no accepted form. Correct only affected values; do not invent missing specifications. Editing geometry or design intent after the joinery preview prevents export until a fresh review is generated. Supply the actually user-confirmed JSON to i2p_furniture_save; the save path recalculates and checks current revision/source, and stored IR reconstruction repeats the same function. An INCOMPLETE but geometrically consistent plan can be reviewed and saved as a draft with unresolved items. A rejected plan must not advance HEAD.

i2p_product_get returns the reviewed model. The default nominal mode of the cadquery.assembly gateway adds engineering/joinery-model.json (i2p-joinery-draft/1.0) when joinery_model exists, using the same revision, job, receipt, artifact digest and delivery index. The file carries both joinery_plan and joinery_model; its authority is ENGINEERING_DRAFT and production_release=NONE. Verify the job via i2p_provider_result. Default nominal STEP/GLB/STL, panel schedule, projection and existing external BOM/DXF/STEP validators represent unmachined panel geometry. The explicit separate machined_joinery mode generates drilled panel and nominal cylindrical dowel STEP solids from this model and rechecks the actual geometry; see [machined STEP](MACHINED-STEP.md). The separate JSON is not G-code, cutting instructions, a physical prototype qualification or complete manufacturing package.

## Verification scope

The nominal dowel joinery model passed 41 direct positive/negative checks using the actual new Python model and material/face-contact source with a controlled centered-row math service fixture. Eight Product IR composition checks passed with controlled domain/math inputs. Five CLI schema cases and eleven host/review form cases passed with exact JavaScript source and controlled fixtures (including the browser script's rejection of changed dimensions/intent); six revision-bound joinery output/receipt checks and twelve existing CSV/CAD gateway regression groups passed with actual gateway source and controlled connector/store fixtures. The full repository runtime, native-backend parity for joinery inputs, vendor specifications, assembly-motion/strength checks and physical manufacturing remain unqualified. Subsequent limited drilled CAD readback checks are documented in [machined STEP](MACHINED-STEP.md).

The separate [static assembly feasibility](ASSEMBLY-FEASIBILITY.md) route evaluates a declared ideal dimensional scenario and common rigid panel pose candidates against reconstructed reviewed joinery/fit inputs. The current nominal/parallel-axis contract and its status remain unchanged; the static witness is not an assembly-motion or physical fit certificate.

The separate [structural load screening](STRUCTURAL-LOAD.md) scenario binds the reviewed nominal joinery and fit to sourced joint allowable capacities, material properties, loads and point-resultant equilibrium. It does not derive physical strength from geometry or a fit result, replace measured evidence or qualify manufacturing.
