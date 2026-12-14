# Fixed-datum hole-group requirements and inspection

> Historical revision reference. Product-specific commands below have been retired. For new work use [industry review](INDUSTRIES.md).

## Scope and standards boundary

This is a limited declared-axis geometry contract for the existing cabinet profile, not a complete GD&T interpretation engine. The official public descriptions of [ASME Y14.5-2018 (R2024)](https://www.asme.org/codes-standards/find-codes-standards/dimensioning-and-tolerancing), [ISO 1101:2017](https://www.iso.org/standard/66777.html) and [ISO/TC 213 standards catalogue (including ISO 5459:2024 and ISO 5458:2018)](https://www.iso.org/committee/54924/x/catalogue/) provide context only. Full normative rules and applicable editions require separate review. No standards-compliance claim, standard tolerance class, material-condition modifier, bonus tolerance, datum shift, composite position, profile, runout, flatness, minimum-zone surface or actual datum simulation is implemented.

The contract is independent of nominal CAD validity and interval fit. It admits externally established datum coordinates and declared straight fitted-axis segments; it does not fit axes from point clouds, calibrate CMMs or verify the physical truth of supplied observations.

## Reviewed nominal datum and hole groups

Optional gdt_plan is part of the existing parameter review/save path. It requires a nominal joinery_model. Each drilled panel uses its existing signed local axes (u,v,n) and nominal dimensions; n is the panel normal, not a fourth coordinate. The fixed right-handed frame is defined by A = n_min (primary broad face), B = u_min (secondary face), C = v_min (tertiary face), their nominal corner origin and the existing signed basis in global cabinet axes. This is an explicit project convention, not automatic datum-feature selection. Negative local axes use the corresponding high global coordinate as origin (including the applied back). The actual datum must be realized externally under the same declared convention.

gdt_plan has exactly one key, parts, a map with exactly every drilled nominal part ID. Each value is null for unresolved requirements, or an object with:

- datum: PANEL_LOCAL_MIN_CORNER_ABC.
- source_locator and applicability: actual non-placeholder reviewed source and applicability.
- groups: map with exactly every nominal drilled entry-face identifier on that part (u_min/u_max/v_min/v_max/n_min/n_max as applicable). Each value is null for an unresolved face group or an object with positive decimal-string position_diameter_mm and orientation_diameter_mm.

Every hole on a given face uses that group's limits and the same panel datum. No invented tolerance values; a null declaration is not zero or unbounded acceptance. The domain reconstructs gdt_model, including frames, per-hole targets, ordered section coordinates and limits; each target has stable hole_id, part_id, frame_id, face, nominal transverse axes/coordinates, start_section_mm and end_section_mm. Section planes are at the nominal entry and nominal bottom, in local mm, not inferred actual depths. The derived status is REQUIREMENTS_DECLARED only with nonempty fully controlled holes and complete nominal joinery; otherwise INCOMPLETE. Measurement status always remains NOT_RUN in Product IR. Maximum 1024 holes. Use i2p_furniture_parameters to see gdt_preview and actual user confirmation; i2p_furniture_save reconstructs the model. Changing nominal geometry requires renewed review. Existing plans must be carried explicitly or removed with null; retaining GD&T while removing joinery is invalid.

## Registered mathematical calculation

engineering.straight_axis_zone takes nominal_mm, start_mm and end_mm as two-element transverse coordinate arrays; position_diameter_mm, orientation_diameter_mm and endpoint_error_bound_mm as decimal strings. All are in mm. Coordinates use bounded ordinary decimal notation (up to 12 integer and 24 fractional digits, abs <= 1e9), positive zone diameters <=100000, nonnegative radial endpoint error bound <=100000. No exponent, nonfinite values or numeric JSON coercion.

Let q be the nominal transverse center, a and b the two declared fitted-axis endpoints. For a straight segment in a fixed orthonormal frame, convexity gives the maximum radial distance R = max(||a-q||,||b-q||) over the whole segment. The required fixed-center position cylinder diameter is 2R. The orientation-only cylinder is free to translate parallel to the nominal axis; its minimum diameter for this straight segment is Q = ||b-a||. This latter control measures transverse lean over the specified axial span: for a bore nominally normal to a datum plane it describes the corresponding perpendicular-axis orientation condition, not general GD&T perpendicularity or parallelism of surfaces.

For declared deterministic radial endpoint error e, the position radial norm can change by at most e, and the orientation difference norm by at most 2e. With a position radius limit r and orientation diameter limit t:

- PASS if R + e <= r, respectively Q + 2e <= t.
- FAIL if R > r + e, respectively Q > t + 2e.
- Otherwise INDETERMINATE.

The implementation compares exact squared Decimal distances with squared guarded bounds, including checks that the reduced limit is nonnegative. No rounded square root determines status. Outputs position_diameter_squared_mm2, orientation_diameter_squared_mm2 and endpoint_radial_squared_mm2 are exact decimal strings in square millimetres. These are conservative conditional limits on straight fitted axes with the declared error bound, not statistical measurement uncertainty, CMM calibration, actual bore form or material-condition/functional gauge evaluation. A boundary touching zero error may pass mathematically; it is not physical qualification.

## Separate measurement evidence intake

Obtain the reviewed revision and gdt_model via i2p_product_get. Use actual externally established fitted-axis data, not invented coordinates, nominal CAD output or a best fit of the holes to the desired pattern. For every physically inspected part, one specimen and one fixed datum setup must cover all its reported hole axes. Express the axes by their intersections with the exact reviewed nominal start/end section planes. The fit/extrapolation, section registration, datum realization and deterministic radial error bound must be justified by actual measurement evidence; the validator trusts these declarations only within the arithmetic model. Do not substitute arbitrary endpoints or assume zero error if unknown.

Stage a UTF-8 JSON file (no more than 1 MiB) in work/external. Its exact object structure:

~~~json
{
  "schema_version": "i2p-hole-inspection/1.0",
  "revision_sha256": "<actual reviewed SHA256>",
  "units": "mm",
  "specimen_set_id": "<actual specimen set identifier>",
  "parts": {
    "<actual drilled part ID>": {
      "specimen_id": "<actual unique physical specimen identifier>",
      "setup_id": "<actual datum setup identifier>",
      "frame_id": "<reviewed datum frame ID>",
      "realization": "EXTERNALLY_REALIZED_FIXED_DATUM",
      "source_locator": "<actual instrument/fit/setup/uncertainty record locator>",
      "axis_segments": {
        "<actual reviewed hole ID>": {
          "start_mm": {"u": "<decimal>", "v": "<decimal>", "n": "<decimal>"},
          "end_mm": {"u": "<decimal>", "v": "<decimal>", "n": "<decimal>"},
          "endpoint_error_bound_mm": "<actual nonnegative decimal bound>"
        }
      }
    }
  }
}
~~~

Identifiers for specimen_set_id, specimen_id and setup_id are 1–60 ASCII letters/digits/underscore/hyphen starting with a letter or digit. Specimen IDs must be unique in the set. Every numerical field is a decimal string. The axial coordinate of each point must exactly match the target section, including negative drilling direction; only the transverse coordinates contribute to the axis-zone calculation. A measured part or hole may be omitted when evidence is missing; never invent a passing placeholder. Uncontrolled, unknown or wrong-part holes, wrong frame/section/revision/units, duplicate keys, unsupported fields, invalid numbers and invalid declarations are rejected. No automatic coordinate registration or per-hole/pattern alignment is performed.

Call i2p_external_artifact_import with artifact_type=cabinet_hole_group_inspection_json, reviewed run/revision, safe filename, exact source_sha256 and actual declared provider provenance (see external intake contract). No print scale or companion drawing. The existing revision lock and archived input hashes apply. The Python validator reconstructs the nominal model and compares it with the reviewed gdt_model, then performs independent exact calculations on supplied axis evidence.

The output keeps original bytes at engineering/hole-inspection-evidence.json as EXTERNAL_REFERENCE. reports/external-validation.json contains inspection_status, declared specimen/setup/source, per-hole exact metrics, error bound, position/orientation status and per-face group summaries. Each group's status is FAIL if any evaluated member fails, otherwise INCOMPLETE if any member or requirement is missing, otherwise INDETERMINATE if any member is indeterminate, else PASS. Overall aggregation follows the same precedence and requires complete nominal requirements. The receipt check declared_hole_group_inspection is PASS, FAIL or NOT_RUN for incomplete/indeterminate; the precise inspection_status and warnings distinguish the latter. Receipt SUCCEEDED means valid evidence and recomputed report archived, including nonconforming evidence. It is not a passing inspection or release. i2p_provider_result rechecks digests, reconstructed report and index; a historical revision is not current. No HEAD mutation, actual inspection approval or production release.

## Verification

The exact new position.py and gdt.py files passed 43 isolated Python tests with controlled nominal panel/hole fixtures and a controlled registry/execution boundary calling the real calculation; one test sampled 21 points on each of 100 seeded straight segments against the analytic maximum. Eleven schema/form/store-bridge checks and fourteen intake/receipt scenario checks passed with the exact JavaScript sources and controlled dependencies, file storage, digest and transport fixtures. These include signed back-panel axes, position-only and orientation-only limits, error-bound indeterminacy, missing measurements, wrong revision/unit/datum/section, common fixed-frame group offsets, invalid JSON and declarations, stale form rejection, failed evidence retention and forged-report rejection. Core blob hashes match the locally tested source. Full installed runtime and actual measuring-instrument qualification are not established.

The separate [sampled surface inspection](SURFACE-INSPECTION.md) route can establish a computational ordered A/B/C frame from actual labelled surface samples and evaluate sampled form/orientation limits. It does not automatically transform or qualify the fitted-axis evidence in this contract; the external datum/axis registration and radial uncertainty declarations above remain required. Neither route implements the complete normative physical datum rules.

The separate [sampled bore inspection](BORE-INSPECTION.md) contract reconstructs a candidate straight axis from fitted wall-ring circles in the externally realized datum. It reuses the same nominal start/end sections and straight_axis_zone checks, but requires its own actual measurement and explicit endpoint error evidence. The externally fitted-axis route above remains unchanged.

The separate [bounded radial optimization](RADIAL-ZONE-OPTIMIZATION.md) intake preserves this fixed-datum axis check from the original bore evidence. An optimized form reference never substitutes for a reviewed position/orientation datum or an independently justified endpoint error bound.

The separate [functional size inspection](FUNCTIONAL-SIZE-INSPECTION.md) contract optionally interprets the reviewed hole position diameter as a base RFS/MMC/LMC allowance through the reviewed tolerance_plan contact's size_inspection declaration. MMC and LMC require their respective externally declared envelope operators and associated axes. It preserves the independent orientation limit and does not implement surface-boundary compliance or datum shift. The original fixed-diameter hole-axis intake and bore routes remain unchanged; do not confuse their base-limit checks with the new conditional material-position checks.

The separate [integrated quality inspection](QUALITY-INSPECTION.md) route checks the same specimen and fixed setup identities against independent paired datum observations and explicit combined error declarations. It does not automatically transform or qualify earlier separate jobs and does not change this standalone contract.
