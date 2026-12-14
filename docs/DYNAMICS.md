# G23 dynamics of restrained solids

Use this read-only study to compare the response of a [G22 STEP assembly](ASSEMBLY-CONTACT.md) to specified forces. Review the actual supports, material evidence and mesh before interpreting the results. The workflow never edits a component, changes a design revision or grants a load rating.

## Replay and review

All calls use the same G22 STEP route, CAD interpreter, grid, scenario and exact input evidence. Choose either a verified component checkpoint or bounded STEP bytes with their SHA256. Keep the original JSON inputs. Each stage reconstructs its predecessors, including the G22 static solution. Changed evidence, reader, grid, source, limits or results invalidate dependent pins. Recompute in one runtime and preserve numeric representations across transports.

| Tool | Required input | What to inspect |
| --- | --- | --- |
| i2p_dynamics_modes | Repeat the i2p_contact_solve inputs and add solution_sha256 and mode_count from 1 to 12 | modes_sha256, nodes_mm, owners, result, modes_svg |
| i2p_dynamics_response | Repeat the modal inputs and add modes_sha256 and excitation | response_sha256, response.harmonics, pulse_history, fatigue, issues, sweep_svg and pulse_svg when applicable |
| i2p_dynamics_compare | Repeat the response inputs and add response_sha256 and alternatives | candidates, ranking, recommendation, comparison_sha256 and applied=false |

Require a balanced G22 solution with stationary supports. Every prescribed translation must be zero. All modeled interfaces must be coincident BOND surfaces with positive normal and tangential stiffness. One solid needs an empty interface map. Reject mechanisms, singular or poorly conditioned systems, point fasteners, open or sliding contacts, and loads with no resultant on free coordinates. Static limit failures remain visible even when a dynamic calculation succeeds.

A modal review has 1 to 384 free translations. The returned mode count cannot exceed this number. Use a coarser model only if it still resolves the relevant features. Repeat the complete workflow after changing the grid. Compare shapes and frequency clusters, not just mode indices. Degenerate modes can rotate within their common subspace.

## Excitation

The illustrative numbers below are synthetic. For an actual review, identify the source, applicability, units, date and uncertainty of the loads, damping, limits and curves. Numeric fields use JSON numbers. Supply one fatigue decision per body, including null for missing data.

```json
{
  "source": "Synthetic single-body study, illustrative loading and limits",
  "damping_ratio": 0.03,
  "forces_N": {"P01:z+": [0, 0, 160]},
  "spectrum": [{"frequency_Hz": 5000, "cycles": 1000}, {"frequency_Hz": 10000, "cycles": 1000}],
  "pulse": {"duration_s": 0.000035, "end_s": 0.0002, "intervals": 400},
  "fatigue": {
    "P01": {
      "source": "Synthetic normal stress amplitude data for this example",
      "axis": "z",
      "mean_range_MPa": [-5, 5],
      "sn": [[0.0001, 1000000000000], [0.1, 10000000], [1, 100000], [10, 1000]]
    }
  },
  "max_damage": 0.5,
  "max_acceleration_m_s2": 1000000,
  "min_frequency_Hz": 1000
}
```

- The static scenario supplies gravity, mean forces, displacement and von Mises limits and bond capacities. Excitation adds in-phase signed global XYZ force **totals** on named extreme faces. G22 distributes them by tributary area. Damping ratio is a fraction between 0.00001 and 0.99 for every mode.
- Use up to 48 strictly increasing frequencies from 0.000001 to 100000000 Hz. Each is an independent steady block of 1 to 10¹² cycles. A sweep for exploration still assigns real weight to every listed block in the fatigue calculation. Revisit the duty cycle before any life interpretation. Add samples near resonances. The line between points is a visual guide.
- Use pulse=null to omit shock. With spectrum=[] supply a pulse. Its force multiplier is a half sine starting at static equilibrium, followed by free decay. Supply duration_s from 1e-8 to 1000, end_s between duration_s and 1000, and 16 to 512 intervals. The pulse endpoint is also sampled. PULSE_RESOLUTION flags fewer than ten intervals across the pulse or twelve per highest participating period, using a relative modal force cutoff of 1e-9. Refine timing and extend the window independently. Samples cannot bound intervening peaks.
- Budget two fields per harmonic and intervals + 2 per pulse. Fields times elements must be at most 18000 and fields times squared free translations at most 40000000. All G22 limits still apply.

## Calculation and interpretation

The registered Python operation engineering.bonded_modal_response shares the G22 brick stiffness, springs and boundary operators. Lump one eighth of each brick's mass onto each vertex. Total mass includes restrained nodes. Divide kilograms by 1000 in the mass matrix for N, mm and s. Solve the symmetric mass-scaled problem using Householder reduction and implicit shifted QL. Reject nonpositive or unresolved modes, relative eigen residual above 1e-6 or mass orthogonality error above 1e-8. No stress stiffening, evolving damage or geometric nonlinearity is modeled.

All modes participate in the response. mode_count controls only the returned shapes. Each relative_xyz array follows nodes_mm with maximum absolute component one and arbitrary sign. The projection exaggerates the first three shapes. effective_mass_kg reports directional participation on the free coordinates in XYZ order. For each mass-normalized mode, divide the projected harmonic force by the complex dynamic stiffness ωₙ² − ω² + 2iζωₙω. Convolve the underdamped impulse response with the finite half sine for sampled displacement and acceleration.

Harmonic peak amplitude maximizes the vector norm over phase. The displacement and equivalent stress bounds add static norms to alternating peaks at the same node or integration point. Bond utilization adds independently bounded normal and shear fractions. A bound alone above a limit leaves an unresolved envelope. Direct alternating, sampled or static exceedances fail their respective checks. Acceleration is the peak nodal norm in m/s². Pulse displacement and stress include the static preload. Critical locations include zero-based element, integration point and global coordinates in mm.

Fatigue uses one declared global normal stress component per body. Choose an applicable axis and supply 2 to 32 pairs of strictly increasing positive stress **amplitude** in MPa and decreasing cycles to failure. Verify the curve's validity for the whole stated signed static mean range. No mean correction, multiaxial reduction, extrapolation or endurance plateau is assumed. Interpolate in log stress and log cycles. Accumulate the sum of applied cycles divided by cycles to failure at each integration point, then select the largest known sum. Inspect the critical point's block contributions. A missing curve or out-of-range nonzero amplitude or mean leaves coverage incomplete. Partial known damage can already exceed the limit. No such partial result yields a life estimate.

max_damage is positive and at most one. blocks_to_limit divides that threshold by the complete positive damage for one repetition of the entire harmonic schedule. It excludes shock, startup, bond fatigue, wear and load sequence effects. A pulse alone returns fatigue_scope=NOT_RUN. Never convert this screening index to a guaranteed lifetime.

## Comparing alternatives

Supply one to three distinct objects with id, source, damping_ratio and stiffness. Use an empty stiffness map for damping alone. Otherwise key it by existing interface IDs, each with normal_stiffness and tangential_stiffness in N/mm³. Document the replacement values and continued applicability of the unchanged force, capacity and fatigue evidence. All other numerical inputs are fixed. The report includes the exact trial scenario and excitation to replay each candidate.

Inspect the top-level status and issues, including inherited geometry and static findings. The comparison ranks only REVIEW candidates, including the baseline, by smallest maximum displacement across harmonic bounds and pulse samples, then acceleration and ID. No eligible option yields a null recommendation. The result covers only the supplied alternatives, loads and time window. Recheck moved resonances, geometry, thermal conditions and physical tests before a design change. Authority remains CONCEPT_ONLY and manufacturing stays on HOLD.

## Method references

- [LAPACK symmetric tridiagonal eigenproblem](https://netlib.org/lapack/explore-html/d3/d16/group__steqr_gae8593ab61b05d1e359450d5547b007696.html)
- [Abaqus mode-based steady-state dynamics](https://docs.software.vt.edu/abaqusv2025/English/SIMACAEANLRefMap/simaanl-c-steadystdyn.htm)
- [COMSOL Fatigue Module guide, stress-life and cumulative damage](https://doc.comsol.com/6.4/doc/com.comsol.help.fatigue/FatigueModuleUsersGuide.pdf#page=83)

These references describe methods. No external solver or supplied material database is used.

## Engineering optimization

See [G25 engineering optimization](ENGINEERING-OPTIMIZATION.md) for rectangular STEP search, conditional Pareto decisions and optional G13 capture. A sourced material can carry a prescribed linear thermal profile. Thermal expansion contributes to the equilibrium and mean stress. Omit thermal for the original isothermal model.
