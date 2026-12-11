# External engineering artifact intake

## Purpose and current support

Reuse real, authorized host tools rather than creating a vendor-specific driver just to receive a result. An external result becomes an integrated project artifact only after a fixed validator accepts actual local bytes. The first contract, nominal_panel_schedule_csv, accepts the per-part nominal panel schedule for the frameless open equal-shelf cabinet. It does not accept arbitrary CAD, STEP, STL, GLB, PDF, spreadsheets, archives or scripts. The intake validator is not an external provider and does not claim a provider was installed, probed or executed.

Discover the current descriptor in i2p_capabilities.external_artifact_intake. The provider catalog and algorithm count do not increase merely because this file-exchange route exists.

## Host handoff

1. Obtain the current reviewed revision from i2p_product_get and supply that actual revision to the authorized external tool. Record the real provider name, version (use unknown when unavailable), operation and transport. Do not fabricate execution evidence, store credentials or signed URLs, or send external data without the required authorization.
2. Stage the actual result bytes in the existing run's work/external directory. Create that directory if needed. Only a basename matching the advertised filename pattern is accepted: ASCII letter or digit followed by up to 79 letters, digits, underscores or hyphens, then .csv. No absolute path, traversal, URL, symbolic-link file or directory, or Windows device basename. The file must be nonempty, no more than 128 KiB, with UTF-8 encoding (optional BOM).
3. Compute the SHA256 of the exact bytes, then call i2p_external_artifact_import with run_id, revision_sha256, artifact_type (nominal_panel_schedule_csv), filename, source_sha256, and provenance containing provider_name, provider_version, operation, transport and input_revision_sha256. The last field must equal the reviewed revision. Transport is one of host, mcp, rest, cli, sdk or file_exchange. Provider identity and the original operation remain host declarations, not independent proof.
4. Check the returned status and job ID with i2p_provider_result. Do not use failed, interrupted, tampered or historical jobs as current deliveries.

## Format and acceptance

The exact header is:

~~~csv
part_id,role,finished_u_mm,finished_v_mm,thickness_mm,quantity,material_grade,status
~~~

There must be exactly one row per reviewed Product IR nominal_geometry.parts entry, in any order. Each part ID and role must match; no duplicate, missing or extra row. The three positive numeric dimensions are the reviewed finished_panel_mm u, v and thickness, expressed in millimetres. Decimal comparison allows an absolute numerical difference of at most 0.00000001 mm. This is a computational comparison rule, not a physical or manufacturing tolerance. Quantity must be 1; material_grade must be UNSPECIFIED; status must be NOMINAL_NOT_CUT_LIST. Material grades, grouping, blanks and machining allowances are not supported by this contract. Formula strings, nonfinite numbers, incorrect units, malformed CSV and invalid encoding are rejected. No formula evaluation.

## Evidence and authority

The existing current-revision and source checks and product lock gate publication. The Python application protocol loads the hash-identified revision and invokes the pure validator. The host uses the shared revision-bound job lifecycle, records an UNKNOWN receipt before execution, archives the input revision, request and review, and on success archives the exact accepted bytes as inputs/external-panel-schedule.csv, engineering/panel-schedule.csv and reports/external-validation.json. The report records source hash, revision, declared provenance, scope and validator version. The delivery index categorizes the engineering draft separately from inputs and reports; Web and print categories are empty. The provider ID image2project.external_intake identifies the internal validation service, with transport file_exchange. It is not the source vendor.

A succeeded receipt is not an authorization to manufacture. The reader verifies receipt and artifact digests, exact job-local artifact paths, archived revision identity, source/output equality, the deterministic validation report and the delivery index. A failed validation has no accepted outputs or delivery index; an interrupted operation must not be inferred successful. HEAD and the immutable Product IR are unchanged; a later design revision makes the job historical. A new import creates a separate job. Do not combine files from distinct jobs or treat a matching CSV as proof of the source CAD model, material, loads, drilling, assembly or process safety.

## Verification scope

The fixed Python validator passed 31 isolated positive and negative checks with a controlled nominal cabinet fixture. The exact gateway source passed 12 scenario groups with controlled project and connector fixtures and the Python validator: import and receipt recheck, partial-channel index, staging independence, stale revision, tampering, rewritten report with recomputed hashes, staged digest mismatch, wrong dimensions, path/format rejection, symbolic links, and the existing local CAD success/unavailable branches. These are targeted development checks, not full private-repository installation or live CAD/provider validation. Additional formats require their own deterministic validation contracts and end-to-end host qualification before admission.
