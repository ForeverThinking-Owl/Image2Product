# Material mechanics and structural load screening

This first structural mechanics contract applies to the reviewed frameless open equal-shelf cabinet. It evaluates ideal declared static load cases. It is not a rated load, structural certification, finite-element simulation, or manufacturing approval.

Material properties are not universal design constants. Obtain the actual panel grade, thickness, direction, service conditions and appropriate engineering allowables, and joint capacity evidence applicable to the reviewed material, connector, embedment and connection configuration. The USDA Forest Products Laboratory [Wood Handbook chapter on composite mechanical properties](https://research.fs.usda.gov/treesearch/62260) and [structural analysis chapter](https://research.fs.usda.gov/treesearch/62251) provide background. Do not use mean or ultimate test values as allowables without a justified design basis. No database of assumed material or connector strength is provided. Explicit load cases must already incorporate the applicable loading, design/service factors and combination basis; the plugin does not choose these.

## Rectangular beam screen

The registered engineering.rectangular_beam_service_check is a distinct, exact rational service/strength screening contract. The original engineering.shelf_beam estimate and native kernel remain compatible and unchanged.

For a simply supported prismatic gross rectangular beam of span L, width b, thickness h and full-span uniform vertical load of total magnitude W, use:

- A=b*h, I=b*h^3/12, Z=b*h^2/6.
- End reactions and peak shear V=W/2; peak moment M=W*L/8.
- Peak gross bending stress M/Z; peak rectangular-section shear stress 3V/(2*A).
- Midspan elastic bending deflection delta_b=5*W*L^3/(384*E*I); elastic shear contribution delta_s=W*L/(8*k*G*A). The second expression follows by integrating the half-span shear-force diagram divided by the declared effective shear stiffness k*G*A. Compare the sum to the reviewed deflection limit.

Use mm, N and MPa (=N/mm^2), and explicit effective directional elastic modulus E, shear modulus G and shear correction factor k (0<k<=1). These inputs are not inferred from density or material names. Compare the exact values to declared allowable bending and shear stresses and service deflection. The numerical model admits a reviewed minimum span/thickness ratio of at least 10 and a reviewed maximum deflection/span ratio no greater than 0.02. These are software screening domain restrictions, not a standard or evidence of applicability. If the case falls outside the declared domain, the beam status is INCOMPLETE; retain the diagnostic calculations.

Inputs are exactly span_mm, width_mm, thickness_mm, total_load_N, elastic_modulus_MPa, shear_modulus_MPa, shear_correction_factor, allowable_bending_MPa, allowable_shear_MPa, max_deflection_mm, min_span_to_thickness and max_deflection_to_span. Except W (nonnegative), all values are positive bounded decimal strings. The report retains exact rational strings, not rounded decisions.

The cabinet route requires this screen for the top and fixed shelves in every load case. Use nominal X span, Y width, Z thickness, the explicitly declared uniform mass at the geometric center, and the full-span distributed applied load. The only admitted support model has upward vertical point-resultant joint reactions on the two exact X end planes, totaling W/2 at each end with zero net eccentricity about the beam centerline at each end. The complete panel must also satisfy force and moment equilibrium, with no floor supports or nonzero additional point loads on that beam. Unsupported loads/supports or missing properties remain INCOMPLETE rather than being silently fitted to the beam model. This gross one-dimensional check does not verify local bearing, net-section stresses around holes, plate bending, torsion, joint flexibility or long-term deflection.

## Mass and rigid-body load paths

The registered engineering.cabinet_load_path_check accepts exactly parts, joints, supports, gravity_m_s2, min_tipping_margin_mm and load_cases.

Each part has id, origin_mm, size_mm, density_kg_m3, mass_kg, center_of_mass_mm, beam_required, beam_mass_uniform and beam_properties. A part's declared mass and center include the intended accounted-for material and attached components in the scenario. Source/applicability must justify that mass model; do not silently omit hardware or accessories. Gross rectangular volume times density is reported separately as a diagnostic estimate, not substituted for the declared mass. Self-weight is mass times the explicit gravitational acceleration. All points use global cabinet XYZ (Z up). The cabinet total declared mass and center are reported independently of payloads.

Each joint has id, part_ids in from/to order, center_mm, from_to_direction (signed cardinal axis), and capacity (null or the three allowable force values). The center is on the opposed nominal faces, with the existing 1e-7 mm computational face guard, not a manufacturing tolerance. Apply the specified force on the from panel at the connector center, and its negative on the to panel at the same point. No independently supplied joint couples, contact-pressure distribution or fastener stiffness are modeled. This is a point-resultant idealization, not a simulation of how the real pin transfers force.

For each panel separately, and globally, check the exact vector equations sum(F)=0 and sum(r cross F)=0. Residuals are retained in N and N mm. Global balance alone is not sufficient. For a joint force f and from-to axis u, axial demand a=f dot u is positive in tension and negative in compression; radial demand squared is ||f-a*u||^2. Given applicable declared allowable T, C and S, require |a|/(T or C)+sqrt(radial_squared)/S<=1, using squared rational comparisons with nonnegative remaining margin. This interaction law is an explicitly declared capacity basis, not an inferred universal strength criterion; its applicability to combined loading must be justified. Null capacity leaves the joint incomplete.

## Floor reactions and tipping screen

Each support has id, part_id, point_mm, friction_coefficient and normal_allowable_N. Declare at least three distinct noncollinear supports on the lowest panel faces in the same horizontal floor plane, with no anchor or external hold-down. The convex hull of the projected points is the declared support polygon. At each support, require a nonnegative normal reaction n, n no greater than its declared allowable, and the squared horizontal reaction no greater than (mu*n)^2. This is an ideal static Coulomb friction criterion, not a measured floor friction or slip test.

Let W be the net downward external force and M the external moment about the floor origin, including horizontal forces and their lever arms. If W>0 the required floor normal-force center is (M_y/W,-M_x/W). Require it to be strictly inside the support polygon and its distance to every edge to be at least the positive reviewed min_tipping_margin_mm. Use exact signed cross products and squared distance comparisons, not a rectangular bounding-box approximation. If W<=0 the compression-only stability criterion fails. The floor reaction ledger must also satisfy force/moment equilibrium and friction/normal allowables. Passing these conditional criteria does not establish stability against every possible load, dynamic or child-climbing scenarios, anchorage suitability, racking stiffness or regulatory conformity.

## Cases and exact vertical reaction solve

Each load case has id, uniform_vertical_load_N (map containing every part, with zero for unladen or non-beam panels), point_loads (array of objects {id,part_id,point_mm,force_N}; application point must lie within its ideal panel), joint_forces_on_from_N (exact map for every connector) and support_reactions_N (exact map for every floor support). Nonzero uniform load is supported only on beam panels. All forces are three-component XYZ vectors in N. Decimal strings accept up to 24 fractional places; force components additionally admit signed rational strings with numerator and positive denominator up to 96 digits. Force magnitude per component is at most 1e9 N and the common denominator growth is bounded to 1e160, including the decimal self-weight grid.

Optionally add solve_vertical_reactions={joint_ids:[...],support_ids:[...]} to a case, identifying 1–64 unique unknown vertical reactions. The selected entries must have explicit zero placeholders; they are treated as unknowns, not loads of zero. All other force entries and external point forces must have zero horizontal components in this mode. Build three scalar equations per panel: sum(F_z)=0, sum(M_x)=0, sum(M_y)=0. For a vertical force at relative coordinate r, its column coefficients are (1,r_y,-r_x) with the appropriate action/reaction sign. Exact rational row-echelon elimination checks rank, inconsistency and arithmetic bounds, and rechecks a unique solution against all original equations. Apply the same joint, floor, beam and global checks to a resolved solution.

- UNIQUE_EQUILIBRIUM_SOLUTION: the stated vertical equilibrium system has exactly one solution within the numerical domain; check it, including possible negative floor reaction or excessive joint demand.
- NO_EQUILIBRIUM_SOLUTION: the restricted equations are inconsistent, a model failure.
- UNDERDETERMINED: the equations leave free variables; status INCOMPLETE. Do not allocate equal loads or select arbitrary reactions.
- NUMERICAL_DOMAIN_LIMIT: bounded arithmetic or solved force range exceeded; status INCOMPLETE.

For unresolved equations, no strength/floor/beam decision is fabricated from placeholder zeros. The original declared-ledger mode remains available for explicit reviewed 3D force sets, including horizontal forces. Neither mode proves stiffness compatibility or general load redistribution.

## Reviewed cabinet scenario and receipt

Use cabinet_structural_load_json, UTF-8 JSON maximum 1 MiB, 4–55 panels, 1–512 nominal dowels, 3–64 supports, 1–8 load cases and up to 128 point loads per case. The standalone math route supports 2–55 connected parts. No automatic component material substitution or design change.

Exact top-level fields:

- schema_version: i2p-structural-load/1.0.
- revision_sha256: current reviewed revision digest.
- units: mm_N_kg_MPa (density is kg/m^3 and acceleration m/s^2).
- scenario_authority: REVIEWED_DESIGN_LOAD_SCENARIO_NOT_MEASUREMENT.
- review: {confirmed:true,user_answer:actual user review}.
- gravity_m_s2, min_tipping_margin_mm: positive decimal strings, sourced in the reviewed scenario basis.
- panel_properties: exact map of part IDs, each {material_code,density_kg_m3,mass_kg,center_of_mass_mm,beam_mass_uniform,beam_properties,source_locator,applicability}. beam_properties is null or the eight named beam properties (excluding geometry and load). Use false and null on non-top/shelf panels. Set beam_mass_uniform true only with a justified uniform mass declaration. Material code must match the reviewed material plan.
- joint_capacities: exact map of connector IDs, each null if unresolved or {hardware_item_id,capacity_basis,tension_allowable_N,compression_allowable_N,shear_allowable_N,source_locator,applicability}. capacity_basis is DECLARED_ALLOWABLE_LINEAR_INTERACTION. Identity must match the reviewed hardware allocation; evidence must support the actual joint configuration and interaction law, not merely the pin material.
- supports and load_cases: records defined above, each additionally with source_locator and applicability.
- scenario_source_locator and scenario_applicability: actual reviewed load, mass, floor, design-factor and use-case basis. Numeric JSON values, duplicate keys and placeholder source records are rejected; booleans are explicit.

Reconstruct the existing material, nominal joinery and tolerance/fit models, using the archived revision rather than user-supplied replacement geometry. The source and approval assertions are declarations, not independent verification. The original fit result is retained independently even when the structural screen passes. Assembly motion and measured quality remain separate jobs.

Stage the actual JSON in work/external and call i2p_external_artifact_import with the current reviewed revision, safe basename, exact SHA256 and real declared provenance. Do not supply print scale, unit override, companion drawing or quality_reinspection. The existing gateway archives inputs/external-structural-load.json and engineering/structural-load-scenario.json and writes reports/external-validation.json. Recheck through i2p_provider_result; the scenario does not change Product IR or create another delivery channel.

PASS means only that the declared modeled screening criteria pass; FAIL is an evaluated criterion or restricted equation failure; INCOMPLETE is missing evidence or unsupported model/underdetermined/numerically bounded calculation. A successful receipt may contain any of these. Structural_qualification_status remains NOT_RUN and production_release NONE. Never present a screened load as a rated safe capacity.

## Focused verification

Forty-one isolated mathematical test methods actually ran and passed, including exact beam and shear-deflection formula comparisons, load scaling, applicability, joint interaction boundaries, local moment failure despite force balance, friction and support-hull/tipping tests, distinct mass estimates, unique/inconsistent/underdetermined vertical systems and a seeded comparison of 100 exact systems with known rational solutions. Nineteen scenario test methods ran and passed using the exact new domain source, Git-blob-matching existing material normalizer, static helper and mathematical contracts/geometry/tolerance files, with controlled joinery/fit reconstruction, registry and domain contract boundaries. They cover material/hardware identity, missing evidence, fit independence, optional reaction solve, review, source, digest, reconstruction mismatch and deterministic report. The fixtures are synthetic and verification files remain outside the tracked repository.

Full installed runtime and actual job/receipt verification, representative loads and physical testing remain open. Panel local bearing, net sections, side/back buckling, racking stiffness, actual connector stiffness/load sharing, long-term and dynamic effects, anchoring and applicable standards remain unqualified. No new third-party runtime dependency.

For side/back first-order gross-section strength, axial end change and guarded ideal Euler references, use the separate [vertical member extension](VERTICAL-PANEL-STRENGTH.md). It preserves this original report, algorithm and intake contract. Eccentric compression stability, actual restraint, local and plate buckling and physical qualification remain unassessed.

For stiffness-compatible force redistribution under source-reviewed small-motion point-spring and optional uniform panel shear assumptions, use the separate [structural stiffness route](STRUCTURAL-STIFFNESS.md). It shares the original reviewed load input reconstruction and checks its computed ledger with the original equilibrium/capacity function; the declared-ledger and unique-vertical-reaction contracts remain unchanged.
