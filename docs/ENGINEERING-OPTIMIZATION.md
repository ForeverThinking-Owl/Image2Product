# G25 engineering optimization

Use this local concept study to compare a **finite set of rectangular STEP designs** under the same declared loading and verification requirements. It integrates prescribed thermal expansion, static equilibrium, optional modal or forced response, geometry checks and sampled input sensitivity. The search can return no verified design. It does not calculate a reliability probability, perform a service qualification, approve procurement or edit a reviewed revision.

## Workflow

Start with the exact [G22](ASSEMBLY-CONTACT.md) solve inputs and solution_sha256. For modal analysis also include mode_count and modes_sha256. For forced response additionally include excitation and response_sha256 from [G23](DYNAMICS.md). Use [G24](VERIFICATION.md) criteria and one to four cases, without its plan or refinement digests. G25 generates those digests afresh for every design. Keep numeric representations and the CAD runtime consistent across replays.

| Tool | Additional fields | Decision |
| --- | --- | --- |
| i2p_engineering_plan | space, optionally case_sha256 | Inspect the actual STEP body inventory, baseline, critical locations, number of trials, prior proposal and engineering_sha256. |
| i2p_engineering_search | Repeat plan inputs and add engineering_sha256 | Inspect candidates, exclusions, governing cases, ranked, pareto, best and search_sha256. The original design is C000. |
| i2p_engineering_select | Repeat search inputs, add reviewed_search_sha256 and candidate_id from the reviewed Pareto set | Recompute the search and reject stale or ineligible choices. Review the selected geometry, refinement, assessment and per-case samples. Optional remember defaults to false. |

All calculations use the G22 concept CAD environment. Provide either the original STEP base64 with SHA256 or a verified standalone component checkpoint. Earlier solutions and user-provided scores are never accepted in place of replay. A failed baseline can be diagnosed if equilibrium is solved. Resolve unsupported geometry, missing inputs, singular models and invalid studies before searching.

## Define a space

This illustrative space assumes P01 is a 40 × 40 × 10 mm box with a 20 MPa common stress ceiling, no thermal profile, no fatigue schedule and no bonds. It tests the original and two new thicknesses in combination with the original and one alternate material. The prices and properties are synthetic.

```json
{
  "source": "Illustrative dimensional, material and cost study",
  "currency": "CNY",
  "cost_per_kg": {"P01": 8},
  "cost_per_mm2": {},
  "variables": [
    {"target": "P01", "field": "size_z_mm", "values": [8, 12]},
    {"target": "P01", "field": "material", "materials": [
      {
        "material": {
          "source": "Illustrative second material",
          "elastic_modulus_MPa": 18000,
          "poisson_ratio": 0,
          "density_kg_m3": 650,
          "max_von_mises_MPa": 20
        },
        "cost_per_kg": 7,
        "fatigue": null
      }
    ]}
  ],
  "bounds": [{"metric": "displacement_mm", "max": 0.0011}],
  "objectives": [
    {"metric": "mass_kg", "direction": "min"},
    {"metric": "cost", "direction": "min"},
    {"metric": "displacement_mm", "direction": "min"}
  ]
}
```

Provide one to three distinct target and field pairs. Every axis already includes its unchanged value, represented by null in choices. Supply one to seven **additional** options per axis. The Cartesian product including the baseline is capped at eight trials for static studies and four for dynamic studies. Review variable ranges against the actual constraints before starting. No design outside the supplied set is inferred.

| Field | Input | Meaning |
| --- | --- | --- |
| size_x_mm, size_y_mm, size_z_mm | values | Absolute positive size from 0.01 to 100000 mm, retaining the low-coordinate face. |
| shift_x_mm, shift_y_mm, shift_z_mm | values | Translation of the named body, including a support, by up to 100000 mm in either direction. |
| material | materials | Complete sourced replacement, cost_per_kg and a sourced G23 fatigue curve or null. Retain the common stress ceiling, temperature conditions and any existing fatigue axis. |
| bond | bonds | Target an existing BOND interface ID. Supply source, normal_stiffness, tangential_stiffness in N/mm³ and cost_per_mm2. Capacities remain fixed. |

Use at most six fractional decimal places for geometry options. Each part must be a closed axis-aligned box and every listed interface must be bonded. The fixed worker checks actual STEP corners, edges, planar faces, shell closure, tolerance and volume. It builds changed solids with the shared CAD routines and reads back every new compound. Only the generated STEP exporter timestamp is normalized to a fixed epoch for repeatable hashes. Original STEP bytes are never rewritten. This concept check grants no cabinet machining or external artifact approval.

Changed body order, interference, changed interface inventory and unverified grids cannot yield an eligible design. Named restraints and face resultants follow the part. Confirm the physical fixture can move with it. Applied force totals are held fixed, so surface traction can change with area. Check real contact footprints, adjacent parts, access, clearance and section suitability independently. The workflow cannot infer these conditions or replace upstream design checks.

## Thermal and dynamic assumptions

An optional thermal object in any sourced scenario material declares a linear temperature profile. Omit it for the original isothermal calculation. The numerical domain uses the same mm, N, MPa and s conventions as G22 and G23.

```json
{
  "axis": "z",
  "low_face_C": 20,
  "high_face_C": 22,
  "reference_C": 20,
  "expansion_per_K": 0.00001
}
```

Temperatures on the minimum and maximum coordinate faces are interpolated over the body. Each material source must justify its temperature profile and expansion coefficient. A replacement can change expansion_per_K while preserving the prescribed temperatures, reference and axis. The maximum absolute free thermal strain is limited to 0.02. For each integration point the equivalent isotropic thermal load uses (3λ + 2μ) times the scalar free strain and shape function gradients. Stress recovery subtracts free strain from each normal strain. The implementation shares the [G21](SIMULATION.md) brick load and stress operators.

The G23 static displacement and mean stress include the thermal preload. The alternating solution uses unchanged linear stiffness and mass. The sampled shock is superposed on the preload and its total stress accounts for free expansion once. Temperature-dependent stiffness, changing bonds, transient conduction, inter-body heat transfer, prestress stiffening and mechanical feedback into temperature are outside this model. See the [weak thermoelastic coupling formulation](https://comet-fenics.readthedocs.io/en/latest/demo/thermoelasticity/thermoelasticity.html).

## Evaluation and exclusion

Each candidate runs the G24 nominal refinement checks. The last solved mesh is used for the same declared input perturbations. A mesh can be reused within one call only for an identical geometry and grid. All material, interface and loading states are solved independently. For sensitive cases perform additional case-specific mesh checks. Verify that evidence for common limits and fatigue curves applies to all selected materials and loads.

Only a CONDITIONAL assessment can enter the registered optimization.discrete_frontier operation. One FAIL, unresolved finding, failed mesh check or unsupported case blocks that trial. Then apply up to 16 inclusive bounds and one to eight distinct ordered objectives. Minimize each metric except first_Hz, which is maximized. best is the lexicographic preference within the eligible set. pareto contains every nondominated eligible trial. Ties retain enumeration order. The result does not establish global optimality.

| Metric | Adverse value across nominal and declared cases on the final grid |
| --- | --- |
| mass_kg, cost | Maximum gross STEP mass and material plus bond cost. Supply a three-letter currency, one nonnegative rate per part and per bond. No labor, waste, freight or currency conversions. |
| displacement_mm, stress_MPa | Maximum static, harmonic envelope or sampled pulse value over all parts. Stress is von Mises. |
| strain | Largest static absolute strain component. |
| bond_utilization | Largest static utilization, harmonic bound or sampled shock value when bonds are present. |
| first_Hz | Lowest fundamental frequency for modal or forced studies. |
| acceleration_m_s2 | Highest forced-response nodal acceleration. |
| damage | Highest covered harmonic-block damage over parts. Missing or incomplete evidence prevents eligibility. Shock fatigue is excluded. |

Metrics may have different governing cases. Read nominal and governing together. An unresolved trial may still show diagnostics. Never adopt those values as a recommendation. A NO_VERIFIED_CANDIDATE result calls for evidence review, improved discretization or a different explicitly reviewed design space. Retain the limits.

## Selection and G13 reuse

The selected verification_inputs are a complete i2p_verification_assess request. For a new geometry, decode verification_inputs.step_base64 and compare its bytes against selected.step_sha256. An unchanged geometry may retain the verified input checkpoint. Replay G24 and compare assessment_sha256. Selection returns evidence and leaves applied=false. Retain the inputs, declared prices, source records and search result with the design review.

Only an explicitly requested remember=true on selection writes a local [G13](DESIGN-EXPERIENCE.md) record. Its content digest supports idempotent capture. The record contains the original geometry identity, correlated choices, selection, metrics and engineering evidence digests. It does not store the complete STEP or grant approval. A future case_sha256 must match the starting geometry and variable axes and fit the current option set. The prior tuple is evaluated early and the entire current space is still checked. Ordinary G12 matching skips these engineering-specific records.

All statuses remain CONCEPT_ONLY. Manufacturing stays on HOLD, production_release is NONE and machine execution is disabled.
