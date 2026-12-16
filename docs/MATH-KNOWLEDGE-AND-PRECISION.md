# Mathematical knowledge and numerical precision

Policy version: 1.0.0. The executable registry answers how to compute; the knowledge catalog answers what mathematical or engineering basis is used, under which assumptions, with what evidence. Do not conflate the two.

| Kind | Meaning |
|---|---|
| theorem | Proved mathematical statement |
| mathematical_formula | Exact identity or relation within explicit assumptions |
| mathematical_constant | Universal value defined symbolically; e.g. pi |
| exact_conversion | Exact units/defined ratios; e.g. mm^3 to m^3 |
| empirical_formula | Data-fitted relation with coefficients, source, range and uncertainty |
| engineering_model | Idealized physical or design relationship with assumptions |
| numerical_algorithm | Computational method and numerical error checks |
| heuristic | Practical rule without proof of general optimality or empirical calibration |
| numerical_tolerance | Computational comparison/convergence threshold, not process tolerance |

Catalog sources: the category-specific directories under engine/domain/src/i2p_math/knowledge/, with metadata.json and the generated catalog.json index. Edit category entries and run npm run sync:knowledge. Each entry has a stable ID, version, kind, statement, applicability and links to the executable algorithms. All 51 public algorithms have knowledge links (70 public catalog entries, catalog version 1.36.0). Use i2p_algorithms with knowledge_kind to retrieve a category. Empirical formulas currently have zero validated entries; add them only with experimental/published data, units, fit method, coefficient provenance, applicability range, uncertainty and tests. Material properties and machine settings are sourced engineering parameters, not mathematical constants.

## Selecting and registering a calculation

Keep numerical operations in Core. The plugin chooses the task and validates its inputs. Use a registered method when its units, range, assumptions and accuracy match. Review the source and applicable limits before adding a method. Record the evidence, error bounds, versions and reproducible checks. Rebuild derived catalogs from the authoritative entries. Never rely on a missing or mismatched native implementation.

For panel work, check stock sizes, thickness, orientation, kerf, machining allowances and fixture limits before ranking a layout. Keep infeasible cuts and missing inputs visible. Solver results cover only the declared domain. See the [operator methods](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/LAYERS-AND-ALGORITHMS.md) for earlier algorithm and process coverage.

## Eight fractional decimal places

Default human-readable numerical representation uses at most eight digits after the decimal point, with trailing zeros removed. Examples: 3.14159265, 2.71828183, 1.41421356, 1.61803399, 0.33333333, 277.5, 18. The symbolic definitions remain authoritative for constants. The rounded values are presentation approximations, not substitutes for full-precision constants in computation.

Keep full native double precision in numerical algorithms, iterative calculation, residual checks, geometry and machine-readable interchange. Preserve original user/source data and immutable revision hashes. Never round every operation. Distinguish numeric precision from physical tolerance and observed accuracy; use fewer digits when appropriate. Nonzero quantities that would display as zero, such as the exact cubic millimetre conversion factor 1e-9, use scientific notation with no more than eight fractional mantissa digits. Large values (absolute value >= 1e21) may also use scientific notation. This is a display policy, not a change to SI conversion, solver thresholds or manufacturing tolerances.

Python presentation formatting lives in i2p_math/precision.py. C++ formatting and constants remain in native/numeric_policy.hpp. The compatible cabinet parameter-form summary uses product/display-number.js. Machine-readable solver outputs and CAD geometry retain full precision. The cabinet review, new human-readable verification summary and drawing dimensions use the display rule. Legacy and third-party artifacts may retain other presentation formats; do not rewrite historical evidence. Existing solver algorithm versions remain unchanged for this metadata/presentation change.

The engineering.worst_case_linear_chain operation uses bounded decimal-string millimetre intervals and integer coefficients, evaluated exactly with Python Decimal. Preserve these exact strings in machine-readable declarations and results; default numeric display rules do not change the input limits. Its formula is mathematical, not a statistical or empirical tolerance model. Combine repeated physical variables algebraically before independent interval evaluation. See [tolerance and fit](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/TOLERANCE-FIT.md).

The engineering.straight_axis_zone algorithm checks declared straight fitted-axis endpoints in a fixed orthonormal datum using exact Decimal squared distances. Convexity bounds the full straight segment; triangle inequalities guard the declared endpoint error. No square-root rounding determines acceptance. This is a restricted geometric model, not implementation of every GD&T standard rule. See [datum and inspection](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/GDT-INSPECTION.md).

The engineering.sampled_plane_fit and engineering.sampled_direction_zone algorithms use exact Fraction covariance/projection comparisons, with a scaled double-precision symmetric eigensolver for the candidate normal. Approximate eigenvalues and RMS/width values are diagnostics, not rounded acceptance criteria. Exact rational positive-definiteness and normalized width certificates bound sampled minimum width; fixed-direction zones use exact squared widths and declared error bounds. See [surface inspection](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/SURFACE-INSPECTION.md).

The engineering.sampled_circle_fit and engineering.section_cylinder_fit operations use bounded local candidate fitting, existing covariance/eigensolver functions and exact Fraction radial-distance comparisons. Candidate radial widths prove sampled upper bounds, not globally optimal minimum zones or measured size. The numerical fit and radius outputs are diagnostics; a guarded fixed-reference FAIL cannot be relabeled as a minimum-zone failure. See [bore inspection](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/BORE-INSPECTION.md).

The engineering.bounded_radial_zones algorithm encloses finite-sample optimal width and inner/outer diameter objectives over a declared continuous box. It uses exact scaled integers and outward integer-square-root distance bounds; the grid is a representation of endpoints and midpoint witnesses, not a replacement of the continuous domain by discrete samples. Report optimality and measurement-error intervals separately. A search budget is a computational limit, not a manufacturing tolerance. See [bounded radial optimization](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/RADIAL-ZONE-OPTIMIZATION.md).

The engineering.material_condition_allowance and engineering.measured_radial_clearance operations use exact scaled integer interval arithmetic for declared material departure, theoretical boundaries and ideal parallel envelope clearance. Do not use rounded diameter estimates, LS residuals, or bounded sampled envelopes as measured functional size or uncertainty evidence. See [functional size inspection](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/FUNCTIONAL-SIZE-INSPECTION.md).
