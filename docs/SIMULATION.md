# G21 member simulation

The offline provider `i2p.solid_fem` analyzes **one rectangular member** of a pinned [G20 static check](MECHANICS.md). It uses the registered Python standard-library operation `engineering.hex8_thermoelastic`. It requires no external installation. Gmsh, CalculiX and commercial CAE bindings retain their own availability states.

## Replay

| Tool | Inputs | What to inspect |
| --- | --- | --- |
| i2p_simulation_model | G20 check inputs, check_sha256 and analysis | Scope, part and case, G20 issues, mesh budgets, boundary and simulation_sha256 |
| i2p_simulation_solve | Repeat model inputs and add simulation_sha256 | Both grid summaries, analytical comparison, refined solution, plots_svg, solution_sha256 |
| i2p_simulation_optimize | Repeat solve inputs and add solution_sha256 and alternatives | Per-thickness screening, lightest listed witness and required assembly recheck |

Preserve the original study, root archive bindings and optional study.bom.checkpoint. The tools reconstruct each earlier result before consuming its digest. They reject stale inputs and never accept user-supplied meshes or solutions as verified results. Hashes bind replay, not approval. Different numerical runtimes can change the last bits of a solution. Repeat the solve in the active runtime before optimization.

The geometry is the G19 nominal box in mm. If a component checkpoint is present, the existing adapter verifies its files and G17 member identity. G21 also compares the CAD report volume with the box volume using a relative numerical guard of 1e-7 and absolute guard of 1e-6 mm³. This is a consistency check. The mesher does not import arbitrary STEP topology, cutouts, layers or joint details. Add origin_mm to local nodal XYZ to return to assembly coordinates.

## Analysis contract

The following example shows the analysis object for an existing uniform beam case. Its values are illustrative numerical inputs. Source material applicability, boundaries and acceptable discrepancy limits for the intended study.

```json
{
  "part_id": "shelf",
  "case_id": "normal",
  "source": "Illustrative isotropic numerical exercise",
  "poisson_ratio": "0.25",
  "divisions": [64, 1, 2],
  "thermal": null,
  "isolated": null,
  "limits": {
    "max_displacement_mm": "0.2",
    "max_von_mises_MPa": "10",
    "max_strain": "0.01",
    "max_mesh_displacement_change": "0.15",
    "max_mesh_stress_change": "0.25",
    "max_reference_error": "0.11"
  }
}
```

Use decimal strings for quantities and integer counts for divisions. The analysis uses constant homogeneous isotropic properties. Confirm suitability for the actual material, especially directional panels, composites and timber. A material name alone cannot supply this assumption. Provide Poisson ratio from −0.8 through 0.45 and Young modulus from 0.01 through 10⁷ MPa. The G20 case must have balanced forces and moments. Every original issue remains visible.

| G20 kind | Boundary and loading | Mechanical reference |
| --- | --- | --- |
| BEAM_X | Zero Z displacement on both X end faces. Minimal in-plane restraints at mid-depth remove rigid motion. Uniform top traction uses the external G20 UDL total. | Mean midspan downward movement against the G20 bending plus shear deflection. Mismatch between G20 shear modulus and E / (2(1+ν)) yields INCOMPLETE. |
| COLUMN_Z | Zero Z displacement at the base, three in-plane restraints to locate the base. A centered top compression resultant replaces local force points. Interior, lateral or eccentric demands are ineligible. | Mean top shortening against the G20 first-order result. The G20 stability decision stays separate. |
| RIGID | Independent CLAMP_Z trial with the whole bottom face fixed. Give isolated with source, elastic_modulus_MPa and face_force_N as an XYZ resultant distributed over the top. | No G20 deformation reference. This new traction replaces all non-self-weight demands in this isolated study. |

All cases reuse the G20 gross member weight as a downward body force. The load mapping excludes local contact stress and load sharing. Set isolated to null for beams and columns. A new restraint, section or material requires a new upstream review.

Optional thermal takes source, axis (x, y or z), low_face_C and high_face_C at the minimum and maximum coordinate faces, reference_C for stress-free temperature, conductivity_W_mK and expansion_per_K. Other faces are insulated. Temperature is steady, with no heat generation. Positive face_heat_in_W denotes heat entering the body. The heat solution drives isotropic expansion, with no mechanical feedback into conductivity. For thermal cases the analytical comparison uses a second mechanical-only solution.

## Discretization and checks

The mesher creates regular eight-node bricks with positive Jacobian and full 2×2×2 Gauss integration. Both grids must satisfy all limits. The refined grid doubles each coarse count. Require even X and Z counts for beams. Each direction allows up to 256 elements after refinement. The per-grid limits are 1,200 elements, 2,300 nodes, aspect ratio 20 and 70 million for the product of displacement degrees of freedom and squared band-width bound. The longest index direction runs slowest in node numbering to keep the band narrow.

Use the model's inputs plus divisions to repeat one grid with the standalone math operation. It takes numeric size_mm, divisions, kind, elastic_modulus_MPa, poisson_ratio, self_weight_N, face_force_N and thermal (numeric values, no source, or null). The mesh uses zero-based connectivity with local signs ordered lexicographically from (−,−,−) to (+,+,+), Z changing fastest. Multiply node indices by three and add 0, 1 or 2 for X, Y or Z reaction indices.

The solver assembles a symmetric lower band, eliminates prescribed degrees of freedom and performs Cholesky factorization in binary64. A pivot at or below 1e-12 times the original diagonal blocks the result. It checks free residuals against 1e-7 times the load scale and reaction force and moment balance against 1e-6 times the external force scale and its product with the longest side, respectively. Force scales have a 1 N floor. The thermal solution is compared with the exact one-dimensional slab temperature and heat rate, with a 1e-7 K guard and 1e-7 relative heat guard with a 1 W scale floor. These are numerical diagnostics only.

- The fields arrays give each cell's maximum Gauss-point von Mises stress, the stress and total strain at that point, and the largest absolute strain component across all integration points. Tensor order is xx, yy, zz, xy, yz, xz. Strain shear components use engineering shear. Displacement is in mm, stress in MPa and strain dimensionless.
- The displacement limit applies to the largest nodal vector norm on either grid and to the absolute analytical response when available. Both grids must meet stress and strain limits. Absolute strain components above 0.02 flag the linear model for review. The maximum displacement and maximum stress changes are divided by the refined magnitudes with floors of 1e-10 mm and 1e-9 MPa. Reference error uses the analytical magnitude with the same displacement floor. Discrepancy tolerances are fractions strictly between zero and one.
- The SVG fields show one central Y layer, choosing the lower layer when even. Extrema and colors apply to that slice. The deformation diagram projects the low-Y nodes of that layer, labels displacement amplification and shows the original outline. Axes scale independently. Use the complete numerical fields for global peaks.
- Check local_status and overall status. An upstream failure cannot be cleared by the local solution. FAIL identifies a violated criterion. INCOMPLETE includes mesh, applicability and reference concerns. REVIEW is conditional. Two grids do not demonstrate asymptotic convergence. Full integration can underestimate bending deflections, and ideal restraints can create mesh-dependent stress peaks.

## Candidate thicknesses

Provide alternatives with source and thickness_mm containing 1–6 distinct positive decimal strings different from the original. Only BEAM_X is eligible. The study fixes span, width, external load, gravity, density, properties, thermal conditions, mesh counts and limits. It recomputes self-weight, the registered beam reference, section checks and both finite element solutions. The lightest listed candidate meeting the local criteria is reported for review. An invalid mesh gets a trial diagnostic. NO_WITNESS_IN_DOMAIN only describes the listed options.

The result never edits geometry, reapplies a support reaction or approves a design. Rebuild G16–G20 including clearances, joint placement and revised weights. All calls remain CONCEPT_ONLY with manufacturing on HOLD. No large deformation, contact, buckling solution, fatigue, transient heat, fluid flow, physical rating or machine execution.

## Formulation references

- [CalculiX eight-node full-integration brick and bending limitations](https://web.mit.edu/calculix_v2.7/CalculiX/ccx_2.7/doc/ccx/node26.html)
- [Linear thermoelasticity and weak coupling](https://comet-fenics.readthedocs.io/en/latest/demo/thermoelasticity/thermoelasticity.html)
