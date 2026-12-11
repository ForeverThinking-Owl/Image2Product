# ADR 0001: Python-first modular core

Status: accepted for incremental development, not a production release.

## Context

The plugin supports multiple agent hosts, deterministic math and specialist engineering providers. Existing JavaScript orchestration, file-backed revision locks and immutable hashes cannot be replaced safely in one change. A language port alone does not establish module boundaries.

## Decision

Use a modular monolith with explicit ports and adapters. Host skills and transport know how to call the core, not how to implement engineering decisions. Domain modules are independent of Node, UI, external provider APIs, filesystem project state and subprocess execution. Python selects reviewed mathematical backends, retaining the validated C/C++ kernel and using standard-library or mature scientific libraries as appropriate. Calls use fixed registered algorithms, not agent-generated code. Keep host-specific dependencies and side effects in adapters.

First migrated package: engine/domain/src/i2p_domain. contracts.py and packaged contracts.json are the shared validation/data definitions. proposals.py, sources.py, evidence.py and feedback.py depend only on contracts and standard-library primitives; product.py composes records. protocol.py is the outer transport boundary. The static import test enforces this direction and rejects extra imports until deliberately reviewed. The source bootstrap and pyproject provide one implementation for bundled and installed use.

Use a closed, explicit operation registry for now. Plugin entry-point discovery may list future extensions but must not automatically execute unreviewed third-party code. Adopt interface versioning, provider capability declarations, explicit activation, dependency probes, permissions, cancellation and diagnostics. No mandatory vision engine.

## Migration sequence

1. Domain contracts, evidence, proposals/sources, feedback rules and Product IR composition (this increment).
2. Application services and ports for product storage/revisions, shape review, jobs and algorithm calls. The initial revision lifecycle is implemented through ADR 0002; source/shape evidence, jobs and full math orchestration remain to migrate. Preserve canonical legacy bytes and locks until parity and interruption tests establish a safe migration.
3. Python mathematical registry and native/standard backend execution (initial increment implemented in ADR 0003); migrate remaining complex codecs and industry-specific rule modules, then provider adapters with shared result contracts, secrets, timeouts and receipts.
4. Python CLI and MCP server on a reviewed pinned SDK; existing DSH/Node and browser interfaces become thin adapters. Package and smoke-test each supported host and OS.
5. Split further into independently installable extensions only when dependency, release or isolation requirements justify it.

## Quality gates

Unit and boundary tests are required for migrated domain modules; historical Product IR equality and canonical SHA256 parity are required before substituting serialization. Require real wheel install/import, host transport tests, native parity, real CAD digital checks, explicit mock/live distinction, dependency failure/cancellation tests and exact-commit CI. Add a module manifest and capability-specific quality checklist before broadening external integrations. Future gates include static types, lint, coverage thresholds, installed-host tests and verified dependency locks. Passing this increment is not a claim that all providers or host installations are production-ready.

## References

- Python packaging source layout and plugin discovery: https://packaging.python.org/en/latest/discussions/src-layout-vs-flat-layout/ and https://packaging.python.org/en/latest/guides/creating-and-discovering-plugins/
- pytest/pluggy extension contracts: https://pluggy.readthedocs.io/en/stable/
- Home Assistant integration lifecycle and quality scale: https://contributors.home-assistant.io/core/integrations/ and https://contributors.home-assistant.io/core/quality-scale/
- FreeCAD workbench registration: https://www.freecad.org/dev/academy/guides/workbenches/
- MCP Python SDK: https://github.com/modelcontextprotocol/python-sdk
- Agent plugin composition: https://developers.openai.com/plugins/concepts/plugins
