# Manufacturing feedback and quality control

> Historical revision reference. Product-specific commands below have been retired. For new work use [industry review](INDUSTRIES.md).

The first corrective quality-case lifecycle applies to the existing open-cabinet profile and its integrated quality inspection. It connects engineering findings to a reviewed corrective action, reported actual execution and independently acquired reinspection. The case records are engineering drafts, not a production release, automated corrective machine controller, authenticated quality-management system, normative CAPA certification or a new delivery channel.

## Finding projection and authority

Open a case only from a current, successful integrated inspection receipt with nonpassing findings. Successful intake means the actual evidence was admitted, not that it passed inspection. The host calls the existing providerResult recheck, reads the fixed job-local receipt, request, archived evidence and computed report, and binds their digests. User-authored status reports are not accepted.

The Python projection records stable finding IDs such as surface/<part>, datum/<part>, part/<part>, bore/<hole>, axis_evidence/<hole>, functional/<connector>, design_fit/product and integrated/product. Each finding retains its category and nonpassing status. The original detailed subreports remain in the job. Base-limit hole-axis FAIL is a diagnostic rather than a second material-conditioned position failure; missing base-axis observation is a coverage finding. Datum-dependent form without a passing registration is incomplete. Nominal design fit remains independent from measured status; it can block closure even when integrated measured checks pass. Summaries may overlap component findings; their counts are not independent defect counts. No automatic root-cause attribution.

## Case state and operations

Use i2p_quality_control with the exact fields for the requested operation:

| Operation | Additional required fields | Result |
| --- | --- | --- |
| open | job_id (initial verified integrated inspection) | OPEN; case_id equals initial job_id |
| get | case_id | Replayed current or historical case, findings and history |
| review | case_id, expected_case_sha256, action | ACTION_REVIEWED |
| record_execution | case_id, expected_case_sha256, execution | AWAITING_REINSPECTION only when actually completed; otherwise ACTION_REVIEWED |
| reinspect | case_id, expected_case_sha256, job_id (new bound integrated inspection) | OPEN for remaining findings, or conditional closed state |

All require run_id and operation. Use the latest returned quality_case_sha256 as expected_case_sha256 for every mutation after open. Inspect get after interruption or stale hash; never blindly retry. Opening is restricted to one case per initial job. A linked reinspection is not a new initial case. Closed cases are immutable through this interface. A subsequent independent unbound inspection can open a new case.

Review action has exactly:

- kind: REMEASURE, PROCESS_CORRECTION, REWORK or DESIGN_CHANGE.
- finding_ids: all current finding IDs, exactly once.
- cause_category: UNKNOWN, MEASUREMENT, PROCESS, TOOLING, MATERIAL, DESIGN or HANDLING.
- cause_status: UNDETERMINED, HYPOTHESIS or EVIDENCE_SUPPORTED.
- cause_detail: actual assessment; for undetermined cause use a real explanation of what remains unresolved.
- cause_source_locator: null for undetermined, actual evidence locator for evidence-supported (non-UNKNOWN category); hypothesis may have a locator or null.
- containment: reviewed containment or hold decision.
- corrective_action: explicit proposed action addressing all findings.
- owner: responsible actual party.
- approval: {confirmed:true,user_answer:actual user confirmation}.

The review is an external human approval declaration, not physical work authorization by the software or independent proof of a cause. Action and evidence text must be concise and real. Do not synthesize approval, instrument records or work performed.

Execution has exactly actor, source_locator, detail and completed (boolean). Record actual work/attempt records, not predicted work. An incomplete execution preserves the reviewed phase and cannot admit a bound reinspection. No machine is commanded. Ordinary actions keep the current reviewed Product IR. A completed DESIGN_CHANGE requires an existing reviewed successor revision in the same archive. Without it the case stays open. The host checks the current revision, direct transition from the latest inspection's revision, changed Product IR and unchanged source identity, then records the reviewed transition SHA256. Do not weaken a requirement merely to hide a defect. The case does not change the design or its review chain.

## Reinspection acquisition and closure

After completed execution, acquire real independent measurements of the same physical specimen set. Stage a new integrated evidence JSON under work/external and compute its exact SHA256. Call i2p_external_artifact_import for cabinet_integrated_quality_inspection_json with its normal arguments and the optional quality_reinspection object:

- case_id: the existing case id.
- execution_sha256: the returned completed execution event hash (also current case hash).
- acquisition_id: a new actual acquisition identity, not reused within the case.
- source_locator: actual independent acquisition record locator.
- acquired_after_execution: true, a host declaration of actual ordering.

The gateway admits the binding only for this integrated type and checks the active completed event and reviewed revision under the existing product lock. The binding is archived inside inputs/request.json and included in the receipt's existing artifact digest. The measurement payload schema remains unchanged. Rechecking a historical receipt does not require the case to remain active.

Call reinspect with that newly verified job ID and expected case hash. Reject a repeated job, source digest, acquisition identity or identical canonical evidence fingerprint (excluding revision and selected source-locator fields), even if reimported or reformatted. The conservative fingerprint guard can reject a genuinely fresh numerically identical bundle; this initial contract has no override. It is not a cryptographic proof of physical freshness, instrument acquisition or all semantic replay attempts. Acquisition order and independent measurements require real external evidence. The specimen set and every previously identified panel/pin must match; newly supplied missing specimen identities may be added. Specimen replacement/remake, scrapping, concessions and changes that remove known feature/specimen identities are outside this first contract.

If any finding remains, including incomplete or indeterminate checks or failed nominal design fit, the case returns to OPEN with a new corrective cycle. Keep the earlier events and failures. Closure requires no findings, integrated PASS and nominal design fit PASS with actual specimen identities. Ordinary closure is CLOSED_CONDITIONAL; if a reviewed design correction occurred, CLOSED_REVIEWED_DESIGN refers only to the revised requirements, not conformity to the earlier design. A historical closure is not current when Product IR/source changes. No case status authorizes manufacturing; production_release remains NONE.

## Persistence and recheck

Store immutable i2p-quality-event/1.0 records under industrial/quality-control/<initial-job-id>/<sha256>.json and publish a separate HEAD.json atomically after validating/replaying the history and checking current design/source. Each record includes the previous hash, run/case identity and event. The existing product lock serializes writes and integrated reinspection admission; a mismatched expected hash prevents lost updates. The case is limited to 24 events, 1 MiB per record and 5 MiB total history. Limit or interrupted publication blocks further mutation rather than overwriting history. The trusted local filesystem assumption is unchanged; this is not an independently signed or power-loss-qualified audit ledger.

On read and mutation, replay the Python policy from the hash-checked chain, check archived receipt/request/evidence/report hashes for all earlier inspections, and rerun the existing provider result validation and snapshot for the latest inspection. New inspection attachments also get full existing provider result rechecks. Historical hash checks are not full re-execution of every earlier job. The project journal indexes case operations and case directory alongside other revision-bound records. The general iteration feedback tool remains available for non-quality feedback and routing suggestions.

## Verification and scope

The new quality_control.py passed 31 isolated Python snapshot/policy tests with a controlled contracts boundary and synthetic integrated evidence/report inputs. The exact new quality-control.js and quality-records.js passed 13 distinct local host scenario groups in batches using actual temporary file I/O, the new Python policy through a controlled subprocess bridge, and controlled provider-result and revision-store interfaces. Cases include opening and closing, missing review/approval, remaining findings, replay, specimen and revision mismatch, direct reviewed successor, separate redesign closure, historical state, tampering and stale case hashes. Core source blob hashes match those tested. These checks do not establish a complete installed repository run, actual integrated-validator/gateway/receipt execution with physical evidence, all host installations, calibrated instruments, process effectiveness, replacement handling, statistical process control, structural suitability or manufacturing release. Continue focused validation of a representative corrective case before closing the first-industry gate.
