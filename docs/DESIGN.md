# Design decisions

Host vision and reasoning are separated from deterministic industrial execution. One shared registry serves DSH, CLI and MCP. The Python math registry selects reviewed standard-library and C++ backends. Blender and Three.js supply specialist rendering and browser visualization. No extra general-purpose vision API is required by default.

Original image, recognition, constraints and accepted model have hash-bound provenance. Product IR adds immutable engineering revisions and distinct job records. Changes invalidate affected deliverables. Approval records capture actual user decisions; they do not prove manufacturing. Paid generation requires separate explicit approval and an unknown-outcome journal. A candidate must be reviewed before locking. Template-based sewing is a separate designed pattern workflow, not arbitrary mesh unwrapping.

See AGENTS.md, PROJECT-STRUCTURE.md and FIVE-STAGE-WORKFLOW.md for current policies.
