# Desktop execution

The desktop runs all panel project commands locally. Installation needs Node 20+ and Python 3.10+ with SQLite. In a source checkout run npm run build before testing. The build verifies the Core pin and the exact subset in desktop.lock.json. The installed client needs no Core checkout. It includes the Python project application, journal implementation, standard mathematics, selected CAD adapters and a self-contained review viewer. Keep the installer and its receipt private until distribution of this subset has been approved.

## First connection

After host approval and any required reload, call i2p_project_continue with project_id workspace. Explain workspace.access in the user’s language and show workspace.index as the offline fallback. Calling environment separately verifies workspace writes, evaluates the shelf-beam algorithm and probes the CAD interpreter. This is a local test. A successful installer test cannot confirm registration in the current host session.

Use project_id recent with optional search to find a name, label or ID. Review the selection, then pass guide.resume unchanged when editing. Changes require the current expected_revision. Keep request_id stable when retrying. Image2Project manages project identity, coordinates the host review and records the Core reference with each revision. Core supplies reproducible checks. Only the user can approve the displayed design.

## Optional CAD

For STEP, PDF and DXF export use a reviewed local interpreter with CadQuery, ezdxf and ReportLab. Set I2P_CAD_PYTHON to its absolute executable path before starting the host if it differs from the desktop Python. No automatic installation. Confirm the displayed design before export. Check state EXPORTED, the manifest and the audit. If export fails, resume the reviewed revision, resolve the missing dependency and retry. Design review and simulated inspection never release production.

## Ownership and privacy

Each local project requires its .local-core marker, immutable revision records and bound engineering reports. Unrecognized folders are excluded from the gallery, recent results and method reuse. Back up Workspace and Config together. The desktop never submits projects or inspection records to an engineering service.

New notebooks default to local storage. Existing automatic sharing choices are preserved separately for knowledge and requests. Review the switches on Home. Enable I2P_OFFLINE=1 before launch to block plugin service traffic and submissions. Restart the host and viewer when changing these settings. Model calls, browser links and host network policies are separate.

## Collaborative review

Use the local project continuation action with the current project and the selected review_stage to inspect a stage separately. The host checks intent, applicability and unresolved assumptions. The plugin assembles the project evidence and identifies follow-up tasks. Core provides the quantitative review derived from the bound report. Treat host assessments as revision-specific advisory records. Submit changes or approvals in separate calls.

The engineering status may stay INCOMPLETE even when a design is ready for a visual discussion. Read individual findings, failed checks and unresolved evidence. Keep actual verification results separate from stage readiness. When migrating a workspace preserve every journal and its review files, including separate advisory records.

## Review and workspace advisories

Use i2p_project_continue with the project ID and reply "engineering review" or "工程审阅". A normal guided handoff includes a summary under engineering_review. A review query or full view includes all checks, citations, missing evidence and scoped matches. The report is design-only. The audit command checks deliveries and specimen history separately. No decision authorizes production.

The desktop records a verified report next to the journal and keeps its digest in the revision. The report contains private rule text and must stay out of shared folders. Back up the entire project store. Missing or damaged reports prevent revision changes. Inspect review_binding for the revision and evaluating Core commit. A read never attaches current private rules retroactively.

An optional UTF-8 Knowledge/engineering-rules.json under the returned workspace root supplies local rules. It is read on design changes, explicit refresh and approval. Private notes and submissions are never imported automatically. Use at most 128 KiB and 32 rules. The following example demonstrates syntax with a synthetic test value. Replace it with your own scoped evidence before use.

~~~json
{
  "schema_version": "i2p-experience-rules/1.0",
  "rules": [
    {
      "id": "shop.span.review",
      "version": "1",
      "source": "Demonstration only",
      "evidence": "Synthetic comparison for a test workspace",
      "scope": {"material_id": "EGGER_P2_18", "role": "divider"},
      "metric": "span_mm",
      "operator": ">",
      "threshold": 1000,
      "unit": "mm",
      "action": "Compare a supported alternative using the same design load."
    }
  ]
}
~~~

Use unique IDs and change the version when revising a rule. The scope requires one or more exact matches on material_id, role or target (the part ID). Conditions combine with AND. Use span_mm, thickness_mm, deflection_mm or margin_mm and one of <, <=, >, >=. Missing inputs remain visible even when another part triggers the rule. A catalog material match is tentative. No expressions, scripts or arbitrary fields are evaluated. Local advice cannot make a failed check pass.

After changing the file, request "refresh rules" or "刷新规则" with the displayed guide.resume and a fresh request_id. Changed results create a new draft even for a previously reviewed design. Review that draft before explicit approval. Repeating an unchanged refresh creates no revision. If the file is malformed, correct it before editing. Removing the file and refreshing removes its rules from the new draft only. A damaged archived report requires restoring its original bytes from backup.

## Automatic panel studies

A failed deflection check on a new or edited local design triggers an in-memory comparison. A complete shelf draft without failed checks can also receive an automatic balanced study. Missing geometry or service evidence produces a list of missing inputs. The agent can repeat the screen with the existing continue action and reply "optimize" or "优化". Generated alternatives have no write authority.

For a scoped search pass guide.resume and an optimization object to i2p_project_continue. For example, when the user permits only a material change, use the following additional fields to calculate and save a better draft in one call. Generate a unique request_id for each new write.

```json
{
  "request_id": "material-study-001",
  "optimization": {
    "mode": "draft",
    "objective": "deflection",
    "choices": {"material": ["MDF", "particleboard"]}
  }
}
```

Use mode "compare" for a read-only study. Supported options are width_mm, height_mm, depth_mm, thickness_mm, material, interior_supports, divider_mount and joint_rules. A single grid (max_rounds=1) permits up to 16 combinations including the unchanged design. Alternatives keep all other inputs fixed. Objectives are deflection, net_yield, cost, parts, hardware, features, reserve_N, clearance_mm, stability_margin_mm and balanced. A candidate cannot reduce the worst structural margin or a declared joint reserve. Missing prices prevent cost ranking. Explicit member layouts need individual engineering review.

The desktop rechecks the current model and rule pack under the project lock. A strict improvement with no failed checks or new blocking risks is rebuilt by the normal project planner. Only an identical winning review digest may advance the journal to DRAFT. The revision records the choices, proposed changes and review digests. An optional study_sha256 binds a draft to a comparison with the same explicit choices. Keep the same request_id and arguments on retries. Earlier deliveries remain attached to their original reviewed revisions.

The search compares a finite set under a fixed total distributed load. Check self weight, supports, material specifications, trial stock and outstanding evidence before relying on the result. No approval, export, field submission or production release occurs automatically.

### Support and fitting alternatives

Use the following field with guide.resume for an in-memory comparison of unchanged versus divided spans and fixed versus removable mounting. Keep the size and material fixed by omitting those axes. To apply the highest ranked feasible improvement, use draft mode only within the authorized domain and supply a fresh request_id.

```json
{
  "optimization": {
    "mode": "compare",
    "objective": "balanced",
    "choices": {"interior_supports": [1], "divider_mount": ["REMOVABLE"]},
    "weights": {"deflection": 4, "net_yield": 2, "features": 2, "hardware": 1, "parts": 1}
  }
}
```

The example uses the defaults. Other balanced weights must select at least two metrics using integers 1 through 100. Scores compare each candidate with the baseline of 50 using the share of the combined pair favoring the selected direction. A pair of zeros ties. Use score.components and pareto to understand the tradeoffs. Scores do not represent physical acceptance. Missing price or rating evidence blocks any study requiring it.

Use zero to two interior uprights within the 16-panel limit. The top and bottom remain continuous. Interior shelf levels split into equal bays. Verify usable width, support reactions, upright strength, anchorage, stability and actual weight separately. The full declared load is screened independently on each bay. A topology change with targeted features, joint evidence or installation overrides requires individual review.

Mounting choices are FIXED or REMOVABLE. Each joint_rules option maps existing joint IDs to specific fitting SKUs. The planner rebuilds the contact graph, checks placement, bore collisions and declared ratings, and reviews the resulting assembly. Unverified tolerances and entirely unpriced trial items remain open. A study digest binds the baseline, objective, weights, options and evaluated results.

## Structural decisions and reviewed methods

The existing start and continue actions now return a structural diagnosis. Omit the objective to use it. Use the full engineering review for the complete branch list and load cases. The branch reaction calculation covers one uniformly loaded span at a time. Whole-assembly tipping and sliding need a separate, sourced case. For input units, assumptions and field names see the shared workflow. Never copy independent span loads into the whole-assembly case automatically.

Automatic search can use up to three compatible methods from the latest approval in each of up to 24 other recent local project journals. It looks back at most eight revisions per journal. The approved design, its draft and the baseline are verified using the local journal and review hashes. The comparison matches the structural diagnosis, construction, supports, material, gauge and shelf arrangement. Only material, gauge, mount and interior support choices can seed another study. Unconfirmed drafts, incompatible records and damaged history are skipped. Every suggestion is recalculated under the current facts and rules.

No shared case database, upload or model call is required. The journal remains the source of history. To disable reuse in a comparison set optimization.reuse_experience to false. Supplying an explicit choice domain always disables outside candidates. A proposal never inherits approval, load ratings, installation conditions or test evidence.

## Revision decisions

Each local design response includes decision.next_task, constraints, check counts and links to the current revision and report digests. Send reply "design plan" with guide.resume for the complete task list, fact sources, verification rows and failure trace. The query leaves the journal unchanged. Use the archived verdicts. Up to eight verified parent reports establish transitions by area, target and metric. Missing, corrupt or truncated parent history limits attribution. Concurrent input changes are diagnostic leads. Physical evidence remains separate from digital checks.

Explicit design_constraints merge across turns. Check paired-side openings in mm and fully priced direct estimates in the budget currency. Locked fields cannot change in the same turn as their release. Store a bounded summary of automatic trials on the draft. Explicit comparisons are read-only. An applied optimization receipt includes convergence and both baseline and winning report digests. Resume from that revision after restart.

The desktop defaults to three rounds. The host may choose one to four. Both an automatic comparison and a search within explicit choices can combine partial repairs after inspecting failed metrics. Search up to 15 neighbors per round, including coupled support and mounting changes. Require positive incremental improvement of at least min_gain in objective units or balanced points. Reject returns to the previous eight consecutive optimization states including the starting design when in range. An intervening manual revision or review resets that history. Only the final verified winner becomes a draft. See the shared workflow for examples and stop reasons.

### Following a failed design through the loop

Read optimization.candidates and convergence.history together. Trials have stable IDs within the study, a parent, changed fields, a Core diagnosis and a report digest when calculation completed. A rejected trial with a measured failure can suggest the next dimension or combination. A missing rating, incomplete service case or an unverified installation stays unresolved. All trials use the same revision, declared loads, checks and baseline. For example, a taller opening may still fail deflection while a shorter span may still fail clear height. Testing both changes together requires both axes to be permitted for a draft.

A study stops when an improved candidate resolves the original failures under the recorded assumptions, when no new admissible changes remain, when gain is too small or when the round budget is reached. An initial comparison can generate hypotheses without permission to write them. With a recorded dimensional scope the desktop samples its bounds and midpoint, and requires a matching study digest before drafting. Other writes require an explicit list of authorized choices. Use the selected lineage and rechecked margins from the optimization receipt when reopening a project. Review the remaining evidence and risks separately. Approval and export each require a dedicated local confirmation.

## Functional structure concepts

The [host workflow](../skills/image2project/references/workflow.md#function-led-structure-search) turns a service function into access, screen, clearance and continuity constraints. The desktop composes both end bearing lines along each horizontal axis. Core materializes each candidate through its parametric structure solver and checks contact, support paths, openings and conditional simple-beam deflection. All trials share the envelope, service case and constraints.

Search starts at the smallest supplied sections. A deflection failure can trigger a new bearing line, a thicker deck or a deeper or wider transverse rail according to the controlling contribution. The maximum is three equal spans, eight different trials per round and four rounds. The plugin retains rejected cases and traces each child to its parent. It ranks feasible trials by minimum solid volume, part count or conditional deflection. Ties use volume, count and trial ID. A bounded study does not establish a global optimum. Missing load, modulus or deflection limit prevents a recommendation. Numerical acceptance covers only the stated model.

Comparison artifacts stay beside the local journal. A new start retains its functional inputs on that revision. An explicit comparison on continue saves a separate study without moving HEAD. A panel draft request recomputes the archived study against the active revision and pinned Core. It checks the current engineering rules and every realized panel, then re-enters the normal engineering review as a host proposal. An existing layout, visual target, scoped edit or unrelated evidence prevents automatic conversion. Further stability, joining and fabrication work on a frame needs its own evidence. No concept is an approval or an export receipt.
