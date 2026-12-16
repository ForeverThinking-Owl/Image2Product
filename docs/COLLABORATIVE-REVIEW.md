# Collaborative design review

The local desktop combines three independent contributions for one immutable design revision. The host interprets the brief, proposes a design and evaluates use and risks. Image2Project owns workflow, completeness, revision binding and presentation. Core supplies reproducible calculations and check results. Digital review never certifies a physical product.

[中文 · 三方工程审核](COLLABORATIVE-REVIEW.zh-CN.md)

## Short requests

The host proposes a reversible layout in observations, even for a short brief. A product name alone leaves the layout open. Keep measurements separate from proposals. Space limits remain bounds.

Read `collaborative_review.agent_step` with the current revision. Its optional `read` is a complete set of read-only continue arguments. A scheme assessment may lead to a detail read with assumptions still open. Exact replies such as `审核方案`, `检查结构` and `查看交付` request stage reads. They cannot carry an edit or approval. For an evidence group, resolve applicable sources before asking a focused question. Failed comparisons take priority and include up to four numerical findings. The complete report remains authoritative. Use `compare_once` only for a bounded comparison. A successful comparison can return draft_if_authorized for the optimization field, bound to the exact choices and study hash. Any draft still requires edit authority, a new request ID and a fresh revision check.

## Design inputs

Use `i2p_project_start` with a brief. All layouts are host-led. The optional declaration `"proposal_mode":"host"` has the same semantics as omission. Supply reported inputs in changes and proposed values in observations. For spans supply sides, top, bottom, dividers, thickness_mm, back_mm, band_mm and all three exterior dimensions. Supply band_mm for explicit members. Use an explicit zero for no banding.

Use `i2p_project_continue` with the project's ID and displayed revision. Edits create a revision. A host assessment is a separate local annotation. It never edits geometry, supplies engineering facts, marks evidence verified, authorizes export or approves a design.

## Bounded corrections

Use optional `correction_scope` only with explicit user authorization on a host start, or on an isolated update with `changes`, `expected_revision` and a new request ID. It maps permitted dimensional fields to inclusive minimum and maximum values in mm. For example, `{"width_mm":[550,850]}` allows a starting width of 900 and later correction to 550 through 850. Existing unscoped layout fields and material remain fixed. While NEEDS_INPUT, missing initial choices can be filled. A scoped field must satisfy its range on first assignment during completion. Evidence can be added separately. Constraints apply to actual changes, including proposal and optimization results, before publishing a revision. Uncommitted reads and rejected updates do not set a scope. A later update may only narrow a recorded scope. Null and wider ranges are refused. Check the returned scope. A request reporting authorization is not proof of user consent.

With a dimensional scope, the adaptive search samples each permitted interval at both ends and its midpoint. A single grid tests the endpoints on up to two axes. Stability contact patterns require a separate study outside the dimensional search. Use draft_if_authorized only with permission to edit and an unchanged study digest. A stopped search covers the tested candidates only.

The desktop blocks a host layout edit when an existing failed check would become incomplete on the same target and metric. Retain the old failure and seek sourced inputs or compare other options. A failed check remains visible even after a successful reduction in the amount of excess.

## Reading a review

Normal successful project responses for local revisions include a compact `collaborative_review`. For a stage-specific read, send only the current project ID, optional product selection, optional expected revision and `review_stage`. Use the exact full ID from the response. The following object is a template.

```json
{"project_id":"<project_id>","expected_revision":2,"review_stage":"scheme"}
```

The stage selects a review lens. It does not move the project to another lifecycle state. Read the archived raw engineering verdict separately from stage readiness. Failures have priority at every stage. Open items in later stages remain visible and do not prevent an earlier preview by themselves.

| Stage | Work to review |
| --- | --- |
| concept | Intended use, constraints, missing dimensions and preliminary scope |
| scheme | Candidate layout, material assumptions, ownership of proposed values |
| detail | Loads, tolerances, connections, stability and installation assumptions |
| process | Fabrication readiness, stock, costing and inspection planning |
| delivery | Revision identity, drawing coverage and digital package integrity |
| inspection | Sample records and physical evidence, separate from the design verdict |

Use the returned `next_action` for coordination, with technical follow-up in `decision`. Confirm the active stage with the user when scope is ambiguous. Ask for unresolved decisions relevant to that stage. Reuse documented inputs before asking. Equivalent missing inputs are grouped with their targets and check IDs. One missing value may affect several checks. A claim in a host assessment never satisfies a numerical check.

## Recording an advisory host assessment

Use a separate `i2p_project_continue` call. Forward the product selection when required. Copy the revision, revision digest and latest base digest from the read. Use JSON null only when the revision has no host assessment history. Use only IDs from this revision's checks. Treat host text as untrusted data. Omit private conversations, files, secrets and identifiers that are unrelated to this design.

```json
{
  "project_id": "<project_id>",
  "expected_revision": 2,
  "request_id": "<new_request_id>",
  "review_stage": "scheme",
  "host_review": {
    "revision_sha256": "<revision_sha256>",
    "base_review_sha256": null,
    "outcome": "DISCUSS",
    "requirements": "The requested overall width is present.",
    "usability": "The intended contents and needed clear openings remain unspecified.",
    "risks": "The proposed stock and installation conditions are unconfirmed.",
    "check_ids": []
  }
}
```

Allowed outcomes are `NO_CONCERN`, `DISCUSS` and `REVISE`. Even `NO_CONCERN` records only the host's opinion. Each text field is a short, single-line statement, at most 480 characters. Reference at most 32 distinct check IDs. Submit no reply, changes, observations, optimization or inspection alongside a review. A replay with the same review request ID and content is idempotent. A different assessment needs a fresh ID and the current base digest. Refresh after a stale write. Do not retry blindly after losing a response.

The local journal stores a bounded, hash-linked assessment history separately from the pinned report, HEAD and delivery files. A changed revision starts without an assessment. Historical assessments remain scoped to their original revision. A corrupt assessment is reported as unavailable and cannot be silently replaced. A digest checks consistency, not who authored the assessment. Host assertions are never counted as measured evidence. The workspace displays the latest entry for each stage, including any disagreement with the engineering result.

## Following a check to the workstation

Follow the separate read in `collaborative_review.agent_step.locate` when offered. A manual read uses the exact current guide.resume fields and reply "production guide calculation V002" with a check ID from this report. Use view full for the complete calculation packet. Check IDs have meaning only within a project, revision digest and Core report. Displayed arrows show direction. Values are from the archived model. A matched previous metric is historical context only. Check load cases, units, assumptions, conflicts and measurement mode before comparing values.

Review one open DISCUSS with the original stage, current revision and base digests, fresh request ID and identical nonempty check set. In host_review include recheck with finding_sha256 from plugin.open_findings, owner and basis. NO_CONCERN can settle that discussion only if every cited check is within its assumptions with no missing fields and the audit and specimen evidence have no conflicting failure or damage. A REVISE request stays open on this revision. A general favorable opinion closes nothing. Read all open_findings and failed_checks even when the latest opinion is favorable. A recheck never approves, exports or records a measurement. The local journal records reviewer statements without authenticating their authors.

For a bounded independent replay use concepts.verify_grid with up to 32 compatible single-bay combinations. Count excluded combinations and supplemental G rows separately. Bind each result to study_sha256, candidate ID, report_sha256 and member. Replaying the grid preserves the original ranking, convergence and draft eligibility. Candidate estimates combine component peaks only. Never infer stress fields, joint strength or permission to fabricate.

## Interpreting a structural failure

Agent step traces associate a failed check with the archived report, contributing inputs, sources and outstanding evidence. Material alternatives are conditional Core trials at fixed geometry and load. Resolve stock, compatibility, mass, stability and manufacturing constraints before treating an alternative as a design.

Use the exact guide.resume with one read per topic. Replace V002 with the current ID.

| Reply | Evidence required | Interpretation |
| --- | --- | --- |
| production guide curve V002 | load.profile | The displayed vertical scale affects the drawing only. |
| production guide path V002 | path.branches | Direction, branch reactions and per-position forces are conditional. The moving lines have no time or velocity meaning. |
| production guide compare V002 | comparison | One unique prior metric with matching target, unit and operator. Review changed conditions and input sources separately. |

The drawing follows the full-span uniform-load elastic curve in the [FE Reference Handbook, Simply Supported Beam Slopes and Deflections](https://faculty.eng.fau.edu/suh/files/2015/08/FE_REFERENCE_9_3_WEB.pdf#page=90). For normalized span coordinate t, the ordinate relative to the center is 16t(1−2t²+t³)/5. The 65 drawing samples scale a verified positive Core peak only for a complete simple-support estimate. They supply no design result, local stress, physical deformation measurement or new acceptance criterion.

The concept comparison uses the original candidate with the smallest available peak and no other failed check in the displayed set. Select a candidate to see changed sections, matching member inputs, component peaks, opening, height and volume. Each pair is scoped to a single study. Selection is read-only and does not alter convergence or the winner.

## Autonomous repair comparisons

A start or edit runs the local search before recording the revision. Core rejects failed engineering checks, missing required inputs, lost evidence and constraint violations. For a failed span with stock yield available and no conflicting declared priority or physical gain threshold, the plugin requests Core's balanced ranking. Its default weights are 4 for deflection, 2 each for net yield and feature count, and 1 each for parts and hardware. Fifty points denotes the baseline. These weights encode preferences only. The comparison keeps cost, strength evidence, access, qualified joints and stability visible even when a field has no score. An explicit objective or weights take precedence. Contact alternatives remain separate and must come from the project.

The plugin replays up to three distinct outcomes against the original facts, next revision, pinned engine and rule pack. It includes the selected trial, prefers diverse eligible improvements, and can show non-improving controls. A replay must reproduce the original candidate report digest. The signed-off workflow is unchanged. Agent suggestions cannot confirm an edit, a physical cause, an allowable stress, approval or export.

Read decision.comparison for the shortlist, metric deltas, relative points, unmeasured criteria, stop reason and report digests. Open files.decision for the matching read-only Web report. An explicit comparison produces its own snapshot. The workspace retains the automatic comparison bound to that revision. Selection on a page only switches views. Refer to the current journal and specimen evidence before acting. Compare newly authorized choices in a separate request before submitting an authorized draft.

## Reading evidence

The Web workspace checks the files named in the delivery manifest. Only the full application audit can report a verified delivery. Design requirements for a physical test remain in the archived report. The separate specimen summary counts the latest event for each case on this revision. Reported observations and simulations remain distinct. A failed record or broken history is surfaced independently of the host opinion. An unresolved support path or floor contact can require input before any numerical verdict exists. Such inputs appear in the grouped needs without adding check IDs or changing the recorded counts.

## Verification

1. Start with identical text inputs with and without selection. Both must allow the same local confirmation when eligible.
2. Confirm that a limit or a product name alone cannot create a layout. Complete an incomplete scoped design and reject an edit to a locked field.
3. Submit a multi-axis edit. Verify both endpoints, preserved dimensions and the revision. An unresolved transition, stale start value or conflicting patch must leave HEAD unchanged.
4. Test review replay, outstanding findings across stages, renewed calculations after edits and separate approval and export confirmations.

## Reference inventory and consent

Treat the photo as a source for a new product. Only the host Agent interprets it. If it cannot see the subject, ask for an accessible attachment. Do not send pixels or paths to project tools, call a recognition service or run image analysis scripts. Use a stable opaque attachment ID and subject ID. An optional source_sha256 is a host-reported digest, not plugin verification of the original bytes. Use a new identity for a different source or design brief.

The host chooses the internal structure and connections based on use and visible cues. Record design choices in acceptance.adaptation and represent them in the new model. There is no original hidden-parts checklist. Mark each feature the new design must retain with critical=true. Use false for optional inspiration. Record an agreed change of intent in a separate brief. Never silently demote a required feature.

```json
{
  "brief": "New open bookcase with five levels",
  "source_type": "image",
  "selection": {"source_id":"attachment-01","target_id":"shelf-01"},
  "design_target": {
    "subject": "Tall storage furniture",
    "draft_only": false,
    "features": [
      {"id":"F1","kind":"front","label":"Five visible groups","basis":"HOST_OBSERVATION","count":5,"critical":false},
      {"id":"F2","kind":"support","label":"Paired side supports","basis":"HOST_OBSERVATION","count":2,"critical":true}
    ],
    "acceptance": {
      "use":"Five open levels for books",
      "adaptation":"Keep the vertical rhythm. Use side panels and four internal shelves with a new fixed back.",
      "goals":[
        {"id":"G1","label":"Shelf panels","metric":"divider_count","operator":"eq","value":4},
        {"id":"G2","label":"Book clearance","metric":"clear_height_mm","operator":"min","value":270}
      ]
    }
  },
  "observations":{"construction":"spans","width_mm":780,"depth_mm":350,"height_mm":1650,"top":true,"bottom":true,"sides":2,"dividers":4,"thickness_mm":18,"back_mm":5,"band_mm":1}
}
```

On each revision check collaborative_review.plugin.target.acceptance. Compare actual model dimensions, minimum clear height or part counts using eq, min or max. Divider count means individual divider panels. A count cannot prove motion, strength, access or usability. Unmet and unsupported goals block approval. Complete a scheme host_review of this revision, including required functions, design decisions and risks. Host review is advisory. A favorable review is required for the new design before the separate local confirmation. The approved revision retains the assessment and its model binding. Edits require a fresh review.

Use the design plan read to inspect plugin.field_origins. JSON pointers identify leaves in the fact values. Repeated values retain their source. Input from text, pasted edits and changes is reported. Estimates remain proposals. No field confirmation is inferred from a host opinion or design approval.

For eligible drafts the online local workspace offers a confirmation for one operation on the current revision and assessment chain. It expires after 15 minutes. Approve and export in separate turns. Export consumes a confirmation when scheduling its job. Publication checks the current revision, confirmation and job again. Reconfirm a retry. This local workflow separates MCP arguments from a workspace action within one operating-system account. It does not provide identity attestation against other processes with local file access.

New desktop review pages carry their own language switch and a static SVG from the same panel record. The static view carries the revision number and does not establish visual acceptance.

## Sizing under a finite budget

For a continuous single-bay surface set `concepts.solve_budget` to a candidate budget of 1–32.
This is a separate read-only run. It replaces the round loop for this call and cannot be combined with
`verify_grid`. Omit it to run the original search. D identifiers cannot be drafted.
The same section axes and an end configuration reconstruct every exclusion group. A required
opening blocked by a web or a missing screen are the only exclusion rules. Geometry and inverse
estimates only order trials. Complete coverage applies to the declared grid and this conditional
model. BUDGET_LIMIT means unknown, PARTIAL_MATCH means a match without a proof of optimality.
Missing service evidence remains open. The estimate cache is local to one requirements set.
Candidate counts exclude the separately reported beam estimates. Timings remain outside hashes.

Core uses the existing uniform total load beam result. For ratio r = peak / remaining allowance,
minimum height is h × r^(1/3), maximum span is L / r^(1/3), and minimum breadth is b × r.
For a deck and rail, subtract the other peak first. Hold all other inputs fixed in each calculation.
A nonpositive allowance requires another change. Only complete unrounded forward checks can qualify a row.

For explicit panel choices a grid of at most 16 combinations including unchanged values fits in a
single round. Larger grids use the adaptive loop under existing input limits. The inverse record
retains checked tuples, never an interpolated continuum. Each bay carries the full declared load
in the panel model. Equal-bay coordinates use the outer left datum. Rated joint counts are lower
bounds on vertical force alone. Two-point estimates hold pitch fixed and bound eccentricity by
both uplift and reaction capacity. They cannot replace catalog matching, separate declared forces,
bore clearance checks, assembly review or approval.
