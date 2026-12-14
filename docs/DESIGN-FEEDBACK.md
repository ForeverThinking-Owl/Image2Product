# Design diagnosis and correction

G14 connects [G11 planning and CAD](DESIGN-ORCHESTRATION.md), [G12 search](DESIGN-OPTIMIZATION.md) and [G13 experience](DESIGN-EXPERIENCE.md). The contract is `i2p-design-feedback/1.0`. The plugin diagnoses failures it can reproduce from a proposal. The host gathers feedback, identifies the current source and obtains review of the proposed changes.

## Diagnose

Call `i2p_design_feedback` with a G11 target and its proposal or recipe. Preserve the original source binding, role evidence, materials, study and design. Split grouped products first. Omit search to inspect the nominal checks, adjustable controls and locked parameters. Supply an explicit G12 search to express design requirements as hard bounds and order the objectives. Use the same units and variable order throughout the review.

For example, suppose a circular end table has a fixed 460 mm top and a proposed 520 mm column. The proposal uses the adjustable parameter post. Add this search to the original design inputs for an illustrative 150 to 180 mm range.

```json
{
  "search": {
    "source": "Illustrative column range for this concept only.",
    "variables": [{"field": "parameter_mm", "key": "post", "values": [120, 160, 180, 200]}],
    "bounds": [{"metric": "v0", "min": 150, "max": 180}],
    "objectives": [{"metric": "v0", "direction": "max"}]
  }
}
```

The original column exceeds the envelope. If both 160 and 180 pass the other checks, the objective prefers 180. Converting post to USER_TARGET makes that edit inadmissible. Never clear a failure by changing its limit, reclassifying an input or inventing a missing property.

| Diagnosis status | Host action |
| --- | --- |
| NEED_INPUTS | Supply the missing dimensions, layout, component inputs or applicable cover limits. |
| NEED_SEARCH | Review the findings and define the adjustable proposal controls and criteria. |
| NO_NOMINAL_FAILURE | There is no failing check to repair in this scope. Inspect warnings. Use G12 for elective optimization. |
| NO_FEASIBLE_CORRECTION | Inspect trial counts and reconsider the proposed alternatives. The sampled domain may be incomplete. |
| NEED_TOOL | Resolve missing host capabilities and repeat diagnosis. |
| REVIEW_CORRECTION | Review the complete proposed changes, remaining role gaps and corrected G11 plan. |

Invalid source, routing or search declarations fail before correction. No host-authored diagnostics, candidate results, paths, arbitrary edits or scripts are accepted. Read-only diagnosis generates no CAD and stores no case.

## Read the evidence

- Inspect before and after. Findings identify the failed stage and available solver evidence. Cover checks identify strip, state, peak and limit. A solver that stopped early can leave metrics unavailable. A missing metric is unknown.
- The finite G12 search includes the original point, enforces declared limits and ranks feasible candidates. The trials summary can count several failed criteria on one sample. Use G12 for the full candidate table. To examine another ranked choice, repeat diagnosis with the G12 selection pair of search_sha256 and candidate_id.
- Each revert_checks entry restores exactly one changed control to its original value with every other edit fixed, then repeats the nominal checks. These probes are outside the ranked sample counts. A failure means this combination depends on the edit. A passing rollback can still change objective values. Check the actual failure codes because a different blocker can appear. This comparison cannot establish unique causation or global minimality.
- Review corrected_plan.arguments with i2p_design_plan and compare plan_sha256. Keep role, material and coverage assumptions visible. The feedback digest binds the reproduced search, selected plan, findings and rollback evidence. A digest is an integrity check. Human review remains the host's responsibility.

## Execute, check and remember

After review, call `i2p_design_correct` with the **original** inputs including search and any selection, plus reviewed_feedback_sha256 set to the reviewed feedback_sha256. Do not substitute the corrected proposal as the baseline. The plugin repeats diagnosis, rejects stale or blocked corrections and executes only the corresponding local G11 plan. It checks stage receipts, actual artifacts, requests and parent bindings. Optional resume must be a contiguous prefix of valid checkpoint pairs for the corrected inputs. Omit it for fresh generation.

A CORRECTION_VERIFIED result requires the full CANDIDATES_VERIFIED chain. Inspect cad.completed, after.warnings and after.role_review. A local surface or zone study remains separate from its parent assembly. Any unrelated gaps remain open.

- CAD_STOPPED reports the failed step and phase (GENERATION, READBACK, CHECKPOINT or INPUT_BINDING). Inspect the error and keep only the returned verified prefix. Resolve execution or integrity problems before retrying. Never change design limits to mask them. Another candidate requires fresh diagnosis and review.
- Local case capture defaults off. With remember set to true, the plugin publishes a G13 case only after the corrected chain passes. The case includes the feedback digest, failure codes, per-axis rollback outcomes and checked receipt hashes. Repeated capture of the same evidence is idempotent. Use i2p_design_knowledge to inspect case_sha256.
- CAPTURE_FAILED preserves cad_status and resume. Repair the storage issue and repeat with those verified pairs. Checkpoint verification runs again. An interrupted call has unknown completion.

All results are CONCEPT_ONLY with manufacturing HOLD, production release NONE and machine execution DISABLED. G14 leaves Product IR unchanged. Use the [manufacturing quality workflow](MANUFACTURING-QUALITY-CONTROL.md) for physical evidence, reviewed corrective actions and reinspection.
