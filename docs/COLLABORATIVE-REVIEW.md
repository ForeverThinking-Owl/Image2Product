# Collaborative design review

The local desktop combines three independent contributions for one immutable design revision. The host interprets the brief, proposes a design and evaluates use and risks. Image2Project owns workflow, completeness, revision binding and presentation. Core supplies reproducible calculations and check results. Digital review never certifies a physical product.

[中文 · 三方工程审核与升级路线](COLLABORATIVE-REVIEW.zh-CN.md)

## Short requests

For a bookcase or shelf brief without a host layout, the plugin can propose a concept at 800 × 350 × 1680 mm (width, depth, height), with 18 mm stock and provisional subdivisions. Explicit values and space limits take precedence. A proposal has no load rating. Confirm clearance, installation space and intended use. Write compact triples with explicit axes and a shared unit, such as `W x D x H 90 x 35 x 126 cm`. Use host mode when supplying a different arrangement.

Read `collaborative_review.agent_step` with the current revision. Its optional `read` is a complete set of read-only continue arguments. A scheme assessment may lead to a detail read with assumptions still open. Exact replies such as `审核方案`, `检查结构` and `查看交付` request stage reads. They cannot carry an edit or approval. For an evidence group, resolve applicable sources before asking a focused question. Failed comparisons take priority and include up to four numerical findings. The complete report remains authoritative. Use `compare_once` only for a bounded comparison. A successful comparison can return draft_if_authorized for the optimization field, bound to the exact choices and study hash. Any draft still requires edit authority, a new request ID and a fresh revision check.

## Design inputs

Use `i2p_project_start` with a short brief. Add `"proposal_mode":"host"` at creation to keep the host in charge of the layout across edits and optimization. The layout heuristic is skipped. Supply `sides` explicitly with the other listed layout choices. The compatibility path remains the default for existing clients. Explicit member validation, dimensional constraints and numerical checks apply in both modes. Separate reported `changes` from provisional `observations`. These use the established project units. Prefer structured parameters on edits, retaining any source wording that constrains scope. A host can propose an entire layout via observations. For a supported span assembly give construction, sides, top, bottom, dividers, thickness_mm, back_mm and band_mm together with the three dimensions from the user or proposal. The desktop assesses missing choices. It delegates incomplete legacy briefs to the pinned compatibility defaults and exposes their origin. Do not put loads, inspection limits, approvals or measurements into observations. A maximum dimension is a constraint. In host mode, supply a separate actual or proposed dimension to use within it. In the current turn, `plugin.overridden_suggestions` identifies differing scalar suggestions superseded by user facts. Count interior shelf levels using `dividers`. For two fixed shelves use `dividers=2` and `divider_mount=FIXED`.

Use `i2p_project_continue` with the project's ID and displayed revision. Edits create a revision. A host assessment is a separate local annotation. It never edits geometry, supplies engineering facts, marks evidence verified, authorizes export or approves a design.

## Bounded corrections

Use optional `correction_scope` only with explicit user authorization on a host start, or on an isolated update with `changes`, `expected_revision` and a new request ID. It maps permitted dimensional fields to inclusive minimum and maximum values in mm. For example, `{"width_mm":[550,850]}` allows a starting width of 900 and later correction to 550 through 850. Other layout fields and material remain fixed. Evidence can be added separately. Constraints apply to actual changes, including proposal and optimization results, before publishing a revision. Uncommitted reads and rejected updates do not set a scope. A later update may only narrow a recorded scope. Null and wider ranges are refused. Check the returned scope. A request reporting authorization is not proof of user consent.

When a scope exists, the plugin selects endpoint trials on up to two dimensional axes in sorted field order. Core evaluates those options alongside the unchanged case. Supply explicit permitted choices to compare more axes or intermediate candidates. A sample cannot prove that no other design is feasible. Stability assessments remain separate.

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

## Reading evidence

The Web workspace checks the files named in the delivery manifest. Only the full application audit can report a verified delivery. Design requirements for a physical test remain in the archived report. The separate specimen summary counts the latest event for each case on this revision. Reported observations and simulations remain distinct. A failed record or broken history is surfaced independently of the host opinion. An unresolved support path or floor contact can require input before any numerical verdict exists. Such inputs appear in the grouped needs without adding check IDs or changing the recorded counts.

## Migration and verification

1. Inventory installed entry points and separate desktop documentation from operator references. Keep existing requests, delivery manifests and archived checks readable.
2. Introduce the host assessment, desktop stage checks, Core quantitative projection and capability discovery. Test no-review defaults, stale and conflicting submissions, failed checks, new revisions, stage switching and bilingual rendering on isolated projects.
3. Migrate remaining legacy proposal, presentation and persistence responsibilities behind those boundaries. Require parity for supported edits, explicit members, optimization, approval and rechecks before retiring a compatibility path.
4. Introduce remote numerical services only with a verified contract, explicit authorization, reproducible version binding and independent access tests. Desktop review works locally.

## Reference inventory and consent

Before a photo-based start, identify the subject with selection and attach a design_target. The immutable project snapshot retains the feature records independently of the generated panel layout. Repeated starts on a selected product return the current project. A replacement target requires a new product identity.

```json
{
  "design_target": {
    "subject": "Curved chest",
    "draft_only": true,
    "features": [
      {"id":"F1","kind":"front","label":"Visible front groups","basis":"HOST_OBSERVATION","count":5,"critical":true},
      {"id":"F2","kind":"drawer","label":"Pull-out storage","basis":"HYPOTHESIS","critical":true}
    ]
  }
}
```

Compare the model with collaborative_review.plugin.target on each revision. A named role can establish an inventory count only. Unsupported items and missing links stay visible in pending_checks. The current host-only path cannot bind image bytes or establish a visual match. Photo targets stay in draft. Existing selection-only records without a target are treated conservatively. New assessment notes cannot erase a concern on the same revision.

Use the design plan read to inspect plugin.field_origins. JSON pointers identify leaves in the fact values. Repeated values retain their source. Input from text, pasted edits and changes is reported. Estimates remain proposals. Unverified historical USER values are labeled on read. Inspect the immutable archive for the original spelling. No field confirmation is inferred from a host opinion or design approval.

For eligible drafts the online local workspace offers a confirmation for one operation on the current revision and assessment chain. It expires after 15 minutes. Approve and export in separate turns. Export consumes a confirmation when scheduling its job. Publication checks the current revision, confirmation and job again. Reconfirm a retry. This local workflow separates MCP arguments from a workspace action within one operating-system account. It does not provide identity attestation against other processes with local file access.

New desktop review pages carry their own language switch and a static SVG from the same panel record. The workspace decorates older verified responses in memory. The static view carries the revision number and does not establish visual acceptance.
