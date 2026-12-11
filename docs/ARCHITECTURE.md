# Portable runtime architecture

The product-level architectural direction is defined in [INDUSTRIAL-PLUGIN-ARCHITECTURE.md](INDUSTRIAL-PLUGIN-ARCHITECTURE.md). This document describes the existing portable runtime, not a claim that industrial providers are fully integrated.

The shared composition root registers industrial and legacy tool modules into one registry. The new runtime registers it into an in-memory host interface, validates JSON arguments, provides a stable data root and serializes writes to a run across portable processes. DSH still calls the same registry.

## Language boundaries

Python is the preferred implementation language for new business and engineering orchestration, including evidence validation, Product IR transformations, specialist provider adapters, file processing and reports. The Python mathematical service selects reviewed standard-library, scientific or C/C++ backends; the existing deterministic C++ kernel is preserved. Node/JavaScript is retained where required by the current DSH plugin, portable CLI/MCP interfaces, compatibility bridges and browser interaction. New JS should be limited to those boundaries rather than a second domain implementation. Use versioned JSON contracts and explicit error, timeout and cancellation handling for Python subprocesses. Migrate existing modules incrementally with parity tests and unchanged historical revision hashes; Python-first is a development direction, not a claim that the current runtime has already been ported.

The first migration is the engine/domain/src/i2p_domain package, with independent contracts, proposals, sources, evidence, feedback, product and protocol modules. The fixed-operation bridge uses the configured Python interpreter, bounds messages and execution time, and supports cancellation. Python 3.8+ is required for these domain operations; no Pillow or CAD package is required. Host-side revision locks and canonical serialization remain unchanged. See the [modular core ADR](adr/0001-python-modular-core.md).

The application increment introduces i2p_application (revision service and repository port), i2p_storage (local file implementation), i2p_interfaces (host-only composition/stdio), and i2p_transport (shared bounded JSON transport). The pure domain does not import the application or infrastructure. Revision reads, reviews, transition validation and writes now execute in Python. The host supplies exact canonical UTF-8 bytes, a verified run root and its existing lock ownership token; Python validates the complete bundle and expected parent HEAD before publication. The host still owns canonical serialization, source/shape verification and legacy run/event storage. Mathematical backend selection has moved to Python; some historical structured codecs and synchronous revision verification remain host-side. See [ADR 0002](adr/0002-revision-repository.md).

The mathematical increment adds i2p_math (contracts, units, precision, registry, knowledge, execution and backends) plus the fixed i2p_interfaces.math_stdio protocol. One packaged manifest defines every existing algorithm, version and backend policy. Python selects native or standard-library routes and validates the native executable version, input/output limits and SHA256. All 17 algorithms now use Python-owned interfaces. The duplicate JavaScript math backend is removed; explicit Python/C++ parity checks, immutable revision bytes and historical geometry equality checks remain. See [ADR 0003](adr/0003-mathematical-execution.md).

Portable entry points:
- skills/image2project/scripts/image2project.mjs: command-line JSON, version, discovery, environment check, MCP config, MCP stdio.
- runtime.mjs: core discovery (standalone bundle or repository), host shim, schema validation and run lock.
- mcp.mjs: local newline JSON-RPC initialize/ping/tools/list/tools/call/cancellation. No HTTP listener or remote file API.
- package.mjs: builds complete desktop plugin, standalone skill and Doubao connector bundle from the same source.

Trust boundaries: the host interprets the user's image and holds the conversation. Approval fields are required and recorded, but cannot independently prove that the host quoted the user correctly. Clients must enforce human decisions. The local process operates with the user's file permissions; do not expose stdio as a public HTTP service. Input photos are not sent to Tripo until an explicit paid action. Local-only processing is distinct from host-model vision processing, which follows the host's privacy policy.

A paid submission uses an exclusive run lock and a journal before the paid POST. Unknown outcomes remain blocked. After an interruption, inspect the active process and provider's task dashboard before manual reconciliation. Do not delete unknown journals to trigger retries. Different hosts may use different models but use identical tool contracts. Production cloud support would require isolated user workspaces, identity, scoped uploads/downloads, quotas and authenticated remote MCP; it is intentionally outside this local release.

Pattern construction is a separate template-data pipeline. Its geometry and PDF completeness checks do not assert that a real sewn object matches the photo.
