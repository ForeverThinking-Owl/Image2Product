# Structural stiffness, load redistribution and racking screening

This route extends [structural load screening](STRUCTURAL-LOAD.md) with a bounded, small-motion displacement-compatible model of the reviewed frameless open cabinet. It computes forces in redundant dowels and floor supports from declared stiffness rather than choosing arbitrary solutions of static equilibrium. It also evaluates first-order lateral drift, diagonal change, joint slip and a limited optional material shear mode. It is not a full finite-element model, load rating, nonlinear contact or stability analysis, or physical qualification.

## Panel kinematics and elastic energy

Each nominal rectangular panel has six generalized coordinates: three centroid translations in mm and three infinitesimal rotations in radians. Its displacement at nominal point p, relative to geometric center c, is t + theta cross (p-c). RIGID_PANEL is an explicit reviewed approximation, not a default material assumption.

Alternatively, UNIFORM_IN_PLANE_SHEAR adds one engineering shear coordinate gamma in the declared in-plane axes i,j. With r=p-c, add gamma*r_j/2 to displacement component i and gamma*r_i/2 to component j. The symmetric gradient gives engineering shear gamma without duplicating the antisymmetric rigid rotation mode. Use the sourced effective shear modulus G in MPa and gross nominal volume V in mm^3. Uniform elastic shear stress is G*gamma and its strain energy is G*V*gamma^2/2. The mode excludes panel bending, normal strains, other shear components, stress concentrations, holes and nonuniform stress fields. A shear property declaration must justify the homogeneous gross model and direction. The cabinet binds side panels to yz, applied back to xz and horizontal panels to xy. No panel strength value is inferred from grade or density.

Each dowel has zero-preload linear axial and isotropic transverse point stiffness in N/mm, oriented along its reviewed cardinal from-to axis. Use the relative displacement at the same nominal connector center on the two panels. A floor support is a zero-preload linear XYZ point spring to the fixed ground at its reviewed nominal contact. Its nominal point is not a clamped panel or an anchored support. Stiffness values can be zero only for explicitly released directions; null means unresolved model evidence. All three inventories must be complete to attempt a solution. No default stiffness, rotational joint couple, artificial stabilizing restraint, face contact-pressure stiffness, clearance take-up or frictional slip law is introduced.

## Assembly and solution

For each scalar spring, write its relative displacement as b*q using the nominal point's sparse displacement row b (from minus to, or support minus fixed ground). Its elastic energy is k*(b*q)^2/2; add k*b^T*b to global stiffness K. A panel shear degree adds G*V to its diagonal. The resulting symmetric matrix is positive semidefinite by construction. Assemble external generalized forces f by virtual work at the same nominal force application points, including the declared self-weight and distributed/point-load resultants from the original structural model.

Solve K*q=f using the existing exact bounded rational elimination kernel. The general direct stiffness method is described in [Aerospace Structures, direct stiffness method](https://eng.libretexts.org/Under_Construction/Aerospace_Structures_%28Johnson%29/15%3A_Direct_stiffness_method); the panel spring/shear specialization and its applicability are this restricted engineering model.

- UNIQUE_LINEAR_SOLUTION: rank equals the declared generalized dimension and all equations are rechecked exactly.
- UNRESTRAINED_LINEAR_MECHANISM: the restricted equations are consistent but leave free modes. Do not choose a pseudoinverse displacement or suppress a degree of freedom. The case is INCOMPLETE.
- NO_LINEAR_EQUILIBRIUM: the stated linear model cannot balance the declared load; the case FAILS that model criterion, not a general physical stability proof.
- NUMERICAL_DOMAIN_LIMIT: bounded rational elimination, displacement or resolved force domain exceeded; the case is INCOMPLETE.
- MISSING_SOURCED_STIFFNESS: a panel, joint or support model is unresolved; no solution is fabricated.

Recover force on the from panel as -k times the relative displacement, with the opposite force on the receiving panel; floor forces oppose the support-point displacement. The model retains rational output. Check nonnegative elastic strain energy U and the exact identity 2*U=q^T*f. Independently reuse structural_load.case_check for every panel's force/moment balance, joint allowable interaction, support normal capacity, compression-only floor, friction cone, support polygon/tipping margin and the supported shelf/top beam model. Unsupported beam assumptions remain INCOMPLETE; the stiffness route does not turn a nonuniform reaction distribution into a supported simply supported beam calculation.

The spring trial is bilateral, including vertical floor springs. If any floor reaction is tensile or outside its declared static friction cone, the assumed contact state fails. Retain the trial for diagnosis with trial_response_only=true; do not clamp a negative reaction, change support inventory or claim a redistributed solution of the unilateral contact/sliding problem. Exceeding a declared small-motion, shear or spring linear-range criterion also invalidates the trial for the admitted range. Exact arithmetic does not establish the physical applicability of the model or the accuracy of supplied stiffness.

## Response and racking checks

For every panel compare the squared rotation norm and maximum squared displacement norm at its eight nominal corners with the positive declared limits. The affine displacement field is a convex combination of the corner displacements within the box, so its norm cannot exceed the maximum corner norm in this model. Optional shear compares both abs(gamma) and abs(G*gamma) to the reviewed linear strain and shear allowable limits. Rigid panels explicitly report shear NOT_RUN. Compare each joint and support displacement norm with its own declared spring range. The max_rotation_rad and max_abs_engineering_shear_strain inputs may be no greater than 0.02; these are software domain guards, not recommended physical tolerances.

A gauge connects two nominal points p,q at distinct elevations, on one or two identified panels. Let delta be the second point's displacement minus the first point's displacement.

- VERTICAL_DRIFT: points must have equal nominal X,Y. Compare delta_x^2+delta_y^2 with the squared reviewed drift limit. This includes rigid tilt, not necessarily material shear.
- DIAGONAL_CHANGE: points must have nonzero horizontal and vertical separation. The first-order signed length change is ((q-p) dot delta)/||q-p||; compare its square exactly and retain extension/contraction sign. Uniform infinitesimal rigid rotation does not change the length to first order.

For the cabinet intake derive four vertical gauges at the XY corners of each side and optional applied back, and both cross diagonals between the two sides in the front and rear-side planes. The rear-side plane is the rear edge of the side boards, not the exterior back face. Thus the reviewed cabinet has 12 or 16 derived gauges. The source-reviewed response limits apply to all these gauges. Gauge PASS is a conditional first-order service criterion, not a full racking-strength, anchorage or stability test.

## Mathematical interface

engineering.cabinet_stiffness_racking_check accepts exactly the six original load-path fields parts, joints, supports, gravity_m_s2, min_tipping_margin_mm, load_cases, plus panel_compliance, joint_stiffness, support_stiffness, limits and gauges.

- Use the existing structural load schemas and explicit decimal units. Each load case must have all existing joint and support force entries set to three zero strings, and must omit solve_vertical_reactions. These zero placeholders are not actual force declarations: the stiffness solver computes the entire ledger. Do not use the original declared-ledger route on such placeholders as if they were a solved load case.
- panel_compliance: exact part-ID map. Each value is null, {model:RIGID_PANEL}, or {model:UNIFORM_IN_PLANE_SHEAR,plane,shear_modulus_MPa,allowable_shear_MPa,max_abs_engineering_shear_strain}. Plane is xy, xz or yz. The three shear quantities are positive decimal strings.
- joint_stiffness: exact joint-ID map. Each value is null or {axial_stiffness_N_per_mm,radial_stiffness_N_per_mm,max_slip_mm}. Stiffnesses are nonnegative, slip limit positive.
- support_stiffness: exact support-ID map. Each value is null or {stiffness_xyz_N_per_mm,max_displacement_mm}. Stiffness is a three-component nonnegative decimal-string array, displacement limit positive.
- limits: {max_corner_displacement_mm,max_rotation_rad}, positive decimal strings, rotation at most 0.02 rad.
- gauges: 1–32 unique {id,kind,from_part_id,to_part_id,from_point_mm,to_point_mm,limit_mm} records. Both nominal points must belong to their exact panel boxes, and gauge geometry must match the kind.

Standalone limit 2–10 panels, 1–128 connected dowels, 3–32 supports, 1–8 load cases, up to 128 external point loads per case and at most 64 total generalized coordinates (6 per panel plus 1 per optional shear model). The existing exact rational force/coordinate limits and 2048-bit bounded elimination are reused, including a combined input/resolved force denominator limit of 1e160. Numeric decisions are not rounded. Reports retain rational strings and squared response values rather than approximating square roots to decide thresholds.

## Revision-bound engineering intake

Use cabinet_structural_stiffness_json, maximum 1 MiB of UTF-8 JSON and 4–10 reviewed nominal cabinet panels. Exact top-level fields:

- schema_version: i2p-structural-stiffness/1.0
- revision_sha256: current reviewed Product IR digest
- units: mm_N_kg_MPa
- scenario_authority: REVIEWED_DESIGN_LOAD_SCENARIO_NOT_MEASUREMENT
- review: {confirmed:true,user_answer:actual explicit review}
- load_scenario: complete embedded i2p-structural-load/1.0 scenario with its own actual review, matching revision, explicit source properties, support/load cases and zero reaction placeholders as described above.
- panel_compliance: same exact map as mathematical interface; each nonnull declaration also includes material_code, source_locator and applicability. Match the material code and derived panel plane to the reviewed design. Source evidence must also justify a rigid approximation if selected.
- joint_stiffness: same exact map; each nonnull declaration additionally includes hardware_item_id, stiffness_basis=DECLARED_LINEAR_AXIAL_RADIAL_POINT_SPRING, source_locator and applicability. Evidence must describe the effective stiffness of the complete joint in its reviewed material, geometry and embedment configuration.
- support_stiffness: same exact map; each nonnull declaration additionally includes support_basis=DECLARED_ZERO_PRELOAD_LINEAR_FLOOR_SPRING, source_locator and applicability. Evidence must support the contact and loading range; do not infer fixed ground attachment from a floor contact.
- response_limits: max_corner_displacement_mm, max_rotation_rad, max_panel_drift_mm, max_diagonal_change_mm, source_locator and applicability. All four numeric limits positive; the derived gauges use the last two.

The shared original structural scenario preparation verifies actual review, revision, material/joinery/fit reconstruction and source/hardware identities. The new route reuses those validated input declarations rather than calling the old solver on placeholder reactions. The child digest is over deterministic UTF-8 canonical JSON; the outer SHA256 binds exact input bytes. Preserve independent declared_design_fit_status. The original structural and vertical-strength contracts remain separate and unchanged.

Stage actual bytes under work/external and use i2p_external_artifact_import with the current revision, safe basename, exact SHA256 and real provenance. No print_scale, source_units, companion drawing or quality_reinspection. Archive inputs/external-structural-stiffness.json and engineering/structural-stiffness-scenario.json and recompute reports/external-validation.json using i2p_provider_result. No Product IR edit, added public tool or new delivery channel.

The report retains separate solution, compatibility/energy, contact, small-motion/shear, racking and redistributed load-path decisions. Overall PASS means every evaluated conditional criterion passed; FAIL means an evaluated model criterion failed; INCOMPLETE means missing or unsupported evidence/model or arithmetic domain. A failed or incomplete screen can be admitted as engineering evidence. Structural qualification remains NOT_RUN; production_release is NONE.

## Focused verification

33 local mathematical unittest methods passed on the exact new mathematical source, the Git-blob-matching original structural_load.py, math contracts and tolerance modules, and copied original assembly geometry helper bodies. They cover exact equilibrium and energy, unequal redundant load sharing, stiffness scaling, lateral drift, uniform shear stress/energy, loaded and unloaded mechanisms, uplift, friction, spring ranges, capacity failures, numerical limits, gauge geometry, rigid rotation invariance, multiple cases and a ten-panel/60-degree-of-freedom scenario. A seeded method independently assembled and solved 24 small systems with NumPy 2.3.5; NumPy is a development comparison only, not a new runtime dependency. The initial outer-edge-only cabinet floor support fixture revealed a rank-23/24 mechanism; it remains a regression case, and separately declared finite-width support fixtures test the restrained response.

25 local engineering and compatibility unittest methods passed on the exact new domain file and the shared original scenario refactor, with Git-blob-matching original material normalization and structural math, copied domain/geometry helpers and controlled joinery/fit reconstruction, registry and protocol boundaries. Tests include both reviews, input hashes and revision, material/hardware/plane and support basis, unresolved properties, independent fit failure, reconstruction mismatch, numeric/duplicate JSON rejection, multilingual source retention, derived back gauges and equality of the old declared-load report before and after refactoring. Temporary tests and fixtures remain outside Git.

Full installed CLI/MCP, actual job/receipt lifecycle and maximum runtime qualification, representative source stiffness and restraint evidence, full panel bending/normal deformation, nonlinear contact/second-order/local stability, anchorage, long-term response, applicable standards and physical load/racking tests remain open. No safe load rating or manufacturing approval follows from these checks.
