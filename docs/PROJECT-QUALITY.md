# Dimensional inspection and corrective action

Use the two [project actions](PROJECTS.md) for inspection plans and specimen evidence. The planner works on panel geometry, features and joints. It does not select a procedure by product name. A design revision contains the inspection requirements. Measurements, reviewed actions and retests live in a separate project journal. They cannot change the drawing, CAD delivery, remnant reservation or approval.

## Read the plan

Query `quality`, `inspection`, `first article`, `质量`, `质检`, `检验`, `首检`, `首件检验` or `不合格` as the reply to i2p_project_continue. Read the characteristic count, direct observation count, missing tolerances, design fit issues and case summaries. The query previews up to 24 characteristics. A part query lists associated inspection IDs. The complete plan is in product_ir.quality and the reviewed export.

| File | Purpose |
|---|---|
| quality.html | Printable inspection plan and drawing links |
| quality-plan.json | Full plan, revision identity and hashes of inputs and outputs |
| inspection-plan.csv | Characteristic, part, feature mark, operation, basis, limits, joints and installation steps |
| measurements.csv | Blank form for direct observations, bound to this reviewed drawing revision |

Each item has a readable ID, for example `H01/core_u`, `H01/Pass/position_v` or `H01/Pass/through`. For slots use the lower corner in the positive local setup axes. For bores use the centre. Follow the actual countersink opening face. Thread envelopes specify no drilling or inspection diameter. The joint reference and drilling setup can differ.

[Drawing tolerances](PROJECT-DRAWINGS.md) supply the general symmetric half-widths for core spans, individual feature coordinates, bore diameter and blind depth. Linked dowel holes use the row-specific pin_fit rule instead of the general bore tolerance. Each linked pin has one diameter observation across its mating bores. Diametral clearance is computed for each pair. Through features require a boolean breakthrough observation.

For supplementary dimensions, supply changes.inspection_limits with source and one or more of slot_pm_mm (both in-plane slot spans), radius_pm_mm, head_pm_mm (countersink opening), band_pm_mm and finished_pm_mm (banded finished V). These nonnegative half-widths in mm never override the drawing or fit limits. The table replaces earlier supplementary limits. Null clears it. Use a supported engineering source for each table. No default shop tolerance is assumed.

READY describes coverage of the plan. Check design_fit_failures separately. A missing limit remains open. A fabrication conflict blocks the plan. Inspection checks here cover specified dimensions, excluding form, full geometric tolerancing, process capability, load, retention, durability and certification.

## Submit a first article

The following example is a partial simulation. Substitute the active project ID, reviewed revision number and actual case data. Submit inspection separately from replies, edits or approval. No new tool or hash entry is needed.

```json
{
  "project_id": "0123456789abcdef0123456789abcdef",
  "expected_revision": 2,
  "request_id": "trial-1",
  "inspection": {
    "case_id": "A1",
    "operation": "measure",
    "specimen": "Set01",
    "stage": "FIRST_ARTICLE",
    "mode": "SIMULATED",
    "acquisition": {
      "id": "Trial01",
      "operator": "Simulation",
      "instrument": "Virtual gauge",
      "source": "Synthetic software demonstration",
      "error_source": "Simulated deterministic absolute bound",
      "error_mm": "0.01",
      "readings": {
        "H01/core_u": "765",
        "H01/core_v": {"value":"358.08","error_mm":"0.02"}
      }
    }
  }
}
```

- Use REPORTED for externally supplied observations and SIMULATED for trials. The mode, stage and specimen set stay fixed for the case. Stages are FIRST_ARTICLE, IN_PROCESS and FINAL. One specimen ID identifies a tracked set of parts and mating pins, with one observation per direct characteristic in a cycle. Keep separate specimens in separate cases. Do not pool different parts to complete one sample.
- Use identifiers of up to 60 letters, digits, underscores or hyphens, starting with a letter or digit. Acquisition IDs are unique in a project. Use an optional stable request_id for the same case write retry.
- Use decimal strings for exact input. JSON numbers pass through the host's numeric representation. The measurement error is a supported absolute bound in mm, including relevant setup errors. A value can override the acquisition bound. The plugin does not verify calibration, actual acquisition or identity.
- Alternatively supply acquisition.csv containing the filled UTF-8 measurements.csv text instead of readings. Preserve the header and all identifying columns. Fill value and optionally error_mm. Leave unmeasured rows empty. For breakthrough use true or false and no row error. The importer rejects stale revisions, changed references, unknown or duplicate keys and direct input of calculated clearances.
- A numeric observation x with bound e represents [x−e, x+e]. PASS requires full enclosure within the inclusive specification. FAIL requires disjoint intervals. Remaining overlap gives INDETERMINATE, including tangency from outside. Clearance subtracts pin diameter from bore diameter and adds both error bounds. The calculation reuses the decimal tolerance and guarded position primitives. A missing reading remains MISSING. A reading with no limit is UNSPECIFIED.
- Results link back to candidate affected parts, contacts and [installation steps](PROJECT-INSTALLATION.md). Review these dependencies before authorizing work. An impact link does not establish another defect or a root cause.

## Case operations

Read a case with `inspection: {"operation":"get","case_id":"A1"}` on its project. Check inspection.current before using a result. For all writes use the current expected_revision. After measure also set inspection.expected_event to the latest inspection.event. A successful write records one new event. The project revision remains unchanged. The case limit is 24 events.

| Operation | Other inspection fields | Transition |
|---|---|---|
| measure | specimen, stage, mode, acquisition | Start a case on a reviewed design |
| append | acquisition | Add previously unmeasured direct items while collecting or open |
| review | action | Record explicit corrective review for the current findings |
| execute | execution | Record reported work. Only completed work permits reinspection |
| reinspect | acquisition, after_execution set to true | Evaluate a new cycle and reopen unresolved cases |
| get | none | Verify and replay the case including prior design bindings |

For review, provide action.kind (REMEASURE, PROCESS_CORRECTION, REWORK or DESIGN_CHANGE), owner, containment, corrective_action and approval with confirmed true and the actual user_answer. Review covers every current review_items ID. An explicit finding_ids list must match exactly. The existing [quality action policy](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/MANUFACTURING-QUALITY-CONTROL.md) also validates optional cause_category, cause_status, cause_detail and cause_source_locator. Defaults leave the cause undetermined. Show the implications before requesting a real decision. Never synthesize real approval or completion.

For execute, provide execution.actor, source, detail and completed as a boolean. This logs a report only. A design correction requires a separate project edit and approval between action review and execution. The new plan must differ, with complete criteria and no failed nominal fit. This transition clears the live readings and preserves the old records. Other actions must remain on the original design. Start a new case for a different specimen set.

Reinspection uses a new acquisition ID, a different normalized reading set and explicit confirmation that acquisition followed the recorded action. Cover every previously observed item again. After redesign provide all new direct readings. Partial coverage stays COLLECTING. Failures, ambiguous decisions, absent criteria or failed nominal fits keep the case OPEN. Full coverage can reach ACCEPTED_DIMENSIONS on the first cycle or CLOSED_DIMENSIONS after corrective action. Both are immutable dimensional outcomes. Check the evidence mode and separate engineering status. No state permits manufacturing or machine control.

## Evidence and recovery

Each case write produces inspection.html, inspection-record.json, inspection-results.csv and findings.csv in a new sealed directory. The inspection record retains event inputs and computed decisions. The response previews up to twelve measured findings. Review items also include missing limit groups and failed design interfaces. The original design folder remains unchanged. For audit keep both the design and the inspection records.

The existing project lock serializes updates. An atomic index points to per-case manifest chains. Case reads verify all archived event files, fetch the bound reviewed project snapshots and replay the transitions. An old inspection stays historical after a design edit. If a write is interrupted, read the case before retrying. These local checks detect inconsistent files. They do not authenticate people, independently verify instruments, implement an ERP or guarantee tamper-proof retention.
