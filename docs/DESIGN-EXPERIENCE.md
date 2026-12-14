# Engineering knowledge and reusable design cases

G13 connects the math catalog, [G11 design review](DESIGN-ORCHESTRATION.md) and [G12 constrained search](DESIGN-OPTIMIZATION.md). The contract is `i2p-design-experience/1.0`. The plugin can keep a local history of successful and failed trials and use it to choose which alternatives to test first on another product.

A case describes a search under specific assumptions. No statistical training, engineering qualification, live supplier lookup or device operation occurs. Mathematical knowledge remains in the reviewed registry. Saving a case cannot add an equation or change an acceptance limit.

## Read rules and compare cases

Call `i2p_design_knowledge` with an empty object for six engineering rules linked to the corresponding registered algorithm versions, original assumptions and tools. Supply the target G11 planning inputs for applicable rules and related cases. Use actual observations and a current source binding for archived work. Keep independent briefs separate. Resolve grouping and profile-specific routing first.

A target alone can locate family history. Supply its proposed layout, kit or recipe and any study and design for detailed matching. Omit search, selection and receipt pairs from this lookup. Optional limit is 1 to 24, default 8. Use case_sha256 to inspect one related record. Lookup and reuse do not create directories or generate CAD.

| Relation | What matches | Transfer scope |
| --- | --- | --- |
| STRUCTURE | Same family and structural signature, including proposal layout and profile types, kit sections or recipe anchors and material kinds | Only compatible controls on the new search grid |
| LOCAL_SURFACE | Common foam layer interface, profile, layer kinds, build direction, warp axis and compression presence | Only surface and cover controls, followed by the full target search |
| FAMILY | Shared product family without sufficient structural agreement | Read historical outcomes only |

Matches with reusable examples appear first, followed by relation, difference count and digest. Inspect differences in geometry, materials, conditions, roles, stages and engine. A matching signature is a routing aid. Dimensions, supplier data, fit and loads can differ. A change in a linked algorithm version blocks reuse. For a study, match the local interface before transferring any surface controls.

The summary groups all matched cases by original search digest before counting samples, failure categories, cover exceedances and violated bounds. Repeating a save, choosing another feasible point or adding a CAD check to the same search does not multiply its sample count. One sample may violate several bounds. Frequency counts describe only the sampled designs.

## Capture selected experience

1. Run i2p_design_optimize with an explicit search. Keep the inputs and returned search_sha256. Retain selection when saving an alternative other than the first choice.
2. To save a lesson, call `i2p_design_remember` with the same G12 inputs and the additional search_sha256. The plugin replays the search and compares its digest. It accepts no host-authored result, success flag or external file.
3. Optionally include the **complete** resume object from i2p_design_run on that specific G11 plan. The plugin verifies every stage, artifact, request and parent against the current source. It never runs missing CAD stages during capture. Partial or mismatched checkpoints stop the save.
4. Retain case_sha256. Exact repeats return ALREADY_SAVED. New evidence or another selected point can create a separate case.

Evidence is FAILED_SEARCH when no sampled point qualified, NOMINAL_SEARCH for a selectable nominal result or CAD_CHECKED_AT_CAPTURE when all attached receipts verified. The last label is historical. A later lookup does not reopen the old project or confirm continued availability of its files. Use original G11 checkpoints to recheck those artifacts.

The record contains algorithm versions, hashed context, role vocabulary, control keys, numeric criteria, baseline and selected metrics, warning and failure categories, sample ranges, search and receipt hashes and up to twelve correlated feasible tuples. The selected point comes first, followed by Pareto alternatives and ranked feasible points. An interval for one variable does not prove feasibility of any intermediate value or combination. Failed searches are advisory only.

## Recheck on another design

Supply `i2p_design_reuse` with **the new target's** complete G12 inputs including search, plus one case_sha256. Exclude selection and old receipts. Preserve all fixed inputs. Use the same set of adjustable fields and keys as the case. The variable order may change. Bound columns v0 through v5 still refer to the new order.

- The plugin selects the first stored tuple whose coordinates all occur in the new allowed grid and which differs from the new baseline. Even a refined old value must be explicitly admitted by the new grid. INCOMPATIBLE, ADVISORY_ONLY and NO_ADMISSIBLE_SEED produce no design handoff.
- It tests a small grid of current and proposed coordinates with no midpoint refinement. Every point passes through the ordinary G12 checks. The original target dimensions, materials, loads, limits, bounds and priorities still apply. No transfer of old CAD, approval or evidence occurs.
- If no edited point qualifies, expanded_for is NO_FEASIBLE_EDIT. For a local surface across structures it is DIFFERENT_STRUCTURE. In either case the plugin runs the full declared target search after the initial trial. Inspect trial_metrics, trial_evaluated, changed_after_expansion and search_result. The trial and expanded counts can overlap.
- Otherwise the reduced comparison may omit a better alternative. Call i2p_design_optimize on the untouched target inputs for a full-grid comparison. Even the full result covers only supplied samples and any requested refinement.

Pass next_call.arguments to i2p_design_plan when available. Check its digest against search_result.plan_sha256 before separate review and CAD. Never reuse another product's checkpoint. To save the new experience, use the new target with **search_result.search** and search_result.search_sha256, plus its own completed resume if available.

## Storage and integrity

Cases reside under the configured runs root at `.concepts/design-experience-v1/<case_sha256>.json`. Only hosts deliberately sharing that trusted root share cases. Use separate roots across unrelated clients or confidentiality boundaries. Records retain engineering dimensions and control identifiers. They omit photos, product names, raw notes, free-form solver messages, source paths and CAD binaries. No external synchronization occurs.

Each file is bounded to 32 KiB, named by its SHA256 and published by an exclusive hard link to a complete temporary file. The filesystem must support local hard links. A changed record, symlink or unsafe folder fails closed. An unfiltered scan is bounded to 512 files. Use a known digest for direct lookup beyond the scan limit. Hashes detect content changes relative to the recorded digest. They do not authenticate an untrusted workspace.

All results remain CONCEPT_ONLY with manufacturing HOLD, production release NONE and machine execution DISABLED.

## Engineering optimization

See [G25 engineering optimization](ENGINEERING-OPTIMIZATION.md) for rectangular STEP search, conditional Pareto decisions and optional G13 capture. The ENGINEERING_OPTIMIZATION subtype shares the content-addressed store. Supply its digest to a new engineering plan. Ordinary G12 searches skip this subtype.
