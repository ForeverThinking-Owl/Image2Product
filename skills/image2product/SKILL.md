---
name: image2product
description: Use Image2Product for a standalone engineering calculation, a selected product image, a manufacturing brief, or an existing project when the user wants a design, engineering review, scoped revision, handoff, or plugin setup. Includes multilingual requests for photo-based design, panel furniture, production documents, model edits and engineering checks. Skip generic image descriptions, unrelated CAD questions and repository maintenance.
---

# Image2Product

The host interprets the reference, makes design decisions, and inspects the result. Use the local tools for repeatable checks, revision management, a shared workspace and drawing review. Never start a customer project for repository maintenance. Keep private images, conversations and credentials out of tool arguments.

## Select the next action

- For independent calculations use i2p_discover followed by i2p_compute. Read the method example, units, applicability and limitations before choosing inputs.
- Check i2p_project_continue with project_id environment before promising CAD or drawings. To open the workspace use only project_id workspace. Give the user workspace.access locally. Never publish the session URL.
- Find existing projects with project_id recent and optional search. Match identity, last activity, dimensions and revision. Read reply summary first, then resume or history as needed. Never edit the first match by default. Never silently replace an unsupported project.
- For a new design identify the subject, visible facts, user requirements and proposed hidden structure. Resolve scope with the user if ambiguous. Start once with i2p_project_start and a brief. Keep technical choices with the host unless a decision needs the user.

## Design, check and revise

Use [the workflow](references/workflow.md) for the exact request sequence. Prefer a rebuild recipe when geometry is representable. Use a static model with opaque host sources for other geometry. Keep one original image under assets when authorized. Preserve distinguishing contours, counts, working openings, movement and joints. Explain trade-offs and missing evidence.

Separate visible facts, proposals, confirmed decisions and maker observations. Ask only when the answer affects function, appearance, cost or manufacturing feasibility. Before editing state the target, invariants and dependent changes. Afterward try to disprove the result with one independent observation. Report changes, expired documents, unresolved questions and next steps.

For each write copy the full guide.resume and a new request_id. Inspect the actual geometry with i2p_observe. Before an edit read the explicitly shared selection, preserve protected parts and recheck the result against the original requirements. If a write fails, resume the project and correct the cause. Never retry a stale change against a different baseline without reviewing the differences.

Call i2p_record for evidence, then check handoff with action verify. Resolve concrete blockers where possible. Explain remaining issues, limits and exact revision. A trial layout, mesh, isolated calculation or drawing alone cannot authorize production. Only an eligible design can receive a drawing candidate. The user reviews it in the workspace and confirms that edition personally. Never substitute an archive or a test sheet. Never install a dependency or change shared configuration as part of design.
