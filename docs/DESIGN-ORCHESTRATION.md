# Structure inference and local design orchestration

G11 exposes two tools under `i2p-design/1.0`. A host supplies observations or a design brief, selects one target and proposes dimensions and materials. The plugin compares role hypotheses, resolves nominal geometry and can run the resulting local CAD stages. No vision model, external model call, equipment access or production release is part of either tool.

## Start with evidence

Call `i2p_design_plan` with the same `host`, `available_tools` and either `subjects` or `briefs` used by [structure workflow](STRUCTURE-WORKFLOW.md). Use the current recognition guide binding and run ID for archived observations. VISIBLE requires actual visual access in this session. USER_REPORTED is for the user's own statements. Briefs are independent hypotheses. Never convert image observations to user statements when changing hosts.

Choose one target. Resolve missing observations and split groups before planning.

## Select a design

| Input | Nominal check | Local output stage |
| --- | --- | --- |
| proposal | G1 custom definition and parameters, optional profiles | structure (G2) |
| recipe | Explicit G8 assembly, optionally attached to the proposal above | component (G8) |
| study | G9 foam member, relief, cover and optional prescribed indentation | surface (G9) |
| design | G10 subdivision of a component, optionally driven by the G9 field | topology (G10) |

Supply a custom definition to discover missing dimensions. Supply named USER_TARGET or DESIGN_PROPOSAL records with reasons. Review differences between the assigned role counts and the observations or brief. Counts are lower bounds for observed parts. A count match does not establish identity.

## Execute or resume

1. Inspect REVIEW_PLAN, steps, warnings, the assigned roles and the original design inputs. If available_tools is supplied, the runner and each listed CAD and check tool must be present. NEED_TOOL identifies gaps. An omitted inventory grants no permission. Check the local CadQuery environment separately.
2. After reviewing the design, call `i2p_design_run` with the original planning inputs and reviewed_plan_sha256 set to the returned plan_sha256. The digest binds the plan and detects stale inputs. It is neither a signature nor a human approval. Never dispatch the internal steps as arbitrary instructions. The runner recomputes the plan and only invokes the four fixed local handlers and their checks.
3. Optionally set stop_after to a stage name in this plan. PAUSED returns completed receipts and the next step. Retain the original inputs, digest and resume object. To continue, omit stop_after and include the complete resume object. A checkpoint must be a contiguous prefix. The runner checks each receipt, file inventory, source, request and parent binding before reuse. Replaying a complete checkpoint verifies files without running CAD. Omitting resume starts new candidates.
4. On STOPPED, preserve the verified prefix and inspect failed_step and error. Never treat a timeout, interruption or unreturned receipt as success. If design inputs changed, plan again. A source-bound standalone kit carries the current discovery binding in its internal G8 request. A G2-based recipe retains its parent pins. Existing public G8 calls and old receipts retain their original rules.
5. CANDIDATES_VERIFIED covers local candidate files. Report cover limit failures, unchecked limits and role differences even when files verify. A G9 replacement or G10 zone model is a separate concept. Its use does not qualify the original cover, product fit or manufacturing process. If rigid_handoff is present, it resumes G7 on the rigid parent alone. Materials, connection choices, loads, stock, setup and inspection evidence still require their respective reviews.

All results remain CONCEPT_ONLY, manufacturing HOLD, production release NONE and machine execution DISABLED. No Product IR revision or final engineering job is created.
