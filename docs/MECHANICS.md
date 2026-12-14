# G20 component mechanics

Use these read-only tools for a nominal [G19 design](ASSEMBLY-DESIGN.md). The static model checks whether the stated forces can balance, whether the resultant lies inside the support polygon with the requested margin, and whether selected members and connections meet declared limits. It cannot establish a safe load, actual restraint, stiffness, installation feasibility or production readiness.

## Replay and authority

| Tool | Arguments | Result |
| --- | --- | --- |
| i2p_mechanics_model | Original i2p_assembly_design inputs plus design_sha256 | Parts, G17 references, floor candidates, transfer faces, fixed connector locations, issues, scenario_template and mechanics_sha256 |
| i2p_mechanics_check | Repeat model inputs and add mechanics_sha256 and scenario | Independent stability, load_path, member checks, issues and check_sha256 |
| i2p_mechanics_feedback | Repeat check inputs and add check_sha256 and search | Bounded support comparison, reviewed inputs for replay and feedback_sha256 |

Each call reconstructs the study. Retain root archive bindings and any study.bom.checkpoint. The G19 motion scenario is separate. A changed design, record, layout, mass, limit or force invalidates the relevant downstream digest. Digests check consistency only. They cannot authenticate a source or record an approval.

A result with ok=true can still report FAIL or INCOMPLETE. REVIEW means that no checked criterion blocked the stated model. Inspect rigid_only for parts without a strength check. Null evidence stays unresolved. Invalid fields, inconsistent geometry or stale digests are request errors. All three calls retain CONCEPT_ONLY, HOLD, structural_qualification=NOT_RUN and production_release=NONE. Keep the separate [reviewed cabinet load](STRUCTURAL-LOAD.md), [vertical strength](VERTICAL-PANEL-STRENGTH.md) and [stiffness](STRUCTURAL-STIFFNESS.md) workflows for their respective evidence.

## Scenario

Use the original global XYZ frame with Z up. G19 geometry is normalized to eight decimal places in mm before exact arithmetic. Supply decimal strings for physical quantities. Coordinates are three-element arrays. Provide a source for the scenario and each member, hardware group, transfer, support and load case. Identify the specification, its applicability, direction, assumptions and relevant limits. Free text is a declaration.

- Set gravity_m_s2 and min_tipping_margin_mm to positive values. The lowest face defines the floor. The assembly anchor confers no floor restraint.
- Key members by every part ID. Each entry is null or has source, kind, density_kg_m3 and properties. The model uses uniform gross boxes for block, panel and sheet_metal. Check omissions such as holes, banding, coatings and unlisted contents. Use "G17" for an available density or give the same value. For independent parts supply the actual applicable density. Unsupported shapes, unresolved G19 decisions and upstream issues block calculation.
- Key hardware by every G17 item ID. Use null or give source, part_id, point_mm and unit_mass_kg. Choose one listed owner and one justified lumped location inside that part for the whole quantity. Use "G17" or match a known unit mass. Otherwise provide sourced unit mass. Do not distribute an item arbitrarily. Stability includes these masses. The load path reports member mass separately and applies the item weights as concentrated forces.
- Key transfers by every returned interface ID. Use null or give source and capacity. For a DOWEL or SCREW the exact G19 points are fixed. For REST, BOND, TENON and WELD add points_mm with 1–64 distinct points on the common face. Limit the total to 128. Each point transmits force only. Number points from one in order, for example C001:1. FREE contributes no force. Moving, separated and flexible joints cannot be screened as rigid connections.
- A capacity is null or a set of per-point allowables in N. REST only takes compression_allowable_N and must have zero tangential demand and no tension. Other methods also require tension_allowable_N and shear_allowable_N. The registered linear interaction combines signed axial utilization with resultant shear utilization. Provide a justified per-point basis. Adding artificial transfer points cannot establish additional strength.
- Supply 3–32 distinct non-collinear floor supports. Each needs id, part_id, point_mm, friction_coefficient, normal_allowable_N and source. Points must lie on their owner's bottom face at floor level.
- Supply 1–8 load_cases. Each needs id, source, point_loads, uniform_vertical_load_N and reactions. Up to 16 point loads each have id, part_id, point_mm and force_N. Positive Z points up. Reserve the hardware: and udl: prefixes. The UDL map covers every part, including zeros. Enter total downward N over the full span, excluding self-weight. Only BEAM_X takes a nonzero UDL.

For example, a single case on a three-part model might use the following input. Replace all illustrative evidence and quantities with the applicable engineering basis.

```json
{
  "id": "shelf_service",
  "source": "Illustrative uniform load for a numerical exercise",
  "point_loads": [],
  "uniform_vertical_load_N": {"L": "0", "shelf": "100", "R": "0"},
  "reactions": null
}
```

## Equilibrium and member models

Null reactions request a unique vertical force and moment solution, with at most 64 unknowns. Redundant contacts can leave infinitely many assignments. UNDERDETERMINED retains INCOMPLETE. An inconsistent vertical system fails that model. For lateral loading, larger systems or independently determined sharing, give reactions with joint_forces_on_from_N and support_reactions_N. Cover every transfer point and floor support ID with an XYZ force in N. Use signed decimals or bounded exact fractions. Joint forces act on the first part in part_ids. The opposite force acts on the second. Positive axial force denotes tension. The solver checks every body, global equilibrium, floor compression, normal limits and friction.

The registered engineering.rigid_body_stability operation shifts Z to the floor, reports the combined mass center in that frame and checks the pressure point against every edge. Its display distance is approximate. Decisions use exact inequalities. This check runs even for unresolved reaction sharing or a lateral case without a ledger. The engineering.cabinet_load_path_check operation independently evaluates the same resultant in the original geometry. Inspect pending_cases and both statuses. A negative reaction invalidates the proposed contact state. No nonlinear redistribution follows.

| Member kind | Required properties | Applicability |
| --- | --- | --- |
| RIGID | null | Equilibrium only. Member stresses and deformation remain unassessed. |
| BEAM_X | elastic_modulus_MPa, shear_modulus_MPa, shear_correction_factor, allowable_bending_MPa, allowable_shear_MPa, max_deflection_mm, min_span_to_thickness, max_deflection_to_span | Simply supported X span with centered end reactions and uniform loading. Returns shear, moment, gross stresses and bending plus shear deflection. Point loads or incompatible restraints leave the beam check incomplete. |
| COLUMN_Z | elastic_modulus_MPa, allowable_compression_MPa, allowable_tension_MPa, elastic_compression_limit_MPa, elastic_tension_limit_MPa, effective_length_x_mm, effective_length_y_mm, buckling_safety_factor, max_abs_axial_change_mm | engineering.vertical_member_strength_check reuses the actual equilibrium ledger. Reviews section peaks, axial change and ideal Euler bounds. Eccentric compression leaves combined stability unresolved. |

For an unresolved beam or column use null properties. Only use "G17" for elastic_modulus_MPa when the record's modulus_mpa applies to the stated direction and conditions. A reference strength, catalog rating or density never becomes an allowable automatically. The model excludes local bearing, net-section stress, dynamic effects, buckling interaction, actual stiffness sharing, fatigue, creep and physical validation.

## Feedback

Inspect issues by case_id, target and code. Take span or section changes back to G16, material evidence to G17, fabrication changes to G18 and connection changes to G19. Rebuild upstream studies and revisit G14–G15 constraints before accepting a revised concept.

For support positions only, use search with source and positions_mm mapping selected support IDs to lists of candidate XYZ points. Include the baseline positions if they should compete. All cases must request automatic vertical reactions within the solve budget. The full Cartesian product is limited to 32. The tool preserves support owners, capacities, friction, demands, materials and other geometry. Invalid combinations receive diagnostics. Among REVIEW results it maximizes the minimum squared pressure-point distance to any edge across cases. Ties prefer fewer moves, then lexicographic coordinates in sorted support-ID order. NO_WITNESS_IN_DOMAIN describes only that finite set.

To review a candidate, replace only scenario in the original check arguments with proposal.scenario. Verify check_sha256 against proposal.result. No call writes a revision, changes CAD, authorizes purchasing or controls equipment.
