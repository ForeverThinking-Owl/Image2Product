# Layers and algorithm governance

The shared plugin is a domain layer beneath seven general-purpose hosts. Its architectural dependencies are distinct from the bidirectional workflow.

- Host interfaces: Skill, MCP, CLI, DSH; understanding, proposals and minimal user interaction. Keep the required Node/JavaScript transport and browser code thin.
- Python-first domain implementation: prefer Python for new evidence validation, product transformations, workflow orchestration, provider adapters and reports. Use Python as the mathematical entry point with reviewed standard-library/scientific backends and existing C/C++ kernels behind typed interfaces. Keep one active implementation per capability; verify replacements outside the tracked source tree.
- Mathematical execution: the Python i2p_math package owns the closed registry, classified knowledge, units, precision and backend selection. Prefer mature libraries or standard Python for suitable calculations; reserve custom C/C++ for specialized or measured-performance needs. C++17 kernel 0.5.0 remains preferred for twelve active contracts and required for two. All 51 active algorithms use Python-owned typed interfaces. Twelve prefer C++ with a standard-library fallback, two require C++ and 37 use Python only. The duplicate JavaScript calculation implementations are removed. A present but failed, mismatched or modified binary blocks calculation; never downgrade silently. Cabinet layout and contact results retain exact historical geometry parity. Optional scientific-library metadata is not an executable registration. Keep math independent of project storage, providers and agent code.
- Industry rules: deterministic composition of math into nominal parts and assemblies, currently panel furniture.
- Product layer: requirements, evidence, immutable Product IR, parameter review and version transitions.
- Workflow: feedback routing, per-tool journal, revision chain and history.
- Gateway: restricted provider execution, validation and receipts.
- Connections: models (API first), engineering software (MCP first), sourced data services, and hardware profiles. Transport is not provider type.
- Delivery: Web, print and engineering data with independent checks and revision binding.

The public math registry exposes 51 operations. Historical revision replay retains 13 other operations. Use i2p_algorithms for the active set and the corresponding knowledge entries.

The separately versioned mathematical knowledge catalog classifies theorems, formulas, constants, exact conversions, empirical formulas, engineering models, numerical algorithms, heuristics and numerical tolerances. Query it through i2p_algorithms (knowledge_kind). Human-readable numerical output defaults to at most eight fractional decimal places; full solver and interchange precision is preserved. See [mathematical knowledge and precision](MATH-KNOWLEDGE-AND-PRECISION.md).

Research sequence: existing registered algorithms → engineering handbooks, standards and manufacturer data → reviewed open-source implementations and licenses → papers as necessary → implement with dimensional, analytic, boundary, invariant, counterexample and independent software checks → register reviewed version. Proactive lookup of parameter specifications is encouraged in normal projects; new algorithm research is separate. No guessed material constants, false precision, or ad hoc executable code.

Hardware has nine declared profile classes: camera, scanner, measuring tool, compute, printer, panel saw, CNC router, edge bander, drilling machine. Require manufacturer/model, provenance and revision. Only printer and panel-saw range checks exist. Profiles are not live device status or verification. No automatic machine operation. Material, tolerance, joining, load and process unknowns block production release.

For furniture, use explicit stock material, size, thickness, grain/orientation permission, kerf and trim. Native guillotine planning is a deterministic greedy full-cut tree, not a proven optimum or a machine program. The separate native verifier reconstructs child rectangles from stock and cut offsets, rather than trusting the planner or supplied child positions. Material, thickness and unique identifiers are validated at the typed transport boundary. The bounded verifier accepts at most 8192 nodes and depth 1024. Independently verify inventory, dimensions, rotation, nonoverlap and area conservation. See [furniture](FURNITURE-FIRST.md).

The manufacturing.process_route_check algorithm performs a deterministic topological ordering of the reviewed panel-cut, edge-band and dowel-drill operation DAG and checks the declared panel-saw, edge-bander, drilling-machine/CNC, tool, workholding, datum and axis envelopes. Missing required features/profiles remain INCOMPLETE; machine-limit violations and precedence cycles FAIL. It is not a CAM, scheduling, fixture-collision or machine-control system. See [manufacturing process planning](MANUFACTURING-PROCESS-PLANNING.md).

Manufacturing additions include bounded multi-stock guillotine nesting, independent multi-stock cut-tree verification and planar fixture-access exclusion. The fixture checker is not a 3D collision or holding-force model.
