# Unified measurement datum and integrated quality inspection

The first integrated route for the open cabinet is `cabinet_integrated_quality_inspection_json`. It accepts one bounded bundle of actual evidence rather than combining arbitrary previous jobs or accepting user-authored pass/fail reports. It is an engineering draft, not an ISO/ASME conformity statement, a normative datum simulator, a CMM driver, a manufacturing or assembly approval, or a fourth delivery channel.

## Prerequisites and identities

Use the current reviewed Product IR and its existing material_plan, joinery_plan, tolerance_plan (including size_inspection), gdt_plan, surface_plan and bore_plan, and reconstructed models. Null requirements and absent measurements remain incomplete. Obtain actual evidence from the identified specimen set. The separate [surface](SURFACE-INSPECTION.md), [hole group](GDT-INSPECTION.md), [bore](BORE-INSPECTION.md), [bounded zones](RADIAL-ZONE-OPTIMIZATION.md) and [functional size](FUNCTIONAL-SIZE-INSPECTION.md) schemas are unchanged.

One bundle may contain only one physical panel specimen per nominal part. Every appearance of that panel must have the same specimen_id and reviewed nominal frame_id. Hole-group, bore and functional records must also use the same fixed setup_id for that panel; the surface record may use a different instrument setup. Never reuse the same physical specimen identifier for another panel or pin. A pin identifier must be unique across all reported connectors. These identities and instrument/measurement records are external declarations, not independently observed by the software.

## Registration check

Reuse the ordered least-squares computational A/B/C frame from the surface report. For a fixed panel, the fitted origin o and rows R=(u,v,n) map an instrument observation p to local coordinates R(p-o). Require an approximately orthonormal, right-handed numerical basis (Gram matrix and determinant residual at most 1e-10; a numerical guard, not a manufacturing tolerance).

Supply 4..16 distinct independently identified paired observations of actual physical references in the surface instrument coordinates and the fixed datum coordinates q. Both observed point sets must span three dimensions (exact nonzero determinant of at least one tetrahedron). Do not use nominal coordinates in place of independent observations or optimize hole positions to the target. The method is a check of a pre-existing datum relation; it does not fit a new rigid transform or solve arbitrary cross-device alignment.

The residual is r=||R(p-o)-q||. With independently declared deterministic Euclidean instrument and fixed point errors ei and ef, and the surface's existing per-axis datum projection bound ed, use conservative e=2ei+ef+3ed. The checked R has operator norm below two; the sum bounds the Euclidean error by the triangle inequality. Compare exact rational squared residuals against (limit-e)^2 when limit>=e and (limit+e)^2. A fully enclosed residual passes; a disjoint residual fails; overlap is indeterminate. Report outward-rounded intervals at 1e-12 mm (machine record only; display policy unchanged). Degenerate observation geometry is incomplete.

The registration record separately declares a justified full-domain Euclidean alignment error bound. The observed residual interval must fit within this bound to pass; finite samples do not prove the bound over unmeasured locations. The uncertainty source must justify the bound, its measurement domain and incorporation into all relevant dependent point and endpoint errors. The software checks that existing declared dependent error bounds are no smaller than that bound and requires an explicit combined-error declaration. It does not estimate a full-domain error from residuals, derive uncertainty from calibration certificates, or silently change measured axes/sections. Independent full-span size/envelope/pose evidence remains required as in the functional contract.

## Evidence schema

Stage one UTF-8 JSON file of at most 1 MiB. Its exact top-level fields are:

- schema_version: i2p-integrated-quality/1.0
- revision_sha256: actual reviewed revision hash
- units: mm
- specimen_set_id: same actual identifier in all nonnull child payloads
- surface: full existing i2p-surface-inspection/1.0 object, or null
- hole_group: full existing i2p-hole-inspection/1.0 object, or null
- bore: full existing i2p-bore-inspection/1.0 object, or null (the bounded validator is selected if any reviewed hole has zone_search)
- functional: full existing i2p-functional-size-inspection/1.0 object, or null
- registrations: map from nominal part ID to a registration record or null; omit unresolved records. A nonnull record requires both measurement setups and a computed surface frame.

Each registration record has exactly these fields:

- specimen_id, surface_setup_id, fixed_setup_id, frame_id: identifiers matching the associated evidence.
- source_locator: actual independent physical correspondence and limit record.
- uncertainty_source_locator: actual full-domain registration/error-coverage justification and dependent bounds record.
- max_discrepancy_mm: positive decimal string, the applicable declared correspondence acceptance limit.
- full_domain_error_bound_mm: nonnegative decimal string; not a fitted residual.
- bounds_include_registration: true, an explicit external declaration that the dependent measurement bounds include the required combined uncertainty.
- pairs: 4..16 objects each with exactly instrument_mm and fixed_datum_mm (three decimal strings in instrument XYZ and fixed local u,v,n order), instrument_error_mm and fixed_error_mm (nonnegative decimal strings).

Duplicate JSON keys and numeric JSON coordinates are rejected. The existing decimal/range, point, connector and optimizer budgets apply to each child, with the combined file limit above. Do not fabricate a record when a datum cannot be established.

## Report and lifecycle

Use i2p_external_artifact_import with the integrated type, real staged basename, exact SHA256, current reviewed run/revision and actual provenance. No scale or companion drawing. The validator regenerates child calculations from their embedded payloads; their source digests describe deterministic canonical child JSON, while the top-level source hash binds the exact original bundle bytes. It uses the same external job/receipt/index path and i2p_provider_result recheck, not a second product revision or new public tool. Archived source and engineering/integrated-quality-evidence.json remain EXTERNAL_REFERENCE; reports/external-validation.json stores the calculated report.

The report contains registration intervals and error guard results, individual part surface and registered bore form checks, hole form/diagnostic axis results, connector functional results, nominal fit separately, and existing full subreports with scope and source. Bounded form checks apply only where a zone_search was reviewed; otherwise a candidate form upper certificate can establish pass but candidate failure alone becomes indeterminate in the integrated form gate. Base-limit hole-axis evidence is required for coverage; its standalone decisions remain diagnostic. The selected functional position operator governs the integrated material-conditioned position rather than counting a base-limit failure twice. A nominal fit failure remains a separate design finding; it is not repaired by passing measured checks.

The integrated result aggregates conditional check decisions (FAIL first, INCOMPLETE next, INDETERMINATE next, otherwise PASS). Missing registration blocks use of datum-dependent checks in the integrated gate; the independent subreports still retain their findings. A failed registration is a failed correspondence criterion, not proof of a manufactured feature defect. A successful receipt means the evidence and computed report were admitted, including nonpassing evidence. Production_release remains NONE; actual axial fit, physical boundaries, instrument calibration, full coverage, load, assembly motion and manufacturing authorization remain outside the contract.

## Focused development verification and remaining gate

The exact new datum_registration.py and quality_inspection.py source blobs were exercised in an isolated directory: 12 mathematical cases (translation/rotation, exact boundaries, uncertainty, declared full-domain bound, degeneracy, reflection, orthogonality, duplicates, negative error and outward intervals) and 18 composition cases using controlled existing-validator and registry boundaries. These cover cross-inspection identity, setup, pin reuse, registration binding, missing records, insufficient error guard, correspondence failure, surface/functional failure, candidate failure handling, missing/incomplete plans, revision/set mismatch, mixed bounded domains and independent nominal fit. This is not full installed runtime, actual CAD/measurement provider, physical datum or receipt lifecycle verification. Complete the industry workflow with representative actual measurement records before the full project release gate.

For corrective reinspection, use the optional quality_reinspection request binding described in [manufacturing quality control](MANUFACTURING-QUALITY-CONTROL.md). The integrated measurement schema and calculations are unchanged; the gateway checks the active completed quality case event under the product lock and archives the binding with the job request. Historical receipt recheck validates the archived binding shape without requiring the case still be active. Case closure separately verifies the job, prior history, same specimens and new acquisition declaration.
