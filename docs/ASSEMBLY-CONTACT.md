# G22 STEP assembly contact

Use this read-only concept study for 1–8 solids with aligned planar interfaces. It couples the [G21 brick formulation](SIMULATION.md) across independently deforming bodies. It reads actual STEP solids, so a pin, hole or clearance needs geometry or a separate explicit interface declaration. The study is independent of approved cabinet intake, manufacturing jobs and design revisions.

| Tool | Supply | Inspect |
| --- | --- | --- |
| i2p_contact_mesh | source, grid and one STEP input | geometry, topology, interface pairs, mesh_sha256 |
| i2p_contact_solve | Same mesh inputs plus mesh_sha256 and scenario | Per-body equilibrium, contact states, stress_svg, status and solution_sha256 |
| i2p_contact_refine | Repeat solve inputs and add solution_sha256 and refinement | Refined solution, grid, fractional_changes and comparison_sha256 |

All calls re-read and classify the STEP. Stale inputs or changed evidence require a new review. Values are **JSON numbers** in mm, N, MPa, kg/m³ and m/s². Use source strings that identify the data, variant, applicability and assumptions. No calls install software, generate a revision or control equipment.

## STEP and grid

Choose a standalone G16 component checkpoint with component_id and component_sha256, or supply step_base64 and lowercase step_sha256 of the exact binary file. Never pass both routes. The component route verifies the receipt and artifact digest. A direct file is an external concept input with no G16 identity. The maximum is 1 MiB before encoding. Only local ASCII Part 21 files declaring millimetres, valid solids and compound nesting are accepted. External references, mixed units, overlapping solid interiors, coincident bounds and solids above 512 faces are rejected.

Use I2P_CAD_PYTHON or the configured CAD Python interpreter. The isolated concept reader accepts CadQuery/OCP pairs 2.7.0/7.8.1.1 and 2.8.0/7.9.3.1. This does not change the separate reviewed STEP validator's required versions. The worker runs the existing fixed OCCT transfer checks and uses solid classification in a temporary directory, with a 100-second budget per mesh. Use trusted files.

An example grid for a small numerical study follows. These are illustrative mesh criteria, not manufacturing tolerances.

```json
{
  "pitch_mm": [10, 10, 5],
  "planes_mm": {"x": [], "y": [], "z": []},
  "max_gap_mm": 0.05,
  "max_volume_error": 0.03,
  "max_sample_disagreement": 0.08
}
```

The common Cartesian grid includes every solid's axis-aligned bounding planes normalized to eight decimals, uniform subdivisions within each interval at most the requested pitch, then optional additional cuts in world coordinates. Refinement planes extend through the model. They can improve local resolution around a feature while preserving matching nodes. Limits include 128 intervals per axis, 64 added planes per axis, 0.0001 mm minimum spacing, 4,096 sampled cells per solid, 900 occupied cells in total and aspect ratio at most 25. Band work is limited separately. Close but distinct planes can make a grid unusable.

A cell belongs to a solid when its center is strictly inside. Its eight octant centers independently estimate disagreement with that occupancy. The result reports relative net volume error and the sum of mismatched sample volumes divided by CAD volume. Either criterion exceeding the declared bound yields INCOMPLETE. These estimates cannot bound local errors or guarantee preservation of a thin web, through hole, radius or clearance. Inspect the projections and CAD separately. Empty or face-disconnected meshes are rejected.

Part IDs P01 through P08 follow lexicographic bounding coordinates, then volume and centroid. Review the bounds before assigning properties. Nodes remain separate at coincident faces. A face such as P01:z+ consists of sampled outermost positive Z patches whose centers classify on the real STEP boundary. Only opposing extreme planes sharing transverse grid cells within max_gap_mm are paired. A pair ID such as P01:P02:z runs from the lower to the upper body in the indicated direction. Interior cavity walls, angled and curved contact, geometric interference after motion, new contact outside this list and fastener insertion are outside scope.

## Mechanical scenario

Supply source, gravity_m_s2, max_displacement_mm and all four maps below.

- materials maps every part ID to source, elastic_modulus_MPa, poisson_ratio, density_kg_m3 and max_von_mises_MPa. Confirm homogeneous linear isotropy and a suitable stress criterion. Self-weight acts down global Z using the occupied mesh volume.
- prescribed_mm maps selected face names to full XYZ translations. A zero vector fixes that face. Give at least one restraint and prevent rigid modes. Shared nodes require consistent values.
- forces_N maps face names to total XYZ forces. Resultants distribute by sampled patch area, then equally to four corner nodes. An empty map permits a displacement-controlled study.
- interfaces maps every discovered pair to an explicit declaration with method and source. No automatic stiffness or strength inference is made from G17–G19 hardware or geometry.

| Method | Law | Additional inputs |
| --- | --- | --- |
| FREE | No load transfer. Sampled overlap beyond 1e-8 mm fails. | None |
| CONTACT | Unilateral compression, tangential spring and Coulomb cap | Distributed properties, friction and max_penetration_mm |
| BOND | Bilateral compliant interface at zero initial separation | Distributed properties |
| SCREW or DOWEL | Bilateral connector springs at explicitly paired coincident nodes | Point properties and points_mm |

Distributed normal_stiffness and tangential_stiffness are N/mm³. Distributed normal_limit and shear_limit are MPa. Weight each by the paired node's tributary area. Point properties have the same names with stiffness in N/mm and limits in N per connector. Supply 1–32 distinct XYZ points each matching one paired node within 1e-7 mm. Both fastener labels share the spring model. No thread mechanics, local bearing, adhesive fracture or pretension is inferred. Closing of point-only interfaces beyond the numerical overlap guard flags missing bearing. These laws are alternatives per interface.

Example for one pair, using illustrative properties only.

```json
{
  "method": "CONTACT",
  "source": "Numerical exercise with declared normal compliance",
  "normal_stiffness": 100,
  "tangential_stiffness": 50,
  "normal_limit": 10,
  "shear_limit": 10,
  "friction": 0.3,
  "max_penetration_mm": 0.03
}
```

## Solution and refinement

The registered engineering.assembly_contact_hex8 operation uses axes_mm, bodies, max_gap_mm and scenario. The mesh response exposes the first three as inputs. Use null scenario to reconstruct topology. For the numerical operation only, omit descriptive sources from the scenario, materials and interfaces. The public contact tools require these declarations.

A banded Cholesky solve couples full-integration bricks and springs. For each pair, add relative normal displacement to the initial gap. Nonnegative separation opens the contact. Otherwise multiply penetration by the normal stiffness and limit the trial tangential force magnitude to friction times compression. Forces reported on the first body are equal and opposite to those on the second. This is a one-step proportional, small-motion secant iteration without stored slip history. Sliding and significant shear across a nonzero initial gap remain unresolved. Nodal utilization adds the absolute normal and shear force ratios. Exceeded limits or excessive penalty penetration fail screening.

The solver orders nodes by graph and coordinate sweeps. The product of DOF count and squared band width cannot exceed 85 million. Iteration is bounded by 40 steps and a cumulative work index of 350 million. The active set must be unchanged and free residual plus spring mismatch within 1e-8 of the load scale. The solver independently checks the capped forces on each body. The free residual guard is 1e-7 and body force and moment guards are 1e-6 relative to the load scale and that scale times model extent. The scale includes loads and reactions with a 1 N floor. Singular systems, nonconvergence, equilibrium concerns and strain components above 0.02 remain INCOMPLETE.

Inspect status, issues, the equilibrium ledger, peak cell centers, and force and gap data at every paired node. The SVG shows three undeformed maximum stress projections sharing one color range. Cells behind other solids can dominate a projection. Peak cell coordinates identify a region for review, not a qualified stress concentration.

Refinement requires a source, new planes_mm and max_change (a fraction from zero through one). The tool must add occupied elements, preserve the interface inventory and keep the original scenario. It reports relative changes in peak stress, displacement and resultant interface force using refined denominators with floors of 1e-10 MPa, 1e-10 mm and 1e-8 N. It carries forward earlier findings. Review changes in sampled support areas and mesh mass. Two grids cannot certify convergence or physical capacity. All results retain CONCEPT_ONLY, HOLD and production_release=NONE.

## Formulation references

- [Unilateral penalty contact](https://comet-fenics.readthedocs.io/en/latest/demo/contact/penalty.html)
- [Tangential contact and friction](https://doc.comsol.com/6.4/doc/com.comsol.help.sme/sme_ug_theory.06.088.html)

## Engineering optimization

See [G25 engineering optimization](ENGINEERING-OPTIMIZATION.md) for rectangular STEP search, conditional Pareto decisions and optional G13 capture. A sourced material can carry a prescribed linear thermal profile. Thermal expansion contributes to the equilibrium and mean stress. Omit thermal for the original isothermal model.
