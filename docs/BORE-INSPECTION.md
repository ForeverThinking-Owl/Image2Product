# Sampled bore fitting, form and axis inspection

> Historical revision reference. Product-specific commands below have been retired. For new work use [industry review](INDUSTRIES.md).

## Scope

The initial contract covers the existing cabinet's nominal cylindrical blind holes, using labelled transverse wall-ring samples in the externally realized fixed panel datum. It fits projected three-dimensional circles and a shared section-center cylinder candidate. It reuses the existing plane/covariance and straight-axis zone calculations. It does not fit arbitrary unsegmented scans, solve a globally optimal all-point cylinder or minimum-zone circle/cylinder, implement all normative roundness/cylindricity operators, verify instrument calibration, extract measured size conformance or certify physical fit/manufacturing. See the public [NIST reference-algorithm discussion](https://www.nist.gov/publications/reference-algorithms-chebyshev-and-one-sided-data-fitting-coordinate-metrology) for the distinction between least-squares and Chebyshev/one-sided fitting; this implementation is not that reference solver or a NIST qualification.

## Reviewed requirements

Optional bore_plan requires the existing reviewed gdt_plan and nominal joinery. It is independent of the separate surface_plan and interval fit model. Use i2p_furniture_parameters, review bore_preview and use actual user confirmation with i2p_furniture_save. Geometry or intent changes require a new review. Existing plans must be explicitly retained or removed with null; removing GD&T while retaining bore_plan is invalid. The closed object has one key, holes, a map containing exactly every reviewed GD&T hole ID (up to 1024). Each value is null (unresolved), or the following required fields, with the optional zone_search declaration described in [bounded radial optimization](RADIAL-ZONE-OPTIMIZATION.md):

- source_locator and applicability: real reviewed non-placeholder source and scope.
- section_plane_limit_mm, roundness_limit_mm, cylindricity_limit_mm: positive ordinary decimal-string mm limits, each <=100000. The section-plane limit controls whether a projected ring can be treated as a valid sampling section in this restricted model, not a general flatness requirement. Roundness and cylindricity limits are radial widths, not diametral size tolerances.
- min_span_fraction: positive decimal string <=1, the required fraction of nominal hole depth spanned by guarded sampled section centroids.

No invented tolerance or default zero error. The derived bore_model contains the existing nominal hole targets and form requirements, algorithm versions, counts, status and measurement_status=NOT_RUN. REQUIREMENTS_DECLARED requires nonempty complete GD&T requirements and a nonnull form declaration for every hole; otherwise INCOMPLETE. Actual measurements never modify the design revision.

## Registered mathematical operations

### Projected circle fit

engineering.sampled_circle_fit takes points_mm, section_plane_limit_mm, roundness_limit_mm and point_error_bound_mm. A ring contains 6..128 distinct three-element arrays of ordinary decimal-string mm coordinates (abs <=1e9, up to 24 fractional digits). Public math error bounds are nonnegative <=200000 mm. Points must be actual labelled transverse section samples; no sorting out bad points, automatic feature segmentation or interpolation of missing wall samples.

The existing orthogonal LS plane algorithm supplies the centroid and normal. Project centered points onto an orthonormal plane basis, normalize their scale, solve a conditioned two-dimensional algebraic center seed, and locally minimize the sum of squared deviations of radii from their mean. The local iteration uses at most 32 Gauss-Newton steps, up to 16 cost-decreasing backtracks and a 1e-9 normalized step threshold. Ill-conditioned, stalled or degenerate fits are INCOMPLETE. This is a bounded local solution, not a proof of a globally optimal geometric circle. Candidate radius must lie in [0.001,100000] mm and the measured angular gap must not exceed 120 degrees around the candidate center. These are computational domain/coverage guards, not manufacturing tolerances or proof of representative surface coverage.

Report center, plane normal, angular gap, mean fitted radius/diameter, radial RMS, candidate radial width and a guarded plane-zone result. The projected-ring roundness status is INCOMPLETE unless that section-plane check passes. The claimed actual section association and projection uncertainty remain external measurement prerequisites.

### Shared cylinder candidate

engineering.section_cylinder_fit takes sections (3..16 arrays of ring points), section_plane_limit_mm, roundness_limit_mm, cylindricity_limit_mm and point_error_bound_mm. Reject duplicate samples within/across rings. Fit every ring using the same circle function; all ring fits and plane checks must pass to establish the cylinder candidate. A failing candidate radial form status does not by itself prevent extraction of a diagnostic axis.

The center covariance's largest eigenvector gives the orthogonal LS line through the ring centers (equal weight per ring). The existing smallest-eigenvector routine is reused with trace(C) I-C. The mean center defines a point on the axis and the mean distance of all wall points to this fixed line defines candidate radius. This is a section-center cylinder, not a fully optimized nonlinear all-point cylinder. Reject degenerate centerlines, unresolved section stations (spacing <=1e-6 mm), planes more than 15 degrees from the candidate transverse orientation, inadequate common-axis angular coverage (gap >120 degrees), and out-of-domain radius. These computational limits intentionally restrict the supported input, rather than assert engineering acceptance. Report axis point/direction, center span, per-ring results, mean fitted diameter, radial RMS and common-axis radial envelope. The sign of the axis direction is arbitrary; nominal start/end intersections use the actual hole direction.

### Exact radial comparison and error guards

For a candidate point o and nonzero direction d, each sampled point p has squared radial distance

r_i^2 = ||p-o||^2 - ((p-o) dot d)^2 / (d dot d).

The same identity measures distance to the projected circle center in its candidate plane when d is the plane normal. Evaluate it using exact Fraction arithmetic on source decimal samples and the actual serialized binary candidate point/direction. Let L=min(r_i^2), H=max(r_i^2). The radial envelope width is w=sqrt(H)-sqrt(L). Its comparison with b>=0 is exact: H-L-b^2<=0, or (H-L-b^2)^2<=4 b^2 L. Displayed roots, width and RMS are numerical diagnostics, not rounded acceptance criteria.

For a declared deterministic Euclidean point error bound e, distance to the fixed line changes by at most e and width by at most 2e. Fixed-reference status is PASS if w+2e<=limit, FAIL if w-2e>limit, otherwise INDETERMINATE. For projected sampled roundness and sampled cylindricity the candidate supplies an upper certificate: if its guarded width passes, there exists a candidate zone of the stated width for the admitted finite sample model. A larger width cannot prove a globally minimal zone fails, so the minimum-zone status is INDETERMINATE instead of FAIL. No general lower certificate or optimization is implemented. Form values do not certify a physical surface between measured points. Diameter is twice the mean candidate radius and remains diagnostic, not a two-point size, maximum inscribed cylinder, fit acceptance or measured diameter conformity.

## Evidence intake and axis association

Use the actual reviewed Product IR and actual measurement records. Each part has one physical specimen and one externally realized fixed panel datum setup, as in GDT-INSPECTION.md. Express points in ordered local [u,v,n] mm coordinates in the same actual frame. Each ring must be a labelled transverse wall sampling section of the specified hole, not a mixture of end-face, neighboring-hole or arbitrary scan points. The measurement process must justify sampling, feature association, calibration, registration and the deterministic bounds. The separately fitted surface route does not automatically register this measurement frame or qualify its errors.

A UTF-8 JSON file (<=1 MiB, <=8192 total points) has this exact shape; placeholders describe actual values, not a ready measurement fixture:

~~~json
{
  "schema_version": "i2p-bore-inspection/1.0",
  "revision_sha256": "<actual reviewed revision SHA256>",
  "units": "mm",
  "specimen_set_id": "<actual specimen-set ID>",
  "parts": {
    "<actual drilled part ID>": {
      "specimen_id": "<unique actual specimen ID>",
      "setup_id": "<actual fixed datum setup ID>",
      "frame_id": "<reviewed frame ID>",
      "realization": "EXTERNALLY_REALIZED_FIXED_DATUM",
      "source_locator": "<actual instrument, sampling and error record>",
      "holes": {
        "<actual reviewed hole ID>": {
          "sections": [
            [["<u>", "<v>", "<n>"], "... additional actual ring points ..."],
            "... additional actual rings ..."
          ],
          "point_error_bound_mm": "<nonnegative decimal>",
          "axis_endpoint_error_bound_mm": "<nonnegative decimal or null>",
          "axis_error_source": "<actual independent justification or null>"
        }
      }
    }
  }
}
~~~

For an unresolved endpoint bound both fields must be JSON null. A nonnull bound needs a real non-placeholder source. All numerical evidence is decimal-string mm, not coerced JSON numbers. Identifiers use the existing safe code contract; part specimen IDs are unique. Missing parts/holes may be omitted. Invalid keys, identities, revisions, units, samples and unsupported fields reject evidence admission. Partial/degenerate but structurally valid geometric evidence can remain incomplete. Point error bounds (<=100000 mm for the domain) include the actual coordinate, registration and section/projection evidence; do not infer a measurement bound from LS residuals.

The validator reconstructs the reviewed GD&T and bore models, checks exact identity and form limits, and fits the samples. The axial coverage guard computes the exact nominal-axis projections of ring centroids, shrinks the sampled centroid interval by the declared point error, and intersects with the nominal depth span. It must cover min_span_fraction of nominal depth; otherwise common-cylinder and fitted-axis acceptance remain incomplete. It is a span check, not a coverage/density or feature identity proof.

When the cylinder candidate and coverage are established, a reviewed GD&T zone exists and a separate deterministic endpoint error bound is provided, intersect the candidate line with the existing nominal start and end section planes, respecting signed local axes. Require abs(axis component) >=0.25 in the nominal axial direction (computational conditioning guard). Compute intersections with exact rational line arithmetic and serialize transverse coordinates to 18 fractional digits, adding 1e-18 mm to the radial error bound when rounded. The external endpoint bound must justify the fitted line at both nominal sections, including possible extrapolation beyond measured stations, model and registration error. It is not the per-point bound or residual. Reuse engineering.straight_axis_zone for guarded position and orientation results. If the prerequisite or bound is missing, axis status is INCOMPLETE. No automatic conversion of form error into a fit or position tolerance.

## Results and receipt

Per-hole results record section fits, common cylinder candidate, coverage, roundness_status, cylindricity_status, axis_status and applicable exact axis-zone squared metrics. Diameter conformance is always NOT_RUN. Aggregate each face group and overall result: FAIL if any evaluated axis requirement provably fails; otherwise INCOMPLETE if any required evidence/condition is missing; otherwise INDETERMINATE if any form or axis limit cannot be established; otherwise PASS for the complete declared sampled calculation. A fixed-reference radial FAIL alone is not a global form failure. A perfectly round/cylindrical but misplaced hole can fail the axis requirement.

Stage the actual JSON under work/external with a safe basename and exact SHA256. Call i2p_external_artifact_import with artifact_type=cabinet_bore_inspection_json, actual run/revision, filename, source_sha256 and provenance. No print_scale, source_units override or companion drawing. Preserve the original bytes at inputs/external-bore-inspection.json and engineering/bore-inspection-evidence.json as EXTERNAL_REFERENCE; reports/external-validation.json records the recomputed analysis. Use i2p_provider_result to revalidate input/output digests, report, exact inventory and index/current revision. Receipt SUCCEEDED means valid evidence admitted and report reconstructed; it may include a failed, incomplete or indeterminate inspection. No HEAD mutation or manufacturing release.

## Verification scope

The exact new circular.py and bore_inspection.py sources passed 54 isolated Python tests with controlled nominal cabinet data and a controlled registry/execution boundary calling the real algorithms, including the unchanged GD&T model, sampled plane and straight-axis functions. These include 100 seeded noisy 3D circles compared with independent NumPy SVD and SciPy radial least-squares references, 50 rigidly transformed ideal cylinders, and 1000 independent radial-width comparisons. Maximum circle-center difference was approximately 1.01e-9 mm and maximum radius difference 5.43e-12 mm in those synthetic reference cases; these are algorithm comparisons, not instrument accuracy. A separate four-hole, 8192-point synthetic inspection (16 rings x 128 points per hole) passed. Thirteen host/schema/form/store-bridge and twenty-one gateway/receipt checks passed using exact JavaScript sources and controlled domain, storage, digest and transport fixtures, including earlier surface, hole and CSV routes. Core source blob hashes match the tested local files. Full installed runtime, real CMM/scan data, measurement qualification, arbitrary bore clouds, global minimum-zone optimization, normative GD&T and production acceptance remain unverified.

The separate [bounded radial optimization](RADIAL-ZONE-OPTIMIZATION.md) route adds continuous search certificates and sampled inner/outer diameter envelopes when zone_search is reviewed. The original candidate-only bore evidence contract remains unchanged in purpose and retains legacy results when no new declaration is present. Do not silently replace old receipt calculations with the new optimization semantics.
