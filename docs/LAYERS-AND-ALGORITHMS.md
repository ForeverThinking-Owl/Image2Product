# Layers and algorithm governance

The shared plugin is a domain layer beneath seven general-purpose hosts. Its architectural dependencies are distinct from the bidirectional workflow.

- Host interfaces: Skill, MCP, CLI, DSH; understanding, proposals and minimal user interaction.
- Native mathematics: prefer C/C++ for new numerical and geometric kernels, with explicit units, domains, formulas, provenance and tests. C++17 native kernel 0.4.0 is the preferred backend for eleven existing algorithms, and required for two additional algorithms. A missing binary permits explicitly marked compatibility execution only for supported legacy contracts; an installed but failed or mismatched native binary blocks the calculation. Three algorithms remain JS-only: guillotine planning, guillotine verification and full cabinet reference fitting. Cabinet layout and contact results must match the historical geometry contract exactly; the Product IR revision records preflight, geometry and contact execution backends. Standalone planar rectification is native-preferred; the full image-reference fitting algorithm still uses the compatibility implementation. Keep math pure; do not invoke external tools or arbitrary expressions from it.
- Industry rules: deterministic composition of math into nominal parts and assemblies, currently panel furniture.
- Product layer: requirements, evidence, immutable Product IR, parameter review and version transitions.
- Workflow: feedback routing, per-tool journal, revision chain and history.
- Gateway: restricted provider execution, validation and receipts.
- Connections: models (API first), engineering software (MCP first), sourced data services, and hardware profiles. Transport is not provider type.
- Delivery: Web, print and engineering data with independent checks and revision binding.

The math registry currently exposes 16 functions, covering planar proportions, openings, centered arrays, projected boxes, contacts/interference, edging compensation, panel metrics, shelf beam estimates, guillotine packing and verification, cabinet derivation and preflight, projective rectification, reference fitting, dense linear equality solving and 3D vector metrics. Dense solving is limited to square systems of order 1–16; it is not a general nonlinear constraint solver. Unknown algorithms return ALGORITHM_NOT_REGISTERED. Existing formulas and version IDs must stay compatible with stored engineering revisions.

The separately versioned mathematical knowledge catalog classifies theorems, formulas, constants, exact conversions, empirical formulas, engineering models, numerical algorithms, heuristics and numerical tolerances. Query it through i2p_algorithms (knowledge_kind). Human-readable numerical output defaults to at most eight fractional decimal places; full solver and interchange precision is preserved. See [mathematical knowledge and precision](MATH-KNOWLEDGE-AND-PRECISION.md).

Research sequence: existing algorithms/tests → engineering handbooks, standards and manufacturer data → reviewed open-source implementations and licenses → papers as necessary → implement with dimensional, analytic, boundary, invariant, counterexample and independent software checks → register reviewed version. Proactive lookup of parameter specifications is encouraged in normal projects; new algorithm research is separate. No guessed material constants, false precision, or ad hoc executable code.

Hardware has nine declared profile classes: camera, scanner, measuring tool, compute, printer, panel saw, CNC router, edge bander, drilling machine. Require manufacturer/model, provenance and revision. Only printer and panel-saw range checks exist. Profiles are not live device status or verification. No automatic machine operation. Material, tolerance, joining, load and process unknowns block production release.

For furniture, use explicit stock material, size, thickness, grain/orientation permission, kerf and trim. Guillotine planning is a deterministic greedy full-cut tree, not a proven optimum or a machine program. Independently verify inventory, dimensions, rotation, nonoverlap and area conservation. See [furniture](FURNITURE-FIRST.md).
