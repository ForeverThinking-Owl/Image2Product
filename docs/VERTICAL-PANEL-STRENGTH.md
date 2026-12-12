# Vertical panel strength and ideal buckling references

This extension supplements [structural load screening](STRUCTURAL-LOAD.md) for the two full-height side panels and the optional applied back of the reviewed cabinet. It is a gross-section, first-order vertical member model, not a structural design standard, a finite-element plate analysis, a rated load or manufacturing approval. The existing structural scenario and mathematical contracts are unchanged.

## Section forces and stress

Use a prismatic rectangular cross section with X dimension b, Y dimension d and vertical Z height H. Its area A=b*d, centroidal second moments Ix=b*d^3/12 and Iy=d*b^3/12, and section moduli Zx=b*d^2/6 and Zy=d*b^2/6 are exact. The model requires a uniform centered self-weight W and explicit vertical point-resultant applied loads, connector forces and floor reactions. The signs and points are those of the resolved structural ledger. Nonzero horizontal force components are outside the model, even if they balance in the aggregate. First verify exact vertical force and both centroidal bending-moment balances. No unbalanced or unresolved reaction ledger is used to infer passing member strength.

At a horizontal cut at height z measured from the bottom, use the upper member as the free body. Compression-positive N(z)=W*(H-z)/H minus the sum of the signed upward point forces above the cut. The point force moments are sum((y-cy)*Fz) and -sum((x-cx)*Fz), with cx,cy the section centroid. The first-order bending normal-stress magnitude is B=abs(Mx)/Zx+abs(My)/Zy. Compare max(0,N/A+B) and max(0,-N/A+B) to separately declared longitudinal compression and tension allowables.

Between distinct point elevations the axial force is affine and the two moment resultants constant. The extreme normal stress is attained at an end or one-sided limit at a load elevation. Evaluate both sides of every distinct elevation, including the two member ends, and retain exact peak values and cut witnesses. The force application itself, bearing stress, actual load transfer distribution and the net section through a bore are not resolved by this gross-section model.

For homogeneous linear longitudinal elasticity, integrate N(z)/(E*A) over the height using exact trapezoids between consecutive one-sided section limits. Report signed end shortening (negative denotes elongation) and compare its absolute value to the explicitly reviewed end-change limit. The axial-change check remains incomplete when the first-order normal-stress allowables are exceeded. Require those allowables to be within the declared elastic compression and tensile limits. This is relative axial end change, not total cabinet displacement or out-of-plane deflection.

## Ideal Euler references

For each centroidal bending axis, use a separately sourced effective length Le and longitudinal elastic modulus E. The ideal elastic column reference is Pcr=pi^2*E*I/Le^2; see the [elastic column and effective-length derivation](https://eng.libretexts.org/Under_Construction/Aerospace_Structures_%28Johnson%29/11%3A_Buckling_of_columns_and_plates). The source-reviewed effective lengths must be applicable to the particular restraint and load scenario; no cabinet joint is assumed fixed, pinned or braced automatically.

Enclose pi between 3.141592653589793238462643383279 and 3.141592653589793238462643383280 and square the positive endpoints to obtain exact rational lower and upper references. A compression reference is applicable only when its upper critical stress Pcr/A lies within the declared elastic compression limit. Short/inelastic cases remain INCOMPLETE rather than extrapolating the Euler equation. For a variable axial load use the peak compressive force times the explicitly declared factor (at least one) as a conservative constant-demand ideal-column screen, not an exact eigenvalue of the variable-load column.

The reference passes if the factored peak is no greater than the lower enclosed reference; it fails if greater than the upper reference, and is incomplete in between. These decisions refer only to the ideal reference comparison. A member with no positive compression has NOT_APPLICABLE Euler references. If compression and nonzero first-order bending are present anywhere in the member, combined stability remains INCOMPLETE regardless of an otherwise passing Euler reference. No first-order stress or Euler comparison certifies eccentric second-order stability. Local or plate buckling, imperfections, shear/racking, joint restraint stiffness, contact stresses, time-dependent response, anchorage, impact and normative/physical load tests remain outside the model.

## Mathematical interface

engineering.vertical_member_strength_check accepts exactly origin_mm, size_mm, uniform_self_weight_N, point_forces and properties.

- origin_mm and size_mm: global XYZ decimal-string coordinates and positive rectangular dimensions (each size <=100000 mm; coordinate limits as in the existing geometry contract).
- uniform_self_weight_N: nonnegative bounded force string.
- point_forces: up to 704 objects {point_mm,force_N}; each point lies within the exact closed gross member box. The XYZ force vector uses decimal strings or exact signed rational numerator/positive-denominator strings, up to 192 digits per component of the fraction; force magnitude <=1e9 N and common force denominator <=1e160. The broader fraction representation permits the previous exact solver output without rounding.
- properties: exactly elastic_modulus_MPa, allowable_compression_MPa, allowable_tension_MPa, elastic_compression_limit_MPa, elastic_tension_limit_MPa, effective_length_x_mm, effective_length_y_mm, buckling_safety_factor, max_abs_axial_change_mm. All are positive bounded decimal strings. Effective lengths <=200000 mm, factor >=1, and each allowable stress <= its corresponding declared elastic limit.

Units are mm, N and MPa. The standalone mathematical operation assumes the declared ideal model; it does not validate physical material data or provenance. The reviewed cabinet intake supplies that source-binding boundary.

## Reviewed engineering intake

Use cabinet_vertical_panel_strength_json, maximum 1 MiB of UTF-8 JSON. The exact fields are:

- schema_version: i2p-vertical-panel-strength/1.0
- revision_sha256: current reviewed Product IR digest
- units: mm_N_kg_MPa
- scenario_authority: REVIEWED_DESIGN_LOAD_SCENARIO_NOT_MEASUREMENT
- review: {confirmed:true,user_answer:actual explicit review of this extension}
- load_scenario: complete existing i2p-structural-load/1.0 object, including its own reviewed properties, actual source records and load cases, and the same revision digest
- vertical_panel_properties: exact map of the nominal side and optional applied_back panel IDs. Each entry is null when unresolved, or an object containing all nine mathematical properties plus material_code, uniform_mass (boolean), source_locator and applicability.

Match material_code to the existing reviewed load scenario. Declare uniform_mass true only when the mass (including any attached components accounted for in the original scenario) can justifiably be idealized as uniformly distributed and the supplied center is the exact geometric center. No automatic material values, actual restraint or assumed equal load sharing are introduced. The existing structural validator recomputes its full report from canonical embedded scenario bytes against the reviewed material/joinery/fit model; original child digest refers to that deterministic encoding, whereas the top-level digest binds the actual input bytes.

For each admitted load case reuse the original computed or declared force ledger, including resolved vertical reactions, at the existing connector and support positions and declared applied point loads. Use action/reaction signs for each member; do not use unknown-reaction placeholders as resolved zero loads. If the prior member equilibrium is unresolved or failed, member screening is incomplete. Do not snap a nominal joint point outside the exact member box to satisfy the section model. Missing properties or unsupported mass/force assumptions remain incomplete. The aggregate preserves original load failures and the independent declared design fit, while appending per-case vertical member results. A PASS is limited to the stated screen and structural_qualification_status remains NOT_RUN.

Use i2p_external_artifact_import with the actual staged basename, SHA256, reviewed revision and real provenance. No print_scale, source_units, companion drawing or quality_reinspection. Archive inputs/external-vertical-panel-strength.json and engineering/vertical-panel-strength-scenario.json and recompute reports/external-validation.json through i2p_provider_result. No Product IR edit and no new delivery channel.

## Focused verification

The exact new mathematical file passed 21 local unittest methods with copied original geometry/structural scalar and aggregation helper bodies and Git-blob-matching original math contracts and tolerance modules. Tests include exact section stress, signed axial shortening, tension, eccentric biaxial compression, weak-axis failure, short-column applicability, pi enclosure, 24-place boundary, rational-force and inventory limits, nonvertical and unbalanced loads, and 200 seeded independent section-envelope/integral comparisons.

The exact new domain file passed 19 local unittest methods against controlled original structural-report, domain and registry boundaries invoking the real new mathematical implementation. Cases include resolved force signs and self-weight, review and digest identity, missing or wrong material properties, unsupported mass distribution, unresolved/failed ledger, independent worst-case fit and original failure retention, outside-section points, optional back inventory, malformed evidence and deterministic report. The synthetic report boundary is not an actual installed structural validator or revision/job integration test. No test data or temporary logs are tracked in the repository.

Full installed runtime, live base validator and gateway/receipt integration, maximum runtime qualification, actual mechanical property/restraint evidence, structural stiffness and nonlinear/local stability, applicable standard conformity and physical load tests remain open. Production release is NONE.

The separate [structural stiffness route](STRUCTURAL-STIFFNESS.md) supplies conditional redistributed forces and first-order panel/gauge responses under its own sourced linear model. It does not automatically qualify the original vertical-member assumptions or resolve nonlinear eccentric stability, plate buckling or physical restraints. Evaluate applicable strength models separately.
