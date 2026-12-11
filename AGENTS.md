# Image2Project — repository instructions

Read VERSION, RELEASE.json, CHANGELOG.md, docs/PROJECT-STRUCTURE.md and the shared skills/image2project/SKILL.md before modifying the project. Use English for all authored documentation, code comments, interfaces, test fixtures and generated default labels. Preserve user-supplied data and compatibility with multilingual input; never rewrite project evidence just to translate it.

## Product boundaries
- A domain plugin for DeepSeek Harness, Pi, Claude Code, Codex, WorkBuddy, QwenWork and Doubao, not a general-purpose agent or a new 3D generative foundation model. Integrate specialist shape-generation providers; concentrate local development on evidence, ratios, parameterized design, deterministic engineering, iteration, verification and delivery.
- Shape-first design: recognize the reference and design intent; after explicit external-transfer/payment authorization, use a registered specialist shape model (Tripo or Meshy where integrated) to obtain a provisional shape and relative proportions; show an early unapproved Web preview before nominal parameter review. Then solve, confirm essential parameters and iterate recognition, candidate generation and deterministic engineering. A reviewed Product IR is required for final engineering execution, not for initial appearance candidates. A CAD-only route remains an explicit option for exact parametric designs, unavailable model access or declined fees.
- Exactly three delivery channels: Web appearance, 3D-print prototype and engineering documents. Digital checks do not constitute production release.
- First supported industrial profile: open rectangular panel-furniture cabinet. Do not force unsupported products into this profile.

## Host visual evidence
- Use the host multimodal model (or actual user observations) for recognition, semantic parts, and reliable pixel annotations. Do not introduce a required local detector, duplicate vision model, or OpenCV dependency. For cabinet reference fitting, provide annotation_context with original raster identity and limitations where supported; omit uncertain landmarks rather than fabricating coordinates. Numerical rectification checks are not visual recognition or measurement accuracy.
- Recompute only unconfirmed generated-shape suggestions when the anchor changes. Retain independent user, source and previous reviewed values unless explicitly edited. The parameter form requires stale suggestions to be refreshed or consciously kept before export.

## Implementation language policy (Python first)
- Prefer Python for new domain/business logic, structured evidence validation, Product IR transformations, engineering workflows, report generation, file processing and specialist software/API adapters. Prefer standard-library Python and existing reviewed dependencies. Keep deterministic numerical/geometry kernels in C/C++ where appropriate; call them through fixed, typed interfaces rather than reimplementing their formulas in Python or JavaScript.
- JavaScript is an exception for the existing Node/DSH host contract, CLI/MCP transport, thin compatibility bridges and browser-only interaction. Do not introduce new domain logic in JS when a Python implementation is feasible. Keep adapters small, with explicit versioned JSON inputs/outputs, bounded execution, cancellation and error handling. Do not execute agent-generated scripts or arbitrary commands.
- Migrate existing JS modules incrementally by responsibility, with regression/parity tests, package checks, immutable revision compatibility and documented dependency requirements. Preserve existing tool names, schemas, host behavior and reviewed artifacts. Do not perform an untested wholesale rewrite; retain necessary JS compatibility until its replacement is verified.
- Use Python tests for Python domain logic, C++ tests for kernels, and JS tests for host/transport/browser boundaries and cross-language parity.

## Mathematics and parameter acquisition
- Classify knowledge separately as theorem, mathematical formula, mathematical constant, exact conversion, empirical formula, engineering model, numerical algorithm, heuristic or numerical tolerance. Do not relabel empirical fits or software thresholds as universal laws. Record empirical evidence, calibration range and uncertainty. See docs/MATH-KNOWLEDGE-AND-PRECISION.md.
- Keep category-specific math knowledge records and the generated catalog synchronized with npm run sync:knowledge. New empirical entries require validated evidence; an empty category is acceptable.
- Default human-readable numerical precision is at most eight fractional decimal places, without unnecessary zeros. Preserve exact symbolic definitions, unit conversions, input evidence and full precision in internal C/C++ calculations and machine interchange; use scientific notation for tiny nonzero values. Never round intermediate calculations or change engineering tolerances merely to meet a display rule.
- Use registered deterministic algorithms, with explicit units, domains, assumptions, versions and tests. New numerical/geometry kernels prefer C/C++; use Python for orchestration, domain logic and software adapters, with native SDKs when required. Follow the Python-first implementation policy above.
- Reuse user constraints, project history, original observations, reviewed generated-shape proportions and mathematical deductions. Use the structured shape_reference receipt and reviewed axis mapping, not free-form model proportions; preserve shape_binding in the revision. A mesh-derived ratio is a design hypothesis until reviewed; confirm semantic axes, use an independent measured or desired anchor and preserve conflicts with reliable evidence. Proactively retrieve relevant official product/material/part specifications; retain source, variant, location, units, date and applicability. Similar-product references are not measurements.
- Agents may propose creative nominal designs, hidden structures and missing values with rationale. Do not overwrite established constraints. Ask only essential unresolved choices, preferably one consolidated web review.
- Missing algorithms enter a separate engineering research, implementation, verification and registration process. Never execute arbitrary generated code or invent formulas, source evidence or approvals.

## Connections and verification
- AI models: official API first, then MCP, then local SDK. Engineering software: trusted MCP first, then official API, native SDK or CLI. Data and hardware are distinct connection types.
- Discover actual routes via i2p_capabilities. Refresh selected providers before use; inspect actual versions/tools and public upstream changes. No unreviewed automatic upgrades. Only enabled, validated adapters may execute.
- Current Tripo REST tools remain separate from the unified gateway; CadQuery is the first gateway adapter. Local MCP lives in mcp/ and skills/image2project/scripts/. Third-party source checkout is explicit, pinned and disabled until reviewed.
- Never expose secrets, automatically retry ambiguous paid tasks, upload confidential inputs without permission, or operate machinery without separate authorization.

## Storage and revisions
- Code and runtime projects are separate. Never commit customer photos, run data, keys, generated jobs or unreviewed dependencies.
- One immutable content-addressed Product IR revision and review chain per project; HEAD is a pointer. Changes to design require a new reviewed revision; new executions receive independent job IDs. Use i2p_iteration_feedback and i2p_project_history.
- Each new cabinet job stores inputs/, scripts/, reports/, logs/, web/, print/ and engineering/. Use receipt.json and delivery-index.json, verify current revision and hashes, never mix jobs. An interrupted pipeline event is unknown, not success.
- Store pre-approval Web and GLB candidate snapshots under industrial/shape-candidates/<preview_id>/web/ with a separate receipt; never treat them as accepted final deliverables or mutate Product IR HEAD. Preserve existing paths for legacy runs; no destructive migration. Document any format migration and compatibility boundary.

## Maintenance and tests
- One tool composition root, one shared Skill. Run npm run sync:dsh-skill after editing Skill or workflow. Avoid duplicate core implementations per host.
- Run npm run check:english to enforce English authored text (Han-script audit, with multilingual compatibility data retained). Review the platform-specific dependency locks under requirements/. Run npm run check:release, npm run build:native, npm run test:native, npm test, npm run test:core, and required CAD tests with actual dependencies. Optional skipped tests must be reported separately. Use GitHub CI logs for the exact commit.
- Update VERSION, RELEASE.json, all package/plugin manifests, changelog and compatibility tests together. Do not merge, publish or declare production readiness merely because an alpha CI run passes.
