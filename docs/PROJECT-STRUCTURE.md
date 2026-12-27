# Source runtime

## Entry points

- `skills/image2product/SKILL.md` is the only shared workflow. The host handles visual and language reasoning, design choices and planning.
- `packages/ai-native/cli.mjs` checks the source version, links an authorized Skill directory, lists schemas, dispatches JSON and starts optional stdio MCP.
- `packages/ai-native/mcp-server.mjs` defines the public tools and `createSession`. CLI, MCP, Pi and DSH use that allowlist. Only the loopback workspace has a commit callback. A caller that controls the local machine is inside the local trust boundary.
- `packages/ai-native/runtime.mjs` coordinates structured project operations. `tools.mjs` provides private engineering helpers. All constructors use the same preview, approval and commit path. `skills/image2product/scripts/runtime.mjs` is the private bridge to the engineering methods and journal. The underlying journal command names are internal.

## Engineering and state

`start_product` opens a store through `local.mjs`. Existing `I2P_HOME` and `I2P_RUNS_ROOT` paths must be absolute. Preserve ownership markers. Existing Image2Project and Image2Product stores remain separate. Ambiguous markers, nonempty unmarked directories and unrelated Skill entries are rejected. There is no automatic rewrite of other agents' settings.

`state.mjs` projects the journal and sidecar records. Each immutable revision binds source, files and review evidence. The active draft, messages, constraints, decision records and geometry snapshots live inside the same project. The host can inspect recent projects and old revisions. Requests retain their selection and draft identity. The host must recheck old selections after edits.

`construction-graph.mjs` compiles a custom declaration or an explicitly named compatibility design. `local-edit.mjs` addresses actual local features, evaluates margins and web clearances and manages selective undo. `part-cache.mjs` accelerates previews. The preview cache and delivery writer reject the same unsupported features. Cached visual bounds do not replace formal geometry.

`native/solid-worker.mjs` uses OCCT for construction, cut validation, STEP round trips and intersection checks. `geometry-evidence.mjs` independently reads a digest-bound STEP on demand and verifies closure, validity, solid count and volume. A missing or stale snapshot requires an explicit rebuild. Manufacturing study records and revision-bound geometry evidence have separate scopes.

## Workspace and delivery

`living-workspace.mjs` serves one loopback WebGL 2 client. The session URL includes a random path, so keep it local. The workspace verifies the host and origin. Browser cancellation rejects the pending decision without advancing HEAD. A new preview needs a fresh decision. Model-facing tools cannot supply approval flags.

`render.mjs` is optional PNG rendering. `pdf-package.mjs` loads the document stack only for PDF export. STEP and GLB downloads and packaged files come from the same pinned revision. No export time geometry substitution is allowed.

## Limits

The core accepts declarative geometry. An arbitrary shell or edge treatment that the assembly writer cannot preserve must fail explicitly. Independent studies can use additional features. State and evidence are local. No external model endpoint or provider key is required. Digital checks alone do not certify production.
