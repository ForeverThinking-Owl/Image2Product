# Portable runtime architecture

The product-level architectural direction is defined in [INDUSTRIAL-PLUGIN-ARCHITECTURE.md](INDUSTRIAL-PLUGIN-ARCHITECTURE.md). This document describes the existing portable runtime, not a claim that industrial providers are fully integrated.

The shared composition root registers industrial and legacy tool modules into one registry. The new runtime registers it into an in-memory host interface, validates JSON arguments, provides a stable data root and serializes writes to a run across portable processes. DSH still calls the same registry.

Portable entry points:
- skills/image2project/scripts/image2project.mjs: command-line JSON, version, discovery, environment check, MCP config, MCP stdio.
- runtime.mjs: core discovery (standalone bundle or repository), host shim, schema validation and run lock.
- mcp.mjs: local newline JSON-RPC initialize/ping/tools/list/tools/call/cancellation. No HTTP listener or remote file API.
- package.mjs: builds complete desktop plugin, standalone skill and Doubao connector bundle from the same source.

Trust boundaries: the host interprets the user's image and holds the conversation. Approval fields are required and recorded, but cannot independently prove that the host quoted the user correctly. Clients must enforce human decisions. The local process operates with the user's file permissions; do not expose stdio as a public HTTP service. Input photos are not sent to Tripo until an explicit paid action. Local-only processing is distinct from host-model vision processing, which follows the host's privacy policy.

A paid submission uses an exclusive run lock and a journal before the paid POST. Unknown outcomes remain blocked. After an interruption, inspect the active process and provider's task dashboard before manual reconciliation. Do not delete unknown journals to trigger retries. Different hosts may use different models but use identical tool contracts. Production cloud support would require isolated user workspaces, identity, scoped uploads/downloads, quotas and authenticated remote MCP; it is intentionally outside this local release.

Pattern construction is a separate template-data pipeline. Its geometry and PDF completeness checks do not assert that a real sewn object matches the photo.
