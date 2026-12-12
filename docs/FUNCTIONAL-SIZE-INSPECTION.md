# Declared actual cylindrical size, material condition and paired radial inspection

## Scope and standards boundary

This is a restricted conditional arithmetic and evidence-validation model for the existing cabinet's straight dowel and two opposed blind cylindrical holes. It distinguishes local two-point diameter readings, unrelated mating envelope size, unrelated minimum-material envelope size, nominal size limits and a declared common seated pose. See the public descriptions of [ASME Y14.5](https://www.asme.org/codes-standards/find-codes-standards/dimensioning-and-tolerancing) and [ISO 2692:2021](https://www.iso.org/standard/74592.html) for material-condition and interdependent size/geometry context. The implementation is not a complete ASME/ISO specification operator, physical size or gauge certification, rule-of-form implementation or normative compliance claim. Its extra full-span, size-interval and coverage conditions are conservative project requirements. Actual instrument readings, envelope operators, calibration, datum realization, coverage, registration and deterministic errors must be justified externally; they are not independently measured by this software.

The sampled circle/cylinder and bounded radial algorithms remain diagnostic/finite-sample geometry. They do not establish the actual mating envelope or minimum-material envelope of a physical feature. Do not substitute a mean fitted diameter, a finite-sample radial optimum, nominal CAD, or a residual-derived uncertainty for actual independently justified envelope intervals. The current route receives actual measurement records; it does not drive an instrument or reconstruct complete surfaces from arbitrary point clouds.

## Review and Product IR

Use the existing material, joinery, tolerance and GD&T plans. Each nonnull tolerance_plan.contacts[].spec may optionally contain size_inspection (absent/null means unresolved for this route), a closed object:

- source_locator, applicability: actual reviewed source and scope for this inspection operator and sampling/pose requirements.
- from_position_modifier, to_position_modifier: RFS, MMC or LMC for the respective nominal hole. The existing gdt_plan supplies the fixed datum and positive base position/orientation diameters. Only the position diameter is adjusted in this route; the independent orientation diameter remains unchanged.
- min_span_fraction: positive decimal string <=1, required fraction of nominal evaluation span covered by local size readings.
- max_from_axis_offset_mm: nonnegative decimal string <=100000, the allowed radial offset of the first-side mating-envelope axis relative to the pin axis in the declared seated pose. The opposite-side limit is the existing max_relative_axis_offset_mm. The original declared worst-case design model still uses its original centered-from assumption.

The design diameter limits are reconstructed from fit_model.results[].input_intervals_mm (pin_diameter, from_bore_diameter, to_bore_diameter), not redefined in measurement files. The existing reviewed from_clearance_limits/to_clearance_limits are interpreted for the measured envelope-clearance checks in this restricted route; their applicability must be explicit in the reviewed size_inspection source. The fit review shows the optional normalized declaration; retain actual user confirmation. The GD&T plan is required before actual inspection can be admitted. Changing any design requirement requires a new revision. Existing plans without the field preserve their original nominal output. The old hole-axis and bore inspection routes still apply their original fixed base zone and are not silently reinterpreted by this route.

## Registered mathematical contracts

All sizes are positive, <=200000 mm, expressed as ordinary decimal strings (up to 24 fractional digits under the existing bounded mm parser). Intervals are closed, exactly {lower_mm, upper_mm}. The algorithms use the existing exact 10^24 integer representation, not rounded display values. The deterministic error intervals are declared evidence, not statistical coverage probabilities.

engineering.material_condition_allowance takes feature_kind (HOLE or SHAFT), modifier (RFS, MMC, LMC), size_limits_mm, effective_size and position_diameter_mm (positive <=100000). effective_size is null when unresolved; for RFS it must be null. Otherwise it is {operator, interval_mm}. The required operator for MMC is UNRELATED_MATING_ENVELOPE: an independently reported full-span inscribed cylinder for the hole, circumscribed cylinder for the shaft, unconstrained by an external datum. For LMC it is UNRELATED_MINIMUM_MATERIAL_ENVELOPE: the opposite (circumscribed hole or inscribed shaft) operator. These named declarations require actual justified operator evidence; no claim of automated normative envelope extraction.

Let l,u be reviewed lower/upper size limits, s the relevant envelope size and T the base position tolerance diameter. The restricted arithmetic is:

| Feature | MMC | LMC | MMC departure | LMC departure | MMC theoretical boundary | LMC theoretical boundary |
| --- | --- | --- | --- | --- | --- | --- |
| Hole | l | u | s-l | u-s | l-T | u+T |
| Shaft | u | l | u-s | s-l | u+T | l-T |

The size interval must lie wholly inside [l,u] before a material bonus is credited; disjoint intervals FAIL, partial overlap is INDETERMINATE. No negative bonus or clamping an out-of-limit size into acceptance. Evaluate the entire departure interval; allowable position diameter = T + bonus. RFS has zero bonus. A theoretical boundary must be positive and within the supported size range. Its actual surface conformance is always NOT_RUN. These values alone do not implement all MMC/LMC boundary or material requirement rules.

For a measured hole, reuse engineering.straight_axis_zone in its fixed reviewed datum using the associated selected envelope axis (or declared RFS axis). Check both allowable-diameter endpoints: pass only if position passes at the lower allowance, fail only if it fails at the upper allowance, otherwise INDETERMINATE. The independent orientation check uses the original limit. The existing straight-axis domain limits apply (allowable position diameter <=100000 mm). Missing appropriate size or axis evidence prevents position acceptance. For a pin this route calculates local size and envelope size, MMC/LMC limits and radial fit only; there is no standalone reviewed shaft position datum, so pin material-condition position is NOT_RUN. The standalone mathematical operation supports both feature kinds.

engineering.measured_radial_clearance takes hole_mating_diameter_mm, shaft_mating_diameter_mm, axis_offset_mm, max_axis_offset_mm and clearance_limits_mm (closed intervals except the nonnegative maximum offset). The admitted model is a full-evaluated-span hole inscribed envelope H and shaft circumscribed envelope P, with parallel axes at declared radial separation e in the same seated pose. C=H-P and M=C-2e. Exact independent extrema give C=[H_low-P_high,H_high-P_low], M=[C_low-2e_high,C_high-2e_low]. Check C against the reviewed allowed clearance interval, e against [0,maximum], and M against zero. A nonnegative lower margin passes the ideal radial envelope criterion; a negative upper margin fails that criterion; a crossing interval is uncertain. Negative margin is not proof that no physical placement or deformable assembly is possible. No axial, angular, cap/bottom, insertion-path, simultaneous assembly, material deformation or force validation. This is a conditional criterion for the declared pose and envelope spans, not a functional gauge or guaranteed actual insertion.

## Measurement evidence

Stage a UTF-8 JSON file under work/external, <=1 MiB. The following is the exact top-level structure (placeholders are descriptions, not valid data):

~~~json
{
  "schema_version": "i2p-functional-size-inspection/1.0",
  "revision_sha256": "<reviewed revision SHA256>",
  "units": "mm",
  "specimen_set_id": "<actual set ID>",
  "parts": {
    "<reviewed panel ID>": {
      "specimen_id": "<unique physical panel ID>",
      "setup_id": "<actual datum setup ID>",
      "frame_id": "<reviewed frame ID>",
      "realization": "EXTERNALLY_REALIZED_FIXED_DATUM",
      "source_locator": "<actual datum/measurement record>"
    }
  },
  "connectors": {
    "<reviewed connector ID>": {
      "pin_specimen_id": "<unique physical pin ID>",
      "pin_setup_id": "<actual pin measurement setup ID>",
      "hardware_item_id": "<reviewed BOM item ID>",
      "from_hole_id": "<reviewed first hole ID>",
      "to_hole_id": "<reviewed second hole ID>",
      "pin": null,
      "from_hole": null,
      "to_hole": null,
      "pose": null
    }
  }
}
~~~

Each connector refers to the exact nominal ordered holes and BOM item of the same reviewed joint. One physical panel specimen and fixed datum setup per part in this set; pin specimens are unique and may not be reused as panels or other pins. Identifiers follow the existing safe code contract. Both panels' identities must be present for a reported connector. Missing connectors/features may be omitted or null as allowed by the schema; they remain INCOMPLETE. An unexpected field, wrong identity, wrong revision/units/operator or malformed measurement rejects evidence admission.

Replace each nonnull feature (pin/from_hole/to_hole) with exactly:

~~~json
{
  "source_locator": "<actual calibrated local size and feature record>",
  "local_diameters": [
    {
      "station_mm": "<decimal distance along nominal evaluation span>",
      "direction_id": "<actual measurement direction ID>",
      "diameter_mm": "<actual two-point diameter reading>",
      "error_bound_mm": "<nonnegative deterministic diameter error bound>"
    }
  ],
  "mating_envelope": null,
  "minimum_material_envelope": null,
  "rfs_axis": null
}
~~~

The local station coordinate is distance from the declared start in [0,nominal span], not the signed local datum coordinate; span is nominal pin length or nominal hole depth. Require at least three distinct stations, at least two distinct direction IDs per station and station spread >= reviewed min_span_fraction times nominal span. Duplicate station/direction readings reject admission; direction IDs and actual measurement association are externally declared, not independent angular or complete sampling verification. Each reading's interval is [diameter-error,diameter+error] with positive lower and bounded upper; assess it against the corresponding reviewed diameter limits. Preserve every reading, interval and status. Coverage is only a span/count guard, not certification of all local sizes across the feature. Limit 128 readings per feature, 8192 total. All evidence numbers are decimal strings (not JSON numeric values).

A nonnull envelope is exactly {operator, interval_mm, evaluated_span_mm, coverage, source_locator, axis}. operator must match the field (UNRELATED_MATING_ENVELOPE or UNRELATED_MINIMUM_MATERIAL_ENVELOPE). interval_mm is the actual independently justified envelope size interval including its error/qualification bounds. evaluated_span_mm must be the closed interval [0, nominal span], coverage must be DECLARED_FULL_EVALUATION_SPAN, and source_locator must identify the actual envelope operator, full evaluated-span coverage and uncertainty record. This is an explicit external evidence assertion, not independent surface verification. If full-span evidence cannot be justified, use null. For the pin axis must be null (no reviewed pin datum). For a hole it is null or the associated measured axis object. Contradictory ordering of mating and minimum-material envelope intervals rejects admission (hole mating cannot be larger than its minimum-material envelope; shaft ordering is reversed). A nonnull minimum-material envelope must also satisfy the size bounds; the model conservatively requires mating envelope size bounds for both hole and pin.

A nonnull axis is exactly {start_mm,end_mm,endpoint_error_bound_mm,source_locator}. The start/end points are objects of decimal-string u,v,n coordinates in the reviewed externally realized panel datum, with exact signed nominal start/end section coordinates along the bore axis, as in GDT-INSPECTION.md. The declared radial endpoint error must include the associated axis/registration uncertainty at both section planes. The selected operator's axis is used for material-position calculation; do not substitute a different fitted axis. For RFS provide rfs_axis if available. For MMC/LMC rfs_axis must be null. For a pin rfs_axis must be null. The hole mating envelope's associated axis must be identified for paired radial checks even when a separate LMC or RFS axis is used.

A nonnull pose is exactly {model,source_locator,from_axis_offset_mm,to_axis_offset_mm}. model must be DECLARED_PARALLEL_ENVELOPE_AXES_SEATED_POSE. Each offset is a nonnegative closed interval in mm or null. The source must bind the same actual pin mating-envelope reference and both hole mating-envelope axes to a single intended seated pose, justify parallel axes over the relevant evaluated spans, and provide deterministic radial offset bounds including registration/measurement uncertainty. No automatic alignment or cross-job pose construction is performed. A pose declaration is conditional evidence, not independently verified assembled geometry. Missing any required envelope/axis/pose measurement prevents that radial check from passing.

## Results and receipt

Call i2p_external_artifact_import with artifact_type=cabinet_functional_size_inspection_json, actual current reviewed revision/run, safe JSON basename, exact SHA256 and actual declared provenance. No print_scale, source_units override or companion drawing. Reconstruct and compare the archived joinery, fit and GD&T models; use only reviewed design limits. For each connector retain local size and envelope decisions, material-condition allowance/theoretical boundary and guarded position/orientation for each hole, independent pin size and both radial-fit criteria. The existing nominal design fit status is retained separately per connector; a measured result does not repair a failing worst-case design. Measured axial fit and boundary surface conformance remain NOT_RUN.

Aggregate FAIL first, then INCOMPLETE, then INDETERMINATE, otherwise PASS for complete required declared local/envelope size, hole-axis and both radial checks; unmeasured optional minimum-material records remain NOT_RUN unless required for LMC. Even PASS means only that the stated arithmetic criteria passed under the supplied evidence/assumptions. No full-size operator, virtual-boundary surface, axial fit, actual physical assembly or production approval. No independent automatic merging of surface/bore/optimization jobs.

The job archives inputs/external-functional-size.json and engineering/functional-size-evidence.json as EXTERNAL_REFERENCE, plus reports/external-validation.json, existing receipt/digests and delivery index. i2p_provider_result recomputes the report, checks exact identity and artifact bytes and current revision/source. SUCCEEDED means evidence admitted and report reconstructed, including valid nonpassing evidence; separate inspection_status/checks identify the actual conditional result. The design revision remains unchanged; production_release=NONE.

## Verification scope

The exact new material_condition.py and functional_inspection.py sources passed 51 local Python test groups with synthetic evidence, controlled joinery/fit/GD&T reconstruction and registry/execution boundaries invoking the real new algorithms and existing straight-axis calculation. One group independently enumerated endpoints for 1000 seeded size intervals in all four internal/external MMC/LMC cases (4000 comparisons). Cases include exact 24-place departure, RFS, wrong envelope operators, interval boundaries, incomplete sampling, signed inspection sections, missing/mismatched specimens and axes, nonconforming local sizes, uncertain/error-bound positions, radial clearance/offset failure, contradictory envelopes, malformed data and reconstruction mismatch. Five compatibility/reconstruction groups and six invalid-declaration cases passed using exact updated fit.py and its previous-source reconstruction (both blob hashes checked), with controlled nominal geometry and linear-chain dispatch. One additional joint inspection used the exact updated fit model with controlled joinery and GD&T reconstruction and retained actual radial PASS separately from declared design fit FAIL and measured axial NOT_RUN. Thirteen host/schema/review/store-bridge and twenty-one gateway/receipt checks passed using exact JavaScript sources and controlled storage, digest and transport fixtures, including legacy bore/optimization/CSV compatibility. No full installed runtime, real instrument or physical envelope qualification, normative material-condition surface-boundary certification, arbitrary shaft GD&T or assembly/production qualification is established.

The separate [integrated quality inspection](QUALITY-INSPECTION.md) route checks the same specimen and fixed setup identities against independent paired datum observations and explicit combined error declarations. It does not automatically transform or qualify earlier separate jobs and does not change this standalone contract.
