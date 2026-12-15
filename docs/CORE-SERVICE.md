# Shared engineering service

## Ownership

| Repository | Keeps | Entry point |
| --- | --- | --- |
| [Image2Project](https://github.com/ForeverThinking-Owl/Image2Project) | Host manifests, Skill, Pi and DSH adapters, local CLI, MCP framing, build tooling and integration docs | skills/image2project/scripts/image2project.mjs |
| [Image2Project-Core](https://github.com/ForeverThinking-Owl/Image2Project-Core) | Python domain, application, storage, provider adapters, knowledge, native kernel, browser assets, tool registry and runtime | src/service.js and scripts/project.mjs |
| [Image2Project-Cloud](https://github.com/ForeverThinking-Owl/Image2Project-Cloud) | HTTP and MCP transports, identity, queues, archive writer, website, intake and operator review | server.mjs, gateway.mjs, publish.py and field/ |

Both consumers depend directly on Core. Core imports neither consumer. Project calls are local. The optional desktop contribution adapter contacts the separate ForeverThinking intake under the workspace sharing controls. All paths starting with engine/, native/, src/, assets/ and requirements/ in the engineering documentation refer to Core unless describing an installed bundle. No product templates, duplicate calculation engines, database migrations or server accounts are required.

## Client distribution

See [local operations and network use](LOCAL-RUNTIME.md). Only the Cloud embedding selects the transfer publisher. Core keeps folder publication and read-only verification of old archives. Build the ZIPs and desktop installer with scripts/client-files.mjs checking each finished tree against the pinned Core inventory and host entry points. Ship client documentation in place of repository maintenance and service setup instructions.

## Local source and packages

Use Node 20+, Python 3.8+ and a Git credential helper authorized for the private Core repository. Select the dedicated CAD environment as documented in [the agent workflow](AGENT-PLUGIN.md).

~~~sh
npm install --ignore-scripts --no-audit --no-fund
node skills/image2project/scripts/image2project.mjs project-check
npm run build:packages
~~~

In a disconnected build environment, create a tarball with npm pack from the matching, clean Core commit and install it with npm install --offline --ignore-scripts --no-save --no-package-lock followed by the absolute tarball path. Check the installed runtime digest before use. Do not replace the pinned Git dependency in source. The portable plugin, standalone Skill and DSH archives embed a verified runtime. The Doubao connector needs an installed CLI and access to its pinned installation source. Existing G37 installations keep their bundled code until upgraded. Do not overlay a new installation onto an old one.

## Contract and recovery

Native adapters and createRuntime use the shared registry. Core also exposes a restricted envelope for standalone clients and Cloud. The two project actions use the same schema definitions and the same project application as the plugin. Use the live tool list from GET /api/v1/tools or node scripts/project.mjs --describe in Core. Send one envelope to Core stdin or POST /api/v1/call.

~~~json
{
  "protocol": "i2p-engineering/1.0",
  "tool": "i2p_project_continue",
  "arguments": {"project_id": "environment"}
}
~~~

An envelope contains protocol, version, ok and either result or error.code. Read the actual result for next steps. Local plugin tools keep their existing unwrapped return values. Only trusted local plugin calls can attach a local photo path by default. HTTP is a development surface for one operator on loopback. See the [Cloud operator guide](https://github.com/ForeverThinking-Owl/Image2Project-Cloud#readme) for the required token and limitations. No browser UI, public gateway, remote MCP or automatic upload is included.

For a trusted same-machine handoff set the plugin and Core I2P_RUNS_ROOT and Cloud I2P_CLOUD_RUNS_ROOT to one absolute directory outside all three repositories. Preserve project_id, request_id for an exact retry where supported, and the displayed expected_revision. A stale update requires a refresh. Inspect history, current revision and audit after an interrupted operation. Only a user can approve the current design. The engineering decision, ZIP verification and physical inspection remain distinct. Delivery never authorizes production. Use separate roots for separate operators. The protocol does not synchronize data across machines.

## Upgrade and rollback

1. Verify changes in Core independently. Run node scripts/integrity.mjs in both a clean checkout and the extracted npm package. Check protocol, version and runtime digest. Inspect dependency changes and archive compatibility.
2. Commit Core first. Set the exact 40-character Core commit in both package.json dependencies and in both lock files. Copy the reviewed protocol, version and runtime_sha256 into skills/image2project/scripts/core.lock.json here and core.lock.json in Cloud. Keep the files identical. Never follow a floating branch.
3. Reinstall the pinned dependency, run project-check, rebuild packages and exercise the two local service transports. Confirm stale edits, explicit export, audit parity, host discovery and historical readback with disposable storage. For packaged native use an external I2P_NATIVE_KERNEL path. Never modify hashed runtime files.
4. To roll back, restore the earlier compatible plugin package and Cloud pin. Retain the project store and receipts. Reopen the applicable revision read-only first. No downgrade or fabrication of evidence is automated.
