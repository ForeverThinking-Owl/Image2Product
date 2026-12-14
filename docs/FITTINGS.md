# G28 · Component features and fitting selection

Use [the persistent project actions](PROJECTS.md). The host can start with a storage brief, change a span to removable, add a left hinged front and inspect an individual panel without supplying a product class. The same planner accepts connected rectangular members with stable user IDs, world origins, spans and panel normals.

## Selection and scope

A face-to-edge contact has one broad face and one edge. Their shared core rectangle determines the drilling plane and row span. Front edge thickness on horizontal stock moves the substrate datum. A free contact, a motion interface, an unsupported geometry and a trial mechanical attachment have distinct records. Point or line contact cannot establish a joint.

| Geometry or intent | Trial selection | CAD scope |
|---|---|---|
| Broad face bearing against a panel edge | Larger dowel first, then smaller if the web or engagement test fails | Opposed blind holes with a common center and a cylindrical insert |
| Removable horizontal divider | Two supports per lateral face. Leave the rear contact unfastened | Support bores in the sides and projecting pin envelopes |
| Thin overlay meeting an edge | Check overlay thickness and available receiver stock | Countersunk recess, smooth screw and receiver thread envelope |
| Hinged front overlay | Screw-on cup candidate at a flush supported edge | Cup bores in the front, separate location and quantity records |
| Sliding panel | Keep the travel interface free of fixed hardware | Straight swept panel envelope only. No runner selection |
| Unmatched or infeasible contact | Retain the unresolved interface, failed conditions and missing evidence | No invented connector |

The system tries centered rows in stable contact order. It reuses geometry.centered_row and the shared joinery checks. Each candidate is checked against local substrate dimensions and occupied feature envelopes on both members before committing its locations. Other joints see only accepted rows. A different spacing can avoid an explicit hole. A declared incompatible fitting, stale target, invalid feature or unsatisfied per-position rating cannot silently fall back to an approved installation. Some geometries can remain unresolved in a partial study.

### Sources and assumptions

These sources supply nominal dimensions only. A catalog entry does not establish local availability, capacity, tolerances, compatibility or a drilling instruction.

| Internal key | Source and scope |
|---|---|
| HE_9223927 and HE_9223922 | [Hettich, wooden dowels](https://web.hettich.com/fileadmin/media/DIY/DIY_Neuheiten_2019_de_en_fr.pdf), articles 9223927 and 9223922. Diameter and overall length |
| FP_H08500 | [Formed H08-500](https://www.formed-uk.com/5-x-16-shelf-support-pin-nickel-box-of-250.html), nominal pin envelope |
| FS_551084 | [fischer ClassicFast II, page 104](https://www.fischer.co.uk/-/media/fixing-systems/rebrush/fiint/service/informationmaterial/documents/catalogues/wood-screws.pdf#page=104), article 551084, nominal diameters, length and countersink angle |
| BLUM_71B3550 | [Blum overlay article](https://d2.blum.com/services/BEC003/bro021_ep_dok_bsg_%24sen-my_%24aof_%24v1.pdf#page=20) and [screw-on drilling diagram](https://d2.blum.com/services/BEC003/bro021_ep_dok_bsg_%24sen_%24aof_%24v1.pdf#page=55), cup bore only |

Trial decisions include 3 mm radial web, 2 mm bottom and inter-hole webs, 1 mm axial relief, a proposed 4 mm cup edge distance and trial row pitches. The spacing and quantity rules are geometric heuristics. The screw receiver uses the major diameter for occupied space. Its thread envelope must never be used as a pilot-hole instruction. A cup record omits hinge arms, baseplate, fixing holes and actual linkage behavior. The material and load records require separate qualification. Check all sourced data against the intended stock and actual supplier variant.

## Host vocabulary

The normal workflow needs a brief and short replies. For explicit evidence, these optional fields go in changes. Use null to remove a field. Host observations cannot declare machining data, fitting overrides, capacities or travel.

- divider_mount takes FIXED or REMOVABLE. It applies to internal horizontal spans.
- front takes LEFT, RIGHT or NONE. This adds or removes a single full overlay while preserving overall depth. It deducts the front thickness before calculating the remaining depth. A future intention leaves the current assembly unchanged.
- joint_rules maps a stable interface ID to AUTO, FREE or an eligible internal key. Stale IDs must be removed after topology changes.
- joint_service maps an interface to force_N, source and ratings. Each rating key is a fitting SKU and its record contains capacity_N, source and stock. The stock object maps both part IDs to actual matched material IDs. Only ratings matching both are compared using engineering.interface_envelope. The declared demand applies to each position under the stated case. The planner never divides a shelf load by the number of fasteners. Unrated alternatives are rejected when such a case is specified. The host remains responsible for the applicability of the rating and demand.
- holes retains the substrate-local u_mm and v_mm center convention. slots uses the minimum corner in that frame. Each slot has id, part, u_mm, v_mm, width_mm, length_mm, depth_mm, radius_mm and source. Corner radius must be positive and smaller than half the shorter dimension. Both feature types enter from the minimum normal face. A through cut uses the full gauge.
- movements holds up to eight records. HINGE requires part, anchor and kind on a flush front overlay. SLIDE also needs axis and signed travel_mm. The anchor is a stationary contacting member. A moving part does not receive default fixed connections. Explicit member graphs use movements instead of front.

Sliding is checked by one swept box. Hinged motion is screened at nine exact rational rotation poses between zero and ninety degrees with an ideal rear edge pivot. The planner uses the separating-axis test from the shared pose kernel. Other panels remain closed. Continuous hinge collisions and physical installation or removal paths still require verification.

## Verification and revision identity

The product IR retains the full i2p-fittings/1.0 plan, supplier references, rejected choices, moving relations, source features, manufacturing dependencies, and changes to position and feature IDs. The host receives summary counts. A part lookup includes its placements and cut records. Invalid cuts remain visible for correction. Replacing one fitting can change two substrates even when their finished dimensions stay fixed.

Reviewed CAD uses the same component worker with a bounded project-only extension. It separates edge solids, subtracts the nominal features and checks material removed against cutter volume. A broad-phase box check identifies potentially overlapping solids for exact intersection testing. STEP reimport verifies solid count, location, validity, volume, shape overlap and contact areas. The GLB review checks member identities, bounds and mesh volumes. A project supports up to 96 solids including fitting envelopes and bands and 256 cuts. The default external intake limits are unchanged.

The delivery adds hardware.csv for candidate quantities, placements.csv for individual positions and features.csv for local and world coordinates. World coordinates refer to the design. Subtract product_ir.origin_mm for the assembly CAD frame. The screw recess enters at the exposed surface opposite the recorded mating plane. The CAD report records per-core removed volumes. Material totals stay incomplete when density is unknown. The three schedules and the archived request are bound to the reviewed revision. The delivery validator also accepts the original G27 inventory for unchanged G27 snapshots.

A successful digital export is independent of engineering qualification. No machine instructions, strength rating, purchase authorization or production release follow from a geometry check.
