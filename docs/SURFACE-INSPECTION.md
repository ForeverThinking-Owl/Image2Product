# Sampled surface inspection and ordered fitted datum

> Historical revision reference. Product-specific commands below have been retired. For new work use [industry review](INDUSTRIES.md).

## Scope and reference

The initial cabinet contract establishes a computational A/B/C datum from labelled actual 3D surface samples and computes sampled flatness bounds and fixed-direction parallel-plane orientation zones. It is independent of the nominal CAD geometry check, the declared interval fit model and the externally realized hole-axis inspection. It does not automatically fit cylindrical bore walls, segment an unlabelled scan, calibrate an instrument, simulate a physical datum contact, implement a complete GD&T specification operator, or verify the entire unmeasured surface. See the public [NIST discussion of orthogonal least-squares fitting](https://www.nist.gov/publications/theory-and-algorithms-weighted-total-least-squares-fitting-lines-planes-and-parallel) for context; its discussion of sampling/weighting is important. The current implementation is unweighted and assumes representative labelled samples; it does not claim NIST certification.

## Reviewed requirements

Use optional surface_plan through i2p_furniture_parameters and i2p_furniture_save after nominal geometry solves. Joinery, tolerance_plan and gdt_plan are not prerequisites. The closed surface_plan object has one key, parts, a map with every nominal part ID (4..55 panels). Each value is null (unresolved), or:

- datum_method: ORDERED_LS_PANEL_ABC.
- source_locator, applicability: real reviewed non-placeholder source and scope.
- min_span_fraction: explicit decimal string in (0,1], the minimum projected span in each nominal tangent direction as a fraction of its nominal panel extent. This checks only span, not density, distribution throughout the face or full coverage.
- faces: exactly u_min, u_max, v_min, v_max, n_min and n_max. Each value is null (unresolved) or {flatness_limit_mm, orientation_limit_mm}. Flatness limit is a positive decimal mm string. The primary n_min face has orientation_limit_mm=null (no self-orientation check); all other controlled faces require a positive orientation limit in mm.

The nominal frame uses the existing right-handed signed panel local axes u,v,n and fixed A=n_min, B=u_min, C=v_min. The domain builds surface_model, including nominal frames, face count, controlled count, plan status and algorithm versions. REQUIREMENTS_DECLARED means all six faces on every panel have explicit limits; otherwise INCOMPLETE. Measurement status remains NOT_RUN. Review surface_preview and retain actual user confirmation. Geometry/intent changes require regenerated review; existing plans must be carried explicitly or removed with null. No measurements are written into the immutable Product IR.

## Mathematical contracts

The registry exposes engineering.sampled_plane_fit (points_mm, flatness_limit_mm, point_error_bound_mm) and engineering.sampled_direction_zone (points_mm, normal, limit_mm, error_bound_mm). A cloud contains 6..256 distinct three-element arrays of ordinary decimal-string mm coordinates (abs <=1e9, up to 24 fractional digits), sorted for deterministic unweighted computation. Duplicate samples, invalid numbers and unsupported fields are rejected. A normal for the directional operation is a nonzero three-element finite numeric vector with each component within [-1,1], normalized in the comparison. Limits are positive <=100000 mm and error bounds nonnegative <=200000 mm. No new numerical runtime dependency.

For a cloud, centroid and population covariance C = mean((p-centroid)(p-centroid)^T) are computed as exact rational numbers. A scaled symmetric 3x3 Jacobi eigensolver (bounded 48 rotations) finds the smallest eigenvector for the orthogonal least-squares plane. Reject ambiguous or poorly conditioned normals: second eigenvalue <= 1e-10 times largest or separation of first/second <= 1e-8 times largest; scaled eigenvector residual must be <=1e-10. Degenerate samples produce INCOMPLETE rather than a passing fit. Centroid, normal, eigenvalues, RMS and widths are diagnostic floating-point results; no intermediate display rounding controls the status.

For a unit direction n, the width of the sampled set is w(n) = max(n dot p) - min(n dot p). The sampled minimum-zone width W is the minimum of w(n) over all unit directions. Popoviciu's variance inequality and the covariance Rayleigh bound give 2 sqrt(lambda_min(C)) <= W <= w(n_LS). The computed least-squares direction is a concrete upper certificate, not the exact minimum-zone normal. Exact rational projection arithmetic evaluates its squared width, including normal length. A deterministic Euclidean error bound e on every sampled point can change any width, and hence W, by at most 2e. For flatness limit t:

- PASS if t >= 2e and the candidate width squared is <= (t-2e)^2.
- FAIL if C - ((t+2e)/2)^2 I is strictly positive definite, checked by exact rational Sylvester leading principal minors; this proves every direction exceeds the allowed width after the error guard.
- Otherwise INDETERMINATE, unless fitting is degenerate (INCOMPLETE).

The diagnostic minimum_sample_width_lower_estimate_mm is approximate; the actual failure decision uses the exact positive-definiteness certificate. The lower bound is conservative and may leave genuinely failing samples indeterminate. This is not a full minimum-zone optimizer.

For a fixed direction, the same exact normalized squared projection width gives PASS if w+2e<=t, FAIL if w>t+2e, otherwise INDETERMINATE. This is a two-parallel-plane zone of fixed orientation, not simply an angle between plane normals. A translated perfectly flat face may pass because this is not location or thickness inspection. Orientation checks can fail a flat but tilted surface. Neither test proves the form of the entire real surface.

## Measured computational datum

Each actual part is measured in its own common right-handed instrument frame, with labelled A/B/C face samples and an independently declared interior hint. Fit each face independently; choose inward signs by the hint, not by rotating the target surfaces to fit the nominal model.

- A (n_min): fitted plane normal fixes n and its centroid fixes normal origin.
- B (u_min): project its inward fitted normal into A's plane, normalize as u. Compute v = n cross u and recompute u = v cross n. B centroid fixes the constrained secondary location.
- C (v_min): its inward normal must be compatible with v; C centroid fixes the constrained tertiary location without further rotating A or B.

The origin is the intersection of A and the two constrained orthogonal planes through B and C centroids; in an A-centered form, O = A_centroid + u (u dot (B_centroid-A_centroid)) + v (v dot (C_centroid-A_centroid)). Coordinates transform by dot(p-O, axis). Missing/degenerate datum samples, ambiguous interior hint or ill-conditioned/inconsistent normal directions cannot establish the frame. Conditioning checks are computational limits, not manufacturing tolerances. Report the fitted origin, basis, unconstrained normal angles and frame status.

For each measured face, evaluate the independent flatness result and two nominal tangential span lower checks. The interior hint/face-side check is a label sanity check, not physical size or automatic feature identification. Orientation uses the derived frame normal corresponding to the nominal face axis: n_max parallel to A, u faces perpendicular to A in the fixed B direction, v faces perpendicular to A and B in the fixed C direction. The primary A has no orientation check relative to itself. For orientation and span decisions use point_error_bound_mm plus datum_projection_error_bound_mm. The latter is the separately declared deterministic bound on additional per-point projection error from reference establishment, including numerical frame/registration effects. It must be justified by actual measurement evidence; the software does not estimate or independently certify it. Do not assume zero or convert a confidence interval to a guaranteed bound.

The frame check aggregates A, B and C sampled form, span, side and constrained orientation checks. If any datum check does not pass, dependent non-datum orientation status is INCOMPLETE even if the arithmetic in the candidate frame would pass; keep those candidate calculations as diagnostics. Independent sampled flatness failures remain failures. Per-face, per-part and overall statuses aggregate FAIL first, then INCOMPLETE (missing/invalid-for-use evidence), then INDETERMINATE, otherwise PASS. Complete status requires all declared panels and faces. Partial records remain useful; no fabricated samples to reach PASS.

## Actual evidence intake

Obtain surface_plan and surface_model from the current reviewed Product IR. Export real labelled samples, not CAD vertices or synthetic points presented as measurements. One measurement file is UTF-8 JSON (<=1 MiB, <=8192 total points), with this closed shape:

~~~json
{
  "schema_version": "i2p-surface-inspection/1.0",
  "revision_sha256": "<actual reviewed revision SHA256>",
  "units": "mm",
  "specimen_set_id": "<actual specimen set ID>",
  "parts": {
    "<actual part ID>": {
      "specimen_id": "<unique actual physical specimen ID>",
      "setup_id": "<actual common instrument frame/setup ID>",
      "frame_id": "<reviewed nominal frame ID>",
      "source_locator": "<actual instrument, sampling, calibration and error record>",
      "inside_hint_mm": ["<x>", "<y>", "<z>"],
      "datum_projection_error_bound_mm": "<nonnegative decimal>",
      "faces": {
        "<actual controlled face ID>": {
          "points_mm": [["<x>", "<y>", "<z>"], "... additional actual points ..."],
          "point_error_bound_mm": "<nonnegative decimal>"
        }
      }
    }
  }
}
~~~

The placeholder strings above document the contract, not a valid measurement payload. Every actual coordinate and bound must be a decimal string. Use 6..256 distinct points per reported face; missing faces or specimens may be omitted. Only declared controlled faces can be evaluated. Specimen, specimen-set and setup IDs follow the existing safe identifier contract; physical specimen IDs are unique within the file. Point/face association, setup identity and error evidence are declared, not independently observed. Separate part setups may have different instrument coordinate systems; do not mix frames within one part. No automatic transformation of the previous hole-axis evidence: the existing externally realized datum and axis-error contract remains independently required.

Stage the actual file under work/external with a safe .json basename and compute SHA256. Call i2p_external_artifact_import with artifact_type=cabinet_surface_inspection_json, actual run/revision, filename, source_sha256 and actual provenance. Do not supply print_scale, source_units override or companion drawing. The normal current-reviewed-revision/source gate applies; the validator reconstructs and compares the stored nominal model. Keep exact bytes in inputs/external-surface-inspection.json and engineering/surface-inspection-evidence.json (EXTERNAL_REFERENCE); reports/external-validation.json stores the computed frame, fits, coverage, individual statuses, algorithms, declared errors and inspection_status. Use i2p_provider_result for fresh calculation and exact receipt/index/hash recheck. Current revision/source is checked again after external verification. A valid failed or incomplete inspection still has evidence-admission status SUCCEEDED; the separate declared_sampled_surface_inspection check and report distinguish actual conditional status. No HEAD change or production approval.

## Verification scope

The exact new surface.py and surface_inspection.py source passed 44 isolated Python tests with controlled nominal cabinet data and a controlled registry/execution boundary calling the real algorithms. One test compared 100 seeded rotated/translated noisy clouds against NumPy 2.3.5 SVD (development reference only, not a runtime dependency). A separate 7,680-point five-panel synthetic inspection completed with all declared checks passing. Thirteen schema/form/store-bridge checks and twenty gateway/receipt checks passed using exact JavaScript sources and controlled file/digest/transport fixtures. Cases include degenerate and duplicated points, signed nominal frames, common rotated instrument frame, plane form versus orientation, secondary/tertiary datum failure, incomplete sampling, error-bound indeterminacy, invalid identity/schema/units, stale review, evidence tampering, forged report, revision changes during recheck and legacy hole/CSV paths. Core source blob hashes match the tested files. No full installed runtime, actual measuring device, calibration, physical datum realization, dense-surface or production qualification is established.

The separate [sampled bore inspection](BORE-INSPECTION.md) route fits transverse wall rings and a section-center cylinder candidate in a declared externally realized fixed panel datum. It does not automatically combine a separately fitted surface frame with bore data; actual coordinate registration and endpoint error evidence are still required. Do not merge separate specimen/setup identities or jobs as one verified measurement.

The separate [integrated quality inspection](QUALITY-INSPECTION.md) route checks the same specimen and fixed setup identities against independent paired datum observations and explicit combined error declarations. It does not automatically transform or qualify earlier separate jobs and does not change this standalone contract.
