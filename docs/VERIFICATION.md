# G24 numerical verification and sensitivity review

This read-only workflow tests the stability of a [G22 static](ASSEMBLY-CONTACT.md) or [G23 dynamic](DYNAMICS.md) result against nested STEP grids and declared input changes. It retains design failures and missing evidence even when two meshes agree. No measured validation, safety factor, probability of failure, physical qualification or manufacturing approval is implied.

## Choose the starting evidence

Use the G22 CadQuery/OCP interpreter and the original source, grid, scenario and one of the original STEP routes. A standalone component checkpoint must still verify. An uploaded STEP must carry its original bytes and digest. Input field names, units and modeling restrictions are inherited from the selected calculation. Use JSON numbers. Keep the same host and numeric representations during replay.

| Scope | Repeat | Additional digests |
| --- | --- | --- |
| Static | i2p_contact_solve inputs | solution_sha256 |
| Modal | i2p_dynamics_modes inputs | modes_sha256 |
| Forced response | i2p_dynamics_response inputs | response_sha256 |

These inputs are cumulative. The original mesh_sha256 is always required. The modal route includes mode_count. The response route includes excitation. Do not send partial groups or substitute a comparison digest. A balanced solution is required. For nonlinear contacts use the static route. The dynamic route retains the G23 restriction to stationary restraints and bonded interfaces.

1. Call **i2p_verification_plan** with the chosen evidence and criteria. Inspect baseline, selected and plan_sha256. This step does not establish convergence.
2. Call **i2p_verification_refine** with all those inputs plus plan_sha256. Each round reclassifies the original STEP, repeats the selected solver and records the actual grid, digests, counts and comparisons. Check convergence, issues, final and refinement_sha256.
3. Call **i2p_verification_assess** with all refinement inputs plus refinement_sha256 and cases. It reconstructs the refinement before testing cases on the last solved grid. Review grade, nominal, sampled_ranges, cases and review_routes. No route is executed automatically.

A new source, limit, mesh, mode count or excitation needs fresh dependent digests. To inspect a final field, rerun the originating solver using the reported grid and its new pins. A changed topology needs a new interface review. Do not promote the last solved grid on the basis of a blocked refinement.

## Criteria and grid selection

The following values illustrate a numerical review policy. Choose a documented tolerance and adequate mode count for the quantity of interest.

```json
{
  "source": "Synthetic numerical check for a restrained assembly",
  "max_rounds": 2,
  "planes_per_round": 2,
  "max_change": 0.05,
  "min_similarity": 0.9
}
```

Use 2 or 3 rounds with 1 to 3 planes per round. max_change is a positive fraction from 1e-8 to 0.5, used for both mesh and input comparisons. min_similarity lies between 0.5 and 1. A static study ignores the similarity threshold. Budget at least three cuts to cover all axes. G22 element and work limits and the G23 limit of 384 free translations still apply. Use a smaller study if the solver cannot resolve all relevant geometry within those limits.

Each occupied element proposes an interval along each axis. The heuristic combines static equivalent stress relative to the global peak, twice the largest normalized same-body neighbor stress jump, modal edge translation differences, body-level geometry discrepancy, and an indicator for a dynamic peak or fatigue location. A small baseline weight keeps unloaded cells eligible. The score also weights interval length relative to the model span and the local longest edge. See selected[].factors for the contributing values. These weights prioritize work and have no calibrated error interpretation.

For each interval, retain the highest scoring element. Prefer directions that have received fewer cuts, then higher scores. Select at most one midpoint per direction while respecting spacing and brick aspect limits. Cuts traverse the shared Cartesian grid, including other bodies. This permits conforming shared interfaces but does not provide arbitrary local remeshing. Examine thin features, holes, curved areas, support footprints and critical stress locations independently.

## Reading successive comparisons

- Compare per-body displacement, equivalent stress, strain and occupied volume, boundary and interface areas, resultant vectors and peak interface utilization. Flag changed contact state sets and missing metrics. For dynamics include mass, the lowest frequency and each matched modal frequency. Include peak displacement, acceleration and known harmonic fatigue damage where available.
- Scalar changes use the magnitude of the difference divided by the absolute **new** value, floored at 1e-10 in the corresponding units. Interface resultants use vector distance divided by the new norm with a 1e-8 N floor. For each harmonic or pulse channel use the maximum absolute difference at corresponding samples divided by the new channel peak, floored at 1e-10. Sampling, limits and loads are fixed during refinement. This screen cannot rule out missed peaks or a moving stress singularity.
- The registered engineering.modal_correlation operation uses shared body ID and XYZ node positions. Compute the modal assurance criterion as the squared normalized inner product of unweighted translation vectors. Maximize total similarity across all one-to-one assignments of up to 12 modes. Check the weakest pair too. Missing original nodes, a vanishing restricted vector or a low match prevent a stable comparison.
- Adjacent reference frequencies within a relative gap of 1e-5 form a cluster. Orthonormalize the two matched sets and subtract the total projection loss from one, clipped to [0, 1], for a conservative lower bound on squared directional overlap. This allows a rotated basis for a repeated mode. A rank loss gives zero. Increase mode_count and reconsider a cluster cut off at the last returned mode.
- STABLE requires two consecutive acceptable comparisons, refinement along all three axes and an increase in occupied elements for every original body. ROUND_LIMIT, NO_INTERVAL, NO_MESH_GROWTH, INTERFACE_INVENTORY and REFINEMENT_BLOCKED leave the grid unverified. Invalid evidence and unsupported solver errors reject the request. All reported static and dynamic findings on the selected grids remain visible.

This is a successive-change screen on nonuniform grids. It does not estimate an observed order of accuracy or a grid convergence index. Recheck other grids, independent benchmarks and physical evidence before relying on a prediction.

## Sensitivity cases and return routes

Supply one to four distinct sourced cases. The following example assumes the named part and bond exist and static forces are nonzero.

```json
[
  {
    "id": "Reduced joint stiffness",
    "source": "Illustrative sensitivity assumption only",
    "materials": {},
    "interfaces": {"P01:P02:z": {"normal_factor": 0.9, "tangential_factor": 1}},
    "static_force_factor": 1,
    "dynamic_force_factor": 1
  },
  {
    "id": "Material and load",
    "source": "Illustrative combined perturbation only",
    "materials": {"P01": {"elastic_modulus_factor": 0.97, "density_factor": 1}},
    "interfaces": {},
    "static_force_factor": 1.03,
    "dynamic_force_factor": 1
  }
]
```

Each factor multiplies the original value and must be between 0.01 and 100. Material and interface maps name existing records only. Use 1 for unchanged values. Density must affect gravity or a modal study. The force factors scale all declared face resultants in the corresponding load map. Gravity and prescribed motions stay fixed. Changes to inactive loads, duplicate cases, missing evidence and altered acceptance criteria are rejected. Verify the applicability of unchanged strength, damping and fatigue declarations to each case.

The sampled ranges include the nominal result and report which case produced each endpoint. They cover only metrics present across all cases. Compare each trial with the final nominal solution, using the new trial in the denominator. The same mesh is reused, so additional discretization error in a perturbed case is possible. A sensitive case should receive its own complete refinement. No interpolation or statistical confidence interval is supplied.

| Grade | Interpretation | Next step |
| --- | --- | --- |
| BLOCKED | Any reported nominal or case failure | Review the design, load and limits and repeat the affected analysis. |
| UNRESOLVED | No failure, but insufficient convergence, excessive sensitivity or missing evidence | Inspect issues and follow review_routes to the originating workflow. |
| CONDITIONAL | Stable selected metrics and no blocking finding for the sampled inputs | Seek independent verification and physical validation. |

The assessment preserves CONCEPT_ONLY, HOLD, production_release=NONE and applied=false. The host must review each proposed route and obtain new pins whenever a design or evidence item changes.

## Method background

- [NASA, Examining Spatial Convergence](https://www.grc.nasa.gov/www/wind/valid/tutorial/spatconv.html) discusses multiple grids and the additional assumptions of extrapolation.
- [D'Ambrogio and Fregolent, Higher-order MAC for the correlation of close and multiple modes](https://www.sciencedirect.com/science/article/pii/S0888327002914688) discusses subspace comparisons. The implementation uses the conservative projection-loss bound described above.

## Engineering optimization

See [G25 engineering optimization](ENGINEERING-OPTIMIZATION.md) for rectangular STEP search, conditional Pareto decisions and optional G13 capture. A sourced material can carry a prescribed linear thermal profile. Thermal expansion contributes to the equilibrium and mean stress. Omit thermal for the original isothermal model.
